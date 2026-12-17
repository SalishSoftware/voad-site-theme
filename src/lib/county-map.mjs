// The incident county map (ROADMAP 3.21): our own SVG, drawn at build time from the Census boundaries in us-atlas.
// No tiles, no keys. The map is drawn from Lists > Incidents and always sits beside a text list of the same facts.
import { geoBounds, geoCentroid, geoConicConformal, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import atlas from 'us-atlas/counties-10m.json' with { type: 'json' };
import usAlbers from 'us-atlas/states-albers-10m.json' with { type: 'json' };
import { countiesOf } from './red-cross.mjs';

/** Census state codes. */
export const STATE_FIPS = {
  AL: '01', AK: '02', AZ: '04', AR: '05', CA: '06', CO: '08', CT: '09', DE: '10', DC: '11', FL: '12', GA: '13', HI: '15', ID: '16',
  IL: '17', IN: '18', IA: '19', KS: '20', KY: '21', LA: '22', ME: '23', MD: '24', MA: '25', MI: '26', MN: '27', MS: '28', MO: '29',
  MT: '30', NE: '31', NV: '32', NH: '33', NJ: '34', NM: '35', NY: '36', NC: '37', ND: '38', OH: '39', OK: '40', OR: '41', PA: '42',
  RI: '44', SC: '45', SD: '46', TN: '47', TX: '48', UT: '49', VT: '50', VA: '51', WA: '53', WV: '54', WI: '55', WY: '56',
  AS: '60', GU: '66', MP: '69', PR: '72', VI: '78',
};

// Counties newer than the map's boundaries (Alaska split Valdez-Cordova in 2019). They are named in the text list, not drawn:
// shading the old, larger area would overstate where the incident is.
const NOT_ON_MAP = { AK: ['Chugach Census Area', 'Copper River Census Area'] };
// Where a county and an independent city can share a name; the Census numbers cities from 500.
const CITY_STATES = new Set(['MD', 'MO', 'NV', 'VA']);
// The editor offers these territories as one entry: it means every part of them.
const WHOLE = { AS: 'American Samoa', PR: 'Puerto Rico', GU: 'Guam', DC: 'District of Columbia' };

const norm = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\bsaint\b/g, 'st').replace(/[^a-z0-9]/g, '');
const SUFFIX = /\s+(City and Borough|Borough|Census Area|Municipality|Municipio|Parish|County)$/i;

const byState = new Map();
function countiesIn(fips) {
  if (!byState.has(fips)) byState.set(fips, feature(atlas, { type: 'GeometryCollection', geometries: atlas.objects.counties.geometries.filter((g) => String(g.id).startsWith(fips)) }).features);
  return byState.get(fips);
}

/** Can this state or territory be drawn? */
export const drawable = (state) => Boolean(STATE_FIPS[state] && countiesIn(STATE_FIPS[state]).length);

/** The county codes for one county name of a state: [] for a known county the map can't draw, null for a name we don't know. */
export function countyFips(state, name) {
  const fips = STATE_FIPS[state];
  if (!fips) return null;
  if (NOT_ON_MAP[state]?.includes(name)) return [];
  const all = countiesIn(fips);
  if (WHOLE[state] === name) return all.map((f) => String(f.id));
  const city = CITY_STATES.has(state) && / City$/.test(name);
  const fits = (f) => !CITY_STATES.has(state) || (Number(String(f.id).slice(2)) >= 500) === city;
  let found = all.filter((f) => norm(f.properties.name) === norm(String(name).replace(city ? / City$/ : SUFFIX, '')) && fits(f));
  if (!found.length) found = all.filter((f) => norm(f.properties.name) === norm(name));
  return found.length === 1 ? [String(found[0].id)] : null;
}

/** Incident county names the map doesn't know, as messages. The build stops on any (index.mjs). */
export function unknownCounties(state, incidents) {
  if (!drawable(state)) return [];
  return (incidents ?? []).flatMap((i) => (i?.counties ?? []).filter((c) => countyFips(state, c) === null)
    .map((c) => `"${c}" (incident "${i.name}") is not a county of ${state}`));
}

const r = (n) => Math.round(n * 10) / 10;

