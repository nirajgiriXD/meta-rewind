// Generic reader for "Download Your Information" HTML pages. Every page in the export
// shares one skeleton: <header><h1>Title</h1></header><main> then a list of blocks with
// class "_a6-g", each holding an optional <h2> title, a body ("_a6-p") and a footer
// ("_a6-o") with the date. Bodies contain free text, media, links and key/value tables.

import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import type { Cheerio, CheerioAPI } from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import type { Entry, Field, MediaRef } from '../types.ts';
import { isLocalPath, mediaRef, type Source } from '../scan.ts';
import { parseParts, parseTime } from '../util/time.ts';

export interface ParsedPage {
  title: string;
  subtitle?: string;
  entries: Entry[];
}

export function loadHtml(src: Source, rel: string): CheerioAPI {
  return cheerio.load(fs.readFileSync(path.join(src.root, rel), 'utf8'));
}

const existsCache = new Map<string, boolean>();
function exists(p: string): boolean {
  let v = existsCache.get(p);
  if (v === undefined) {
    v = fs.existsSync(p);
    existsCache.set(p, v);
  }
  return v;
}

/** Paths in these pages are relative to the export root (pages set <base href="../../">).
 *  Fall back to the page's own folder if that file does not exist. */
export function resolveRel(src: Source, pageRel: string, href: string): string {
  let clean = href.split('#')[0].split('?')[0];
  try {
    clean = decodeURIComponent(clean);
  } catch { /* a plain "%" in the file name ("50% off.jpg"): use the name as it is */ }
  clean = clean.replace(/^\.\//, '');
  if (exists(path.join(src.root, clean))) return clean;
  const local = path.posix.join(path.posix.dirname(pageRel.replace(/\\/g, '/')), clean);
  return exists(path.join(src.root, local)) ? local : clean;
}

const isLogo = (s: string) => /^files\/.*logo/i.test(s) || /fb_logo|Instagram-Logo/i.test(s);

interface Ctx {
  src: Source;
  pageRel: string;
}

export function collectMedia($: CheerioAPI, el: Cheerio<AnyNode>, ctx: Ctx, out: MediaRef[]) {
  el.find('img, video, audio').each((_, n) => {
    const node = $(n);
    const raw = node.attr('src') || node.find('a').attr('href');
    if (!raw || isLogo(raw) || !isLocalPath(raw)) return;
    const rel = resolveRel(ctx.src, ctx.pageRel, raw);
    const tag = (n as Element).tagName;
    const ref = mediaRef(ctx.src, rel, tag === 'video' ? 'video' : tag === 'audio' ? 'audio' : undefined);
    if (!out.some((m) => m.url === ref.url)) out.push(ref);
  });
  el.find('a[href]').each((_, n) => {
    const href = $(n).attr('href')!;
    if (!isLocalPath(href) || /\.html?$/i.test(href) || $(n).find('img, video, audio').length) return;
    if ($(n).closest('video, audio').length) return;
    const ref = mediaRef(ctx.src, resolveRel(ctx.src, ctx.pageRel, href));
    if (!out.some((m) => m.url === ref.url)) out.push(ref);
  });
}

function textLines($: CheerioAPI, el: Cheerio<AnyNode>): string[] {
  const lines: string[] = [];
  const walk = (nodes: Cheerio<AnyNode>) => {
    nodes.each((_, n) => {
      if (n.type === 'text') {
        const t = (n as unknown as { data: string }).data.replace(/\s+/g, ' ').trim();
        if (t) lines.push(t);
      } else if (n.type === 'tag') {
        const tag = (n as Element).tagName;
        if (tag === 'table' || tag === 'video' || tag === 'audio' || tag === 'style' || tag === 'script') return;
        walk($(n).contents());
      }
    });
  };
  walk(el.contents());
  return lines;
}

function fieldsFromTables($: CheerioAPI, el: Cheerio<AnyNode>): { fields: Field[]; media: Cheerio<AnyNode>[] } {
  const fields: Field[] = [];
  const media: Cheerio<AnyNode>[] = [];
  el.find('tr').each((_, tr) => {
    const row = $(tr);
    if (row.parents('tr').length) return; // nested tables are read by their outer row
    const th = row.children('th');
    const tds = row.children('td');
    let label = '';
    let valueEl: Cheerio<AnyNode> | null = null;
    if (th.length) {
      label = th.text().trim();
      valueEl = tds.first();
    } else if (tds.length >= 2) {
      label = tds.eq(0).text().trim();
      valueEl = tds.eq(1);
    } else if (tds.length === 1) {
      const td = tds.first();
      const kids = td.contents().toArray().filter((n) => !(n.type === 'text' && !(n as unknown as { data: string }).data.trim()));
      if (!kids.length) return;
      const nestedTitle = kids.length === 1 ? $(kids[0]).find('h2').first() : null;
      if (nestedTitle?.length) {
        label = nestedTitle.text().trim();
        valueEl = nestedTitle.siblings();
      } else {
        label = $(kids[0]).text().trim();
        valueEl = $(kids.slice(1));
      }
    }
    if (!valueEl) return;
    if (valueEl.find('img, video, audio').length) media.push(valueEl);
    const href = valueEl.find('a[href^="http"]').first().attr('href');
    const parts: string[] = [];
    const lis = valueEl.find('li');
    if (lis.length) lis.each((_, li) => { parts.push($(li).text().replace(/\s+/g, ' ').trim()); });
    else parts.push(...textLines($, valueEl));
    const value = parts.filter(Boolean).join(' · ');
    if (label || value) fields.push({ label: label || '—', value, href });
  });
  return { fields, media };
}

export function parseBody($: CheerioAPI, body: Cheerio<AnyNode>, ctx: Ctx, title?: string): Omit<Entry, 'time' | 'timeText'> {
  const media: MediaRef[] = [];
  collectMedia($, body, ctx, media);
  const { fields } = fieldsFromTables($, body);
  const links: { text: string; href: string }[] = [];
  body.find('a[href^="http"]').each((_, a) => {
    if ($(a).closest('table').length) return;
    const href = $(a).attr('href')!;
    if (!links.some((l) => l.href === href)) links.push({ text: $(a).text().trim() || href, href });
  });
  const linkTexts = new Set(links.map((l) => l.text));
  const text = textLines($, body).filter((t) => t !== title && !linkTexts.has(t) && !/^Click for (video|audio)/i.test(t));
  return { title, text: dedupe(text), fields, media, links };
}

function dedupe(lines: string[]): string[] {
  return lines.filter((l, i) => l !== lines[i - 1]);
}

function looksLikeDate(s: string): boolean {
  return s.length < 45 && /\d{4}/.test(s) && !!parseParts(s) && !/[a-z]{3,}\s+[a-z]{3,}\s+[a-z]{3,}/i.test(s.replace(/\b(at|am|pm)\b/gi, ''));
}

export function parseEntry($: CheerioAPI, block: Cheerio<AnyNode>, ctx: Ctx): Entry {
  const title = block.children('h2').first().text().trim() || undefined;
  const footer = block.children('footer, ._a6-o').last();
  const timeText = footer.text().trim() || undefined;
  const bodyEl = block.children('._a6-p');
  const body = bodyEl.length ? bodyEl : block.children().not('h2, footer, ._a6-o');
  const entry: Entry = { ...parseBody($, body, ctx, title), timeText, time: parseTime(timeText, ctx.src.zone) };
  if (!entry.time) {
    const f = entry.fields.find((x) => /^(time|date|timestamp|creation time|created|taken)$/i.test(x.label) && looksLikeDate(x.value));
    if (f) {
      entry.timeText = f.value;
      entry.time = parseTime(f.value, ctx.src.zone);
    }
  }
  if (!entry.time) {
    const idx = entry.text.findIndex(looksLikeDate);
    if (idx >= 0) {
      entry.timeText = entry.text[idx];
      entry.time = parseTime(entry.text[idx], ctx.src.zone);
      entry.text.splice(idx, 1);
    }
  }
  return entry;
}

export function parsePage(src: Source, rel: string): ParsedPage {
  const $ = loadHtml(src, rel);
  const ctx = { src, pageRel: rel };
  const title = $('header h1').first().text().trim() || $('title').first().text().trim() || path.basename(rel, '.html');
  const subtitle = $('header p').first().text().trim() || undefined;
  const main = $('main').first();
  const root = main.length ? main : $('body');
  let blocks = root.children('._a6-g');
  if (!blocks.length) blocks = root.children().children('._a6-g');
  const entries = blocks.length
    ? blocks.toArray().map((b) => parseEntry($, $(b), ctx))
    : [{ ...parseBody($, root, ctx), time: undefined }];
  return { title, subtitle, entries: entries.filter((e) => e.title || e.text.length || e.fields.length || e.media.length || e.links.length) };
}
