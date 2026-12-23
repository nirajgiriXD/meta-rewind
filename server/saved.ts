// Reading and writing the app's own data (server/db.ts). The web app reaches it through
// app/api/saved/*; the AI code calls it directly for its notes.

import fs from 'node:fs';
import path from 'node:path';
import { db, tx } from './db.ts';
import { DATA_DIR } from './scan.ts';
import type { AskSource, SimMessage } from './sim/types.ts';
import type { Message } from './types.ts';

export type Prefs = Record<string, unknown>;

/** A question asked about a chat, and what came back. */
export interface SavedAsk {
  question: string;
  answer: string;
  sources: AskSource[];
  error?: string;
  asked?: number; // ms since 1970
}

/** An AI chat conversation: who the AI plays, and the simulated messages. */
export interface SavedSim {
  as: string[];
  messages: SimMessage[];
}

export interface SavedNotes {
  sig: string;
  model?: string;
  notes: Record<string, string>;
}

const MAX_ASK = 30; // questions kept per chat
const MAX_SIM = 2000; // simulated messages kept per chat
const MAX_TEXT = 20_000;

const json = <T>(s: string | null | undefined, fallback: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};
const str = (v: unknown, max = MAX_TEXT) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

// ---------------------------------------------------------------- settings

export function readPrefs(): Prefs {
  const rows = db().prepare('SELECT key, value FROM prefs').all() as { key: string; value: string }[];
  return Object.fromEntries(rows.map((r) => [r.key, json(r.value, null)]));
}

/** Sets each key; null or undefined takes it away. */
export function writePrefs(patch: Prefs): void {
  const d = db();
  const put = d.prepare('INSERT INTO prefs (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at');
  const drop = d.prepare('DELETE FROM prefs WHERE key = ?');
  tx(d, () => {
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === undefined) drop.run(key);
      else put.run(key, JSON.stringify(value), Date.now());
    }
  });
}

// ---------------------------------------------------------------- ask about this chat

export function cleanAsk(v: unknown): SavedAsk[] {
  return list(v)
    .map(obj)
    .filter((x) => typeof x.question === 'string' && x.question)
    .slice(-MAX_ASK)
    .map((x) => ({
      question: str(x.question, 2000),
      answer: str(x.answer),
      sources: list(x.sources).slice(0, 500).map(obj).map((s) => ({ n: num(s.n), index: num(s.index), sender: str(s.sender, 200), time: num(s.time), text: str(s.text, 400) })),
      ...(typeof x.error === 'string' && x.error ? { error: str(x.error, 2000) } : {}),
      ...(num(x.asked) ? { asked: num(x.asked) } : {}),
    }));
}

export function readAsk(threadId: string): SavedAsk[] {
  const rows = db().prepare('SELECT question, answer, sources, error, asked_at FROM ask_items WHERE thread_id = ? ORDER BY position').all(threadId) as {
    question: string;
    answer: string;
    sources: string;
    error: string | null;
    asked_at: number;
  }[];
  return rows.map((r) => ({ question: r.question, answer: r.answer, sources: json(r.sources, []), ...(r.error ? { error: r.error } : {}), asked: r.asked_at }));
}

/**
 * Points each source at its message again. A source keeps the message's place in the chat, and
 * places move when a newer export brings more messages.
 */
export function placeSources(items: SavedAsk[], messages: Message[], indexAt: (time: number) => number): SavedAsk[] {
  const place = (s: AskSource): AskSource => {
    const fits = (m: Message | undefined) => !!m && m.time === s.time && m.sender === s.sender;
    if (fits(messages[s.index])) return s;
    const same: number[] = [];
    for (let i = indexAt(s.time); messages[i]?.time === s.time; i++) if (fits(messages[i])) same.push(i);
    const start = s.text.slice(0, 40);
    const index = same.find((i) => messages[i].text?.includes(start)) ?? same[0];
    return index === undefined ? s : { ...s, index };
  };
  return items.map((x) => ({ ...x, sources: x.sources.map(place) }));
}

/** Replaces the chat's questions with these. */
export function writeAsk(threadId: string, items: SavedAsk[]): void {
  const d = db();
  const put = d.prepare('INSERT INTO ask_items (thread_id, position, question, answer, sources, error, asked_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  tx(d, () => {
    d.prepare('DELETE FROM ask_items WHERE thread_id = ?').run(threadId);
    items.forEach((x, i) => put.run(threadId, i, x.question, x.answer, JSON.stringify(x.sources), x.error ?? null, x.asked ?? Date.now()));
  });
}

// ---------------------------------------------------------------- AI chat

