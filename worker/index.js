// Serves the static site, and handles what needs a server: sign-in for the /admin editor, and the
// site's own forms (worker/forms.js; sites may still post a sign-up form to Mailchimp), and the
// latest events list from the site's calendar (worker/events.js) and the activation banner (worker/activation.js).

import { emailRoutes, memberRoutes, memberSession, memberPath, cookieSession, statusToken, editorEntries, editorDays } from './email-signin.js';
import { sendReport } from './roster-report.js';
import { receiveForm, listAnswers } from './forms.js';
import { serveEvents, serveEventsJson } from './events.js';
import { checkSites, siteStatusReport } from './site-status.js';
import { publicActivation, adminActivation } from './activation.js';
import { adminMembers, membersOn } from './members.js';
import { adminContacts, publicContacts } from './contacts.js';
import { lookOn, openToLook, visitorStatus, SIGN_IN } from './look.js';
import { adminVersions } from './versions.js';
import { helpRequestsOn, publicHelpRequests, memberHelpRequests } from './help-requests.js';
import { adminPasskeys } from './passkeys.js';

export default {
  async fetch(request, env, ctx) {
    EDITOR_REPO = env.EDITOR_REPO;
    SITE_NAME = env.SITE_NAME ?? SITE_NAME;
    if (!EDITOR_REPO) return new Response('EDITOR_REPO is not set in wrangler.jsonc vars', { status: 500 });
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/forms/')) return lockDown(await receiveForm(request, env, { siteName: SITE_NAME }));
    if (pathname === '/api/events') return lockDown(await serveEvents(request, env, ctx));
    if (pathname === '/api/events.json') return lockDown(await serveEventsJson(request, env, ctx));
    if (pathname === '/api/activation') return lockDown(await publicActivation(request, env, ctx));
    // Help requests (0.24.0, renamed 0.38.0): only when the site has a HELP_REQUESTS var ("exercise" or "live"); worker/help-requests.js decides who sees what.
    if (helpRequestsOn(env)) {
      // The board's old addresses (before 0.38.0). remove after 0.39: these three redirects.
      if (/^\/members\/needs(\/(index\.html)?)?$/.test(pathname)) return lockDown(new Response(null, { status: 301, headers: { Location: '/members/help-requests/' } }));
      if (pathname === '/api/needs' || pathname === '/api/members/needs') {
        // 308 keeps the method, so a button pressed on an old page still works.
        return lockDown(new Response(null, { status: 308, headers: { Location: pathname.replace('/needs', '/help-requests') } }));
      }
      const broken = (e) => { console.error('Help requests', e); return Response.json({ ok: false, message: 'The help requests board is not available just now. Please try again.' }, { status: 503 }); };
      if (pathname === '/api/help-requests') return lockDown(await publicHelpRequests(request, env, ctx).catch(broken));
      if (pathname === '/api/members/help-requests') {
        const who = await memberSession(request, env).catch((e) => { console.error('Members', e); });
        if (who === undefined) return lockDown(membersDown(request));
        if (!who) return lockDown(Response.json({ ok: false, message: 'Sign in to see this.' }, { status: 401 }));
        return lockDown(await memberHelpRequests(request, env, ctx, { siteName: SITE_NAME, who }).catch(broken));
      }
    }
    // Members area (0.16.0): only when the site has the var "MEMBERS": "on". Gated here, never by page script. When the
    // database can't be read, nobody gets in.
    if (membersOn(env)) {
      // Emergency contacts marked public (worker/contacts.js).
      if (pathname === '/api/contacts') {
        return lockDown(await publicContacts(request, env).catch((e) => { console.error('Contacts', e); return Response.json({ ok: false, message: 'The contacts are not available just now. Please try again.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }));
      }
      if (pathname.startsWith('/api/members/')) {
        const answer = await memberRoutes(request, env, { siteName: SITE_NAME }).catch((e) => { console.error('Members', e); return membersDown(request); });
        if (answer) return answer.headers.get('Content-Type')?.includes('text/html') ? answer : lockDown(answer);
      }
      if (inMembersArea(pathname)) return memberGate(request, env).catch((e) => { console.error('Members', e); return lockDown(membersDown(request)); });
    }
    // Emailed-code sign-in (vars SIGNIN = "email"): its own sign-in page, and the editor's GitHub calls go through here.
    if (env.SIGNIN === 'email' && pathname.startsWith('/api/')) {
      const answer = await emailRoutes(request, env, { siteName: SITE_NAME, repo: EDITOR_REPO, adminPath });
      if (answer) return answer.headers.get('Content-Type')?.includes('text/html') ? answer : lockDown(answer);
    }
    if (pathname === '/api/auth') return lockDown(authStart(request, env), { popup: true });
    if (pathname === '/api/callback') return authCallback(request, env); // locks itself down, with its script's nonce
    if (pathname === '/api/login') return lockDown(pageLoginStart(request, env));
    if (pathname === '/admin/logout') return lockDown(signOut(request, env));
    if (/^\/admin\/docs\/?$/.test(pathname)) return lockDown(new Response(null, { status: 302, headers: { Location: '/admin/' } }));
    if (GATED.test(pathname)) return adminGate(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
  // Cron trigger (wrangler.jsonc "triggers"): the quarterly access report to the site's admins (ADR-0026).
  // The State sites check (us.voad.net): one cron every 15 minutes checks the state VOAD sites in /admin/site-status-list.json.
  async scheduled(controller, env, ctx) {
    if (controller.cron === SITE_CHECK_CRON) {
      ctx.waitUntil(checkSites(env));
      // Workers Free allows 5 cron schedules per account, so a site with the State sites check runs only this one
      // and sends the quarterly report from it: 1 Jan, Apr, Jul and Oct, at the 15:00 UTC run (as "0 15 1 1,4,7,10 *").
      const t = new Date(controller.scheduledTime);
      if (t.getUTCDate() === 1 && [0, 3, 6, 9].includes(t.getUTCMonth()) && t.getUTCHours() === 15 && t.getUTCMinutes() < 15) ctx.waitUntil(sendReport(env, editorEntries(env)));
      return;
    }
    ctx.waitUntil(sendReport(env, editorEntries(env)));
  },
};

// Everything under /admin (the tools page, the editor, its settings, and the project papers under
// /admin/docs) is shown only to people who can edit the site's repo on GitHub. They sign in once with
// the same GitHub app the editor uses; a signed cookie then lasts 14 days (or the var EDITOR_SESSION_DAYS).
// Per site, from wrangler.jsonc vars: EDITOR_REPO ('your-org/xx-voad') and SITE_NAME.
let EDITOR_REPO = '';
let SITE_NAME = 'State VOAD';
const SESSION_COOKIE = 'admin_session';
// Readable by the public pages (/js/edit-page.js), so they can offer "Edit this page". It holds no name and opens nothing.
const EDITOR_HINT = 'voad_editor';
const hasHint = (request) => new RegExp(`(?:^|; )${EDITOR_HINT}=1(?:;|$)`).test(request.headers.get('Cookie') ?? '');
const hintCookie = (seconds) => `${EDITOR_HINT}=${seconds ? 1 : ''}; Path=/; Secure; SameSite=Lax; Max-Age=${seconds}`;
const GATED = /^\/admin(\/|$)/;
const SITE_CHECK_CRON = '*/15 * * * *';


// Everything under /members/ (pages and documents) is for signed-in members. The check looks at the decoded, tidied path, so
// %6Dembers, //members and /Members can't get round it.
function inMembersArea(pathname) {
  let path = pathname;
  try { path = decodeURIComponent(pathname); } catch { return true; }
  return /^\/+members(\/|$)/i.test(path.replace(/\/{2,}/g, '/').replace(/\\/g, '/'));
}
const membersDown = (request) => reply(request, 503, 'The members area is not available just now. Please try again in a minute.');
// The one members' page someone marked "Help requests only" may open (Site tools > Members).
const isHelpRequestsPage = (pathname) => /^\/members\/help-requests(\/(index\.html)?)?$/.test(decodeURIComponent(pathname).replace(/\/{2,}/g, '/'));
async function memberGate(request, env) {
  const who = await memberSession(request, env);
  if (who) {
    if (who.board_only) {
      let allowed = false;
      try { allowed = isHelpRequestsPage(new URL(request.url).pathname); } catch { /* a path that can't be read is not the board */ }
      if (!allowed) return lockDown(new Response(null, { status: 302, headers: { Location: '/members/help-requests/' } }));
    }
    const response = await env.ASSETS.fetch(request);
    const page = new Response(response.body, response);
    page.headers.set('Cache-Control', 'private, no-store');
    page.headers.set('X-Robots-Tag', 'noindex, nofollow');
    // Someone signed in before the account button: give their browser the hint.
    if (!/(?:^|; )voad_member=1(?:;|$)/.test(request.headers.get('Cookie') ?? '')) page.headers.append('Set-Cookie', 'voad_member=1; Path=/; Secure; SameSite=Lax; Max-Age=86400');
    return page;
  }
  const { pathname, search } = new URL(request.url);
  const next = encodeURIComponent(memberPath(pathname.replace(/\/{2,}/g, '/') + search));
  return lockDown(new Response(null, { status: 302, headers: { Location: `/api/members/login?next=${next}` } }));
}

const STATUS_MEMO_MS = 12_000;
let statusMemo = null;

async function adminGate(request, env, ctx) {
  const viaAccess = Boolean(env.ACCESS_AUD);
  const signedIn = viaAccess ? await accessLogin(request, env) : env.SIGNIN === 'email' ? await cookieSession(request, env) : await sessionLogin(request, env);
  if (lookOn(env)) {
    const visitor = signedIn ? null : await visitorGate(request, env);
    if (visitor) return visitor;
    const url = new URL(request.url);
    if (signedIn && url.pathname === SIGN_IN) return lockDown(new Response(null, { status: 302, headers: { Location: withQuery(adminPath(url.searchParams.get('next')), 'signed-in') } }));
  }
  if (signedIn) {
    if (new URL(request.url).pathname === '/admin/versions.json') {
      const who = signedIn?.email ?? request.headers.get('Cf-Access-Authenticated-User-Email') ?? (typeof signedIn === 'string' ? signedIn : '');
      return lockDown(await adminVersions(request, env, who, { repo: EDITOR_REPO }));
    }
    if (new URL(request.url).pathname === '/admin/account.json') return lockDown(account(env, signedIn, request));
    if (new URL(request.url).pathname === '/admin/forms/answers.json') return lockDown(await listAnswers(request, env));
    if (new URL(request.url).pathname === '/admin/activation.json') {
      const who = signedIn?.email ?? request.headers.get('Cf-Access-Authenticated-User-Email') ?? (typeof signedIn === 'string' ? signedIn : '');
      return lockDown(await adminActivation(request, env, ctx, who));
    }
    if (new URL(request.url).pathname === '/admin/members.json') {
      const who = signedIn?.email ?? request.headers.get('Cf-Access-Authenticated-User-Email') ?? (typeof signedIn === 'string' ? signedIn : '');
      return lockDown(await adminMembers(request, env, who).catch((e) => {
        console.error('Members', e);
        return Response.json({ ok: false, message: 'The members list could not be reached. Please try again.' }, { status: 503 });
      }));
    }
    if (membersOn(env) && new URL(request.url).pathname === '/admin/contacts.json') {
      const who = signedIn?.email ?? request.headers.get('Cf-Access-Authenticated-User-Email') ?? (typeof signedIn === 'string' ? signedIn : '');
      return lockDown(await adminContacts(request, env, who).catch((e) => {
        console.error('Contacts', e);
        return Response.json({ ok: false, message: 'The contacts could not be reached. Please try again.' }, { status: 503 });
      }));
    }
    if (new URL(request.url).pathname === '/admin/passkeys.json') {
      // Site tools > Your sign-in (worker/passkeys.js): only with the emailed-code sign-in, whose session says who and how.
      if (env.SIGNIN !== 'email' || !signedIn?.email) return lockDown(Response.json({ ok: true, connected: false }));
      return lockDown(await adminPasskeys(request, env, signedIn, { siteName: SITE_NAME }).catch((e) => {
        console.error('Passkeys', e);
        return Response.json({ ok: false, message: 'Passkeys could not be reached. Please try again.' }, { status: 503 });
      }));
    }
    if (new URL(request.url).pathname === '/admin/site-status.json') return lockDown(await siteStatusReport(request, env));
    if (new URL(request.url).pathname === '/admin/status.json') {
      // The editor page asks every 15 seconds while a change publishes; reuse one answer that long.
      if (!statusMemo || Date.now() - statusMemo.at > STATUS_MEMO_MS) statusMemo = { at: Date.now(), status: siteStatus(env) };
      const status = await statusMemo.status.catch(() => { statusMemo = null; return {}; });
      return lockDown(Response.json(status, { headers: { 'Cache-Control': 'private, no-store' } }));
    }
    const response = await env.ASSETS.fetch(request);
    const page = new Response(response.body, response);
    page.headers.set('Cache-Control', 'private, no-store');
    page.headers.set('X-Robots-Tag', 'noindex, nofollow');
    // Every kind of sign-in lands here, so this is the one place that turns the public pages' edit button on.
    if (!hasHint(request)) page.headers.append('Set-Cookie', hintCookie(editorDays(env) * 86400));
    return page;
  }
  if (viaAccess) return reply(request, 403, 'This page is only for people who look after the site. Ask the VOAD site webmaster (webmaster@voad.net) if you need access.');
  const { pathname, search } = new URL(request.url);
  const next = encodeURIComponent(pathname + search);
  const headers = new Headers({ Location: `/api/login?next=${next}` });
  if (hasHint(request)) headers.append('Set-Cookie', hintCookie(0)); // signed out, lapsed or removed: no button either
  return lockDown(new Response(null, { status: 302, headers }));
}

// Look-only Site tools (worker/look.js): the answer for someone who isn't signed in, or null to go on to the usual sign-in.
async function visitorGate(request, env) {
  const { pathname, search, searchParams } = new URL(request.url);
  const tidy = (response) => {
    const r = new Response(response.body, response);
    r.headers.set('Cache-Control', 'private, no-store');
    r.headers.set('X-Robots-Tag', 'noindex, nofollow');
    if (hasHint(request)) r.headers.append('Set-Cookie', hintCookie(0)); // signed out or lapsed: the pages show the visitor's view
    return r;
  };
  if (openToLook(env, request.method, pathname)) return tidy(await env.ASSETS.fetch(request));
  if (request.method === 'GET' && pathname === '/admin/status.json') return lockDown(tidy(Response.json(visitorStatus(env))));
  if (pathname.endsWith('.json')) return lockDown(Response.json({ ok: false, message: 'Sign in to see this.' }, { status: 401 }));
  // With Cloudflare Access, /admin/sign-in is the address it guards; coming back from there still not signed in would go round for ever.
  if (!env.ACCESS_AUD || pathname === SIGN_IN || searchParams.has('signed-in')) return null;
  return lockDown(tidy(new Response(null, { status: 302, headers: { Location: `${SIGN_IN}?next=${encodeURIComponent(pathname + search)}` } })));
}

// Cloudflare Access in front of /admin (vars ACCESS_TEAM, e.g. "team.cloudflareaccess.com", and ACCESS_AUD,
// the Access application's audience tag; several may be given, comma-separated): its signed token, checked
// here against the team's published keys, is the sign-in. Used until the emailed-code sign-in is on.
const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
let accessKeys = null;
async function accessLogin(request, env) {
  // On addresses Access doesn't guard (look-only Site tools) it adds no header, but its cookie holds the same signed token.
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion')
    ?? (lookOn(env) ? (request.headers.get('Cookie') ?? '').match(/(?:^|; )CF_Authorization=([^;]+)/)?.[1] : null);
  if (!jwt || !env.ACCESS_TEAM) return false;
  try {
    const [h, p, s] = jwt.split('.');
    const header = JSON.parse(new TextDecoder().decode(b64url(h)));
    const claims = JSON.parse(new TextDecoder().decode(b64url(p)));
    const auds = String(env.ACCESS_AUD).split(',').map((a) => a.trim());
    if (claims.iss !== `https://${env.ACCESS_TEAM}` || !claims.exp || claims.exp * 1000 < Date.now()) return false;
    if (![].concat(claims.aud).some((a) => auds.includes(a))) return false;
    if (!accessKeys || Date.now() - accessKeys.at > 3600_000 || !accessKeys.keys.some((k) => k.kid === header.kid)) {
      const res = await fetch(`https://${env.ACCESS_TEAM}/cdn-cgi/access/certs`);
      accessKeys = { at: Date.now(), keys: (await res.json()).keys ?? [] };
    }
    const jwk = accessKeys.keys.find((k) => k.kid === header.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
    return good && { email: String(claims.email ?? '').toLowerCase() };
  } catch (e) {
    console.warn('Access token check failed:', e);
    return false;
  }
}

// Sign out of /admin: delete the session cookie and go to the home page. Only a POST
// (the tools page's Sign out button) does it, so link previews and prefetching can't sign anyone out.
// The button's page script first removes the editor's saved GitHub sign-in from this browser.
// Cookies set before 2026-11-10 used Path=/, so both paths are cleared.
function signOut(request, env) {
  if (request.method !== 'POST') return new Response(null, { status: 303, headers: { Location: '/admin/' } });
  // Look-only with Access: its own cookie is what signs you in, so Access has to end it.
  const headers = new Headers({ Location: lookOn(env) && env.ACCESS_AUD ? '/cdn-cgi/access/logout' : '/', 'Cache-Control': 'no-store' });
  for (const path of ['/admin', '/']) {
    headers.append('Set-Cookie', `${SESSION_COOKIE}=; Path=${path}; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  }
  headers.append('Set-Cookie', hintCookie(0));
  headers.append('Set-Cookie', `member_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  headers.append('Set-Cookie', 'voad_member=; Path=/; Secure; SameSite=Lax; Max-Age=0');
  return new Response(null, { status: 303, headers });
}

// Who is signed in to Site tools, for the account button. Editors' names come from the site's EDITORS list.
function account(env, signedIn, request) {
  const email = String(signedIn?.email ?? request.headers.get('Cf-Access-Authenticated-User-Email') ?? '').toLowerCase();
  const entry = email ? editorEntries(env).find((e) => String(e.email).toLowerCase() === email) : undefined;
  const name = entry?.name || signedIn?.name || (typeof signedIn === 'string' ? signedIn : '') || email;
  return Response.json({ ok: true, name, role: entry?.role || 'Editor' }, { headers: { 'Cache-Control': 'private, no-store' } });
}

// Where to return after sign-in: only a plain path on this site under /admin.
// A page to come back to after signing in: an /admin path, with an optional plain query such as ?tour=editor (no other host, no odd characters).
const adminPath = (path) => (/^\/admin(\/[A-Za-z0-9._-]+)*\/?(\?[A-Za-z0-9=&._-]*)?$/.test(path ?? '') ? path : '/admin/');
const withQuery = (path, add) => `${path}${path.includes('?') ? '&' : '?'}${add}`;


// Data for the tools page. GitHub parts need GITHUB_STATUS_TOKEN (fine-grained, this repo only,
// read-only Contents + Issues + Actions) or, with emailed-code sign-in, the GitHub App (a read-only
// installation token); without either they come back null and the page says so.
const FAILED_LABEL = 'build-failed';

async function siteStatus(env) {
  const ghToken = env.GITHUB_STATUS_TOKEN || await statusToken(env, EDITOR_REPO);
  const status = { published: null, build: null, changes: null, downloads: null, health: null, githubConnected: Boolean(ghToken) };
  const meta = env.CF_VERSION_METADATA;
  if (meta?.timestamp) status.published = { time: meta.timestamp, version: meta.id };

  const gh = (path) => fetch(`https://api.github.com/repos/${EDITOR_REPO}${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${ghToken}`,
      'User-Agent': 'voad-site-theme',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(8000),
  }).then((r) => {
    // Fine-grained tokens report their own expiry date on every reply, e.g. "2027-11-10 08:00:00 -0800".
    const expires = r.headers.get('github-authentication-token-expiration');
    // Only for the fine-grained token: App tokens last an hour and renew themselves.
    if (expires && env.GITHUB_STATUS_TOKEN) tokenExpires = expires;
    return r.ok ? r.json() : null;
  }).catch(() => null);

  const jobs = [];
  let failedIssue = null;
  let tokenExpires = null;
  if (ghToken) {
    jobs.push(gh('/commits?sha=main&per_page=30').then((list) => {
      if (!Array.isArray(list)) return;
      status.changes = list.map((c) => ({
        sha: c.sha.slice(0, 7),
        message: c.commit.message.split('\n')[0].slice(0, 200),
        date: c.commit.committer?.date ?? c.commit.author?.date ?? null,
        who: c.author?.login ?? c.commit.author?.name ?? '',
      }));
    }));
    // One call for every open issue. The workflows keep one issue per alert, by label:
    // build-failed (build-alert.yml), site-check (build-alert.yml), broken-links (link-check.yml).
    // Everything else is a request from the site's editors or Vashon Software (the problem and change forms).
    const health = { linksIssue: null, siteCheckIssue: null, requests: null, linksChecked: null, tokenExpires: null };
    jobs.push(gh('/issues?state=open&per_page=100').then((list) => {
      if (!Array.isArray(list)) return;
      const labelled = (issue, name) => issue.labels?.some((l) => (l.name ?? l) === name);
      const issues = list.filter((i) => !i.pull_request);
      const failed = issues.find((i) => labelled(i, FAILED_LABEL));
      if (failed) failedIssue = { time: failed.updated_at, url: failed.html_url };
      const check = issues.find((i) => labelled(i, 'site-check'));
      if (check) health.siteCheckIssue = { url: check.html_url, time: check.updated_at };
      const links = issues.find((i) => labelled(i, 'broken-links'));
      if (links) {
        // The report lists each broken link as a top-level "- https://..." line.
        const count = (links.body ?? '').split('\n').filter((line) => /^- https?:/.test(line)).length;
        health.linksIssue = { url: links.html_url, time: links.updated_at, count };
      }
      const automatic = [FAILED_LABEL, 'site-check', 'broken-links'];
      health.requests = issues.filter((i) => !automatic.some((name) => labelled(i, name))).map((i) => ({
        title: i.title.slice(0, 200), url: i.html_url, time: i.created_at,
        kind: labelled(i, 'bug') ? 'problem' : labelled(i, 'enhancement') ? 'change' : '',
      }));
      status.health = health;
    }));
    // When the weekly outside-link check last finished.
    jobs.push(gh('/actions/workflows/link-check.yml/runs?status=completed&per_page=1').then((runs) => {
      health.linksChecked = runs?.workflow_runs?.[0]?.updated_at ?? null;
    }));
  }
  if (env.STATS) {
    const since = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    // Map files live under /s/; other files from the editor's Assets folders (articles etc.) under /assets/.
    const top = (prefix) => env.STATS.prepare(
      'SELECT path, SUM(n) AS n FROM downloads WHERE day >= ?1 AND path LIKE ?2 GROUP BY path ORDER BY n DESC, path LIMIT 15',
    ).bind(since, `${prefix}%`).all();
    const total = (prefix) => env.STATS.prepare(
      'SELECT SUM(n) AS total FROM downloads WHERE day >= ?1 AND path LIKE ?2',
    ).bind(since, `${prefix}%`).first();
    jobs.push(Promise.all([
      top('/s/'), total('/s/'), top('/assets/'), total('/assets/'),
      env.STATS.prepare('SELECT MIN(day) AS started FROM downloads').first(),
    ]).then(([mapsTop, mapsSum, otherTop, otherSum, start]) => {
      status.downloads = {
        top: mapsTop.results, total: mapsSum?.total ?? 0,
        other: { top: otherTop.results, total: otherSum?.total ?? 0 },
        started: start?.started ?? null, since,
      };
    }).catch(() => {}));
  }
  await Promise.all(jobs);
  if (status.health && tokenExpires) {
    // "2027-11-10 08:00:00 -0800" (or "... UTC") -> ISO.
    const m = tokenExpires.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ?(UTC|[+-]\d{2}:?\d{2})?$/);
    const zone = !m?.[3] || m[3] === 'UTC' ? 'Z' : m[3].replace(/^([+-]\d{2}):?(\d{2})$/, '$1:$2');
    const time = m ? Date.parse(`${m[1]}T${m[2]}${zone}`) : NaN;
    if (!Number.isNaN(time)) status.health.tokenExpires = new Date(time).toISOString();
  }

  // Publishing state. Personal tokens can't read GitHub's check runs, so it comes from the newest
  // change, the live version's time, and the build-failed issue:
  //   newest change older than the live version -> live; newer -> still publishing,
  //   unless the failure issue was updated after that change -> failed.
  const newest = status.changes?.[0];
  if (newest?.date && status.published) {
    const changed = Date.parse(newest.date);
    if (changed <= Date.parse(status.published.time)) status.build = { state: 'completed', result: 'success', sha: newest.sha };
    else if (failedIssue && Date.parse(failedIssue.time) >= changed) {
      status.build = { state: 'completed', result: 'failure', sha: newest.sha, time: failedIssue.time, issue: failedIssue.url };
    } else status.build = { state: 'in_progress', sha: newest.sha, time: newest.date };
  }
  return status;
}

async function sign(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`admin-session:${env.GITHUB_CLIENT_SECRET}`),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sessionLogin(request, env) {
  if (!env.GITHUB_CLIENT_SECRET) return null;
  const value = (request.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|; )${SESSION_COOKIE}=([^;]+)`))?.[1];
  const [login, expires, mac] = value?.split('.') ?? [];
  if (!login || !mac || !(Number(expires) > Date.now() / 1000)) return null;
  const good = await sign(env, `${login}.${expires}`);
  if (good.length !== mac.length) return null;
  let diff = 0;
  for (let i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ mac.charCodeAt(i);
  return diff === 0 ? login : null;
}

function pageLoginStart(request, env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return new Response('Editor sign-in is not connected yet.', { status: 503 });
  }
  const { origin, searchParams } = new URL(request.url);
  const next = adminPath(searchParams.get('next'));
  const state = `page.${crypto.randomUUID()}`;
  const target = new URL('https://github.com/login/oauth/authorize');
  target.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  target.searchParams.set('redirect_uri', `${origin}/api/callback`);
  // Same scope as the editor, so GitHub doesn't ask to approve the app a second time.
  target.searchParams.set('scope', 'repo,user:email');
  target.searchParams.set('state', state);
  return new Response(null, {
    status: 302,
    headers: {
      Location: target.href,
      'Set-Cookie': `${STATE_COOKIE}=${state}~${encodeURIComponent(next)}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
    },
  });
}

async function pageLoginFinish(request, env, token, next) {
  const gh = (path, init = {}) => fetch(`https://api.github.com${path}`, {
    ...init,
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'voad-site-theme', ...init.headers },
  });
  let login = null;
  let canEdit = false;
  try {
    const repo = await gh(`/repos/${EDITOR_REPO}`, { headers: { Authorization: `Bearer ${token}` } });
    if (repo.ok) canEdit = (await repo.json()).permissions?.push === true;
    const user = await gh('/user', { headers: { Authorization: `Bearer ${token}` } });
    if (user.ok) login = (await user.json()).login;
  } catch {
    return reply(request, 502, 'GitHub could not be reached. Please try again.');
  }
  // This token was only needed for the check above; don't leave it lying around on GitHub.
  try {
    await gh(`/applications/${env.GITHUB_CLIENT_ID}/token`, {
      method: 'DELETE',
      headers: { Authorization: `Basic ${btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: token }),
    });
  } catch { /* Revoking is tidy-up only; GitHub drops unused extra tokens itself. */ }
  if (!canEdit || !login || !/^[A-Za-z0-9-]+$/.test(login)) {
    return reply(request, 403, 'This page is only for people who edit the site. Ask the VOAD site webmaster (webmaster@voad.net) if you need access.');
  }
  const expires = Math.floor(Date.now() / 1000) + editorDays(env) * 86400;
  const value = `${login}.${expires}.${await sign(env, `${login}.${expires}`)}`;
  const headers = new Headers({ Location: next });
  headers.append('Set-Cookie', `${SESSION_COOKIE}=${value}; Path=/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=${editorDays(env) * 86400}`);
  headers.append('Set-Cookie', `${STATE_COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  return new Response(null, { status: 302, headers });
}

// public/_headers only covers static files, so every Worker reply gets its own strict set.
// Nothing here may load or run anything, except the sign-in callback's one script (by nonce).
function lockDown(response, { nonce, popup = Boolean(nonce) } = {}) {
  const secured = new Response(response.body, response);
  const h = secured.headers;
  const script = nonce ? `script-src 'nonce-${nonce}'` : "script-src 'none'";
  h.set('Content-Security-Policy', `default-src 'none'; ${script}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  h.set('X-Frame-Options', 'DENY');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('X-Robots-Tag', 'noindex, nofollow');
  h.set('Strict-Transport-Security', 'max-age=31536000');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  // The sign-in popup (/api/auth, then GitHub, then /api/callback) must keep its link to the
  // editor window that opened it. A same-origin COOP at any step cuts that link.
  h.set('Cross-Origin-Opener-Policy', popup ? 'unsafe-none' : 'same-origin');
  if (!h.has('Cache-Control')) h.set('Cache-Control', 'no-store');
  return secured;
}

function reply(request, status, message) {
  if (request.headers.get('Accept')?.includes('application/json')) {
    return Response.json({ ok: status < 400, message }, { status });
  }
  const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${SITE_NAME}</title><p>${message}</p><p><a href="/">Back to the site</a></p>`;
  return new Response(page, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

const STATE_COOKIE = 'cms_oauth_state';

function authStart(request, env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return new Response('Editor sign-in is not connected yet.', { status: 503 });
  }
  const { origin, searchParams } = new URL(request.url);
  if (searchParams.get('provider') !== 'github') return new Response('Unsupported provider', { status: 400 });
  const state = crypto.randomUUID();
  const target = new URL('https://github.com/login/oauth/authorize');
  target.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  target.searchParams.set('redirect_uri', `${origin}/api/callback`);
  target.searchParams.set('scope', 'repo,user:email');
  target.searchParams.set('state', state);
  return new Response(null, {
    status: 302,
    headers: {
      Location: target.href,
      'Set-Cookie': `${STATE_COOKIE}=${state}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
    },
  });
}

function finishSignIn(origin, outcome) {
  // The editor listens for this exchange. Replies only ever go to this site's own origin.
  const payload = JSON.stringify(outcome).replace(/</g, '\\u003c');
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const html = `<!doctype html><meta charset="utf-8"><title>Signing in</title><p>Signing in…</p><script nonce="${nonce}">
const expected = ${JSON.stringify(origin)};
const message = 'authorization:github:' + ${payload};
addEventListener('message', (event) => {
  if (event.origin === expected && event.data === 'authorizing:github') {
    event.source.postMessage(message, expected);
  }
});
if (window.opener) window.opener.postMessage('authorizing:github', expected);
</script>`;
  const response = new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': `${STATE_COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    },
  });
  return lockDown(response, { nonce });
}

async function authCallback(request, env) {
  const url = new URL(request.url);
  const cookie = request.headers.get('Cookie') ?? '';
  const [expected, savedNext] = cookie.match(new RegExp(`(?:^|; )${STATE_COOKIE}=([^;]+)`))?.[1].split('~') ?? [];
  // Two kinds of sign-in share this callback: the editor's popup, and the /admin page gate ("page." state).
  const forPage = expected?.startsWith('page.');
  const fail = (error) => forPage
    ? lockDown(reply(request, 400, `${error} <a href="/admin/">Try again</a>.`))
    : finishSignIn(url.origin, `error:${JSON.stringify({ error })}`);
  const code = url.searchParams.get('code');
  if (!code || !expected || url.searchParams.get('state') !== expected) return fail('Sign-in expired. Please try again.');

  let token;
  try {
    const response = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'voad-site-theme' },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: `${url.origin}/api/callback`,
      }),
    });
    token = (await response.json()).access_token;
  } catch {
    return fail('GitHub could not be reached. Please try again.');
  }
  if (!token) return fail('GitHub did not approve the sign-in.');
  if (forPage) {
    const next = decodeURIComponent(savedNext ?? '');
    return lockDown(await pageLoginFinish(request, env, token, adminPath(next)));
  }
  return finishSignIn(url.origin, `success:${JSON.stringify({ token, provider: 'github' })}`);
}
