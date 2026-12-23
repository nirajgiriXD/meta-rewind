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
const { status, streamChat } = await import('../server/sim/llm.ts');
const { readParts } = await import('../server/saved.ts');
const { ask, buildIndex, chatParts, fewAtOnce, findExcerpts, parseNotes, parsePick, shortNames } = await import('../server/sim/ask.ts');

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
  assert.match(parts[0].text, /^--- \d+ \w+ \d{4} ---\n#1 Me: message number 0/);
  for (const p of parts) assert.deepEqual([...p.rows], p.lines.map((l, i) => [i + 1, l.index]), 'row numbers lead back to the messages');
});

test('puts messages sent in a row on one row, and shortens names', () => {
  const burst = [msg('Bo Lee', 'hey', 0), msg('Bo Lee', 'are you free tonight', 1), msg('Bo Lee', 'or not', 2), msg('Ava Stone', 'yes', 3), msg('Ava Stone', 'why', 60)];
  const [part, ...rest] = chatParts(buildIndex(burst), 1500, shortNames(['Bo Lee', 'Ava Stone']));
  assert.equal(rest.length, 0);
  assert.deepEqual(part.text.split('\n').slice(1), ['#1 B: hey / are you free tonight / or not', '#2 A: yes', '#3 A: why']);
  assert.deepEqual([...part.rows], [[1, 1], [2, 3], [3, 4]], 'a row points at the message that says the most');
  assert.equal(part.lines.length, 5);
  assert.deepEqual([...shortNames(['Bo Lee', 'Ben Ray']).values()], ['Bo', 'Ben'], 'same first letter');
  assert.deepEqual([...shortNames(['Bo Lee', 'Bo Ray', 'Ava Stone']).values()], ['Bo Lee', 'Bo Ray', 'Ava Stone'], 'same first name');
});

test('runs a few jobs at once, and tries a failed one again on its own', async () => {
  let now = 0;
  let most = 0;
  const tries = [0, 0, 0, 0, 0, 0];
  const jobs = tries.map((_, i) => async () => {
    most = Math.max(most, ++now);
    const alone = now === 1;
    await new Promise((r) => setTimeout(r, 5));
    now--;
    if (++tries[i] === 1 && i === 2) throw new Error('no room');
    if (tries[i] === 2) assert.ok(alone, 'tried again alone');
    return i * 10;
  });
  const got = await collect(fewAtOnce(jobs, 3));
  assert.deepEqual(got.map((r) => [r.i, r.value]).sort((a, b) => a[0] - b[0]), [[0, 0], [1, 10], [2, 20], [3, 30], [4, 40], [5, 50]]);
  assert.equal(most, 3);
  assert.deepEqual(tries, [1, 1, 2, 1, 1, 1]);
  await assert.rejects(collect(fewAtOnce([async () => { throw new Error('broken'); }], 3)), /broken/);
  // Stopping stops the jobs that are running too.
  const stop = new AbortController();
  const waiting = collect(fewAtOnce([0, 1].map(() => (s: AbortSignal) => new Promise<number>((_, no) => s.addEventListener('abort', () => no(new Error('stopped'))))), 2, stop.signal));
  stop.abort();
  assert.deepEqual(await waiting, []);
});

test('reads the notes the AI took, and drops message numbers it made up', () => {
  const notes = parseNotes('Here you go:\n- Bo went to St Xavier (#12, #14)\n* Bo likes football #99\n- also #13 and #500', new Set([12, 13, 14]));
  assert.deepEqual(notes, [
    { text: 'Bo went to St Xavier', refs: [12, 14] },
    { text: 'Bo likes football', refs: [] },
    { text: 'also and', refs: [13] },
  ]);
  assert.deepEqual(parseNotes('1. Bo moved (#12)\n2) Bo sings', new Set([12])), [{ text: 'Bo moved', refs: [12] }, { text: 'Bo sings', refs: [] }], 'numbered notes');
  assert.deepEqual(parseNotes('NONE', new Set([1])), []);
});

