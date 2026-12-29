// Emailed-code sign-in for the editor and Site tools (voad({ editor: 'email' }), Worker var SIGNIN = "email").
//
// 1. /api/auth (the editor's sign-in popup) and /api/login (the /admin gate) show one small page: the editor
//    types their email address, gets a 6-digit code by email, and types it in. Only addresses in the EDITORS
//    var get a code; everyone else sees the same "check your email" message, so the page never says who edits.
// 2. A good code gives a signed session: a token for the editor (handed to Sveltia like a GitHub token) and a
//    cookie for /admin. Both last 14 days, or the site's var EDITOR_SESSION_DAYS. Nothing is stored: codes and sessions are HMAC-signed with
//    SESSION_SECRET, and wrong codes are slowed by the SIGNIN_LIMIT rate limiter.
// 3. The editor's GitHub calls go to /api/github/* (config.yml api_root), where this Worker checks the session
//    and forwards them to GitHub with a GitHub App installation token limited to this site's repo. Editors need
//    no GitHub account; each commit message ends with "Edited by <name> <email>".
//
// Members (0.16.0): the same code flow with a lower role. The site's database (worker/members.js; Site tools > Members) holds
// who may sign in to /members/ and who shows in the member directory; editors are members too. Member
// codes and sessions are signed with different prefixes, so a member code or cookie is never an editor's, and a member
// session opens nothing under /admin or the editor's GitHub calls. Personnel contacts are served only from here
// (/api/members/people), never from static files.
//
// Worker settings (wrangler.jsonc): vars SIGNIN "email", SIGNIN_FROM (a sender address on an Email Service
// domain), EDITORS (JSON: [{ "email": "...", "name": "..." }]); bindings send_email EMAIL and ratelimits
// SIGNIN_LIMIT; secrets SESSION_SECRET, GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, optional GITHUB_APP_INSTALLATION_ID.

// Passkeys (1.34, worker/passkeys.js): an editor may also sign in with a passkey; the emailed code still works for everyone.
// Editor sessions (v2) say how and when the person signed in, so adding a passkey can ask for a fresh sign-in.

import { directoryPeople, memberByEmail } from './members.js';
import { memberContacts } from './contacts.js';
import { offerPasskey, passkeySignInRoutes, passkeysOn, record } from './passkeys.js';

const SESSION_DAYS = 14;
/** How long an editor stays signed in: the Worker var EDITOR_SESSION_DAYS (1 to 30), or 14 days. */
export const editorDays = (env) => {
  const days = Number(env.EDITOR_SESSION_DAYS);
  return Number.isInteger(days) && days >= 1 && days <= 30 ? days : SESSION_DAYS;
};
// Longer for members, so fewer codes go out. It opens no editing, and removing a member ends it at once.
const MEMBER_SESSION_DAYS = 30;
const daysFor = (env, area) => (area === 'member' ? MEMBER_SESSION_DAYS : editorDays(env));
const CODE_MINUTES = 10;
const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uText = (s) => b64u(enc.encode(s));
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const unb64uText = (s) => new TextDecoder().decode(unb64u(s));

async function mac(env, text) {
  if (!env.SESSION_SECRET) throw new Error('SESSION_SECRET is not set');
  const key = await crypto.subtle.importKey('raw', enc.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text))));
}
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Everyone in the EDITORS var (written from the roster by voad-roster, ADR-0026): [{ email, name, role?, until?, admin? }]. */
export function editorEntries(env) {
  try {
    return (JSON.parse(env.EDITORS || '[]')).filter((e) => e?.email).map((e) => ({ ...e, email: String(e.email).trim().toLowerCase(), name: String(e.name || e.email).trim() }));
  } catch {
    console.error('EDITORS is not valid JSON');
    return [];
  }
}
/** The site's editors today: an entry whose `until` date has passed has lapsed, even before the next publish. */
export function editors(env) {
  const today = new Date().toISOString().slice(0, 10);
  return editorEntries(env).filter((e) => !e.until || e.until >= today);
}
export const findEditor = (env, email) => editors(env).find((e) => e.email === String(email || '').trim().toLowerCase());

