import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, incidents, phoneParts } from '../src/lib/network.mjs';

const today = '2026-12-16';
const on = { name: 'Flood', cleanup: true };

test('nothing shows until an editor turns it on', () => {
  assert.equal(cleanup({ name: 'Flood', cleanup_phone: '410-449-5415' }, today), null);
  assert.equal(incidents({ incidents: [{ name: 'Flood' }] })[0].crisis_cleanup, null);
  assert.deepEqual(cleanup(on, today), { hotline: '', closes: '' });
});

test('a hotline shows through its last day, then goes', () => {
  const i = { ...on, cleanup_phone: '410-449-5415', cleanup_closes: today };
  assert.deepEqual(cleanup(i, today), { hotline: '410-449-5415', closes: today });
  assert.deepEqual(cleanup(i, '2026-12-17'), { hotline: '', closes: '' });
});

test('an exercise never shows a number that could be real', () => {
  const ex = (cleanup_phone) => cleanup({ ...on, exercise: true, cleanup_phone }, today).hotline;
  assert.equal(ex('360-555-0142'), '360-555-0142');
  for (const p of ['410-449-5415', '(410) 449-5415', '+1 410 449 5415', '4104495415', '360-555-0142 or 410-449-5415']) assert.equal(ex(p), '', p);
});

test('numbers become phone links; made-up ones do not', () => {
  assert.deepEqual(phoneParts('(410) 449-5415 (English), 757-276-8892'), [
    { text: '(410) 449-5415', tel: 'tel:+14104495415' }, { text: ' (English), ', tel: '' }, { text: '757-276-8892', tel: 'tel:+17572768892' }]);
  assert.deepEqual(phoneParts('360-555-0142'), [{ text: '360-555-0142', tel: '' }]);
});
