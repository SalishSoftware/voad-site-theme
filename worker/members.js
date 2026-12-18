// The people who may sign in to the members area, and who the members-only directory lists. They live only in the site's
// database (the FORMS_DB D1 binding, tables `members` and `members_log`), never in the repo or the site's files (ADR-0026).
// On where wrangler.jsonc has "MEMBERS": "on". Editors are members too, without being listed here.
//
//   GET  /admin/members.json   Site tools > Members: everyone, and the latest changes
//   POST /admin/members.json   { action: "save", person } | { action: "delete", id } | { action: "import", rows, dry }
//
// The gate (worker/index.js) lets only signed-in site keepers reach these two. A change counts from the next click: every
// request by a member looks them up here, so someone ended, deleted or past their date is out at once.

const PRIVATE = { headers: { 'Cache-Control': 'private, no-store' } };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const IMPORT_MAX = 5000;
export const membersOn = (env) => env.MEMBERS !== undefined;

const line = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const today = () => new Date().toISOString().slice(0, 10);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

// ---- the database ------------------------------------------------------------------------------------
export const TABLES = [
  `CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, org TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', coordinator INTEGER NOT NULL DEFAULT 0, listed INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active', until TEXT NOT NULL DEFAULT '',
    created TEXT NOT NULL, created_by TEXT, updated TEXT NOT NULL, updated_by TEXT, board_only INTEGER NOT NULL DEFAULT 0)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS members_email ON members (email) WHERE email <> ''`,
  `CREATE TABLE IF NOT EXISTS members_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, who TEXT, action TEXT NOT NULL, name TEXT, note TEXT)`,
];
// Added after 0.32.0. A list made before that gets the column the first time it is used.
const ADD_BOARD_ONLY = 'ALTER TABLE members ADD COLUMN board_only INTEGER NOT NULL DEFAULT 0';
// Renamed in 0.38.0: the column `needs` (needs board coordinator) is now `coordinator` (help requests coordinator). remove after 0.39
const RENAME_COORDINATOR = 'ALTER TABLE members RENAME COLUMN needs TO coordinator';
/** Runs a query, making or updating the tables the first time a site needs it. */
async function query(env, run) {
  const d = env.FORMS_DB;
  if (!d) throw new Error('The members area needs the FORMS_DB database');
  for (let fixes = 0; ; fixes++) {
    try { return await run(d); } catch (e) {
      const why = String(e?.message ?? e);
      if (fixes >= 3) throw e;
      if (/no such table/i.test(why)) await d.batch(TABLES.map((t) => d.prepare(t)));
      else if (/no such column:? .*board_only|no column named board_only/i.test(why)) {
        try { await d.prepare(ADD_BOARD_ONLY).run(); } catch (e2) { if (!/duplicate column/i.test(String(e2?.message ?? e2))) throw e2; } // another request was first
      } else if (/no such column:? .*coordinator|no column named coordinator/i.test(why)) {
        try { await d.prepare(RENAME_COORDINATOR).run(); } catch (e2) { if (!/no such column|duplicate column/i.test(String(e2?.message ?? e2))) throw e2; } // another request was first
      } else throw e;
    }
  }
}
const CURRENT = "status = 'active' AND (until = '' OR until >= ?)";
const person = (r) => r && ({ ...r, coordinator: Boolean(r.coordinator), listed: Boolean(r.listed), board_only: Boolean(r.board_only) });

/** The current member with this email, or null. */
export async function memberByEmail(env, email) {
  const address = String(email ?? '').trim().toLowerCase();
  if (!address) return null;
  return person(await query(env, (d) => d.prepare(`SELECT name, org, role, email, coordinator, listed, board_only FROM members WHERE email = ? AND ${CURRENT}`).bind(address, today()).first()));
}
/** What the members-only directory shows. */
export async function directoryPeople(env) {
  const { results } = await query(env, (d) => d.prepare(`SELECT name, role, org, email, phone FROM members WHERE listed = 1 AND board_only = 0 AND ${CURRENT} ORDER BY name COLLATE NOCASE, id`).bind(today()).all());
  return results;
}
/** Emails of the help requests coordinators. */
export async function coordinatorEmails(env) {
  const { results } = await query(env, (d) => d.prepare(`SELECT email FROM members WHERE coordinator = 1 AND email <> '' AND ${CURRENT}`).bind(today()).all());
  return results.map((r) => r.email);
}

