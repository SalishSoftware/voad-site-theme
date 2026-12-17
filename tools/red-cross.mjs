// Writes src/data/red-cross.json: which American Red Cross chapter covers each county, from the Red Cross's own public map layer
// ("No constraints, public"). Run it each July, when the Red Cross's new year starts, then read the diff:   node tools/red-cross.mjs
import { writeFileSync } from 'node:fs';
import { STATES } from '../src/lib/nws.mjs';

const LAYER = 'https://services.arcgis.com/pGfbNJoYypmNq86F/arcgis/rest/services/Master_ARC_Geography_2022/FeatureServer/5';
const PAGE = 2000;
// The layer cuts names at 25 letters. These are the ones that lose something.
const NAMES = {
  22095: 'St. John the Baptist Parish', '02016': 'Aleutians West Census Area', '02090': 'Fairbanks North Star Borough',
  '02164': 'Lake and Peninsula Borough', '02198': 'Prince of Wales-Hyder Census Area', '02240': 'Southeast Fairbanks Census Area',
};
const CITIES = { Everertt: 'Everett', 'Ft Worth': 'Fort Worth', 'Ft. Lauderdale': 'Fort Lauderdale', Christeansted: 'Christiansted', Phildalephia: 'Philadelphia', 'Silver Springs': 'Silver Spring' };

/** "The ARC serving Central TX" -> "American Red Cross serving Central Texas" */
export const chapterName = (raw) => String(raw).trim().replace(/^(The )?ARC /, 'American Red Cross ').replace('Cross Serving ', 'Cross serving ').replace(/ Of /g, ' of ')
  .replace(/ ([A-Z]{2})$/, (m, st) => (STATES[st] ? ` ${STATES[st]}` : m));

async function rows() {
  const out = [];
  for (let offset = 0; ; offset += PAGE) {
    const q = new URLSearchParams({ where: '1=1', outFields: 'FIPS,County_Long,County_ST,Chapter,Region,City,State,Phone', returnGeometry: 'false', orderByFields: 'OBJECTID', resultOffset: offset, resultRecordCount: PAGE, f: 'json' });
    const res = await fetch(`${LAYER}/query?${q}`, { signal: AbortSignal.timeout(60000) });
    const page = await res.json();
    if (!res.ok || page.error) throw new Error(`The Red Cross layer answered ${res.status}: ${JSON.stringify(page.error ?? '')}`);
    out.push(...page.features.map((f) => f.attributes));
    if (page.features.length < PAGE) return out;
  }
}

if (process.argv[1]?.endsWith('red-cross.mjs')) {
  const all = await rows();
  const offices = new Map(), counties = {};
  for (const r of all.sort((a, b) => a.County_ST.localeCompare(b.County_ST) || a.County_Long.localeCompare(b.County_Long) || a.Chapter.localeCompare(b.Chapter))) {
    const county = NAMES[r.FIPS] ?? r.County_Long.trim();
    if (county.length === 25 && !NAMES[r.FIPS] && !/ (County|Parish|Borough|City|Census Area)$/.test(county)) throw new Error(`"${county}" (${r.FIPS}) looks cut short: add it to NAMES`);
    if (!STATES[r.County_ST]) throw new Error(`Unknown state ${r.County_ST}`);
    const office = { chapter: chapterName(r.Chapter), region: r.Region ?? '', city: CITIES[r.City] ?? r.City ?? '', state: r.State ?? '', phone: r.Phone ?? '' };
    const key = JSON.stringify(office);
    if (!offices.has(key)) offices.set(key, offices.size);
    const list = ((counties[r.County_ST] ??= {})[county] ??= []);
    if (!list.includes(offices.get(key))) list.push(offices.get(key));
  }
  const states = Object.keys(counties).length, n = Object.values(counties).reduce((t, c) => t + Object.keys(c).length, 0);
  if (states < 56 || n < 3100) throw new Error(`Only ${n} counties in ${states} states and territories: not saved`);
  const line = (o) => Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  writeFileSync(new URL('../src/data/red-cross.json', import.meta.url),
    `{\n"source": ${JSON.stringify(LAYER)},\n"read": "${new Date().toISOString().slice(0, 10)}",\n"offices": [\n${[...offices.keys()].map((k) => `  ${k}`).join(',\n')}\n],\n"counties": {\n${line(counties)}\n}\n}\n`);
  console.log(`${n} counties in ${states} states and territories, ${offices.size} chapter offices`);
}
