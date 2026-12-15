// /api/events: the site's events list, fresh from its calendar feed (cached for 10 minutes), as the
// same HTML the build wrote (src/lib/events-html.mjs). The build leaves the feed address, time zone and
// typed events in /admin/events-source.json; without that file the site has no events and this answers 404.
import { loadEvents } from '../src/lib/events.mjs';
import { eventsHtml } from '../src/lib/events-html.mjs';

const SOURCE = '/admin/events-source.json';
const TTL = 600;

export async function serveEvents(request, env, ctx) {
  const url = new URL(request.url);
  const count = Math.min(Math.max(parseInt(url.searchParams.get('count') ?? '', 10) || 0, 0), 50);
  const level = url.searchParams.get('level') === 'h3' ? 'h3' : 'h2';
  // One cache entry per list shape; the query is normalized so visitors can't fill the cache.
  const key = new Request(`${url.origin}/api/events?count=${count}&level=${level}`);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return hit;
  const src = await env.ASSETS.fetch(new Request(`${url.origin}${SOURCE}`));
  if (!src.ok) return Response.json({ error: 'no events on this site' }, { status: 404 });
  const { ics, tz, typed } = await src.json();
  const r = await loadEvents({ ics, typed, tz, fetcher: (u, init) => fetch(u, { ...init, cf: { cacheTtl: TTL, cacheEverything: true } }) });
  // A feed that failed now keeps the build's list (the page already shows it): say so, cache briefly.
  const body = r.error ? { error: r.error } : { html: eventsHtml(r.events, { tz: r.tz, count: count || undefined, level }) };
  const response = Response.json(body, { headers: { 'Cache-Control': `public, max-age=${r.error ? 60 : TTL}` } });
  ctx.waitUntil(cache.put(key, response.clone()));
  return response;
}

/**
 * /api/events.json: the same coming events as data, for National's combined calendar (N7) and other sites.
 * Public (the events page already shows them), CORS open, cached 10 minutes. Details are left out: the
 * calendar view only needs the title, time, place and link.
 */
export async function serveEventsJson(request, env, ctx) {
  const url = new URL(request.url);
  const key = new Request(`${url.origin}/api/events.json`);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return hit;
  const cors = { 'Access-Control-Allow-Origin': '*' };
  const src = await env.ASSETS.fetch(new Request(`${url.origin}${SOURCE}`));
  if (!src.ok) return Response.json({ error: 'no events on this site', events: [] }, { status: 404, headers: cors });
  const { ics, tz, typed } = await src.json();
  const r = await loadEvents({ ics, typed, tz, fetcher: (u, init) => fetch(u, { ...init, cf: { cacheTtl: TTL, cacheEverything: true } }) });
  const events = r.events.slice(0, 100).map(({ title, start, end, all_day, location, link }) => ({ title, start, end, all_day, location, link }));
  const body = { tz: r.tz, events, ...(r.error ? { error: r.error } : {}) };
  const response = Response.json(body, { headers: { ...cors, 'Cache-Control': `public, max-age=${r.error ? 60 : TTL}` } });
  ctx.waitUntil(cache.put(key, response.clone()));
  return response;
}
