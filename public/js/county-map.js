// Live marks on the incidents page's county map (src/components/voad/CountyMap.astro): open shelters, uncontained wildfires
// and weather warnings, placed by county and listed as text. live-feeds.js and nws-alerts.js do the reading and announce each
// result with a "voad:live" event, so this file asks no server. A source that couldn't be read says so: it is never "none".

/** A longitude and latitude on the drawing: the same conic conformal projection the build used (proj from county-map.mjs). */
export function place([lon0, phi0, phi1, k, tx, ty], lon, lat) {
  const rad = Math.PI / 180;
  const tany = (y) => Math.tan((Math.PI / 2 + y) / 2);
  const p0 = phi0 * rad, p1 = phi1 * rad;
  const n = p0 === p1 ? Math.sin(p0) : Math.log(Math.cos(p0) / Math.cos(p1)) / Math.log(tany(p1) / tany(p0));
  const f = (Math.cos(p0) * tany(p0) ** n) / n;
  const x = (((((lon - lon0 + 180) % 360) + 360) % 360) - 180) * rad;
  const r = f / tany(lat * rad) ** n;
  return [tx + k * r * Math.sin(n * x), ty - k * (f - r * Math.cos(n * x))];
}

const WORDS = { shelters: 'Open shelters', wildfires: 'Uncontained wildfires', warnings: 'Weather warnings' };
const SHAPES = {
  shelters: ['rect', { class: 'cm-mark shelter', x: -10, y: -10, width: 20, height: 20 }, 'S', 5],
  wildfires: ['path', { class: 'cm-mark fire', d: 'M0,-13 L13,10 L-13,10 Z' }, 'F', 7],
  warnings: ['path', { class: 'cm-mark warning', d: 'M0,-13 L13,0 L0,13 L-13,0 Z' }, '!', 5],
};

/** "Klickitat County (2), Yakima County" */
const tally = (names) => [...names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map())]
  .sort((a, b) => a[0].localeCompare(b[0])).map(([n, c]) => (c > 1 ? `${n} (${c})` : n)).join(', ');

/**
 * One source's text. `rows`: [{ counties: [names], label }], one per shelter, fire or warning; a row with no county
 * could not be placed.
 */
export function sentence(source, rows) {
  const what = WORDS[source];
  if (!rows.length) return `${what}: none listed right now.`;
  const placed = rows.filter((x) => x.counties.length);
  const lost = rows.length - placed.length;
  const text = source === 'warnings'
    ? [...new Set(placed.map((x) => x.label))].map((e) => `${e} in ${[...new Set(placed.filter((x) => x.label === e).flatMap((x) => x.counties))].sort().join(', ')}`).join('; ')
    : tally(placed.flatMap((x) => x.counties));
  const rest = lost ? ` ${lost} ${placed.length ? 'more ' : ''}could not be placed by county; see the list below.` : '';
  return `${what}:${text ? ` ${text}.` : ''}${rest}`;
}

const figure = typeof document === 'undefined' ? null : document.querySelector('.cm-figure[data-live]');
if (figure) {
  const svg = figure.querySelector('svg'), layer = svg.querySelector('.cm-marks');
  const paths = [...svg.querySelectorAll('.cm-county')];
  const byFips = new Map(paths.map((p) => [p.dataset.fips, p]));
  const proj = figure.dataset.proj.split(',').map(Number);
  const state = figure.dataset.stateFips;
  const marks = {}; // source -> Map(county path -> count)
  const good = {}; // source -> { text, at }
  const make = (tag, attrs) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };

  // The counties of a row: its Census codes if the feed gives them, else the county its point falls in.
  function countiesFor(row) {
    if (row.fips) return row.fips.filter((f) => f.startsWith(state)).map((f) => byFips.get(f)).filter(Boolean);
    if (!Number.isFinite(row.lon) || !Number.isFinite(row.lat) || (!row.lon && !row.lat)) return [];
    const [x, y] = place(proj, row.lon, row.lat);
    const at = Object.assign(svg.createSVGPoint(), { x, y });
    const hit = paths.find((p) => p.isPointInFill(at));
    return hit ? [hit] : [];
  }

  function draw() {
    layer.replaceChildren();
    for (const county of paths) {
      const here = Object.keys(SHAPES).filter((s) => marks[s]?.get(county));
      here.forEach((s, i) => {
        const [tag, attrs, letter, baseline] = SHAPES[s];
        const g = make('g', { transform: `translate(${Number(county.dataset.x) + (i - (here.length - 1) / 2) * 25},${Number(county.dataset.y) + 8})` });
        const text = make('text', { y: baseline });
        const n = marks[s].get(county);
        // Shelters and fires show how many when there is more than one; warnings are listed by name beside the map.
        text.textContent = n > 1 && s !== 'warnings' ? String(n) : letter;
        g.append(make(tag, attrs), text);
        layer.append(g);
      });
    }
  }

  document.addEventListener('voad:live', ({ detail: d }) => {
    const line = figure.parentElement.querySelector(`[data-source="${d.source}"]`);
    if (!line) return;
    if (!d.ok) {
      // Earlier marks stay, dated; with none, say plainly that nothing is known.
      line.textContent = good[d.source]
        ? `${good[d.source].text} Could not be refreshed just now; this is from ${good[d.source].at}.`
        : `${WORDS[d.source]}: could not be read, so none are drawn. That does not mean there are none.`;
      return;
    }
    const rows = d.rows.map((row) => {
      const found = countiesFor(row);
      return { label: row.label, found, counties: found.map((p) => p.dataset.name) };
    });
    marks[d.source] = new Map();
    for (const p of rows.flatMap((x) => x.found)) marks[d.source].set(p, (marks[d.source].get(p) ?? 0) + 1);
    const at = new Date().toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    good[d.source] = { text: sentence(d.source, rows) + (d.more ? ' The source has more than are shown here.' : ''), at };
    line.textContent = good[d.source].text;
    draw();
  });
}
