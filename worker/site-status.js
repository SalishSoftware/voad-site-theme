// State VOAD site status (ROADMAP D5, N-status): a scheduled check of each state VOAD's own website, for National.
// The list comes from the build (/admin/site-status-list.json, written when the site has src/data/states.json);
// results go to the site's D1 database (FORMS_DB, table site_checks). Shown only on Site tools > State sites
// (/admin/site-status/), behind the admin sign-in: which states' sites are down is for National and the
// webmaster, not for the public pages.

const LIST = 'https://assets.local/admin/site-status-list.json';
const PER_RUN = 20; // Workers Free allows 50 subrequests per run: 20 sites, a retry each and a redirect or two stay inside it. Every 15 minutes, so each site about every 45 minutes.
const TIMEOUT_MS = 15000;
const SAMPLE = 60000; // Characters of each home page read for the spam and parked-domain checks.
const SPAM = /\b(casino|slot gacor|togel|judi online|sbobet|situs slot|bandar)\b/i;
const PARKED = /(domain (name )?(is |may be )?for sale|buy this domain|this domain is parked|parked free|domain parking|hugedomains|dan\.com)/i;

const TABLE = `CREATE TABLE IF NOT EXISTS site_checks (
  host TEXT PRIMARY KEY, abbr TEXT, name TEXT, url TEXT,
  status TEXT, code INTEGER, detail TEXT, final_url TEXT, ms INTEGER,
  checked TEXT, since TEXT, fails INTEGER DEFAULT 0)`;

async function list(env) {
  const r = await env.ASSETS.fetch(new Request(LIST));
  if (!r.ok) return null;
  return (await r.json()).sites ?? [];
}

/** One site, with one retry after a dropped connection (seen on sites that are up), but not after a timeout. */
export async function checkOne(url, fetcher = fetch) {
  const first = await checkOnce(url, fetcher);
  if (first.status !== 'down' || first.code !== 0 || first.detail.startsWith('no answer')) return first;
  return checkOnce(url, fetcher);
}

/** Up, down, spam (casino pages injected) or parked (domain lapsed or for sale). */
async function checkOnce(url, fetcher) {
  const t0 = Date.now();
  try {
    const res = await fetcher(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VOAD-site-status/1.0; +https://voad.net)', Accept: 'text/html' },
      cf: { cacheTtl: 0 },
    });
    const ms = Date.now() - t0;
    const final_url = res.url || url;
    if (res.status >= 400) return { status: 'down', code: res.status, detail: `answered ${res.status}`, final_url, ms };
    const text = (await res.text()).slice(0, SAMPLE);
    const moved = new URL(final_url).hostname.replace(/^www\./, '') !== new URL(url).hostname.replace(/^www\./, '');
    if (PARKED.test(text)) return { status: 'parked', code: res.status, detail: 'looks like a parked or for-sale domain', final_url, ms };
    if (SPAM.test(text)) return { status: 'spam', code: res.status, detail: 'gambling spam on the home page', final_url, ms };
    if (text.trim().length < 200) return { status: 'down', code: res.status, detail: 'empty page', final_url, ms };
    return { status: 'up', code: res.status, detail: moved ? `moved to ${new URL(final_url).hostname}` : '', final_url, ms };
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return { status: 'down', code: 0, detail: timeout ? `no answer in ${TIMEOUT_MS / 1000} s` : String(e?.message ?? e).slice(0, 200), final_url: url, ms: Date.now() - t0 };
  }
}

/** Cron: check the PER_RUN sites checked longest ago. */
export async function checkSites(env, { fetcher = fetch, now = () => new Date().toISOString() } = {}) {
  if (!env.FORMS_DB) return;
  const sites = await list(env);
  if (!sites?.length) return;
  const db = env.FORMS_DB;
  await db.prepare(TABLE).run();
  const rows = (await db.prepare('SELECT host, status, since, checked, fails FROM site_checks').all()).results ?? [];
  const prev = new Map(rows.map((r) => [r.host, r]));
  const hostOf = (s) => new URL(s.url).hostname;
  const valid = (s) => { try { return /^https?:$/.test(new URL(s.url).protocol); } catch { return false; } };
  const due = sites.filter(valid).sort((a, b) => String(prev.get(hostOf(a))?.checked ?? '').localeCompare(String(prev.get(hostOf(b))?.checked ?? ''))).slice(0, PER_RUN);
  const results = await Promise.all(due.map(async (s) => ({ s, r: await checkOne(s.url, fetcher) })));
  const at = now();
  await db.batch(results.map(({ s, r }) => {
    const host = hostOf(s), old = prev.get(host);
    const since = old && old.status === r.status ? old.since : at;
    const fails = r.status === 'up' ? 0 : (old?.fails ?? 0) + 1;
    return db.prepare(`INSERT INTO site_checks (host, abbr, name, url, status, code, detail, final_url, ms, checked, since, fails)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
      ON CONFLICT(host) DO UPDATE SET abbr = ?2, name = ?3, url = ?4, status = ?5, code = ?6, detail = ?7, final_url = ?8, ms = ?9, checked = ?10, since = ?11, fails = ?12`)
      .bind(host, s.abbr ?? '', s.name ?? '', s.url, r.status, r.code, r.detail, r.final_url, r.ms, at, since, fails);
  }));
}

/** /admin/site-status.json (signed-in admins only): the latest result for every listed site. */
export async function siteStatusReport(request, env) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const sites = await list(env);
  if (!sites) return Response.json({ listed: false }, { headers });
  if (!env.FORMS_DB) return Response.json({ listed: true, connected: false, sites }, { headers });
  await env.FORMS_DB.prepare(TABLE).run();
  const rows = (await env.FORMS_DB.prepare('SELECT * FROM site_checks').all()).results ?? [];
  const byHost = new Map(rows.map((r) => [r.host, r]));
  return Response.json({
    listed: true,
    connected: true,
    sites: sites.map((s) => {
      let host = '';
      try { host = s.url ? new URL(s.url).hostname : ''; } catch { /* a bad address shows as not checked */ }
      const r = byHost.get(host);
      return { abbr: s.abbr, name: s.name, url: s.url ?? '', preview: s.preview ?? '', ...(r ? { status: r.status, code: r.code, detail: r.detail, final_url: r.final_url, ms: r.ms, checked: r.checked, since: r.since, fails: r.fails } : { status: s.url ? 'unchecked' : 'no-site' }) };
    }),
  }, { headers });
}