export function cleanSim(v: unknown): SavedSim {
  const o = obj(v);
  return {
    as: list(o.as).filter((x): x is string => typeof x === 'string').slice(0, 50),
    messages: list(o.messages)
      .map(obj)
      .filter((m) => typeof m.sender === 'string' && typeof m.text === 'string')
      .slice(-MAX_SIM)
      .map((m) => ({ sender: str(m.sender, 200), text: str(m.text), time: num(m.time) })),
  };
}

export function readSim(threadId: string): SavedSim | null {
  const d = db();
  const chat = d.prepare('SELECT players FROM sim_chats WHERE thread_id = ?').get(threadId) as { players: string } | undefined;
  if (!chat) return null;
  const messages = d.prepare('SELECT sender, text, time FROM sim_messages WHERE thread_id = ? ORDER BY position').all(threadId) as unknown as SimMessage[];
  return { as: json(chat.players, []), messages: messages.map((m) => ({ sender: m.sender, text: m.text, time: m.time })) };
}

/** Replaces the chat's AI conversation; an empty one is taken away. */
export function writeSim(threadId: string, s: SavedSim): void {
  const d = db();
  tx(d, () => {
    d.prepare('DELETE FROM sim_chats WHERE thread_id = ?').run(threadId); // its messages go with it
    if (!s.messages.length && !s.as.length) return;
    d.prepare('INSERT INTO sim_chats (thread_id, players, updated_at) VALUES (?, ?, ?)').run(threadId, JSON.stringify(s.as), Date.now());
    const put = d.prepare('INSERT INTO sim_messages (thread_id, position, sender, text, time) VALUES (?, ?, ?, ?, ?)');
    s.messages.forEach((m, i) => put.run(threadId, i, m.sender, m.text, m.time));
  });
}

// ---------------------------------------------------------------- the AI's notes about people

// Before the database, the notes were one JSON file per chat here.
const OLD_NOTES_DIR = path.join(DATA_DIR, '.cache', 'sim');
const oldNotesFile = (id: string) => path.join(OLD_NOTES_DIR, `${id.replace(/[^\w-]/g, '_')}.json`);

export function readNotes(threadId: string): SavedNotes | null {
  const row = db().prepare('SELECT sig, model, notes FROM person_notes WHERE thread_id = ?').get(threadId) as { sig: string; model: string | null; notes: string } | undefined;
  if (row) return { sig: row.sig, ...(row.model ? { model: row.model } : {}), notes: json(row.notes, {}) };
  // Notes from before the database: move them in, the first time they are wanted.
  const file = oldNotesFile(threadId);
  let old: SavedNotes;
  try {
    old = JSON.parse(fs.readFileSync(file, 'utf8')) as SavedNotes;
  } catch {
    return null;
  }
  if (typeof old?.sig !== 'string' || !old.notes || typeof old.notes !== 'object') return null;
  writeNotes(threadId, old);
  fs.rmSync(file, { force: true });
  try {
    fs.rmdirSync(OLD_NOTES_DIR); // only goes when empty
  } catch { /* other chats' notes are still there */ }
  return old;
}

export function writeNotes(threadId: string, saved: SavedNotes): void {
  db()
    .prepare('INSERT INTO person_notes (thread_id, sig, model, notes, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (thread_id) DO UPDATE SET sig = excluded.sig, model = excluded.model, notes = excluded.notes, updated_at = excluded.updated_at')
    .run(threadId, saved.sig, saved.model ?? null, JSON.stringify(saved.notes), Date.now());
}

// ---------------------------------------------------------------- what the AI read for "Ask"

/** Something the AI noted while reading, and the rows or messages that show it. */
export interface Note {
  text: string;
  refs: number[];
}

/** The notes on each part of the chat read so far, by the hash of the part's text. */
export function readParts(threadId: string): Map<string, Note[]> {
  const rows = db().prepare('SELECT hash, notes FROM read_parts WHERE thread_id = ?').all(threadId) as { hash: string; notes: string }[];
  return new Map(rows.map((r) => [r.hash, json<Note[]>(r.notes, [])]));
}

export function writePart(threadId: string, hash: string, notes: Note[]): void {
  db()
    .prepare('INSERT INTO read_parts (thread_id, hash, notes, read_at) VALUES (?, ?, ?, ?) ON CONFLICT (thread_id, hash) DO UPDATE SET notes = excluded.notes, read_at = excluded.read_at')
    .run(threadId, hash, JSON.stringify(notes), Date.now());
}

export function dropParts(threadId: string, hashes: string[]): void {
  const d = db();
  const drop = d.prepare('DELETE FROM read_parts WHERE thread_id = ? AND hash = ?');
  tx(d, () => hashes.forEach((h) => drop.run(threadId, h)));
}
