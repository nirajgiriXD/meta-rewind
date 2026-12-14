// Reads a whole chat and measures how each person texts, and finds the moments in it that
// look most like a new message. Plain code, no AI: it is fast, works on any chat size, and
// gives the AI facts instead of guesses.

import type { Message } from '../types.ts';
import type { PersonStyle } from './types.ts';

/** A run of messages one person sent in a row. */
export interface Turn {
  sender: string;
  texts: string[];
  start: number;
  end: number;
}

/** Something someone said, and how a person answered it, from the real chat. */
export interface Exchange {
  before: Turn[]; // what came just before (oldest first)
  reply: Turn;
}

// Messages closer together than this, from the same person, count as one turn.
const TURN_GAP = 20 * 60 * 1000;
// An answer that came later than this is a new conversation, not an answer.
const REPLY_GAP = 12 * 60 * 60 * 1000;

const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}']*/gu;
const EMOJI = /\p{Extended_Pictographic}/gu;
const LAUGH = /^(?:a?h+a+h+[ah]*|h+e+h+[eh]*|h+i+h+[ih]*|l+o+l+[ol]*|lmf?a+o+|rofl|x+d+|😂|🤣|😆|😹)$/iu;
const URL_ONLY = /^\s*https?:\/\/\S+\s*$/i;

// Very common words that say nothing about a person's style.
export const STOP = new Set(
  'the a an and or but to of in on at for is are was were be been it its this that i you he she we they me my your our their him her them so do did does not no yes ok okay just with from as by if then than there here what when where who how why can will would should could have has had am im u ur'.split(' '),
);

export function words(text: string): string[] {
  return (text.toLowerCase().match(WORD) ?? []).filter((w) => w.length > 1 || /\p{N}/u.test(w));
}

/** The text of a message, if it is something a person typed. */
export function typed(m: Message): string | null {
  if (m.kind === 'system' || m.kind === 'call' || m.kind === 'unsent') return null;
  const t = m.text?.trim();
  return t ? t : null;
}

export function toTurns(messages: Message[]): Turn[] {
  const turns: Turn[] = [];
  for (const m of messages) {
    const text = typed(m);
    if (!text) continue;
    const last = turns[turns.length - 1];
    if (last && last.sender === m.sender && m.time - last.end < TURN_GAP) {
      last.texts.push(text);
      last.end = m.time;
    } else turns.push({ sender: m.sender, texts: [text], start: m.time, end: m.time });
  }
  return turns;
}

/** Every time `person` answered someone else, with what came before. */
export function exchangesOf(turns: Turn[], person: string): Exchange[] {
  const out: Exchange[] = [];
  for (let i = 1; i < turns.length; i++) {
    const reply = turns[i];
    const prev = turns[i - 1];
    if (reply.sender !== person || prev.sender === person || reply.start - prev.end > REPLY_GAP) continue;
    const before = [prev];
    const earlier = turns[i - 2];
    if (earlier && earlier.sender !== person && prev.start - earlier.end < REPLY_GAP) before.unshift(earlier);
    out.push({ before, reply });
  }
  return out;
}

function top<T>(counts: Map<T, number>, n: number, min = 1): T[] {
  return [...counts].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}

function bump<T>(m: Map<T, number>, k: T, by = 1) {
  m.set(k, (m.get(k) ?? 0) + by);
}

/** Real messages spread over the whole chat, with more from recent times (people change). */
function spread(texts: string[], n: number): string[] {
  const pool = texts.filter((t) => !URL_ONLY.test(t) && t.length <= 300);
  if (pool.length <= n) return pool;
  const cut = Math.floor(pool.length * 0.7);
  const pick = (from: string[], k: number) => {
    const step = from.length / k;
    return Array.from({ length: k }, (_, i) => from[Math.floor(i * step + step / 2)]);
  };
  const recent = Math.min(pool.length - cut, Math.round(n * 0.6));
  return [...pick(pool.slice(0, cut), n - recent), ...pick(pool.slice(cut), recent)];
}

