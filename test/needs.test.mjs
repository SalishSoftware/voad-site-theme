// Needs board: who sees what, and that only the right people can change it. Runs the real Worker with an in-memory database.
//   node --test test/
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';

const SITE = 'https://wa.example';
const SECRET = 'test-secret';
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => true } };

/** Enough of Cloudflare D1 for the Worker. */
function d1() {
  const sql = new DatabaseSync(':memory:');
  const prepare = (text, args = []) => {
    const go = () => {
      const s = sql.prepare(text);
      if (/^\s*select/i.test(text)) return { results: s.all(...args), meta: { changes: 0 } };
      const r = s.run(...args);
      return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    };
    return { bind: (...a) => prepare(text, a), run: async () => go(), all: async () => go(), first: async () => go().results[0] ?? null, go };
  };
  return { prepare, batch: async (list) => list.map((s) => s.go()), sql };
}

const incidents = [
  { id: 'practice-fire', name: 'Practice fire', status: 'active', exercise: true },
  { id: 'real-flood', name: 'Real flood', status: 'active', exercise: false },
  { id: 'old-practice', name: 'Old practice', status: 'closed', exercise: true },
];
const sample = { incident: 'practice-fire', kinds: ['housing', 'cleanup'], summary: 'Two families need a place', area: 'Carson', households: 2, details: 'Near the school', contact: { name: 'Pat Example', phone: '509-555-0142', email: 'pat@example.com' }, source: 'County EOC' };
let env, sent, waiting;
beforeEach(() => {
  sent = [];
  waiting = [];
  env = {
    EDITOR_REPO: 'x/y', SITE_NAME: 'Test VOAD', SIGNIN: 'email', SIGNIN_FROM: 'sign-in@example.com', SESSION_SECRET: SECRET, NEEDS: 'exercise', FORMS_DB: d1(),
    EDITORS: JSON.stringify([{ email: 'web@example.com', name: 'Web', admin: true }]),
    MEMBERS: JSON.stringify([
      { name: 'Chris', email: 'chris@example.com', org: 'State VOAD', needs: true },
      { name: 'Ana', email: 'ana@example.com', org: 'Helping Hands' },
      { name: 'Abe', email: 'abe@example.com', org: 'helping hands.' },
      { name: 'Bo', email: 'bo@example.com', org: 'Other Org' },
      { name: 'No Org 1', email: 'n1@example.com' },
      { name: 'No Org 2', email: 'n2@example.com' },
      { name: 'Lapsed', email: 'old@example.com', org: 'Helping Hands', needs: true, until: '2020-01-01' },
    ]),
    EMAIL: { send: async (m) => { sent.push(m); } },
    ASSETS: { fetch: async (r) => {
      const { pathname } = new URL(r.url);
      if (pathname === '/voad-feed/v1.json') return Response.json({ incidents });
      if (pathname === '/admin/needs-exercise.json') return Response.json({ needs: [sample, { ...sample, kinds: ['feeding'], summary: 'Meals' }] });
      return new Response('', { status: 404 });
    } },
  };
});

