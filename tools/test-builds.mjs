// Before a release: builds the made-up site in test/sample-site in every skin and level, from the theme packed the way a real site
// installs it, then opens each build in Chrome (tools/smoke.mjs).      npm run test:builds
//   --compare v0.26.0    also build with that version and compare pictures of the main pages; changes are listed, never a failure
//   --site ../wavoad.org    build a real site (its files are copied, not changed) instead of the sample; repeat for more
//   --quick    one skin and level only
//   --keep     leave the builds and pictures in .tmp/ (pictures are always left when --compare is used)
// Exit code 1 when a build, its checks or the browser test fails. Everything is made in .tmp/ and deleted at the end.
import { execFileSync, execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser, smoke } from './smoke.mjs';

const THEME = dirname(dirname(fileURLToPath(import.meta.url)));
const TMP = join(THEME, '.tmp');
const SKINS = ['classic', 'civic', 'beacon', 'neighbor'];
const LEVELS = ['state', 'national', 'regional'];
const PAGES = ['/', '/about-us/', '/current-members/', '/incidents/', '/calendar/', '/contact-us/'];

const args = process.argv.slice(2);
const all = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
const compare = all('--compare')[0];
const sites = all('--site').map((p) => resolve(p));
const quick = args.includes('--quick');
const keep = args.includes('--keep');

for (const n of existsSync(TMP) ? readdirSync(TMP) : []) if (/^builds-\d+$/.test(n) && Date.now() - statSync(join(TMP, n)).mtimeMs > 86400_000) drop(join(TMP, n));
const work = join(TMP, `builds-${process.pid}`);
mkdirSync(work, { recursive: true });
const shots = join(TMP, 'pictures');
let failed = 0;
const fail = (text) => { failed++; console.log(`FAIL ${text}`); };

function drop(dir) {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch (e) { console.warn(`Could not delete ${dir}: ${e.message}`); }
}
const git = (...a) => execFileSync('git', a, { cwd: THEME, encoding: 'utf8' }).trim();
// npm is a .cmd file on Windows, which only starts through a shell.
const npm = (command, cwd) => execSync(`npm ${command}`, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } });

/** A folder with the theme (packed from `from`), Astro and sharp installed; sites are built in folders beside its node_modules. */
function bench(name, from) {
  const dir = join(work, name);
  mkdirSync(dir, { recursive: true });
  const tgz = npm(`pack --silent --pack-destination "${dir}"`, from).trim().split('\n').pop().trim();
  const peers = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8')).peerDependencies;
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: `bench-${name}`, private: true, type: 'module', devDependencies: { '@voad/site-theme': `file:./${tgz}`, astro: peers.astro, sharp: '^0.35.5' }, allowScripts: { esbuild: true, sharp: true } }));
  npm('install --no-audit --no-fund', dir);
  return dir;
}

/** Builds one site in one look; returns its dist folder, or null after reporting the failure. */
function build(dir, from, label, env) {
  const site = join(dir, label);
  cpSync(from, site, { recursive: true, filter: (p) => !['node_modules', 'dist', '.git', '.astro', '.cache', '.wrangler', '.tmp'].includes(basename(p)) });
  if (from === SAMPLE) { mkdirSync(join(site, 'public/files'), { recursive: true }); writeFileSync(join(site, 'public/files/sample-plan.pdf'), pdf('The test word in this document is rhubarb.')); execFileSync(process.execPath, [join(dir, 'node_modules/@voad/site-theme/tools/make-icons.mjs')], { cwd: site, stdio: ['ignore', 'ignore', 'inherit'] }); }
  let out = '';
  try {
    out = execFileSync(process.execPath, [join(dir, 'node_modules/astro/bin/astro.mjs'), 'build', '--root', site], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env, NO_COLOR: '1', ASTRO_TELEMETRY_DISABLED: '1' } });
  } catch (e) { fail(`${label}: the build stopped\n${`${e.stdout}\n${e.stderr}`.trim().split('\n').slice(-12).join('\n')}`); return null; }
  const before = failed;
  for (const line of out.split('\n').filter((l) => /Broken link/.test(l))) fail(`${label}: ${line.replace(/^.*?Broken link/, 'Broken link')}`);
  const dist = join(site, 'dist');
  const read = (f) => (existsSync(join(dist, f)) ? readFileSync(join(dist, f), 'utf8') : '');
  if (!/<meta name="robots" content="[^"]*noindex/i.test(read('index.html'))) fail(`${label}: a preview's home page doesn't ask search engines to stay out`);
  if (!/X-Robots-Tag: noindex/.test(read('_headers'))) fail(`${label}: _headers has no noindex`);
  if (/%%[A-Z0-9_]+%%/.test(['_headers', 'admin/index.html', 'admin/config.yml'].map(read).join(''))) fail(`${label}: a %%NAME%% was left unfilled`);
  if (failed === before) console.log(`ok   ${label}: built, checks clean`);
  return dist;
}

