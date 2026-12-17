// Needs board (0.24.0, D6): a coordinator enters what families need after a disaster, member organizations claim a
// need, and mark it handled. Kept in the site's database (the FORMS_DB D1 binding), because it changes by the minute.
//
// On only where wrangler.jsonc has the var NEEDS:
//   "exercise"  practice only. Needs can be added only to incidents marked Exercise; contact phones must be fictional
//               (555-01xx) and emails at example.com/.org/.net; sample needs (src/data/needs-exercise.json) load by themselves.
//   "live"      real needs, for incidents that are not exercises.
// NEEDS_NOTIFY_TO (optional): all board emails go here instead of to the coordinators (while trying it out).
//
// Who sees what is decided in src/lib/needs.mjs, which this Worker runs (never by page script):
//   everyone            GET /api/needs: kind of help, summary, place, counts and status of open and claimed needs; for a need
//                       of fewer than 5 households, only the kind of help and the county
//   signed-in members   also the details and which organization claimed it
//   the organization that has claimed it (until it is released)
//                       also the contact at the agency that reported it, and the family's contact if there is one
//   the agency that reported it, and coordinators
//                       everything; they can also edit it and take it off the board
// Coordinators can move that line for one incident (the levels tight, standard and open), never as far as the public.
// Coordinators are the members marked "Needs board coordinator" (Site tools > Members). Someone belongs to the agency or to the
// claiming organization when the members list gives them that organization.
// Contacts are erased 30 days after a need is handled or withdrawn. Emails never carry a contact.

import { fromCache, toCache } from './cache.js';
import { categoryLabel } from '../src/lib/network.mjs';
import { EDITABLE, LEVELS, forPerson, forPublic, holds, levelNow, readLevel, readNeed, reported } from '../src/lib/needs.mjs';
import { coordinatorEmails, memberByEmail } from './members.js';

const KEEP_CONTACT_DAYS = 30;
const PUBLIC_TTL = 30;
const PRIVATE = { headers: { 'Cache-Control': 'private, no-store' } };
const mode = (env) => (['exercise', 'live'].includes(env.NEEDS) ? env.NEEDS : '');
export const needsOn = (env) => Boolean(mode(env) && env.FORMS_DB && env.MEMBERS !== undefined);

const line = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const fail = (status, message) => Response.json({ ok: false, message }, { status, ...PRIVATE });

// Added in 0.32.0. A board made before that gets these columns the first time it is used.
const NEW_COLUMNS = ["county TEXT NOT NULL DEFAULT ''", 'agency_org TEXT', 'agency TEXT', 'share_wide INTEGER NOT NULL DEFAULT 0', 'approved_at TEXT'];
async function db(env) {
  const d = env.FORMS_DB;
  const ready = () => d.batch([
    d.prepare(`CREATE TABLE IF NOT EXISTS needs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, exercise INTEGER NOT NULL, incident TEXT NOT NULL, kind TEXT NOT NULL,
      summary TEXT NOT NULL, area TEXT NOT NULL, households INTEGER NOT NULL DEFAULT 0, people INTEGER NOT NULL DEFAULT 0,
      urgent INTEGER NOT NULL DEFAULT 0, details TEXT, contact TEXT, source TEXT, status TEXT NOT NULL DEFAULT 'open',
      claimed_org TEXT, claimed_name TEXT, claimed_email TEXT, claimed_at TEXT, claim_note TEXT, closed_at TEXT,
      created TEXT NOT NULL, created_by TEXT, updated TEXT NOT NULL, ${NEW_COLUMNS.join(', ')})`),
    d.prepare(`CREATE TABLE IF NOT EXISTS needs_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, need INTEGER NOT NULL, exercise INTEGER NOT NULL, at TEXT NOT NULL, who TEXT, org TEXT, action TEXT NOT NULL, note TEXT)`),
    d.prepare(`CREATE TABLE IF NOT EXISTS needs_privacy (
      exercise INTEGER NOT NULL, incident TEXT NOT NULL, level TEXT NOT NULL, before TEXT NOT NULL DEFAULT '', until TEXT NOT NULL DEFAULT '',
      why TEXT NOT NULL, who TEXT, at TEXT NOT NULL, PRIMARY KEY (exercise, incident))`),
    d.prepare(`UPDATE needs SET contact = NULL, agency = NULL WHERE (contact IS NOT NULL OR agency IS NOT NULL) AND status IN ('handled', 'withdrawn') AND closed_at < ?`)
      .bind(new Date(Date.now() - KEEP_CONTACT_DAYS * 86400_000).toISOString()),
  ]);
  try { await ready(); } catch (e) {
    if (!/no such column/i.test(String(e?.message ?? e))) throw e;
    try {
      await d.batch([...NEW_COLUMNS.map((c) => d.prepare(`ALTER TABLE needs ADD COLUMN ${c}`)), d.prepare('UPDATE needs SET agency_org = source')]);
    } catch (e2) { if (!/duplicate column/i.test(String(e2?.message ?? e2))) throw e2; } // another request was first
    await ready();
  }
  return d;
}

