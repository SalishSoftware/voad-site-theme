import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chaptersFor, countiesOf, countyText } from '../src/lib/red-cross.mjs';
import { incidents } from '../src/lib/network.mjs';
import { STATES } from '../src/lib/nws.mjs';
import { chapterName } from '../tools/red-cross.mjs';

test('every state and territory has counties, and every county a chapter', () => {
  for (const st of Object.keys(STATES)) {
    assert.ok(countiesOf(st).length, st);
    for (const c of countiesOf(st)) assert.ok(chaptersFor(st, [c])[0]?.chapter.startsWith('American Red Cross '), `${c}, ${st}`);
  }
  assert.equal(countiesOf('WA').length, 39);
  assert.deepEqual(countiesOf(null), []);
});

test('counties are grouped by chapter; unknown ones are left out', () => {
  const found = chaptersFor('WA', ['Skamania County', 'Yakima County', 'Klickitat County', 'Nowhere County']);
  assert.deepEqual(found.map((o) => [o.chapter, o.counties]), [
    ['American Red Cross of Southwest Washington', ['Skamania County', 'Klickitat County']],
    ['American Red Cross serving Central and Southeastern Washington', ['Yakima County']]]);
  assert.match(found[0].phone, /^\d{3}-\d{3}-\d{4}$/);
  assert.equal(chaptersFor('CA', ['Los Angeles County']).length, 5);
});

test('an exercise shows no phone number, on the page or in the feed', () => {
  const file = { incidents: [{ name: 'Fire', exercise: true, counties: ['Clark County'] }, { name: 'Flood', counties: ['Clark County'] }, { name: 'Old' }] };
  const list = incidents(file, { redCross: (c, exercise) => chaptersFor('WA', c, { exercise }) });
  const by = (n) => list.find((i) => i.name === n).red_cross;
  assert.equal(by('Fire')[0].phone, '');
  assert.ok(by('Flood')[0].phone);
  assert.deepEqual(by('Old'), []);
  assert.ok(chaptersFor('WA', ['Clark County'])[0].phone, 'the shared table is not changed');
});

test('names read naturally', () => {
  assert.equal(countyText(['Clark County']), 'Clark County');
  assert.equal(countyText(['Klickitat County', 'Skamania County']), 'Klickitat and Skamania counties');
  assert.equal(countyText(['Fairfax County', 'Fairfax City']), 'Fairfax County and Fairfax City');
  assert.equal(chapterName('The ARC serving Central TX'), 'American Red Cross serving Central Texas');
});
