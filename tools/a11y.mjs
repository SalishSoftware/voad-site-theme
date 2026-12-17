// Accessibility test of finished sites in Chrome: axe (WCAG 2.2 A and AA) in light and dark mode, plus a keyboard run.
//   node tools/a11y.mjs https://wavoad.org [https://nc.voad.net ...] [--pages 40] [--paths /incidents/,/network/]
// Opens the home page and the pages its menu and footer link to (or only --paths, for new pages). The keyboard run presses Tab through each page: the first
// stop must be the skip link, every stop must be visible and show a focus mark, and Tab must not get stuck.
// Run it from the theme's own folder (axe-core is a development dependency). It never sends a form or signs in.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { openBrowser } from './smoke.mjs';

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const args = process.argv.slice(2);
const at = args.indexOf('--pages');
const limit = at < 0 ? 40 : Number(args.splice(at, 2)[1]);
const pick = args.indexOf('--paths');
const only = pick < 0 ? null : args.splice(pick, 2)[1].split(',');
if (!args.length) { console.error('Give one or more site addresses'); process.exit(1); }

const { context, close } = await openBrowser();
let total = 0;
try {
  for (const site of args) total += await testSite(new URL(site).origin);
} finally { await close(); }
process.exitCode = total ? 1 : 0;

async function testSite(origin) {
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(`${origin}/`, { waitUntil: 'load' });
  const paths = only ?? await page.evaluate(() => [...new Set(['/', ...[...document.querySelectorAll('header a[href], footer a[href]')]
    .filter((a) => a.origin === location.origin && !/^\/(admin|members|api)\b/.test(a.pathname) && !/\.\w{2,5}$/.test(a.pathname))
    .map((a) => a.pathname)])]);
  const found = new Map(); // problem -> places
  const add = (problem, place) => found.set(problem, [...(found.get(problem) ?? []), place]);
  const tested = paths.slice(0, limit);
  for (const path of tested) {
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const response = await page.goto(origin + path, { waitUntil: 'load' });
      if (response.status() >= 400) { add(`answered ${response.status()}`, path); break; }
      await page.waitForTimeout(800); // live feeds and cards drawn by scripts
      await page.evaluate(axeSource);
      // Left out: the see-through "Proposed" stamp, a decoration (the bar at the top says the same in plain text).
      const violations = await page.evaluate(async () => {
        const { violations: v } = await window.axe.run({ include: [document], exclude: ['.proposed-word'] }, { resultTypes: ['violations'], iframes: false,
          runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] });
        return v.map(({ id, impact, help, nodes }) => ({ id, impact, help, n: nodes.length, first: nodes[0].target.join(' '),
          why: nodes[0].failureSummary.split('\n')[1]?.trim() }));
      });
      for (const v of violations) add(`axe ${v.id} (${v.impact}): ${v.help}`, `${path} ${colorScheme} x${v.n}: ${v.first} | ${v.why}`);
    }
    for (const problem of await keyboard(page)) add(`keyboard: ${problem.what}`, `${path} ${problem.where}`);
  }
  await page.close();
  console.log(`\n${origin}: ${tested.length} of ${paths.length} pages, ${found.size} kinds of problem`);
  for (const [problem, places] of found) {
    console.log(`- ${problem} [${places.length}]`);
    for (const p of places.slice(0, 4)) console.log(`    ${p.slice(0, 330)}`);
  }
  return found.size;
}

async function keyboard(page) {
  const problems = [];
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  let last = null;
  let same = 0;
  for (let i = 0; i < 150; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      let el = document.activeElement;
      if (!el || el === document.body) return null;
      while (el.shadowRoot?.activeElement) el = el.shadowRoot.activeElement; // e.g. the back-to-top button
      window.a11yIds ??= new WeakMap();
      window.a11yNext ??= 0;
      if (!window.a11yIds.has(el)) window.a11yIds.set(el, ++window.a11yNext);
      const box = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      const focused = [css.outlineStyle, css.outlineWidth, css.boxShadow, css.backgroundColor, css.borderColor, css.textDecorationLine].join();
      const outlined = css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0;
      el.blur();
      const plain = getComputedStyle(el);
      const before = [plain.outlineStyle, plain.outlineWidth, plain.boxShadow, plain.backgroundColor, plain.borderColor, plain.textDecorationLine].join();
      el.focus({ preventScroll: true });
      const name = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.innerText || el.getAttribute('aria-label') || el.name || '').trim().slice(0, 40)}"`;
      return { id: window.a11yIds.get(el), name, href: el.getAttribute('href') ?? '', frame: el.tagName === 'IFRAME',
        seen: box.width > 0 && box.height > 0 && css.visibility !== 'hidden' && box.bottom > 0 && box.top < innerHeight,
        marked: outlined || focused !== before };
    });
    if (!stop) { if (i === 0) problems.push({ what: 'nothing takes focus', where: '' }); break; }
    // The search page starts in its search box, on purpose.
    if (i === 0 && !stop.href.startsWith('#') && !page.url().endsWith('/search/')) problems.push({ what: 'the first stop is not a skip link', where: stop.name });
    if (stop.frame) break; // an embedded page (video, form) has its own stops
    same = stop.id === last ? same + 1 : 0;
    if (same > 2) { problems.push({ what: 'Tab gets stuck', where: stop.name }); break; }
    last = stop.id;
    if (!stop.seen) problems.push({ what: 'focus lands on something not visible', where: stop.name });
    else if (!stop.marked) problems.push({ what: 'no focus mark', where: stop.name });
  }
  return problems;
}
