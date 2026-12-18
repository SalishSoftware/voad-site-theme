// Guided tours (0.39.0): the name in the address, the fallback, merging a site's own steps, and that every step points at
// something the theme's own pages really contain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withSiteTours } from '../src/lib/tour.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const theme = JSON.parse(read('public/admin/tour.json'));
// public/admin/tour.js run with no page hands over its plain functions.
const sandbox = { URLSearchParams, Object };
sandbox.globalThis = sandbox;
vm.runInNewContext(read('public/admin/tour.js'), sandbox);
const { norm, tourParam, toursOf, pickTour, movesTo } = sandbox.voadTourParts;

test('the name in the address', () => {
  assert.equal(tourParam(''), null);
  assert.equal(tourParam('?x=1'), null);
  assert.equal(tourParam('?tour'), '');
  assert.equal(tourParam('?tour='), '');
  assert.equal(tourParam('?tour=editor'), 'editor');
  assert.equal(tourParam('?tour=%20Help-Requests%20'), 'help-requests');
  assert.equal(tourParam('?a=1&tour=members&b=2'), 'members');
  assert.ok(tourParam(`?tour=${'x'.repeat(500)}`).length <= 40);
});

test('which tour runs, and the polite answer to an unknown name', () => {
  assert.equal(pickTour(theme, '').named, false);
  assert.equal(pickTour(theme, 'welcome').steps, theme.steps);
  for (const name of Object.keys(theme.tours)) {
    const t = pickTour(theme, name);
    assert.equal(t.named, true);
    assert.equal(t.steps, theme.tours[name].steps);
  }
  for (const odd of ['nope', '__proto__', 'constructor', 'toString']) {
    const t = pickTour(theme, odd);
    assert.equal(t.steps.length, 1, odd);
    assert.match(t.steps[0].text.join(' '), /editor, help-requests, members, incidents/);
  }
  assert.match(pickTour({ steps: [] }, 'x').steps[0].text[0], /No tours/);
});

test('the list of tours and where a tour belongs', () => {
  const list = toursOf(theme);
  assert.deepEqual(list.map((t) => t.name), ['editor', 'help-requests', 'members', 'incidents']);
  assert.equal(list[0].href, '/admin/?tour=editor');
  assert.equal(list[1].href, '/members/help-requests/?tour=help-requests');
  assert.equal(movesTo(theme.tours['help-requests'], '/admin/'), '/members/help-requests/');
  assert.equal(movesTo(theme.tours['help-requests'], '/members/help-requests/'), '', 'already there');
  assert.equal(movesTo(theme.tours.editor, '/admin/index.html'), '', '/admin/ is where the editor tour is');
  assert.equal(movesTo(theme.tours.incidents, '/some-other-incidents-page/'), '', 'a public page never redirects');
  assert.equal(norm('/members/help-requests/index.html'), '/members/help-requests');
});

test('the theme tours are short and complete', () => {
  assert.deepEqual(Object.keys(theme.tours), ['editor', 'help-requests', 'members', 'incidents']);
  for (const [name, t] of Object.entries(theme.tours)) {
    assert.match(name, /^[a-z0-9-]+$/);
    assert.ok(t.title && t.summary && t.page.startsWith('/'), name);
    assert.ok(t.steps.length >= 4 && t.steps.length <= 8, `${name}: ${t.steps.length} steps`);
    if (t.needs) assert.ok(['members', 'help_requests'].includes(t.needs), name);
    for (const s of t.steps) assert.ok(s.title && s.text, `${name}: ${s.title}`);
  }
});

test("a site's own steps: the welcome tour as before", () => {
  const own = { steps: [{ title: 'Ours', text: 'Hello' }] };
  const t = withSiteTours(theme, own, { members: true, help_requests: true });
  assert.equal(t.steps.length, theme.steps.length + 1);
  assert.equal(t.steps.at(-2).title, 'Ours');
  assert.equal(t.steps.at(-1).title, theme.steps.at(-1).title);
  assert.deepEqual(withSiteTours(theme, undefined, { members: true, help_requests: true }), theme);
  assert.throws(() => withSiteTours(theme, { steps: [{ title: 'No text' }] }), /src\/data\/tour\.json/);
});

