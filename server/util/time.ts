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

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

const TIME = String.raw`(?:,?\s+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?\s?m\.?)?)?`;
const MDY = new RegExp(String.raw`([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})` + TIME, 'i');
const DMY = new RegExp(String.raw`(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})` + TIME, 'i');
const ISO = /(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/;

function month(name: string): number | undefined {
  return MONTHS[name.slice(0, 4).toLowerCase()] ?? MONTHS[name.slice(0, 3).toLowerCase()];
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
  let m = str.match(MDY);
  if (m && month(m[1]) !== undefined) {
    return withTime({ y: +m[3], mo: month(m[1])!, d: +m[2] }, m[4], m[5], m[6], m[7]);
  }
  m = str.match(DMY);
  if (m && month(m[2]) !== undefined) {
    return withTime({ y: +m[3], mo: month(m[2])!, d: +m[1] }, m[4], m[5], m[6], m[7]);
  }
  m = str.match(ISO);
  if (m) return withTime({ y: +m[1], mo: +m[2] - 1, d: +m[3] }, m[4], m[5], m[6]);
  return null;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function zoneOffsetAt(utcMs: number, tz: string): number {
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

/** Work out the export's zone from a header like
 *  <time datetime="2026-12-13T04:13Z">Sunday 13 December 2026 at 09:58 UTC+05:45</time> */
export function detectZone(html: string): Zone {
  const m = html.match(/<time datetime="([^"]+Z)">([^<]+)<\/time>/);
  if (m) {
    const utc = Date.parse(m[1]);
    const parts = parseParts(m[2]);
    if (parts && !Number.isNaN(utc)) {
      const wall = Date.UTC(parts.y, parts.mo, parts.d, parts.h, parts.mi, parts.s);
      const off = Math.round((wall - utc) / 60000 / 15) * 15;
      if (off === -480 || off === -420) return { kind: 'iana', name: 'America/Los_Angeles' };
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
