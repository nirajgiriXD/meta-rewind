// The chat simulator: talk to an AI copy of the people in one of your chats.
//
// 1. measure  - code reads the whole chat and measures how each person texts (persona.ts)
// 2. notes    - the local AI reads samples of each person once and writes short notes; saved
//               in data/.cache/sim so this runs once per chat (and again when the chat changes)
// 3. reply    - for each new message, the most similar real moments are looked up, and the
//               AI answers as that person, given their measured style, its notes, those real
//               examples and the end of the real chat
//
// The app owns everything: the AI only writes text, and nothing it writes goes into the export.

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../scan.ts';
import type { Store } from '../store.ts';
import type { Message, ThreadSummary } from '../types.ts';
import { complete, isEcho, streamChat, type ChatTurn } from './llm.ts';
import { exchangesOf, measure, similar, toTurns, typed, type Exchange, type Turn } from './persona.ts';
import type { ChatProfile, PersonStyle, SimEvent, SimMessage } from './types.ts';

export interface Measured {
  sig: string;
  profile: Omit<ChatProfile, 'notes' | 'notesFresh'>;
  turns: Turn[];
  exchanges: Map<string, Exchange[]>;
  owner: string; // how you appear as a sender in this chat
}

const NOTES_DIR = path.join(DATA_DIR, '.cache', 'sim');
const MAX_PEOPLE_NOTES = 6;
const g = globalThis as typeof globalThis & { __metaRewindSim?: Map<string, Measured> };
const measured = (g.__metaRewindSim ??= new Map());

const sigOf = (s: ThreadSummary) => `${s.messageCount}:${s.lastTime ?? 0}`;

export function load(store: Store, id: string): Measured | null {
  const t = store.thread(id);
  if (!t) return null;
  const sig = sigOf(t.summary);
  const hit = measured.get(id);
  if (hit?.sig === sig) return hit;
  const msgs: Message[] = t.messages;
  const isOwner = (n: string) => store.ownerNames.has(n);
  const counts = new Map<string, number>();
  for (const m of msgs) if (typed(m)) counts.set(m.sender, (counts.get(m.sender) ?? 0) + 1);
  const textMessages = [...counts.values()].reduce((a, b) => a + b, 0);
  const owner = [...counts].filter(([n]) => isOwner(n)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? store.ownerDisplay;
  const others = [...new Set([...t.summary.participants.filter((p) => !isOwner(p)), ...[...counts.keys()].filter((n) => !isOwner(n))])]
    .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
  const turns = toTurns(msgs);
  const people = others.filter((n) => counts.get(n)).map((n) => measure(n, msgs, turns, textMessages));
  const m: Measured = {
    sig,
    owner,
    turns,
    exchanges: new Map(people.map((p) => [p.name, exchangesOf(turns, p.name)])),
    profile: {
      threadId: id,
      title: t.summary.title,
      owner,
      isGroup: t.summary.isGroup,
      textMessages,
      people,
      you: counts.get(owner) ? measure(owner, msgs, turns, textMessages) : null,
    },
  };
  measured.set(id, m);
  return m;
}

// ---------------------------------------------------------------- notes (saved per chat)

interface SavedNotes {
  sig: string;
  model?: string;
  notes: Record<string, string>;
}

const notesFile = (id: string) => path.join(NOTES_DIR, `${id.replace(/[^\w-]/g, '_')}.json`);

export function readNotes(id: string): SavedNotes | null {
  try {
    return JSON.parse(fs.readFileSync(notesFile(id), 'utf8')) as SavedNotes;
  } catch {
    return null;
  }
}

function writeNotes(id: string, saved: SavedNotes) {
  fs.mkdirSync(NOTES_DIR, { recursive: true });
  const file = notesFile(id);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(saved, null, 1));
  fs.renameSync(`${file}.tmp`, file);
}

export function profile(store: Store, id: string): ChatProfile | null {
  const m = load(store, id);
  if (!m) return null;
  const saved = readNotes(id);
  return { ...m.profile, notes: saved?.notes ?? {}, notesFresh: !!saved && saved.sig === m.sig };
}

