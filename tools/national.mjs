// National shared pages (ADR-0005, ADR-0016): National VOAD keeps its pages in its own repo; every state site
// that subscribes pulls them at build and shows them under its own menu and design, marked as National's.
// A state may hide a National page (Site Settings > National pages to hide) but not change it: a state page at
// the same address stops the build.
//
// The National repo holds national.json ({ name, owner, site, base }), pages/*.md (index.md is the base address,
// any other file is /<base>/<file name>/) and files/ (pictures and documents, served at /<base>/files/).
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parse } from 'yaml';

export const DEFAULT_REPO = 'SalishSoftware/nvoad-shared';
export const CACHE = '.cache/national';
const ID = /^[a-z0-9][a-z0-9-]*$/;
const trim = (p) => String(p ?? '').replace(/^\/+|\/+$/g, '');

/** voad({ national }) as { repo, ref, dir } or null. true means National's own repo; NATIONAL_DIR (a local folder) wins. */
export function nationalOptions(opt) {
  if (!opt) return null;
  const o = opt === true ? {} : typeof opt === 'string' ? { repo: opt } : opt;
  return { repo: o.repo ?? DEFAULT_REPO, ref: o.ref ?? 'main', dir: process.env.NATIONAL_DIR || o.dir };
}

function removeDir(dir) {
  // Windows keeps files locked for a moment after git exits; retry rather than leave a half folder.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  if (existsSync(dir)) throw new Error(`Could not remove ${dir}`);
}

/**
 * Brings National's content into <root>/.cache/national: from a local folder (dir), else a shallow clone of the
 * repo. If GitHub can't be reached, the last copy is used with a warning; with no copy at all the build stops.
 * Always leaves an empty pages/ folder when National is off, so the content collection has somewhere to look.
 */
export function fetchNational(root, opt, logger) {
  const cache = join(root, CACHE);
  if (!opt) {
    removeDir(cache);
    mkdirSync(join(cache, 'pages'), { recursive: true });
    return null;
  }
  const fresh = `${cache}.new`;
  removeDir(fresh);
  let source;
  try {
    if (opt.dir) {
      cpSync(opt.dir, fresh, { recursive: true, filter: (f) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(f) });
      source = { repo: opt.dir, commit: 'local', date: new Date().toISOString().slice(0, 10) };
    } else {
      // A private National repo needs a read-only token in the build's environment (NATIONAL_TOKEN). It goes in an
      // http.extraHeader for this one command, never into the clone's saved settings or the build log.
      const token = process.env.NATIONAL_TOKEN;
      const auth = token ? ['-c', `http.https://github.com/.extraHeader=Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`] : [];
      execFileSync('git', [...auth, 'clone', '--quiet', '--depth', '1', '--branch', opt.ref, `https://github.com/${opt.repo}.git`, fresh], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
      const [commit, date] = execFileSync('git', ['-C', fresh, 'log', '-1', '--format=%H %cs'], { encoding: 'utf8' }).trim().split(' ');
      source = { repo: opt.repo, ref: opt.ref, commit, date };
      removeDir(join(fresh, '.git'));
    }
    writeFileSync(join(fresh, 'source.json'), JSON.stringify(source, null, 2));
    removeDir(cache);
    renameSync(fresh, cache);
  } catch (e) {
    removeDir(fresh);
    if (!existsSync(join(cache, 'source.json'))) throw new Error(`National pages: could not get ${opt.dir ?? opt.repo} (${String(e.stderr ?? e.message).trim()}) and there is no earlier copy`);
    source = JSON.parse(readFileSync(join(cache, 'source.json'), 'utf8'));
    logger?.warn(`National pages: could not get ${opt.dir ?? opt.repo}; using the copy from ${source.date} (${String(source.commit).slice(0, 7)})`);
  }
  mkdirSync(join(cache, 'pages'), { recursive: true });
  return source;
}

function frontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  return m ? parse(m[1]) ?? {} : {};
}

/** State page addresses (fixed pages by file name or path, Your own pages by path), for the clash check. */
function statePaths(root) {
  const out = new Map();
  for (const sub of ['', 'own']) {
    const dir = join(root, 'src/content/pages', sub);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.md'))) {
      const data = frontMatter(readFileSync(join(dir, f), 'utf8'));
      out.set(trim(data.path ?? f.slice(0, -3)), `src/content/pages/${sub ? `${sub}/` : ''}${f}`);
    }
  }
  return out;
}

/**
 * What National supplies to this site, checked: { meta, source, pages: [{ id, path, title, hidden }], errors, warnings }.
 * Errors stop the build (a state page at a National address, a page without a title, a bad file name).
 */
export function readNational(root, source) {
  const cache = join(root, CACHE);
  const errors = [], warnings = [];
  if (!source) return { meta: null, source: null, pages: [], errors, warnings };
  const metaPath = join(cache, 'national.json');
  const meta = { name: 'National VOAD', owner: 'Maintained by National VOAD.', site: '', base: 'national-voad', ...(existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')) : {}) };
  meta.base = trim(meta.base);
  if (!ID.test(meta.base)) errors.push(`national.json "base" must be a simple address such as national-voad (got "${meta.base}")`);
  const site = existsSync(join(root, 'src/data/site.json')) ? JSON.parse(readFileSync(join(root, 'src/data/site.json'), 'utf8')) : {};
  const hide = new Set((site.national_hide ?? []).map(String));
  const taken = statePaths(root);
  const pages = readdirSync(join(cache, 'pages')).filter((f) => f.endsWith('.md')).map((f) => {
    const id = f.slice(0, -3);
    const data = frontMatter(readFileSync(join(cache, 'pages', f), 'utf8'));
    const path = id === 'index' ? meta.base : `${meta.base}/${id}`;
    if (!ID.test(id)) errors.push(`National page file "${f}": use lower-case letters, digits and dashes`);
    if (!data.title) errors.push(`National page "${f}" has no title`);
    const hidden = hide.has(id);
    if (!hidden && taken.has(path)) {
      errors.push(`${taken.get(path)} has the address /${path}/, which is National VOAD's page "${data.title ?? id}". National's pages can't be replaced: delete the state page (or move it to another address), or hide National's page under Site Settings > National pages to hide`);
    }
    return { id, path, title: data.title ?? id, order: Number(data.order ?? 99), hidden };
  }).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  for (const id of hide) if (!pages.some((p) => p.id === id)) warnings.push(`Site Settings hides National page "${id}", which National no longer has`);
  if (pages.length && pages.every((p) => p.hidden)) warnings.push('Every National page is hidden');
  return { meta, source, pages, errors, warnings };
}

/** National's files/ folder into the built site at /<base>/files/. */
export function copyNationalFiles(root, out, national) {
  const from = join(root, CACHE, 'files');
  if (!national?.meta || !existsSync(from)) return 0;
  const to = join(out, national.meta.base, 'files');
  cpSync(from, to, { recursive: true });
  return readdirSync(to, { recursive: true }).length;
}

/** For the dev server: the file under National's files/ for a request path, or undefined. */
export function nationalFile(root, national, rel) {
  if (!national?.meta) return undefined;
  const prefix = `${national.meta.base}/files/`;
  if (!rel.startsWith(prefix) || rel.includes('..')) return undefined;
  const path = join(root, CACHE, 'files', rel.slice(prefix.length));
  return existsSync(path) ? readFileSync(path) : undefined;
}