test("a site's own steps in a named tour", () => {
  const all = { members: true, help_requests: true };
  const added = withSiteTours(theme, { tours: { editor: { steps: [{ title: 'Our rule', text: 'Ask first.' }] } } }, all);
  assert.equal(added.tours.editor.steps.length, theme.tours.editor.steps.length + 1);
  assert.equal(added.tours.editor.steps.at(-2).title, 'Our rule');
  assert.equal(added.tours.editor.steps.at(-1).title, theme.tours.editor.steps.at(-1).title);
  assert.equal(theme.tours.editor.steps.length, 6, 'the theme file itself is not changed');

  const replaced = withSiteTours(theme, { tours: { members: { replace: true, title: 'Our members area', page: '/our-members/', steps: [{ title: 'One', text: 'Only step.' }] } } }, all);
  assert.deepEqual(replaced.tours.members.steps.map((s) => s.title), ['One']);
  assert.equal(replaced.tours.members.title, 'Our members area');
  assert.equal(replaced.tours.members.page, '/our-members/');

  const fresh = withSiteTours(theme, { tours: { 'our-fund': { title: 'Our fund', steps: [{ title: 'A', text: 'B' }] } } }, all);
  assert.equal(fresh.tours['our-fund'].title, 'Our fund');
  assert.equal(toursOf(fresh).at(-1).href, '/admin/?tour=our-fund');

  assert.throws(() => withSiteTours(theme, { tours: { 'Bad Name': { title: 'x', steps: [{ title: 'A', text: 'B' }] } } }), /lower-case/);
  assert.throws(() => withSiteTours(theme, { tours: { fresh: { steps: [{ title: 'A', text: 'B' }] } } }), /needs a title/);
  assert.throws(() => withSiteTours(theme, { tours: { editor: { steps: [] } } }), /tour "editor"/);
  // both kinds of change in one file
  const both = withSiteTours(theme, { steps: [{ title: 'W', text: 'w' }], tours: { incidents: { steps: [{ title: 'I', text: 'i' }] } } }, all);
  assert.equal(both.steps.at(-2).title, 'W');
  assert.equal(both.tours.incidents.steps.at(-2).title, 'I');
});

test('a tour for a feature the site lacks is left out', () => {
  assert.deepEqual(Object.keys(withSiteTours(theme, undefined, {}).tours), ['editor', 'incidents']);
  assert.deepEqual(Object.keys(withSiteTours(theme, undefined, { members: true }).tours), ['editor', 'members', 'incidents']);
  assert.deepEqual(Object.keys(withSiteTours(theme, undefined, { help_requests: true }).tours), ['editor', 'help-requests', 'incidents']);
});

// Where each tour's pages come from in the theme. A selector's ids, classes and links must appear there.
const SOURCES = {
  welcome: ['public/admin/index.html'],
  editor: ['public/admin/index.html'],
  'help-requests': ['public/js/help-requests.js', 'src/components/voad/Lists.astro'],
  members: ['src/layouts/Base.astro', 'public/js/account.js', 'public/js/members.js', 'src/components/voad/Lists.astro', 'src/components/voad/DocList.astro', 'src/components/voad/MemberList.astro'],
  incidents: ['src/components/voad/IncidentCard.astro', 'src/components/voad/CountyMap.astro'],
};
test("every step's target is in the theme's own markup", () => {
  const tours = { welcome: theme, ...theme.tours };
  for (const [name, t] of Object.entries(tours)) {
    const text = SOURCES[name].map(read).join('\n');
    for (const selector of [...t.steps.map((s) => s.target), t.wait].filter(Boolean)) {
      for (const [, id, cls, href] of selector.matchAll(/#([\w-]+)|\.([\w-]+)|href='([^']+)'/g)) {
        const token = id ?? cls ?? href;
        assert.ok(text.includes(token), `${name}: "${selector}" needs "${token}" in ${SOURCES[name].join(', ')}`);
      }
    }
  }
});
