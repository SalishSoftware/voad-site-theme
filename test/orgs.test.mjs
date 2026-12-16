import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fillMember, initials, makeOrgFinder } from '../src/lib/orgs.mjs';
import { CATEGORIES } from '../src/lib/network.mjs';

const { organizations } = JSON.parse(readFileSync(new URL('../src/data/orgs.json', import.meta.url), 'utf8'));
const find = makeOrgFinder(organizations);

test('the directory is complete and consistent', () => {
  const ids = new Set(CATEGORIES.map((c) => c.id));
  assert.equal(new Set(organizations.map((o) => o.id)).size, organizations.length);
  for (const o of organizations) {
    assert.ok(o.name && o.byline, o.id);
    assert.ok(o.byline.length <= 110, `${o.id}: description too long (${o.byline.length})`);
    for (const c of o.can) assert.ok(ids.has(c), `${o.id}: ${c}`);
    if (o.logo) assert.ok(existsSync(new URL(`../src/assets/orgs/${o.logo}`, import.meta.url)), o.logo);
  }
});

test('names as states write them find the national organization', () => {
  for (const [name, id] of [['The American Red Cross', 'american-red-cross'], ['Mennonite Disaster Service https://mds.org/', 'mennonite-disaster-service'], ['Samaritan’s Purse', 'samaritan-s-purse'], ['ITDRC', 'information-technology-disaster-resource-center']]) {
    assert.equal(find(name)?.org.id, id, name);
    assert.equal(find(name).exact, true, name);
  }
});

test('a chapter gets the logo and description, not the national website or services', () => {
  const m = fillMember({ name: 'American Red Cross of Illinois' }, find);
  assert.ok(m.sharedLogo && m.byline);
  assert.equal(m.link, '');
  assert.deepEqual(m.can, []);
});

test('unrelated names match nothing', () => {
  for (const n of ['Corey County COAD', 'Legal Services of North Florida', 'Core Community Church', 'Hope DeSoto Long Term Recovery Group, Inc.', 'United Methodist Church of Salem', '']) assert.equal(find(n), null, n);
});

test("the site's own entries win", () => {
  const m = fillMember({ name: 'Team Rubicon', link: 'https://example.org/', byline: 'Ours', logo: '/src/assets/members/tr.png', can: ['feeding'] }, find);
  assert.deepEqual([m.link, m.byline, m.sharedLogo, m.can], ['https://example.org/', 'Ours', '', ['feeding']]);
});

test('initials', () => {
  assert.equal(initials('The Moore Wright Group'), 'MW');
  assert.equal(initials('Endeavors'), 'EN');
});
