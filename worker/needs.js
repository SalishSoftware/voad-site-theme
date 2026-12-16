// Needs board (0.24.0, D6): a coordinator enters what families need after a disaster, member organizations claim a
// need, and mark it handled. Kept in the site's database (the FORMS_DB D1 binding), because it changes by the minute.
//
// On only where wrangler.jsonc has the var NEEDS:
//   "exercise"  practice only. Needs can be added only to incidents marked Exercise; contact phones must be fictional
//               (555-01xx) and emails at example.com/.org/.net; sample needs (src/data/needs-exercise.json) load by themselves.
//   "live"      real needs, for incidents that are not exercises.
// NEEDS_NOTIFY_TO (optional): all board emails go here instead of to the coordinators (while trying it out).
//
// Who sees what (decided here, never by page script):
//   everyone            GET /api/needs: kind of help, summary, area, counts and status of open and claimed needs
//   signed-in members   also the details and which organization claimed it
//   coordinators, and the organization that has claimed it (until it is released)
//                       also the family's contact, and where the need came from
// Coordinators are the members marked "Needs board coordinator" (member-people.json, needs_coordinator).
// Contacts are erased 30 days after a need is handled or withdrawn. Emails never carry a family's contact.

import { CATEGORIES, categoryLabel } from '../src/lib/network.mjs';
import { memberEntries } from './email-signin.js';

const KEEP_CONTACT_DAYS = 30;
const PUBLIC_TTL = 30;
const PRIVATE = { headers: { 'Cache-Control': 'private, no-store' } };
const KINDS = new Set(CATEGORIES.map((c) => c.id));
const mode = (env) => (['exercise', 'live'].includes(env.NEEDS) ? env.NEEDS : '');
export const needsOn = (env) => Boolean(mode(env) && env.FORMS_DB && env.MEMBERS !== undefined);

const line = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const block = (s, n) => String(s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, n);
const count = (v) => { const n = Math.floor(Number(v)); return n > 0 ? Math.min(n, 99999) : 0; };
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const fail = (status, message) => Response.json({ ok: false, message }, { status, ...PRIVATE });

