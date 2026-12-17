// Every link needs words a screen reader can say (WCAG 2.4.4, 4.1.2). Pages carried over from old websites have logos
// linked without any text, and empty links left behind by their page builders. This pass over the built pages names
// the first kind after where the link goes, and removes the second. Better: give the picture a description in the editor.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NOTE = /<span class="visually-hidden">\s*\(opens in a new tab\)<\/span>/g;
const attr = (attrs, name) => new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(attrs)?.[1] ?? '';

function nameOf(href) {
  if (/^(mailto|tel):/i.test(href)) return href.replace(/^\w+:/, '').split('?')[0];
  const host = /^(?:https?:)?\/\/([^/:?#]+)/i.exec(href)?.[1];
  if (host) return host.toLowerCase().replace(/^www\./, '');
  const last = href.split(/[?#]/)[0].split('/').filter(Boolean).at(-1);
  if (!last) return href.startsWith('#') || href.includes('/#') ? 'Section of this page' : 'Home page';
  let words = last.replace(/\.\w+$/, '');
  try { words = decodeURIComponent(words); } catch { /* keep it as written */ }
  words = words.replace(/[-_]+/g, ' ').trim().replace(/["<>&]/g, '');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** html with nameless links named or removed. Links with an id, or hidden, are left for the scripts that fill them in. */
export function linkNamesHtml(html) {
  let named = 0, removed = 0;
  const now = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/g, (whole, attrs, label) => {
    const href = attr(attrs, 'href');
    if (!href || /\s(id|hidden|aria-hidden)\b/.test(attrs) || attr(attrs, 'aria-label') || attr(attrs, 'aria-labelledby') || attr(attrs, 'title').trim()) return whole;
    const inside = label.replace(NOTE, '');
    if (/\s(alt|aria-label)="[^"]*[^"\s][^"]*"|<title>/i.test(inside)) return whole;
    if (inside.replace(/<!--[\s\S]*?-->|<[^>]+>/g, '').replace(/[\s ​]|&nbsp;|&#(?:160|8203|xa0|x200b);/gi, '')) return whole;
    if (!/<(img|svg|picture|video|iframe|object|input)\b/i.test(inside)) { removed++; return ''; }
    named++;
    const tab = /\starget="_blank"/.test(attrs) ? ' (opens in a new tab)' : '';
    return `<a${attrs} aria-label="${nameOf(href)}${tab}">${inside}</a>`;
  });
  return { html: now, named, removed };
}

/** The same for every public page under dir (the editor's own pages are left alone). */
export function linkNamesPages(dir) {
  let named = 0, removed = 0;
  for (const f of readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith('.html') && !/^admin[\\/]/.test(n))) {
    const file = join(dir, f), was = readFileSync(file, 'utf8'), r = linkNamesHtml(was);
    named += r.named; removed += r.removed;
    if (r.html !== was) writeFileSync(file, r.html);
  }
  return { named, removed };
}
