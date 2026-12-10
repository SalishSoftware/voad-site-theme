// State touches for the Site tools pages: the flag at the left of the menu bar, the state bird (with
// its song) and flower at the top of /admin/, a band at its foot (motto, facts, small county map), and a county map
// at /admin/docs/state-map/. Everything is drawn here at build time from data/flair.json; the
// interactions (play the song, highlight a county, spin the logo) are in static/admin/flair.js.
// Copied from ncvoad/tools/flair.mjs and made general: flair.unit ("parish" for Louisiana, "borough" for Alaska),
// flair.mottoLang (default Latin), optional mottoMeaning, optional bird.song (bird.quiet / bird.songWord), flair.flag.
// No inline style attributes anywhere: the admin pages' CSP is style-src 'self'.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { geoConicConformal, geoPath, geoCentroid, geoBounds } from "d3-geo";
import { feature, mesh } from "topojson-client";

const require = createRequire(import.meta.url);
const unit = (f) => f.unit || "county";
const units = (f) => ({ parish: "parishes", borough: "boroughs" })[unit(f)] || "counties";
const Unit = (f) => unit(f)[0].toUpperCase() + unit(f).slice(1);
export const flagSrc = (f) => f.flag || "/admin/flair/flag.svg";
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---- the map ------------------------------------------------------------------------------------
// U.S. Census county and state boundaries (us-atlas, 1:10m), in a Lambert conformal conic projection
// fitted to the state, like the state plane maps surveyors use.
function geography(fips) {
  const us = JSON.parse(readFileSync(require.resolve("us-atlas/counties-10m.json"), "utf8"));
  const counties = feature(us, us.objects.counties).features.filter((f) => String(f.id).startsWith(fips));
  const state = feature(us, us.objects.states).features.find((f) => String(f.id) === fips);
  const inner = mesh(us, us.objects.counties, (a, b) => a !== b && String(a.id).startsWith(fips) && String(b.id).startsWith(fips));
  return { counties, state, inner };
}

export function stateMap(flair, { width, height, large }) {
  const { counties, state, inner } = geography(flair.fips);
  const [lon] = geoCentroid(state);
  const [[, lat0], [, lat1]] = geoBounds(state);
  const span = lat1 - lat0;
  const projection = geoConicConformal().rotate([-lon, 0]).parallels([lat0 + span / 6, lat1 - span / 6]).fitExtent([[8, 8], [width - 8, height - 8]], state);
  const path = geoPath(projection);
  const r = (n) => Math.round(n * 10) / 10;
  const countyPaths = counties
    .sort((a, b) => a.properties.name.localeCompare(b.properties.name))
    .map((f) => `<path class="county" d="${path(f)}" data-name="${esc(f.properties.name)}"><title>${esc(f.properties.name)} ${Unit(flair)}</title></path>`)
    .join("");
  const cities = (large ? flair.cities : flair.cities.filter((c) => c.capital)).map((c) => {
    const [x, y] = projection([c.lon, c.lat]);
    const off = { n: [0, -9, "middle"], s: [0, 17, "middle"], e: [8, 4, "start"], w: [-8, 4, "end"] }[c.label || "e"];
    const mark = c.capital
      ? `<path class="capital" d="${star(x, y, large ? 7 : 9)}"/>`
      : `<circle class="city" cx="${r(x)}" cy="${r(y)}" r="3.5"/>`;
    const label = large ? `<text class="city-name${c.capital ? " cap" : ""}" x="${r(x + off[0])}" y="${r(y + off[1])}" text-anchor="${off[2]}">${esc(c.name)}</text>` : "";
    return mark + label;
  }).join("");
  return `<svg class="state-map${large ? " large" : ""}" data-unit="${Unit(flair)}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="map-title-${large ? "l" : "s"}">
  <title id="map-title-${large ? "l" : "s"}">Map of ${esc(flair.state)}'s ${counties.length} ${units(flair)}${large ? " and major cities" : ""}</title>
  <g class="counties">${countyPaths}</g>
  <path class="county-lines" d="${path(inner)}"/>
  <path class="state-line" d="${path(state)}"/>
  ${cities}
</svg>`;
}

