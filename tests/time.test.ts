import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectZone, localParts, parseParts, toEpoch } from '../server/util/time.ts';

const show = (s: string) => {
  const p = parseParts(s);
  return p && `${p.y}-${p.mo + 1}-${p.d} ${p.h}:${String(p.mi).padStart(2, '0')}`;
};

test('reads English dates the way Meta prints them', () => {
  assert.equal(show('Dec 14, 2026 9:13:05 am'), '2026-12-14 9:13');
  assert.equal(show('Dec 14, 2026 12:30:00 am'), '2026-12-14 0:30');
  assert.equal(show('Sunday 13 December 2026 at 09:58 UTC+05:45'), '2026-12-13 9:58');
  assert.equal(show('2026-12-14T21:05'), '2026-12-14 21:05');
});

test('reads dates from exports in other languages', () => {
  assert.equal(show('14 de diciembre de 2026 a las 9:13'), '2026-12-14 9:13');
  assert.equal(show('14 décembre 2026 à 21:05'), '2026-12-14 21:05');
  assert.equal(show('14. Dezember 2026 um 09:13'), '2026-12-14 9:13');
  assert.equal(show('14.12.2026 09:13'), '2026-12-14 9:13');
  assert.equal(show('14 grudnia 2026 o 09:13'), '2026-12-14 9:13');
  assert.equal(show('14 декабря 2026 г., 09:13'), '2026-12-14 9:13');
  assert.equal(show('2026年12月14日 9:13'), '2026-12-14 9:13');
  assert.equal(show('2026년 12월 14일 오후 9:13'), '2026-12-14 21:13');
});

test('does not take a weekday for a month', () => {
  assert.equal(show('mardi 14 décembre 2026 à 21:05'), '2026-12-14 21:05');
  assert.equal(show('martes, 14 de diciembre de 2026, 9:13'), '2026-12-14 9:13');
  assert.equal(show('martedì 14 dicembre 2026 alle ore 09:13'), '2026-12-14 9:13');
  assert.equal(show('Sept 4, 2026 9:13 am'), '2026-9-4 9:13');
});

test('reads times with a dot, and dates that are only numbers', () => {
  assert.equal(show('14. december 2023 kl. 09.13'), '2023-12-14 9:13');
  assert.equal(show('14 Desember 2023 pukul 21.05'), '2023-12-14 21:05');
  assert.equal(show('14. 12. 2023 9:13'), '2023-12-14 9:13');
  assert.equal(show('2023. 12. 14. 21:13'), '2023-12-14 21:13');
  assert.equal(show('2023/12/14 9:13'), '2023-12-14 9:13');
  assert.equal(show('2023. december 14. 9:13'), '2023-12-14 9:13');
  assert.equal(show('lúc 09:13 14 tháng 12, 2023'), '2023-12-14 9:13');
  assert.equal(show('14.12.2023'), '2023-12-14 0:00');
});

test('does not invent dates', () => {
  assert.equal(parseParts('nothing here'), null);
  assert.equal(parseParts('Paid 1,000 on 14.13.2026'), null);
});

test('works out the export time zone from the page header', () => {
  // Facebook prints the account's zone.
  const fb = detectZone('<time datetime="2026-12-13T04:13Z">Sunday 13 December 2026 at 09:58 UTC+05:45</time>');
  assert.deepEqual(fb, { kind: 'fixed', offsetMin: 345 });
  // Instagram prints US Pacific time but calls it UTC.
  const ig = detectZone('<time datetime="2026-12-13T04:13Z">Saturday 12 December 2026 at 20:13 UTC</time>');
  assert.deepEqual(ig, { kind: 'iana', name: 'America/Los_Angeles' });
});

test('follows summer time when this computer is in the same zone as the export', () => {
  const header = '<time datetime="2026-12-13T08:00Z">Sunday 13 December 2026 at 09:00 UTC+01:00</time>';
  const berlin = detectZone(header, 'Europe/Berlin');
  assert.deepEqual(berlin, { kind: 'iana', name: 'Europe/Berlin' });
  assert.equal(new Date(toEpoch(parseParts('Jul 1, 2026 2:00 pm')!, berlin)).toISOString(), '2026-07-01T12:00:00.000Z');
  assert.deepEqual(detectZone(header, 'America/New_York'), { kind: 'fixed', offsetMin: 60 }, 'another zone');
  assert.deepEqual(detectZone(header, 'Africa/Lagos'), { kind: 'fixed', offsetMin: 60 }, 'no summer time');
});

test('turns wall-clock time into the right moment and back', () => {
  const zone = { kind: 'fixed', offsetMin: 345 } as const;
  const t = toEpoch(parseParts('Dec 14, 2025 12:10:00 am')!, zone);
  assert.equal(new Date(t).toISOString(), '2025-12-13T18:25:00.000Z');
  assert.deepEqual(localParts(t, zone), { y: 2025, m: 12, d: 14, hour: 0, weekday: 6 });
});