/** A one-page PDF with a line of text, so the test covers searching inside documents. */
function pdf(text) {
  const stream = `BT /F1 18 Tf 72 700 Td (${text}) Tj ET`;
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let body = '%PDF-1.4\n';
  const at = parts.map((p, i) => { const n = body.length; body += `${i + 1} 0 obj\n${p}\nendobj\n`; return n; });
  const xref = body.length;
  return `${body}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

/** Serves a dist folder as Cloudflare would, with its _headers, so the Content-Security-Policy is tested too. */
async function serve(dist) {
  const rules = [];
  for (const line of readFileSync(join(dist, '_headers'), 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) rules.push({ match: new RegExp(`^${line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`), set: [] });
    else rules.at(-1).set.push(line.trim());
  }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.yml': 'text/yaml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.pdf': 'application/pdf', '.webmanifest': 'application/manifest+json' };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    let file = join(dist, path.endsWith('/') ? `${path}index.html` : path);
    let status = 200;
    if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) { status = 404; file = join(dist, '404.html'); }
    const headers = {};
    for (const r of rules.filter((x) => x.match.test(path))) for (const line of r.set) {
      if (line.startsWith('!')) { delete headers[line.slice(1).trim().toLowerCase()]; continue; }
      const [, k, v] = /^([^:]+):\s*(.*)$/.exec(line);
      headers[k.toLowerCase()] = headers[k.toLowerCase()] ? `${headers[k.toLowerCase()]}, ${v}` : v;
    }
    delete headers['strict-transport-security'];
    res.writeHead(status, { ...headers, 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { origin: `http://127.0.0.1:${server.address().port}`, stop: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

const ALERT = { features: [{ properties: { id: 'test-1', event: 'Flood Warning', severity: 'Severe', areaDesc: 'Example County', headline: 'Flood Warning for Example County', description: 'Made up for a test.', instruction: 'Nothing to do.', messageType: 'Alert', senderName: 'NWS Test', sent: '2026-12-01T08:00:00-08:00', ends: '2026-12-02T08:00:00-08:00' } }] };

/** Pictures of the main pages, each in light and dark, wide and phone. */
async function photograph(context, origin, dir) {
  mkdirSync(dir, { recursive: true });
  const page = await context.newPage();
  // Same date and time in both versions, so "Checked Tue 4:05" and countdowns don't count as changes.
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00-08:00'));
  for (const scheme of ['light', 'dark']) for (const [size, width, height] of [['wide', 1280, 900], ['phone', 390, 844]]) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height });
    for (const path of PAGES) {
      await page.goto(origin, { waitUntil: 'commit' });
      await page.evaluate(() => localStorage.clear());
      await page.goto(origin + path, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(dir, `${path.replaceAll('/', '') || 'home'}-${size}-${scheme}.png`), fullPage: true, animations: 'disabled' });
    }
  }
  await page.close();
}

async function differences(a, b, out) {
  const { PNG } = await import('pngjs');
  const pixelmatch = (await import('pixelmatch')).default;
  const changed = [];
  for (const name of readdirSync(b).filter((n) => n.endsWith('.png'))) {
    if (!existsSync(join(a, name))) continue;
    const [x, y] = [join(a, name), join(b, name)].map((f) => PNG.sync.read(readFileSync(f)));
    const width = Math.max(x.width, y.width), height = Math.max(x.height, y.height);
    const pad = (p) => { const q = new PNG({ width, height, fill: true }); PNG.bitblt(p, q, 0, 0, p.width, p.height, 0, 0); return q; };
    const diff = new PNG({ width, height });
    const n = pixelmatch(pad(x).data, pad(y).data, diff.data, width, height, { threshold: 0.1 });
    if (n < 20) continue;
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, name), PNG.sync.write(diff));
    changed.push({ name, percent: (100 * n) / (width * height) });
  }
  return changed.sort((p, q) => q.percent - p.percent);
}

