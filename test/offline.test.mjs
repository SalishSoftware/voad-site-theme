// Offline copies (public/sw.js, ROADMAP 1.29): what is kept, what never is, the "saved" marks, and the off switch.
// The worker runs in a sandbox with a stand-in for the browser's caches and network.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { offlineCore } from '../index.mjs';

const ORIGIN = 'https://example.org';
const SOURCE = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

/** A fresh worker. net(url, init) answers its fetches (throw = no network). */
/** A stand-in for the browser's IndexedDB, with just what public/sw.js uses: the board copy's one store. */
function fakeIdb(records = new Map()) {
  const later = (fn) => setTimeout(fn, 0);
  const state = { records, deleted: false };
  const db = {
    close() {},
    transaction() {
      const t = {}, store = { getAll: () => ({ result: [...records.values()] }), clear: () => { records.clear(); return {}; } };
      t.objectStore = () => store;
      later(() => t.oncomplete?.());
      return t;
    },
  };
  state.api = {
    open: () => { const r = {}; later(() => { r.result = db; r.onsuccess?.(); }); return r; },
    deleteDatabase: () => { const r = {}; later(() => { records.clear(); state.deleted = true; r.onsuccess?.(); }); return r; },
  };
  return state;
}

function worker({ on = true, core = ['/'], net, board = false, idb }) {
  const stores = new Map();
  const store = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    const key = (k) => (typeof k === 'string' ? k : k.url);
    return {
      put: async (k, r) => { m.set(key(k), { body: await r.arrayBuffer(), status: r.status, headers: [...r.headers] }); },
      match: async (k) => { const v = m.get(key(k)); return v && new Response(v.body.slice(0), { status: v.status, headers: v.headers }); },
      keys: async () => [...m.keys()].map((u) => new Request(u)),
      delete: async (k) => m.delete(key(k)),
    };
  };
  const listeners = {}, events = { unregistered: false, navigated: [] };
  const self = {
    indexedDB: idb?.api,
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => {},
    registration: { unregister: async () => { events.unregistered = true; return true; } },
    clients: { claim: async () => {}, matchAll: async () => [{ url: `${ORIGIN}/`, navigate: async (u) => events.navigated.push(u) }] },
  };
  const caches = { open: async (n) => store(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) };
  const fetch = async (req, init) => net(typeof req === 'string' ? new URL(req, ORIGIN).href : req.url, init);
  const ctx = vm.createContext({ self, indexedDB: idb?.api, caches, fetch, URL, Request, Response, Headers, Promise, setTimeout, clearTimeout, Date, Number, JSON, Set, Map, console });
  vm.runInContext(SOURCE.replace('%%OFFLINE_CONFIG%%', JSON.stringify({ on, name: 'Example VOAD', core, board, boardDays: 7 })), ctx);
  // Run one event to the end, the way the browser waits on it.
  const fire = async (type, data = {}) => {
    const waits = [];
    let answer;
    listeners[type]?.({ ...data, waitUntil: (p) => waits.push(p), respondWith: (p) => { answer = p; } });
    const r = await answer;
    while (waits.length) await waits.shift();
    return r;
  };
  const get = (path, mode = 'navigate') => fire('fetch', { request: new Request(new URL(path, ORIGIN), { mode: mode === 'navigate' ? 'same-origin' : 'cors' }) });
  // Request() can't be made with mode "navigate" outside a browser, so the sandbox's requests say so themselves.
  const nav = (path, init) => { const r = new Request(new URL(path, ORIGIN), init); Object.defineProperty(r, 'mode', { value: 'navigate' }); return r; };
  return { ctx, stores, events, fire, get, nav, open: (p) => fire('fetch', { request: nav(p) }) };
}

