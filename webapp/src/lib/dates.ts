/**
 * Accurate date conversions: Gregorian <-> Jalali (Persian) <-> Hijri (tabular).
 * Jalali part is a 1:1 port of the Android app's Dates.java (jalaali-js
 * algorithm); Hijri uses the arithmetic tabular calendar with adjustable
 * correction (see below). Weekday: 0 = Saturday ... 6 = Friday.
 */

export interface JDate { jy: number; jm: number; jd: number }
export interface GDate { gy: number; gm: number; gd: number }
export interface HDate { hy: number; hm: number; hd: number }

const div = (a: number, b: number) => Math.trunc(a / b);
const mod = (a: number, b: number) => a - Math.trunc(a / b) * b;

// ---------- Jalaali core ----------
const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181,
  1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];

/** returns [leap, gy, march] */
function jalCal(jy: number): [number, number, number] {
  const bl = BREAKS.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = BREAKS[0];
  let jump = 0, n = 0;
  for (let i = 1; i < bl; i++) {
    const jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return [leap, gy, march];
}

/** Jalaali -> Julian Day Number */
export function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return g2d(r[1], 3, r[2]) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

/** Julian Day Number -> Jalaali */
export function d2j(jdn: number): JDate {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r[2]);
  let k = jdn - jdn1f;
  let jm: number, jd: number;
  if (k >= 0) {
    if (k <= 185) {
      jm = 1 + div(k, 31);
      jd = mod(k, 31) + 1;
      return { jy, jm, jd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r[0] === 1) k += 1;
  }
  jm = 7 + div(k, 30);
  jd = mod(k, 30) + 1;
  return { jy, jm, jd };
}

// ---------- Gregorian <-> JDN ----------
export function g2d(gy: number, gm: number, gd: number): number {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4)
    + div(153 * mod(gm + 9, 12) + 2, 5)
    + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

export function d2g(jdn: number): GDate {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

// ---------- Jalaali helpers ----------
export function isLeapJalaali(jy: number): boolean {
  return jalCal(jy)[0] === 0;
}

export function jalaaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isLeapJalaali(jy) ? 30 : 29;
}

export function toJalaali(gy: number, gm: number, gd: number): JDate {
  return d2j(g2d(gy, gm, gd));
}

export function toGregorian(jy: number, jm: number, jd: number): GDate {
  return d2g(j2d(jy, jm, jd));
}

// ---------- Hijri (tabular, with correction) ----------
/**
 * Arithmetic (tabular) Islamic calendar: 30-year cycle with 11 leap years,
 * months alternating 30/29 days (Dhu al-Hijjah has 30 in leap years).
 * Epoch: 1 Muharram 1 AH = JDN 1948440.
 * (The previous Kuwaiti-algorithm port returned month numbers > 12 for
 * roughly half of all years — e.g. hm=730 in 1440 AH — silently dropping
 * lunar holidays; this formulation is exact for every year and matches the
 * old results wherever the old code was valid.)
 */
const HIJRI_EPOCH = 1948440;

function isLeapHijri(hy: number): boolean {
  return ((11 * hy + 14) % 30) < 11;
}

/** JDN of 1 Muharram of year hy, before the adjust correction. */
function hijriYearStart(hy: number): number {
  return HIJRI_EPOCH + (hy - 1) * 354 + Math.floor((3 + 11 * hy) / 30);
}

function hijriMonthLengthInYear(hy: number, hm: number): number {
  if (hm === 12) return isLeapHijri(hy) ? 30 : 29;
  return hm % 2 === 1 ? 30 : 29;
}

/** JDN -> Hijri. adjust: correction days (Iran default: -1) */
export function hijriFromJdn(jdn: number, adjust: number): HDate {
  const jd = jdn - adjust;
  let hy = Math.floor((30 * (jd - HIJRI_EPOCH)) / 10631) + 1;
  while (hijriYearStart(hy) > jd) hy--;
  while (hijriYearStart(hy + 1) <= jd) hy++;
  let remaining = jd - hijriYearStart(hy); // 0-based day of year
  let hm = 1;
  while (remaining >= hijriMonthLengthInYear(hy, hm)) {
    remaining -= hijriMonthLengthInYear(hy, hm);
    hm++;
  }
  return { hy, hm, hd: remaining + 1 };
}

/** tabular Islamic month length: odd months 30, even months 29
 *  (month 12 is 30 in leap years; without a year this returns 29) */
export function hijriMonthLength(hm: number): number {
  return hm % 2 === 1 ? 30 : 29;
}

/** Hijri -> JDN (exact inverse of hijriFromJdn). */
export function jdnFromHijri(hy: number, hm: number, hd: number, adjust: number): number {
  let jd = hijriYearStart(hy) + (hd - 1);
  for (let m = 1; m < hm; m++) jd += hijriMonthLengthInYear(hy, m);
  return jd + adjust;
}

// ---------- weekday & today ----------
/** 0 = Saturday ... 6 = Friday (Persian week) */
export function weekdayFromJdn(jdn: number): number {
  return ((jdn + 2) % 7 + 7) % 7;
}

/** today's JDN in the device timezone */
export function todayJdn(): number {
  const c = new Date();
  return g2d(c.getFullYear(), c.getMonth() + 1, c.getDate());
}