const SAMPLE = join(THEME, 'test/sample-site');
const looks = quick ? [['classic', 'state']] : SKINS.flatMap((s) => LEVELS.map((l) => [s, l]));
let browser;
let worktree;
let interrupted = false;
process.on('SIGINT', () => { interrupted = true; });
try {
  console.log('Packing and installing the theme…');
  const now = bench('now', THEME);
  const builds = [];
  if (sites.length) {
    for (const s of sites) { const dist = build(now, s, basename(s), {}); if (dist) builds.push({ label: basename(s), dist, real: true }); }
  } else for (const [skin, level] of looks) {
    if (interrupted) break;
    const label = `${skin}-${level}`;
    const dist = build(now, SAMPLE, label, { VOAD_SKIN: skin, VOAD_LEVEL: level });
    if (dist) builds.push({ label, skin, level, dist });
  }

  let before;
  if (compare && !sites.length) {
    worktree = join(work, 'theme-before');
    git('worktree', 'add', '--detach', worktree, compare);
    before = bench('before', worktree);
  }

  browser = await openBrowser(TMP);
  const { context } = browser;
  // Nothing outside the site is asked: the weather service gets a made-up answer, everything else none.
  if (!sites.length) await context.route((u) => u.hostname !== '127.0.0.1' && /^https?:$/.test(u.protocol), (route) => (route.request().url().startsWith('https://api.weather.gov/')
    ? route.fulfill({ json: ALERT, headers: { 'access-control-allow-origin': '*' } }) : route.abort()));
  for (const b of builds) {
    if (interrupted) break;
    const server = await serve(b.dist);
    try {
      const r = await smoke(context, server.origin, b.real ? {} : { strict: true, pages: 20, searchFor: ['marmalade', 'rhubarb'] });
      if (r.problems.length) fail(`${b.label} in the browser:\n       ${r.problems.join('\n       ')}`); else console.log(`ok   ${b.label}: ${r.ran.length} browser checks`);
      // One level is enough for pictures: the four skins.
      if (before && b.level === 'state') await photograph(context, server.origin, join(work, 'pictures', b.label, 'now'));
    } finally { await server.stop(); }
  }
  if (before) {
    drop(shots);
    const lines = [];
    for (const b of builds.filter((x) => x.level === 'state')) {
      const dist = build(before, SAMPLE, b.label, { VOAD_SKIN: b.skin, VOAD_LEVEL: b.level });
      if (!dist) continue;
      const server = await serve(dist);
      try { await photograph(context, server.origin, join(work, 'pictures', b.label, 'before')); } finally { await server.stop(); }
      const dir = join(work, 'pictures', b.label);
      for (const c of await differences(join(dir, 'before'), join(dir, 'now'), join(dir, 'difference'))) lines.push({ look: b.label, ...c });
    }
    for (const l of lines) for (const k of ['before', 'now', 'difference']) cpSync(join(work, 'pictures', l.look, k, l.name), join(shots, l.look, k, l.name));
    const total = builds.filter((x) => x.level === 'state').length * PAGES.length * 4;
    console.log(lines.length ? `\n${lines.length} of ${total} pictures differ from ${compare}; look at them in ${shots}:` : `\nAll ${total} pictures match ${compare}.`);
    for (const l of lines) console.log(`  ${l.look}/${l.name}  ${l.percent.toFixed(2)}%`);
    if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `### Pictures compared with ${compare}\n\n${lines.length ? `${lines.length} of ${total} differ (download "pictures" below).\n\n${lines.map((l) => `- ${l.look}/${l.name}: ${l.percent.toFixed(2)}%`).join('\n')}` : `All ${total} match.`}\n`, { flag: 'a' });
  }
} catch (e) { fail(e.stderr?.toString() || e.stack); } finally {
  await browser?.close();
  if (worktree) { drop(worktree); try { git('worktree', 'prune'); } catch (e) { console.warn(e.message); } }
  if (keep) console.log(`Kept: ${work}`); else drop(work);
}
console.log(failed ? `\n${failed} problem(s).` : '\nAll good.');
process.exitCode = interrupted ? 130 : failed ? 1 : 0;