/** Who may sign in to the members area: current members (the site's database, worker/members.js) and every current editor (editors are members too). */
const findMember = async (env, email) => {
  const listed = await memberByEmail(env, email), editor = findEditor(env, email);
  if (!listed) return editor;
  return editor ? { ...listed, board_only: false } : listed; // "help requests only" never narrows an editor
};

// ---- sessions --------------------------------------------------------------------------------------
// Editor: v2.<email>.<expires>.<method: code|passkey>.<signed in at>.<mac>. Member: m1.<email>.<expires>.<mac>.
// Older v1 editor sessions (no method or time) stay good until they expire; they count as an emailed code, not fresh.
async function makeSession(env, email, area = 'editor', { method = 'code', iat, exp } = {}) {
  const t = Math.floor(Date.now() / 1000);
  const expires = exp ?? t + daysFor(env, area) * 86400;
  if (area === 'member') {
    const body = `${b64uText(email)}.${expires}`;
    return `m1.${body}.${await mac(env, `msession|${body}`)}`;
  }
  const body = `${b64uText(email)}.${expires}.${method === 'passkey' ? 'passkey' : 'code'}.${iat ?? t}`;
  return `v2.${body}.${await mac(env, `session2|${body}`)}`;
}
/** The editor a session token or cookie value belongs to, with how (method) and when (issued) they signed in, or null.
 * Removed editors lose access at once. */
export async function readSession(env, value) {
  const parts = String(value || '').split('.');
  const [v, who, exp] = parts;
  if (!who || !(Number(exp) > Date.now() / 1000) || !env.SESSION_SECRET) return null;
  let method = 'code', issued = 0;
  if (v === 'v1' && parts.length === 4) {
    if (!same(parts[3], await mac(env, `session|${who}.${exp}`))) return null;
  } else if (v === 'v2' && parts.length === 6) {
    if (!same(parts[5], await mac(env, `session2|${parts.slice(1, 5).join('.')}`))) return null;
    method = parts[3];
    issued = Number(parts[4]) || 0;
  } else return null;
  try {
    const editor = findEditor(env, unb64uText(who));
    return editor ? { ...editor, method, issued, expires: Number(exp) } : null;
  } catch { return null; }
}
export const SESSION_COOKIE = 'admin_session';
export const MEMBER_COOKIE = 'member_session';
// Readable by the public pages (/js/account.js), so they can ask who is signed in. They hold no name and open nothing.
export const hint = (name, seconds) => `${name}=${seconds ? 1 : ''}; Path=/; Secure; SameSite=Lax; Max-Age=${seconds}`;
const dropCookie = (name) => `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
const cookieValue = (request, name) => (request.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|; )${name}=([^;]+)`))?.[1];
export async function cookieSession(request, env) {
  return readSession(env, cookieValue(request, SESSION_COOKIE));
}
/** The member a members-area session value belongs to, or null. Removed or lapsed members lose access at once. */
async function readMemberSession(env, value) {
  const [v, who, exp, sig] = String(value || '').split('.');
  if (v !== 'm1' || !who || !(Number(exp) > Date.now() / 1000) || !env.SESSION_SECRET) return null;
  if (!same(sig, await mac(env, `msession|${who}.${exp}`))) return null;
  let email;
  try { email = unb64uText(who); } catch { return null; }
  return (await findMember(env, email)) ?? null;
}
/** Who is signed in to the members area: a member's own cookie, or an editor's (editors are members). Null when nobody. */
export async function memberSession(request, env) {
  const member = await readMemberSession(env, cookieValue(request, MEMBER_COOKIE));
  if (member) return { ...member, via: 'member' };
  const editor = await cookieSession(request, env);
  return editor ? { ...editor, via: 'editor' } : null;
}

// ---- codes -----------------------------------------------------------------------------------------
function sixDigits() {
  const n = new Uint32Array(1);
  do crypto.getRandomValues(n); while (n[0] >= 4_294_000_000); // no bias toward low codes
  return String(n[0] % 1_000_000).padStart(6, '0');
}
const challengeFor = async (env, email, exp, code, area = 'editor') => `${exp}.${await mac(env, `${area === 'member' ? 'mcode' : 'code'}|${email}|${exp}|${code}`)}`;

