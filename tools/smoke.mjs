// Browser test of finished sites: opens each one in Chrome, as a visitor would, and reports what doesn't work.
//   node tools/smoke.mjs https://wa.voad.net [https://nc.voad.net ...]     (any number; four at a time)
//   --basic   the site isn't on this theme: test only the home page, its menu pages and whatever else it has
// Checks: home page, phone menu, light/dark switch, search, sideways scrolling on a phone, the menu's pages, the incidents page
// and its weather alerts, the form's hidden anti-spam field, the editor, and script or Content-Security-Policy errors anywhere.
// It never sends a form or signs in. Needs playwright-core and an installed Chrome (GitHub's Linux runners have one).
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PREFIX = 'smoke-';
const DAY = 86400_000;

/** One browser with its own profile and temp folder, both inside <tmpRoot>; close() stops it and deletes them. */
export async function openBrowser(tmpRoot = resolve('.tmp')) {
  // Chrome on Linux keeps a socket in its temp folder and stops if that path is over about 100 characters.
  if (process.platform !== 'win32') tmpRoot = '/tmp';
  mkdirSync(tmpRoot, { recursive: true });
  // Left behind by a run that was killed: ours by name, and over a day old.
  for (const n of readdirSync(tmpRoot)) {
    const p = join(tmpRoot, n);
    if (/^smoke-\d+-\d+$/.test(n) && Date.now() - statSync(p).mtimeMs > DAY) remove(p);
  }
  const dir = join(tmpRoot, `${PREFIX}${process.pid}-${Date.now()}`);
  const temp = join(dir, 'tmp');
  mkdirSync(temp, { recursive: true });
  const saved = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR };
  Object.assign(process.env, { TEMP: temp, TMP: temp, TMPDIR: temp });
  const restore = () => { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  let context;
  let closing;
  const close = () => (closing ??= (async () => {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await context?.close().catch((e) => console.warn(`Closing Chrome: ${e.message}`));
    restore();
    for (let i = 0; i < 20 && !remove(dir, i === 19); i++) await new Promise((r) => setTimeout(r, 500));
  })());
  const stop = () => close().finally(() => process.exit(130));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    const { chromium } = await import('playwright-core');
    context = await chromium.launchPersistentContext(join(dir, 'profile'), {
      channel: 'chrome', headless: true, handleSIGINT: false, handleSIGTERM: false,
      viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block',
    });
  } catch (e) { await close(); throw e; }
  return { context, close };
}

function remove(dir, warn = true) {
  try { rmSync(dir, { recursive: true, force: true }); return true; } catch (e) {
    if (warn) console.warn(`Could not delete ${dir}: ${e.message}`);
    return false;
  }
}