// ---- Site tools > Members ----------------------------------------------------------------------------
const FIELDS = ['name', 'org', 'role', 'email', 'phone', 'coordinator', 'listed', 'status', 'until', 'board_only'];
const LABELS = { name: 'name', org: 'organization', role: 'role', email: 'email', phone: 'phone', coordinator: 'help requests coordinator', listed: 'shown in directory', status: 'status', until: 'access ends', board_only: 'help requests only' };
const changed = (a, b) => FIELDS.filter((f) => a[f] !== b[f]);

/** One person as typed, tidied: { person } or { error }. */
function readPerson(raw) {
  const p = {
    name: line(raw?.name, 120), org: line(raw?.org, 160), role: line(raw?.role, 120), email: line(raw?.email, 200).toLowerCase(), phone: line(raw?.phone, 40),
    coordinator: raw?.coordinator === true ? 1 : 0, listed: raw?.listed === false ? 0 : 1, status: raw?.status === 'ended' ? 'ended' : 'active', until: line(raw?.until, 20), board_only: raw?.board_only === true ? 1 : 0,
  };
  if (!p.name) return { error: 'A name is needed.' };
  if (p.email && !EMAIL.test(p.email)) return { error: `"${p.email}" is not a whole email address.` };
  if (p.until && !isDate(p.until)) return { error: `"${p.until}" is not a date (use year-month-day, such as 2027-12-31).` };
  return { person: p };
}

/** Works out what a spreadsheet would change. An empty cell never erases anything, and nobody is removed. */
function planImport(existing, rows) {
  const byEmail = new Map(existing.filter((p) => p.email).map((p) => [p.email, p]));
  const key = (p) => `${norm(p.name)}|${norm(p.org)}`;
  const byName = new Map();
  for (const p of existing) byName.set(key(p), [...(byName.get(key(p)) ?? []), p]);
  const used = new Set(), seen = new Set();
  const add = [], update = [], problems = [];
  let same = 0;
  rows.forEach((raw, i) => {
    const row = Number(raw?.row) || i + 2; // row 1 is the headings
    const bad = (message) => problems.push({ row, name: line(raw?.name, 120), message });
    const email = line(raw?.email, 200).toLowerCase();
    const named = byName.get(key({ name: raw?.name, org: raw?.org })) ?? [];
    let match = email ? byEmail.get(email) : undefined;
    if (!match && named.length) {
      if (named.length > 1) return bad('More than one person here has this name and organization. Change them by hand.');
      if (email && named[0].email) return bad('Already listed with a different email. If it changed, change it by hand.');
      match = named[0];
    }
    // Who coordinates the help requests board is never taken from a spreadsheet: they see families' contacts.
    const typed = Object.fromEntries(['name', 'org', 'role', 'email', 'phone', 'until'].filter((f) => line(raw?.[f], 300)).map((f) => [f, raw[f]]));
    if (typeof raw?.listed === 'boolean') typed.listed = raw.listed;
    if (['active', 'ended'].includes(raw?.status)) typed.status = raw.status;
    const base = match ? person(match) : {};
    const { person: p, error } = readPerson({ ...base, ...typed });
    if (error) return bad(error);
    const id = match ? `#${match.id}` : p.email || key(p);
    if (used.has(id) || (p.email && seen.has(p.email))) return bad('This person is in the spreadsheet twice.');
    used.add(id);
    if (p.email) seen.add(p.email);
    if (!match) return void add.push(p);
    const fields = changed(match, p);
    if (fields.length) update.push({ ...p, id: match.id, changes: fields.map((f) => LABELS[f]) });
    else same++;
  });
  return { add, update, same, problems };
}

const reply = (data, status = 200) => Response.json(data, { status, ...PRIVATE });
const refuse = (status, message) => reply({ ok: false, message }, status);