const seen = new Map(); // fallback limiter for one Worker instance when no SIGNIN_LIMIT binding is set
export async function allowed(env, key, perMinute = 5) {
  if (env.SIGNIN_LIMIT?.limit) return (await env.SIGNIN_LIMIT.limit({ key })).success;
  const now = Date.now(), list = (seen.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  seen.set(key, list);
  return list.length <= perMinute;
}

async function sendCode(request, env, siteName, area = 'editor') {
  const member = area === 'member';
  const find = member ? findMember : findEditor;
  const { email } = await request.json().catch(() => ({}));
  const address = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) return Response.json({ ok: false, message: 'Please type a whole email address.' }, { status: 400 });
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!(await allowed(env, `send:${ip}`)) || !(await allowed(env, `send:${address}`, 3))) {
    return Response.json({ ok: false, message: 'Too many codes asked for. Please wait a minute and try again.' }, { status: 429 });
  }
  const exp = Math.floor(Date.now() / 1000) + CODE_MINUTES * 60;
  const editor = await find(env, address);
  const code = sixDigits();
  // Not an editor: the same answer and a challenge no code can match, and no email.
  const challenge = await challengeFor(env, address, exp, editor ? code : crypto.randomUUID(), area);
  if (editor) {
    if (!env.EMAIL?.send || !env.SIGNIN_FROM) {
      console.error('Email sign-in: the EMAIL binding or SIGNIN_FROM is missing');
      return Response.json({ ok: false, message: 'Sign-in by email is not connected yet. Please email webmaster@voad.net.' }, { status: 503 });
    }
    try {
      await env.EMAIL.send({
        from: { email: env.SIGNIN_FROM, name: siteName },
        to: { email: editor.email, name: editor.name },
        subject: `${code} is your ${siteName} sign-in code`,
        text: `Hello ${editor.name},\n\nYour code to sign in to ${member ? `the ${siteName} members area` : `the ${siteName} website editor`} is:\n\n    ${code}\n\nIt works for ${CODE_MINUTES} minutes. If you didn't ask for it, you can ignore this email; nobody can sign in without the code.\n\n${new URL(request.url).host}`,
      });
    } catch (e) {
      console.error('Email sign-in: sending failed', e);
      return Response.json({ ok: false, message: 'The code could not be sent. Please try again, or email webmaster@voad.net.' }, { status: 502 });
    }
  }
  return Response.json({ ok: true, challenge, message: `If ${address} ${member ? 'is on the members list' : 'can edit this site'}, a code is on its way. It works for ${CODE_MINUTES} minutes.` });
}