/** Tests one site. Returns { url, problems: [], notes: [], ran: [] }. `pages`: how many menu pages to open. */
export async function smoke(context, url, { basic = false, pages = 4, searchFor = 'disaster', strict = false } = {}) {
  const origin = new URL(url).origin;
  const problems = [], notes = [], ran = [];
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  let where = '/';
  const add = (text) => { const line = `${where}: ${text}`; if (!problems.includes(line)) problems.push(line); };
  page.on('pageerror', (e) => add(`script error: ${e.message.slice(0, 200)}`));
  page.on('console', (m) => {
    if (m.type() !== 'error' || !page.url().startsWith(origin)) return; // e.g. Cloudflare Access's sign-in page
    const text = m.text(), from = m.location().url || '';
    // Failed requests are reported below, with their address; another company's script may complain about itself.
    if (/Content Security Policy/i.test(text) && /cloudflareinsights/.test(text)) {
      const note = "Cloudflare's visitor statistics are switched on but the site blocks them"; // harmless to visitors
      if (!notes.includes(note)) notes.push(note);
    } else if (/Content Security Policy/i.test(text)) add(`blocked by the Content-Security-Policy: ${text.slice(0, 220)}`);
    else if (!/^Failed to load resource/.test(text) && (!from || from.startsWith(origin))) add(`browser console: ${text.slice(0, 200)}`);
  });
  // The editor asks for these two, and live parts (activation banner, help requests, events, members) ask /api/; only a site with the
  // Worker has them, and the pages do without (the test server serves files only).
  const optional = /^\/(admin\/status|build-checks)\.json$|^\/api\//;
  page.on('response', (r) => { if (!optional.test(new URL(r.url()).pathname) && r.status() >= 400 && r.url().startsWith(origin) && !r.request().isNavigationRequest()) add(`${new URL(r.url()).pathname} answered ${r.status()}`); });

  const open = async (path) => {
    where = path;
    const r = await page.goto(origin + path, { waitUntil: 'load', timeout: 30000 });
    if (r && r.status() >= 400) { add(`answered ${r.status()}`); return false; }
    return true;
  };
  const step = async (name, path, fn) => {
    try {
      if (path && !(await open(path))) return;
      await fn();
      ran.push(name);
    } catch (e) { add(`${name}: ${e.message.split('\n')[0].slice(0, 200)}`); }
  };
  const missing = (what) => (basic ? notes.push(`no ${what}`) : add(`no ${what}`));
  const fits = async (width) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) add(`scrolls sideways by ${over} pixels on a screen ${width} wide`);
  };

  let links = [];
  try {
    await step('home', '/', async () => {
      if (!(await page.title()).trim()) add('no page title');
      if (!(await page.locator('h1').count())) add('no main heading');
      await fits(1280);
      links = await page.locator('header nav a[href]').evaluateAll((as) => as.map((a) => a.href));
      links = [...new Set(links.filter((h) => h.startsWith(origin)).map((h) => new URL(h)).filter((u) => u.pathname !== '/' && !/\.\w+$/.test(u.pathname)).map((u) => u.pathname))];
      if (await page.locator('.site-edit-page:visible').count()) add('the Edit this page button shows to a visitor');
    });
    await step('picture for shared links', null, async () => {
      const at = (sel, name) => page.locator(sel).first().getAttribute(name, { timeout: 2000 }).catch(() => null);
      const [picture, canonical] = [await at('meta[property="og:image"]', 'content'), await at('link[rel=canonical]', 'href')];
      if (!picture) return missing('picture for shared links');
      const u = new URL(picture, origin);
      if (canonical && u.origin !== new URL(canonical, origin).origin) return; // kept on another host
      const r = await page.request.get(origin + u.pathname);
      if (!r.ok() || !/^image\//.test(r.headers()['content-type'] ?? '')) add(`the picture for shared links, ${u.pathname}, answered ${r.status()}`);
    });
    await step('light and dark', null, async () => {
      const button = page.locator('.theme-toggle:visible').first(); // the header's; on a phone it is in the Menu
      if (!(await button.count())) return missing('light and dark switch');
      const now = () => page.evaluate(() => document.documentElement.dataset.theme);
      const before = await now();
      const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const was = await background();
      await button.click();
      if ((await now()) === before) add('the light and dark switch does nothing');
      else if ((await background()) === was) add('the light and dark switch does not change the colors');
      await page.reload();
      if ((await now()) === before) add('the light and dark choice is forgotten on the next page');
      await page.locator('.theme-toggle:visible').first().click();
    });
    await step('phone menu', null, async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await fits(390);
      // Themes before 1.30 had a .nav-toggle button and #site-nav; the slim header has a <details> menu.
      const old = (await page.locator('.nav-toggle').count()) > 0;
      const button = page.locator(old ? '.nav-toggle' : '.mh-menu > summary').first();
      if (!(await button.count())) return missing('phone menu button');
      const nav = page.locator(old ? '#site-nav' : '.mh-panel');
      if (await nav.isVisible()) add('the phone menu is open before anyone opens it');
      await button.click();
      await nav.waitFor({ state: 'visible' });
      if (!(await nav.locator(old ? 'a' : 'summary, a').first().isVisible())) add('the phone menu opens without links');
      await page.keyboard.press('Escape');
      await nav.waitFor({ state: 'hidden' });
    });
    await page.setViewportSize({ width: 1280, height: 900 });

    const searches = basic ? (await page.locator('a[href="/search/"], a[href^="/search/?"]').count()) > 0 : true;
    if (searches) for (const word of [searchFor].flat()) {
      await step(`search for ${word}`, '/search/', async () => {
        await page.locator('.search-form input[name=q]').fill(word);
        await page.locator('.search-results li a').first().waitFor().catch(() => { throw new Error('found nothing'); });
      });
    } else notes.push('no search');

    // Menu pages, spread over the whole menu.
    const every = Math.max(1, links.length / pages);
    const chosen = links.filter((_, i) => Math.floor(i / every) !== Math.floor((i - 1) / every)).slice(0, pages);
    for (const path of chosen) await step(`page ${path}`, path, async () => {
      if (!(await page.locator('h1').count())) add('no main heading');
      await page.setViewportSize({ width: 390, height: 844 });
      await fits(390);
      await page.setViewportSize({ width: 1280, height: 900 });
    });

    if (links.includes('/incidents/') || strict) await step('weather alerts', '/incidents/', async () => {
      const status = page.locator('.nws-status');
      if (!(await status.count())) return void notes.push('no weather alerts on the incidents page');
      await page.waitForFunction(() => !/^Loading/.test(document.querySelector('.nws-status').textContent), null, { timeout: 25000 });
      const text = await status.textContent();
      // The weather service being down is not the site's fault; the panel says so to visitors.
      if (/could not be loaded/.test(text)) (strict ? add : (t) => notes.push(t))('the weather alerts could not be loaded');
    });

    const calendar = links.find((p) => /calendar|events/.test(p));
    if (calendar) await step('calendar', calendar, async () => {
      const events = await page.locator('.events-list li.event[data-event]').count();
      if (strict && !events) add('no events');
      if (events && !(await page.locator('.event-add').count())) add('events have no Add to my calendar button');
    });

    const formPage = links.find((p) => /contact/.test(p));
    if (formPage) await step('form', formPage, async () => {
      const form = page.locator('form.site-form').first();
      if (!(await form.count())) return strict ? add('no form') : undefined;
      const trap = form.locator('input[name=website_url]');
      if (!(await trap.count())) return add('the form has lost its hidden anti-spam field');
      const box = await trap.boundingBox();
      if (box && box.width > 2 && box.height > 2 && box.x >= 0 && box.y >= 0) add('people can see the hidden anti-spam field');
      if (!(await form.locator('button[type=submit]').isVisible())) add('the form has no Send button');
    });

    if (!basic) await step('editor', null, async () => {
      where = '/admin/edit/';
      const r = await page.goto(`${origin}/admin/edit/`, { waitUntil: 'load', timeout: 45000 });
      const at = new URL(page.url());
      // Cloudflare Access, or the site's own emailed-code sign-in: the editor is behind its lock.
      if (/(^|\.)cloudflareaccess\.com$/.test(at.hostname)) return;
      if (at.origin === origin && at.pathname !== '/admin/edit/') { if (r.status() >= 500) add(`answered ${r.status()}`); return; }
      if (await page.locator('input[type=email]').count()) return;
      if (r.status() >= 400) return add(`answered ${r.status()}`);
      await page.waitForFunction(() => /content|collections|sign in|pages|demo/i.test(document.body.innerText) && document.querySelectorAll('button').length > 0, null, { timeout: 30000 })
        .catch(() => { throw new Error('the editor did not open'); });
    });
  } finally { await page.close().catch(() => {}); }
  return { url, problems, notes, ran };
}

