// Passkeys for editors and admins (ROADMAP 1.34; docs/security.md). Optional: the emailed code still works for everyone.
//
// A passkey is a key pair kept on the editor's device (Windows Hello, Face ID, a fingerprint, a phone or a security key). The
// site keeps only the public half, in its own database (FORMS_DB), so nothing here can sign anyone in by itself. Each sign-in
// signs a fresh, single-use challenge with the private half, after the device has checked the person (PIN, face or
// fingerprint: user verification is required).
//
// - Sign in: POST /api/auth/passkey/options, then /api/auth/passkey/verify. Only a passkey whose owner is in EDITORS today
//   opens anything, so removing someone from EDITORS ends their passkeys at once, as it ends their sessions.
// - Manage: /admin/passkeys.json (Site tools > Your sign-in). Adding a passkey needs a sign-in less than FRESH_MINUTES old,
//   so a stolen session cookie can't add one. The owner gets an email whenever one is added or removed.
// - Admins (EDITORS "admin": true) see every editor's passkeys and the sign-in record, and can remove all of a person's
//   passkeys (a lost device).
// - Sign-in record (signin_log): editors' sign-ins (code or passkey) and passkey changes, kept RECORD_DAYS days. Members-only
//   sign-ins are not recorded (Q-SV-104: only after the VOAD agrees).
// - Relying party (the address a passkey belongs to) is the host the sign-in page is on, e.g. wa.voad.net.
//
// Turned on wherever SIGNIN is "email" and the site has FORMS_DB; PASSKEYS = "off" turns it off.

import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { allowed, editorEntries, editorSignedIn, findEditor } from './email-signin.js';

const CHALLENGE_MINUTES = 5;
export const FRESH_MINUTES = 30;
const RECORD_DAYS = 90;
const MAX_PER_PERSON = 10;
const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(s).length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const line = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const PRIVATE = { headers: { 'Cache-Control': 'private, no-store' } };
const reply = (data, status = 200) => Response.json(data, { status, ...PRIVATE });
const refuse = (status, message) => reply({ ok: false, message }, status);