async function verifyCode(request, env, area = 'editor') {
  const member = area === 'member';
  const { email, code, challenge } = await request.json().catch(() => ({}));
  const address = String(email || '').trim().toLowerCase();
  const typed = String(code || '').replace(/\D/g, '');
  const [exp] = String(challenge || '').split('.');
  if (!(await allowed(env, `verify:${address}`))) return Response.json({ ok: false, message: 'Too many tries. Please wait a minute.' }, { status: 429 });
  if (!(Number(exp) > Date.now() / 1000)) return Response.json({ ok: false, message: 'That code has run out. Ask for a new one.' }, { status: 400 });
  const editor = await (member ? findMember : findEditor)(env, address);
  if (!editor || typed.length !== 6 || !same(challenge, await challengeFor(env, address, exp, typed, area))) {
    return Response.json({ ok: false, message: 'That code doesn\u2019t match. Check the newest email and try again.' }, { status: 400 });
  }
  // Editors' sign-ins go in the sign-in record (worker/passkeys.js); members-only sign-ins don't (Q-SV-104).
  const asEditor = findEditor(env, address);
  if (asEditor) await record(env, request, asEditor.email, 'editor', member ? 'code (members page)' : 'code');
  const offer = asEditor && (await offerPasskey(env, asEditor.email)) ? { passkey: 'offer' } : {};
  if (!member) return editorSignedIn(env, editor, 'code', offer);
  const token = await makeSession(env, editor.email, area);
  const headers = new Headers({ 'Set-Cookie': sessionCookie(env, MEMBER_COOKIE, token, area) });
  headers.append('Set-Cookie', hint('voad_member', daysFor(env, area) * 86400));
  // One Sign in button for everyone: an editor who signs in there is signed in to Site tools too. The same emailed code
  // proves the same address either way.
  if (asEditor) {
    headers.append('Set-Cookie', sessionCookie(env, SESSION_COOKIE, await makeSession(env, address, 'editor'), 'editor'));
    headers.append('Set-Cookie', hint('voad_editor', daysFor(env, 'editor') * 86400));
  }
  // A member's token stays in the cookie (HttpOnly): the page has no use for it.
  return Response.json({ ok: true, name: editor.name, ...offer }, { headers });
}
const sessionCookie = (env, name, value, kind) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${daysFor(env, kind) * 86400}`;
/** The answer that signs an editor in (emailed code or passkey): the Site tools cookie, the page hint, and the editor's token. */
export async function editorSignedIn(env, editor, method, extra = {}) {
  const token = await makeSession(env, editor.email, 'editor', { method });
  const headers = new Headers({ 'Set-Cookie': sessionCookie(env, SESSION_COOKIE, token, 'editor') });
  headers.append('Set-Cookie', hint('voad_editor', daysFor(env, 'editor') * 86400));
  return Response.json({ ok: true, token, name: editor.name, ...extra }, { headers, status: 200 });
}

// ---- the sign-in page --------------------------------------------------------------------------------
function signInPage(request, siteName, mode, next, ready = null, area = 'editor', passkeys = false) {
  const member = area === 'member';
  const base = member ? '/api/members' : '/api/auth';
  const nonce = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const origin = new URL(request.url).origin;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Sign in · ${esc(siteName)}</title>
<style nonce="${nonce}">
body { margin: 0; font: 17px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; background: #f4f6f8; color: #1d2430; }
main { max-width: 26rem; margin: 8vh auto; padding: 1.8rem; background: #fff; border-radius: 10px; box-shadow: 0 6px 24px rgb(0 0 0 / .08); }
h1 { font-size: 1.35rem; margin: 0 0 .3rem; } p { margin: .4rem 0 1rem; color: #4a5462; }
label { display: block; font-weight: 600; margin-bottom: .3rem; }
input { box-sizing: border-box; width: 100%; font: inherit; padding: .65rem .75rem; border: 2px solid #c8d0da; border-radius: 6px; }
input:focus { outline: none; border-color: #1f5fa8; } input.code { font-size: 1.6rem; letter-spacing: .35em; text-align: center; }
button { margin-top: 1rem; width: 100%; font: inherit; font-weight: 700; padding: .7rem; border: 0; border-radius: 6px; background: #1f5fa8; color: #fff; cursor: pointer; }
button[disabled] { opacity: .6; cursor: wait; } .link { background: none; color: #1f5fa8; width: auto; padding: 0; font-weight: 600; margin-top: .8rem; text-decoration: underline; }
.msg { min-height: 1.5em; font-weight: 600; color: #1d2430; } .msg.bad { color: #b3261e; } [hidden] { display: none !important; }
button.alt { margin-top: 0; background: #fff; color: #1f5fa8; border: 2px solid #1f5fa8; }
.or { display: flex; align-items: center; gap: .6rem; margin: 1.1rem 0 .2rem; color: #4a5462; font-size: .95rem; }
.or::before, .or::after { content: ""; flex: 1; border-top: 1px solid #c8d0da; }
h2 { font-size: 1.15rem; margin: 0 0 .3rem; }
</style>${passkeys ? `<script nonce="${nonce}" src="/js/passkey.js"></script>` : ''}</head><body><main>
<h1>${member ? `${esc(siteName)} members area` : `Sign in to ${esc(siteName)}`}</h1>
${passkeys ? `<div id="pk" hidden><button type="button" class="alt" id="pk-go">${member ? 'Editors: sign in with a passkey' : 'Sign in with a passkey'}</button><p class="or">or</p></div>` : ''}
<form id="ask"><p>${member ? 'This part of the site is for members. Type the email address your VOAD has on file and we will email you a 6-digit code. No password needed.' : "We'll email you a 6-digit code. No password or GitHub account needed."}</p>
<label for="email">Your email address</label><input id="email" type="email" autocomplete="email" required autofocus>
<button type="submit">Email me a code</button></form>
<form id="check" hidden><p class="msg" id="sent" role="status"></p>
<label for="code">The code from the email</label><input id="code" class="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" required>
<button type="submit">Sign in</button><button type="button" class="link" id="again">Use a different address or send a new code</button></form>
${passkeys ? `<form id="offer" hidden><h2>Add a passkey?</h2><p>Next time, sign in with your fingerprint, face or device PIN instead of waiting for an email. It's optional, and emailed codes keep working.</p>
<button type="submit">Add a passkey</button><button type="button" class="link" id="later">Not now</button></form>` : ''}
<p class="msg" id="msg" role="alert"></p>
${passkeys ? `<p id="pk-other" hidden><button type="button" class="link" id="pk-any">${member ? 'Editors with a passkey: sign in with it' : 'Have a passkey? Sign in with it'}</button></p>` : ''}
</main><script nonce="${nonce}">
const mode = ${JSON.stringify(mode)}, next = ${JSON.stringify(next)}, expected = ${JSON.stringify(origin)}, ready = ${JSON.stringify(ready).replace(/</g, '\\u003c')};
const $ = (id) => document.getElementById(id);
let challenge = '';
const say = (text, bad) => { $('msg').textContent = text || ''; $('msg').classList.toggle('bad', !!bad); };
async function post(path, body, button) {
  button.disabled = true; say('');
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
    const data = await res.json().catch(() => ({ ok: false, message: 'Something went wrong. Please try again.' }));
    if (!data.ok) say(data.message, true);
    return data;
  } catch { say('No connection. Please try again.', true); return { ok: false }; }
  finally { button.disabled = false; }
}
function handOver(token) {
  // The editor (Sveltia) listens for this exchange, as with GitHub sign-in. Replies go only to this site.
  const message = 'authorization:github:success:' + JSON.stringify({ token, provider: 'github' });
  addEventListener('message', (event) => { if (event.origin === expected && event.data === 'authorizing:github') event.source.postMessage(message, expected); });
  if (window.opener) window.opener.postMessage('authorizing:github', expected);
  say('Signed in. You can close this window if it stays open.');
}
if (ready) { $('ask').hidden = true; handOver(ready); }
$('ask').addEventListener('submit', async (e) => {
  e.preventDefault();
  stopPasskey();
  const data = await post(${JSON.stringify(`${base}/email`)}, { email: $('email').value }, e.submitter || $('ask').querySelector('button'));
  if (!data.ok) return;
  challenge = data.challenge; $('sent').textContent = data.message;
  $('ask').hidden = true; $('check').hidden = false; $('code').focus();
});
$('again').addEventListener('click', () => { $('check').hidden = true; $('ask').hidden = false; $('code').value = ''; say(''); $('email').focus(); });
// Passkeys (worker/passkeys.js, public/js/passkey.js). The big button and the browser's list under the email box show only
// in a browser that has added or used a passkey here ("voad-passkey" in localStorage), so nobody is offered one they don't
// have. Elsewhere a small link stays, for a passkey kept on a phone or in a password manager.
const pk = ${passkeys ? 'Boolean(window.voadPasskey?.supported())' : 'false'};
const finish = (data) => { if (mode === 'page') location.replace(next); else handOver(data.token); };
const store = (key, value) => {
  try { if (value === undefined) return localStorage.getItem(key); if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* private browsing: nothing is remembered */ }
  return null;
};
const HAS = 'voad-passkey';
// The one passkey request the page is waiting for. Starting another, or moving on to the code or the offer, ends it, and
// an answer from an ended request is never shown (a password manager may only answer it when the next one starts).
let attempt = null;
function stopPasskey() { if (attempt) { attempt.abort(); attempt = null; } }
async function passkeyIn(conditional, button) {
  stopPasskey();
  const mine = new AbortController();
  attempt = mine;
  const current = () => attempt === mine;
  try {
    const res = await fetch('/api/auth/passkey/options', { method: 'POST', headers: { Accept: 'application/json' }, credentials: 'same-origin' });
    const o = await res.json().catch(() => ({ ok: false, message: 'Something went wrong. Please try again.' }));
    if (!current()) return;
    if (!o.ok) { if (!conditional) say(o.message, true); return; }
    const response = await voadPasskey.get(o.options, { conditional, signal: mine.signal });
    if (!current()) return;
    attempt = null;
    const data = await post('/api/auth/passkey/verify', { response }, button || $('pk-go'));
    if (data.ok) { store(HAS, '1'); finish(data); } else if (/isn.t set up/.test(data.message || '')) store(HAS, null);
  } catch (err) {
    if (!current() || conditional || err?.name === 'AbortError') return;
    attempt = null;
    say(err?.name === 'NotAllowedError' ? 'No passkey was used. If you haven\\u2019t added one on this device, get a code by email.' : 'A passkey could not be used here. Get a code by email instead.', true);
  }
}
const LATER = 'voad-passkey-later';
const askedLately = () => Date.now() - Number(store(LATER) || 0) < 30 * 86400_000;
if (pk && !ready) {
  if (store(HAS) === '1') {
    $('pk').hidden = false;
    $('email').autocomplete = 'email webauthn';
    voadPasskey.autofill().then((yes) => { if (yes && $('check').hidden && $('offer').hidden) passkeyIn(true); });
  } else $('pk-other').hidden = false;
  $('pk-go').addEventListener('click', () => passkeyIn(false, $('pk-go')));
  $('pk-any').addEventListener('click', () => passkeyIn(false, $('pk-any')));
  $('later').addEventListener('click', () => { store(LATER, String(Date.now())); location.replace(next); });
  $('offer').addEventListener('submit', async (e) => {
    e.preventDefault();
    stopPasskey();
    say('');
    const button = $('offer').querySelector('button[type=submit]');
    const o = await post('/admin/passkeys.json', { action: 'options' }, button);
    if (!o.ok) return;
    let response;
    try { response = await voadPasskey.create(o.options); } catch (err) {
      say(err?.name === 'NotAllowedError' ? 'No passkey was added. Try again, or choose Not now.' : 'This device could not add a passkey. Choose Not now; you can add one later on Site tools.', true);
      return;
    }
    const r = await post('/admin/passkeys.json', { action: 'register', response, name: voadPasskey.deviceName() }, button);
    if (!r.ok) return;
    store(HAS, '1');
    say('Passkey added. Next time, choose "Sign in with a passkey".');
    setTimeout(() => location.replace(next), 1500);
  });
}
$('check').addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = await post(${JSON.stringify(`${base}/verify`)}, { email: $('email').value, code: $('code').value, challenge }, $('check').querySelector('button[type=submit]'));
  if (!data.ok) return;
  stopPasskey();
  if (pk && mode === 'page' && data.passkey === 'offer' && !askedLately()) {
    say('');
    $('check').hidden = true; $('pk').hidden = true; $('pk-other').hidden = true; $('offer').hidden = false; $('offer').querySelector('button').focus();
    return;
  }
  finish(data);
});
</script></body></html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      'Cross-Origin-Opener-Policy': mode === 'popup' ? 'unsafe-none' : 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

// ---- GitHub App installation token -------------------------------------------------------------------
function derLength(n) {
  if (n < 128) return [n];
  const bytes = [];
  for (; n; n >>= 8) bytes.unshift(n & 255);
  return [0x80 | bytes.length, ...bytes];
}
// GitHub hands out keys as PKCS#1 ("BEGIN RSA PRIVATE KEY"); Web Crypto reads PKCS#8, so wrap it.
export function pemToPkcs8(pem) {
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s+/g, '')), (c) => c.charCodeAt(0));
  if (!/BEGIN RSA PRIVATE KEY/.test(pem)) return der;
  const algorithm = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octets = [0x04, ...derLength(der.length)];
  const inner = 3 + algorithm.length + octets.length + der.length;
  const out = new Uint8Array(1 + derLength(inner).length + inner);
  out.set([0x30, ...derLength(inner), 0x02, 0x01, 0x00, ...algorithm, ...octets]);
  out.set(der, out.length - der.length);
  return out;
}
export async function appJwt(appId, pem) {
  const key = await crypto.subtle.importKey('pkcs8', pemToPkcs8(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64uText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64uText(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(appId) }))}`;
  return `${body}.${b64u(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(body))))}`;
}
const gh = (path, init = {}) => fetch(`https://api.github.com${path}`, {
  ...init, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'voad-site-theme', 'X-GitHub-Api-Version': '2022-11-28', ...init.headers },
});
// One cached token per repo and kind: 'write' for the editor (contents only), 'read' for the tools page.
const installTokens = new Map();
let installation = null;
export async function installationToken(env, repo, kind = 'write') {
  const key = `${repo} ${kind}`;
  const cached = installTokens.get(key);
  if (cached && cached.expires - Date.now() > 5 * 60_000) return cached.token;
  if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) throw new Error('Saving is not connected yet (the GitHub App settings are missing).');
  const jwt = await appJwt(env.GITHUB_APP_ID, env.GITHUB_APP_PRIVATE_KEY);
  const auth = { Authorization: `Bearer ${jwt}` };
  if (!installation || installation.repo !== repo) {
    const res = await gh(`/repos/${repo}/installation`, { headers: auth });
    if (!res.ok) throw new Error(`The GitHub App is not installed on ${repo} (${res.status}).`);
    const data = await res.json();
    installation = { repo, id: env.GITHUB_APP_INSTALLATION_ID || data.id, permissions: data.permissions || {} };
  }
  // Only this site's repo, and only what each use needs. Reading asks for read access to whatever
  // the App was granted (contents always; issues and actions once they are added to the App).
  const permissions = kind === 'write'
    ? { contents: 'write', metadata: 'read' }
    : Object.fromEntries(['contents', 'issues', 'actions', 'metadata'].filter((p) => installation.permissions[p]).map((p) => [p, 'read']));
  const res = await gh(`/app/installations/${installation.id}/access_tokens`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ repositories: [repo.split('/')[1]], permissions }),
  });
  if (!res.ok) throw new Error(`GitHub refused an installation token (${res.status}).`);
  const data = await res.json();
  installTokens.set(key, { token: data.token, expires: Date.parse(data.expires_at) });
  return data.token;
}
// For the tools page (status.json): a read-only token, or null when the App isn't set up.
export async function statusToken(env, repo) {
  if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) return null;
  try { return await installationToken(env, repo, 'read'); } catch { return null; }
}

