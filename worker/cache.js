// Answers kept in Cloudflare's cache. On the way out of it, Cloudflare's Browser Cache TTL setting (4 hours unless someone
// changes it) replaces a shorter Cache-Control, so a visitor's browser could show a 4-hour-old activation banner. The time
// this site asked for travels along in a header of its own and is put back here.
const KEPT = 'X-Site-Cache-Control';

export async function fromCache(key) {
  const hit = await caches.default.match(key);
  if (!hit) return null;
  const out = new Response(hit.body, hit);
  const asked = out.headers.get(KEPT);
  if (asked) out.headers.set('Cache-Control', asked);
  out.headers.delete(KEPT);
  return out;
}

export function toCache(key, response) {
  const copy = new Response(response.clone().body, response);
  copy.headers.set(KEPT, response.headers.get('Cache-Control') ?? 'no-store');
  return caches.default.put(key, copy);
}
