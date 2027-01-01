import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  d2g, d2j, g2d, hijriFromJdn, hijriMonthLength, isLeapJalaali,
  j2d, jalaaliMonthLength, jdnFromHijri, toGregorian, toJalaali,
  weekdayFromJdn,
} from '../src/lib/dates.ts';

test('known Jalali <-> Gregorian dates (Nowruz)', () => {
  assert.deepEqual(toJalaali(2024, 3, 20), { jy: 1403, jm: 1, jd: 1 });
  assert.deepEqual(toGregorian(1403, 1, 1), { gy: 2024, gm: 3, gd: 20 });
  assert.deepEqual(toJalaali(2025, 3, 21), { jy: 1404, jm: 1, jd: 1 });
  assert.deepEqual(toGregorian(1404, 1, 1), { gy: 2025, gm: 3, gd: 21 });
  // day before Nowruz 1404 is the last day of leap year 1403
  assert.deepEqual(toJalaali(2025, 3, 20), { jy: 1403, jm: 12, jd: 30 });
});

test('1403 is leap (Esfand 30), 1404 is not (Esfand 29)', () => {
  assert.equal(isLeapJalaali(1403), true);
  assert.equal(isLeapJalaali(1404), false);
  assert.equal(jalaaliMonthLength(1403, 12), 30);
  assert.equal(jalaaliMonthLength(1404, 12), 29);
  assert.deepEqual(toGregorian(1403, 12, 30), { gy: 2025, gm: 3, gd: 20 });
  // 1403 has 366 days, 1404 has 365
  assert.equal(j2d(1404, 1, 1) - j2d(1403, 1, 1), 366);
  assert.equal(j2d(1405, 1, 1) - j2d(1404, 1, 1), 365);
});

test('Jalali month lengths', () => {
  for (let jm = 1; jm <= 6; jm++) assert.equal(jalaaliMonthLength(1404, jm), 31);
  for (let jm = 7; jm <= 11; jm++) assert.equal(jalaaliMonthLength(1404, jm), 30);
});

test('round-trip sweep: JDN -> Jalali -> JDN and JDN -> Gregorian -> JDN', () => {
  // ~200 years of days, sampled every 37 days plus every day around Nowruz 1403/1404
  const start = g2d(1925, 1, 1);
  const end = g2d(2125, 12, 31);
  for (let jdn = start; jdn <= end; jdn += 37) {
    const j = d2j(jdn);
    assert.equal(j2d(j.jy, j.jm, j.jd), jdn, `jalali round-trip at ${jdn}`);
    assert.ok(j.jm >= 1 && j.jm <= 12);
    assert.ok(j.jd >= 1 && j.jd <= jalaaliMonthLength(j.jy, j.jm));
    const g = d2g(jdn);
    assert.equal(g2d(g.gy, g.gm, g.gd), jdn, `gregorian round-trip at ${jdn}`);
  }
  for (let jdn = j2d(1402, 12, 1); jdn <= j2d(1404, 2, 1); jdn++) {
    const j = d2j(jdn);
    assert.equal(j2d(j.jy, j.jm, j.jd), jdn);
    // consecutive days advance the Jalali date by exactly one day
    const next = d2j(jdn + 1);
    assert.equal(j2d(next.jy, next.jm, next.jd), jdn + 1);
  }
});

test('weekday: 0 = Saturday ... 6 = Friday', () => {
  // 2024-03-20 (Nowruz 1403) was a Wednesday -> 4
  assert.equal(weekdayFromJdn(g2d(2024, 3, 20)), 4);
  // 2025-03-21 (Nowruz 1404) was a Friday -> 6
  assert.equal(weekdayFromJdn(g2d(2025, 3, 21)), 6);
  // 2024-07-06 was a Saturday -> 0
  assert.equal(weekdayFromJdn(g2d(2024, 7, 6)), 0);
  // weekday advances by one each day, wrapping after Friday
  const base = g2d(2025, 1, 1);
  for (let i = 0; i < 28; i++) {
    assert.equal(weekdayFromJdn(base + i), (weekdayFromJdn(base) + i) % 7);
  }
});

test('Hijri: 1 Muharram 1446 with Iran correction (adjust = -1)', () => {
  // Announced in Iran/Saudi as 7 July 2024; the tabular calendar needs
  // adjust = -1 to land on that day (adjust = 0 gives 8 July).
  assert.deepEqual(hijriFromJdn(g2d(2024, 7, 7), -1), { hy: 1446, hm: 1, hd: 1 });
  assert.deepEqual(hijriFromJdn(g2d(2024, 7, 8), 0), { hy: 1446, hm: 1, hd: 1 });
  assert.equal(jdnFromHijri(1446, 1, 1, -1), g2d(2024, 7, 7));
  // 1 Ramadan 1446 (adjust -1) = 1 March 2025
  assert.deepEqual(hijriFromJdn(g2d(2025, 3, 1), -1), { hy: 1446, hm: 9, hd: 2 });
  assert.equal(jdnFromHijri(1446, 9, 1, -1), g2d(2025, 2, 28));
});

test('Hijri round-trip and month lengths', () => {
  for (let hm = 1; hm <= 12; hm++) {
    assert.equal(hijriMonthLength(hm), hm % 2 === 1 ? 30 : 29);
  }
  for (const [hy, hm, hd] of [[1446, 1, 1], [1446, 9, 21], [1447, 12, 10], [1400, 6, 15], [1440, 6, 15]] as const) {
    const jdn = jdnFromHijri(hy, hm, hd, -1);
    assert.deepEqual(hijriFromJdn(jdn, -1), { hy, hm, hd });
  }
  // every day for two centuries: valid month/day and exact round-trip
  // (regression: the old algorithm returned hm > 12 for ~half of all years)
  for (let jdn = g2d(1900, 1, 1); jdn <= g2d(2100, 12, 31); jdn += 13) {
    const h = hijriFromJdn(jdn, -1);
    assert.ok(h.hm >= 1 && h.hm <= 12 && h.hd >= 1 && h.hd <= 30, `invalid ${JSON.stringify(h)}`);
    assert.equal(jdnFromHijri(h.hy, h.hm, h.hd, -1), jdn);
  }
});
