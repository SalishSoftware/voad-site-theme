// Which American Red Cross chapter covers an incident's counties (0.31.0). The table, src/data/red-cross.json, is written by
// tools/red-cross.mjs from the Red Cross's public map layer. Kept apart from network.mjs so the Worker doesn't carry it.
import table from '../data/red-cross.json' with { type: 'json' };

/** The day the table was read from the Red Cross. */
export const tableRead = table.read;

/** The state's counties (or parishes, boroughs, cities), as the editor offers them. Empty without a state. */
export const countiesOf = (state) => Object.keys(table.counties[state] ?? {});

/**
 * The chapter offices for these counties: [{ chapter, region, city, state, phone, counties }], in the order the counties were given.
 * A few counties are split between chapters, so one can appear under several. Names not in the table are left out.
 * An exercise gets no phone numbers: nobody should ring a real chapter about a made-up fire.
 */
export function chaptersFor(state, counties, { exercise = false } = {}) {
  const found = new Map();
  for (const county of new Set(counties)) for (const n of table.counties[state]?.[county] ?? []) {
    if (!found.has(n)) found.set(n, { ...table.offices[n], ...(exercise && { phone: '' }), counties: [] });
    found.get(n).counties.push(county);
  }
  return [...found.values()];
}

/** ["Klickitat County", "Skamania County"] -> "Klickitat and Skamania counties" */
export function countyText(names) {
  const join = (list) => (list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
  for (const [one, many] of [[' County', 'counties'], [' Parish', 'parishes']]) {
    if (names.length > 1 && names.every((n) => n.endsWith(one))) return `${join(names.map((n) => n.slice(0, -one.length)))} ${many}`;
  }
  return join(names);
}
