import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixMojibake, normName } from '../server/util/text.ts';
import { linkify, needsSeparator, splitCode } from '../web/util.ts';
import { keyFromHash, messageKey } from '../server/message-key.ts';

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

test('finds links, with or without http(s)://', () => {
  const links = (s: string) => linkify(s).filter((p) => typeof p !== 'string');
  assert.deepEqual(links('see https://example.com/a?b=1.'), [{ href: 'https://example.com/a?b=1', text: 'https://example.com/a?b=1' }]);
  assert.deepEqual(links('KEY=http://localhost:8000'), [{ href: 'http://localhost:8000', text: 'http://localhost:8000' }]);
  assert.deepEqual(links('try api.example.com or shop.example.com.np/deals!'), [
    { href: 'https://api.example.com', text: 'api.example.com' },
    { href: 'https://shop.example.com.np/deals', text: 'shop.example.com.np/deals' },
  ]);
  assert.deepEqual(links('mail me at sam@example.com'), []);
  assert.deepEqual(links('open app.js and index.html, thik xa.so k garne'), []);
  assert.deepEqual(linkify('a example.org b'), ['a ', { href: 'https://example.org', text: 'example.org' }, ' b']);
});

test('splits out code blocks and inline code', () => {
  assert.deepEqual(splitCode('put this:\n```\nA=1\nB=http://x.dev\n```\ndone'), [
    'put this:',
    { code: 'A=1\nB=http://x.dev', block: true },
    'done',
  ]);
  assert.deepEqual(splitCode('run `npm test` now'), ['run ', { code: 'npm test', block: false }, ' now']);
  assert.deepEqual(splitCode('no ``` closing'), ['no ``` closing']);
});

test('names messages for links, and reads the name back from #m-…', () => {
  const key = messageKey('e2ee:Sam Example_1.json:123');
  assert.equal(key, messageKey('e2ee:Sam Example_1.json:123'));
  assert.notEqual(key, messageKey('e2ee:Sam Example_1.json:124'));
  assert.match(key, /^[0-9a-z]{1,12}$/);
  assert.equal(keyFromHash(`#m-${key}`), key);
  assert.equal(keyFromHash('#something-else'), null);
  assert.equal(keyFromHash(''), null);
});

test('shows the date in a chat after 5 quiet minutes or when the day changes', () => {
  const at = (d: number, h: number, mi: number) => new Date(2026, 3, d, h, mi).getTime();
  assert.equal(needsSeparator(at(13, 23, 58), at(14, 0, 1)), true);
  assert.equal(needsSeparator(at(14, 0, 1), at(14, 0, 6)), false);
  assert.equal(needsSeparator(at(14, 0, 1), at(14, 0, 7)), true);
});
