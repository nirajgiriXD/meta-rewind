// Meta's HTML exports print wall-clock times with no zone attached. Each page header
// carries the generation time twice: once as an ISO UTC attribute and once as text in
// the export's zone. Comparing the two tells us the zone used for every date in that
// export (Facebook used the account's zone, Instagram used US Pacific labelled "UTC").

export type Zone = { kind: 'fixed'; offsetMin: number } | { kind: 'iana'; name: string };

export interface Parts {
  y: number;
  mo: number; // 0-11
  d: number;
  h: number;
  mi: number;
  s: number;
  hasTime: boolean;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const TIME = String.raw`(?:,?\s+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?\s?m\.?)?)?`;
const MDY = new RegExp(String.raw`([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})` + TIME, 'i');
const DMY = new RegExp(String.raw`(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})` + TIME, 'i');
const ISO = /(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/;

// Month names in other languages, for exports downloaded in another language. They come
// from the runtime's own locale data (full and short names, and the "of December" forms
// some languages use inside a date), so no list is typed in by hand.
const LOCALES = [
  'en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'sv', 'da', 'nb', 'fi', 'pl', 'cs', 'sk', 'ro', 'hu', 'tr',
  'id', 'ms', 'vi', 'tl', 'ca', 'hr', 'sl', 'lt', 'lv', 'et', 'ru', 'uk', 'el', 'bg', 'sr',
];
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/\./g, '').toLowerCase();
const LOCAL_MONTHS = new Map<string, number>();
for (const loc of LOCALES) {
  for (const style of ['long', 'short'] as const) {
    const alone = new Intl.DateTimeFormat(loc, { month: style, timeZone: 'UTC' });
    const inDate = new Intl.DateTimeFormat(loc, { day: 'numeric', month: style, timeZone: 'UTC' });
    for (let m = 0; m < 12; m++) {
      const at = Date.UTC(2020, m, 15);
      const names = [alone.format(at), inDate.formatToParts(at).find((p) => p.type === 'month')?.value ?? ''];
      for (const n of names) {
        const key = fold(n);
        // The first language to claim a name keeps it, so English always wins.
        if (key.length >= 3 && !/\d/.test(key) && !LOCAL_MONTHS.has(key)) LOCAL_MONTHS.set(key, m);
      }
    }
  }
}

/** An English month, whole or cut short ("Dec", "Sept"), or a month name in another language.
 *  The whole word has to fit: "mardi" and "martes" are Tuesdays, not March. */
function month(name: string): number | undefined {
  const word = fold(name);
  const en = word.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(word)) : -1;
  return en !== -1 ? en : LOCAL_MONTHS.get(word);
}

// Dates in other languages: "14 de diciembre de 2026 a las 9:13", "14. Dezember 2026 um 09:13",
// "14.12.2026 09:13", "2026年12月14日 9:13".
const CJK = /(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일]?/;
const DOTTED = /\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\b/;
const YEAR_FIRST = /\b(\d{4})(?:\.\s?|\/)(\d{1,2})(?:\.\s?|\/)(\d{1,2})\b/; // "2023. 1. 14.", "2023/01/14"
const VIETNAMESE = /(\d{1,2})\s+th(?:áng|g\.?)\s+(\d{1,2}),?\s+(?:năm\s+)?(\d{4})/i;
const ANY_TIME = /(?:^|\D)(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?\s?m\.?)?/i;
// "kl. 09.13": Danish, Finnish and Indonesian. Never a part of a date like 14.12.2026.
const DOT_TIME = /(?:^|[^\d.])([01]?\d|2[0-3])\.([0-5]\d)(?:\.([0-5]\d))?(?![\d.])/;

// "PM" and "AM" written in Korean, Japanese and Chinese, which come before the time.
const ASIAN_PM = /(오후|午後|下午)\s*$/;
const ASIAN_AM = /(오전|午前|上午)\s*$/;

/** The first clock time in `str`, with AM/PM in English or East Asian style. */
function clock(str: string): { h?: string; mi?: string; s?: string; ap?: string } {
  const t = str.match(ANY_TIME) ?? str.match(DOT_TIME);
  if (!t) return {};
  const before = str.slice(0, (t.index ?? 0) + t[0].indexOf(t[1]));
  const ap = t[4] ? `${t[4]}m` : ASIAN_PM.test(before) ? 'pm' : ASIAN_AM.test(before) ? 'am' : undefined;
  return { h: t[1], mi: t[2], s: t[3], ap };
}

function parseAnyLanguage(str: string): Parts | null {
  const c = clock(str);
  const time = (p: Omit<Parts, 'h' | 'mi' | 's' | 'hasTime'>) => withTime(p, c.h, c.mi, c.s, c.ap);
  let m = str.match(CJK);
  if (m) return time({ y: +m[1], mo: +m[2] - 1, d: +m[3] });
  m = str.match(DOTTED);
  if (m && +m[2] >= 1 && +m[2] <= 12) return time({ y: +m[3], mo: +m[2] - 1, d: +m[1] });
  m = str.match(YEAR_FIRST);
  if (m && +m[2] >= 1 && +m[2] <= 12) return time({ y: +m[1], mo: +m[2] - 1, d: +m[3] });
  m = str.match(VIETNAMESE);
  if (m && +m[2] >= 1 && +m[2] <= 12) return time({ y: +m[3], mo: +m[2] - 1, d: +m[1] });
  // A month word anywhere, a four-digit year, and the day: the number next to the month.
  const year = str.match(/\b(\d{4})\b/);
  if (!year) return null;
  for (const w of str.matchAll(/\p{L}{3,}\.?/gu)) {
    const mo = month(w[0].replace(/\.$/, ''));
    if (mo === undefined) continue;
    const at = w.index ?? 0;
    const before = str.slice(Math.max(0, at - 12), at).match(/(?<!\d)(\d{1,2})\D{0,5}$/);
    const after = str.slice(at + w[0].length, at + w[0].length + 6).match(/^\D{0,2}(\d{1,2})(?!\d|:)/);
    const day = before?.[1] ?? after?.[1];
    if (day && +day >= 1 && +day <= 31) return time({ y: +year[1], mo, d: +day });
  }
  return null;
}