/** Tests many sites, a few at a time. A site with a problem is tried once more, so a blip raises no alarm.
 *  smoke() tests a site from its origin's home page, so two addresses on one origin (voad.net and voad.net/vision/)
 *  are tested once and share the result. Tested side by side they shared the browser's storage, and one test's
 *  light/dark click flipped the other page (theme scripts follow a choice made in another tab). */
export async function smokeAll(sites, { width = 4, log = console.log, ...options } = {}) {
  const { context, close } = await openBrowser(options.tmpRoot);
  const results = [];
  const byOrigin = new Map();
  for (const s of sites) {
    const origin = new URL(s.url).origin;
    if (!byOrigin.has(origin)) byOrigin.set(origin, []);
    byOrigin.get(origin).push(s);
  }
  const queue = [...byOrigin.values()];
  try {
    await Promise.all(Array.from({ length: Math.min(width, queue.length) }, async () => {
      for (let group; (group = queue.shift());) {
        const s = group[0];
        const o = { ...options, ...s, basic: group.some((g) => g.basic ?? options.basic) };
        let r = await smoke(context, s.url, o);
        if (r.problems.length) { log(`  ${s.url}: ${r.problems.length} problem(s), trying again`); r = await smoke(context, s.url, o); }
        for (const g of group) {
          const mine = { ...r, url: g.url };
          results.push(mine);
          log(`${r.problems.length ? 'FAIL' : 'ok  '} ${g.url} (${g === s ? `${r.ran.length} checks` : `same site as ${s.url}`}${r.notes.length ? `; ${r.notes.join('; ')}` : ''})${r.problems.map((p) => `\n       ${p}`).join('')}`);
        }
      }
    }));
  } finally { await close(); }
  return results.sort((a, b) => a.url.localeCompare(b.url));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const urls = args.filter((a) => /^https?:/.test(a));
  if (!urls.length) { console.error('Usage: node tools/smoke.mjs [--basic] <address> [...]'); process.exit(1); }
  const results = await smokeAll(urls.map((url) => ({ url })), { basic: args.includes('--basic') });
  process.exitCode = results.some((r) => r.problems.length) ? 1 : 0;
}
