// The site's forms: what is kept and emailed, and that spam is thanked but never mailed.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { receiveForm } from '../worker/forms.js';

const FORM = { id: 'contact', title: 'Contact', send_to: 'office@example.org', thanks: 'Thank you.', fields: [
  { label: 'Name', type: 'text', required: true }, { label: 'Email', type: 'email', required: true }, { label: 'Comment', type: 'textarea', required: true }] };
let env, mail, kept, visitor = 0;
beforeEach(() => {
  mail = []; kept = [];
  env = {
    ASSETS: { fetch: async () => Response.json({ forms: [FORM] }) },
    EMAIL: { send: async (m) => { mail.push(m); } }, FORMS_FROM: 'forms@example.org',
    FORMS_DB: { prepare: (sql) => ({ run: async () => {}, bind: (...v) => ({ run: async () => { if (/INSERT/.test(sql)) kept.push({ spam: v[5], reason: v[6] }); } }) }) },
  };
});
const send = (fields = {}, id = 'contact') => {
  const body = new FormData();
  for (const [k, v] of Object.entries({ name: 'Pat', email: 'pat@example.com', comment: 'Hello', website_url: '', _started: String(Date.now() - 60_000), ...fields })) body.append(k, v);
  return receiveForm(new Request(`https://wa.example/api/forms/${id}`, { method: 'POST', body, headers: { Accept: 'application/json', 'CF-Connecting-IP': `10.0.0.${++visitor}` } }), env, { siteName: 'Sample' });
};

test('a real answer is kept and emailed to the form\'s address', async () => {
  assert.equal((await send()).status, 200);
  assert.deepEqual(mail[0].to, ['office@example.org']);
  assert.equal(mail[0].replyTo, 'pat@example.com');
  assert.deepEqual(kept, [{ spam: 0, reason: '' }]);
});
test('a preview mails only the preview address', async () => {
  env.FORMS_PREVIEW_TO = 'webmaster@example.net';
  await send();
  assert.deepEqual(mail[0].to, ['webmaster@example.net']);
});
for (const [what, fields, reason] of [
  ['the hidden field filled', { website_url: 'x' }, /hidden field/],
  ['sent in under 3 seconds', { _started: String(Date.now() + 3600_000) }, /3 seconds/],
  ['a link in a short field', { name: 'https://spam.example' }, /link in Name/],
  ['many links', { comment: 'http://a.example http://b.example http://c.example' }, /3 links/],
]) test(`spam (${what}) gets the same thanks, is marked, and is never emailed`, async () => {
  const r = await send(fields);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).message, 'Thank you.');
  assert.equal(mail.length, 0);
  assert.equal(kept[0].spam, 1);
  assert.match(kept[0].reason, reason);
});
test('a missing answer, a bad address and an unknown form are refused', async () => {
  assert.equal((await send({ comment: '' })).status, 400);
  assert.equal((await send({ email: 'nobody' })).status, 400);
  assert.equal((await send({}, 'gone')).status, 404);
  assert.equal(mail.length + kept.length, 0);
});
test('without a passed Turnstile check nothing is kept', async () => {
  env.TURNSTILE_SECRET = 'x';
  assert.equal((await send()).status, 400);
  assert.equal(kept.length, 0);
});
test('a sixth form in a minute from one visitor is refused', async () => {
  env.FORMS_LIMIT = { limit: async () => ({ success: false }) };
  assert.equal((await send()).status, 429);
});