async function db(env) {
  const d = env.FORMS_DB;
  await d.batch([
    d.prepare(`CREATE TABLE IF NOT EXISTS needs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, exercise INTEGER NOT NULL, incident TEXT NOT NULL, kind TEXT NOT NULL,
      summary TEXT NOT NULL, area TEXT NOT NULL, households INTEGER NOT NULL DEFAULT 0, people INTEGER NOT NULL DEFAULT 0,
      urgent INTEGER NOT NULL DEFAULT 0, details TEXT, contact TEXT, source TEXT, status TEXT NOT NULL DEFAULT 'open',
      claimed_org TEXT, claimed_name TEXT, claimed_email TEXT, claimed_at TEXT, claim_note TEXT, closed_at TEXT,
      created TEXT NOT NULL, created_by TEXT, updated TEXT NOT NULL)`),
    d.prepare(`CREATE TABLE IF NOT EXISTS needs_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, need INTEGER NOT NULL, exercise INTEGER NOT NULL, at TEXT NOT NULL, who TEXT, org TEXT, action TEXT NOT NULL, note TEXT)`),
    d.prepare(`UPDATE needs SET contact = NULL WHERE contact IS NOT NULL AND status IN ('handled', 'withdrawn') AND closed_at < ?`)
      .bind(new Date(Date.now() - KEEP_CONTACT_DAYS * 86400_000).toISOString()),
  ]);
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

const insertNeed = (d, n, exercise, who, now) => d.prepare(`INSERT INTO needs
  (exercise, incident, kind, summary, area, households, people, urgent, details, contact, source, created, created_by, updated)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  .bind(exercise ? 1 : 0, n.incident, n.kind, n.summary, n.area, n.households, n.people, n.urgent ? 1 : 0, n.details, n.contact ? JSON.stringify(n.contact) : null, n.source, now, who, now);

/** What a coordinator typed, checked: { needs } (one per kind of help, so different groups can each take one) or { error }. */
function readNeed(body, exercise) {
  const kinds = [...new Set([].concat(body.kinds ?? []).filter((k) => KINDS.has(k)))];
  if (!kinds.length) return { error: 'Choose at least one kind of help.' };
  const summary = line(body.summary, 200), area = line(body.area, 120);
  if (!summary) return { error: 'Write a short summary.' };
  if (!area) return { error: 'Write the town or county.' };
  const c = body.contact ?? {};
  const contact = { name: line(c.name, 120), phone: line(c.phone, 40), email: line(c.email, 200).toLowerCase(), address: line(c.address, 250) };
  const hasContact = Object.values(contact).some(Boolean);
  if (hasContact && body.consent !== true) return { error: 'Tick the box to say the family agreed to share their contact details, or leave the contact fields empty.' };
  if (contact.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact.email)) return { error: 'The contact email needs a whole address.' };
  const details = block(body.details, 2000), source = line(body.source, 200);
  if (exercise) {
    const digits = contact.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (contact.phone && !/^(\d{3})?55501\d\d$/.test(digits)) return { error: 'This board is for exercises only. Use a made-up phone number such as 360-555-0123 (555-0100 to 555-0199).' };
    if (contact.email && !/@example\.(com|org|net)$/.test(contact.email)) return { error: 'This board is for exercises only. Use a made-up email address such as name@example.com.' };
  }
  const shared = { incident: line(body.incident, 80), summary, area, households: count(body.households), people: count(body.people), urgent: body.urgent === true, details, source };
  return { needs: kinds.map((kind) => ({ ...shared, kind, contact: hasContact ? contact : null })) };
}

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

/** GET /api/needs: for the public incidents page. No details, contacts, organizations or sources. */
export async function publicNeeds(request, env, ctx) {
  const key = new Request(new URL('/api/needs', request.url));
  const hit = await caches.default.match(key);
  if (hit) return hit;
  const d = await db(env);
  const exercise = mode(env) === 'exercise';
  const open = new Set((await boardIncidents(request, env)).map((i) => i.id));
  const { results } = await d.prepare(`SELECT incident, kind, summary, area, households, people, urgent, status FROM needs
    WHERE exercise = ? AND status IN ('open', 'claimed') ORDER BY status DESC, urgent DESC, id DESC LIMIT 300`).bind(exercise ? 1 : 0).all();
  const response = Response.json({
    mode: mode(env),
    needs: results.filter((n) => open.has(n.incident)).map((n) => ({ ...n, kind_label: categoryLabel(n.kind), urgent: Boolean(n.urgent) })),
  }, { headers: { 'Cache-Control': `public, max-age=${PUBLIC_TTL}`, 'Access-Control-Allow-Origin': '*' } }); // wavoad.org shows wa.voad.net's pages
  ctx.waitUntil(caches.default.put(key, response.clone()));
  return response;
}

/** The signed-in person on the board: an editor's session has no organization, so look them up in the members list. */
function boardPerson(env, who) {
  const today = new Date().toISOString().slice(0, 10);
  const listed = memberEntries(env).find((m) => m.email && m.email === who.email && (!m.until || m.until >= today));
  return { name: who.name, email: who.email, org: line(listed?.org ?? who.org, 160), coordinator: listed?.needs === true };
}
const holds = (me, n) => ['claimed', 'handled'].includes(n.status) && Boolean(n.claimed_email) && (n.claimed_email === me.email || (Boolean(norm(me.org)) && norm(me.org) === norm(n.claimed_org)));

function forPerson(me, n) {
  const mine = holds(me, n);
  const full = me.coordinator || mine;
  return {
    id: n.id, incident: n.incident, kind: n.kind, kind_label: categoryLabel(n.kind), summary: n.summary, area: n.area,
    households: n.households, people: n.people, urgent: Boolean(n.urgent), details: n.details ?? '', status: n.status,
    created: n.created, claimed_org: n.claimed_org ?? '', claimed_at: n.claimed_at ?? '', closed_at: n.closed_at ?? '', mine,
    has_contact: Boolean(n.contact),
    ...(full ? { contact: n.contact ? JSON.parse(n.contact) : null, source: n.source ?? '', claimed_name: n.claimed_name ?? '', claimed_email: n.claimed_email ?? '', claim_note: n.claim_note ?? '' } : {}),
  };
}

async function notify(request, env, siteName, me, n, action, note) {
  const exercise = Boolean(n.exercise);
  const override = String(env.NEEDS_NOTIFY_TO ?? '').split(/[\s,;]+/).filter((a) => a.includes('@'));
  const today = new Date().toISOString().slice(0, 10);
  const coordinators = memberEntries(env).filter((m) => m.needs === true && m.email && (!m.until || m.until >= today)).map((m) => m.email);
  const to = override.length ? override : coordinators;
  if (!to.length || !env.EMAIL?.send || !env.SIGNIN_FROM) return;
  const org = me.org || me.name;
  const did = { claim: 'claimed', release: 'released', handled: 'marked as handled' }[action];
  const origin = new URL(request.url).origin;
  await env.EMAIL.send({
    from: { email: env.SIGNIN_FROM, name: `${siteName} needs board` },
    to,
    subject: `${exercise ? 'EXERCISE: ' : ''}Need ${did}: ${categoryLabel(n.kind)}, ${n.area}`,
    text: `${exercise ? 'EXERCISE. This is practice; no family is real.\n\n' : ''}${org} (${me.name}) ${did} this need:\n\n${categoryLabel(n.kind)}\n${n.summary}\n${n.area}\n${note ? `\nNote: ${note}\n` : ''}${action === 'release' ? '\nIt is open again for another organization.\n' : ''}\nNeeds board (sign in to see details): ${origin}/members/needs/`,
  });
}

/** /api/members/needs (GET the board, POST one action). who: the signed-in member; the caller has checked the session. */
export async function memberNeeds(request, env, ctx, { siteName, who }) {
  const me = boardPerson(env, who);
  const exercise = mode(env) === 'exercise';
  const d = await db(env);
  const incidents = await boardIncidents(request, env);
  const flag = exercise ? 1 : 0;

  if (request.method === 'POST') {
    // Only this site's own page may change the board.
    if (request.headers.get('Origin') !== new URL(request.url).origin) return fail(403, 'Not from this site.');
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return fail(400, 'That could not be read. Please try again.');
    const now = new Date().toISOString();
    const log = (need, action, note = '') => d.prepare('INSERT INTO needs_log (need, exercise, at, who, org, action, note) VALUES (?,?,?,?,?,?,?)').bind(need, flag, now, me.email, me.org, action, note);
    const coordinatorOnly = ['add', 'withdraw', 'reset'].includes(body.action);
    if (coordinatorOnly && !me.coordinator) return fail(403, 'Only a needs board coordinator can do that.');

    if (body.action === 'add') {
      const { needs, error } = readNeed(body, exercise);
      if (error) return fail(400, error);
      if (!incidents.some((i) => i.id === needs[0].incident)) return fail(400, 'Choose an incident.');
      const done = await d.batch(needs.map((n) => insertNeed(d, n, exercise, me.email, now)));
      await d.batch(done.map((r) => log(r.meta.last_row_id, 'added')));
    } else if (body.action === 'reset') {
      if (!exercise) return fail(403, 'Only an exercise board can be reset.');
      await d.batch([d.prepare('DELETE FROM needs WHERE exercise = 1'), d.prepare('DELETE FROM needs_log WHERE exercise = 1')]);
      // The samples load again below, because the board is now empty.
    } else if (['claim', 'release', 'handled', 'withdraw'].includes(body.action)) {
      const id = Math.floor(Number(body.id)) || 0;
      const n = await d.prepare('SELECT * FROM needs WHERE id = ? AND exercise = ?').bind(id, flag).first();
      if (!n) return fail(404, 'That need is no longer on the board.');
      const note = line(body.note, 300);
      let run;
      // Each change names the status (and holder) it expects, so two people pressing at once can't both win.
      if (body.action === 'claim') {
        run = d.prepare(`UPDATE needs SET status = 'claimed', claimed_org = ?, claimed_name = ?, claimed_email = ?, claimed_at = ?, claim_note = ?, updated = ? WHERE id = ? AND status = 'open'`)
          .bind(me.org || me.name, me.name, me.email, now, note, now, id);
      } else if (body.action === 'withdraw') {
        run = d.prepare(`UPDATE needs SET status = 'withdrawn', closed_at = ?, updated = ? WHERE id = ? AND status IN ('open', 'claimed')`).bind(now, now, id);
      } else {
        if (!me.coordinator && !holds(me, n)) return fail(403, 'Only the organization that claimed this need, or a coordinator, can do that.');
        run = body.action === 'release'
          ? d.prepare(`UPDATE needs SET status = 'open', claimed_org = NULL, claimed_name = NULL, claimed_email = NULL, claimed_at = NULL, claim_note = NULL, updated = ? WHERE id = ? AND status = 'claimed' AND claimed_email = ?`).bind(now, id, n.claimed_email)
          : d.prepare(`UPDATE needs SET status = 'handled', closed_at = ?, updated = ? WHERE id = ? AND status = 'claimed' AND claimed_email = ?`).bind(now, now, id, n.claimed_email);
      }
      const { meta } = await run.run();
      if (!meta.changes) return fail(409, body.action === 'claim' ? 'Another organization has just claimed this need.' : 'This need has just changed. The list is up to date now.');
      await log(id, body.action, note).run();
      if (body.action !== 'withdraw') ctx.waitUntil(notify(request, env, siteName, me, n, body.action, note).catch((e) => console.error('Needs board email failed', e)));
    } else return fail(400, 'Unknown action.');
    ctx.waitUntil(caches.default.delete(new Request(new URL('/api/needs', request.url))));
  } else if (request.method !== 'GET') return fail(405, 'Not allowed.');

  const all = () => d.prepare('SELECT * FROM needs WHERE exercise = ? ORDER BY urgent DESC, id DESC LIMIT 500').bind(flag).all();
  let { results } = await all();
  if (exercise && !results.length) {
    await loadSamples(request, env, d, incidents);
    ({ results } = await all());
  }
  return Response.json({
    ok: true, mode: mode(env), me: { name: me.name, org: me.org, coordinator: me.coordinator }, incidents, keep_days: KEEP_CONTACT_DAYS,
    needs: results.map((n) => forPerson(me, n)),
  }, PRIVATE);
}