const b64 = (s) => Buffer.from(s).toString('base64url');
function cookie(email, kind = 'member') {
  const body = `${b64(email)}.${Math.floor(Date.now() / 1000) + 600}`;
  const mac = createHmac('sha256', SECRET).update(`${kind === 'member' ? 'msession' : 'session'}|${body}`).digest('base64url');
  return kind === 'member' ? `member_session=m1.${body}.${mac}` : `admin_session=v1.${body}.${mac}`;
}
async function call(path, { as, kind, body, origin = SITE, method } = {}) {
  const res = await worker.fetch(new Request(SITE + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { ...(as ? { Cookie: cookie(as, kind) } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(origin ? { Origin: origin } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env, { waitUntil: (p) => waiting.push(p) });
  await Promise.all(waiting);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, data, text, headers: res.headers };
}
const BOARD = '/api/members/needs';
const board = (as, body, more) => call(BOARD, { as, body, ...more });
const contactIn = (text) => /Pat Example|555-0142|pat@example\.com/.test(text);

test('signed-out, tampered and lapsed visitors get nothing', async () => {
  assert.equal((await call(BOARD)).status, 401);
  assert.equal((await board('old@example.com')).status, 401);
  assert.equal((await board('stranger@example.com')).status, 401);
  assert.equal((await call(BOARD, { body: { action: 'reset' } })).status, 401);
});

test('off without NEEDS, or with an unknown value', async () => {
  for (const v of [undefined, '', 'yes']) {
    env.NEEDS = v;
    assert.equal((await board('chris@example.com')).status, 404);
    assert.equal((await call('/api/needs')).status, 404);
  }
});

test('samples load, one need per kind of help', async () => {
  const { data, headers } = await board('chris@example.com');
  assert.equal(data.needs.length, 3);
  assert.equal(data.me.coordinator, true);
  assert.deepEqual(data.incidents.map((i) => i.id), ['practice-fire']);
  assert.match(headers.get('Cache-Control'), /no-store/);
});

test('the public list has no details, contact, source or organization', async () => {
  const id = (await board('ana@example.com')).data.needs[0].id;
  await board('ana@example.com', { action: 'claim', id });
  const { data, text } = await call('/api/needs');
  assert.equal(data.needs.length, 3);
  assert.deepEqual(Object.keys(data.needs[0]).sort(), ['area', 'households', 'incident', 'kind', 'kind_label', 'people', 'status', 'summary', 'urgent']);
  assert.ok(!contactIn(text) && !/Near the school|County EOC|Helping Hands|ana@/.test(text));
});

test('a contact shows only to coordinators and the organization holding the claim', async () => {
  const before = await board('ana@example.com');
  assert.ok(!contactIn(before.text) && !/County EOC/.test(before.text));
  const id = before.data.needs[0].id;
  const find = (r) => r.data.needs.find((n) => n.id === id);
  assert.equal(find(await board('ana@example.com', { action: 'claim', id })).contact.name, 'Pat Example');
  assert.ok(contactIn((await board('abe@example.com')).text), 'a colleague at the same organization sees it');
  assert.ok(contactIn((await board('chris@example.com')).text));
  assert.ok(!contactIn((await board('bo@example.com')).text), 'another organization does not');
  assert.ok(!contactIn((await board('web@example.com', undefined, { kind: 'editor' })).text), 'an editor who is not a coordinator does not');
  await board('ana@example.com', { action: 'release', id });
  assert.ok(!contactIn((await board('ana@example.com')).text), 'gone after releasing');
});

test('members with no organization do not share claims', async () => {
  const id = (await board('n1@example.com')).data.needs[0].id;
  await board('n1@example.com', { action: 'claim', id });
  assert.ok(contactIn((await board('n1@example.com')).text));
  assert.ok(!contactIn((await board('n2@example.com')).text));
});

test('one claim wins, and others cannot release or finish it', async () => {
  const id = (await board('ana@example.com')).data.needs[0].id;
  const both = await Promise.all([board('ana@example.com', { action: 'claim', id }), board('bo@example.com', { action: 'claim', id })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const loser = both[0].status === 200 ? 'bo@example.com' : 'ana@example.com';
  for (const action of ['release', 'handled', 'withdraw']) assert.equal((await board(loser, { action, id })).status, 403);
  assert.equal((await board('chris@example.com', { action: 'handled', id })).status, 200);
  assert.equal((await board('ana@example.com', { action: 'claim', id })).status, 409);
});

test('only coordinators add, withdraw and reset; only from this site', async () => {
  const add = { action: 'add', ...sample, consent: true };
  for (const body of [add, { action: 'reset' }, { action: 'withdraw', id: 1 }]) assert.equal((await board('ana@example.com', body)).status, 403);
  assert.equal((await board('chris@example.com', add, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await board('chris@example.com', add, { origin: null })).status, 403);
  assert.equal((await board('chris@example.com', add)).data.needs.length, 2, 'an empty board gets no samples once something is added');
  assert.equal((await board('chris@example.com', { action: 'reset' })).data.needs.length, 3);
});

test('an exercise board refuses real incidents, phones and emails, and contacts without consent', async () => {
  const add = (more) => board('chris@example.com', { action: 'add', ...sample, consent: true, ...more });
  assert.equal((await add({ incident: 'real-flood' })).status, 400);
  assert.equal((await add({ incident: 'old-practice' })).status, 400);
  assert.match((await add({ contact: { phone: '206-463-1234' } })).data.message, /made-up phone/);
  assert.match((await add({ contact: { email: 'someone@gmail.com' } })).data.message, /made-up email/);
  assert.match((await add({ consent: false })).data.message, /agreed/);
  assert.equal((await add({ contact: {}, consent: false })).status, 200);
  assert.equal((await add({ kinds: ['nonsense'] })).status, 400);
});

test('live mode takes real incidents, keeps exercise needs out, has no samples or reset', async () => {
  await board('chris@example.com');
  env.NEEDS = 'live';
  const r = await board('chris@example.com');
  assert.equal(r.data.needs.length, 0);
  assert.equal((await board('chris@example.com', { action: 'reset' })).status, 403);
  assert.equal((await board('chris@example.com', { action: 'add', ...sample, incident: 'real-flood', consent: true, contact: { phone: '206-463-1234' } })).status, 200);
  assert.equal((await call('/api/needs')).data.needs.length, 2);
});

test('emails go to coordinators or the override, marked EXERCISE, without the contact', async () => {
  const id = (await board('ana@example.com')).data.needs[0].id;
  await board('ana@example.com', { action: 'claim', id, note: 'We can start Friday' });
  assert.deepEqual(sent[0].to, ['chris@example.com']);
  assert.match(sent[0].subject, /^EXERCISE: Need claimed/);
  assert.match(sent[0].text, /We can start Friday/);
  assert.ok(!contactIn(JSON.stringify(sent)));
  env.NEEDS_NOTIFY_TO = 'try@example.com';
  await board('ana@example.com', { action: 'handled', id });
  assert.deepEqual(sent[1].to, ['try@example.com']);
});

test('a failed email does not undo the claim', async () => {
  env.EMAIL.send = async () => { throw new Error('mail is down'); };
  const id = (await board('ana@example.com')).data.needs[0].id;
  assert.equal((await board('ana@example.com', { action: 'claim', id })).status, 200);
});

test('contacts are erased 30 days after a need is handled', async () => {
  const id = (await board('ana@example.com')).data.needs[0].id;
  await board('ana@example.com', { action: 'claim', id });
  await board('ana@example.com', { action: 'handled', id });
  const stored = () => env.FORMS_DB.sql.prepare('SELECT contact FROM needs WHERE id = ?').get(id).contact;
  await board('ana@example.com');
  assert.ok(stored());
  env.FORMS_DB.sql.prepare('UPDATE needs SET closed_at = ? WHERE id = ?').run(new Date(Date.now() - 31 * 86400_000).toISOString(), id);
  await board('ana@example.com');
  assert.equal(stored(), null);
});
