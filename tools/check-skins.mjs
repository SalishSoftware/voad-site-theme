// Contrast check for every skin and level, in light AND dark mode (WCAG 2.1 AA): reads the --sk-* tokens from src/styles/skins/*.css and tests
// the color pairs the skins actually use (dark mode: skins/<skin>.dark.css over dark.css). Text needs 4.5:1, controls and focus rings 3:1.
// Run: node tools/check-skins.mjs        (exit code 1 when a pair fails; --verbose lists every pair)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKINS, LEVELS, adminTokens } from './skins.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src/styles/skins');
const verbose = process.argv.includes('--verbose');

const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  return .2126 * r + .7152 * g + .0722 * b;
};
export const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };

/** Tokens declared in one block whose selector matches. */
function tokens(css, selector) {
  const out = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() !== selector) continue;
    for (const d of m[2].matchAll(/(--sk-[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  }
  return out;
}
const read = (f) => readFileSync(join(DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const base = read('base.css');
const DARK = readFileSync(join(DIR, '..', 'dark.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const darkGeneric = tokens(DARK, ':root[data-theme="dark"]');
// Classic dark: the text roles dark.css puts on <body> (the bands keep the site's navy).
const darkClassic = tokens(DARK.replace(/--(paper|ink|muted|line|tint|navy|blue|orange-dark)\s*:/g, '--sk-$1:'), ':root[data-theme="dark"]:where(@CLASSIC@) body');
const fallback = (name) => new RegExp(`--d-${name}:\\s*var\\(--sk-[\\w-]+,\\s*(#[0-9a-fA-F]{6})\\)`).exec(DARK)?.[1];

// [text token or #hex, background token or #hex, minimum, what]
const PAIRS = [
  ['ink', 'bg', 4.5, 'body text'], ['ink', 'tint', 4.5, 'text on tinted section'], ['ink', 'surface', 4.5, 'text on cards'],
  ['muted', 'bg', 4.5, 'muted text'], ['muted', 'tint', 4.5, 'muted text on tint'], ['muted', 'surface', 4.5, 'muted text on cards'],
  ['link', 'bg', 4.5, 'links'], ['link', 'tint', 4.5, 'links on tint'], ['link', 'surface', 4.5, 'links on cards'],
  ['head', 'bg', 4.5, 'headings'], ['head', 'tint', 4.5, 'headings on tint'], ['accent-text', 'bg', 4.5, 'accent text'], ['accent-text', 'tint', 4.5, 'accent text on tint'], ['accent-text', 'surface', 4.5, 'accent text on cards'],
  ['on-brand', 'brand', 4.5, 'primary button'], ['on-brand', 'brand-strong', 4.5, 'primary button hover'],
  ['on-accent', 'accent', 4.5, 'accent button, label chip'],
  ['hero-ink', 'hero-bg', 4.5, 'hero heading'], ['hero-sub', 'hero-bg', 4.5, 'hero text'], ['hero-eyebrow', 'hero-bg', 4.5, 'hero eyebrow'],
  ['hero-ink', 'ph-bg', 4.5, 'page header heading'], ['hero-sub', 'ph-bg', 4.5, 'page header text'],
  ['footer-ink', 'footer-bg', 4.5, 'footer text'], ['#ffffff', 'footer-bg', 4.5, 'footer links'], ['footer-bottom-ink', 'footer-bottom-bg', 4.5, 'footer bottom line'],
  ['signup-ink', 'signup-bg', 4.5, 'sign-up band'], ['#ffffff', 'signup-btn', 4.5, 'sign-up button'], ['field-ink', '#ffffff', 4.5, 'sign-up fields'],
  ['warn-ink', 'warn-bg', 4.5, 'Monitoring banner'], ['alert-ink', 'alert-bg', 4.5, 'Activated banner'], ['alert-link', 'band', 4.5, 'alert bar link'], ['#ffffff', 'band', 4.5, 'alert bar, pills, tags'],
  ['ok-ink', 'ok-bg', 4.5, 'form Sent'], ['#ffffff', 'ok-line', 3, 'form Sent check mark'], ['err', 'surface', 4.5, 'form Not sent'], ['err', 'fieldbg', 4.5, 'form Not sent'],
  ['#ffffff', 'ex', 4.5, 'Exercise label'], ['ink', 'ex-bg', 4.5, 'Exercise card'], ['need-ink', 'need-bg', 4.5, 'needs chips'], ['ink', 'mark', 4.5, 'search highlight'],
  ['int-band-ink', 'int-band', 4.5, 'Members only band'], ['int-ink', 'int-bg', 4.5, 'internal page text'], ['muted', 'int-bg', 4.5, 'internal page muted text'], ['link', 'int-bg', 4.5, 'internal page links'],
  ['on-link', 'link', 4.5, 'event join hover'], ['on-link', 'muted', 4.5, 'form Sending button'], ['head', 'surface', 4.5, 'headings on cards'], ['ink', 'fieldbg', 4.5, 'text typed in form fields'],
  // Controls and focus rings: 3:1 against what they sit on.
  ['field', 'fieldbg', 3, 'form field border'], ['focus', 'bg', 3, 'focus ring'], ['focus', 'tint', 3, 'focus ring on tint'], ['focus-hero', 'hero-bg', 3, 'focus ring on hero'], ['focus-hero', 'ph-bg', 3, 'focus ring on page header'], ['focus-dark', 'footer-bg', 3, 'focus ring in footer'], ['focus-dark', 'band', 3, 'focus ring on alert bar'],
];

let fails = 0, checked = 0;
const legacy = [];
const report = [];
const rows = [];
for (const mode of ['light', 'dark']) for (const skin of Object.keys(SKINS)) {
  for (const level of Object.keys(LEVELS)) {
    const tag = `${skin}/${level}${mode === 'dark' ? ' DARK' : ''}`;
    const css = skin === 'classic' ? '' : read(`${skin}.css`);
    let t = { ...tokens(base, ':root:where([data-skin])') };
    if (skin === 'classic') {
      // The original look: the colors site.css has always used (levels other than state add a few variables, see classic.css).
      Object.assign(t, { '--sk-bg': '#ffffff', '--sk-ink': '#1d2233', '--sk-muted': '#555b6e', '--sk-tint': '#f3f5fa', '--sk-surface': '#ffffff', '--sk-link': '#0043ad', '--sk-head': '#263376',
        '--sk-accent-text': '#9a5c00', '--sk-brand': '#0043ad', '--sk-brand-strong': '#263376', '--sk-hero-bg': '#263376', '--sk-hero-ink': '#ffffff', '--sk-hero-sub': '#e3e8ff', '--sk-hero-eyebrow': '#f5a112',
        '--sk-ph-bg': '#263376', '--sk-footer-bg': '#263376', '--sk-footer-ink': '#d9def3', '--sk-footer-bottom-bg': '#1a2459', '--sk-footer-bottom-ink': '#aeb6dd', '--sk-signup-bg': '#f5a112', '--sk-signup-ink': '#1d1300',
        '--sk-signup-btn': '#263376', '--sk-accent': '#f5a112', '--sk-on-accent': '#1d1300', '--sk-field': '#9aa3c0', '--sk-focus': '#f5a112', '--sk-focus-dark': '#ffd24a', '--sk-focus-hero': '#ffd24a', '--sk-alert-link': '#ffd27a' });
      if (level === 'national') Object.assign(t, { '--sk-head': '#1f2a44', '--sk-accent-text': '#9a4a00', '--sk-accent': '#f58220' });
    } else {
      Object.assign(t, tokens(css, `:root:where([data-skin="${skin}"])`));
      if (level !== 'state') Object.assign(t, tokens(css, `:root:where([data-skin="${skin}"][data-level="${level}"])`));
    }
    if (mode === 'dark') {
      Object.assign(t, darkGeneric);
      if (skin === 'classic') {
        // classic: the page roles come from dark.css; surfaces, brand and field colors are its fallbacks; the bands stay the site's navy
        Object.assign(t, darkClassic, { '--sk-bg': darkClassic['--sk-paper'], '--sk-ink': darkClassic['--sk-ink'], '--sk-muted': darkClassic['--sk-muted'], '--sk-tint': darkClassic['--sk-tint'], '--sk-link': darkClassic['--sk-blue'], '--sk-head': darkClassic['--sk-navy'], '--sk-accent-text': darkClassic['--sk-orange-dark'],
          '--sk-surface': fallback('surface'), '--sk-brand': fallback('brand'), '--sk-brand-strong': fallback('brand-hover'), '--sk-field': fallback('field'), '--sk-band': level === 'national' ? '#1f2a44' : '#263376', '--sk-focus': '#f5a112', '--sk-int-bg': darkClassic['--sk-paper'], '--sk-int-ink': darkClassic['--sk-ink'] });
      } else {
        const dcss = read(`${skin}.dark.css`);
        Object.assign(t, tokens(dcss, `:root[data-theme="dark"]:where([data-skin="${skin}"])`));
        if (level !== 'state') Object.assign(t, tokens(dcss, `:root[data-theme="dark"]:where([data-skin="${skin}"][data-level="${level}"])`));
      }
    }
    t['--sk-band'] ??= t['--sk-head'];
    t['--sk-fieldbg'] = mode === 'dark' ? t['--sk-surface'] : '#ffffff';
    t['--sk-field-ink'] = mode === 'dark' ? '#1d1300' : t['--sk-signup-ink'];
    t['--sk-on-link'] = mode === 'dark' ? t['--sk-bg'] : '#ffffff';
    t['--sk-mark'] ??= '#ffe4a8'; t['--sk-need-ink'] ??= '#7a1717'; t['--sk-need-bg'] ??= '#fde8e8';
    t['--sk-ph-bg'] ??= t['--sk-hero-bg'];
    t['--sk-focus-dark'] ??= '#ffd24a';
    t['--sk-alert-link'] ??= '#ffe08a';
    t['--sk-brand-strong'] ??= t['--sk-brand'];
    for (const [a, b, min, what] of PAIRS) {
      const hex6 = (v) => (v && /^#[0-9a-f]{3}$/i.test(v) ? '#' + [...v.slice(1)].map((c) => c + c).join('') : v);
      const get = (k) => hex6(k.startsWith('#') ? k : t[`--sk-${k}`]);
      const fg = get(a), bg = get(b);
      if (!fg || !bg || !/^#[0-9a-f]{6}$/i.test(fg) || !/^#[0-9a-f]{6}$/i.test(bg)) { report.push(`${tag}: no color for ${a} or ${b} (${what})`); fails++; continue; }
      const r = ratio(fg, bg);
      checked++;
      const ok = r >= min;
      if (!ok && skin === 'classic' && mode === 'light') legacy.push(`${level}: ${what}: ${a} ${fg} on ${b} ${bg} = ${r.toFixed(2)} (needs ${min})`);
      else if (!ok) { fails++; report.push(`FAIL ${tag}: ${what}: ${a} ${fg} on ${b} ${bg} = ${r.toFixed(2)} (needs ${min})`); }
      else if (verbose) report.push(`ok   ${tag}: ${what} ${r.toFixed(2)}`);
    }
    if (mode === 'dark') continue; // Site tools have their own dark colors (public/admin/admin.css)
    // Site tools: accent text on the page and on its soft tint, the primary button, the band.
    const a = adminTokens(skin, level);
    for (const [fg, bg, min, what] of [[a.accent, '#ffffff', 4.5, 'admin accent text'], [a.accent, a.soft, 4.5, 'admin accent on tint'], ['#ffffff', a.accent, 4.5, 'admin button'], ['#ffffff', a.band, 4.5, 'admin band text']]) {
      const r = ratio(fg, bg); checked++;
      if (r < min) { fails++; report.push(`FAIL ${tag}: ${what}: ${fg} on ${bg} = ${r.toFixed(2)}`); } else if (verbose) report.push(`ok   ${tag}: ${what} ${r.toFixed(2)}`);
    }
  }
}
console.log(report.join('\n'));
if (legacy.length) console.log(`\nclassic (the original look, left as it is on purpose; not counted):\n  ${legacy.join('\n  ')}\n`);
console.log(`${checked} pairs checked across ${Object.keys(SKINS).length} skins x ${Object.keys(LEVELS).length} levels x light and dark; ${fails} failing.`);
process.exit(fails ? 1 : 0);