const html = (title, extra = '') => new Response(`<!doctype html><html><head><title>${title}</title>${extra}<link rel="stylesheet" href="/_astro/site.css"></head><body>${title}</body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

test('a page opened online is kept, then served offline marked with when it was saved', async () => {
  let online = true;
  const w = worker({ net: (url) => { if (!online) throw new TypeError('offline'); return html(`Page ${new URL(url).pathname}`); } });
  const first = await w.open('/about-us/');
  assert.match(await first.text(), /Page \/about-us\//);
  assert.ok(w.stores.get('voad-pages-v1').has(`${ORIGIN}/about-us/`));
  online = false;
  const again = await w.open('/about-us/?utm=x');
  const body = await again.text();
  assert.match(body, /<meta name="voad-saved" content="\d{4}-\d\d-\d\dT[\d:.]+Z"><\/head>/);
  assert.match(body, /Page \/about-us\//);
});

test('offline, a page never opened gets the offline page listing what is saved', async () => {
  let online = true;
  const w = worker({ net: () => { if (!online) throw new TypeError('offline'); return html('Contact us | Example VOAD'); } });
  await w.open('/contact-us/');
  online = false;
  const r = await w.open('/donate/');
  assert.equal(r.status, 503);
  const body = await r.text();
  assert.match(body, /You're offline/);
  assert.match(body, /<a href="\/contact-us\/">Contact us<\/a>/); // the site's name is dropped from saved pages' titles
});

test('Site tools, the members area, sign-in and other sites are never touched', () => {
  const w = worker({ net: () => html('x') });
  const route = (path, init) => w.ctx.route(w.nav(path, init));
  for (const p of ['/admin/', '/admin/members.json', '/members/', '/members/help-requests/', '/internal/x/', '/api/members/login', '/api/auth', '/api/forms/contact', '/pagefind/pagefind.js', '/sw.js', 'https://api.weather.gov/alerts'])
    assert.equal(route(p), undefined, p);
  assert.equal(route('/about-us/', { method: 'POST', body: 'a' }), undefined, 'POST');
  assert.equal(route('/about-us/'), w.ctx.page);
  assert.equal(route('/api/activation'), w.ctx.liveAnswer);
  assert.equal(route('/api/help-requests'), w.ctx.liveAnswer);
  assert.equal(w.ctx.route(new Request(`${ORIGIN}/_astro/site.css`)), w.ctx.file);
});

test('a page marked members-only, or sent no-store or with a cookie, is not kept', async () => {
  const answers = {
    '/a/': html('A', '<meta name="voad-offline" content="no" />'),
    '/b/': new Response('<title>B</title>', { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' } }),
    '/c/': new Response('<title>C</title>', { headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'x=1' } }),
  };
  const w = worker({ net: (url) => answers[new URL(url).pathname] });
  for (const p of Object.keys(answers)) await w.open(p);
  assert.equal(w.stores.get('voad-pages-v1')?.size ?? 0, 0);
});

test('the activation banner, offline, gets its last answer with its age', async () => {
  let online = true;
  const w = worker({ net: () => { if (!online) throw new TypeError('offline'); return Response.json({ level: 'activated', message: 'Floods' }); } });
  const first = await w.get('/api/activation', 'fetch');
  assert.equal(first.headers.get('X-Voad-Saved'), null);
  online = false;
  const kept = await w.get('/api/activation', 'fetch');
  assert.deepEqual(await kept.json(), { level: 'activated', message: 'Floods' });
  assert.match(kept.headers.get('X-Voad-Saved'), /Z$/);
});

test('installing keeps the core pages and the files they use', async () => {
  const w = worker({ core: ['/', '/incidents/'], net: (url) => (url.endsWith('.css') ? new Response('body{}', { headers: { 'Content-Type': 'text/css' } }) : html(new URL(url).pathname)) });
  await w.fire('install');
  assert.deepEqual([...w.stores.get('voad-pages-v1').keys()].sort(), [`${ORIGIN}/`, `${ORIGIN}/incidents/`]);
  assert.ok(w.stores.get('voad-files-v1').has(`${ORIGIN}/_astro/site.css`));
});

test('turned off, the worker deletes its copies and removes itself', async () => {
  const w = worker({ on: false, net: () => html('x') });
  await (await w.ctx.caches.open('voad-pages-v1')).put(`${ORIGIN}/`, html('old'));
  await (await w.ctx.caches.open('other-cache')).put(`${ORIGIN}/x`, html('x'));
  await w.fire('activate');
  assert.deepEqual([...w.stores.keys()], ['other-cache']);
  assert.equal(w.events.unregistered, true);
  assert.deepEqual(w.events.navigated, [`${ORIGIN}/`]);
  assert.equal(await w.open('/'), undefined, 'answers nothing itself');
});

test('the core pages are the ones the build has, never members or Site tools', () => {
  mkdirSync(join(import.meta.dirname, '..', '.tmp'), { recursive: true });
  const out = mkdtempSync(join(import.meta.dirname, '..', '.tmp', 'offline-core-'));
  try {
    for (const p of ['', 'incidents', 'contact-us', 'members', 'extra']) {
      mkdirSync(join(out, p), { recursive: true });
      writeFileSync(join(out, p, 'index.html'), 'x');
    }
    assert.deepEqual(offlineCore(out, true), ['/', '/incidents/', '/contact-us/']);
    assert.deepEqual(offlineCore(out, { pages: ['extra', '/members/'] }), ['/', '/incidents/', '/contact-us/', '/extra/']);
    mkdirSync(join(out, 'offline', 'help-requests'), { recursive: true });
    writeFileSync(join(out, 'offline', 'help-requests', 'index.html'), 'x');
    assert.deepEqual(offlineCore(out, { board: true }), ['/', '/incidents/', '/contact-us/'], 'the board copy page only when the board copy is on');
    assert.deepEqual(offlineCore(out, { board: true }, true), ['/', '/incidents/', '/contact-us/', '/offline/help-requests/']);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

// ---- the help requests board offline (voad({ offline: { board: true } }), docs/offline-board.md) -------------------
const DAY = 86_400_000;
const copyAt = (ms) => new Map([['k1', { v: 1, at: new Date(Date.now() - ms).toISOString(), requests: [] }]]);

test('board copy on: offline, a members page gets the offline page linking the last copy; nothing of it is kept', async () => {
  let online = true;
  const idb = fakeIdb(copyAt(2 * 3_600_000));
  const w = worker({ board: true, idb, net: (url) => { if (!online) throw new TypeError('offline'); return html(`Members ${new URL(url).pathname}`); } });
  assert.equal(w.ctx.route(w.nav('/members/help-requests/')), w.ctx.memberPage);
  assert.equal(w.ctx.route(new Request(`${ORIGIN}/members/help-requests/`)), undefined, 'only page loads, never the board\'s data');
  assert.equal(w.ctx.route(w.nav('/api/members/help-requests')), undefined);
  assert.match(await (await w.open('/members/help-requests/')).text(), /Members \/members\/help-requests\//, 'online: straight from the network');
  online = false;
  const r = await w.open('/members/help-requests/');
  assert.equal(r.status, 503);
  const body = await r.text();
  assert.match(body, /The members area needs a connection/);
  assert.match(body, /<a href="\/offline\/help-requests\/"><b>Help requests: your last copy<\/b><\/a>, saved /);
  for (const [, m] of w.stores) for (const k of m.keys()) assert.ok(!k.includes('/members/'), `never kept: ${k}`);
});

test('board copy on: a copy past 7 days is deleted, and not linked', async () => {
  const idb = fakeIdb(copyAt(8 * DAY));
  const w = worker({ board: true, idb, net: () => { throw new TypeError('offline'); } });
  const body = await (await w.open('/donate/')).text();
  assert.doesNotMatch(body, /your last copy/);
  assert.equal(idb.records.size, 0);
});

test('board copy off: members pages are left alone, and a copy left from before is deleted', async () => {
  const idb = fakeIdb(copyAt(DAY));
  const w = worker({ board: false, idb, net: () => html('x') });
  assert.equal(w.ctx.route(w.nav('/members/help-requests/')), undefined);
  await w.fire('activate');
  assert.equal(idb.deleted, true);
  assert.doesNotMatch(await (await worker({ board: false, idb: fakeIdb(copyAt(DAY)), net: () => { throw new TypeError('offline'); } }).open('/x/')).text(), /your last copy/);
});

test('turned off, the worker also deletes the board copy', async () => {
  const idb = fakeIdb(copyAt(DAY));
  await worker({ on: false, board: true, idb, net: () => html('x') }).fire('activate');
  assert.equal(idb.deleted, true);
});
