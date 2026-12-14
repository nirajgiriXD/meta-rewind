import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixMojibake, normName } from '../server/util/text.ts';

const garble = (s: string) => Buffer.from(s, 'utf8').toString('latin1');

test('repairs text that Meta stored as Latin-1', () => {
  assert.equal(fixMojibake(garble('Café ☕')), 'Café ☕');
  assert.equal(fixMojibake(garble('नमस्ते')), 'नमस्ते');
});

test('leaves good text alone', () => {
  assert.equal(fixMojibake('Café ☕'), 'Café ☕');
  assert.equal(fixMojibake('plain words'), 'plain words');
  assert.equal(fixMojibake('naïve'), 'naïve');
});

test('compares names loosely', () => {
  assert.equal(normName('Alice  Example'), normName('alice-example'));
  assert.notEqual(normName('Alice Example'), normName('Alice Sample'));
});
