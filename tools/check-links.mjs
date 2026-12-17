// Tests every outside link in the site's content. Writes a Markdown report and exits 1 if any are broken.
//   node tools/check-links.mjs [report.md]
// Looks in src/content (all folders) and src/data for Astro sites (also under states/*/ in voad-states), or
// public/*.html for plain-HTML sites. Polite: one request at a time per website, with a pause between them; a website
// whose robots.txt asks for more than 10 seconds between visits (nvoad.org asks for 60) is left out and listed in the log.
// Run weekly by .github/workflows/link-check.yml (keep its sparse-checkout in step with SOURCES).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['.', ...(existsSync('states') ? readdirSync('states').map((s) => join('states', s)) : [])];
const SOURCES = roots.flatMap((r) => [join(r, 'src/content'), join(r, 'src/data')]).filter(existsSync);
if (!SOURCES.length) SOURCES.push('public');
const TYPES = /\.(md|mdx|json|ya?ml|html)$/i;

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (TYPES.test(name)) files.push(path);
  }
};
SOURCES.forEach(walk);

const where = new Map();
for (const file of files) {
  if (/(^|[\\/])src[\\/]data[\\/]states\.json$/.test(file)) continue; // the Worker checks these every day: Site tools > State sites
  for (const [found] of readFileSync(file, 'utf8').matchAll(/https?:\/\/[^\s)"'<>\]]+/g)) {
    const url = found.replace(/\\(?=_)/g, '').replace(/[.,;:!?\\]+$/, ''); // Markdown's "\_", and the end of a sentence
    if (/^https?:\/\/(www\.)?w3\.org\//.test(url)) continue; // XML namespaces in inline SVG
    if (/^https?:\/\/web\.archive\.org\//.test(url)) continue; // saved copies don't move, and the archive is often slow
    if (!where.has(url)) where.set(url, new Set());
    where.get(url).add(file);
  }
}

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; site-link-check)', Accept: '*/*' };
const SLOW_MS = 30_000;
const PAUSE_MS = 1000;
const MAX_CRAWL_DELAY_S = 10;
const MAX_REPORT = 60_000; // GitHub refuses an issue longer than 65,536 characters
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

async function check(url) {
  let last = 'no response';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt) await pause(5 * PAUSE_MS);
    try {
      const response = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(SLOW_MS) });
      await response.body?.cancel();
      if (response.ok) return null;
      // These answer scripts with a refusal, which says nothing about the link itself.
      if ([401, 403, 429, 511, 999].includes(response.status)) return null;
      last = `HTTP ${response.status}`;
    } catch (error) {
      // Other ways of refusing scripts; browsers get in. (A website that is gone fails to resolve or connect instead.)
      if (['ERR_HTTP2_STREAM_ERROR', 'UND_ERR_SOCKET'].includes(error.cause?.code)) return null;
      last = error.name === 'TimeoutError' ? 'timed out' : (error.cause?.code ?? error.message);
    }
  }
  return last;
}

// Seconds the website asks crawlers to wait between visits (the "User-agent: *" group of its robots.txt), or 0.
async function crawlDelay(origin) {
  try {
    const response = await fetch(`${origin}/robots.txt`, { headers: HEADERS, signal: AbortSignal.timeout(SLOW_MS) });
    if (!response.ok) { await response.body?.cancel(); return 0; }
    let ours = false;
    let inAgents = false;
    for (const line of (await response.text()).split(/\r?\n/)) {
      const [, key, value] = line.match(/^\s*([\w-]+)\s*:\s*([^#]*)/) ?? [];
      if (!key) continue;
      if (/^user-agent$/i.test(key)) {
        ours = value.trim() === '*' || (inAgents && ours);
        inAgents = true;
      } else {
        inAgents = false;
        if (ours && /^crawl-delay$/i.test(key)) return Number.parseFloat(value) || 0;
      }
    }
  } catch { /* no answer: the links themselves will say so */ }
  return 0;
}

const byHost = new Map();
for (const url of where.keys()) {
  let host;
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { host = ''; } // a malformed address fails in check()
  byHost.set(host, [...(byHost.get(host) ?? []), url]);
}
const hosts = [...byHost].sort((a, b) => b[1].length - a[1].length);
const broken = [];
let skipped = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  while (hosts.length) {
    const [host, urls] = hosts.shift();
    if (host && urls.length > 1) {
      const delay = await crawlDelay(new URL(urls[0]).origin);
      if (delay > MAX_CRAWL_DELAY_S) {
        skipped += urls.length;
        console.log(`Not checked: ${urls.length} links to ${host}, which asks for ${delay} seconds between visits`);
        continue;
      }
      await pause(Math.max(PAUSE_MS, delay * 1000));
      for (const url of urls) {
        const problem = await check(url);
        if (problem) broken.push({ url, problem });
        await pause(Math.max(PAUSE_MS, delay * 1000));
      }
    } else {
      for (const url of urls) {
        const problem = await check(url);
        if (problem) broken.push({ url, problem });
      }
    }
  }
}));

// No connection at all is often a passing fault on the checking computer's side: wait a minute and try those once more.
const NO_CONNECTION = /^(UND_ERR_CONNECT_TIMEOUT|ETIMEDOUT|EAI_AGAIN|ECONNRESET|timed out)$/;
const retry = broken.filter((b) => NO_CONNECTION.test(b.problem));
if (retry.length) {
  await pause(60 * PAUSE_MS);
  for (const b of retry) {
    b.problem = await check(b.url);
    await pause(PAUSE_MS);
  }
  broken.splice(0, broken.length, ...broken.filter((b) => b.problem));
}

console.log(`${where.size - skipped} outside links checked, ${broken.length} broken`);
let report = broken
  .sort((a, b) => a.url.localeCompare(b.url))
  .map(({ url, problem }) => `- ${url}\n  - ${problem}, in ${[...where.get(url)].join(', ')}`)
  .join('\n');
if (report) console.log(report);
if (report.length > MAX_REPORT) report = `${report.slice(0, report.lastIndexOf('\n- ', MAX_REPORT))}\n\nThe list is longer than fits here; the log of this run has all of it.`;
if (process.argv[2]) writeFileSync(process.argv[2], report ? `These links on the site look broken:\n\n${report}\n` : '');
process.exit(broken.length ? 1 : 0);
