import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fixtureData } from './helpers.ts';
import type { Message } from '../server/types.ts';

process.env.TZ = 'UTC';
process.env.META_REWIND_DATA = fixtureData();
const { Store } = await import('../server/store.ts');
const { exchangesOf, measure, similar, toTurns } = await import('../server/sim/persona.ts');
const { parseReply, profile, reply } = await import('../server/sim/simulator.ts');
const { streamChat } = await import('../server/sim/llm.ts');
const { ask, buildIndex, chatParts, findExcerpts, parseNotes } = await import('../server/sim/ask.ts');

const MIN = 60_000;
let n = 0;
const msg = (sender: string, text: string, minute: number): Message => ({
  id: String(++n),
  sender,
  time: Date.UTC(2026, 0, 1) + minute * MIN,
  text,
  media: [],
  reactions: [],
  kind: 'text',
  source: 'facebook',
});

// A small made-up chat: Bo answers in short, lowercase bursts and laughs "hahaha".
const chat: Message[] = [
  msg('Me', 'are you coming to the football match today?', 0),
  msg('Bo', 'ya ya', 2),
  msg('Bo', 'hahaha obviously', 2),
  msg('Me', 'what time is dinner', 300),
  msg('Bo', 'around 8 i think', 305),
  msg('Me', 'did you finish the football homework', 2000),
  msg('Bo', 'nope hahaha', 2003),
  msg('Bo', 'tomorrow 😂', 2003),
  msg('Me', 'call me', 9000),
  { ...msg('Bo', '', 9001), kind: 'call', text: undefined },
];

test('groups messages sent in a row into turns', () => {
  const turns = toTurns(chat);
  assert.deepEqual(turns.map((t) => `${t.sender}:${t.texts.length}`), ['Me:1', 'Bo:2', 'Me:1', 'Bo:1', 'Me:1', 'Bo:2', 'Me:1']);
});

test('finds each time a person answered, with what came before', () => {
  const ex = exchangesOf(toTurns(chat), 'Bo');
  assert.equal(ex.length, 3);
  assert.deepEqual(ex[0].reply.texts, ['ya ya', 'hahaha obviously']);
  assert.equal(ex[0].before.at(-1)?.texts[0], 'are you coming to the football match today?');
});

test('measures how a person texts', () => {
  const turns = toTurns(chat);
  const bo = measure('Bo', chat, turns, 9);
  assert.equal(bo.messages, 5);
  assert.equal(bo.burst, 1.7);
  assert.ok(bo.laughs.includes('hahaha'));
  assert.equal(bo.lowercaseShare, 1);
  assert.equal(bo.scripts.latin, 1);
  assert.equal(bo.samples.length, 5);
});

test('finds the past moments that look most like a new message', () => {
  const ex = exchangesOf(toTurns(chat), 'Bo');
  const best = similar(ex, 'football tonight?', 2);
  assert.equal(best.length, 2);
  assert.ok(best.every((e) => e.before.some((t) => t.texts.join(' ').includes('football'))));
  // Nothing in common: the most recent exchanges are used instead.
  assert.equal(similar(ex, 'zzz', 1)[0], ex[2]);
});

test('splits a reply into messages and works out who said what', () => {
  const one = parseReply('"oi"\n\nk xa?', ['Bo Lee'], false, 1000);
  assert.deepEqual(one.map((m) => [m.sender, m.text]), [['Bo Lee', 'oi'], ['Bo Lee', 'k xa?']]);
  // Groups: names (or first names) pick the sender; lines for anyone else are dropped.
  const group = parseReply('Bo: hi\nAva Stone: hello\nMe: not allowed\nsame person again', ['Bo Lee', 'Ava Stone'], true, 1000);
  assert.deepEqual(group.map((m) => [m.sender, m.text]), [['Bo Lee', 'hi'], ['Ava Stone', 'hello'], ['Ava Stone', 'same person again']]);
});

