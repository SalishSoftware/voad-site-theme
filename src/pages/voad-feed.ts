// /voad-feed/v1.json: this state's public network feed (ADR-0020, ROADMAP H.1-H.2): members, capabilities and
// incidents, plus where to find live activation status and events. National's network view and other state
// sites read it (CORS open in public/_headers). Rebuilt at every publish.
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { data } from '../lib/data';
import { buildFeed } from '../lib/network.mjs';
import { chaptersFor } from '../lib/red-cross.mjs';

export const GET: APIRoute = async ({ site }) => {
  // The page that shows each list, for links back to it.
  const pages: Record<string, string> = {};
  for (const p of await getCollection('pages')) {
    const show = p.data.show;
    if (!show || pages[show]) continue;
    const path = (p.data.path ?? p.id.replace(/^own\//, '')).replace(/^\/+|\/+$/g, '');
    pages[show] = path === 'home' ? '/' : `/${path}/`;
  }
  const siteUrl = String(site).replace(/\/$/, '');
  const feed = buildFeed({
    site: siteUrl,
    name: data('site').full_name || data('site').title || __VOAD_NAME__,
    flair: data('flair'),
    members: data('members'),
    capabilities: data('capabilities'),
    incidents: data('incidents'),
    leadership: data('leadership'),
    hasTyped: (data('events')?.events ?? []).length > 0,
    national: __VOAD_NATIONAL__,
    siteSettings: data('site'),
    pages,
    redCross: (counties: string[], exercise: boolean) => chaptersFor(__VOAD_STATE__, counties, { exercise }),
  });
  return new Response(JSON.stringify(feed, null, 1), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
