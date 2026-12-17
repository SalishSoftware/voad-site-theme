import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redirectRules } from '../tools/redirects.mjs';

test('an old address works with and without its last slash', () => {
  assert.deepEqual(redirectRules('no-such-file.json', [['/old/', '/new/', 301], ['/events/*', '/calendar/', 301], ['/', '/x/', 301]]), [
    ['/old/', '/new/', 301], ['/old', '/new/', 301], ['/events/*', '/calendar/', 301], ['/', '/x/', 301],
  ]);
});

test('a rule written for the address without the slash wins over the added one', () => {
  assert.deepEqual(redirectRules('no-such-file.json', [['/old', '/a/', 302], ['/old/', '/b/', 301]]), [['/old', '/a/', 302], ['/old/', '/b/', 301]]);
});
