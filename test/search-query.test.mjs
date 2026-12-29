// The search page's AND, OR, NOT, quotes and parentheses (public/js/search-query.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, parse } from '../public/js/search-query.js';

// Four made-up pages; find() stands in for Pagefind: every word must be on the page, or the exact phrase.
const PAGES = { a: 'flood shelter food', b: 'fire shelter red cross', c: 'fire housing', d: 'draft minutes 501(c)(3)' };
const find = (q) => {
  const phrase = q.match(/^"(.*)"$/)?.[1];
  return Object.entries(PAGES)
    .filter(([, text]) => (phrase ? text.includes(phrase) : q.split(' ').every((w) => text.split(' ').includes(w))))
    .map(([id]) => ({ id, score: 1, data: () => id }));
};
const search = async (q) => (await evaluate(parse(q), find)).map((r) => r.id).sort().join('');

test('plain searches go to Pagefind as typed', () => {
  for (const q of ['', 'shelter', 'shelter food', '"red cross"', 'search and rescue', 'fire or flood', '501(c)(3)', 'COVID-19', '01-21-2020', 'food - water']) {
    assert.equal(parse(q), null, q);
  }
});

test('AND, OR, NOT, quotes and parentheses', async () => {
  assert.equal(await search('shelter AND food'), 'a');
  assert.equal(await search('food OR housing'), 'ac');
  assert.equal(await search('shelter NOT food'), 'b');
  assert.equal(await search('shelter -food'), 'b');
  assert.equal(await search('NOT food shelter'), 'b');
  assert.equal(await search('(flood OR fire) shelter'), 'ab');
  assert.equal(await search('flood OR fire shelter'), 'ab');
  assert.equal(await search('fire NOT (housing OR food)'), 'b');
  assert.equal(await search('"red cross" shelter'), 'b');
  assert.equal(await search('“red cross” OR housing'), 'bc');
  assert.equal(await search('(501(c)(3) OR housing)'), 'cd');
});

test('NOT takes away only the next word', async () => {
  assert.equal(await search('fire NOT food shelter'), 'b');
});

test('half-typed queries never fail', async () => {
  assert.equal(await search('(flood OR fire'), 'abc');
  assert.equal(await search('shelter OR'), 'ab');
  assert.equal(await search('OR shelter'), 'ab');
  assert.equal(await search('shelter AND NOT'), 'ab');
  assert.equal(await search('shelter AND NOT food'), 'b');
  assert.equal(await search('shelter OR )'), 'ab');
  for (const q of ['()', 'NOT', 'NOT food', '((', 'AND OR', '"', '(NOT) OR', '- (']) assert.equal(await search(q), '', q);
});

test('a page that matches more comes first', async () => {
  assert.equal((await evaluate(parse('fire OR housing'), find))[0].id, 'c');
});
