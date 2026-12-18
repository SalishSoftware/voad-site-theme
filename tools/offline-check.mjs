// Offline copies (ROADMAP 1.29) on a built site, in Chrome: the worker keeps the core pages and the activation answer, never
// Site tools or the members area; offline, the bar, the banner's age, a saved page and the offline page show; axe checks the bar
// in light and dark mode; then the off switch (the same build with the option off) removes the worker and every copy.
//   node tools/offline-check.mjs <site>/dist [pictures folder]    (build the site with voad({ offline: true }) first)
// A fake /api/activation answers 'monitoring'. Chrome's profile is in .tmp/offline-check-<pid>, deleted at the end.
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
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer((rq, res) => {
  const path = decodeURIComponent(rq.url.split('?')[0]);
  if (path === '/api/activation') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ level: 'monitoring', message: 'Test: watching the storm.' })); }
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
  page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });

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
  ok(members === 'network error', `/members/ is not served from a copy offline (${members})`);

  // Off switch: the site is rebuilt with the option off; the next visit removes the worker and its copies.
  await ctx.setOffline(false);
  swOff = true;
  await page.goto(`${O}/`);
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
  await page.waitForTimeout(3000);
  const after = await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).filter((n) => n.startsWith('voad-')) }));
  console.log('after off:', JSON.stringify(after));
  ok(after.regs === 0 && after.caches.length === 0, 'off switch removes the worker and every copy');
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
