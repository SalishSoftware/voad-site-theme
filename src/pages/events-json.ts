// /api/events.json as a static snapshot of the coming events, written at build time. A site with the theme's Worker
// answers /api/* in the Worker first (worker/events.js, fresh every 10 minutes), so this file is only what a
// static-only site (the state previews) serves. Same shape: { tz, events: [{ title, start, end, all_day, location, link }] }.
import type { APIRoute } from 'astro';
import { siteEvents } from '../lib/site-events';

export const GET: APIRoute = async () => {
  const r = await siteEvents();
  const events = r.events.slice(0, 100).map(({ title, start, end, all_day, location, link }) => ({ title, start, end, all_day, location, link }));
  return new Response(JSON.stringify({ tz: r.tz, events, snapshot: true }), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
