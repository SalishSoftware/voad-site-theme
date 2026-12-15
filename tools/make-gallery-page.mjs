// Writes docs/skins/index.html from the screenshots beside it (tools/skin-gallery.mjs). Run: node tools/make-gallery-page.mjs
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKINS, LEVELS } from './skins.mjs';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'skins');
const WHO = {
  classic: ['Every live state site today.', 'Nothing: the original navy and orange look. A site that sets no skin keeps it.'],
  civic: ['A state VOAD that wants a calm, institutional look.', 'Serif headings, square corners, thin rules, a light hero, slate blue with gold. Quiet and formal.'],
  beacon: ['National VOAD, or a state that wants to stand out in an emergency.', 'Large Atkinson Hyperlegible type (made for low vision), thick rules, a deep hero with a bright band, capital-letter menu and buttons.'],
  neighbor: ['County VOADs, COADs and long-term recovery groups.', 'Rounded shapes, warm paper color, teal and amber, pill buttons and big, friendly type. Simple and light.'],
};
const LV = { state: 'State', regional: 'Regional / local', national: 'National' };
const SHOTS = [['home', 'Home (with a Monitoring banner)'], ['page', 'An inner page'], ['form', 'Forms: ready, sending, not sent, sent, Turnstile, search'], ['calendar', 'Events calendar and news'], ['incidents', 'Incidents with an Exercise'], ['network', 'Banners, capabilities, incidents, partner cards, National note'], ['people', 'Leadership, members, callouts, buttons'], ['members', 'Members-only page'], ['tools', 'Site tools (/admin)'], ['menus', 'Language menu']];
const DARK_SHOTS = [['home', 'Home'], ['page', 'An inner page'], ['form', 'Forms and search'], ['incidents', 'Incidents and weather alerts'], ['members', 'Members only'], ['people', 'Leadership']];
const has = (f) => existsSync(join(dir, f));
const img = (f, alt) => (has(f) ? `<a href="${f}"><img src="${f}" alt="${alt}" loading="lazy"></a>` : '');
let html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>VOAD theme skins</title>
<style>
body{font:16px/1.55 system-ui,"Segoe UI",sans-serif;margin:0;color:#1b2430;background:#f6f7f9}
header,main{max-width:1200px;margin:0 auto;padding:1rem 1.25rem}
h1{margin:.5rem 0}h2{margin:2.5rem 0 .25rem;font-size:1.7rem;border-bottom:3px solid #1d3557;padding-bottom:.25rem}h3{margin:1.5rem 0 .5rem}
.who{margin:.25rem 0 0}.lv{display:flex;gap:.5rem;flex-wrap:wrap;margin:.5rem 0}
details{background:#fff;border:1px solid #c9d1dc;border-radius:6px;margin:.5rem 0;padding:.4rem .9rem}summary{cursor:pointer;font-weight:600;padding:.3rem 0}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:1rem;margin:.75rem 0}
figure{margin:0;background:#fff;border:1px solid #c9d1dc;border-radius:6px;overflow:hidden}figure img{width:100%;max-height:520px;object-fit:cover;object-position:top;display:block}
figcaption{padding:.4rem .7rem;font-size:.9rem;color:#465162}.m{display:flex;gap:1rem;flex-wrap:wrap}.m figure{width:220px}.m img{max-height:420px}
nav a{margin-right:1rem}a{color:#1456a0}
</style></head><body><header><h1>VOAD theme skins</h1>
<p>Four looks for the shared State VOAD theme, each at three levels, shown on Washington's content (the regional and national samples reuse it). Every skin also has a dark mode (shown under each level): it follows the visitor's device and a switch in the header overrides it. Set <code>voad({ skin, level })</code>; see <a href="../skins.md">docs/skins.md</a>. Every skin keeps the site's own logos and state touches. Click a picture for full size; each level's section has desktop (1280 px) pictures and a phone picture.</p>
<nav>${Object.keys(SKINS).map((s) => `<a href="#${s}">${SKINS[s].label}</a>`).join('')}</nav></header><main>`;
for (const s of Object.keys(SKINS)) {
  html += `<h2 id="${s}">${SKINS[s].label} <small>(${s})</small></h2><p class="who"><b>Who it is for:</b> ${WHO[s][0]}</p><p class="who"><b>What it changes:</b> ${WHO[s][1]}</p>`;
  for (const l of Object.keys(LEVELS)) {
    const c = `${s}-${l}`;
    const figs = SHOTS.map(([k, t]) => has(`${c}-${k}.webp`) ? `<figure>${img(`${c}-${k}.webp`, `${SKINS[s].label}, ${LV[l]}: ${t}`)}<figcaption>${t}</figcaption></figure>` : '').join('');
    const mob = ['home', 'form'].map((k) => has(`${c}-${k}-m.webp`) ? `<figure>${img(`${c}-${k}-m.webp`, `${SKINS[s].label}, ${LV[l]}, phone: ${k}`)}<figcaption>Phone: ${k}${k === 'home' ? ' (Activated banner)' : ''}</figcaption></figure>` : '').join('');
    const dark = DARK_SHOTS.map(([k, t]) => has(`${c}-${k}-dark.webp`) ? `<figure>${img(`${c}-${k}-dark.webp`, `${SKINS[s].label}, ${LV[l]}, dark mode: ${t}`)}<figcaption>Dark: ${t}</figcaption></figure>` : '').join('');
    const darkMob = has(`${c}-home-m-dark.webp`) ? `<figure>${img(`${c}-home-m-dark.webp`, `${SKINS[s].label}, ${LV[l]}, dark mode, phone`)}<figcaption>Phone, dark</figcaption></figure>` : '';
    html += `<details${l === 'state' ? ' open' : ''}><summary>${LV[l]} level</summary><div class="shots">${figs}</div><div class="m">${mob}</div>${dark ? `<h3>Dark mode</h3><div class="shots">${dark}</div><div class="m">${darkMob}</div>` : ''}</details>`;
  }
}
html += `</main></body></html>\n`;
writeFileSync(join(dir, 'index.html'), html);