function withTime(p: Omit<Parts, 'h' | 'mi' | 's' | 'hasTime'>, h?: string, mi?: string, s?: string, ap?: string): Parts {
  let hour = h ? Number(h) : 0;
  if (ap) {
    const pm = ap.toLowerCase().startsWith('p');
    if (pm && hour < 12) hour += 12;
    if (!pm && hour === 12) hour = 0;
  }
  return { ...p, h: hour, mi: mi ? Number(mi) : 0, s: s ? Number(s) : 0, hasTime: !!h };
}

export function parseParts(raw: string): Parts | null {
  const str = raw.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  // When the time is not right after the date ("14 grudnia 2026 o 09:13"), look further on.
  const later = (m: RegExpMatchArray, p: Parts) => {
    if (p.hasTime) return p;
    const c = clock(str.slice((m.index ?? 0) + m[0].length));
    return c.h ? withTime(p, c.h, c.mi, c.s, c.ap) : p;
  };
  let m = str.match(MDY);
  if (m && month(m[1]) !== undefined) {
    return later(m, withTime({ y: +m[3], mo: month(m[1])!, d: +m[2] }, m[4], m[5], m[6], m[7]));
  }
  m = str.match(DMY);
  if (m && month(m[2]) !== undefined) {
    return later(m, withTime({ y: +m[3], mo: month(m[2])!, d: +m[1] }, m[4], m[5], m[6], m[7]));
  }
  m = str.match(ISO);
  if (m) return withTime({ y: +m[1], mo: +m[2] - 1, d: +m[3] }, m[4], m[5], m[6]);
  return parseAnyLanguage(str);
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

const offsets = new Map<string, number>(); // clocks only change on the half hour, and asking is slow

function zoneOffsetAt(utcMs: number, tz: string): number {
  const key = `${tz}|${Math.floor(utcMs / 1_800_000)}`;
  let off = offsets.get(key);
  if (off === undefined) offsets.set(key, (off = askOffset(utcMs, tz)));
  return off;
}

function askOffset(utcMs: number, tz: string): number {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    dtfCache.set(tz, f);
  }
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(utcMs))) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return (Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) - utcMs) / 60000;
}

export function toEpoch(p: Parts, zone: Zone): number {
  const wall = Date.UTC(p.y, p.mo, p.d, p.h, p.mi, p.s);
  if (zone.kind === 'fixed') return wall - zone.offsetMin * 60000;
  let guess = wall - zoneOffsetAt(wall, zone.name) * 60000;
  guess = wall - zoneOffsetAt(guess, zone.name) * 60000;
  return guess;
}

export function parseTime(raw: string | undefined, zone: Zone): number | undefined {
  if (!raw) return undefined;
  const p = parseParts(raw);
  return p ? toEpoch(p, zone) : undefined;
}

export const homeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Work out the export's zone from a header like
 *  <time datetime="2026-12-13T04:13Z">Sunday 13 December 2026 at 09:58 UTC+05:45</time>
 *  The header only tells the difference from UTC on that one day. Where clocks change in summer,
 *  this computer's own zone is used if it had the same difference then. */
export function detectZone(html: string, home = homeZone()): Zone {
  const m = html.match(/<time datetime="([^"]+Z)">([^<]+)<\/time>/);
  if (m) {
    const utc = Date.parse(m[1]);
    const parts = parseParts(m[2]);
    if (parts && !Number.isNaN(utc)) {
      const wall = Date.UTC(parts.y, parts.mo, parts.d, parts.h, parts.mi, parts.s);
      const off = Math.round((wall - utc) / 60000 / 15) * 15;
      if (off === -480 || off === -420) return { kind: 'iana', name: 'America/Los_Angeles' };
      const at = (month: number) => zoneOffsetAt(Date.UTC(parts.y, month, 1), home);
      if (at(0) !== at(6) && zoneOffsetAt(utc, home) === off) return { kind: 'iana', name: home };
      return { kind: 'fixed', offsetMin: off };
    }
  }
  return { kind: 'fixed', offsetMin: 0 };
}

/** Calendar date of an instant, as seen in the export's zone. */
export function localDate(t: number, zone: Zone): { y: number; m: number; d: number } {
  const { y, m, d } = localParts(t, zone);
  return { y, m, d };
}

/** Local calendar parts, plus the hour (0-23) and weekday (0 = Monday). */
export function localParts(t: number, zone: Zone): { y: number; m: number; d: number; hour: number; weekday: number } {
  const off = zone.kind === 'fixed' ? zone.offsetMin : zoneOffsetAt(t, zone.name);
  const d = new Date(t + off * 60000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hour: d.getUTCHours(), weekday: (d.getUTCDay() + 6) % 7 };
}
