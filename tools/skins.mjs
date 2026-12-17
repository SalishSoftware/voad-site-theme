// Skins (docs/skins.md): the look of a site is a skin (colors, type, spacing, header, cards, buttons, hero) chosen by
// voad({ skin, level }). Every skin keeps the site's own logos and state touches; none changes the pages' content.
//   classic   the original look (the default; nothing changes for a site that does not ask)
//   civic     calm and formal
//   beacon    bold and high-visibility
//   neighbor  light and friendly, for local groups
// Levels: national (National VOAD orange), state (default), regional (county VOADs, COADs, long-term recovery groups: lighter, simpler).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SKINS = {
  classic: { label: 'Classic', choice: 'navy and orange, the original', blurb: 'The original State VOAD look: navy and orange, Manrope and Montserrat.' },
  civic: { label: 'Civic', choice: 'calm and formal, serif headings', blurb: 'Calm and formal, like a public agency: serif headings, square corners, thin rules, a light hero.' },
  beacon: { label: 'Beacon', choice: 'bold, large type, easiest to read', blurb: 'Bold and easy to see: large Atkinson Hyperlegible type, thick rules, strong color bands.' },
  neighbor: { label: 'Neighbor', choice: 'warm and rounded, for local groups', blurb: 'Light, warm and simple, for county VOADs, COADs and recovery groups: rounded shapes, soft color, big type.' },
};
export const LEVELS = { national: 'National VOAD', state: 'State VOAD', regional: 'Local VOAD' };
const LEVEL_ALIASES = { local: 'regional', county: 'regional', coad: 'regional' };

/** The choices under Site Settings > Design in the editor, as YAML flow text for admin/config.yml. */
export const skinOptions = () => JSON.stringify(Object.entries(SKINS).map(([value, s]) => ({ label: `${s.label}: ${s.choice}`, value })));

/**
 * Which look: the VOAD_SKIN / VOAD_LEVEL environment variables (to try one without editing the site), then the design chosen in
 * the editor (`chosen`: "skin" in src/data/site.json), then voad({ skin }), then classic. The level is set only in code.
 */
export function resolveSkin(o = {}, chosen) {
  const skin = String(process.env.VOAD_SKIN || chosen || o.skin || 'classic').toLowerCase();
  const raw = String(process.env.VOAD_LEVEL || o.level || 'state').toLowerCase();
  const level = LEVEL_ALIASES[raw] ?? raw;
  if (!SKINS[skin]) throw new Error(`voad(): skin "${skin}" is not one of ${Object.keys(SKINS).join(', ')} (Site Settings > Design, or astro.config.mjs)`);
  if (!LEVELS[level]) throw new Error(`voad(): level "${level}" is not one of national, state, regional`);
  // classic at the state level is the original build: no attributes, no extra CSS, no changes to the Site tools pages.
  return { skin, level, active: skin !== 'classic' || level !== 'state' };
}

/** The source of the virtual module "virtual:voad-skin": CSS imports, loaded after site.css and before the site's custom.css. */
export function skinModule(theme, { skin, active }) {
  if (!active) return '';
  const css = (f) => `import ${JSON.stringify(join(theme, 'src/styles/skins', f).replaceAll('\\', '/'))};`;
  return [skin === 'classic' ? '' : css('base.css'), css(`${skin}.css`)].filter(Boolean).join('\n');
}

// Site tools (/admin) and other internal pages: a neutral workspace with a visible band, the accent following skin and level.
const ADMIN = {
  classic: { band: '#2b3442', edge: '#f5a112', radius: '6px', accent: '#0b57b8', soft: '#e8f0fb' },
  civic: { band: '#2b3442', edge: '#c9a227', radius: '4px', accent: '#1456a0', soft: '#e8eef6' },
  beacon: { band: '#0b2a5b', edge: '#ffb000', radius: '4px', accent: '#0a4fb4', soft: '#e1ebfa', caps: true },
  neighbor: { band: '#3a4744', edge: '#f0a64a', radius: '12px', accent: '#17625a', soft: '#e6f2ef' },
};
const ADMIN_LEVEL = {
  national: { band: '#1f2937', edge: '#f58220', accent: '#8a3a00', soft: '#fdeedd' },
  regional: { band: '#4a5565', edge: '#9fb3c8' },
  state: {},
};
export function adminTokens(skin, level) { return { ...ADMIN[skin], ...ADMIN_LEVEL[level] }; }

/** CSS added to /admin/admin.css for a non-default skin. */
export function adminCss(skin, level) {
  const t = adminTokens(skin, level);
  return `/* Skin: ${skin}, ${level} level (docs/skins.md). Internal pages share one neutral workspace look; only the band and accent follow the skin. */
:root:not(#_) { --sk-band-bg: ${t.band}; --sk-band-edge: ${t.edge}; --sk-band-ink: #ffffff; --sk-band-label: "${LEVELS[level]}"; }
@media (prefers-color-scheme: light) { :root:not([data-theme="dark"]):not(#_) { --a-accent: ${t.accent}; --a-accent-text: ${t.accent}; --a-accent-soft: ${t.soft}; } }
:root[data-theme="light"]:not(#_) { --a-accent: ${t.accent}; --a-accent-text: ${t.accent}; --a-accent-soft: ${t.soft}; }
:root:not(#_) .btn, :root:not(#_) .card, :root:not(#_) ul { border-radius: ${t.radius}; }
${t.caps ? ':root:not(#_) .btn { text-transform: uppercase; letter-spacing: .04em; }\n' : ''}`;
}

/** Blocks between "%%SKIN_ONLY%%" and "%%END_SKIN_ONLY%%" lines stay only when a skin or level other than the default is on. */
export function skinBlocks(text, active) {
  return text.replace(/^[^\n]*%%SKIN_ONLY%%[^\n]*\r?\n([\s\S]*?)^[^\n]*%%END_SKIN_ONLY%%[^\n]*\r?\n?/gm, (m, inner) => (active ? inner : ''));
}

/** Selector standing for "the classic look" in dark.css: a site with no skin, or skin classic (styled by site.css's legacy variables). */
export const CLASSIC_SELECTOR = ':not([data-skin="civic"], [data-skin="beacon"], [data-skin="neighbor"])';

/** Dark-mode source for a skin: dark.css plus the skin's own tokens (skins/<skin>.dark.css; classic has none). Every selector
 * starts with :root[data-theme="dark"] (the visitor's saved choice); a second copy starts with :root:not([data-theme="light"])
 * inside prefers-color-scheme: dark, so the device's choice applies when no choice is saved or scripts are blocked. */
export function darkSource(theme, skin) {
  const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
  return (read(join(theme, 'src/styles/dark.css')).replaceAll('@CLASSIC@', CLASSIC_SELECTOR) + read(join(theme, 'src/styles/skins', `${skin}.dark.css`))).replace(/\/\*[\s\S]*?\*\//g, '');
}
export function darkCss(theme, skin) {
  const src = darkSource(theme, skin);
  return `${src}\n@media (prefers-color-scheme: dark) {\n${src.replaceAll(':root[data-theme="dark"]', ':root:not([data-theme="light"])')}\n}\n`;
}