/** /admin/members.json. who: the signed-in person (email or name), for the record. */
export async function adminMembers(request, env, who) {
  if (!membersOn(env) || !env.FORMS_DB) return reply({ connected: false });
  if (!['GET', 'POST'].includes(request.method)) return refuse(405, 'Not allowed.');
  const by = line(who, 200);
  let done = {};
  if (request.method === 'POST') {
    // Only this site's own Site tools page may change it.
    if (request.headers.get('Origin') !== new URL(request.url).origin) return refuse(403, 'Not from this site.');
    const body = await request.json().catch(() => null);
    const now = new Date().toISOString();
    const log = (d, action, name, note = '') => d.prepare('INSERT INTO members_log (at, who, action, name, note) VALUES (?,?,?,?,?)').bind(now, by, action, name, note);
    const all = () => query(env, (d) => d.prepare('SELECT * FROM members').all()).then((r) => r.results);

    if (body?.action === 'save') {
      const { person: p, error } = readPerson(body.person);
      if (error) return refuse(400, error);
      const id = Math.floor(Number(body.person.id)) || 0;
      const old = id ? await query(env, (d) => d.prepare('SELECT * FROM members WHERE id = ?').bind(id).first()) : null;
      if (id && !old) return refuse(404, 'That person is no longer on the list.');
      if (p.email) {
        const taken = await query(env, (d) => d.prepare('SELECT name FROM members WHERE email = ? AND id <> ?').bind(p.email, id).first());
        if (taken) return refuse(409, `${p.email} is already listed for ${taken.name}.`);
      }
      const fields = old ? changed(old, p) : FIELDS;
      if (fields.length) {
        const values = FIELDS.map((f) => p[f]);
        await query(env, (d) => d.batch([
          old
            ? d.prepare(`UPDATE members SET ${FIELDS.map((f) => `${f} = ?`).join(', ')}, updated = ?, updated_by = ? WHERE id = ?`).bind(...values, now, by, id)
            : d.prepare(`INSERT INTO members (${FIELDS.join(', ')}, created, created_by, updated, updated_by) VALUES (${FIELDS.map(() => '?').join(', ')}, ?, ?, ?, ?)`).bind(...values, now, by, now, by),
          // The log names what changed, never the old or new contact details.
          log(d, old ? 'changed' : 'added', p.name, old ? fields.map((f) => LABELS[f]).join(', ') : ''),
        ]));
      }
    } else if (body?.action === 'delete') {
      const id = Math.floor(Number(body.id)) || 0;
      const old = await query(env, (d) => d.prepare('SELECT name FROM members WHERE id = ?').bind(id).first());
      if (!old) return refuse(404, 'That person is no longer on the list.');
      await query(env, (d) => d.batch([d.prepare('DELETE FROM members WHERE id = ?').bind(id), log(d, 'deleted', old.name)]));
    } else if (body?.action === 'import') {
      if (!Array.isArray(body.rows) || !body.rows.length) return refuse(400, 'The spreadsheet has no rows.');
      if (body.rows.length > IMPORT_MAX) return refuse(400, `That is more than ${IMPORT_MAX} rows. Split the spreadsheet.`);
      const plan = planImport(await all(), body.rows);
      if (body.dry !== false) return reply({ ok: true, plan });
      // One statement each, however many rows: the free plan allows 50 queries a request.
      const list = FIELDS.map((f) => `json_extract(value, '$.${f}')`);
      const jobs = (d) => [
        ...(plan.add.length ? [d.prepare(`INSERT INTO members (${FIELDS.join(', ')}, created, created_by, updated, updated_by) SELECT ${list.join(', ')}, ?, ?, ?, ? FROM json_each(?)`).bind(now, by, now, by, JSON.stringify(plan.add))] : []),
        ...(plan.update.length ? [d.prepare(`UPDATE members SET ${FIELDS.map((f) => `${f} = json_extract(j.value, '$.${f}')`).join(', ')}, updated = ?, updated_by = ? FROM json_each(?) AS j WHERE members.id = json_extract(j.value, '$.id')`).bind(now, by, JSON.stringify(plan.update))] : []),
      ];
      if (plan.add.length || plan.update.length) await query(env, (d) => d.batch([...jobs(d), log(d, 'imported', '', `${plan.add.length} added, ${plan.update.length} changed`)]));
      done = { imported: { added: plan.add.length, changed: plan.update.length, same: plan.same, problems: plan.problems } };
    } else return refuse(400, 'Unknown action.');
  }
  const [people, log] = await query(env, (d) => d.batch([
    d.prepare(`SELECT id, ${FIELDS.join(', ')}, updated, updated_by FROM members ORDER BY name COLLATE NOCASE, id`),
    d.prepare('SELECT at, who, action, name, note FROM members_log ORDER BY id DESC LIMIT 30'),
  ]));
  return reply({ ok: true, connected: true, today: today(), help_requests: Boolean(env.HELP_REQUESTS ?? env.NEEDS), people: people.results.map(person), log: log.results, ...done });
}
