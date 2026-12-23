// The app's own data, in one SQLite file next to your exports: data/meta-rewind.db.
//
// Everything you do in the app is kept here: settings (theme, pane widths), the chat you last
// opened, the questions you asked about a chat, your AI chat conversations, and the notes the
// AI wrote about people ("Read the chat") and about each part of a chat ("Ask about this chat"). Your exports themselves are only ever read.
//
// Uses node:sqlite, which ships with Node, so there is nothing to install. Each change to the
// tables is one more entry in MIGRATIONS; PRAGMA user_version records how many have run.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './scan.ts';

export const DB_FILE = path.join(DATA_DIR, 'meta-rewind.db');

const MIGRATIONS: string[] = [
  `
  CREATE TABLE prefs (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,              -- JSON
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE ask_items (
    thread_id  TEXT NOT NULL,
    position   INTEGER NOT NULL,
    question   TEXT NOT NULL,
    answer     TEXT NOT NULL DEFAULT '',
    sources    TEXT NOT NULL DEFAULT '[]', -- JSON: AskSource[]
    error      TEXT,
    asked_at   INTEGER NOT NULL,
    PRIMARY KEY (thread_id, position)
  );
  CREATE TABLE sim_chats (
    thread_id  TEXT PRIMARY KEY,
    players    TEXT NOT NULL DEFAULT '[]', -- JSON: who the AI plays, empty = everyone
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE sim_messages (
    thread_id  TEXT NOT NULL REFERENCES sim_chats (thread_id) ON DELETE CASCADE,
    position   INTEGER NOT NULL,
    sender     TEXT NOT NULL,
    text       TEXT NOT NULL,
    time       INTEGER NOT NULL,
    PRIMARY KEY (thread_id, position)
  );
  CREATE TABLE person_notes (
    thread_id  TEXT PRIMARY KEY,
    sig        TEXT NOT NULL,              -- which version of the chat they were written for
    model      TEXT,
    notes      TEXT NOT NULL,              -- JSON: { person: notes }
    updated_at INTEGER NOT NULL
  );
  `,
  `
  CREATE TABLE read_parts (                -- what the AI noted while reading a chat for "Ask"
    thread_id  TEXT NOT NULL,
    hash       TEXT NOT NULL,              -- of the part's text: a changed part is read again
    notes      TEXT NOT NULL,              -- JSON: Note[], refs are row numbers in the part
    read_at    INTEGER NOT NULL,
    PRIMARY KEY (thread_id, hash)
  );
  `,
];

// Kept on globalThis so a code reload in development keeps one connection.
const g = globalThis as typeof globalThis & { __metaRewindDb?: DatabaseSync };

export function db(): DatabaseSync {
  if (g.__metaRewindDb?.isOpen) return g.__metaRewindDb;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const d = new DatabaseSync(DB_FILE);
  d.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  migrate(d);
  g.__metaRewindDb = d;
  return d;
}

function migrate(d: DatabaseSync) {
  const { user_version: done } = d.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = done; i < MIGRATIONS.length; i++) {
    tx(d, () => {
      d.exec(MIGRATIONS[i]);
      d.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}

/** Runs `fn` as one transaction: all of its changes are kept, or none. */
export function tx<T>(d: DatabaseSync, fn: () => T): T {
  d.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    d.exec('COMMIT');
    return out;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}
