// Screenshots for the skin gallery (docs/skins/index.html). Needs one built site per skin and level in a folder:
// <root>/<skin>-<level>/ (build with VOAD_SKIN=civic VOAD_LEVEL=regional npm run build, then copy dist). Usage:
//   node tools/skin-gallery.mjs <root> <out> [--dark]   e.g. node tools/skin-gallery.mjs .tmp/gallery docs/skins
// With --dark it takes the dark-mode shots instead (the page is loaded with the device set to dark; files end in -dark.webp).
// Starts a small static server and headless Chrome (its own profile folder under .tmp/, removed at the end, also on Ctrl+C).
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeSpecimens } from './skin-specimen.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const DARK = process.argv.includes('--dark');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const [root, out] = [resolve(args[0] ?? '.tmp/gallery'), resolve(args[1] ?? 'docs/skins')];
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
if (!CHROME) throw new Error('Chrome not found');

// Shots: [name, path, width, maxHeight, extra]
const DESKTOP = [
  ['home', '/', 1280, 1500, { banner: 'monitoring' }],
  ['page', '/about-us/', 1280, 1300],
  ['form', '/skin-specimen/forms/', 1280, 2200],
  ['calendar', '/skin-specimen/events/', 1280, 1700],
  ['incidents', '/incidents/', 1280, 1700],
  ['network', '/skin-specimen/network/', 1280, 2600],
  ['people', '/skin-specimen/people/', 1280, 1500],
  ['members', '/skin-specimen/members/', 1280, 900],
  ['tools', '/admin/', 1280, 1000],
  ['menus', '/about-us/', 1280, 560, { open: '.lang-menu' }],
];
const MOBILE = [
  ['home', '/', 390, 1500, { banner: 'activated', mobile: true }],
  ['form', '/skin-specimen/forms/', 390, 1500, { mobile: true }],
];
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.pf_meta': 'application/octet-stream' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Cleanup: everything the run starts is stopped and removed, also on errors and Ctrl+C ----
const tmpBase = join(REPO, '.tmp');
const profile = join(tmpBase, `skins-chrome-${process.pid}-${Date.now()}`);
let chrome, servers = [];
async function cleanup() {
  for (const s of servers) s.close();
  servers = [];
  if (chrome?.pid && chrome.exitCode === null) {
    spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(500);
  }
  for (let i = 0; i < 20 && existsSync(profile); i++) {
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* Windows keeps files locked for a moment */ }
    if (existsSync(profile)) await sleep(500);
  }
  if (existsSync(profile)) console.warn(`WARNING: could not remove ${profile}`);
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => cleanup().finally(() => process.exit(1)));
// Old profiles from runs that were killed hard.
if (existsSync(tmpBase)) for (const n of readdirSync(tmpBase)) if (/^skins-chrome-/.test(n) && Date.now() - statSync(join(tmpBase, n)).mtimeMs > 864e5) rmSync(join(tmpBase, n), { recursive: true, force: true });

function serve(dir) {
  return new Promise((ok) => {
    const s = createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/api/activation') {
        const level = /banner=(\w+)/.exec(req.headers.referer ?? '')?.[1];
        res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store');
        return res.end(JSON.stringify(level === 'activated' ? { level, message: 'Shelters are open in Skamania County.', link: '/situational-awareness/' } : level === 'monitoring' ? { level, message: 'We are watching river levels in the Columbia Gorge.', link: '/situational-awareness/' } : { level: 'none' }));
      }
      let file = join(dir, decodeURIComponent(url.pathname));
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!existsSync(file)) { res.statusCode = 404; return res.end('not found'); }
      res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
      res.end(readFileSync(file));
    }).listen(0, '127.0.0.1', () => ok(s));
    servers.push(s);
  });
}

// ---- A very small Chrome DevTools client ----
async function launch() {
  mkdirSync(join(profile, 'tmp'), { recursive: true });
  chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', '--force-prefers-reduced-motion', 'about:blank'],
    { env: { ...process.env, TEMP: join(profile, 'tmp'), TMP: join(profile, 'tmp') }, stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const waits = new Map(), events = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); } else events.push(d); };
  const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; waits.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  const call = async (method, params) => { const r = await send(method, params, sessionId); if (r.error) throw new Error(`${method}: ${r.error.message}`); return r.result; };
  await call('Page.enable');
  return { call, events, ws };
}

async function shot(b, base, [name, path, width, maxH, extra = {}], file) {
  await b.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: DARK ? 'dark' : 'light' }] });
  await b.call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: !!extra.mobile });
  b.events.length = 0;
  await b.call('Page.navigate', { url: `${base}${path}${extra.banner ? `?banner=${extra.banner}` : ''}` });
  for (let i = 0; i < 100 && !b.events.some((e) => e.method === 'Page.loadEventFired'); i++) await sleep(100);
  await sleep(900);
  if (extra.open) await b.call('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(extra.open)}).open = true` });
  const { result: { value: h } } = await b.call('Runtime.evaluate', { expression: 'document.documentElement.scrollHeight', returnByValue: true });
  const height = Math.min(h, maxH);
  const { data } = await b.call('Page.captureScreenshot', { format: 'webp', quality: 45, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
  writeFileSync(file, Buffer.from(data, 'base64'));
}

try {
  mkdirSync(out, { recursive: true });
  const combos = readdirSync(root).filter((n) => existsSync(join(root, n, 'index.html')) && /^[a-z]+-(state|regional|national)$/.test(n));
  for (const c of combos) writeSpecimens(join(root, c));
  const b = await launch();
  for (const c of combos) {
    const s = await serve(join(root, c));
    const base = `http://127.0.0.1:${s.address().port}`;
    // Every level gets the main shots; the state level gets them all.
    const state = c.endsWith('-state');
    const brief = new Set(DARK ? ['home', 'page', 'form', 'incidents', 'members'] : ['home', 'page', 'form', 'incidents', 'tools', 'members']);
    const wanted = (d) => !DARK || ['home', 'page', 'form', 'incidents', 'members', 'people'].includes(d[0]);
    for (const spec of [...DESKTOP.filter((d) => wanted(d) && (state || brief.has(d[0]))), ...MOBILE.filter((m) => (state || m[0] === 'home') && (!DARK || m[0] === 'home'))]) {
      const mobile = spec[2] === 390;
      await shot(b, base, spec, join(out, `${c}-${spec[0]}${mobile ? '-m' : ''}${DARK ? '-dark' : ''}.webp`));
    }
    s.close();
    console.log('shots:', c);
  }
  await b.call('Browser.close').catch(() => {});
  b.ws.close();
} finally {
  await cleanup();
}
