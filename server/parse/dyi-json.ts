// Generic reader for JSON "Download Your Information" files. There is no single schema,
// so this finds the main list in the file and turns each item into an Entry, guessing
// roles from key names (timestamps, uri, href, title/name/value).

import fs from 'node:fs';
import path from 'node:path';
import type { Entry, Field, MediaRef } from '../types.ts';
import { mediaRef, type Source } from '../scan.ts';
import { fixMojibake, humanize } from '../util/text.ts';
import type { ParsedPage } from './dyi-html.ts';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export function readJson(src: Source, rel: string): Json {
  return JSON.parse(fs.readFileSync(path.join(src.root, rel), 'utf8'));
}

function largestArray(v: Json, depth = 0): Json[] | null {
  if (Array.isArray(v)) return v;
  if (!v || typeof v !== 'object' || depth > 3) return null;
  let best: Json[] | null = null;
  for (const child of Object.values(v)) {
    const a = largestArray(child, depth + 1);
    if (a && (!best || a.length > best.length)) best = a;
  }
  return best;
}

const TITLE_KEYS = ['title', 'name', 'value', 'full_name', 'username'];
// Keys that only say "the value of the thing above": { "current_city": { "name": "Pokhara" } }
// or { "Username": { "value": "sam" } }. Their value keeps the label of the box they sit in.
const PLAIN_KEYS = new Set(['name', 'value']);
const WRAPPERS = new Set(['data', 'string_map_data', 'string_list_data']);

export function jsonToEntry(src: Source, item: Json): Entry {
  const entry: Entry = { text: [], fields: [], media: [], links: [] };
  const media: MediaRef[] = entry.media;
  const walk = (v: Json, label: string, inherited = false) => {
    if (v === null || v === undefined || v === '') return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, label, inherited));
    if (typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (WRAPPERS.has(k)) walk(x, label, inherited);
        else if (PLAIN_KEYS.has(k) && label) walk(x, label, true);
        else walk(x, k);
      }
      return;
    }
    const key = label.toLowerCase();
    if (typeof v === 'number' && /timestamp|_time$|^time$|^date/.test(key)) {
      if (v > 1e8) {
        const ms = v < 1e12 ? v * 1000 : v;
        if (!entry.time || key === 'timestamp' || key === 'creation_timestamp') entry.time = ms;
      }
      return; // a zero or tiny number here means "no date"
    }
    const s = typeof v === 'string' ? fixMojibake(v) : String(v);
    if (key === 'uri' && !/^https?:/.test(s)) return void media.push(mediaRef(src, s));
    if (key === 'href' || /^https?:\/\//.test(s)) return void entry.links.push({ text: s, href: s });
    if (!entry.title && TITLE_KEYS.includes(key)) {
      entry.title = s;
      // A labelled value ("Name": "Sam") is also kept as a field, so it can be looked up by label.
      if (inherited) entry.fields.push({ label: humanize(label), value: s });
      return;
    }
    if (key === 'post' || key === 'content' || key === 'description' || key === 'text') return void entry.text.push(s);
    entry.fields.push({ label: humanize(label || 'value'), value: s } satisfies Field);
  };
  walk(item, '');
  return entry;
}

export function parseJsonPage(src: Source, rel: string): ParsedPage {
  const data = readJson(src, rel);
  const list = largestArray(data);
  const entries = list && list.length ? list.map((x) => jsonToEntry(src, x)) : [jsonToEntry(src, data)];
  return { title: humanize(path.basename(rel)), entries };
}
