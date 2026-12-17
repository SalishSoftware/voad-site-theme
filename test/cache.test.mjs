// The time an answer may be kept survives Cloudflare's cache, which replaces it on the way out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicActivation } from '../worker/activation.js';
import { fromCache, toCache } from '../worker/cache.js';

const store = new Map();
globalThis.caches = { default: {
  put: async (key, r) => { store.set(key.url, { body: await r.text(), headers: [...r.headers] }); },
  match: async (key) => {
    const kept = store.get(key.url);
    if (!kept) return undefined;
    const r = new Response(kept.body, { headers: kept.headers });
    r.headers.set('Cache-Control', 'public, max-age=14400'); // what Cloudflare does
    return r;
  },
} };

test('a cached answer keeps its own time and shows no extra header', async () => {
  const key = new Request('https://example.org/api/x');
  assert.equal(await fromCache(key), null);
  const first = Response.json({ a: 1 }, { headers: { 'Cache-Control': 'public, max-age=30' } });
  await toCache(key, first);
  assert.deepEqual(await first.json(), { a: 1 }); // still readable by the visitor who asked first
  const again = await fromCache(key);
  assert.equal(again.headers.get('Cache-Control'), 'public, max-age=30');
  assert.equal(again.headers.get('X-Site-Cache-Control'), null);
  assert.deepEqual(await again.json(), { a: 1 });
});

test('the activation banner says the same time on every request', async () => {
  const waiting = [];
  const ask = () => publicActivation(new Request('https://example.org/api/activation'), {}, { waitUntil: (p) => waiting.push(p) });
  const first = await ask();
  await Promise.all(waiting);
  assert.equal(store.size > 0, true);
  const second = await ask();
  assert.equal(second.headers.get('Cache-Control'), first.headers.get('Cache-Control'));
  assert.match(second.headers.get('Cache-Control'), /max-age=30\b/);
});
