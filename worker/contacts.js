// The emergency contacts directory: state agencies, county emergency management offices, disaster organizations and others.
// It lives in the site's database (FORMS_DB, tables `contacts` and `contacts_log`), never in the repo or the site's files.
// Part of the members area ("MEMBERS": "on"); every entry is for signed-in members until someone ticks "Show to the public".
//
//   GET  /api/members/contacts   signed-in members: every entry, every field
//   GET  /api/contacts           anyone: entries marked public, and only the PUBLIC_FIELDS of them
//   GET  /admin/contacts.json    Site tools > Emergency contacts: everything, and the latest changes
//   POST /admin/contacts.json    { action: "save", contact } | { action: "delete", id } | { action: "import", rows, dry }

const PRIVATE = { headers: { 'Cache-Control': 'private, no-store' } };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const IMPORT_MAX = 2000;
export const KINDS = ['state', 'county', 'org', 'other'];

export const TABLES = [
  `CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, name TEXT NOT NULL, area TEXT NOT NULL DEFAULT '', does TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '',
    after_hours TEXT NOT NULL DEFAULT '', person TEXT NOT NULL DEFAULT '', cell TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', checked TEXT NOT NULL DEFAULT '',
    public INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, created_by TEXT, updated TEXT NOT NULL, updated_by TEXT)`,
  `CREATE TABLE IF NOT EXISTS contacts_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, who TEXT, action TEXT NOT NULL, name TEXT, note TEXT)`,
];
const TEXTS = ['kind', 'name', 'area', 'does', 'phone', 'email', 'website', 'after_hours', 'person', 'cell', 'notes', 'checked'];
const FIELDS = [...TEXTS, 'public'];
// What the public may see of an entry marked public. The after-hours line, the person, their cell phone and the notes are for members only.
const PUBLIC_FIELDS = ['kind', 'name', 'area', 'does', 'phone', 'email', 'website', 'checked'];
const LABELS = { kind: 'type', name: 'name', area: 'county or area', does: 'what it does', phone: 'phone', email: 'email', website: 'website', after_hours: 'after-hours line', person: 'contact person', cell: 'cell phone', notes: 'notes', checked: 'last checked', public: 'shown to the public' };
const ORDER = 'ORDER BY area COLLATE NOCASE, name COLLATE NOCASE, id';

const line = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const shape = (r) => ({ ...r, public: Boolean(r.public) });
const reply = (data, status = 200) => Response.json(data, { status, ...PRIVATE });
const refuse = (status, message) => reply({ ok: false, message }, status);

/** Runs a query, making the tables the first time a site needs them. */
async function query(env, run) {
  const d = env.FORMS_DB;
  if (!d) throw new Error('The contacts directory needs the FORMS_DB database');
  try { return await run(d); } catch (e) {
    if (!/no such table/i.test(String(e?.message ?? e))) throw e;
    await d.batch(TABLES.map((t) => d.prepare(t)));
    return run(d);
  }
}

/** For signed-in members (the caller has checked the sign-in). */
export async function memberContacts(env) {
  const { results } = await query(env, (d) => d.prepare(`SELECT ${FIELDS.join(', ')} FROM contacts ${ORDER}`).all());
  return results.map(shape);
}
/** /api/contacts: for anyone. Not kept at Cloudflare, so an entry taken back is gone within a minute. */
export async function publicContacts(request, env) {
  if (!['GET', 'HEAD'].includes(request.method)) return refuse(405, 'Not allowed.');
  const { results } = await query(env, (d) => d.prepare(`SELECT ${PUBLIC_FIELDS.join(', ')} FROM contacts WHERE public = 1 ${ORDER}`).all());
  return Response.json({ ok: true, contacts: results }, { headers: { 'Cache-Control': 'public, max-age=60' } });
}

