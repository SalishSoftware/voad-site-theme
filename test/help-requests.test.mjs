// Help requests: who sees what, and that only the right people can change it. Runs the real Worker with an in-memory database.
//   node --test test/
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { withMembers } from './d1.mjs';
import worker from '../worker/index.js';

const SITE = 'https://wa.example';
const SECRET = 'test-secret';
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => true } };

const incidents = [
  { id: 'practice-fire', name: 'Practice fire', status: 'active', exercise: true },
  { id: 'real-flood', name: 'Real flood', status: 'active', exercise: false },
  { id: 'old-practice', name: 'Old practice', status: 'closed', exercise: true },
];
const sample = { incident: 'practice-fire', kinds: ['housing', 'cleanup'], summary: 'Six families need a place', area: 'Carson', county: 'Skamania County', households: 6, agency: { org: 'County EOC', name: 'Dee Desk', phone: '509-555-0111', email: 'desk@example.com' }, details: 'Near the school', contact: { name: 'Pat Example', phone: '509-555-0142', email: 'pat@example.com' } };
let env, sent, waiting;
beforeEach(() => {
  sent = [];
  waiting = [];
  env = {
    EDITOR_REPO: 'x/y', SITE_NAME: 'Test VOAD', SIGNIN: 'email', SIGNIN_FROM: 'sign-in@example.com', SESSION_SECRET: SECRET, HELP_REQUESTS: 'exercise',
    EDITORS: JSON.stringify([{ email: 'web@example.com', name: 'Web', admin: true }]),
    MEMBERS: 'on',
    FORMS_DB: withMembers([
      { name: 'Chris', email: 'chris@example.com', org: 'State VOAD', coordinator: true },
      { name: 'Ana', email: 'ana@example.com', org: 'Helping Hands' },
      { name: 'Abe', email: 'abe@example.com', org: 'helping hands.' },
      { name: 'Bo', email: 'bo@example.com', org: 'Other Org' },
      { name: 'Eve', email: 'eve@example.com', org: 'County EOC' },
      { name: 'No Org 1', email: 'n1@example.com' },
      { name: 'No Org 2', email: 'n2@example.com' },
      { name: 'Lapsed', email: 'old@example.com', org: 'Helping Hands', coordinator: true, until: '2020-01-01' },
    ]),
    EMAIL: { send: async (m) => { sent.push(m); } },
    ASSETS: { fetch: async (r) => {
      const { pathname } = new URL(r.url);
      if (pathname === '/voad-feed/v1.json') return Response.json({ incidents });
      if (pathname === '/admin/help-requests-exercise.json') return Response.json({ requests: [sample, { ...sample, kinds: ['feeding'], summary: 'Meals' }] });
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
const BOARD = '/api/members/help-requests';
const board = (as, body, more) => call(BOARD, { as, body, ...more });
const agencyIn = (text) => /Dee Desk|555-0111|desk@example\.com/.test(text);
const contactIn = (text) => /Pat Example|555-0142|pat@example\.com/.test(text);

test('signed-out, tampered and lapsed visitors get nothing', async () => {
  assert.equal((await call(BOARD)).status, 401);
  assert.equal((await board('old@example.com')).status, 401);
  assert.equal((await board('stranger@example.com')).status, 401);
  assert.equal((await call(BOARD, { body: { action: 'reset' } })).status, 401);
});

test('off without HELP_REQUESTS, or with an unknown value', async () => {
  for (const v of [undefined, '', 'yes']) {
    env.HELP_REQUESTS = v;
    assert.equal((await board('chris@example.com')).status, 404);
    assert.equal((await call('/api/help-requests')).status, 404);
  }
});

test('samples load, one request per kind of help', async () => {
  const { data, headers } = await board('chris@example.com');
  assert.equal(data.requests.length, 3);
  assert.equal(data.me.coordinator, true);
  assert.deepEqual(data.incidents.map((i) => i.id), ['practice-fire']);
  assert.match(headers.get('Cache-Control'), /no-store/);
});

test('the public list has no details, contact or organization', async () => {
  const id = (await board('ana@example.com')).data.requests[0].id;
  await board('ana@example.com', { action: 'claim', id });
  const { data, text } = await call('/api/help-requests');
  assert.equal(data.requests.length, 3);
  assert.deepEqual(Object.keys(data.requests[0]).sort(), ['area', 'households', 'incident', 'kind', 'kind_label', 'people', 'status', 'summary', 'urgent']);
  assert.ok(!contactIn(text) && !agencyIn(text) && !/Near the school|County EOC|Helping Hands|ana@/.test(text));
});

test('a contact shows only to coordinators and the organization holding the claim', async () => {
  const before = await board('ana@example.com');
  assert.ok(!contactIn(before.text) && !/County EOC/.test(before.text));
  const id = before.data.requests[0].id;
  const find = (r) => r.data.requests.find((n) => n.id === id);
  assert.equal(find(await board('ana@example.com', { action: 'claim', id })).contact.name, 'Pat Example');
  assert.ok(contactIn((await board('abe@example.com')).text), 'a colleague at the same organization sees it');
  assert.ok(contactIn((await board('chris@example.com')).text));
  assert.ok(!contactIn((await board('bo@example.com')).text), 'another organization does not');
  assert.ok(!contactIn((await board('web@example.com', undefined, { kind: 'editor' })).text), 'an editor who is not a coordinator does not');
  await board('ana@example.com', { action: 'release', id });
  assert.ok(!contactIn((await board('ana@example.com')).text), 'gone after releasing');
});

test('members with no organization do not share claims', async () => {
  const id = (await board('n1@example.com')).data.requests[0].id;
  await board('n1@example.com', { action: 'claim', id });
  assert.ok(contactIn((await board('n1@example.com')).text));
  assert.ok(!contactIn((await board('n2@example.com')).text));
});

test('one claim wins, and others cannot release or finish it', async () => {
  const id = (await board('ana@example.com')).data.requests[0].id;
  const both = await Promise.all([board('ana@example.com', { action: 'claim', id }), board('bo@example.com', { action: 'claim', id })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const loser = both[0].status === 200 ? 'bo@example.com' : 'ana@example.com';
  for (const action of ['release', 'handled', 'withdraw']) assert.equal((await board(loser, { action, id })).status, 403);
  assert.equal((await board('chris@example.com', { action: 'handled', id })).status, 200);
  assert.equal((await board('ana@example.com', { action: 'claim', id })).status, 409);
});

test('only coordinators add, withdraw and reset; only from this site', async () => {
  const add = { action: 'add', ...sample, consent: true };
  for (const body of [add, { action: 'reset' }]) assert.equal((await board('ana@example.com', body)).status, 403);
  assert.equal((await board('chris@example.com', add, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await board('chris@example.com', add, { origin: null })).status, 403);
  assert.equal((await board('chris@example.com', add)).data.requests.length, 2, 'an empty board gets no samples once something is added');
  const { data } = await board('chris@example.com', { action: 'reset' });
  assert.equal(data.requests.length, 3);
  assert.equal((await board('ana@example.com', { action: 'withdraw', id: data.requests[0].id })).status, 403);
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
  assert.match((await add({ agency: { org: 'County EOC', phone: '206-463-1234' } })).data.message, /made-up phone/);
  assert.match((await add({ agency: { org: 'County EOC' } })).data.message, /phone number or email/);
  assert.match((await add({ agency: {} })).data.message, /reported/);
  assert.match((await add({ county: '' })).data.message, /county/);
});

test('live mode takes real incidents, keeps exercise requests out, has no samples or reset', async () => {
  await board('chris@example.com');
  env.HELP_REQUESTS = 'live';
  const r = await board('chris@example.com');
  assert.equal(r.data.requests.length, 0);
  assert.equal((await board('chris@example.com', { action: 'reset' })).status, 403);
  assert.equal((await board('chris@example.com', { action: 'add', ...sample, incident: 'real-flood', consent: true, contact: { phone: '206-463-1234' } })).status, 200);
  assert.equal((await call('/api/help-requests')).data.requests.length, 2);
});

test('emails go to coordinators or the override, marked EXERCISE, without the contact', async () => {
  const id = (await board('ana@example.com')).data.requests[0].id;
  await board('ana@example.com', { action: 'claim', id, note: 'We can start Friday' });
  assert.deepEqual(sent[0].to, ['chris@example.com']);
  assert.match(sent[0].subject, /^EXERCISE: Help request claimed/);
  assert.match(sent[0].text, /We can start Friday/);
  assert.ok(!contactIn(JSON.stringify(sent)));
  env.HELP_REQUESTS_NOTIFY_TO = 'try@example.com';
  await board('ana@example.com', { action: 'handled', id });
  assert.deepEqual(sent[1].to, ['try@example.com']);
});

test('a failed email does not undo the claim', async () => {
  env.EMAIL.send = async () => { throw new Error('mail is down'); };
  const id = (await board('ana@example.com')).data.requests[0].id;
  assert.equal((await board('ana@example.com', { action: 'claim', id })).status, 200);
});

test('contacts are erased 30 days after a request is handled', async () => {
  const id = (await board('ana@example.com')).data.requests[0].id;
  await board('ana@example.com', { action: 'claim', id });
  await board('ana@example.com', { action: 'handled', id });
  const stored = () => env.FORMS_DB.sql.prepare('SELECT contact FROM help_requests WHERE id = ?').get(id).contact;
  await board('ana@example.com');
  assert.ok(stored());
  env.FORMS_DB.sql.prepare('UPDATE help_requests SET closed_at = ? WHERE id = ?').run(new Date(Date.now() - 31 * 86400_000).toISOString(), id);
  await board('ana@example.com');
  assert.equal(stored(), null);
});

const find = (r, id) => r.data.requests.find((n) => n.id === id);
const setLevel = (level, more) => board('chris@example.com', { action: 'privacy', incident: 'practice-fire', level, why: 'Testing', ...more });

test('a small request shows the public only the kind of help and the county', async () => {
  await board('chris@example.com', { action: 'add', ...sample, kinds: ['housing'], summary: 'Older couple lost their home', households: 1, people: 2, consent: true });
  await board('chris@example.com', { action: 'add', ...sample, kinds: ['donations'], summary: 'Size not known', households: 0, people: 0, consent: true });
  await board('chris@example.com', { action: 'add', ...sample, kinds: ['feeding'], summary: 'Meals at the shelter', households: 0, people: 140, consent: true });
  const { data, text } = await call('/api/help-requests');
  assert.ok(!/Older couple|Size not known/.test(text));
  for (const n of data.requests.filter((x) => x.kind !== 'feeding')) assert.deepEqual([n.summary, n.area, n.households, n.people], ['', 'Skamania County', 0, 0]);
  assert.equal(data.requests.find((n) => n.kind === 'feeding').area, 'Carson, Skamania County');
  assert.match((await board('bo@example.com')).text, /Older couple/, 'members see it');
});

test('the agency contact goes to the claiming organization, not to other members', async () => {
  const id = (await board('ana@example.com')).data.requests[0].id;
  assert.ok(!agencyIn((await board('ana@example.com')).text));
  assert.equal(find(await board('ana@example.com', { action: 'claim', id }), id).agency.name, 'Dee Desk');
  assert.ok(!agencyIn((await board('bo@example.com')).text));
});

test('the agency that reported a request sees and edits it, and nobody else does', async () => {
  const first = await board('eve@example.com');
  const n = first.data.requests[0];
  assert.ok(n.ours && n.contact.name === 'Pat Example' && first.data.me.coordinator === false);
  const edit = { action: 'edit', id: n.id, updated: n.updated, ...sample, summary: 'Seven families now', households: 7, consent: true };
  assert.equal((await board('ana@example.com', edit)).status, 403);
  await board('ana@example.com', { action: 'claim', id: n.id });
  assert.equal((await board('ana@example.com', edit)).status, 403, 'nor the organization holding the claim');
  assert.equal((await board('eve@example.com', edit)).status, 409, 'the claim changed it since the form was opened');
  const now = find(await board('eve@example.com'), n.id);
  assert.equal(now.claimed_org, 'Helping Hands');
  sent.length = 0;
  const saved = await board('eve@example.com', { ...edit, updated: now.updated, agency: { ...sample.agency, org: 'Other Org', name: 'New Desk' } });
  const after = find(saved, n.id);
  assert.deepEqual([after.summary, after.households, after.agency.name, after.agency.org], ['Seven families now', 7, 'New Desk', 'County EOC'], 'an agency cannot hand its request to another organization');
  assert.deepEqual([...sent[0].to].sort(), ['ana@example.com', 'chris@example.com']);
  assert.ok(!contactIn(JSON.stringify(sent)) && !/New Desk/.test(JSON.stringify(sent)));
  const note = env.FORMS_DB.sql.prepare("SELECT note FROM help_requests_log WHERE action = 'edit'").get().note;
  assert.equal(note, 'Changed: summary, households, agency contact');
  assert.match((await board('eve@example.com', { ...edit, updated: after.updated, consent: false })).data.message, /agreed/);
  assert.equal((await board('eve@example.com', { action: 'approve', id: n.id })).status, 403);
  assert.equal((await board('eve@example.com', { action: 'privacy', incident: 'practice-fire', level: 'open', why: 'x' })).status, 403);
  assert.equal((await board('eve@example.com', { action: 'withdraw', id: n.id })).status, 200);
  assert.equal((await board('eve@example.com', { ...edit, updated: find(await board('eve@example.com'), n.id).updated })).status, 409, 'a closed request cannot be edited');
});

test('tight: the family contact waits for a coordinator, and a new claim waits again', async () => {
  assert.equal((await setLevel('tight')).data.privacy['practice-fire'].level, 'tight');
  const id = (await board('ana@example.com')).data.requests[0].id;
  const claimed = await board('ana@example.com', { action: 'claim', id });
  assert.ok(agencyIn(claimed.text) && !contactIn(claimed.text) && find(claimed, id).waiting);
  assert.match(sent[0].text, /waiting for a coordinator/);
  assert.equal((await board('ana@example.com', { action: 'approve', id })).status, 403);
  await board('chris@example.com', { action: 'approve', id });
  assert.deepEqual(sent[1].to, ['ana@example.com']);
  assert.ok(contactIn((await board('ana@example.com')).text));
  assert.ok(!contactIn((await board('bo@example.com')).text));
  await board('ana@example.com', { action: 'release', id });
  assert.ok(!contactIn((await board('bo@example.com', { action: 'claim', id })).text));
});

test('open: agency contacts for members, families only if they agreed, and it ends by itself', async () => {
  await board('chris@example.com', { action: 'add', ...sample, kinds: ['housing'], consent: true });
  assert.equal((await setLevel('open', { why: ' ' })).status, 400, 'a reason is needed');
  await setLevel('tight');
  const { until } = (await setLevel('open')).data.privacy['practice-fire'];
  assert.ok(Math.abs(Date.parse(until) - Date.now() - 72 * 3600_000) < 60_000);
  await setLevel('open'); // again: still goes back to tight afterwards
  let r = await board('bo@example.com');
  assert.ok(agencyIn(r.text) && !contactIn(r.text));
  assert.equal(r.data.privacy['practice-fire'].why, undefined, 'the reason is for coordinators');
  const web = await board('web@example.com', undefined, { kind: 'editor' });
  await board('chris@example.com', { action: 'add', ...sample, kinds: ['cleanup'], consent: true, share_wide: true });
  assert.ok(contactIn((await board('bo@example.com')).text));
  assert.ok(!agencyIn(web.text) && !contactIn((await board('web@example.com', undefined, { kind: 'editor' })).text), 'a site editor who is not a member sees neither');
  const pub = (await call('/api/help-requests')).text;
  assert.ok(!contactIn(pub) && !agencyIn(pub));
  env.FORMS_DB.sql.prepare('UPDATE help_requests_privacy SET until = ?').run(new Date(Date.now() - 1000).toISOString());
  r = await board('bo@example.com');
  assert.ok(!agencyIn(r.text) && !contactIn(r.text));
  assert.equal(r.data.privacy['practice-fire'].level, 'tight');
  assert.equal(env.FORMS_DB.sql.prepare("SELECT count(*) AS n FROM help_requests_log WHERE action = 'privacy'").get().n, 3);
});

test('a board from before 0.32.0 keeps its requests', async () => {
  env.FORMS_DB.sql.exec(`CREATE TABLE help_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, exercise INTEGER NOT NULL, incident TEXT NOT NULL, kind TEXT NOT NULL,
    summary TEXT NOT NULL, area TEXT NOT NULL, households INTEGER NOT NULL DEFAULT 0, people INTEGER NOT NULL DEFAULT 0, urgent INTEGER NOT NULL DEFAULT 0,
    details TEXT, contact TEXT, source TEXT, status TEXT NOT NULL DEFAULT 'open', claimed_org TEXT, claimed_name TEXT, claimed_email TEXT, claimed_at TEXT,
    claim_note TEXT, closed_at TEXT, created TEXT NOT NULL, created_by TEXT, updated TEXT NOT NULL);
    INSERT INTO help_requests (exercise, incident, kind, summary, area, households, contact, source, created, updated)
    VALUES (1, 'practice-fire', 'housing', 'One family', 'Carson, Skamania County', 1, '{"name":"Pat Example"}', 'County EOC', '2026-12-16', '2026-12-16')`);
  assert.equal((await call('/api/help-requests')).data.requests[0].area, 'Skamania County');
  const r = await board('eve@example.com');
  assert.equal(r.data.requests.length, 1);
  assert.ok(r.data.requests[0].ours && contactIn(r.text));
  assert.ok(!contactIn((await board('ana@example.com')).text));
});

// ---- the rename in 0.38.0 (remove these tests after 0.39, with the fallbacks) ------------------------------------------
test('a board made before 0.38.0 (tables needs, needs_log, needs_privacy; var NEEDS) keeps its rows', async () => {
  delete env.HELP_REQUESTS;
  env.NEEDS = 'exercise';
  env.FORMS_DB.sql.exec(`CREATE TABLE needs (id INTEGER PRIMARY KEY AUTOINCREMENT, exercise INTEGER NOT NULL, incident TEXT NOT NULL, kind TEXT NOT NULL,
    summary TEXT NOT NULL, area TEXT NOT NULL, households INTEGER NOT NULL DEFAULT 0, people INTEGER NOT NULL DEFAULT 0, urgent INTEGER NOT NULL DEFAULT 0,
    details TEXT, contact TEXT, source TEXT, status TEXT NOT NULL DEFAULT 'open', claimed_org TEXT, claimed_name TEXT, claimed_email TEXT, claimed_at TEXT,
    claim_note TEXT, closed_at TEXT, created TEXT NOT NULL, created_by TEXT, updated TEXT NOT NULL, county TEXT NOT NULL DEFAULT '', agency_org TEXT, agency TEXT,
    share_wide INTEGER NOT NULL DEFAULT 0, approved_at TEXT);
    CREATE TABLE needs_log (id INTEGER PRIMARY KEY AUTOINCREMENT, need INTEGER NOT NULL, exercise INTEGER NOT NULL, at TEXT NOT NULL, who TEXT, org TEXT, action TEXT NOT NULL, note TEXT);
    CREATE TABLE needs_privacy (exercise INTEGER NOT NULL, incident TEXT NOT NULL, level TEXT NOT NULL, before TEXT NOT NULL DEFAULT '', until TEXT NOT NULL DEFAULT '',
      why TEXT NOT NULL, who TEXT, at TEXT NOT NULL, PRIMARY KEY (exercise, incident));
    INSERT INTO needs (exercise, incident, kind, summary, area, county, households, agency_org, created, updated)
    VALUES (1, 'practice-fire', 'housing', 'Old row', 'Carson', 'Skamania County', 7, 'County EOC', '2026-12-16', '2026-12-16');
    INSERT INTO needs_log (need, exercise, at, who, action) VALUES (1, 1, '2026-12-16', 'chris@example.com', 'added');
    INSERT INTO needs_privacy (exercise, incident, level, why, at) VALUES (1, 'practice-fire', 'tight', 'old setting', '2026-12-16');`);
  const r = await board('chris@example.com');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.requests.map((n) => n.summary), ['Old row']);
  assert.equal(r.data.privacy['practice-fire'].level, 'tight');
  const names = env.FORMS_DB.sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  assert.ok(['help_requests', 'help_requests_log', 'help_requests_privacy'].every((t) => names.includes(t)));
  assert.ok(['needs', 'needs_log', 'needs_privacy'].every((t) => !names.includes(t)), 'the old tables are renamed, not copied');
  assert.deepEqual(env.FORMS_DB.sql.prepare('SELECT request, action FROM help_requests_log').all().map((l) => [l.request, l.action]), [[1, 'added']]);
  await board('chris@example.com', { action: 'withdraw', id: 1 });
  assert.equal(env.FORMS_DB.sql.prepare('SELECT count(*) AS n FROM help_requests_log').get().n, 2, 'new log lines go in the renamed column');
});

test('the old addresses redirect: the page for good, the API with the method kept', async () => {
  for (const path of ['/members/needs/', '/members/needs', '/members/needs/index.html']) {
    const r = await call(path);
    assert.equal(r.status, 301, path);
    assert.equal(r.headers.get('Location'), '/members/help-requests/', path);
  }
  const api = await call('/api/needs');
  assert.deepEqual([api.status, api.headers.get('Location')], [308, '/api/help-requests']);
  const post = await call('/api/members/needs', { body: { action: 'reset' } });
  assert.deepEqual([post.status, post.headers.get('Location')], [308, '/api/members/help-requests']);
  env.HELP_REQUESTS = undefined;
  assert.notEqual((await call('/api/needs')).status, 308, 'a site without the board has no redirects');
});

test('the old NEEDS_NOTIFY_TO still works', async () => {
  env.NEEDS_NOTIFY_TO = 'try@example.com';
  const id = (await board('ana@example.com')).data.requests[0].id;
  await board('ana@example.com', { action: 'claim', id });
  assert.deepEqual(sent[0].to, ['try@example.com']);
});
// ---- the board's offline copy (docs/offline-board.md, public/js/offline-board.mjs) ----------------------------------
test('the offline copy never keeps a family contact, a stranger\'s agency or claim notes, at every level', async () => {
  const { offlineCopy } = await import('../src/lib/help-requests.mjs');
  const [first, second] = (await board('ana@example.com')).data.requests;
  await board('ana@example.com', { action: 'claim', id: first.id, note: 'Call after five' });
  await board('chris@example.com', { action: 'handled', id: second.id });
  for (const level of ['tight', 'standard', 'open']) {
    assert.equal((await setLevel(level)).status, 200);
    if (level === 'tight') await board('chris@example.com', { action: 'approve', id: first.id });
    for (const who of ['chris@example.com', 'ana@example.com', 'abe@example.com', 'bo@example.com', 'eve@example.com', 'n1@example.com']) {
      const live = (await board(who)).data, copy = offlineCopy(live), text = JSON.stringify(copy);
      assert.ok(!contactIn(text), `${who} at ${level}: no family contact`);
      const KEPT = ['id', 'incident', 'kind', 'kind_label', 'summary', 'area', 'county', 'households', 'people', 'urgent', 'status', 'claimed_org', 'claimed_at', 'created', 'details', 'mine', 'ours', 'agency'];
      for (const n of copy.requests) assert.deepEqual(Object.keys(n).filter((k) => !KEPT.includes(k)), [], `${who} at ${level}: only the kept fields`);
      for (const n of copy.requests) if (n.agency) assert.deepEqual(Object.keys(n.agency), ['org', 'phone', 'email']);
      assert.ok(!/Call after five/.test(text), 'no claim note');
      if (who === 'chris@example.com') assert.ok(contactIn(JSON.stringify(live)), 'the live board did show the coordinator the contact the copy leaves out');
      assert.ok(!text.includes(who), `${who}: the copy does not name the person`);
      assert.ok(copy.requests.every((n) => ['open', 'claimed'].includes(n.status)), 'handled requests are dropped');
      assert.ok(copy.requests.some((n) => n.details === 'Near the school'), 'details are kept (John, 18 Dec 2026)');
      for (const n of copy.requests) assert.equal(Boolean(n.agency), n.mine || n.ours, `${who} at ${level}: agency only for requests we claimed or reported`);
      if (who === 'ana@example.com' || who === 'eve@example.com') assert.ok(agencyIn(text) && /County EOC/.test(text), `${who}: keeps the agency to call`);
      if (who === 'bo@example.com' || who === 'chris@example.com') assert.ok(!agencyIn(text), `${who}: no agency on requests not ours`);
      assert.match(live.me.key, /^[0-9a-f]{32}$/);
    }
  }
  const a = (await board('ana@example.com')).data.me.key, b = (await board('abe@example.com')).data.me.key;
  assert.notEqual(a, b, 'each person has their own key');
  assert.equal(a, (await board('ana@example.com')).data.me.key, 'and it stays the same');
});

test('an offline copy lasts 7 days', async () => {
  const { offlineCopy, offlineCopyFresh, OFFLINE_KEEP_DAYS } = await import('../src/lib/help-requests.mjs');
  assert.equal(OFFLINE_KEEP_DAYS, 7);
  const now = Date.parse('2026-12-18T12:00:00Z'), copy = offlineCopy({ requests: [] }, now - 6.9 * 86_400_000);
  assert.ok(offlineCopyFresh(copy, now));
  assert.ok(!offlineCopyFresh(offlineCopy({}, now - 7.01 * 86_400_000), now), 'past 7 days');
  assert.ok(!offlineCopyFresh(offlineCopy({}, now + 3_600_000), now), 'a date ahead of the clock');
  assert.ok(!offlineCopyFresh({ at: 'nonsense' }, now) && !offlineCopyFresh(null, now));
});