test('finds the moments that answer a question, with the messages around them', () => {
  const school = [
    msg('Me', 'hi', 0),
    msg('Bo', 'how was your day', 1),
    msg('Me', 'which school did you go to again', 5000),
    msg('Bo', 'st xavier, then the schools in town', 5001),
    msg('Me', 'nice', 5002),
    msg('Bo', 'lunch?', 90000),
  ];
  const idx = buildIndex(school);
  const found = findExcerpts(idx, [{ word: 'school', weight: 1 }], 10_000);
  assert.equal(found.length, 1);
  // "school" also finds "schools"; the hit comes with the talk around it, not the next day's.
  assert.ok(found[0].lines.some((l) => l.text.startsWith('st xavier')));
  assert.ok(!found[0].lines.some((l) => l.text === 'lunch?'));
  assert.deepEqual(findExcerpts(idx, [{ word: 'zzz', weight: 1 }], 10_000), []);
  assert.deepEqual(findExcerpts(idx, [{ word: 'school', weight: 1 }], 10), [], 'nothing past the size limit');
});

test('cuts the whole chat into numbered parts that leave nothing out', () => {
  const many = Array.from({ length: 200 }, (_, i) => msg(i % 2 ? 'Bo' : 'Me', `message number ${i} with some words`, i * 600));
  const idx = buildIndex(many);
  const parts = chatParts(idx, 1500);
  assert.ok(parts.length > 1, 'a long chat needs several parts');
  assert.ok(parts.every((p) => p.text.length <= 1500));
  assert.deepEqual(parts.flatMap((p) => p.lines.map((l) => l.index)), idx.lines.map((l) => l.index), 'every message, once, in order');
  assert.match(parts[0].text, /^--- \d+ \w+ \d{4} ---\n#0 Me: message number 0/);
});

test('reads the notes the AI took, and drops message numbers it made up', () => {
  const notes = parseNotes('Here you go:\n- Bo went to St Xavier (#12, #14)\n* Bo likes football #99\n- also #13 and #500', new Set([12, 13, 14]));
  assert.deepEqual(notes, [
    { text: 'Bo went to St Xavier', refs: [12, 14] },
    { text: 'Bo likes football', refs: [] },
    { text: 'also and', refs: [13] },
  ]);
  assert.deepEqual(parseNotes('NONE', new Set([1])), []);
});

// ---------------------------------------------------------------- with the sample exports

let store: InstanceType<typeof Store>;
before(() => {
  store = new Store();
  store.load();
});

const someChat = () => {
  const t = store.threadList('messenger').find((s) => !s.isGroup && s.messageCount > 2);
  assert.ok(t, 'a one-to-one chat exists');
  return t;
};

test('profiles a chat from the sample export', () => {
  const t = someChat();
  const p = profile(store, t.id)!;
  assert.equal(p.owner, 'Sam Owner');
  assert.ok(p.people.length >= 1);
  assert.ok(!p.people.some((x) => x.name === 'Sam Owner'), 'you are never simulated');
  assert.deepEqual(p.notes, {});
  assert.equal(p.notesFresh, false);
});

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of gen) out.push(x);
  return out;
}

test('echo mode answers with a real reply, without any AI', async () => {
  process.env.LLM_PROVIDER = 'echo';
  const t = someChat();
  const events = await collect(reply(store, t.id, { transcript: [{ sender: 'Sam Owner', text: 'hello', time: 1 }] }));
  const done = events.at(-1);
  assert.equal(done?.type, 'done');
  assert.ok(done?.type === 'done' && done.messages!.length >= 1);
  assert.ok(done?.type === 'done' && done.messages!.every((m) => m.sender !== 'Sam Owner'));
  delete process.env.LLM_PROVIDER;
});

test('echo mode answers a question with the matching messages, without any AI', async () => {
  process.env.LLM_PROVIDER = 'echo';
  const t = someChat();
  const word = store.thread(t.id)!.messages.map((m) => m.text ?? '').join(' ').match(/[a-z]{5,}/i)![0];
  const events = await collect(ask(store, t.id, { question: `what about ${word}?`, history: [] }));
  const sources = events.find((e) => e.type === 'sources');
  assert.ok(sources?.type === 'sources' && sources.sources.length >= 1);
  assert.ok(sources.sources.every((s, i) => s.n === i + 1 && s.index >= 0));
  assert.equal(events.at(-1)?.type, 'done');
  delete process.env.LLM_PROVIDER;
});

