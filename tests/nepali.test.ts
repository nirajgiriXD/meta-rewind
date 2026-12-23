import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNepali, spellingKey, spellOut, toNepali } from '../server/nepali.ts';
import { clauses, nepaliSounds, soundsOf } from '../server/nepali-voice.ts';

test('reads the many ways to type one word the same', () => {
  for (const w of ['xaina', 'chaina', 'chhaina', 'xainaaa']) assert.equal(toNepali(w), 'छैन', w);
  for (const w of ['bhayo', 'vayo', 'bhayooo']) assert.equal(toNepali(w), 'भयो', w);
  assert.equal(spellingKey('garchhu'), spellingKey('garxu'));
});

test('turns typed Nepali into Devanagari', () => {
  assert.equal(toNepali('k xa? khana khayau?'), 'के छ? खाना खायौ?');
  assert.equal(toNepali('ma ghar janxu, timi aauxau?'), 'म घर जान्छु, तिमी आउँछौ?');
  assert.equal(toNepali('usle garna sakdena hola'), 'उसले गर्न सक्दैन होला');
  assert.equal(toNepali('bholi 2-3 baje'), 'भोलि २ ३ बजे');
  assert.equal(toNepali('घर मा ko xa'), 'घर मा को छ', 'Devanagari stays');
});

test('keeps English words English, with Nepali endings', () => {
  assert.equal(toNepali('mero laptop ma problem xa'), 'मेरो laptop मा problem छ');
  assert.equal(toNepali('officeko kaam'), 'office को काम');
  assert.equal(toNepali('I think the weather is nice today'), 'I think the weather is nice today');
});

test('tells "ma" for I from "ma" for in', () => {
  assert.equal(toNepali('ma ghar ma xu'), 'म घर मा छु');
  assert.equal(toNepali('ani ma aaye'), 'अनि म आए');
});

test('spells out words no list knows', () => {
  assert.equal(spellOut('kamala'), 'कमला');
  assert.equal(spellOut('bhir'), 'भिर');
});

test('hears a laugh of any length, and is quick about words that only start like one', () => {
  for (const w of ['haha', 'hahhaaa', 'ahahaha', 'haaahahh']) assert.equal(toNepali(w), 'हाहा', w);
  const started = Date.now();
  toNepali(`${'haa'.repeat(200)}lol`);
  assert.ok(Date.now() - started < 1000);
});

test('knows a Nepali chat from an English one', () => {
  assert.equal(isNepali(['k xa', 'thikai xa', 'laptop kinyo']), true);
  assert.equal(isNepali(['how are you', 'I am fine, thanks']), false);
  assert.equal(isNepali(['नमस्ते']), true);
  assert.equal(isNepali([]), false);
});

test('cuts text where a speaker stops', () => {
  assert.deepEqual(clauses('के छ? ठीक छ, राम्रो।'), [{ text: 'के छ', end: '?' }, { text: 'ठीक छ', end: ',' }, { text: 'राम्रो', end: '.' }]);
  assert.deepEqual(clauses('?! ...'), []);
});

test('says English words with Nepali sounds', async () => {
  assert.equal(nepaliSounds('mˈaː (en)lˈaptɒp(ne) cʰˈə'), 'mˈaː ljˈaːpʈʌp cʰˈə');
  const said = await soundsOf('mero laptop xaina, vision ra judge?');
  assert.match(said, /ljˈaːpʈʌp/);
  assert.match(said, /, .*\?$/);
  assert.doesNotMatch(said, /[()θðɹʒæɒ]/);
});
