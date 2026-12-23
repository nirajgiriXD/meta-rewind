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

const toMs = (t: number) => (t < 1e12 ? t * 1000 : t);

export function jsonToEntry(src: Source, item: Json): Entry {
  const entry: Entry = { text: [], fields: [], media: [], links: [] };
  const media: MediaRef[] = entry.media;
  let ownTime: number | undefined;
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
        if (!entry.time || (!ownTime && (key === 'timestamp' || key === 'creation_timestamp'))) entry.time = toMs(v);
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
  // The item's own date and title win over those of the photos and comments inside it.
  let rest = item;
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const { title, timestamp, creation_timestamp, ...others } = item;
    const time = [timestamp, creation_timestamp].find((t) => typeof t === 'number' && t > 1e8) as number | undefined;
    if (time) entry.time = ownTime = toMs(time);
    if (typeof title === 'string' && title) entry.title = fixMojibake(title);
    rest = others;
  }
  walk(rest, '');
  return entry;
}

export function parseJsonPage(src: Source, rel: string): ParsedPage {
  const data = readJson(src, rel);
  // The profile page is one record. The lists in it (emails, schools) are only parts of it.
  const list = path.basename(rel) === 'profile_information.json' ? null : largestArray(data);
  const entries = list && list.length ? list.map((x) => jsonToEntry(src, x)) : [jsonToEntry(src, data)];
  // Albums are saved as 0.json, 1.json: their real name is inside.
  const name = data && typeof data === 'object' && !Array.isArray(data) && typeof data.name === 'string' ? fixMojibake(data.name) : '';
  return { title: name || humanize(path.basename(rel)), entries };
}