const asset = async (request, env, path) => {
  const res = await env.ASSETS.fetch(new Request(new URL(path, request.url)));
  return res.ok ? res.json().catch(() => null) : null;
};
/** The incidents a need can be for now: the site's own, not closed, exercises only in exercise mode (and never in live mode). */
async function boardIncidents(request, env) {
  const feed = await asset(request, env, '/voad-feed/v1.json');
  const exercise = mode(env) === 'exercise';
  return (feed?.incidents ?? []).filter((i) => i.status !== 'closed' && Boolean(i.exercise) === exercise).map((i) => ({ id: i.id, name: i.name }));
}

const COLUMNS = ['exercise', 'incident', 'kind', ...Object.keys(EDITABLE), 'created', 'created_by', 'updated'];
const insertNeed = (d, n, exercise, who, now) => {
  const row = { ...n, exercise: exercise ? 1 : 0, created: now, created_by: who, updated: now };
  return d.prepare(`INSERT INTO needs (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})`).bind(...COLUMNS.map((c) => row[c]));
};

async function loadSamples(request, env, d, incidents) {
  const list = ((await asset(request, env, '/admin/needs-exercise.json'))?.needs ?? []);
  const now = Date.now();
  const jobs = [];
  for (const [i, raw] of list.entries()) {
    const incident = incidents.find((x) => x.id === raw.incident);
    const { needs } = incident ? readNeed({ ...raw, consent: true }, true) : {};
    for (const n of needs ?? []) jobs.push(insertNeed(d, n, true, 'Sample', new Date(now - (list.length - i) * 60_000).toISOString()));
  }
  if (jobs.length) await d.batch(jobs);
}

/** GET /api/needs: for the public incidents page. No details, contacts or organizations. */
export async function publicNeeds(request, env, ctx) {
  const key = new Request(new URL('/api/needs', request.url));
  const hit = await fromCache(key);
  if (hit) return hit;
  const d = await db(env);
  const exercise = mode(env) === 'exercise';
  const open = new Set((await boardIncidents(request, env)).map((i) => i.id));
  const { results } = await d.prepare(`SELECT incident, kind, summary, area, county, households, people, urgent, status FROM needs
    WHERE exercise = ? AND status IN ('open', 'claimed') ORDER BY status DESC, urgent DESC, id DESC LIMIT 300`).bind(exercise ? 1 : 0).all();
  const response = Response.json({
    mode: mode(env),
    needs: results.filter((n) => open.has(n.incident)).map(forPublic),
  }, { headers: { 'Cache-Control': `public, max-age=${PUBLIC_TTL}`, 'Access-Control-Allow-Origin': '*' } }); // wavoad.org shows wa.voad.net's pages
  ctx.waitUntil(toCache(key, response));
  return response;
}

/** The signed-in person on the board: an editor's session has no organization, so look them up in the members list. */
async function boardPerson(env, who) {
  const listed = await memberByEmail(env, who.email);
  return { name: who.name, email: who.email, org: line(listed?.org ?? who.org, 160), member: Boolean(listed), coordinator: listed?.needs === true };
}
/** Tells the coordinators; a change, an approval or a withdrawal also goes to the person who claimed the need. */
async function notify(request, env, siteName, me, n, action, note, waiting = false) {
  const exercise = Boolean(n.exercise);
  const override = String(env.NEEDS_NOTIFY_TO ?? '').split(/[\s,;]+/).filter((a) => a.includes('@'));
  const holder = ['edit', 'approve', 'withdraw'].includes(action) && n.status === 'claimed' ? [n.claimed_email] : [];
  const to = override.length ? override : [...new Set([...(action === 'approve' ? [] : await coordinatorEmails(env)), ...holder])].filter((a) => a && (a !== me.email || !['edit', 'approve', 'withdraw'].includes(action)));
  if (!to.length || !env.EMAIL?.send || !env.SIGNIN_FROM) return;
  const org = me.org || me.name;
  const did = { claim: 'claimed', release: 'released', handled: 'marked as handled', edit: 'updated', approve: 'approved the claim on', withdraw: 'took off the board' }[action];
  const origin = new URL(request.url).origin;
  await env.EMAIL.send({
    from: { email: env.SIGNIN_FROM, name: `${siteName} needs board` },
    to,
    subject: `${exercise ? 'EXERCISE: ' : ''}${{ approve: 'Claim approved', withdraw: 'Need taken off the board' }[action] ?? `Need ${did}`}: ${categoryLabel(n.kind)}, ${n.area || n.county}`,
    text: `${exercise ? 'EXERCISE. This is practice; no family is real.\n\n' : ''}${org} (${me.name}) ${did} this need:\n\n${categoryLabel(n.kind)}\n${n.summary}\n${[n.area, n.county].filter(Boolean).join(', ')}\n${note ? `\nNote: ${note}\n` : ''}${action === 'release' ? '\nIt is open again for another organization.\n' : ''}${waiting ? '\nThis claim is waiting for a coordinator to approve it.\n' : ''}\nNeeds board (sign in to see details): ${origin}/members/needs/`,
  });
}

