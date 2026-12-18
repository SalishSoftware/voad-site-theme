// Passkeys for editors (worker/passkeys.js, ROADMAP 1.34): adding, signing in, removing, the sign-in record, and what must
// be refused. Runs the real Worker with an in-memory database and a software authenticator that signs like a real one.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { withMembers } from './d1.mjs';
import worker from '../worker/index.js';

const SITE = 'https://wa.example', SECRET = 'test-secret', TOOLS = '/admin/passkeys.json';
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => true } };
let env, sent;
const EDITORS = [{ email: 'web@example.com', name: 'Web', admin: true }, { email: 'ed@example.com', name: 'Ed' }];
beforeEach(() => {
  sent = [];
  env = {
    EDITOR_REPO: 'x/y', SITE_NAME: 'Test VOAD', SIGNIN: 'email', SIGNIN_FROM: 'sign-in@example.com', SESSION_SECRET: SECRET, MEMBERS: 'on',
    EDITORS: JSON.stringify(EDITORS),
    SIGNIN_LIMIT: { limit: async () => ({ success: true }) },
    FORMS_DB: withMembers([{ name: 'Ana', email: 'ana@example.com' }]),
    EMAIL: { send: async (m) => { sent.push(m); } },
    ASSETS: { fetch: async () => new Response('page') },
  };
});

// ---- helpers ---------------------------------------------------------------------------------------
const b64 = (b) => Buffer.from(b).toString('base64url');
const sha = (b) => createHash('sha256').update(b).digest();
/** An editor session cookie as the Worker makes it: v2 (method, signed-in time) or the older v1. */
function session(email, { method = 'code', ageMinutes = 0, v1 = false } = {}) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  if (v1) {
    const body = `${b64(email)}.${exp}`;
    return `admin_session=v1.${body}.${createHmac('sha256', SECRET).update(`session|${body}`).digest('base64url')}`;
  }
  const body = `${b64(email)}.${exp}.${method}.${Math.floor(Date.now() / 1000) - ageMinutes * 60}`;
  return `admin_session=v2.${body}.${createHmac('sha256', SECRET).update(`session2|${body}`).digest('base64url')}`;
}
async function call(path, { cookie, body, origin = SITE, cf } = {}) {
  const req = new Request(SITE + path, {
    method: body ? 'POST' : 'GET', redirect: 'manual', body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
  });
  if (cf) Object.defineProperty(req, 'cf', { value: cf });
  const res = await worker.fetch(req, env, { waitUntil: () => {} });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, data, text, cookies: res.headers.getSetCookie() };
}
const rows = (sql) => env.FORMS_DB.sql.prepare(sql).all();

// Just enough CBOR for an attestation object and a COSE key.
function cbor(v) {
  const head = (major, n) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]));
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
  throw new Error('cbor: unsupported');
}
/** A passkey on a pretend device: makes registration and sign-in answers the way a browser hands them over. */
function device({ rpID = 'wa.example', origin = SITE } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const id = randomBytes(16);
  let counter = 0;
  const flags = (more = 0) => Buffer.from([0x01 | 0x04 | more]); // user present, user verified
  const count = () => { const b = Buffer.alloc(4); b.writeUInt32BE(counter); return b; };
  return {
    id: b64(id),
    register(options, { uv = true } = {}) {
      const cose = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
      const len = Buffer.from([id.length >> 8, id.length & 255]);
      const authData = Buffer.concat([sha(rpID), uv ? flags(0x40) : Buffer.from([0x41]), count(), Buffer.alloc(16), len, id, cose]);
      const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, crossOrigin: false }));
      return {
        id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: b64(clientData), attestationObject: b64(cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))), transports: ['internal'] },
      };
    },
    signIn(options) {
      counter++;
      const authData = Buffer.concat([sha(rpID), flags(), count()]);
      const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin, crossOrigin: false }));
      const signature = sign('sha256', Buffer.concat([authData, sha(clientData)]), privateKey);
      return {
        id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: b64(clientData), authenticatorData: b64(authData), signature: b64(signature) },
      };
    },
  };
}
/** Adds a passkey for this person through Site tools, signed in a minute ago. */
async function addPasskey(email, dev = device(), name = 'Laptop') {
  const cookie = session(email, { ageMinutes: 1 });
  const o = await call(TOOLS, { cookie, body: { action: 'options' } });
  assert.equal(o.status, 200, o.text);
  const r = await call(TOOLS, { cookie, body: { action: 'register', response: dev.register(o.data.options), name } });
  assert.equal(r.status, 200, r.text);
  return dev;
}
async function passkeySignIn(dev) {
  const o = await call('/api/auth/passkey/options', { body: {} });
  assert.equal(o.status, 200, o.text);
  const answer = dev.signIn(o.data.options);
  return { answer, ...(await call('/api/auth/passkey/verify', { body: { response: answer }, cf: { country: 'US' } })) };
}

