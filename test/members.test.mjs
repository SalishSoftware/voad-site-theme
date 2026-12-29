// Members area: who gets in, what only members see, and Site tools > Members. Runs the real Worker with an in-memory database.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { d1, withMembers } from './d1.mjs';
import '../public/admin/members/spreadsheet.js';
import worker from '../worker/index.js';

const SITE = 'https://wa.example', SECRET = 'test-secret', LIST = '/admin/members.json';
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => true } };
let env, sent;
beforeEach(() => {
  sent = [];
  env = {
    EDITOR_REPO: 'x/y', SITE_NAME: 'Test VOAD', SIGNIN: 'email', SIGNIN_FROM: 'sign-in@example.com', SESSION_SECRET: SECRET, MEMBERS: 'on',
    EDITORS: JSON.stringify([{ email: 'web@example.com', name: 'Web', admin: true }]),
    SIGNIN_LIMIT: { limit: async () => ({ success: true }) },
    FORMS_DB: withMembers([
      { name: 'Ana', email: 'ana@example.com', org: 'Helping Hands', phone: '360-555-0101' },
      { name: 'Hidden', email: 'hidden@example.com', listed: false },
      { name: 'Lapsed', email: 'lapsed@example.com', until: '2020-01-01' },
      { name: 'Gone', email: 'gone@example.com', status: 'ended' },
    ]),
    EMAIL: { send: async (m) => { sent.push(m); } },
    ASSETS: { fetch: async () => new Response('page') },
  };
});
const b64 = (s) => Buffer.from(s).toString('base64url');
function cookie(email, kind) {
  const body = `${b64(email)}.${Math.floor(Date.now() / 1000) + 600}`;
  const mac = createHmac('sha256', SECRET).update(`${kind === 'member' ? 'msession' : 'session'}|${body}`).digest('base64url');
  return kind === 'member' ? `member_session=m1.${body}.${mac}` : `admin_session=v1.${body}.${mac}`;
}
async function call(path, { as, kind = 'member', body, origin = SITE } = {}) {
  const res = await worker.fetch(new Request(SITE + path, {
    method: body ? 'POST' : 'GET', headers: { ...(as ? { Cookie: cookie(as, kind) } : {}), Origin: origin }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual',
  }), env, { waitUntil: () => {} });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, data, text, headers: res.headers };
}
const admin = (body, more) => call(LIST, { as: 'web@example.com', kind: 'editor', body, ...more });
const save = (person) => admin({ action: 'save', person });
const find = (r, name) => r.data.people.find((p) => p.name === name);

test('an editor stays in for 14 days, or for the site\u2019s EDITOR_SESSION_DAYS (1 to 30)', async () => {
  for (const [set, days] of [[undefined, 14], ['30', 30], ['90', 14], ['soon', 14]]) {
    env.EDITOR_SESSION_DAYS = set;
    const { data } = await call('/api/auth/email', { body: { email: 'web@example.com' } });
    const code = /\d{6}/.exec(sent.at(-1).subject)[0];
    const ok = await call('/api/auth/verify', { body: { email: 'web@example.com', code, challenge: data.challenge } });
    const cookies = ok.headers.getSetCookie();
    for (const name of ['admin_session', 'voad_editor']) assert.ok(cookies.some((c) => c.startsWith(`${name}=`) && c.endsWith(`Max-Age=${days * 86400}`)), `${name} ${set}`);
    const left = Number(ok.data.token.split('.')[2]) - Date.now() / 1000; // the signed end date, not only the cookie's
    assert.ok(Math.abs(left - days * 86400) < 60, `token ${set}`);
  }
});
test('a listed member signs in with a code and stays in for 30 days; others are told the same and sent nothing', async () => {
  const ask = (email) => call('/api/members/email', { body: { email } });
  const good = await ask('ANA@example.com');
  assert.equal(sent.length, 1);
  const code = /\d{6}/.exec(sent[0].subject)[0];
  const ok = await call('/api/members/verify', { body: { email: 'ana@example.com', code, challenge: good.data.challenge } });
  assert.match(ok.headers.get('Set-Cookie'), /^member_session=m1\..*HttpOnly.*Max-Age=2592000$/);
  for (const email of ['stranger@example.com', 'lapsed@example.com', 'gone@example.com']) {
    const no = await ask(email);
    assert.equal(no.status, 200);
    assert.equal(no.data.message.replace(email, ''), good.data.message.replace('ana@example.com', ''));
  }
  assert.equal(sent.length, 1);
});