test('reads which notes the AI picked, and the words to search for', () => {
  const known = (n: number) => n <= 20;
  assert.deepEqual(parsePick('NOTES: 12, 5, 99, 12\nWORDS: school, Campus, the, padhna', known), { notes: [12, 5], words: ['school', 'campus', 'padhna'] });
  assert.deepEqual(parsePick('**NOTES:** NONE\n**WORDS:** NONE', known), { notes: [], words: [] });
  assert.deepEqual(parsePick('I am not sure 4', known), { notes: [], words: [] });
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
let reading = ''; // the answer to a reading prompt
let reads = 0;
let endless = false; // keeps writing until the connection closes
let hungUp: Promise<void>;
let onHangUp = () => {};
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'nomic-embed' }, { id: 'tiny-chat' }] }));
    if (!req.url?.endsWith('/chat/completions')) return res.writeHead(404).end();
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      lastBody = JSON.parse(body);
      calls++;
      if (strict && lastBody?.reasoning_effort) return res.writeHead(400).end('unknown field');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (endless) {
        const t = setInterval(() => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'more' } }] })}\n\n`), 5);
        return res.on('close', () => { clearInterval(t); onHangUp(); });
      }
      if (reading && lastBody?.messages[1].content.includes('PART OF THE CHAT')) {
        reads++;
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reading } }] })}\n\n`);
        return res.end('data: [DONE]\n\n');
      }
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

test('reads the whole chat once, and answers every question from the saved notes', async () => {
  process.env.LLM_PROVIDER = 'local';
  process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const t = someChat();
  const question = { question: 'who is more outgoing?', history: [{ question: 'hi?', answer: 'hello [1]' }] };
  reading = 'sorry, what?'; // neither notes nor NONE: not kept
  await collect(ask(store, t.id, question));
  assert.equal(readParts(t.id).size, 0);
  reading = '- They greet each other (#1)';
  reads = 0;
  const events = await collect(ask(store, t.id, question));
  assert.ok(events.some((e) => e.type === 'status' && /^Reading the chat, only this once: part 1 of \d+/.test(e.text)));
  assert.ok(reads >= 1);
  assert.equal(readParts(t.id).size, reads);
  const progress = events.filter((e) => e.type === 'progress');
  assert.ok(progress.length >= 2 && progress.at(-1)?.type === 'progress' && progress.at(-1)!.done === progress.at(-1)!.total, 'progress ends full');
  const done = events.at(-1);
  assert.ok(done?.type === 'done');
  assert.equal(done.answer, 'ya ya\nhahaha');
  // The answer prompt holds the people overview, the notes and the rules; old citations are dropped.
  const system = lastBody!.messages[0].content;
  assert.match(system, /PEOPLE \(numbers measured/);
  assert.match(system, /NOTES FROM READING THE WHOLE CHAT/);
  assert.match(system, /\[1\] .*They greet each other/);
  assert.match(system, /MESSAGES FOUND BY SEARCHING/);
  assert.deepEqual(lastBody!.messages.slice(1).map((m) => m.content), ['hi?', 'hello', 'who is more outgoing?']);
  // The next question reads nothing again.
  reads = 0;
  const next = await collect(ask(store, t.id, { question: 'what do they do?', history: [] }));
  assert.equal(next.at(-1)?.type, 'done');
  assert.equal(reads, 0);
  assert.ok(!next.some((e) => e.type === 'status' && /^Reading/.test(e.text)));
  assert.match(lastBody!.messages[0].content, /They greet each other/);
  reading = '';
  delete process.env.LLM_PROVIDER;
  delete process.env.LLM_BASE_URL;
});

test('a model named by hand does not hide that the server is off', async () => {
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.LLM_PROVIDER = 'local';
  process.env.LLM_MODEL = 'my-model';
  process.env.LLM_BASE_URL = `${url}/v1`;
  assert.equal((await status()).model, 'my-model');
  process.env.LLM_BASE_URL = `${url}/no-list`; // answers, but has no list of models
  assert.equal((await status()).model, 'my-model');
  process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1'; // nothing runs here
  assert.equal((await status()).ok, false);
  delete process.env.LLM_MODEL;
  delete process.env.LLM_PROVIDER;
  delete process.env.LLM_BASE_URL;
});

test('stops the AI when nobody reads on', async () => {
  process.env.LLM_PROVIDER = 'local';
  process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  await status(); // look for the server again: the last test left another address
  const ask = { system: '', messages: [{ role: 'user' as const, content: 'hi' }] };
  calls = 0;
  assert.deepEqual(await collect(streamChat({ ...ask, signal: AbortSignal.abort() })), []);
  assert.equal(calls, 0, 'a stopped question is never sent');

  endless = true;
  hungUp = new Promise((r) => (onHangUp = r));
  for await (const piece of streamChat(ask)) {
    assert.equal(piece, 'more');
    break;
  }
  await hungUp;
  endless = false;
  delete process.env.LLM_PROVIDER;
  delete process.env.LLM_BASE_URL;
});
