// Emergency contacts: who sees what, and Site tools > Emergency contacts. Runs the real Worker with an in-memory database.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { withMembers } from './d1.mjs';
import '../public/admin/members/spreadsheet.js';
import '../public/admin/contacts/contacts-sheet.js';
import worker from '../worker/index.js';

const SITE = 'https://wa.example', SECRET = 'test-secret', LIST = '/admin/contacts.json';
let env;
beforeEach(() => {
  env = {
    EDITOR_REPO: 'x/y', SITE_NAME: 'Test VOAD', SIGNIN: 'email', SIGNIN_FROM: 'sign-in@example.com', SESSION_SECRET: SECRET, MEMBERS: 'on',
    EDITORS: JSON.stringify([{ email: 'web@example.com', name: 'Web', admin: true }]),
    FORMS_DB: withMembers([{ name: 'Ana', email: 'ana@example.com' }, { name: 'Bea', email: 'bea@example.com', board_only: true }, { name: 'Gone', email: 'gone@example.com', status: 'ended' }]),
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
  const res = await worker.fetch(new Request(SITE + path, { method: body ? 'POST' : 'GET', headers: { ...(as ? { Cookie: cookie(as, kind) } : {}), Origin: origin }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' }), env, { waitUntil: () => {} });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, data, text, headers: res.headers };
}
const admin = (body, more) => call(LIST, { as: 'web@example.com', kind: 'editor', body, ...more });
const save = (contact) => admin({ action: 'save', contact });
const EMD = { kind: 'state', name: 'Health Agency', area: 'Statewide', does: 'Public health', phone: '360-555-0101', email: 'office@example.com', website: 'https://example.com/', after_hours: '360-555-0199', person: 'Pat Example', cell: '360-555-0177', notes: 'Private note', checked: '2026-12-01' };

test('an entry is for members only until it is marked public, and the public never gets the private fields', async () => {
  assert.deepEqual((await call('/api/contacts')).data.contacts, [], 'works before anything is listed');
  const saved = (await save(EMD)).data.contacts[0];
  assert.equal(saved.public, false);
  assert.deepEqual((await call('/api/contacts')).data.contacts, []);
  const seen = await call('/api/members/contacts', { as: 'ana@example.com' });
  assert.equal(seen.data.contacts[0].after_hours, '360-555-0199');
  assert.equal(seen.data.contacts[0].cell, '360-555-0177');
  assert.match(seen.headers.get('Cache-Control'), /no-store/);

  const shown = await save({ ...saved, public: true });
  assert.equal(shown.data.log[0].note, 'now shown to the public');
  const open = await call('/api/contacts');
  assert.deepEqual(open.data.contacts, [{ kind: 'state', name: 'Health Agency', area: 'Statewide', does: 'Public health', phone: '360-555-0101', email: 'office@example.com', website: 'https://example.com/', checked: '2026-12-01' }]);
  assert.doesNotMatch(open.text, /0199|0177|Pat Example|Private note/);
  await save({ ...saved, public: false });
  assert.deepEqual((await call('/api/contacts')).data.contacts, []);
});

test('only current members read the full list; only site keepers, from this site, change it', async () => {
  await save(EMD);
  for (const as of [undefined, 'gone@example.com', 'stranger@example.com']) assert.equal((await call('/api/members/contacts', { as })).status, 401);
  assert.equal((await call('/api/members/contacts', { as: 'bea@example.com' })).status, 403, 'help requests only');
  for (const who of [{}, { as: 'ana@example.com' }, { as: 'stranger@example.com', kind: 'editor' }]) {
    const r = await call(LIST, { ...who, body: { action: 'delete', id: 1 } });
    assert.equal(r.status, 302);
  }
  assert.equal((await admin({ action: 'delete', id: 1 }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await admin()).data.contacts.length, 1);
  assert.doesNotMatch(JSON.stringify((await admin()).data.log), /555-|example\.com\/|office@/);
  assert.equal((await admin({ action: 'delete', id: 1 })).data.contacts.length, 0);
});

test('mistakes are refused', async () => {
  for (const [contact, status] of [[{ ...EMD, name: '' }, 400], [{ ...EMD, kind: 'x' }, 400], [{ ...EMD, email: 'nope' }, 400], [{ ...EMD, website: 'javascript:alert(1)' }, 400], [{ ...EMD, checked: '2026-02-30' }, 400], [{ ...EMD, id: 99 }, 404]]) assert.equal((await save(contact)).status, status, JSON.stringify(contact));
  for (const body of [{ action: 'nope' }, { action: 'import', rows: [] }, { action: 'delete', id: 99 }]) assert.ok((await admin(body)).status >= 400);
});

test('a spreadsheet adds and updates, erases nothing, and makes nothing public or private', async () => {
  await save({ ...EMD, public: true });
  const rows = [{ row: 2, kind: 'state', name: 'health agency', area: 'Statewide', phone: '360-555-0102', public: false }, { row: 3, kind: 'county', name: 'Example County', public: true }, { row: 4, kind: 'zzz', name: 'Bad' }, { row: 5, kind: 'county', name: 'Example County' }];
  const { plan } = (await admin({ action: 'import', rows })).data;
  assert.deepEqual([plan.add.length, plan.update.length, plan.problems.map((p) => p.row)], [1, 1, [4, 5]]);
  assert.equal((await admin()).data.contacts.length, 1, 'a look saves nothing');
  const done = (await admin({ action: 'import', rows, dry: false })).data.contacts;
  const by = (n) => done.find((c) => c.name.toLowerCase() === n);
  assert.deepEqual([by('health agency').phone, by('health agency').person, by('health agency').public], ['360-555-0102', 'Pat Example', true]);
  assert.equal(by('example county').public, false);
});

test('a downloaded spreadsheet loads back unchanged', async () => {
  const { contacts } = (await save({ ...EMD, phone: '+1 360-555-0101', does: 'Says "help", quickly' })).data;
  const read = contactSheet.read(contactSheet.write(contacts));
  assert.deepEqual(read.ignored, ['Shown to the public']);
  assert.equal((await admin({ action: 'import', rows: read.contacts })).data.plan.same, 1);
  assert.match(contactSheet.read('Phone\n1').error, /Type/);
});

test('without the members area there is no directory', async () => {
  delete env.MEMBERS;
  assert.equal((await call('/api/contacts')).text, 'page');
  assert.equal((await admin()).text, 'page');
});
