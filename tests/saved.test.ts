import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixtureData } from './helpers.ts';

const data = fixtureData();
process.env.META_REWIND_DATA = data;
const { DB_FILE } = await import('../server/db.ts');
const saved = await import('../server/saved.ts');

test('keeps the app data in one SQLite file in the data folder', () => {
  saved.writePrefs({ theme: 'dark' });
  assert.equal(DB_FILE, path.join(data, 'meta-rewind.db'));
  assert.ok(fs.existsSync(DB_FILE));
});

test('sets and takes away settings', () => {
  saved.writePrefs({ theme: 'dark', 'pane.list': 300, 'lastChat.messenger': 'abc' });
  assert.deepEqual(saved.readPrefs(), { theme: 'dark', 'pane.list': 300, 'lastChat.messenger': 'abc' });
  saved.writePrefs({ theme: null, 'pane.list': 320 });
  assert.deepEqual(saved.readPrefs(), { 'pane.list': 320, 'lastChat.messenger': 'abc' });
});

test('keeps the questions asked about each chat, in order', () => {
  const items = saved.cleanAsk([
    { question: 'where?', answer: 'Pokhara [1]', sources: [{ n: 1, index: 4, sender: 'Bo', time: 9, text: 'pokhara' }], asked: 5 },
    { question: 'when?', answer: '', error: 'Stopped.' },
    { question: '', answer: 'dropped: no question' },
    'junk',
  ]);
  assert.equal(items.length, 2);
  saved.writeAsk('t1', items);
  saved.writeAsk('t2', [items[1]]);
  const back = saved.readAsk('t1');
  assert.deepEqual(back[0], items[0]);
  assert.equal(back[1].error, 'Stopped.');
  saved.writeAsk('t1', []);
  assert.deepEqual(saved.readAsk('t1'), []);
  assert.equal(saved.readAsk('t2').length, 1, 'other chats keep theirs');
});

test('finds the message behind a source again after the chat has grown', () => {
  const m = (sender: string, time: number, text: string) => ({ id: `${time}${text}`, sender, time, text, media: [], reactions: [], kind: 'text' as const, source: 'facebook' as const });
  const messages = [m('Bo', 1, 'new'), m('Al', 5, 'hey'), m('Bo', 5, 'first'), m('Bo', 5, 'second'), m('Bo', 9, 'last')];
  const at = (time: number) => messages.findIndex((x) => x.time >= time);
  const src = (index: number, sender: string, time: number, text: string) => ({ n: 1, index, sender, time, text });
  const item = { question: 'q', answer: 'a', sources: [src(1, 'Bo', 5, 'second'), src(4, 'Bo', 9, 'last'), src(0, 'Bo', 7, 'gone')] };
  assert.deepEqual(saved.placeSources([item], messages, at)[0].sources.map((s) => s.index), [3, 4, 0]);
});

test('keeps an AI chat conversation, and takes an empty one away', () => {
  assert.equal(saved.readSim('t1'), null);
  const s = saved.cleanSim({ as: ['Bo', 3], messages: [{ sender: 'Me', text: 'hi', time: 1 }, { sender: 'Bo', text: 'ya ya', time: 2 }, { text: 'no sender' }] });
  saved.writeSim('t1', s);
  assert.deepEqual(saved.readSim('t1'), { as: ['Bo'], messages: [{ sender: 'Me', text: 'hi', time: 1 }, { sender: 'Bo', text: 'ya ya', time: 2 }] });
  saved.writeSim('t1', { as: [], messages: [] });
  assert.equal(saved.readSim('t1'), null);
});

test('moves the AI notes from their old JSON file into the database', () => {
  const dir = path.join(data, '.cache', 'sim');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'chat_1.json');
  fs.writeFileSync(file, JSON.stringify({ sig: '3:9', notes: { Bo: '- funny' } }));
  assert.deepEqual(saved.readNotes('chat/1'), { sig: '3:9', notes: { Bo: '- funny' } });
  assert.ok(!fs.existsSync(file), 'the old file is gone');
  assert.deepEqual(saved.readNotes('chat/1')?.notes, { Bo: '- funny' }, 'now read from the database');
  saved.writeNotes('chat/1', { sig: '4:10', model: 'tiny', notes: { Bo: '- funnier' } });
  assert.deepEqual(saved.readNotes('chat/1'), { sig: '4:10', model: 'tiny', notes: { Bo: '- funnier' } });
});
