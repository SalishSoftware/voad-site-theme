// Offline copies (ROADMAP 1.29) on a built site, in Chrome: the worker keeps the core pages and the activation answer, never
// Site tools or the members area; offline, the bar, the banner's age, a saved page and the offline page show; axe checks the bar
// in light and dark mode; then the off switch (the same build with the option off) removes the worker and every copy.
//   node tools/offline-check.mjs <site>/dist [pictures folder]    (build the site with voad({ offline: true }) first)
// A fake /api/activation answers 'monitoring'. Chrome's profile is in .tmp/offline-check-<pid>, deleted at the end.
// Built with offline: { board: true } (docs/offline-board.md), it also checks the help requests board's copy with a fake board:
// saved without any family's contact, linked from the offline page, shown read only, deleted after 7 days and on sign-out.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const THEME = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = resolve(process.argv[2] ?? '');
const SHOTS = process.argv[3] ? resolve(process.argv[3]) : null;
if (!process.argv[2] || !existsSync(join(DIST, 'sw.js'))) { console.error("Give a built site's dist folder (built with offline: true)"); process.exit(1); }
const req = createRequire(join(THEME, 'package.json'));
const pw = await import(pathToFileURL(req.resolve('playwright-core')).href);
const chromium = pw.chromium ?? pw.default.chromium;
const axeSource = readFileSync(req.resolve('axe-core/axe.min.js'), 'utf8');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shot = (page, name, o = {}) => (SHOTS ? page.screenshot({ path: join(SHOTS, name), ...o }) : null);

let swOff = false;
const BOARD_ON = /"board":true/.test(readFileSync(join(DIST, 'sw.js'), 'utf8'));
// A fake board as the Worker would send it to a coordinator at Helping Hands. The MARKs must never reach the device's copy.
const fakeBoard = {
  ok: true, mode: 'exercise', keep_days: 30, me: { name: 'Test Member', org: 'Helping Hands', coordinator: true, key: '0123456789abcdef0123456789abcdef' },
  incidents: [{ id: 'test-storm', name: 'Test storm' }], privacy: { 'test-storm': { level: 'standard', until: '' } },
  levels: [{ id: 'tight', label: 'Tight', text: '' }, { id: 'standard', label: 'Standard', text: '' }, { id: 'open', label: 'Open', text: '' }],
  requests: [
    { id: 1, incident: 'test-storm', kind: 'cleanup', kind_label: 'Cleanup', summary: 'Tarps for six roofs', area: 'Kent, King County', county: 'King County', households: 6, people: 0, urgent: true, details: 'Near the school', status: 'open', created: '2026-12-18T10:00:00Z', claimed_org: '', mine: false, ours: false, has_contact: true,
      agency: { org: 'STRANGER_AGENCY_MARK', name: 'x', phone: '206-555-0100', email: 'stranger@example.com' }, contact: { name: 'FAMILY_MARK One', phone: '206-555-0101' } },
    { id: 2, incident: 'test-storm', kind: 'feeding', kind_label: 'Feeding', summary: 'Meals for a shelter', area: 'Tacoma, Pierce County', county: 'Pierce County', households: 20, people: 50, urgent: false, details: 'Kitchen at the church', status: 'claimed', created: '2026-12-18T09:00:00Z', claimed_org: 'Helping Hands', claimed_at: '2026-12-18T11:00:00Z', mine: true, ours: false, has_contact: true,
      agency: { org: 'County EOC', name: 'AGENCY_PERSON_MARK', phone: '253-555-0111', email: 'desk@example.com' }, contact: { name: 'FAMILY_MARK Two', phone: '253-555-0142', address: '1 FAMILY_MARK St' },
      claimed_name: 'CLAIMER_MARK', claimed_email: 'claimer@example.com', claim_note: 'CLAIM_NOTE_MARK', town: 'Tacoma', share_wide: false, public: { kind_label: 'Feeding' } },
    { id: 3, incident: 'test-storm', kind: 'housing', kind_label: 'Housing', summary: 'HANDLED_MARK', area: 'Everett', county: 'Snohomish County', households: 1, people: 2, status: 'handled', mine: true, ours: false },
  ],
};
let boardRefuses = false;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer((rq, res) => {
  const path = decodeURIComponent(rq.url.split('?')[0]);
  if (path === '/api/activation') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ level: 'monitoring', message: 'Test: watching the storm.' })); }
  if (BOARD_ON && path === '/api/members/help-requests') {
    res.writeHead(boardRefuses ? 401 : 200, { 'content-type': 'application/json', 'cache-control': 'private, no-store' });
    return res.end(JSON.stringify(boardRefuses ? { ok: false, message: 'Sign in to see this.' } : fakeBoard));
  }
  if (BOARD_ON && path === '/api/members/me') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, name: 'Test Member', email: 'test@example.com', via: 'member' })); }
  if (BOARD_ON && path === '/api/members/logout') { res.writeHead(303, { location: '/', 'set-cookie': 'voad_member=; Max-Age=0; Path=/' }); return res.end(); }
  if (path.startsWith('/api/')) { res.writeHead(404); return res.end(); }
  let file = join(DIST, path.endsWith('/') ? `${path}index.html` : path), status = 200;
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) { status = 404; file = join(DIST, '404.html'); }
  let body = readFileSync(file);
  if (path === '/sw.js' && swOff) body = Buffer.from(body.toString().replace('"on":true', '"on":false'));
  res.writeHead(status, { 'content-type': types[extname(file)] ?? 'application/octet-stream', ...(path === '/sw.js' ? { 'cache-control': 'no-cache' } : {}) });
  res.end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const O = `http://127.0.0.1:${server.address().port}`;