function star(cx, cy, R) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2, rr = i % 2 ? R * 0.45 : R;
    pts.push(`${Math.round((cx + rr * Math.cos(a)) * 10) / 10},${Math.round((cy + rr * Math.sin(a)) * 10) / 10}`);
  }
  return `M${pts.join("L")}Z`;
}

// ---- state bird and flower: big round photos at the top of Site tools -------------------------------
// The words live in a popover that shows on hover or keyboard focus. Tapping the bird plays its song.
export function flairSymbols(flair) {
  const pop = (id, name, line) => `<span class="pop" id="${id}" role="tooltip"><b>${esc(name)}</b>${esc(line)}</span>`;
  const { bird, flower } = flair;
  return `<div class="symbols">
    <button type="button" class="symbol bird"${bird.song ? ` data-song="${esc(bird.song)}"` : ""} aria-label="${esc(bird.name)}, state bird${bird.song ? `: play its ${esc(bird.songWord || "song")}` : ""}" aria-describedby="pop-bird">
      <span class="clip"><img src="${esc(bird.photo)}" alt="" width="160" height="160"></span>
      ${bird.song ? `<span class="notes" aria-hidden="true"><i>♪</i><i>♫</i><i>♪</i></span>` : ""}
      ${pop("pop-bird", bird.name, bird.song ? `State bird. Tap to hear its ${bird.songWord || "song"}.` : `State bird. ${bird.quiet || ""}`.trim())}
    </button>
    <button type="button" class="symbol flower" aria-label="${esc(flower.name)}, state flower" aria-describedby="pop-flower">
      <span class="clip"><img src="${esc(flower.photo)}" alt="" width="160" height="160"></span>
      ${pop("pop-flower", flower.name, "State flower")}
    </button>
  </div>`;
}

// ---- the band at the foot of Site tools: one compact card ------------------------------------------
const mapLinks = (flair) => (flair.maps || []).map((m) => `<li><a href="${esc(m.url)}" rel="noopener"><b>${esc(m.name)}</b><span>${esc(m.about)}</span></a></li>`).join("");

export function flairBand(flair) {
  const map = stateMap(flair, { width: 360, height: 150, large: false });
  const facts = [["Nickname", flair.nickname], ...flair.facts];
  const counties = flair.facts.find(([k]) => k === "Counties" || k === "Parishes" || k === "Boroughs")?.[1] ?? "";
  return `
  <section class="flair st-${esc(String(flair.abbr || "").toLowerCase())}" aria-label="${esc(flair.state)}">
    <div class="flair-card">
      <blockquote class="motto"><p lang="${esc(flair.mottoLang || "la")}">${esc(flair.motto)}</p><footer>${flair.mottoMeaning ? `“${esc(flair.mottoMeaning)}”<br>` : ""}${esc(flair.state)}'s motto</footer></blockquote>
      <dl class="state-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      <div class="flair-maps">
        <a class="mini-map" href="/admin/docs/state-map/" title="Map of all ${esc(counties)} ${units(flair)}">${map}</a>
        <p><a href="/admin/docs/state-map/">${Unit(flair)} map</a> · interactive: ${(flair.maps || []).map((m) => `<a href="${esc(m.url)}" rel="noopener">${esc(m.short || m.name)}</a>`).join(" · ")}</p>
      </div>
    </div>
    <p class="credits">${flair.credits.map((c) => esc(c).replace(/\((https:[^)\s]+)\)/g, '(<a href="$1" rel="noopener">license</a>)')).join(" ")}</p>
  </section>`;
}

