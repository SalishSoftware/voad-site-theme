// After a build: every link and picture on the public pages that points inside the site (/...) must
// land on a built page or file, or on a redirect in _redirects. Site tools (/admin/) aren't checked.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const walk = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));

export function checkLocalLinks(out) {
  const rules = existsSync(join(out, '_redirects'))
    ? readFileSync(join(out, '_redirects'), 'utf8').split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]).filter((f) => f && !f.startsWith('#'))
    : [];
  const redirected = (p) => rules.some((from) => (from.endsWith('*') ? p.startsWith(from.slice(0, -1)) : from === p || from === p.replace(/\/$/, '')));
  const built = (p) => {
    const f = join(out, decodeURIComponent(p));
    return existsSync(f) && (!p.endsWith('/') || existsSync(join(f, 'index.html'))) || existsSync(join(f, 'index.html'));
  };
  const broken = new Map(); // address -> pages that link to it
  for (const file of walk(out).filter((f) => f.endsWith('.html'))) {
    const page = '/' + relative(out, file).replace(/\\/g, '/').replace(/index\.html$/, '');
    if (page.startsWith('/admin/')) continue;
    for (const [, href] of readFileSync(file, 'utf8').matchAll(/(?:href|src)="(\/(?!\/)[^"#?]*)/g)) {
      if (href.startsWith('/pagefind/') || href.startsWith('/cdn-cgi/') || href.startsWith('/api/') || href === '/admin/sign-in' || built(href) || redirected(href)) continue;
      if (!broken.has(href)) broken.set(href, new Set());
      broken.get(href).add(page);
    }
  }
  return [...broken].map(([href, pages]) => ({ href, pages: [...pages] }));
}