/** /api/members/needs (GET the board, POST one action). who: the signed-in member; the caller has checked the session. */
export async function memberNeeds(request, env, ctx, { siteName, who }) {
  const me = await boardPerson(env, who);
  const exercise = mode(env) === 'exercise';
  const d = await db(env);
  const incidents = await boardIncidents(request, env);
  const flag = exercise ? 1 : 0;
  const settings = async () => new Map((await d.prepare('SELECT * FROM needs_privacy WHERE exercise = ?').bind(flag).all()).results.map((r) => [r.incident, r]));

  if (request.method === 'POST') {
    // Only this site's own page may change the board.
    if (request.headers.get('Origin') !== new URL(request.url).origin) return fail(403, 'Not from this site.');
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return fail(400, 'That could not be read. Please try again.');
    const now = new Date().toISOString();
    const log = (need, action, note = '') => d.prepare('INSERT INTO needs_log (need, exercise, at, who, org, action, note) VALUES (?,?,?,?,?,?,?)').bind(need, flag, now, me.email, me.org, action, note);
    const coordinatorOnly = ['add', 'approve', 'privacy', 'reset'].includes(body.action);
    if (coordinatorOnly && !me.coordinator) return fail(403, 'Only a needs board coordinator can do that.');

    if (body.action === 'add') {
      const { needs, error } = readNeed(body, exercise);
      if (error) return fail(400, error);
      if (!incidents.some((i) => i.id === needs[0].incident)) return fail(400, 'Choose an incident.');
      const done = await d.batch(needs.map((n) => insertNeed(d, n, exercise, me.email, now)));
      await d.batch(done.map((r) => log(r.meta.last_row_id, 'added')));
    } else if (body.action === 'reset') {
      if (!exercise) return fail(403, 'Only an exercise board can be reset.');
      await d.batch([d.prepare('DELETE FROM needs WHERE exercise = 1'), d.prepare('DELETE FROM needs_log WHERE exercise = 1'), d.prepare('DELETE FROM needs_privacy WHERE exercise = 1')]);
      // The samples load again below, because the board is now empty.
    } else if (body.action === 'privacy') {
      if (!incidents.some((i) => i.id === body.incident)) return fail(400, 'Choose an incident.');
      const old = (await settings()).get(body.incident);
      const { error, ...set } = readLevel(body, old);
      if (error) return fail(400, error);
      await d.batch([
        d.prepare('INSERT OR REPLACE INTO needs_privacy (exercise, incident, level, before, until, why, who, at) VALUES (?,?,?,?,?,?,?,?)').bind(flag, body.incident, set.level, set.before, set.until, set.why, me.name, now),
        log(0, 'privacy', `${body.incident}: ${levelNow(old)} to ${set.level}${set.until ? ` until ${set.until}` : ''}. ${set.why}`),
      ]);
    } else if (body.action === 'edit') {
      const n = await d.prepare('SELECT * FROM needs WHERE id = ? AND exercise = ?').bind(Math.floor(Number(body.id)) || 0, flag).first();
      if (!n) return fail(404, 'That need is no longer on the board.');
      if (!me.coordinator && !reported(me, n)) return fail(403, 'Only the agency that reported this need, or a coordinator, can change it.');
      // An agency can't hand its need to another organization: that would show the family's contact to them.
      const { needs, error } = readNeed({ ...body, kinds: [n.kind], incident: n.incident, agency: { ...body.agency, org: me.coordinator ? body.agency?.org : n.agency_org } }, exercise);
      if (error) return fail(400, error);
      const fields = Object.keys(EDITABLE).filter((f) => (needs[0][f] ?? '') !== (n[f] ?? ''));
      if (fields.length) {
        // body.updated is the version the form started from, so nobody's newer change is written over.
        const { meta } = await d.prepare(`UPDATE needs SET ${fields.map((f) => `${f} = ?`).join(', ')}, updated = ? WHERE id = ? AND status IN ('open', 'claimed') AND updated = ?`)
          .bind(...fields.map((f) => needs[0][f]), now, n.id, String(body.updated ?? '')).run();
        if (!meta.changes) return fail(409, 'Someone else has just changed this need. Your changes were not saved. Please open it again.');
        const note = `Changed: ${fields.map((f) => EDITABLE[f]).join(', ')}`; // what changed, never the details themselves
        await log(n.id, 'edit', note).run();
        ctx.waitUntil(notify(request, env, siteName, me, { ...n, ...needs[0] }, 'edit', note).catch((e) => console.error('Needs board email failed', e)));
      }
    } else if (['claim', 'approve', 'release', 'handled', 'withdraw'].includes(body.action)) {
      const id = Math.floor(Number(body.id)) || 0;
      const n = await d.prepare('SELECT * FROM needs WHERE id = ? AND exercise = ?').bind(id, flag).first();
      if (!n) return fail(404, 'That need is no longer on the board.');
      const note = line(body.note, 300);
      let run, waiting = false;
      // Each change names the status (and holder) it expects, so two people pressing at once can't both win.
      if (body.action === 'claim') {
        run = d.prepare(`UPDATE needs SET status = 'claimed', approved_at = NULL, claimed_org = ?, claimed_name = ?, claimed_email = ?, claimed_at = ?, claim_note = ?, updated = ? WHERE id = ? AND status = 'open'`)
          .bind(me.org || me.name, me.name, me.email, now, note, now, id);
        waiting = !me.coordinator && levelNow((await settings()).get(n.incident)) === 'tight';
      } else if (body.action === 'approve') {
        run = d.prepare(`UPDATE needs SET approved_at = ?, updated = ? WHERE id = ? AND status = 'claimed' AND claimed_email = ? AND claimed_at = ?`).bind(now, now, id, n.claimed_email, n.claimed_at);
      } else if (body.action === 'withdraw') {
        if (!me.coordinator && !reported(me, n)) return fail(403, 'Only the agency that reported this need, or a coordinator, can take it off the board.');
        run = d.prepare(`UPDATE needs SET status = 'withdrawn', closed_at = ?, updated = ? WHERE id = ? AND status IN ('open', 'claimed')`).bind(now, now, id);
      } else {
        if (!me.coordinator && !holds(me, n)) return fail(403, 'Only the organization that claimed this need, or a coordinator, can do that.');
        run = body.action === 'release'
          ? d.prepare(`UPDATE needs SET status = 'open', claimed_org = NULL, claimed_name = NULL, claimed_email = NULL, claimed_at = NULL, claim_note = NULL, approved_at = NULL, updated = ? WHERE id = ? AND status = 'claimed' AND claimed_email = ?`).bind(now, id, n.claimed_email)
          : d.prepare(`UPDATE needs SET status = 'handled', closed_at = ?, updated = ? WHERE id = ? AND status = 'claimed' AND claimed_email = ?`).bind(now, now, id, n.claimed_email);
      }
      const { meta } = await run.run();
      if (!meta.changes) return fail(409, body.action === 'claim' ? 'Another organization has just claimed this need.' : 'This need has just changed. The list is up to date now.');
      await log(id, body.action, note).run();
      ctx.waitUntil(notify(request, env, siteName, me, n, body.action, note, waiting).catch((e) => console.error('Needs board email failed', e)));
    } else return fail(400, 'Unknown action.');
    ctx.waitUntil(caches.default.delete(new Request(new URL('/api/needs', request.url))));
  } else if (request.method !== 'GET') return fail(405, 'Not allowed.');

  const all = () => d.prepare('SELECT * FROM needs WHERE exercise = ? ORDER BY urgent DESC, id DESC LIMIT 500').bind(flag).all();
  let { results } = await all();
  if (exercise && !results.length) {
    await loadSamples(request, env, d, incidents);
    ({ results } = await all());
  }
  const set = await settings();
  const privacy = Object.fromEntries(incidents.map(({ id }) => {
    const row = set.get(id), level = levelNow(row);
    const now = row?.level === level; // false once Open has run out
    return [id, { level, until: now ? row.until : '', ...(me.coordinator && now ? { why: row.why, who: row.who, at: row.at } : {}) }];
  }));
  return Response.json({
    ok: true, mode: mode(env), me: { name: me.name, org: me.org, coordinator: me.coordinator }, incidents, privacy, levels: LEVELS, keep_days: KEEP_CONTACT_DAYS,
    needs: results.map((n) => forPerson(me, n, levelNow(set.get(n.incident)))),
  }, PRIVATE);
}
