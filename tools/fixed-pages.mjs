// The editor's "Fixed pages" list, made from the site's own src/content/pages/*.md (not own/), so each
// state's editor shows exactly its pages: home first (in config.yml), then the menu's order, then the rest by name.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { readForms, formOptions } from './forms.mjs';

const SYSTEM = ['404', 'admin', 'api', 'assets', 'index', 'js', 'search', 'pagefind', '_astro', 'wp-content', 'wp-admin', 'home'];
const TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), '../public/admin/config.yml');

/** A fixed page's fields: those of "Your own pages" in the theme's config.yml, less the address. */
function pageFields(forms) {
  const config = parse(readFileSync(TEMPLATE, 'utf8').replace('%%FORM_OPTIONS%%', forms).replace(/^%%[A-Z0-9_]+%%$/gm, '').replace(/%%[A-Z0-9_]+%%/g, 'x'), { maxAliasCount: -1 });
  return config.collections.find((c) => c.name === 'pages').fields.filter((f) => f.name !== 'path');
}
const trim = (p) => String(p).replace(/^\/+|\/+$/g, '');

function frontMatter(file) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(file, 'utf8'));
  return m ? parse(m[1]) ?? {} : {};
}

/** Addresses in the menu, in order (from src/data/menus.json or site.json). */
function menuOrder(root) {
  for (const f of ['menus.json', 'site.json']) {
    const path = join(root, 'src/data', f);
    if (!existsSync(path)) continue;
    const nav = JSON.parse(readFileSync(path, 'utf8')).nav;
    if (Array.isArray(nav)) return nav.flatMap((i) => [i, ...(i.children ?? [])]).map((i) => trim(i.href ?? ''));
  }
  return [];
}

/** Placeholder values for public/admin/config.yml: FIXED_PAGES (each with its fields written out), RESERVED and
 * FORM_OPTIONS (the site's forms, for a page's "Form after the text"). */
export function fixedPages(root, redirects = [], national = []) {
  const dir = join(root, 'src/content/pages');
  const pages = (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => f.endsWith('.md') && f !== 'home.md')
    .map((f) => {
      const id = f.slice(0, -3);
      const data = frontMatter(join(dir, f));
      return { id, title: data.title ?? id, path: data.path ? trim(data.path) : undefined, addr: trim(data.path ?? id) };
    });
  const menu = menuOrder(root);
  const rank = (p) => { const i = menu.indexOf(p.addr); return i < 0 ? Infinity : i; };
  pages.sort((a, b) => rank(a) - rank(b) || String(a.title).localeCompare(String(b.title)));
  const forms = formOptions(readForms(root).forms);
  const fields = pageFields(forms);
  const line = (p) => '      - ' + JSON.stringify({
    name: p.id,
    label: `${p.title} (/${p.addr}/)`,
    file: `src/content/pages/${p.id}.md`,
    fields: p.path ? [{ name: 'path', label: 'Web address', widget: 'hidden', default: p.path }, ...fields] : fields,
  });
  const posts = join(root, 'src/content/posts');
  const taken = new Set([
    ...SYSTEM,
    ...pages.map((p) => p.addr),
    ...national,
    ...(existsSync(posts) ? readdirSync(posts).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)) : []),
    ...redirects.map(([from]) => trim(String(from).replace(/\*.*$/, ''))).filter((p) => /^[a-z0-9][a-z0-9/._-]*$/.test(p)),
  ]);
  return {
    FIXED_PAGES: pages.map(line).join('\n'),
    FORM_OPTIONS: forms,
    RESERVED: [...taken].sort().map((p) => p.replace(/[.]/g, '\\.')).join('|'),
  };
}

/** Where the footer's Privacy and Accessibility links go: the site's own page (/privacy/ or /privacy-policy/,
 * /accessibility/) when it has one, else the theme's. own: the names the site already uses. */
export function legalPages(root, national = []) {
  const taken = new Set(national);
  for (const sub of ['', 'own']) {
    const dir = join(root, 'src/content/pages', sub);
    for (const f of existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.md')) : []) taken.add(trim(frontMatter(join(dir, f)).path ?? f.slice(0, -3)));
  }
  const find = (...names) => names.find((n) => taken.has(n)) ?? names[0];
  return { privacy: `/${find('privacy', 'privacy-policy')}/`, accessibility: `/${find('accessibility', 'accessibility-statement')}/`, own: [...taken] };
}
