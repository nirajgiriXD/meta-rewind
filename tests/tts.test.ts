import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunks, speakable, VOICES, wav } from '../server/tts.ts';

test('keeps only what can be said out loud', () => {
  assert.equal(speakable('look https://example.com/x?y=1 sooooo cool 😂😂'), 'look a link soo cool');
  assert.equal(speakable('खाना खायौ? ok'), '? ok');
  assert.equal(speakable('खाना खायौ? ok 😂', 'ne'), 'खाना खायौ? ok', 'Nepali voices read Devanagari');
  assert.equal(speakable('😂🙏🏽'), '');
  assert.equal(speakable('...!!'), '');
  assert.equal(speakable('hahahaha'), 'hahahaha', 'repeats of a pair are left alone');
});

test('cuts long text at sentence ends, and never loses words', () => {
  const text = Array.from({ length: 30 }, (_, i) => `This is sentence number ${i}.`).join(' ');
  const parts = chunks(text, 100);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 100 && p.endsWith('.')));
  assert.equal(parts.join(' '), text);
  assert.deepEqual(chunks('x'.repeat(250), 100).map((p) => p.length), [100, 100, 50], 'one long word');
});

test('writes a playable 16-bit WAV', () => {
  const w = wav(new Float32Array([0, 1, -1, 2]), 24_000);
  assert.equal(w.toString('ascii', 0, 4), 'RIFF');
  assert.equal(w.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(w.readUInt32LE(24), 24_000);
  assert.equal(w.length, 44 + 8);
  assert.deepEqual([w.readInt16LE(44), w.readInt16LE(46), w.readInt16LE(48), w.readInt16LE(50)], [0, 32767, -32767, 32767]);
});

test('offers male and female voices in both languages', () => {
  for (const lang of ['ne', 'en']) for (const gender of ['female', 'male']) assert.ok(VOICES.filter((v) => v.lang === lang && v.gender === gender).length >= 3);
  assert.ok(VOICES.filter((v) => v.gender === 'female').length >= 5);
  assert.ok(VOICES.filter((v) => v.gender === 'male').length >= 5);
  assert.equal(new Set(VOICES.map((v) => v.id)).size, VOICES.length);
});
