// Offline copies of the public site (ROADMAP 1.29, PLAN-offline.md phase O1). Read only.
// Filled in per site by @voad/site-theme: CONFIG.on comes from voad({ offline: true }) in astro.config.mjs.
// Off (the default, or after a site turns it off): this file only removes itself and every copy it kept, so a bad
// version can always be taken back from visitors' devices by publishing with the setting off.
//
// What is kept: public pages a visitor has opened, plus the home page and the few pages people need in a disaster
// (CONFIG.core), the files those pages use, and the last answers of the public live parts (activation banner, open
// help requests, events). Never kept: Site tools (/admin/), the members area (/members/, /internal/), sign-in and any other
// /api/ address, or a page marked <meta name="voad-offline" content="no">.
// Each kept copy carries the time it was saved (header X-Voad-Saved); a page served from a copy says so on screen
// (public/js/offline.js), and the live parts show their age (activation.js, help-requests-public.js).
//
// The help requests board (CONFIG.board, voad({ offline: { board: true } }), docs/offline-board.md): the board's page
// keeps its own trimmed copy in IndexedDB (public/js/offline-board.mjs), never in these caches. This worker only points to
// it: a members page that can't load offline gets the offline page, which links /offline/help-requests/ while a copy under
// CONFIG.boardDays old exists. Members pages still pass straight to the network and are never kept.

const CONFIG = %%OFFLINE_CONFIG%%;

const PAGES = 'voad-pages-v1', FILES = 'voad-files-v1', LIVE = 'voad-live-v1';
const KEEP = [PAGES, FILES, LIVE];
const MAX_PAGES = 80, MAX_FILES = 300, MAX_FILE_BYTES = 3_000_000;
const WAIT_PAGE = 6000, WAIT_LIVE = 5000; // a slow network: show the saved copy after this long

const BOARD_DB = 'voad-board'; // public/js/offline-board.mjs
const NEVER = /^\/(admin|members|internal|api|cdn-cgi|pagefind)(\/|$)/;
const LIVE_API = /^\/api\/(activation|help-requests|events)$|^\/api\/events\.json$/;
const FILE = /^\/(_astro|js|fonts|s|assets)\/|\.(css|js|mjs|woff2?|svg|png|jpe?g|gif|webp|avif|ico|webmanifest)$/i;

if (!CONFIG.on) {
  // The off switch: drop every copy, step down, and reload open pages so they run without this worker.
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (e) => e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('voad-')) await caches.delete(k);
    await dropBoard();
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
  })()));
} else {
  self.addEventListener('install', (e) => e.waitUntil(saveCore().then(() => self.skipWaiting())));
  self.addEventListener('activate', (e) => e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('voad-') && !KEEP.includes(k)) await caches.delete(k);
    if (!CONFIG.board) await dropBoard(); // the site turned the board copy off
    await self.clients.claim();
  })()));
  self.addEventListener('fetch', (e) => {
    const how = route(e.request);
    if (how) e.respondWith(how(e.request, e));
  });
  self.addEventListener('message', (e) => {
    if (e.data === 'saved-pages') e.waitUntil(savedPages().then((list) => e.source?.postMessage({ savedPages: list })));
  });
}

/** Which way to answer a request, or undefined to leave it to the browser (other sites, forms, Site tools, members). */
function route(request) {
  if (request.method !== 'GET') return undefined;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return undefined;
  if (LIVE_API.test(url.pathname)) return liveAnswer;
  if (CONFIG.board && request.mode === 'navigate' && /^\/members\//.test(url.pathname)) return memberPage;
  if (NEVER.test(url.pathname) || url.pathname === '/sw.js') return undefined;
  if (request.mode === 'navigate') return page;
  if (FILE.test(url.pathname)) return file;
  return undefined;
}

/** May this answer be kept on the device? */
function keepable(response) {
  // basic: this site's own answer; default: one this worker made (a stamped copy). Never another site's (cors, opaque).
  if (!response || !response.ok || !['basic', 'default'].includes(response.type)) return false;
  const cc = response.headers.get('Cache-Control') || '';
  if (/no-store|private/i.test(cc)) return false;
  if (response.headers.has('Set-Cookie')) return false;
  return true;
}

/** A copy of the answer with the time it was saved. */
async function stamped(response, at = new Date()) {
  const headers = new Headers(response.headers);
  headers.set('X-Voad-Saved', at.toISOString());
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers });
}

/** The network's answer, or undefined if it fails or takes longer than ms (it still finishes, for the cache). */
function network(request, ms, onLate) {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => { done = true; resolve(undefined); }, ms);
    fetch(request).then((r) => {
      if (done) onLate?.(r); else { clearTimeout(timer); done = true; resolve(r); }
    }, () => { if (!done) { clearTimeout(timer); done = true; resolve(undefined); } });
  });
}

