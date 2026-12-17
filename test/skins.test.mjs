// Which design a site gets: one to try (VOAD_SKIN), then the editor's choice, then the code's, then classic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSkin, skinOptions, SKINS } from '../tools/skins.mjs';

test('the design chosen in the editor wins over the one in code', () => {
  assert.equal(resolveSkin({}).skin, 'classic');
  assert.equal(resolveSkin({ skin: 'beacon' }).skin, 'beacon');
  assert.equal(resolveSkin({ skin: 'beacon' }, '').skin, 'beacon');
  assert.equal(resolveSkin({ skin: 'beacon' }, 'neighbor').skin, 'neighbor');
  assert.equal(resolveSkin({ skin: 'beacon' }, 'classic').skin, 'classic');
});
test('the level stays the code\'s, and an unknown design stops the build', () => {
  assert.equal(resolveSkin({ level: 'national' }, 'civic').level, 'national');
  assert.throws(() => resolveSkin({}, 'fancy'), /not one of/);
});
test('the editor offers every design', () => assert.deepEqual(JSON.parse(skinOptions()).map((o) => o.value), Object.keys(SKINS)));