// Left by a run that was killed: ours by name, over a day old.
const TMP = join(THEME, '.tmp');
for (const n of existsSync(TMP) ? readdirSync(TMP) : []) {
  if (/^offline-check-\d+$/.test(n) && Date.now() - statSync(join(TMP, n)).mtimeMs > 86400_000) rmSync(join(TMP, n), { recursive: true, force: true });
}
const dir = join(TMP, `offline-check-${process.pid}`);
const temp = join(dir, 'tmp');
mkdirSync(temp, { recursive: true });
Object.assign(process.env, { TEMP: temp, TMP: temp });
let ctx;
const results = [];
const ok = (cond, text) => { results.push(`${cond ? 'ok  ' : 'FAIL'} ${text}`); };
try {
  ctx = await chromium.launchPersistentContext(join(dir, 'profile'), { channel: 'chrome', headless: true, viewport: { width: 1280, height: 900 }, serviceWorkers: 'allow' });
  const page = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if ((m.type() === 'error' && !/^Failed to load resource/.test(m.text())) || (m.type() === 'warning' && /offline copy|board copy/i.test(m.text()))) errors.push(m.text()); });

  // Online visit: the worker installs and keeps the core pages.
  await page.goto(`${O}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'worker controls the page after a reload');
  for (const p of ['/about-us/', '/members/', '/admin/']) await page.goto(`${O}${p}`).catch(() => {});
  await page.goto(`${O}/`);
  await page.waitForTimeout(1500);
  const kept = await page.evaluate(async () => { const out = {}; for (const n of await caches.keys()) out[n] = (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname); return out; });
  const pages = kept['voad-pages-v1'] ?? [];
  console.log('kept pages:', pages.join(' '));
  // The site's own core list from its sw.js (sites differ: National has no /incidents/).
  const core = JSON.parse(/"core":(\[[^\]]*\])/.exec(readFileSync(join(DIST, 'sw.js'), 'utf8'))?.[1] ?? '["/"]');
  const missing = [...core, '/about-us/'].filter((p) => !pages.includes(p));
  ok(!missing.length, `core pages and a visited page are kept${missing.length ? ` (missing: ${missing.join(' ')})` : ''}`);
  ok(!pages.some((p) => /^\/(admin|members|internal)/.test(p)), 'nothing under /admin or /members is kept');
  ok((kept['voad-live-v1'] ?? []).includes('/api/activation'), 'activation answer is kept');
  await shot(page, 'online-home.png');

  // Offline.
  await page.evaluate(() => sessionStorage.clear());
  await ctx.setOffline(true);
  await page.goto(`${O}/`);
  await page.waitForTimeout(800);
  const bar = await page.locator('.offline-bar').textContent().catch(() => null);
  console.log('offline bar:', bar);
  ok(!!bar && /offline|saved/i.test(bar), 'offline bar shows on the home page');
  const banner = await page.locator('#activation-banner').textContent().catch(() => null);
  console.log('activation banner:', banner);
  ok(!!banner && /as of/.test(banner), 'activation banner shows its age');
  await shot(page, 'offline-home-light.png');
  const axe = async (label) => {
    await page.addScriptTag({ content: axeSource });
    const r = await page.evaluate(() => window.axe.run('.offline-bar, #activation-banner', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }));
    ok(!r.violations.length, `axe on the bar and banner, ${label}${r.violations.length ? ': ' + r.violations.map((v) => `${v.id} (${v.nodes.length})`).join(', ') : ''}`);
  };
  await axe('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'offline-home-dark.png');
  await axe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 375, height: 740 });
  await shot(page, 'offline-home-phone.png');
  await page.setViewportSize({ width: 1280, height: 900 });

  const about = await page.goto(`${O}/about-us/`);
  ok(about?.status() === 200, `a visited page opens offline (${about?.status()})`);
  const never = await page.goto(`${O}/calendar/`);
  const neverText = await page.locator('body').innerText();
  ok(never?.status() === 503 && /about-us|About/i.test(neverText), `a page never visited gets the offline page with the saved list (${never?.status()})`);
  await shot(page, 'offline-page.png', { fullPage: true });
  const members = await page.goto(`${O}/members/`).then((r) => r?.status(), (e) => 'network error');
  if (BOARD_ON) ok(members === 503 && /members area needs a connection/.test(await page.locator('body').innerText()), `/members/ offline gets the offline page, not a copy (${members})`);
  else ok(members === 'network error', `/members/ is not served from a copy offline (${members})`);

  if (BOARD_ON) {
    const copyText = () => page.evaluate(() => new Promise((done) => {
      const r = indexedDB.open('voad-board', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('copies');
      r.onsuccess = () => { const db = r.result, q = db.transaction('copies').objectStore('copies').getAll(); q.onsuccess = () => { db.close(); done(JSON.stringify(q.result)); }; };
      r.onerror = () => done(null);
    }));
    const saveCopy = async () => {
      await page.goto(`${O}/members/help-requests/`);
      await page.waitForSelector('.help-request');
      await page.waitForFunction(() => new Promise((done) => { const r = indexedDB.open('voad-board', 1); r.onupgradeneeded = () => r.result.createObjectStore('copies'); r.onsuccess = () => { const db = r.result, q = db.transaction('copies').objectStore('copies').count(); q.onsuccess = () => { db.close(); done(q.result > 0); }; }; }), null, { timeout: 5000 }).catch(() => {});
    };
    await ctx.setOffline(false);
    await ctx.addCookies([{ name: 'voad_member', value: '1', url: O }]);
    await saveCopy();
    const stored = await copyText();
    ok(!!stored && /Meals for a shelter/.test(stored), 'the board saves a copy on the device');
    ok(!!stored && !/FAMILY_MARK|STRANGER_AGENCY_MARK|AGENCY_PERSON_MARK|CLAIMER_MARK|claimer@|CLAIM_NOTE_MARK|HANDLED_MARK|test@example/.test(stored), 'the copy has no family contact, stranger\'s agency, claim notes, handled requests or the person\'s email');
    ok(!!stored && /253-555-0111/.test(stored) && /Kitchen at the church/.test(stored), 'the copy keeps our claim\'s agency phone and the details');
    ok(!(await page.evaluate(async () => (await caches.keys()).length && JSON.stringify(await Promise.all((await caches.keys()).map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)))))).toString().includes('/api/members/'), 'the board\'s data is never in the service worker\'s caches');

    await ctx.setOffline(true);
    const off = await page.goto(`${O}/members/help-requests/`);
    ok(off?.status() === 503 && /your last copy/.test(await page.locator('body').innerText()), `offline, the board's address links the last copy (${off?.status()})`);
    await shot(page, 'board-offline-page.png', { fullPage: true });
    await page.click('text=Help requests: your last copy');
    await page.waitForSelector('.offline-board-bar');
    await page.waitForSelector('.help-request');
    const shown = await page.locator('main').innerText();
    ok(/You’re offline\. This is your last copy of the board from/.test(shown) && /Meals for a shelter/.test(shown) && /253-555-0111/.test(shown), 'the copy page shows the copy, the offline notice and our agency contact');
    ok(!/FAMILY_MARK|CLAIM_NOTE_MARK/.test(await page.content()), 'the copy page shows no family data');
    const buttons = await page.locator('#offline-board button').allInnerTexts();
    ok(!buttons.some((b) => /^(claim for|release|mark handled|edit|withdraw|add to|approve|change the level|start the exercise)/i.test(b)), `no button changes anything (${buttons.join(' / ')})`);
    ok(await page.locator('.offline-bar:not([hidden])').count() === 0, 'one offline notice, not two');
    const axeBoard = async (label) => {
      await page.addScriptTag({ content: axeSource });
      const r = await page.evaluate(() => window.axe.run('main', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }));
      ok(!r.violations.length, `axe on the copy page, ${label}${r.violations.length ? ': ' + r.violations.map((v) => `${v.id} (${v.nodes.length})`).join(', ') : ''}`);
    };
    await shot(page, 'board-copy-light.png', { fullPage: true });
    await axeBoard('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot(page, 'board-copy-dark.png', { fullPage: true });
    await axeBoard('dark');
    await page.emulateMedia({ colorScheme: 'light' });

    // A copy 8 days old is deleted when opened.
    await page.evaluate(() => new Promise((done) => {
      const r = indexedDB.open('voad-board', 1);
      r.onsuccess = () => { const db = r.result, t = db.transaction('copies', 'readwrite'), st = t.objectStore('copies');
        st.openCursor().onsuccess = (e) => { const c = e.target.result; if (c) { c.update({ ...c.value, at: new Date(Date.now() - 8 * 86400_000).toISOString() }); } };
        t.oncomplete = () => { db.close(); done(); }; };
    }));
    await page.reload();
    await page.waitForSelector('.offline-board-bar');
    ok(/no copy of the help requests board/.test(await page.locator('main').innerText()) && (await copyText()) === '[]', 'a copy 8 days old is deleted on open');

    // Sign-out deletes it; so does a board that refuses (signed out elsewhere, or no longer a member).
    await ctx.setOffline(false);
    await saveCopy();
    await page.goto(`${O}/`);
    await page.locator('.mh-acct summary').click();
    const out = page.waitForRequest((r) => r.url().endsWith('/api/members/logout'), { timeout: 5000 }).catch(() => null);
    await page.locator('.mh-acct button[type=submit]').click();
    ok(!!(await out), 'the sign-out still goes to the server');
    await page.waitForLoadState('load');
    await page.waitForTimeout(500);
    ok((await copyText()) === '[]', 'signing out deletes the copy');
    await ctx.addCookies([{ name: 'voad_member', value: '1', url: O }]);
    await saveCopy();
    boardRefuses = true;
    await page.goto(`${O}/members/help-requests/`);
    await page.waitForTimeout(1500);
    ok((await copyText()) === '[]', 'a board that refuses this person deletes the copy');
    boardRefuses = false;
    await saveCopy();
  }

  // Off switch: the site is rebuilt with the option off; the next visit removes the worker and its copies.
  await ctx.setOffline(false);
  swOff = true;
  await page.goto(`${O}/`);
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
  await page.waitForTimeout(3000);
  const after = await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).filter((n) => n.startsWith('voad-')) }));
  console.log('after off:', JSON.stringify(after));
  ok(after.regs === 0 && after.caches.length === 0, 'off switch removes the worker and every copy');
  if (BOARD_ON) ok(await page.evaluate(async () => !(await indexedDB.databases?.() ?? []).some((d) => d.name === 'voad-board')), 'off switch removes the board copy too');
  ok(!errors.length, `no console errors${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''}`);
} finally {
  await ctx?.close().catch((e) => console.warn(`Closing Chrome: ${e.message}`));
  server.close();
  let gone = false;
  for (let i = 0; i < 20 && !gone; i++) { try { rmSync(dir, { recursive: true, force: true }); gone = true; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  if (!gone) console.warn(`Could not delete ${dir}`);
  console.log(results.join('\n'));
  process.exitCode = results.some((r) => r.startsWith('FAIL')) ? 1 : 0;
}