export const PASSKEY_TABLES = [
  `CREATE TABLE IF NOT EXISTS passkeys (
    id TEXT PRIMARY KEY, email TEXT NOT NULL, public_key TEXT NOT NULL, counter INTEGER NOT NULL DEFAULT 0,
    transports TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', backed_up INTEGER NOT NULL DEFAULT 0,
    created TEXT NOT NULL, last_used TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX IF NOT EXISTS passkeys_email ON passkeys (email)',
  `CREATE TABLE IF NOT EXISTS passkey_challenges (
    challenge TEXT PRIMARY KEY, kind TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS signin_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, email TEXT NOT NULL, area TEXT NOT NULL, method TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT '')`,
];

export const passkeysOn = (env) => env.SIGNIN === 'email' && Boolean(env.FORMS_DB) && env.PASSKEYS !== 'off';

/** Runs a query, making the tables the first time a site needs them. */
async function query(env, run) {
  const d = env.FORMS_DB;
  try { return await run(d); } catch (e) {
    if (!/no such table/i.test(String(e?.message ?? e))) throw e;
    await d.batch(PASSKEY_TABLES.map((t) => d.prepare(t)));
    return run(d);
  }
}

const relyingParty = (request) => { const u = new URL(request.url); return { rpID: u.hostname, origin: u.origin }; };
const now = () => new Date().toISOString();
const isAdmin = (env, email) => Boolean(editorEntries(env).find((e) => e.email === email)?.admin);

// ---- challenges: made here, kept 5 minutes, used once ------------------------------------------------
async function keepChallenge(env, challenge, kind, email = '') {
  const t = Math.floor(Date.now() / 1000);
  await query(env, (d) => d.batch([
    d.prepare('DELETE FROM passkey_challenges WHERE expires < ?').bind(t),
    d.prepare('INSERT INTO passkey_challenges (challenge, kind, email, expires) VALUES (?, ?, ?, ?)').bind(challenge, kind, email, t + CHALLENGE_MINUTES * 60),
  ]));
}
/** True once for a challenge this site made, of this kind (and for this person), that hasn't run out. */
async function useChallenge(env, challenge, kind, email = '') {
  if (!challenge) return false;
  const r = await query(env, (d) => d.prepare('DELETE FROM passkey_challenges WHERE challenge = ? AND kind = ? AND email = ? AND expires >= ?')
    .bind(challenge, kind, email, Math.floor(Date.now() / 1000)).run());
  return r.meta?.changes === 1;
}
function challengeIn(response) {
  try { return JSON.parse(new TextDecoder().decode(unb64u(response.response.clientDataJSON))).challenge ?? ''; } catch { return ''; }
}

// ---- the sign-in record ------------------------------------------------------------------------------
/** One line in the sign-in record. A record that can't be written never stops a sign-in. */
export async function record(env, request, email, area, method) {
  if (!env.FORMS_DB) return;
  try {
    const cutoff = new Date(Date.now() - RECORD_DAYS * 86400_000).toISOString();
    await query(env, (d) => d.batch([
      d.prepare('INSERT INTO signin_log (at, email, area, method, country) VALUES (?, ?, ?, ?, ?)').bind(now(), email, area, line(method, 120), line(request.cf?.country, 8)),
      d.prepare('DELETE FROM signin_log WHERE at < ?').bind(cutoff),
    ]));
  } catch (e) { console.error('Sign-in record: could not write', e); }
}

async function countFor(env, email) {
  const r = await query(env, (d) => d.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE email = ?').bind(email).first());
  return r?.n ?? 0;
}
/** After an emailed-code sign-in: should the page offer to add a passkey? Only to editors with none yet. */
export async function offerPasskey(env, email) {
  if (!passkeysOn(env) || !findEditor(env, email)) return false;
  try { return (await countFor(env, email)) === 0; } catch (e) { console.error('Passkeys', e); return false; }
}

async function tell(env, request, siteName, to, subject, what) {
  if (!env.EMAIL?.send || !env.SIGNIN_FROM) return;
  const host = new URL(request.url).host;
  try {
    await env.EMAIL.send({
      from: { email: env.SIGNIN_FROM, name: siteName }, to: { email: to.email, name: to.name }, subject,
      text: `Hello ${to.name},\n\n${what}\n\nIf this wasn't you, email webmaster@voad.net now. You can see and remove your passkeys on Site tools > Your sign-in: https://${host}/admin/passkeys/\n\n${host}`,
    });
  } catch (e) { console.error('Passkeys: notice not sent', e); }
}

// ---- signing in --------------------------------------------------------------------------------------
/** /api/auth/passkey/*: the sign-in page's passkey button. Null for anything else. */
export async function passkeySignInRoutes(request, env, { siteName }) {
  const { pathname } = new URL(request.url);
  if (request.method !== 'POST' || !pathname.startsWith('/api/auth/passkey/')) return null;
  if (!passkeysOn(env)) return refuse(404, 'Passkeys are not turned on for this site.');
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const { rpID, origin } = relyingParty(request);
  if (pathname === '/api/auth/passkey/options') {
    if (!(await allowed(env, `passkey:${ip}`, 10))) return refuse(429, 'Too many tries. Please wait a minute.');
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', timeout: 120_000 });
    await keepChallenge(env, options.challenge, 'signin');
    return reply({ ok: true, options });
  }
  if (pathname === '/api/auth/passkey/verify') {
    if (!(await allowed(env, `passkey:${ip}`, 10))) return refuse(429, 'Too many tries. Please wait a minute.');
    const body = await request.json().catch(() => null);
    const response = body?.response;
    const challenge = response ? challengeIn(response) : '';
    if (!(await useChallenge(env, challenge, 'signin'))) return refuse(400, 'That took too long. Please try again.');
    const row = await query(env, (d) => d.prepare('SELECT * FROM passkeys WHERE id = ?').bind(line(response.id, 400)).first());
    const editor = row && findEditor(env, row.email);
    if (!editor) return refuse(400, "That passkey isn't set up for this site. Sign in with an emailed code instead.");
    let result;
    try {
      result = await verifyAuthenticationResponse({
        response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: row.id, publicKey: unb64u(row.public_key), counter: row.counter, transports: row.transports ? row.transports.split(',') : undefined },
      });
    } catch (e) {
      console.warn('Passkey sign-in refused:', e?.message ?? e);
      return refuse(400, "That passkey couldn't be checked. Try again, or sign in with an emailed code.");
    }
    if (!result.verified) return refuse(400, "That passkey couldn't be checked. Try again, or sign in with an emailed code.");
    await query(env, (d) => d.prepare('UPDATE passkeys SET counter = ?, last_used = ? WHERE id = ?').bind(result.authenticationInfo.newCounter, now(), row.id).run());
    await record(env, request, editor.email, 'editor', 'passkey');
    return editorSignedIn(env, editor, 'passkey');
  }
  return refuse(404, 'Not found.');
}

