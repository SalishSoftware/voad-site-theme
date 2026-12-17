// The rules for dist/_redirects (written by index.mjs after each build): Site Settings > Redirects
// first (each has an old address "from" and where it should go "to"), then the old site's addresses
// (voad({ redirects }) in the site's astro.config.mjs).
import { existsSync, readFileSync } from 'node:fs';


export function editorLinks(file = 'src/data/site.json') {
  const list = JSON.parse(readFileSync(file, 'utf8')).redirects ?? [];
  const tidy = (v) => {
    const t = String(v ?? '').trim();
    if (!t) return '';
    return /^https?:\/\//i.test(t) ? t : `/${t.replace(/^\/+/, '')}`;
  };
  return list
    .map((r) => [tidy(r.from).replace(/^https?:\/\/[^/]+/i, ''), tidy(r.to), r.permanent === false ? 302 : 301])
    // A "#" part never reaches the server, and "?" can't be matched, so neither can be a "from".
    .filter(([from, to]) => from && from !== '/' && to && from !== to && !/\s/.test(from + to) && !/[#?]/.test(from));
}

/** Editor redirects, then the old site's; a "from" used twice keeps its first rule. */
export function redirectRules(file, oldUrls = [], warn = console.warn) {
  const seen = new Set();
  const rules = [...(existsSync(file) ? editorLinks(file) : []), ...oldUrls].filter(([from]) => {
    if (seen.has(from)) { warn(`Skipping duplicate redirect for ${from}`); return false; }
    return seen.add(from);
  });
  // Cloudflare matches a rule exactly, so "/old/" alone leaves "/old" (as people type it) not found.
  return rules.flatMap((rule) => {
    const bare = rule[0].replace(/\/$/, '');
    return bare && bare !== rule[0] && !seen.has(bare) ? [rule, [bare, ...rule.slice(1)]] : [rule];
  });
}
