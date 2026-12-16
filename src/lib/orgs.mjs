// The shared directory of National VOAD's member organizations (src/data/orgs.json, 0.25.0): logo, one-line description,
// website and what each one does, so no state has to type them. A site's own member list always wins; this only fills gaps.

const ABBR = /\s*\(([^)]*)\)\s*/g;
/** "The American Red Cross (ARC) https://…" -> "american red cross" */
export const orgKey = (n) => String(n ?? '').replace(/https?:\/\/\S+/g, ' ').replace(ABBR, ' ').replace(/[’‘]/g, "'").replace(/&/g, ' and ')
  .toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '').replace(/ (inc|llc)$/, '');

/** Lookup by name. Returns { org, exact }: exact is the national organization itself, otherwise one of its chapters. */
export function makeOrgFinder(organizations) {
  const byKey = new Map();
  for (const o of organizations ?? []) for (const n of [o.name, ...(o.aliases ?? [])]) byKey.set(orgKey(n), o);
  // Chapters ("American Red Cross of Illinois", "Habitat for Humanity / Salt Lake"): the name starts with the national name.
  // Only names of two words or more, so "ARES" or "CORE" never claims an unrelated group.
  const prefixes = [...byKey.keys()].filter((k) => k.includes(' ')).sort((a, b) => b.length - a.length);
  return (name) => {
    const key = orgKey(name);
    if (!key) return null;
    if (byKey.has(key)) return { org: byKey.get(key), exact: true };
    const p = prefixes.find((k) => key.startsWith(`${k} `));
    return p ? { org: byKey.get(p), exact: false } : null;
  };
}

/**
 * A member with its gaps filled. A chapter gets the national logo and description, but not the national website or
 * categories: what a chapter does is for the chapter to say.
 */
export function fillMember(m, find) {
  const hit = find(m.name);
  const org = hit?.org;
  return {
    name: m.name,
    link: m.link || (hit?.exact ? org.link : '') || '',
    byline: m.byline || org?.byline || '',
    can: m.can?.length ? m.can : hit?.exact ? org.can ?? [] : [],
    logo: m.logo || '',
    sharedLogo: m.logo ? '' : org?.logo ?? '',
    area: m.area || '',
  };
}

/** Two letters for the tile of an organization without a logo. */
export const initials = (name) => {
  const words = String(name).replace(ABBR, ' ').split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^(the|of|and|for|in|to|a)$/i.test(w));
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
};