// ---- tests -----------------------------------------------------------------------------------------
test('an editor signing in with a code is offered a passkey, gets a v2 session and is recorded', async () => {
  const ask = await call('/api/auth/email', { body: { email: 'ed@example.com' } });
  const code = /\d{6}/.exec(sent[0].subject)[0];
  const ok = await call('/api/auth/verify', { body: { email: 'ed@example.com', code, challenge: ask.data.challenge } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.passkey, 'offer');
  assert.match(ok.cookies[0], /^admin_session=v2\.[^.]+\.\d+\.code\.\d+\.[^;]+; Path=\/; HttpOnly/);
  assert.deepEqual(rows('SELECT email, area, method FROM signin_log').map((r) => ({ ...r })), [{ email: 'ed@example.com', area: 'editor', method: 'code' }]);
});

test('a member signing in is not recorded and not offered a passkey', async () => {
  const ask = await call('/api/members/email', { body: { email: 'ana@example.com' } });
  const code = /\d{6}/.exec(sent[0].subject)[0];
  const ok = await call('/api/members/verify', { body: { email: 'ana@example.com', code, challenge: ask.data.challenge } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.passkey, undefined);
  assert.throws(() => rows('SELECT * FROM signin_log'), /no such table/); // nothing was written at all
});

test('an editor adds a passkey, is emailed, and is no longer offered one', async () => {
  await addPasskey('ed@example.com');
  const list = await call(TOOLS, { cookie: session('ed@example.com') });
  assert.equal(list.data.passkeys.length, 1);
  assert.equal(list.data.passkeys[0].name, 'Laptop');
  assert.equal(list.data.admin, false);
  assert.equal(list.data.people, undefined, 'only admins see everyone');
  assert.match(sent.at(-1).subject, /passkey was added/);
  assert.equal(sent.at(-1).to.email, 'ed@example.com');
  const ask = await call('/api/auth/email', { body: { email: 'ed@example.com' } });
  const code = /\d{6}/.exec(sent.at(-1).subject)[0];
  const ok = await call('/api/auth/verify', { body: { email: 'ed@example.com', code, challenge: ask.data.challenge } });
  assert.equal(ok.data.passkey, undefined);
});

test('adding a passkey needs a sign-in less than 30 minutes old', async () => {
  for (const cookie of [session('ed@example.com', { ageMinutes: 45 }), session('ed@example.com', { v1: true })]) {
    const o = await call(TOOLS, { cookie, body: { action: 'options' } });
    assert.equal(o.status, 403);
    assert.match(o.data.message, /sign in again/);
    assert.equal((await call(TOOLS, { cookie })).data.fresh, false);
  }
});

test('signing in with a passkey gives a passkey session; the same answer never works twice', async () => {
  const dev = await addPasskey('ed@example.com');
  const first = await passkeySignIn(dev);
  assert.equal(first.status, 200, first.text);
  assert.equal(first.data.name, 'Ed');
  assert.ok(first.data.token.startsWith('v2.'));
  assert.match(first.cookies[0], /^admin_session=v2\.[^.]+\.\d+\.passkey\./);
  // The session it gives opens Site tools.
  const cookie = first.cookies[0].split(';')[0];
  assert.equal((await call(TOOLS, { cookie })).data.me.email, 'ed@example.com');
  const replay = await call('/api/auth/passkey/verify', { body: { response: first.answer } });
  assert.equal(replay.status, 400);
  const log = rows("SELECT method, country FROM signin_log WHERE area = 'editor'").map((r) => ({ ...r }));
  assert.deepEqual(log, [{ method: 'passkey', country: 'US' }]);
  assert.ok(rows('SELECT last_used FROM passkeys')[0].last_used);
});

test('a passkey answer for another site, or one without the device check, is refused', async () => {
  const dev = await addPasskey('ed@example.com');
  const elsewhere = device({ origin: 'https://evil.example' });
  const o = await call('/api/auth/passkey/options', { body: {} });
  const wrong = dev.signIn(o.data.options);
  // Same key, but the browser says it was used on another site.
  const clientData = JSON.parse(Buffer.from(wrong.response.clientDataJSON, 'base64url'));
  wrong.response.clientDataJSON = b64(JSON.stringify({ ...clientData, origin: 'https://evil.example' }));
  assert.equal((await call('/api/auth/passkey/verify', { body: { response: wrong } })).status, 400);
  // A passkey this site never saw.
  const o2 = await call('/api/auth/passkey/options', { body: {} });
  assert.equal((await call('/api/auth/passkey/verify', { body: { response: elsewhere.signIn(o2.data.options) } })).status, 400);
  // Registering without user verification (no PIN or fingerprint).
  const cookie = session('ed@example.com', { ageMinutes: 1 });
  const ro = await call(TOOLS, { cookie, body: { action: 'options' } });
  const noUv = await call(TOOLS, { cookie, body: { action: 'register', response: device().register(ro.data.options, { uv: false }), name: 'x' } });
  assert.equal(noUv.status, 400);
  // A challenge made for signing in can't be used to register, nor the other way round.
  const so = await call('/api/auth/passkey/options', { body: {} });
  const swapped = await call(TOOLS, { cookie, body: { action: 'register', response: device().register(so.data.options), name: 'x' } });
  assert.equal(swapped.status, 400);
});

test('a passkey stops working the moment its owner leaves EDITORS', async () => {
  const dev = await addPasskey('ed@example.com');
  env.EDITORS = JSON.stringify(EDITORS.filter((e) => e.email !== 'ed@example.com'));
  const r = await passkeySignIn(dev);
  assert.equal(r.status, 400);
  assert.deepEqual(r.cookies, []);
  env.EDITORS = JSON.stringify([...EDITORS.filter((e) => e.email !== 'ed@example.com'), { email: 'ed@example.com', name: 'Ed', until: '2020-01-01' }]);
  assert.equal((await passkeySignIn(dev)).status, 400, 'lapsed term');
});

test('an editor renames and removes only their own passkeys', async () => {
  await addPasskey('ed@example.com');
  await addPasskey('web@example.com');
  const edKey = rows("SELECT id FROM passkeys WHERE email = 'ed@example.com'")[0].id;
  const webCookie = session('web@example.com');
  assert.equal((await call(TOOLS, { cookie: webCookie, body: { action: 'remove', id: edKey } })).status, 404);
  assert.equal((await call(TOOLS, { cookie: webCookie, body: { action: 'rename', id: edKey, name: 'Mine now' } })).status, 404);
  const edCookie = session('ed@example.com');
  const renamed = await call(TOOLS, { cookie: edCookie, body: { action: 'rename', id: edKey, name: 'Phone' } });
  assert.equal(renamed.data.passkeys[0].name, 'Phone');
  const removed = await call(TOOLS, { cookie: edCookie, body: { action: 'remove', id: edKey } });
  assert.equal(removed.data.passkeys.length, 0);
  assert.match(sent.at(-1).subject, /passkey was removed/);
});

test('admins see every editor and the record, and can remove all of a person\'s passkeys; editors can\'t', async () => {
  await addPasskey('ed@example.com');
  await addPasskey('ed@example.com', device(), 'Phone');
  const edTry = await call(TOOLS, { cookie: session('ed@example.com'), body: { action: 'remove-all', email: 'ed@example.com' } });
  assert.equal(edTry.status, 403);
  const admin = session('web@example.com');
  const view = await call(TOOLS, { cookie: admin });
  assert.equal(view.data.admin, true);
  assert.equal(view.data.people.find((p) => p.email === 'ed@example.com').passkeys, 2);
  assert.ok(view.data.log.some((r) => r.area === 'passkey' && r.method === 'added "Phone"'));
  const done = await call(TOOLS, { cookie: admin, body: { action: 'remove-all', email: 'ed@example.com' } });
  assert.equal(done.status, 200);
  assert.equal(done.data.people.find((p) => p.email === 'ed@example.com').passkeys, 0);
  assert.equal(sent.at(-1).to.email, 'ed@example.com');
  assert.match(sent.at(-1).text, /Web removed all your passkeys/);
});

test('changes must come from the site itself, and nobody signed out gets anything', async () => {
  const cookie = session('ed@example.com', { ageMinutes: 1 });
  assert.equal((await call(TOOLS, { cookie, body: { action: 'options' }, origin: 'https://evil.example' })).status, 403);
  const out = await call(TOOLS, {});
  assert.notEqual(out.status, 200);
  assert.equal(out.data?.passkeys, undefined);
});

test('the sign-in pages offer a passkey only where the site has its database', async () => {
  for (const path of ['/api/login', '/api/members/login']) {
    assert.match((await call(path)).text, /id="pk-go"/);
  }
  // The big button and the email box's passkey list wait until this browser has one; a small link is always there.
  const login = (await call('/api/login')).text;
  assert.match(login, /id="pk-any"/);
  assert.match(login, /<input id="email" type="email" autocomplete="email"/);
  delete env.FORMS_DB;
  env.MEMBERS = '';
  const page = await call('/api/login');
  assert.doesNotMatch(page.text, /id="pk-go"|src="\/js\/passkey\.js"/);
  assert.equal((await call('/api/auth/passkey/options', { body: {} })).status, 404);
  env.PASSKEYS = 'off';
});

test('older v1 editor sessions keep working', async () => {
  const r = await call(TOOLS, { cookie: session('ed@example.com', { v1: true }) });
  assert.equal(r.status, 200);
  assert.equal(r.data.me.email, 'ed@example.com');
});
