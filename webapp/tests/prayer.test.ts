import { test } from 'node:test';
import assert from 'node:assert/strict';
import { g2d } from '../src/lib/dates.ts';
import { calculatePrayerTimes, qiblaBearing } from '../src/lib/prayer.ts';

// Tehran coordinates (same values as src/lib/cities.ts)
const TEHRAN = { lat: 35.6892, lon: 51.3890 };

test('Tehran prayer times are ordered fajr<sunrise<dhuhr<asr<maghrib<isha', () => {
  for (const [gy, gm, gd] of [[2025, 3, 21], [2025, 6, 21], [2025, 12, 21], [2026, 1, 1]] as const) {
    const t = calculatePrayerTimes(g2d(gy, gm, gd), TEHRAN.lat, TEHRAN.lon, 0);
    const seq = [t.fajr, t.sunrise, t.dhuhr, t.asr, t.maghrib, t.isha];
    for (const v of seq) assert.notEqual(v, null, `missing time on ${gy}-${gm}-${gd}`);
    for (let i = 1; i < seq.length; i++) {
      assert.ok(
        (seq[i] as number) > (seq[i - 1] as number),
        `ordering on ${gy}-${gm}-${gd}: ${seq.join(',')}`,
      );
    }
  }
});

test('Tehran 2025-03-21 (Nowruz) times are in plausible ranges', () => {
  const t = calculatePrayerTimes(g2d(2025, 3, 21), TEHRAN.lat, TEHRAN.lon, 0);
  const within = (v: number | null, lo: number, hi: number, name: string) =>
    assert.ok(v !== null && v >= lo && v <= hi, `${name}=${v} not in [${lo},${hi}]`);
  // minutes after midnight; generous windows around published Tehran times
  within(t.fajr, 4 * 60 + 30, 4 * 60 + 55, 'fajr');       // ~04:42
  within(t.sunrise, 5 * 60 + 55, 6 * 60 + 15, 'sunrise'); // ~06:06
  within(t.dhuhr, 12 * 60, 12 * 60 + 25, 'dhuhr');        // ~12:12
  within(t.asr, 15 * 60 + 25, 15 * 60 + 55, 'asr');       // ~15:39
  within(t.maghrib, 18 * 60 + 5, 18 * 60 + 35, 'maghrib');// ~18:17 (sunset)
  within(t.isha, 19 * 60 + 10, 19 * 60 + 40, 'isha');     // ~19:22
});

test('summer days are longer than winter days in Tehran', () => {
  const summer = calculatePrayerTimes(g2d(2025, 6, 21), TEHRAN.lat, TEHRAN.lon, 0);
  const winter = calculatePrayerTimes(g2d(2025, 12, 21), TEHRAN.lat, TEHRAN.lon, 0);
  assert.ok((summer.sunrise as number) < (winter.sunrise as number));
  assert.ok((summer.maghrib as number) > (winter.maghrib as number));
});

test('qibla bearing from Tehran is about 218 degrees', () => {
  const b = qiblaBearing(TEHRAN.lat, TEHRAN.lon);
  assert.ok(Math.abs(b - 218.4) < 1.5, `qibla=${b}`);
});