// ---- Site tools > Your sign-in -----------------------------------------------------------------------
const mine = async (env, email) => (await query(env, (d) => d.prepare('SELECT id, name, created, last_used, backed_up FROM passkeys WHERE email = ? ORDER BY created').bind(email).all())).results
  .map((p) => ({ ...p, backed_up: Boolean(p.backed_up) }));
const userId = async (host, email) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`${host}|${email}`))).slice(0, 16);

/** /admin/passkeys.json. who: the signed-in editor (readSession), with method and issued. */
export async function adminPasskeys(request, env, who, { siteName }) {
  if (!passkeysOn(env)) return reply({ ok: true, connected: false });
  const me = who?.email ? findEditor(env, who.email) : null;
  if (!me) return refuse(403, 'Only editors have passkeys.');
  const admin = isAdmin(env, me.email);
  const fresh = Number(who.issued) > Date.now() / 1000 - FRESH_MINUTES * 60;
  const { rpID, origin } = relyingParty(request);
  let done = {};
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== origin) return refuse(403, 'Not from this site.');
    const body = await request.json().catch(() => null);
    const action = body?.action;
    if (action === 'options' || action === 'register') {
      if (!fresh) return refuse(403, `To add a passkey, sign in again first (sign-ins older than ${FRESH_MINUTES} minutes can't add one).`);
      const have = await mine(env, me.email);
      if (have.length >= MAX_PER_PERSON) return refuse(400, `You have ${MAX_PER_PERSON} passkeys already. Remove one first.`);
      if (action === 'options') {
        const options = await generateRegistrationOptions({
          rpName: siteName, rpID, userName: me.email, userDisplayName: me.name, userID: await userId(rpID, me.email),
          attestationType: 'none', timeout: 120_000,
          excludeCredentials: have.map((p) => ({ id: p.id })),
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        });
        await keepChallenge(env, options.challenge, 'register', me.email);
        return reply({ ok: true, options });
      }
      const response = body.response;
      const challenge = response ? challengeIn(response) : '';
      if (!(await useChallenge(env, challenge, 'register', me.email))) return refuse(400, 'That took too long. Please try again.');
      let result;
      try {
        result = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
      } catch (e) {
        console.warn('Passkey not added:', e?.message ?? e);
        return refuse(400, "The passkey couldn't be added. Please try again.");
      }
      if (!result.verified) return refuse(400, "The passkey couldn't be added. Please try again.");
      const { credential, credentialBackedUp } = result.registrationInfo;
      const name = line(body.name, 60) || 'Passkey';
      try {
        await query(env, (d) => d.prepare('INSERT INTO passkeys (id, email, public_key, counter, transports, name, backed_up, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(credential.id, me.email, b64u(credential.publicKey), credential.counter, (credential.transports ?? []).join(','), name, credentialBackedUp ? 1 : 0, now()).run());
      } catch (e) {
        if (/UNIQUE|PRIMARY KEY/i.test(String(e?.message ?? e))) return refuse(409, 'That passkey is already added.');
        throw e;
      }
      await record(env, request, me.email, 'passkey', `added "${name}"`);
      await tell(env, request, siteName, me, `A passkey was added to your ${siteName} sign-in`, `A passkey named "${name}" was just added, so it can now sign you in to the ${siteName} website editor.`);
      done = { added: name };
    } else if (action === 'rename') {
      const name = line(body.name, 60);
      if (!name) return refuse(400, 'Type a name.');
      const r = await query(env, (d) => d.prepare('UPDATE passkeys SET name = ? WHERE id = ? AND email = ?').bind(name, line(body.id, 400), me.email).run());
      if (r.meta?.changes !== 1) return refuse(404, 'That passkey is no longer here.');
    } else if (action === 'remove') {
      const row = await query(env, (d) => d.prepare('SELECT name FROM passkeys WHERE id = ? AND email = ?').bind(line(body.id, 400), me.email).first());
      if (!row) return refuse(404, 'That passkey is no longer here.');
      await query(env, (d) => d.prepare('DELETE FROM passkeys WHERE id = ? AND email = ?').bind(line(body.id, 400), me.email).run());
      await record(env, request, me.email, 'passkey', `removed "${row.name}"`);
      await tell(env, request, siteName, me, `A passkey was removed from your ${siteName} sign-in`, `The passkey named "${row.name}" was just removed. It can no longer sign you in.`);
    } else if (action === 'remove-all') {
      if (!admin) return refuse(403, 'Only an admin can do that.');
      const email = line(body.email, 200).toLowerCase();
      const r = await query(env, (d) => d.prepare('DELETE FROM passkeys WHERE email = ?').bind(email).run());
      if (!r.meta?.changes) return refuse(404, 'They have no passkeys.');
      await record(env, request, email, 'passkey', `all ${r.meta.changes} removed by ${me.name}`);
      const person = editorEntries(env).find((e) => e.email === email);
      if (person) await tell(env, request, siteName, person, `Your passkeys for ${siteName} were removed`, `${me.name} removed all your passkeys for the ${siteName} website editor. Sign in with an emailed code, and add a new passkey if you like.`);
    } else return refuse(400, 'Unknown action.');
  }
  const answer = { ok: true, connected: true, ...done, me: { name: me.name, email: me.email }, admin, fresh, freshMinutes: FRESH_MINUTES, passkeys: await mine(env, me.email) };
  if (admin) {
    const [keys, log] = await query(env, (d) => d.batch([
      d.prepare('SELECT email, COUNT(*) AS n, MAX(last_used) AS last_used FROM passkeys GROUP BY email'),
      d.prepare('SELECT at, email, area, method, country FROM signin_log ORDER BY id DESC LIMIT 100'),
    ]));
    const byEmail = new Map(keys.results.map((k) => [k.email, k]));
    const today = new Date().toISOString().slice(0, 10);
    answer.people = editorEntries(env).map((e) => ({
      name: e.name, email: e.email, role: e.role ?? '', admin: Boolean(e.admin), lapsed: Boolean(e.until && e.until < today),
      passkeys: byEmail.get(e.email)?.n ?? 0, last_used: byEmail.get(e.email)?.last_used ?? '',
    }));
    // Passkeys left behind by people no longer in EDITORS: they open nothing, but an admin can clear them.
    for (const [email, k] of byEmail) if (!answer.people.some((p) => p.email === email)) answer.people.push({ name: email, email, role: 'Not an editor now', admin: false, lapsed: true, passkeys: k.n, last_used: k.last_used ?? '' });
    answer.log = log.results;
    answer.recordDays = RECORD_DAYS;
  }
  return reply(answer);
}
