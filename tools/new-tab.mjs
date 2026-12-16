// Links to another website open in a new tab (John, 2026-12-16), a state's link to another state's site included.
// The templates and Markdown already do this; this pass over the built pages catches anything they miss.
// The editor's "#same-tab" choice is kept: content.ts writes target="_self" for it.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NOTE = '<span class="visually-hidden"> (opens in a new tab)</span>';
const bare = (h) => h.toLowerCase().replace(/^www\./, '');

/** html with target and rel added to links that leave `hosts`; note: also say so to screen readers. */
export function newTabHtml(html, hosts, note = true) {
  const own = new Set(hosts.map(bare));
  return html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/g, (whole, attrs, label) => {
    const host = /\shref="(?:https?:)?\/\/([^/:?#"]+)/i.exec(attrs)?.[1];
    if (!host || own.has(bare(host)) || /\starget=/.test(attrs)) return whole;
    const rel = /\srel=/.test(attrs) ? '' : ' rel="noopener"';
    return `<a${attrs} target="_blank"${rel}>${label}${note && !/aria-label=/.test(attrs) ? NOTE : ''}</a>`;
  });
}

/** The same for every page under dir. Returns how many pages changed. */
export function newTabPages(dir, hosts) {
  let changed = 0;
  for (const f of readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith('.html'))) {
    const file = join(dir, f), was = readFileSync(file, 'utf8');
    const now = newTabHtml(was, hosts, !/^admin[\\/]/.test(f));
    if (now !== was) { writeFileSync(file, now); changed++; }
  }
  return changed;
}
