// Activation status: the banner across the top of every page ("Washington VOAD is activated for the
// January floods..."). It must change at once, without a publish, so it lives in the site's database
// (the FORMS_DB D1 binding, which also keeps form answers) rather than in the site's files.
//   GET  /api/activation          public: { level, message, link } (cached 30 seconds; any site may read it, for
//                                 National's network view)
//   GET  /admin/activation.json   Site tools: the current status and the last changes
//   POST /admin/activation.json   Site tools: set it ({ level, message, link, until })
// Levels: "none" (no banner), "monitoring", "activated".

import { fromCache, toCache } from './cache.js';

const LEVELS = ['none', 'monitoring', 'activated'];
const PUBLIC_TTL = 30;
const NONE = { level: 'none', message: '', link: '' };

async function db(env) {
  if (!env.FORMS_DB) return null;
  await env.FORMS_DB.batch([
    env.FORMS_DB.prepare(`CREATE TABLE IF NOT EXISTS activation (
      id INTEGER PRIMARY KEY CHECK (id = 1), level TEXT NOT NULL, message TEXT, link TEXT, until TEXT,
      updated TEXT NOT NULL, updated_by TEXT)`),
    env.FORMS_DB.prepare(`CREATE TABLE IF NOT EXISTS activation_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, level TEXT NOT NULL, message TEXT, link TEXT, until TEXT,
      updated TEXT NOT NULL, updated_by TEXT)`),
  ]);
  return env.FORMS_DB;
}

/** The status as visitors see it: past its "until" time it is over. */
const current = (row) => {
  if (!row || row.level === 'none') return NONE;
  if (row.until && Date.parse(row.until) < Date.now()) return NONE;
  return { level: row.level, message: row.message ?? '', link: row.link ?? '' };
};

export async function publicActivation(request, env, ctx) {
  const key = new Request(new URL('/api/activation', request.url));
  const hit = await fromCache(key);
  if (hit) return hit;
  const store = await db(env).catch(() => null);
  const row = store ? await store.prepare('SELECT * FROM activation WHERE id = 1').first().catch(() => null) : null;
  const response = Response.json(current(row), { headers: { 'Cache-Control': `public, max-age=${PUBLIC_TTL}`, 'Access-Control-Allow-Origin': '*' } });
  ctx.waitUntil(toCache(key, response));
  return response;
}

const clean = (s, n) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);

/** Site tools > Activation status. who: the signed-in person (email or name), for the record. */
export async function adminActivation(request, env, ctx, who) {
  const store = await db(env).catch(() => null);
  if (!store) return Response.json({ connected: false }, { headers: { 'Cache-Control': 'private, no-store' } });
  if (request.method === 'POST') {
    const url = new URL(request.url);
    // Only this site's own Site tools page may change it.
    if (request.headers.get('Origin') !== url.origin) return Response.json({ ok: false, message: 'Not from this site.' }, { status: 403 });
    const body = await request.json().catch(() => ({}));
    const level = LEVELS.includes(body.level) ? body.level : null;
    if (!level) return Response.json({ ok: false, message: 'Choose a level.' }, { status: 400 });
    const message = clean(body.message, 300);
    let link = clean(body.link, 500);
    if (link && !/^(https?:\/\/|\/)/i.test(link)) return Response.json({ ok: false, message: 'The link should start with https:// or /.' }, { status: 400 });
    const until = body.until && !Number.isNaN(Date.parse(body.until)) ? new Date(body.until).toISOString() : null;
    if (level !== 'none' && !message) return Response.json({ ok: false, message: 'Write the banner text.' }, { status: 400 });
    const now = new Date().toISOString();
    const row = [level, message, link, until, now, clean(who, 200)];
    await store.batch([
      store.prepare(`INSERT INTO activation (id, level, message, link, until, updated, updated_by) VALUES (1, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET level = excluded.level, message = excluded.message, link = excluded.link,
        until = excluded.until, updated = excluded.updated, updated_by = excluded.updated_by`).bind(...row),
      store.prepare('INSERT INTO activation_log (level, message, link, until, updated, updated_by) VALUES (?, ?, ?, ?, ?, ?)').bind(...row),
    ]);
    // Here at once; other Cloudflare locations within PUBLIC_TTL seconds.
    ctx.waitUntil(caches.default.delete(new Request(new URL('/api/activation', request.url))));
  }
  const saved = await store.prepare('SELECT * FROM activation WHERE id = 1').first();
  const { results } = await store.prepare('SELECT level, message, link, until, updated, updated_by FROM activation_log ORDER BY id DESC LIMIT 20').all();
  return Response.json({ connected: true, ok: true, saved: saved ?? null, showing: current(saved), log: results ?? [] }, { headers: { 'Cache-Control': 'private, no-store' } });
}
