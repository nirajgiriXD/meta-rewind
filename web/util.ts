const PALETTE = ['#0866ff', '#e4405f', '#00a400', '#f7b928', '#a033ff', '#ff6f00', '#00a3a3', '#d6249f', '#5b6dcd', '#8d6e63'];

export function colorFor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const chars = (s: string) => Array.from(s);
  return (chars(parts[0])[0] + (parts.length > 1 ? chars(parts[parts.length - 1])[0] : '')).toUpperCase();
}

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, o);
const fTime = fmt({ hour: 'numeric', minute: '2-digit' });
const fDay = fmt({ weekday: 'short' });
const fMonthDay = fmt({ month: 'short', day: 'numeric' });
const fFull = fmt({ month: 'short', day: 'numeric', year: 'numeric' });
const fFullTime = fmt({ month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fLong = fmt({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const fMonthYear = fmt({ month: 'long', year: 'numeric' });

export const time = (t: number) => fTime.format(t);
export const fullDate = (t: number) => fFull.format(t);
export const fullDateTime = (t: number) => fFullTime.format(t);
export const longDate = (t: number) => fLong.format(t);
export const monthYear = (t: number) => fMonthYear.format(t);

/** Chat list style: "3:45 PM", "Tue", "Mar 4", "Mar 4, 2021". */
export function shortWhen(t: number | undefined): string {
  if (!t) return '';
  const d = new Date(t);
  const now = new Date();
  const days = (now.getTime() - t) / 864e5;
  if (d.toDateString() === now.toDateString()) return fTime.format(t);
  if (days < 7) return fDay.format(t);
  if (d.getFullYear() === now.getFullYear()) return fMonthDay.format(t);
  return fFull.format(t);
}

/** Separator inside a conversation: "Today at 3:45 PM", "Mon 3:45 PM", "Mar 4, 2021, 3:45 PM". */
export function separatorWhen(t: number): string {
  const d = new Date(t);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return `Today at ${fTime.format(t)}`;
  if ((now.getTime() - t) / 864e5 < 7) return `${fDay.format(t)} ${fTime.format(t)}`;
  return fFullTime.format(t);
}

export function relativeAgo(t: number): string {
  const s = (Date.now() - t) / 1000;
  const units: [number, string][] = [[31536000, 'y'], [604800, 'w'], [86400, 'd'], [3600, 'h'], [60, 'm']];
  for (const [n, u] of units) if (s >= n) return `${Math.floor(s / n)}${u}`;
  return 'now';
}

export function yearsAgo(year: number): string {
  const n = new Date().getFullYear() - year;
  return n <= 0 ? 'This year' : n === 1 ? '1 year ago' : `${n} years ago`;
}

export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

export function linkify(text: string): (string | { href: string })[] {
  const out: (string | { href: string })[] = [];
  const re = /https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push({ href: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function isOnlyEmoji(text: string): boolean {
  const t = text.trim();
  return t.length > 0 && t.length <= 12 && /^(\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s)+$/u.test(t) && !/^[\d#*\s]+$/.test(t);
}

export type ThumbSize = 160 | 320 | 640;

/** A small copy of an export photo or video, for grids and previews. Other links pass through. */
export function thumb(url: string, size: ThumbSize = 320): string {
  return url.startsWith('/media/') ? `/thumb/${url.slice('/media/'.length)}?w=${size}` : url;
}