// ---------------------------------------------------------------- a stand-in AI server

let server: http.Server;
let lastBody: { messages: { role: string; content: string }[]; max_tokens?: number; reasoning_effort?: string } | null = null;
let strict = false; // turns down fields it does not know, as some servers do
let calls = 0;
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'nomic-embed' }, { id: 'tiny-chat' }] }));
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      lastBody = JSON.parse(body);
      calls++;
      if (strict && lastBody?.reasoning_effort) return res.writeHead(400).end('unknown field');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      // A reasoning model: its thinking arrives split across chunks and must not show.
      for (const piece of ['<thi', 'nk>secret plan</th', 'ink>ya', ' ya\nha', 'haha']) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
      }
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
});
after(() => server.close());

test('streams an answer from a local server and drops the thinking', async () => {
  process.env.LLM_PROVIDER = 'local';
  process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const text = (await collect(streamChat({ system: 'be Bo', messages: [{ role: 'user', content: 'hi' }] }))).join('');
  assert.equal(text, 'ya ya\nhahaha');
  assert.equal(lastBody?.messages[0].content, 'be Bo');
  assert.equal(lastBody?.max_tokens, undefined, 'no output budget is sent');

  assert.equal(lastBody?.reasoning_effort, undefined, 'thinking is left alone unless asked');

  // Thinking can be switched off; a server that does not know how is asked again without it, once.
  const quick = () => collect(streamChat({ system: '', messages: [{ role: 'user', content: 'hi' }], think: false }));
  await quick();
  assert.equal(lastBody?.reasoning_effort, 'none');
  strict = true;
  calls = 0;
  assert.equal((await quick()).join(''), 'ya ya\nhahaha');
  assert.equal(calls, 2);
  await quick();
  assert.equal(calls, 3, 'remembered');
  strict = false;

  const t = someChat();
  const events = await collect(reply(store, t.id, { transcript: [{ sender: 'Sam Owner', text: 'coming?', time: 1 }] }));
  const done = events.at(-1);
  assert.ok(done?.type === 'done');
  assert.deepEqual(done.messages!.map((m) => m.text), ['ya ya', 'hahaha']);
  // The prompt carries the person's measured style and real examples.
  assert.match(lastBody!.messages[0].content, /TEXTS \(measured from \d+ real messages\)/);
  assert.equal(lastBody!.messages.at(-1)?.content, 'coming?');
  delete process.env.LLM_PROVIDER;
  delete process.env.LLM_BASE_URL;
});

test('answers a question after reading the whole chat, part by part, with a local server', async () => {
  process.env.LLM_PROVIDER = 'local';
  process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const t = someChat();
  const events = await collect(ask(store, t.id, { question: 'who is more outgoing?', history: [{ question: 'hi?', answer: 'hello [1]' }] }));
  assert.ok(events.some((e) => e.type === 'status' && /^Reading part 1 of \d+/.test(e.text)));
  const progress = events.filter((e) => e.type === 'progress');
  assert.ok(progress.length >= 2 && progress.at(-1)?.type === 'progress' && progress.at(-1)!.done === progress.at(-1)!.total, 'progress ends full');
  const done = events.at(-1);
  assert.ok(done?.type === 'done');
  assert.equal(done.answer, 'ya ya\nhahaha');
  // The answer prompt holds the people overview, the notes and the rules; old citations are dropped.
  const system = lastBody!.messages[0].content;
  assert.match(system, /PEOPLE \(numbers measured/);
  assert.match(system, /NOTES FROM READING THE WHOLE CHAT/);
  assert.deepEqual(lastBody!.messages.slice(1).map((m) => m.content), ['hi?', 'hello', 'who is more outgoing?']);
  delete process.env.LLM_PROVIDER;
  delete process.env.LLM_BASE_URL;
});