export function measure(name: string, messages: Message[], turns: Turn[], allTexts: number): PersonStyle {
  const texts = messages.filter((m) => m.sender === name).map(typed).filter((t): t is string => !!t);
  const n = texts.length || 1;
  const mine = new Map<string, number>();
  const emojis = new Map<string, number>();
  const laughs = new Map<string, number>();
  const pairs = new Map<string, number>();
  let wordTotal = 0;
  let short = 0;
  let withEmoji = 0;
  let lower = 0;
  let questions = 0;
  const letters = { latin: 0, devanagari: 0, other: 0 };
  for (const t of texts) {
    const ws = words(t);
    wordTotal += ws.length;
    if (ws.length <= 3) short++;
    const es = t.match(EMOJI) ?? [];
    if (es.length) withEmoji++;
    for (const e of es) bump(emojis, e);
    if (/\p{L}/u.test(t) && t === t.toLowerCase()) lower++;
    if (t.includes('?')) questions++;
    for (const raw of t.split(/\s+/)) {
      const tok = raw.replace(/[^\p{L}\p{Extended_Pictographic}]/gu, '');
      if (tok && LAUGH.test(tok)) bump(laughs, tok.toLowerCase().length > 8 ? tok.toLowerCase().slice(0, 8) : tok.toLowerCase());
    }
    for (const w of ws) bump(mine, w);
    for (let i = 1; i < ws.length; i++) {
      if (STOP.has(ws[i - 1]) && STOP.has(ws[i])) continue;
      bump(pairs, `${ws[i - 1]} ${ws[i]}`);
    }
    for (const ch of t) {
      if (/\p{Script=Latin}/u.test(ch)) letters.latin++;
      else if (/\p{Script=Devanagari}/u.test(ch)) letters.devanagari++;
      else if (/\p{L}/u.test(ch)) letters.other++;
    }
  }
  // Words this person leans on: used often, and more by them than by the rest of the chat.
  const everyone = new Map<string, number>();
  for (const m of messages) for (const w of words(typed(m) ?? '')) bump(everyone, w);
  const lean = new Map<string, number>();
  for (const [w, c] of mine) {
    if (c < 3 || STOP.has(w) || /^\d+$/.test(w) || LAUGH.test(w)) continue;
    lean.set(w, c * (c / (everyone.get(w) ?? c)));
  }
  const theirTurns = turns.filter((t) => t.sender === name);
  const letterSum = letters.latin + letters.devanagari + letters.other || 1;
  const r = (x: number) => Math.round(x * 100) / 100;
  return {
    name,
    messages: texts.length,
    share: r(texts.length / (allTexts || 1)),
    avgWords: Math.round((wordTotal / n) * 10) / 10,
    shortShare: r(short / n),
    burst: Math.round((theirTurns.reduce((s, t) => s + t.texts.length, 0) / (theirTurns.length || 1)) * 10) / 10,
    emojiShare: r(withEmoji / n),
    topEmojis: top(emojis, 8, 2),
    laughs: top(laughs, 4, 2),
    words: top(lean, 20),
    phrases: top(pairs, 10, 3),
    lowercaseShare: r(lower / n),
    questionShare: r(questions / n),
    scripts: { latin: r(letters.latin / letterSum), devanagari: r(letters.devanagari / letterSum), other: r(letters.other / letterSum) },
    samples: spread(texts, 40),
  };
}

/**
 * The past exchanges whose lead-in looks most like `query` (BM25 over the words), best first.
 * When nothing matches, the most recent exchanges are used, so the AI always has real examples.
 */
export function similar(exchanges: Exchange[], query: string, k: number): Exchange[] {
  if (!exchanges.length) return [];
  const docs = exchanges.map((e) => words(e.before.map((t) => t.texts.join(' ')).join(' ')));
  const avg = docs.reduce((s, d) => s + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) bump(df, w);
  const q = [...new Set(words(query))];
  const N = docs.length;
  const scored = docs.map((d, i) => {
    const tf = new Map<string, number>();
    for (const w of d) bump(tf, w);
    let s = 0;
    for (const w of q) {
      const f = tf.get(w);
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.length / avg))));
    }
    // A little nudge toward recent exchanges, so two equal matches favor how they text now.
    return { i, s: s > 0 ? s + (i / N) * 0.3 : 0 };
  });
  const hits = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.i);
  for (let i = N - 1; hits.length < Math.min(k, N) && i >= 0; i--) if (!hits.includes(i)) hits.push(i);
  return hits.map((i) => exchanges[i]);
}
