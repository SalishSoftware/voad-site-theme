// Look-only Site tools: what a visitor can open, and what stays behind the sign-in (with Cloudflare Access and with emailed codes).
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign, createHmac } from 'node:crypto';
import worker from '../worker/index.js';

const SITE = 'https://us.example', TEAM = 'team.example', AUD = 'aud-1', SECRET = 's';
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => true } };
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 }), other = generateKeyPairSync('rsa', { modulusLength: 2048 });
before(() => {
  globalThis.fetch = async (url) => {
    if (String(url) === `https://${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }] });
    throw new Error(`unexpected call to ${url}`);
  };
});
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function token(claims = {}, key = keys.privateKey) {
  const body = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: `https://${TEAM}`, aud: [AUD], exp: Date.now() / 1000 + 600, email: 'web@example.com', ...claims })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(key).toString('base64url')}`;
}
let env, served;
beforeEach(() => {
  served = [];
  env = { EDITOR_REPO: 'x/y', ADMIN_LOOK: 'on', ACCESS_TEAM: TEAM, ACCESS_AUD: AUD, CF_VERSION_METADATA: { timestamp: '2026-12-16T00:00:00Z', id: 'secret-id' },
    EDITORS: JSON.stringify([{ email: 'web@example.com', name: 'Web', admin: true }]),
    ASSETS: { fetch: async (r) => { served.push(new URL(r.url).pathname); return new Response('page'); } } };
});
const call = (path, { cookie, header, method = 'GET' } = {}) => worker.fetch(new Request(SITE + path, { method, redirect: 'manual',
  headers: { ...(cookie ? { Cookie: cookie } : {}), ...(header ? { 'Cf-Access-Jwt-Assertion': header } : {}) } }), env, { waitUntil: () => {} });

const OPEN = ['/admin', '/admin/', '/admin/nav.js', '/admin/tour.json', '/admin/edit/', '/admin/edit/seed/files.json', '/admin/chunks/a-b.js', '/admin/sveltia-cms.js', '/admin/docs/editing-guide/', '/admin/docs/how-it-works/'];
const PAGES = ['/admin/forms/', '/admin/members/', '/admin/contacts/', '/admin/activation/', '/admin/site-status/', '/admin/versions/', '/admin/docs/vision/', '/admin/config.yml', '/admin/something-new/', '/admin/editor-notes/'];
const DATA = ['/admin/forms/answers.json', '/admin/forms-settings.json', '/admin/members.json', '/admin/contacts.json', '/admin/activation.json', '/admin/versions.json', '/admin/site-status.json', '/admin/site-status-list.json', '/admin/events-source.json', '/admin/help-requests-exercise.json'];

test('visitors can open Site tools, the guides and the editor demo', async () => {
  for (const path of OPEN) {
    const r = await call(path);
    assert.equal(r.status, 200, path);
    assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal(r.headers.get('Set-Cookie'), null, `${path} must not mark a visitor as signed in`);
  }
});
test('everything else asks for a sign-in, and no file is served', async () => {
  for (const path of PAGES) {
    const r = await call(path);
    assert.equal(r.status, 302, path);
    assert.equal(r.headers.get('Location'), `/admin/sign-in?next=${encodeURIComponent(path)}`);
  }
  for (const path of DATA) assert.equal((await call(path)).status, 401, path);
  assert.deepEqual(served, []);
});
test('odd spellings do not open private files', async () => {
  for (const path of ['/admin/edit/..%2fforms-settings.json', '/admin/docs/editing-guide/%2e%2e%2f%2e%2e%2fconfig.yml', '/admin/edit/../config.yml', '/admin//forms/', '/admin/edit/%5c..%5cconfig.yml', '/admin/edit/../forms/answers.json', '/admin/edit/.hidden']) {
    const r = await call(path);
    assert.notEqual(r.status, 200, path);
  }
  assert.deepEqual(served, []);
});
test('visitors can only read', async () => {
  for (const path of ['/admin/', '/admin/edit/', '/admin/status.json']) assert.notEqual((await call(path, { method: 'POST' })).status, 200, path);
});
test('status.json tells a visitor only when the site was published', async () => {
  const r = await call('/admin/status.json');
  const s = await r.json();
  assert.equal(s.visitor, true);
  assert.deepEqual(s.published, { time: '2026-12-16T00:00:00Z' });
  assert.equal(s.changes, null);
  assert.equal(s.health, null);
});
test('the Access cookie signs in on addresses Access does not guard; forged, expired or foreign ones do not', async () => {
  const good = await call('/admin/forms/', { cookie: `CF_Authorization=${token()}` });
  assert.equal(good.status, 200);
  assert.match(good.headers.get('Set-Cookie'), /voad_editor=1/);
  for (const [why, t] of [['other key', token({}, other.privateKey)], ['expired', token({ exp: 1 })], ['another app', token({ aud: ['x'] })], ['another team', token({ iss: 'https://evil.example' })], ['garbage', 'a.b.c']]) {
    assert.equal((await call('/admin/forms/', { cookie: `CF_Authorization=${t}` })).status, 302, why);
  }
});
test('the cookie counts only on a look-only site', async () => {
  delete env.ADMIN_LOOK;
  assert.equal((await call('/admin/', { cookie: `CF_Authorization=${token()}` })).status, 403);
  assert.equal((await call('/admin/', { header: token() })).status, 200);
  assert.equal((await call('/admin/')).status, 403);
});
test('signing in goes back to the page asked for, only on this site, and never round in circles', async () => {
  const to = async (next) => (await call(`/admin/sign-in?next=${encodeURIComponent(next)}`, { header: token() })).headers.get('Location');
  assert.equal(await to('/admin/forms/'), '/admin/forms/?signed-in');
  assert.equal(await to('https://evil.example/'), '/admin/?signed-in');
  assert.equal(await to('//evil.example'), '/admin/?signed-in');
  assert.equal(await to('/admin/?tour=editor'), '/admin/?tour=editor&signed-in');
  assert.equal(await to('/admin/?tour=<script>'), '/admin/?signed-in');
  assert.equal((await call('/admin/forms/?signed-in')).status, 403);
  assert.equal((await call('/admin/sign-in?next=/admin/')).status, 403);
});
test('signing out ends the Access session and a lapsed sign-in loses its mark', async () => {
  assert.equal((await call('/admin/logout', { method: 'POST' })).headers.get('Location'), '/cdn-cgi/access/logout');
  assert.match((await call('/admin/', { cookie: 'voad_editor=1' })).headers.get('Set-Cookie'), /voad_editor=;.*Max-Age=0/);
});
test('with emailed codes the private pages go to the code page', async () => {
  delete env.ACCESS_AUD; delete env.ACCESS_TEAM;
  Object.assign(env, { SIGNIN: 'email', SESSION_SECRET: SECRET });
  assert.equal((await call('/admin/')).status, 200);
  assert.equal((await call('/admin/forms/')).headers.get('Location'), '/api/login?next=%2Fadmin%2Fforms%2F');
  // A tour link opened before signing in keeps its ?tour= through the code page.
  assert.equal((await call('/admin/forms/?tour=editor')).headers.get('Location'), '/api/login?next=%2Fadmin%2Fforms%2F%3Ftour%3Deditor');
  const body = `${b64('web@example.com')}.${Math.floor(Date.now() / 1000) + 600}`;
  const mac = createHmac('sha256', SECRET).update(`session|${body}`).digest('base64url');
  assert.equal((await call('/admin/forms/', { cookie: `admin_session=v1.${body}.${mac}` })).status, 200);
});
