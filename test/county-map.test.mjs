import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geoConicConformal } from 'd3-geo';
import { STATE_FIPS, countyFips, countyMap, drawable, unknownCounties, usStates } from '../src/lib/county-map.mjs';
import { countiesOf } from '../src/lib/red-cross.mjs';
import { STATES } from '../src/lib/nws.mjs';
import { place, sentence } from '../public/js/county-map.js';

test('every county the editor offers is on the map, except the two newer than its boundaries', () => {
  const missing = [];
  for (const st of Object.keys(STATES)) {
    assert.ok(drawable(st), st);
    const seen = new Map();
    for (const name of countiesOf(st)) {
      const found = countyFips(st, name);
      assert.notEqual(found, null, `${name}, ${st}`);
      if (!found.length) missing.push(`${name}, ${st}`);
      for (const f of found) {
        assert.ok(f.startsWith(STATE_FIPS[st]), `${name}, ${st}`);
        assert.ok(!seen.has(f), `${name} and ${seen.get(f)} are one county on the map`);
        seen.set(f, name);
      }
    }
  }
  assert.deepEqual(missing, ['Chugach Census Area, AK', 'Copper River Census Area, AK']);
});

test('counties are matched to their Census codes', () => {
  assert.deepEqual(countyFips('WA', 'Klickitat County'), ['53039']);
  assert.deepEqual(countyFips('VA', 'Richmond City'), ['51760']);
  assert.deepEqual(countyFips('VA', 'Richmond County'), ['51159']);
  assert.deepEqual(countyFips('VA', 'James City County'), ['51095']);
  assert.deepEqual(countyFips('MD', 'Baltimore City'), ['24510']);
  assert.deepEqual(countyFips('NV', 'Carson City'), ['32510']);
  assert.deepEqual(countyFips('LA', 'La Salle Parish'), ['22059']);
  assert.deepEqual(countyFips('CT', 'Fairfield County'), ['09001']);
  assert.equal(countyFips('PR', 'Puerto Rico').length, 78);
  assert.equal(countyFips('WA', 'Hood River County'), null);
  assert.equal(countyFips('WA', 'Klickitat City'), null);
  assert.equal(countyFips('ZZ', 'Klickitat County'), null);
});

test('an unknown county name is reported, so the build can stop', () => {
  assert.deepEqual(unknownCounties('WA', [{ name: 'Fire', counties: ['Klickitat County', 'Wasco County'] }]), ['"Wasco County" (incident "Fire") is not a county of WA']);
  assert.deepEqual(unknownCounties(null, [{ name: 'Fire', counties: ['Wasco County'] }]), []);
  assert.throws(() => countyMap('WA', [{ name: 'Fire', status: 'active', counties: ['Nowhere County'] }]), /not a county of WA/);
});

test('the map data: shading, numbers, exercises; closed incidents are not shaded', () => {
  const map = countyMap('WA', [
    { name: 'Flood', status: 'active', counties: ['Yakima County', 'Klickitat County'] },
    { name: 'Drill', status: 'recovery', exercise: true, counties: ['Klickitat County', 'Skamania County'] },
    { name: 'Old', status: 'closed', counties: ['King County'] },
  ]);
  assert.equal(map.counties.length, 39);
  const of = (n) => map.counties.find((c) => c.name === n);
  assert.deepEqual([of('Yakima County').real, of('Yakima County').exercise, of('Yakima County').nums], [true, false, [1]]);
  assert.deepEqual([of('Klickitat County').real, of('Klickitat County').exercise, of('Klickitat County').nums], [true, true, [1, 2]]);
  assert.deepEqual([of('Skamania County').real, of('Skamania County').exercise], [false, true]);
  assert.equal(of('Skamania County').title, 'Skamania County: EXERCISE: Drill');
  assert.deepEqual([of('King County').nums, of('King County').title], [[], 'King County']);
  assert.ok(of('King County').d.startsWith('M'));
  assert.deepEqual(countyMap('AK', [{ name: 'Quake', counties: ['Chugach Census Area'] }]).notDrawn, ['Chugach Census Area']);
  assert.equal(countyMap(null, []), null);
});

test('every state and territory draws', () => {
  for (const st of Object.keys(STATES)) {
    const map = countyMap(st, []);
    assert.ok(map.counties.length && map.counties.every((c) => c.d && Number.isFinite(c.cx) && Number.isFinite(c.cy)), st);
    assert.ok(map.viewBox.split(' ').map(Number).every(Number.isFinite), st);
  }
});

test('the browser places a point where the build would draw it', () => {
  // d3's own projection, moved to the drawing's offset, is the reference.
  for (const [st, lon, lat] of [['WA', -122.3, 47.6], ['AK', -149.9, 61.2], ['AS', -170.7, -14.3], ['GU', 144.8, 13.45]]) {
    const { proj, viewBox } = countyMap(st, []);
    const [x, y] = place(proj, lon, lat);
    const [vx, vy, w, h] = viewBox.split(' ').map(Number);
    assert.ok(x > vx && x < vx + w && y > vy && y < vy + h, st);
    const [lon0, phi0, phi1, k] = proj;
    const d3 = geoConicConformal().rotate([-lon0, 0]).parallels([phi0, phi1]).scale(k).translate([0, 0]);
    const [ax, ay] = place(proj, lon0, lat), b = d3([lon0, lat]), c = d3([lon, lat]);
    assert.ok(Math.abs((x - ax) - (c[0] - b[0])) < 0.05 && Math.abs((y - ay) - (c[1] - b[1])) < 0.05, st);
  }
});

test('the states map has the 50 states and DC', () => {
  const states = usStates();
  assert.equal(states.length, 51);
  assert.ok(states.every((s) => s.d.startsWith('M') && !s.d.includes('.') && Number.isFinite(s.cx)));
});

test('live text: none, placed by county, and unplaced are all said', () => {
  assert.equal(sentence('shelters', []), 'Open shelters: none listed right now.');
  const at = (...counties) => ({ counties });
  assert.equal(sentence('shelters', [at('Yakima County'), at('Yakima County'), at()]), 'Open shelters: Yakima County (2). 1 more could not be placed by county; see the list below.');
  assert.equal(sentence('wildfires', [at()]), 'Uncontained wildfires: 1 could not be placed by county; see the list below.');
  assert.equal(sentence('warnings', [{ label: 'Flood Warning', counties: ['King County'] }, { label: 'Flood Warning', counties: ['Lewis County', 'King County'] }]),
    'Weather warnings: Flood Warning in King County, Lewis County.');
});