// ---- the full-page map ------------------------------------------------------------------------------
export function mapPageBody(flair) {
  return `
  <p class="map-readout" aria-live="polite">Point at a ${unit(flair)} to see its name.</p>
  <div class="map-frame">${stateMap(flair, { width: 1000, height: 440, large: true })}</div>
  <h2 class="map-more">Interactive maps of ${esc(flair.state)}</h2>
  <p class="quiet">Zoom in on terrain, aerial photos, flood zones and more.</p>
  <ul class="links">${mapLinks(flair)}</ul>
  <p class="quiet">The star marks ${esc(flair.facts.find(([k]) => k === "Capital")?.[1] ?? "the capital")}, the state capital. ${esc(flair.credits.find((c) => c.startsWith("County map")) ?? "")}</p>`;
}

// ---- applying it to a built Astro site (called by index.mjs after the build) -------------------------
// The site's src/data/flair.json drives it; pictures and the song live in the site's public/admin/flair/
// (flag.png or flag.svg, bird.jpg, flower.jpg, song.mp3). Without flair.json nothing changes.
import { existsSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";

const htmlFiles = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? htmlFiles(join(dir, d.name)) : d.name.endsWith(".html") ? [join(dir, d.name)] : []));

export function applyFlair({ root, out, siteName }) {
  const file = join(root, "src", "data", "flair.json");
  if (!existsSync(file)) return null;
  const flair = JSON.parse(readFileSync(file, "utf8"));
  flair.flag = flair.flag || (existsSync(join(root, "public", "admin", "flair", "flag.png")) ? "/admin/flair/flag.png" : "/admin/flair/flag.svg");
  const head = `<meta name="voad-flag" content="${esc(flair.flag)}" data-state="${esc(flair.state)}">\n<link rel="stylesheet" href="/admin/flair.css">\n<script src="/admin/flair.js" defer></script>\n</head>`;
  const motto = `<span class="footer-flair"><i lang="${esc(flair.mottoLang || "la")}">${esc(flair.motto)}</i></span>`;

  // The map page, in the Site tools frame (admin.css).
  const mapDest = join(out, "admin", "docs", "state-map", "index.html");
  mkdirSync(dirname(mapDest), { recursive: true });
  writeFileSync(mapDest, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Map of ${esc(flair.state)} · ${esc(siteName)}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script src="/admin/nav.js" defer></script>
<link rel="stylesheet" href="/admin/admin.css">
</head>
<body>
<main>
  <header class="sf-head">
    <p class="coord">${esc(siteName)} &nbsp;·&nbsp; Map</p>
    <h1>Map of ${esc(flair.state)}</h1>
    <div class="scale" role="presentation"></div>
  </header>
  <p class="sub">All of ${esc(flair.state)}'s ${units(flair)} and its major cities.</p>
${mapPageBody(flair)}
  <footer><a href="/">Back to the site</a><a href="/admin/">Site tools</a></footer>
</main>
</body>
</html>
`);

  let pages = 0;
  for (const f of htmlFiles(join(out, "admin"))) {
    if (f.includes(`${join("admin", "edit")}`)) continue; // the editor has its own frame
    let html = readFileSync(f, "utf8");
    if (!html.includes("</head>") || html.includes('name="voad-flag"')) continue;
    html = html.replace("</head>", head);
    if (f === join(out, "admin", "index.html")) {
      // Title and intro on the left, bird and flower beside them on the right (wraps below on narrow screens).
      html = html.replace(/  <header class="sf-head">[\s\S]*?<\/header>\s*<p class="sub">[\s\S]*?<\/p>/, (m) => `  <div class="top-row">\n  <div class="top-text">\n${m}\n  </div>\n  ${flairSymbols(flair)}\n  </div>`);
      html = html.replace(/\n  <footer>/, `\n${flairBand(flair)}\n  <footer>`);
    }
    // The page footer (two-space indent), not the motto quote's own <footer> in the band.
    html = html.replace(/(\n  <footer>[\s\S]*?)(<\/footer>)/, (m, a, b) => (a.includes("footer-flair") ? m : a + motto + b));
    writeFileSync(f, html);
    pages++;
  }
  return { state: flair.state, pages };
}