/** Pages: the network first; a saved copy when it fails or is slow, marked so the page can say "saved copy from...". */
async function page(request, e) {
  const key = pageKey(request.url);
  const save = (r) => savePage(key, r);
  const fresh = await network(request, WAIT_PAGE, (late) => e.waitUntil(save(late)));
  if (fresh) {
    if (keepable(fresh) && /text\/html/.test(fresh.headers.get('Content-Type') || '')) e.waitUntil(save(fresh.clone()));
    return fresh;
  }
  const kept = await (await caches.open(PAGES)).match(key);
  if (kept) return markSaved(kept);
  return offlinePage(request.url);
}

/** Pages are kept by address without the query or #part, with the trailing slash the sites use. */
function pageKey(href) {
  const u = new URL(href);
  u.search = ''; u.hash = '';
  if (!u.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(u.pathname)) u.pathname += '/';
  return u.href;
}

async function savePage(key, response) {
  if (!keepable(response)) return;
  const text = await response.clone().text();
  if (/<meta[^>]+name=["']voad-offline["'][^>]+content=["']no["']/i.test(text)) return;
  const cache = await caches.open(PAGES);
  await cache.put(key, await stamped(response));
  await trim(cache, MAX_PAGES, (k) => CONFIG.core.includes(new URL(k).pathname));
}

/** A saved page, with the time it was saved in a <meta> for public/js/offline.js. */
async function markSaved(kept) {
  const at = kept.headers.get('X-Voad-Saved') || '';
  const html = (await kept.text()).replace(/<\/head>/i, `<meta name="voad-saved" content="${at.replace(/[^0-9TZ:.\-]/g, '')}"></head>`);
  const headers = new Headers(kept.headers);
  headers.delete('Content-Length');
  return new Response(html, { status: 200, headers });
}

/** Files (styles, scripts, pictures, fonts): the kept copy at once, refreshed in the background; files under /_astro/ never change. */
async function file(request, e) {
  const cache = await caches.open(FILES);
  const kept = await cache.match(request, { ignoreSearch: false });
  const refresh = fetch(request).then(async (r) => {
    if (keepable(r) && Number(r.headers.get('Content-Length') || 0) <= MAX_FILE_BYTES) {
      await cache.put(request, r.clone());
      await trim(cache, MAX_FILES);
    }
    return r;
  });
  if (kept) {
    if (!new URL(request.url).pathname.startsWith('/_astro/')) e.waitUntil(refresh.catch(() => {}));
    return kept;
  }
  return refresh.catch(() => Response.error());
}

/** Public live answers (activation banner, open help requests, events): the network first, else the last answer with its age. */
async function liveAnswer(request, e) {
  const cache = await caches.open(LIVE);
  const save = async (r) => { if (keepable(r)) await cache.put(request, await stamped(r)); };
  const fresh = await network(request, WAIT_LIVE, (late) => e.waitUntil(save(late.clone())));
  if (fresh) {
    e.waitUntil(save(fresh.clone()));
    return fresh;
  }
  return (await cache.match(request)) || Response.error();
}

/** A members page: straight from the network and never kept; offline, the offline page with the board copy's link. */
async function memberPage(request) {
  try { return await fetch(request); } catch { return offlinePage(request.url); }
}

/** When this device's copy of the help requests board was saved, or '' (none, or past its days: then it is deleted). */
async function boardSaved() {
  if (!CONFIG.board || !self.indexedDB) return '';
  try {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open(BOARD_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('copies');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const ask = (mode, work) => new Promise((resolve, reject) => {
      const t = db.transaction('copies', mode), out = work(t.objectStore('copies'));
      t.oncomplete = () => resolve(out.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
    try {
      const at = Date.parse((await ask('readonly', (st) => st.getAll()))?.[0]?.at);
      if (!at) return '';
      const now = Date.now();
      if (at > now - CONFIG.boardDays * 86_400_000 && at <= now + 300_000) return new Date(at).toISOString();
      await ask('readwrite', (st) => st.clear());
      return '';
    } finally { db.close(); }
  } catch { return ''; }
}

/** Remove the board copy (off switch, or the site turned the board copy off). */
function dropBoard() {
  if (!self.indexedDB) return Promise.resolve();
  return new Promise((resolve) => {
    const r = indexedDB.deleteDatabase(BOARD_DB);
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
}

/** Keep at most max entries, dropping the oldest saved first; keep(k) protects an entry. */
async function trim(cache, max, keep = () => false) {
  const keys = await cache.keys();
  if (keys.length <= max) return;
  const dated = await Promise.all(keys.map(async (k) => ({ k, at: (await cache.match(k))?.headers.get('X-Voad-Saved') || '' })));
  dated.sort((a, b) => (a.at < b.at ? -1 : 1));
  let extra = keys.length - max;
  for (const { k } of dated) {
    if (extra <= 0) break;
    if (keep(k.url)) continue;
    await cache.delete(k);
    extra--;
  }
}

/** On install (each publish): the home page and the core pages, the styles, scripts and pictures they use, and the
 *  activation answer (the page asks for it before this worker is in charge, then keeps it a minute in the tab, so without
 *  this a visitor who goes offline soon after a first visit would see "status unknown" instead of the last answer). */
async function saveCore() {
  const pages = await caches.open(PAGES), files = await caches.open(FILES);
  try {
    const r = await fetch('/api/activation', { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (keepable(r)) await (await caches.open(LIVE)).put(new URL('/api/activation', self.location.origin).href, await stamped(r));
  } catch { /* no Worker or offline: the banner says the status is unknown */ }
  const used = new Set();
  for (const path of CONFIG.core) {
    try {
      const r = await fetch(path, { cache: 'reload' });
      if (!keepable(r)) continue;
      const html = await r.clone().text();
      await pages.put(pageKey(new URL(path, self.location.origin).href), await stamped(r));
      for (const href of usedFiles(html)) used.add(href);
    } catch { /* offline while installing: the next publish tries again */ }
  }
  for (const href of used) {
    try {
      const r = await fetch(href);
      if (keepable(r)) await files.put(href, r);
    } catch { /* skip */ }
  }
}

/** This site's styles, scripts, icons and pictures named in a page. */
function usedFiles(html) {
  const out = new Set();
  for (const m of html.matchAll(/<(?:link|script|img)\b[^>]*?\s(?:href|src)=["']([^"']+)["'][^>]*>/gi)) {
    const tag = m[0];
    if (/^<link/i.test(tag) && !/rel=["'](?:stylesheet|icon|apple-touch-icon|manifest|preload)["']/i.test(tag)) continue;
    let u;
    try { u = new URL(m[1].replace(/&amp;/g, '&'), self.location.origin); } catch { continue; }
    if (u.origin === self.location.origin && FILE.test(u.pathname) && !NEVER.test(u.pathname)) out.add(u.href);
  }
  return out;
}

/** The saved pages, newest first: address, title and when saved. */
async function savedPages() {
  const cache = await caches.open(PAGES);
  const list = [];
  for (const k of await cache.keys()) {
    const r = await cache.match(k);
    if (!r) continue;
    const title = ((await r.text()).match(/<title>([^<]*)<\/title>/i)?.[1] || new URL(k.url).pathname).trim();
    list.push({ path: new URL(k.url).pathname, title, at: r.headers.get('X-Voad-Saved') || '' });
  }
  return list.sort((a, b) => (a.at < b.at ? 1 : -1));
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A page not saved on this device, while offline: say so and list the pages that are. */
async function offlinePage(href) {
  const list = await savedPages();
  const path = new URL(href).pathname, members = /^\/(members|internal)\//.test(path);
  const board = await boardSaved();
  const when = (iso) => { try { return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
  // "About Us | Washington VOAD" → "About Us": the site's name is already in the sentence above the list.
  const name = (p) => (p.path === '/' ? 'Home page' : p.title.replace(/&amp;/g, '&').split(' | ').filter((s) => s !== CONFIG.name).join(' | ') || p.path);
  // The board copy's page is linked above only while a copy exists; without one it shows nothing.
  const items = list.filter((p) => p.path !== '/offline/help-requests/').map((p) => `<li><a href="${esc(p.path)}">${esc(name(p))}</a> <small>saved ${esc(when(p.at))}</small></li>`).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Offline | ${esc(CONFIG.name)}</title>
<style>body{font:1.05rem/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a}h1{font-size:1.5rem}.bar{background:#263376;color:#fff;padding:.6rem 1rem;border-radius:6px}.board{border:2px solid #263376;padding:.6rem 1rem;border-radius:6px}li{margin:.35rem 0}small{color:#555}a{color:#1f4fbf}@media (prefers-color-scheme:dark){body{background:#121212;color:#eee}small{color:#bbb}a{color:#8fb3ff}}</style></head>
<body><p class="bar">You're offline.</p><h1>${members ? 'The members area needs a connection' : 'This page isn\'t saved on this device'}</h1>
${board ? `<p class="board"><a href="/offline/help-requests/"><b>Help requests: your last copy</b></a>, saved ${esc(when(board))}. Read only; requests may have changed since.</p>` : ''}
<p>${members ? `${esc(path)} is in the members area, which is never saved on a device.` : `${esc(path)} wasn't opened here before the connection dropped, so there's no copy of it.`} These pages of ${esc(CONFIG.name)} are saved; each may be out of date:</p>
<ul>${items || '<li>None yet.</li>'}</ul><p><a href="${esc(path)}">Try again</a></p></body></html>`;
  return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
