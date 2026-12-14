import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, type Source } from './scan.ts';
import type { RawThread } from './parse/messages.ts';

// Reading every chat takes a second or two (much more for big exports), so each chat's
// parsed result is saved in data/.cache and reused until its files change. The saved
// results are tied to the parser's own source code, so changing the parser starts fresh.
const FILE = path.join(DATA_DIR, '.cache', 'chats.json');
// Read from the project folder: on the Next.js server this code runs from a build folder.
const here = path.join(/* turbopackIgnore: true */ process.cwd(), 'server');
const PARSER_FILES = ['parse/messages.ts', 'parse/dyi-html.ts', 'scan.ts', 'util/text.ts', 'util/time.ts'];

interface Entry { sig: string; raw: RawThread | null }

export class ChatCache {
  private version = createHash('sha1')
    .update(PARSER_FILES.map((f) => fs.readFileSync(path.join(/* turbopackIgnore: true */ here, f), 'utf8')).join('\0'))
    .digest('hex');
  private old = new Map<string, Entry>();
  private next = new Map<string, Entry>();
  hits = 0;
  misses = 0;

  constructor() {
    try {
      const saved = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { version: string; entries: Record<string, Entry> };
      if (saved.version === this.version) this.old = new Map(Object.entries(saved.entries));
    } catch { /* no cache yet, or unreadable: start fresh */ }
  }

  /** The parsed chat for these files, from the cache when none of them changed. */
  get(src: Source, files: string[], parse: () => RawThread | null): RawThread | null {
    const key = `${src.id}|${files[0]}`;
    const sig = signature(src, files);
    const hit = this.old.get(key);
    if (hit && hit.sig === sig) {
      this.hits++;
      this.next.set(key, hit);
      return hit.raw;
    }
    this.misses++;
    const raw = parse();
    this.next.set(key, { sig, raw });
    return raw;
  }

  /** Saves the cache when anything was parsed fresh or dropped. */
  save() {
    if (!this.misses && this.next.size === this.old.size) return;
    try {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      const tmp = `${FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: this.version, entries: Object.fromEntries(this.next) }));
      fs.renameSync(tmp, FILE);
    } catch (e) {
      console.warn('[meta-rewind] could not save the chat cache:', (e as Error).message);
    }
  }
}

function signature(src: Source, files: string[]): string {
  const parts = [JSON.stringify(src.zone), src.format];
  for (const rel of files) {
    const st = fs.statSync(path.join(src.root, rel));
    parts.push(`${rel}:${st.size}:${Math.round(st.mtimeMs)}`);
  }
  return parts.join('|');
}