function styleLines(p: PersonStyle): string[] {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const lines = [
    `- Usually ${p.avgWords} words per message; ${pct(p.shortShare)} of messages are 3 words or fewer.`,
    `- Sends about ${p.burst} message${p.burst >= 1.5 ? 's' : ''} in a row before waiting.`,
  ];
  const { latin, devanagari } = p.scripts;
  if (devanagari > 0.6) lines.push('- Writes mostly in Devanagari script.');
  else if (devanagari > 0.1) lines.push(`- Mixes scripts: ${pct(latin)} Latin letters, ${pct(devanagari)} Devanagari.`);
  if (p.emojiShare >= 0.03) lines.push(`- Uses emoji in ${pct(p.emojiShare)} of messages${p.topEmojis.length ? `, mostly ${p.topEmojis.slice(0, 6).join(' ')}` : ''}.`);
  else lines.push('- Almost never uses emoji.');
  if (p.laughs.length) lines.push(`- Laughs like: ${p.laughs.join(', ')}.`);
  if (p.lowercaseShare >= 0.6) lines.push('- Types in lowercase, no capital letters.');
  if (p.questionShare >= 0.25) lines.push('- Asks a lot of questions.');
  if (p.words.length) lines.push(`- Words they use a lot: ${p.words.slice(0, 18).join(', ')}.`);
  if (p.phrases.length) lines.push(`- Phrases they repeat: ${p.phrases.slice(0, 8).map((x) => `"${x}"`).join(', ')}.`);
  return lines;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const turnText = (t: Turn) => t.texts.map((x) => clip(x, 220)).join('\n');

/** Reads the chat once with the local AI and saves short notes about each person. */
export async function* understand(store: Store, id: string, signal?: AbortSignal): AsyncGenerator<SimEvent> {
  const m = load(store, id);
  if (!m) return yield { type: 'error', error: 'Chat not found' };
  if (isEcho()) return yield { type: 'done', notes: {} };
  const people = m.profile.people.filter((p) => p.messages >= 5).slice(0, MAX_PEOPLE_NOTES);
  const notes: Record<string, string> = {};
  for (const [i, p] of people.entries()) {
    yield { type: 'progress', person: p.name, done: i, total: people.length };
    const ex = m.exchanges.get(p.name) ?? [];
    const step = Math.max(1, Math.floor(ex.length / 14));
    const examples = ex.filter((_, k) => k % step === 0).slice(-14);
    const allTexts = m.turns.filter((t) => t.sender === p.name).flatMap((t) => t.texts);
    const sample = pickEven(allTexts, 140);
    const prompt = [
      `This is a private chat between ${m.owner} and ${m.profile.isGroup ? `a group: ${m.profile.people.map((x) => x.name).join(', ')}` : p.name}.`,
      `It has ${m.profile.textMessages} text messages. ${p.name} wrote ${p.messages} of them.`,
      '',
      `REAL MESSAGES FROM ${p.name} (oldest first):`,
      ...sample.map((s) => `- ${clip(s, 200)}`),
      '',
      'REAL EXCHANGES:',
      ...examples.flatMap((e) => [...e.before.map((t) => `${t.sender}: ${turnText(t)}`), `${p.name}: ${turnText(e.reply)}`, '---']),
      '',
      `Write 6 to 10 short bullet points about ${p.name} as a person in this chat, so someone could text exactly like them:`,
      `what they call ${m.owner}, their tone and mood, what they usually talk about, how they answer questions and plans,`,
      'how they joke, how they show care or annoyance, their language mix and spelling habits.',
      'Only say what the messages show. Bullets only, no heading, no closing remark.',
    ].join('\n');
    try {
      const text = await complete({
        system: 'You read private chat history to help simulate how one person texts. Be specific and factual. Write in English.',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
        signal,
      });
      if (signal?.aborted) return;
      notes[p.name] = text.split('\n').map((l) => l.trim()).filter((l) => /^[-*•\d]/.test(l)).map((l) => `- ${l.replace(/^([-*•]|\d+[.)])\s*/, '')}`).join('\n') || text;
    } catch (e) {
      return yield { type: 'error', error: (e as Error).message };
    }
  }
  writeNotes(id, { sig: m.sig, notes });
  yield { type: 'progress', person: '', done: people.length, total: people.length };
  yield { type: 'done', notes };
}

function pickEven<T>(items: T[], n: number): T[] {
  if (items.length <= n) return items;
  const step = items.length / n;
  return Array.from({ length: n }, (_, i) => items[Math.floor(i * step)]);
}

// ---------------------------------------------------------------- replies

const REAL_TAIL_TURNS = 24;
const EXAMPLES = 8;

/** Who answers: the people you picked, or everyone else in the chat. */
function cast(m: Measured, as: string[] | undefined): PersonStyle[] {
  const picked = m.profile.people.filter((p) => !as?.length || as.includes(p.name));
  return picked.length ? picked : m.profile.people.slice(0, 1);
}

function buildPrompt(m: Measured, players: PersonStyle[], notes: Record<string, string>, query: string): string {
  const group = m.profile.isGroup;
  const names = players.map((p) => p.name);
  const lines: string[] = [];
  if (players.length === 1) {
    const p = players[0];
    lines.push(
      `You are ${p.name}, texting with ${m.owner}${group ? ` in the group chat "${m.profile.title}"` : ''}.`,
      `This conversation continues their real chat. Reply exactly the way ${p.name} would: same language and spelling, same length, same mood, same emoji and laugh habits, same nicknames.`,
    );
  } else {
    lines.push(
      `You play these people in the group chat "${m.profile.title}": ${names.join(', ')}. ${m.owner} is the one writing to you.`,
      'This conversation continues their real chat. Each person replies exactly the way they really text.',
    );
  }
  for (const p of players) {
    lines.push('', `HOW ${p.name.toUpperCase()} TEXTS (measured from ${p.messages} real messages):`, ...styleLines(p));
    if (notes[p.name]) lines.push('', `WHAT ${p.name.toUpperCase()} IS LIKE (from reading the chat):`, notes[p.name]);
    lines.push('', `REAL MESSAGES ${p.name.toUpperCase()} SENT:`, ...p.samples.slice(-25).map((s) => `- ${clip(s, 160)}`));
  }
  const examples = players.flatMap((p) => similar(m.exchanges.get(p.name) ?? [], query, players.length > 1 ? 4 : EXAMPLES));
  if (examples.length) {
    lines.push('', 'REAL MOMENTS FROM THIS CHAT THAT LOOK LIKE NOW (what was said, then the real answer):');
    for (const e of examples) {
      for (const t of e.before) lines.push(`${t.sender}: ${turnText(t)}`);
      lines.push(`${e.reply.sender}: ${turnText(e.reply)}`, '---');
    }
  }
  lines.push(
    '',
    'RULES:',
    '- You are texting, not writing. Match the real examples above, not how an assistant writes.',
    '- Never say or hint that you are an AI or a simulation. Never explain, never add notes or quotes.',
    '- Do not repeat an example word for word; answer what was just said, the way they would.',
    '- Short is fine. If they would send several messages in a row, put each message on its own line.',
    '- Do not invent big life events. If you do not know something, answer vaguely the way they would.',
  );
  if (players.length > 1 || group) {
    lines.push(`- Start every line with the sender's name and a colon, like "${names[0]}: …". Only ${names.join(', ')} may speak. Usually only one or two of them answer.`);
  } else {
    lines.push(`- Write only ${players[0].name}'s next message(s). No name label.`);
  }
  return lines.join('\n');
}

/** The end of the real chat plus the simulated messages, as chat turns for the model. */
function history(m: Measured, sim: SimMessage[], labelled: boolean, players: Set<string>): ChatTurn[] {
  const tail = m.turns.slice(-REAL_TAIL_TURNS).map((t) => ({ sender: t.sender, text: t.texts.join('\n') }));
  const all = [...tail, ...sim.map((s) => ({ sender: s.sender, text: s.text }))];
  const out: ChatTurn[] = [];
  for (const x of all) {
    const role = players.has(x.sender) ? 'assistant' : 'user';
    const content = labelled ? x.text.split('\n').map((l) => `${x.sender}: ${l}`).join('\n') : x.text;
    const last = out[out.length - 1];
    if (last?.role === role) last.content += `\n${content}`;
    else out.push({ role, content });
  }
  // Chat templates want the user to speak first.
  if (out[0]?.role === 'assistant') out.unshift({ role: 'user', content: '(the chat continues)' });
  return out;
}

/** Splits the model's text into messages, and works out who said each line in a group. */
export function parseReply(text: string, players: string[], labelled: boolean, now: number): SimMessage[] {
  const byName = new Map<string, string>();
  for (const n of players) {
    byName.set(n.toLowerCase(), n);
    const first = n.split(/\s+/)[0].toLowerCase();
    if (!byName.has(first)) byName.set(first, n);
  }
  const out: SimMessage[] = [];
  let speaker = players[0];
  for (let line of text.split('\n')) {
    line = line.trim();
    if (!line) continue;
    const m = /^\**([^:*]{1,40}?)\**\s*:\s*(.*)$/.exec(line);
    if (m && byName.has(m[1].trim().toLowerCase())) {
      speaker = byName.get(m[1].trim().toLowerCase())!;
      line = m[2].trim();
    } else if (m && labelled && /^[\p{Lu}][\p{L} .'-]*$/u.test(m[1].trim())) {
      continue; // a label for someone the AI may not play (often you): drop the line
    }
    line = line.replace(/^["“](.*)["”]$/, '$1').trim();
    if (line) out.push({ sender: speaker, text: line, time: now + out.length });
  }
  return out.slice(0, 8);
}

export async function* reply(
  store: Store,
  id: string,
  input: { as?: string[]; transcript: SimMessage[] },
  signal?: AbortSignal,
): AsyncGenerator<SimEvent> {
  const m = load(store, id);
  if (!m) return yield { type: 'error', error: 'Chat not found' };
  if (!m.profile.people.length) return yield { type: 'error', error: 'Nobody else wrote text messages in this chat, so there is no one to simulate.' };
  const players = cast(m, input.as);
  const names = players.map((p) => p.name);
  const sim = input.transcript.slice(-40);
  const lastYou = [...sim].reverse().find((s) => !names.includes(s.sender));
  const query = sim.slice(-3).map((s) => s.text).join(' ') || lastYou?.text || '';

  if (isEcho()) {
    // No AI: answer with the closest real reply.
    const best = players
      .map((p) => similar(m.exchanges.get(p.name) ?? [], query, 1)[0])
      .filter((e): e is Exchange => !!e)[0];
    const texts = best ? best.reply.texts : ['…'];
    return yield { type: 'done', messages: texts.map((text, i) => ({ sender: best?.reply.sender ?? names[0], text, time: Date.now() + i })) };
  }

  const labelled = players.length > 1 || m.profile.isGroup;
  const notes = readNotes(id)?.notes ?? {};
  yield { type: 'status', text: 'typing' };
  let text = '';
  try {
    for await (const piece of streamChat({
      system: buildPrompt(m, players, notes, query),
      messages: history(m, sim, labelled, new Set(names)),
      signal,
      temperature: 0.85,
      maxChars: 1500,
    })) {
      text += piece;
      yield { type: 'delta', text: piece };
    }
  } catch (e) {
    return yield { type: 'error', error: (e as Error).message };
  }
  if (signal?.aborted) return;
  const messages = parseReply(text, names, labelled, Date.now());
  if (!messages.length) return yield { type: 'error', error: 'The AI did not write a reply. Try again, or load a different model.' };
  yield { type: 'done', messages };
}

/** Streams simulator events to the browser as server-sent events. */
export function eventStream(events: AsyncGenerator<SimEvent>): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await events.next();
        if (done) return controller.close();
        controller.enqueue(enc.encode(`data: ${JSON.stringify(value)}\n\n`));
      } catch (e) {
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: 'error', error: (e as Error).message })}\n\n`));
        controller.close();
      }
    },
    async cancel() {
      await events.return(undefined);
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
}