/**
 * Everything the SVG needs, or null when the state can't be drawn. `incidents` are the open ones, in list order; a county
 * carries their numbers (1, 2...). Closed incidents are never shaded. `proj` lets public/js/county-map.js place a longitude
 * and latitude on the drawing.
 */
export function countyMap(state, incidents = []) {
  if (!drawable(state)) return null;
  const fips = STATE_FIPS[state];
  const features = countiesIn(fips);
  const whole = { type: 'FeatureCollection', features };
  const [lon] = geoCentroid(whole);
  const [[, lat0], [, lat1]] = geoBounds(whole);
  const span = lat1 - lat0;
  const parallels = [lat0 + span / 6, lat1 - span / 6];
  const projection = geoConicConformal().rotate([-lon, 0]).parallels(parallels).fitExtent([[0, 0], [600, 520]], whole);
  const path = geoPath(projection).digits(1);
  const [[x0, y0], [x1, y1]] = path.bounds(whole);

  const names = new Map();
  for (const n of countiesOf(state)) { const f = countyFips(state, n); if (f?.length === 1) names.set(f[0], n); }
  const hits = new Map();
  const notDrawn = new Set();
  incidents.forEach((i, at) => {
    if (i.status === 'closed') return;
    for (const name of i.counties ?? []) {
      const found = countyFips(state, name);
      if (found === null) throw new Error(`"${name}" (incident "${i.name}") is not a county of ${state}`);
      if (!found.length) notDrawn.add(name);
      for (const f of found) {
        const h = hits.get(f) ?? hits.set(f, []).get(f);
        if (!h.some((x) => x.n === at + 1)) h.push({ n: at + 1, name: i.name, exercise: i.exercise === true });
      }
    }
  });

  const counties = features.map((f) => {
    const id = String(f.id);
    const h = hits.get(id) ?? [];
    const name = names.get(id) ?? f.properties.name;
    const [cx, cy] = path.centroid(f);
    return {
      fips: id, name, d: path(f), cx: r(cx), cy: r(cy),
      real: h.some((x) => !x.exercise), exercise: h.some((x) => x.exercise), nums: h.map((x) => x.n),
      title: h.length ? `${name}: ${h.map((x) => (x.exercise ? `EXERCISE: ${x.name}` : x.name)).join('; ')}` : name,
    };
  });

  // What the browser needs to repeat the projection: scale and offset, solved from one point on the central meridian.
  const k = projection.scale();
  const mid = (lat0 + lat1) / 2;
  const at = projection([lon, mid]);
  const rad = Math.PI / 180;
  const [p0, p1] = parallels.map((p) => p * rad);
  const tany = (y) => Math.tan((Math.PI / 2 + y) / 2);
  const n = p0 === p1 ? Math.sin(p0) : Math.log(Math.cos(p0) / Math.cos(p1)) / Math.log(tany(p1) / tany(p0));
  const c = (Math.cos(p0) * tany(p0) ** n) / n;
  const rawY = c - c / tany(mid * rad) ** n;
  const proj = [lon, parallels[0], parallels[1], k, at[0], at[1] + k * rawY].map((v) => Math.round(v * 1e6) / 1e6);
  return {
    viewBox: [r(x0 - 6), r(y0 - 6), r(x1 - x0 + 12), r(y1 - y0 + 12)].join(' '),
    stateFips: fips, proj, counties, notDrawn: [...notDrawn],
  };
}

/** A path with whole-number points and no repeats: the states map is drawn small, and this halves the page's weight. */
function coarse(d) {
  return d.replace(/-?\d+(\.\d+)?/g, (v) => Math.round(v)).replace(/(L-?\d+,-?\d+)(?:\1(?!\d))+/g, '$1');
}

let states;
/** The states map for National's network view (public/js/network.js colors it): the 50 states and DC; territories are list only. */
export function usStates() {
  const abbr = Object.fromEntries(Object.entries(STATE_FIPS).map(([a, f]) => [f, a]));
  const path = geoPath();
  return (states ??= feature(usAlbers, usAlbers.objects.states).features
    .filter((f) => abbr[String(f.id)])
    .map((f) => {
      const [cx, cy] = path.centroid(f);
      return { abbr: abbr[String(f.id)], name: f.properties.name, d: coarse(path(f)), cx: Math.round(cx), cy: Math.round(cy) };
    }));
}