/** One entry as typed, tidied: { contact } or { error }. */
function readContact(raw) {
  const c = {
    kind: line(raw?.kind, 10), name: line(raw?.name, 160), area: line(raw?.area, 120), does: line(raw?.does, 400), phone: line(raw?.phone, 60),
    email: line(raw?.email, 200), website: line(raw?.website, 300), after_hours: line(raw?.after_hours, 120), person: line(raw?.person, 160), cell: line(raw?.cell, 60),
    notes: line(raw?.notes, 600), checked: line(raw?.checked, 20), public: raw?.public === true ? 1 : 0,
  };
  if (!KINDS.includes(c.kind)) return { error: 'Choose a type: state agency, county, disaster organization or other.' };
  if (!c.name) return { error: 'A name is needed.' };
  if (c.email && !EMAIL.test(c.email)) return { error: `"${c.email}" is not a whole email address.` };
  if (c.website && !(/^https?:\/\//i.test(c.website) && URL.canParse(c.website))) return { error: 'The website must start with https:// or http://.' };
  if (c.checked && !isDate(c.checked)) return { error: `"${c.checked}" is not a date (use year-month-day, such as 2026-12-31).` };
  return { contact: c };
}
const changed = (a, b) => FIELDS.filter((f) => a[f] !== b[f]);
const key = (c) => `${norm(c.kind)}|${norm(c.name)}|${norm(c.area)}`;

/** What a spreadsheet would change. An empty cell erases nothing, nothing is removed, and nothing becomes public (or stops being public). */
function planImport(existing, rows) {
  const byKey = new Map();
  for (const c of existing) byKey.set(key(c), [...(byKey.get(key(c)) ?? []), c]);
  const used = new Set(), add = [], update = [], problems = [];
  let same = 0;
  rows.forEach((raw, i) => {
    const bad = (message) => problems.push({ row: Number(raw?.row) || i + 2, name: line(raw?.name, 160), message });
    const found = byKey.get(key(raw ?? {})) ?? [];
    if (found.length > 1) return bad('More than one entry here has this type, name and area. Change them by hand.');
    const typed = Object.fromEntries(TEXTS.filter((f) => line(raw?.[f], 600)).map((f) => [f, raw[f]]));
    const { contact: c, error } = readContact({ ...(found[0] ? shape(found[0]) : {}), ...typed });
    if (error) return bad(error);
    if (used.has(key(c))) return bad('This entry is in the spreadsheet twice.');
    used.add(key(c));
    if (!found[0]) return void add.push(c);
    const fields = changed(found[0], c);
    if (fields.length) update.push({ ...c, id: found[0].id, changes: fields.map((f) => LABELS[f]) });
    else same++;
  });
  return { add, update, same, problems };
}

/** /admin/contacts.json. who: the signed-in person (email or name), for the record. */
export async function adminContacts(request, env, who) {
  if (!env.FORMS_DB) return reply({ connected: false });
  if (!['GET', 'POST'].includes(request.method)) return refuse(405, 'Not allowed.');
  const by = line(who, 200);
  let done = {};
  if (request.method === 'POST') {
    // Only this site's own Site tools page may change it.
    if (request.headers.get('Origin') !== new URL(request.url).origin) return refuse(403, 'Not from this site.');
    const body = await request.json().catch(() => null);
    const now = new Date().toISOString();
    // The log names what changed, never the old or new contact details.
    const log = (d, action, name, note = '') => d.prepare('INSERT INTO contacts_log (at, who, action, name, note) VALUES (?,?,?,?,?)').bind(now, by, action, name, note);

    if (body?.action === 'save') {
      const { contact: c, error } = readContact(body.contact);
      if (error) return refuse(400, error);
      const id = Math.floor(Number(body.contact.id)) || 0;
      const old = id ? await query(env, (d) => d.prepare('SELECT * FROM contacts WHERE id = ?').bind(id).first()) : null;
      if (id && !old) return refuse(404, 'That entry is no longer on the list.');
      const fields = old ? changed(old, c) : FIELDS;
      if (fields.length) {
        const values = FIELDS.map((f) => c[f]);
        const note = [...(old ? fields.filter((f) => f !== 'public').map((f) => LABELS[f]) : []), ...(c.public !== (old?.public ?? 0) ? [c.public ? 'now shown to the public' : 'no longer shown to the public'] : [])].join(', ');
        await query(env, (d) => d.batch([
          old
            ? d.prepare(`UPDATE contacts SET ${FIELDS.map((f) => `${f} = ?`).join(', ')}, updated = ?, updated_by = ? WHERE id = ?`).bind(...values, now, by, id)
            : d.prepare(`INSERT INTO contacts (${FIELDS.join(', ')}, created, created_by, updated, updated_by) VALUES (${FIELDS.map(() => '?').join(', ')}, ?, ?, ?, ?)`).bind(...values, now, by, now, by),
          log(d, old ? 'changed' : 'added', c.name, note),
        ]));
      }
    } else if (body?.action === 'delete') {
      const id = Math.floor(Number(body.id)) || 0;
      const old = await query(env, (d) => d.prepare('SELECT name FROM contacts WHERE id = ?').bind(id).first());
      if (!old) return refuse(404, 'That entry is no longer on the list.');
      await query(env, (d) => d.batch([d.prepare('DELETE FROM contacts WHERE id = ?').bind(id), log(d, 'deleted', old.name)]));
    } else if (body?.action === 'import') {
      if (!Array.isArray(body.rows) || !body.rows.length) return refuse(400, 'The spreadsheet has no rows.');
      if (body.rows.length > IMPORT_MAX) return refuse(400, `That is more than ${IMPORT_MAX} rows. Split the spreadsheet.`);
      const { results } = await query(env, (d) => d.prepare('SELECT * FROM contacts').all());
      const plan = planImport(results, body.rows);
      if (body.dry !== false) return reply({ ok: true, plan });
      // One statement each, however many rows: the free plan allows 50 queries a request.
      const list = FIELDS.map((f) => `json_extract(value, '$.${f}')`);
      const jobs = (d) => [
        ...(plan.add.length ? [d.prepare(`INSERT INTO contacts (${FIELDS.join(', ')}, created, created_by, updated, updated_by) SELECT ${list.join(', ')}, ?, ?, ?, ? FROM json_each(?)`).bind(now, by, now, by, JSON.stringify(plan.add))] : []),
        ...(plan.update.length ? [d.prepare(`UPDATE contacts SET ${FIELDS.map((f) => `${f} = json_extract(j.value, '$.${f}')`).join(', ')}, updated = ?, updated_by = ? FROM json_each(?) AS j WHERE contacts.id = json_extract(j.value, '$.id')`).bind(now, by, JSON.stringify(plan.update))] : []),
      ];
      if (plan.add.length || plan.update.length) await query(env, (d) => d.batch([...jobs(d), log(d, 'imported', '', `${plan.add.length} added, ${plan.update.length} changed`)]));
      done = { imported: { added: plan.add.length, changed: plan.update.length } };
    } else return refuse(400, 'Unknown action.');
  }
  const [contacts, log] = await query(env, (d) => d.batch([
    d.prepare(`SELECT id, ${FIELDS.join(', ')}, updated, updated_by FROM contacts ${ORDER}`),
    d.prepare('SELECT at, who, action, name, note FROM contacts_log ORDER BY id DESC LIMIT 30'),
  ]));
  return reply({ ok: true, connected: true, today: new Date().toISOString().slice(0, 10), contacts: contacts.results.map(shape), log: log.results, ...done });
}