// ---- the editor's GitHub API, through this Worker ----------------------------------------------------
async function githubProxy(request, env, repo, sub) {
  const bearer = request.headers.get('Authorization')?.match(/^(?:token|Bearer)\s+(\S+)$/i)?.[1];
  const editor = await readSession(env, bearer);
  if (!editor) return Response.json({ message: 'Bad credentials' }, { status: 401 });
  if (sub === '/user') {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(editor.email)));
    return Response.json({
      id: new DataView(digest.buffer).getUint32(0), login: editor.email.split('@')[0].replace(/[^A-Za-z0-9-]/g, '-'),
      name: editor.name, email: editor.email, avatar_url: '', html_url: `mailto:${editor.email}`, type: 'User', bot: false,
    }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const isGraphQL = sub === '/graphql';
  const own = new RegExp(`^/repos/${repo.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(/|$)`, 'i');
  if (!isGraphQL && !own.test(sub) && sub !== '/rate_limit') return Response.json({ message: 'Not Found' }, { status: 404 });
  let body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.text();
  if (isGraphQL && body && body.includes('createCommitOnBranch')) {
    // The App makes the commit; the message says who made the change.
    try {
      const q = JSON.parse(body);
      const msg = q.variables?.input?.message;
      if (msg) msg.body = `${msg.body ? `${msg.body}\n\n` : ''}Edited by ${editor.name} <${editor.email}>`;
      body = JSON.stringify(q);
    } catch { /* leave it as sent */ }
  }
  let token;
  try { token = await installationToken(env, repo); } catch (e) { return Response.json({ message: e.message }, { status: 503 }); }
  const url = new URL(request.url);
  const upstream = await gh(`${sub}${url.search}`, {
    method: request.method, body,
    headers: { Authorization: `Bearer ${token}`, Accept: request.headers.get('Accept') ?? 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
  });
  // App tokens don't report the person's permissions on the repo, and the editor checks them before it
  // lets anyone save: a signed-in editor may save, so say so.
  if (request.method === 'GET' && upstream.ok && sub.toLowerCase() === `/repos/${repo}`.toLowerCase()) {
    const data = await upstream.json();
    data.permissions = { admin: false, maintain: false, push: true, triage: true, pull: true };
    return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
  }
  const headers = new Headers();
  for (const h of ['content-type', 'etag', 'last-modified', 'link', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set('Cache-Control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers });
}

/** Handles the sign-in and editor API routes; null for anything else. */
export async function emailRoutes(request, env, { siteName, repo, adminPath }) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname === '/api/auth' && request.method === 'GET') {
    const editor = await cookieSession(request, env);
    // The editor's token keeps the cookie's sign-in method, time and end, so it is never "fresher" than the cookie.
    const ready = editor ? await makeSession(env, editor.email, 'editor', { method: editor.method, iat: editor.issued, exp: editor.expires }) : null;
    return signInPage(request, siteName, 'popup', '/admin/edit/', ready, 'editor', passkeysOn(env));
  }
  if (pathname === '/api/login' && request.method === 'GET') return signInPage(request, siteName, 'page', adminPath(url.searchParams.get('next')), null, 'editor', passkeysOn(env));
  if (pathname === '/api/auth/email' && request.method === 'POST') return sendCode(request, env, siteName);
  if (pathname === '/api/auth/verify' && request.method === 'POST') return verifyCode(request, env);
  if (pathname.startsWith('/api/auth/passkey/')) return passkeySignInRoutes(request, env, { siteName });
  if (pathname === '/api/github' || pathname.startsWith('/api/github/')) {
    // Sveltia treats a custom API root like GitHub Enterprise and adds /api/v3 (REST); GraphQL comes as /graphql.
    const sub = pathname.slice('/api/github'.length).replace(/^\/api\/v3(?=\/|$)/, '').replace(/^\/api\/graphql$/, '/graphql') || '/';
    return githubProxy(request, env, repo, sub);
  }
  return null;
}

// ---- the members area (0.16.0) -----------------------------------------------------------------------
/** Where to return after a members sign-in: only a plain path under /members/. */
// As adminPath (worker/index.js): a /members path, with an optional plain query such as ?tour=members.
export const memberPath = (path) => (/^\/members(\/[A-Za-z0-9._-]+)*\/?(\?[A-Za-z0-9=&._-]*)?$/.test(path ?? '') ? path : '/members/');

/** /api/members/*: the members' sign-in page, code and session routes, and the member directory's people. Null for anything else. */
export async function memberRoutes(request, env, { siteName }) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname === '/api/members/login' && request.method === 'GET') {
    return signInPage(request, siteName, 'page', memberPath(url.searchParams.get('next')), null, 'member', passkeysOn(env));
  }
  if (pathname === '/api/members/email' && request.method === 'POST') return sendCode(request, env, siteName, 'member');
  if (pathname === '/api/members/verify' && request.method === 'POST') return verifyCode(request, env, 'member');
  if (pathname === '/api/members/logout') {
    // Only a POST signs out, so link previews and prefetching can't.
    if (request.method !== 'POST') return new Response(null, { status: 303, headers: { Location: '/members/' } });
    const headers = new Headers({ Location: '/', 'Set-Cookie': dropCookie(MEMBER_COOKIE) });
    headers.append('Set-Cookie', dropCookie(SESSION_COOKIE));
    for (const name of ['voad_member', 'voad_editor']) headers.append('Set-Cookie', hint(name, 0));
    return new Response(null, { status: 303, headers });
  }
  if (['/api/members/me', '/api/members/people', '/api/members/contacts'].includes(pathname)) {
    const who = await memberSession(request, env);
    if (!who) return Response.json({ ok: false, message: 'Sign in to see this.' }, { status: 401 });
    if (pathname === '/api/members/me') return Response.json({ ok: true, name: who.name, email: who.email, role: who.role, via: who.via });
    if (who.board_only) return Response.json({ ok: false, message: 'Your sign-in is for the help requests board only.' }, { status: 403 });
    if (pathname === '/api/members/contacts') return Response.json({ ok: true, contacts: await memberContacts(env) });
    return Response.json({ ok: true, people: await directoryPeople(env) });
  }
  return null;
}