test('the directory shows current, listed people, to members and editors only', async () => {
  for (const who of [{ as: 'ana@example.com' }, { as: 'web@example.com', kind: 'editor' }]) {
    const { data } = await call('/api/members/people', who);
    assert.deepEqual(data.people, [{ name: 'Ana', role: '', org: 'Helping Hands', email: 'ana@example.com', phone: '360-555-0101' }]);
  }
  for (const as of [undefined, 'lapsed@example.com', 'gone@example.com', 'stranger@example.com']) {
    assert.equal((await call('/api/members/people', { as })).status, 401);
    assert.equal((await call('/members/', { as })).status, 302);
  }
  assert.equal((await call('/members/', { as: 'ana@example.com' })).text, 'page');
});

test('only site keepers reach the list, and only this site may change it', async () => {
  for (const who of [{}, { as: 'ana@example.com' }, { as: 'stranger@example.com', kind: 'editor' }]) {
    const r = await call(LIST, who);
    assert.equal(r.status, 302);
    assert.ok(!r.text.includes('ana@'));
    assert.equal((await call(LIST, { ...who, body: { action: 'delete', id: 1 } })).status, 302);
  }
  assert.equal((await admin({ action: 'delete', id: 1 }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await admin()).data.people.length, 4);
});

test('add, change, end and delete count at once and are logged without contact details', async () => {
  const added = await save({ name: ' Bo  Reed ', email: 'Bo@Example.com', org: 'Other Org', phone: '360-555-0102' });
  const bo = find(added, 'Bo Reed');
  assert.equal(bo.email, 'bo@example.com');
  assert.equal((await call('/members/', { as: 'bo@example.com' })).status, 200);
  const ended = await save({ ...bo, status: 'ended' });
  assert.equal(ended.data.log[0].note, 'status');
  assert.equal((await call('/members/', { as: 'bo@example.com' })).status, 302);
  const gone = await admin({ action: 'delete', id: bo.id });
  assert.equal(gone.data.people.length, 4);
  assert.deepEqual(gone.data.log.map((l) => `${l.action} ${l.name} ${l.who}`), ['deleted Bo Reed web@example.com', 'changed Bo Reed web@example.com', 'added Bo Reed web@example.com']);
  assert.ok(!/bo@|555-0102/i.test(JSON.stringify(gone.data.log)));
});

test('mistakes are refused', async () => {
  for (const [person, status] of [[{ name: '' }, 400], [{ name: 'X', email: 'nope' }, 400], [{ name: 'X', until: '12/31/2027' }, 400], [{ name: 'X', until: '2027-02-30' }, 400],
    [{ name: 'X', email: 'ana@example.com' }, 409], [{ name: 'X', email: 'GONE@example.com' }, 409], [{ id: 999, name: 'X' }, 404]]) assert.equal((await save(person)).status, status, JSON.stringify(person));
  for (const body of [{ action: 'nope' }, { action: 'import', rows: [] }, { action: 'delete', id: 999 }]) assert.ok((await admin(body)).status >= 400);
  assert.equal((await admin()).data.people.length, 4);
});

test('a spreadsheet adds and updates, erases nothing, and reports what it leaves out', async () => {
  const rows = [
    { row: 2, name: 'Ana', org: 'Helping Hands', email: 'ana@example.com', role: 'Chair', coordinator: true },
    { row: 3, name: 'New Person', org: 'New Org', email: 'new@example.com', until: '2027-12-31' },
    { row: 4, name: 'No Email', org: 'New Org' },
    { row: 5, name: 'New Person', org: 'New Org', email: 'new@example.com' },
    { row: 6, name: 'Ana', org: 'Helping Hands', email: 'other@example.com' },
    { row: 7, name: 'Bad', email: 'bad' },
    { row: 8, name: 'Hidden', email: 'hidden@example.com' },
  ];
  const { plan } = (await admin({ action: 'import', rows })).data;
  assert.deepEqual([plan.add.length, plan.update.length, plan.same, plan.problems.map((p) => p.row)], [2, 1, 1, [5, 6, 7]]);
  assert.equal((await admin()).data.people.length, 4, 'a look saves nothing');
  const done = await admin({ action: 'import', rows, dry: false });
  assert.equal(done.data.people.length, 6);
  const ana = find(done, 'Ana');
  assert.deepEqual([ana.role, ana.phone, ana.coordinator], ['Chair', '360-555-0101', false], 'phone kept; a spreadsheet makes nobody a coordinator');
  assert.equal(find(done, 'New Person').until, '2027-12-31');
  assert.equal(find(done, 'Hidden').listed, false);
  const again = (await admin({ action: 'import', rows: rows.slice(0, 3) })).data.plan;
  assert.deepEqual([again.add.length, again.update.length, again.same], [0, 0, 3], 'loading it twice changes nothing');
});

test('3,000 people load in one go, in few queries', async () => {
  let queries = 0;
  const { batch } = env.FORMS_DB;
  env.FORMS_DB.batch = (list) => { queries += list.length; return batch(list); };
  const rows = Array.from({ length: 3000 }, (_, i) => ({ name: `Person ${i}`, org: `Org ${i % 90}`, email: `p${i}@example.com` }));
  const { data } = await admin({ action: 'import', rows, dry: false });
  assert.equal(data.people.length, 3004);
  assert.ok(queries < 20);
  assert.equal((await call('/members/', { as: 'p2999@example.com' })).status, 200);
});

test('a new site makes its tables by itself; with no database nobody gets in', async () => {
  env.FORMS_DB = d1();
  assert.deepEqual((await admin()).data.people, []);
  assert.equal((await save({ name: 'First', email: 'first@example.com' })).data.people.length, 1);
  assert.equal((await call('/members/', { as: 'first@example.com' })).status, 200);
  delete env.FORMS_DB;
  assert.equal((await call('/members/', { as: 'first@example.com' })).status, 503);
  assert.equal((await call('/api/members/people', { as: 'first@example.com' })).status, 503);
  assert.equal((await admin()).data.connected, false);
});

test('help requests only: the board and nothing else; a spreadsheet keeps it; an editor is never narrowed', async () => {
  const eve = find(await save({ name: 'Eve', email: 'eve@example.com', org: 'County EOC', board_only: true }), 'Eve');
  assert.equal(eve.board_only, true);
  const as = 'eve@example.com';
  for (const path of ['/members/help-requests/', '/members/help-requests', '/members/help-requests/index.html']) assert.equal((await call(path, { as })).text, 'page', path);
  for (const path of ['/members/', '/members', '/members/files/x.pdf', '/members/help-requests/x.pdf', '/members/help-requests/%2e%2e%2ffiles/x.pdf', '//members//directory/', '/%6Dembers/', '/Members/needs/']) {
    const r = await call(path, { as });
    assert.equal(r.status, 302, path);
    assert.equal(r.headers.get('Location'), '/members/help-requests/', path);
  }
  assert.equal((await call('/api/members/people', { as })).status, 403);
  assert.equal((await call('/api/members/me', { as })).status, 200);
  assert.ok(!(await call('/api/members/people', { as: 'ana@example.com' })).data.people.some((p) => p.name === 'Eve'));
  const after = await admin({ action: 'import', rows: [{ name: 'Eve', email: as, role: 'Desk', board_only: false }], dry: false });
  assert.deepEqual([find(after, 'Eve').role, find(after, 'Eve').board_only], ['Desk', true]);
  await save({ name: 'Web', email: 'web@example.com', board_only: true });
  assert.equal((await call('/members/', { as: 'web@example.com' })).text, 'page');
});

test('a list made before "help requests only" gets the column the first time it is used', async () => {
  const old = () => env.FORMS_DB.sql.exec('ALTER TABLE members DROP COLUMN board_only');
  old();
  assert.equal((await call('/members/', { as: 'ana@example.com' })).status, 200);
  old();
  assert.equal((await call('/api/members/people', { as: 'web@example.com', kind: 'editor' })).data.people.length, 1);
  old();
  assert.equal((await save({ name: 'New', email: 'new@example.com', board_only: true })).status, 200);
});

test('a list made before 0.38.0 (column needs) keeps its coordinators', async () => {
  assert.equal(find(await save({ name: 'Cora', email: 'cora@example.com', coordinator: true }), 'Cora').coordinator, true);
  env.FORMS_DB.sql.exec('ALTER TABLE members RENAME COLUMN coordinator TO needs');
  const list = await admin();
  assert.equal(list.status, 200);
  assert.equal(find(list, 'Cora').coordinator, true, 'the old column is renamed, its values kept');
  assert.equal(env.FORMS_DB.sql.prepare("SELECT count(*) AS n FROM pragma_table_info('members') WHERE name IN ('needs', 'coordinator')").get().n, 1);
});
test('a site without the members area has none of it', async () => {
  delete env.MEMBERS;
  assert.equal((await call('/members/')).text, 'page');
  assert.equal((await admin()).data.connected, false);
});

test('spreadsheets: quotes, line breaks, Excel dates, other headings, formulas', () => {
  const { read, write } = globalThis.memberSheet;
  const { people, ignored } = read('﻿First Name,Last Name,Agency,E-mail,Term ends,Shoe size\r\n"Ann ""AJ""",Lee,"Hands, Inc.\nWest",ann@example.com,1/5/2027,9\r\n,,,,,\r\nBo,Ray,,,2027-12-31,\r\n');
  assert.deepEqual(people, [
    { row: 2, org: 'Hands, Inc.\nWest', email: 'ann@example.com', until: '2027-01-05', name: 'Ann "AJ" Lee' },
    { row: 4, until: '2027-12-31', name: 'Bo Ray' },
  ]);
  assert.deepEqual(ignored, ['Shoe size']);
  assert.equal(read('Name\tEmail\nA, B\ta@example.com').people[0].name, 'A, B');
  assert.match(read('Who,What\n1,2').error, /Name/);
  const person = { name: '=1+1', org: 'A "B", C', role: '', email: 'x@example.com', phone: '+1 360-555-0100', until: '', listed: false, status: 'ended' };
  const csv = write([person]);
  assert.ok(csv.includes(`"'=1+1"`));
  assert.deepEqual(read(csv).people[0], { row: 2, name: '=1+1', org: 'A "B", C', email: 'x@example.com', phone: '+1 360-555-0100', listed: false, status: 'ended' });
});

test('the account button: a member gets a readable hint; an editor who signs in there gets Site tools too; sign out ends both', async () => {
  const signIn = async (email) => {
    const asked = await call('/api/members/email', { body: { email } });
    const code = /\d{6}/.exec(sent.at(-1).subject)[0];
    return (await call('/api/members/verify', { body: { email, code, challenge: asked.data.challenge } })).headers.getSetCookie();
  };
  const member = await signIn('ana@example.com');
  assert.ok(member.some((c) => /^voad_member=1; /.test(c) && !/HttpOnly/.test(c)));
  assert.ok(!member.some((c) => /^(admin_session|voad_editor)=/.test(c)));
  const editor = await signIn('web@example.com');
  assert.ok(editor.some((c) => /^admin_session=.+HttpOnly/.test(c)));
  assert.ok(editor.some((c) => c.startsWith('voad_editor=1; ')));
  const out = (await call('/api/members/logout', { body: {} })).headers.getSetCookie();
  for (const name of ['member_session', 'admin_session', 'voad_member', 'voad_editor']) assert.ok(out.some((c) => c.startsWith(`${name}=;`) && /Max-Age=0/.test(c)), name);
});
