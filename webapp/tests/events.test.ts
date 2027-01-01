import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d2j, j2d } from '../src/lib/dates.ts';
import {
  eventsOnDay, exportICS, mergeEvents, nextOccurrence, occurrencesInRange,
  parseICS, searchEvents, type CalEvent,
} from '../src/lib/events.ts';

function ev(partial: Partial<CalEvent> & { startJdn: number }): CalEvent {
  return {
    id: 'test-1',
    title: 'رویداد آزمایشی',
    category: 'personal',
    repeat: 'none',
    ...partial,
  };
}

const jalaliList = (occ: { jdn: number }[]) =>
  occ.map((o) => { const j = d2j(o.jdn); return `${j.jy}/${j.jm}/${j.jd}`; });

test('one-off event occurs only on its start day', () => {
  const e = ev({ startJdn: j2d(1404, 1, 15) });
  assert.deepEqual(
    jalaliList(occurrencesInRange([e], j2d(1404, 1, 1), j2d(1404, 1, 31))),
    ['1404/1/15'],
  );
  assert.equal(eventsOnDay([e], j2d(1404, 1, 15)).length, 1);
  assert.equal(eventsOnDay([e], j2d(1404, 1, 16)).length, 0);
  assert.equal(nextOccurrence(e, j2d(1404, 1, 16)), null);
  assert.equal(nextOccurrence(e, j2d(1404, 1, 1)), j2d(1404, 1, 15));
});

test('daily recurrence respects range and untilJdn', () => {
  const e = ev({ startJdn: j2d(1404, 1, 28), repeat: 'daily', untilJdn: j2d(1404, 2, 2) });
  assert.deepEqual(
    jalaliList(occurrencesInRange([e], j2d(1404, 1, 1), j2d(1404, 3, 1))),
    ['1404/1/28', '1404/1/29', '1404/1/30', '1404/1/31', '1404/2/1', '1404/2/2'],
  );
  // range starting mid-recurrence
  assert.deepEqual(
    jalaliList(occurrencesInRange([e], j2d(1404, 1, 30), j2d(1404, 2, 1))),
    ['1404/1/30', '1404/1/31', '1404/2/1'],
  );
});

test('weekly recurrence stays on the same weekday', () => {
  const start = j2d(1404, 1, 1); // Friday
  const e = ev({ startJdn: start, repeat: 'weekly' });
  const occ = occurrencesInRange([e], j2d(1404, 1, 10), j2d(1404, 2, 15));
  assert.deepEqual(jalaliList(occ), ['1404/1/15', '1404/1/22', '1404/1/29', '1404/2/5', '1404/2/12']);
  for (const o of occ) assert.equal((o.jdn - start) % 7, 0);
  assert.equal(nextOccurrence(e, j2d(1404, 1, 2)), j2d(1404, 1, 8));
});

test('monthly recurrence is Jalali and clamps 31st -> 30th/29th without drifting', () => {
  const e = ev({ startJdn: j2d(1403, 6, 31), repeat: 'monthly' }); // 31 Shahrivar
  const occ = occurrencesInRange([e], j2d(1403, 6, 1), j2d(1404, 3, 31));
  assert.deepEqual(jalaliList(occ), [
    '1403/6/31', '1403/7/30', '1403/8/30', '1403/9/30', '1403/10/30',
    '1403/11/30', '1403/12/30', // Esfand 1403 is leap -> 30
    '1404/1/31', '1404/2/31', '1404/3/31', // anchor day returns, no drift
  ]);
  // non-leap Esfand clamps to 29
  const e2 = ev({ id: 'm2', startJdn: j2d(1404, 6, 31), repeat: 'monthly' });
  assert.deepEqual(
    jalaliList(occurrencesInRange([e2], j2d(1404, 12, 1), j2d(1405, 1, 31))),
    ['1404/12/29', '1405/1/31'],
  );
  assert.equal(eventsOnDay([e], j2d(1403, 7, 30)).length, 1);
  assert.equal(nextOccurrence(e, j2d(1403, 7, 1)), j2d(1403, 7, 30));
});

test('yearly recurrence is Jalali; Esfand 30 clamps to 29 in non-leap years', () => {
  const e = ev({ startJdn: j2d(1403, 12, 30), repeat: 'yearly' });
  const occ = occurrencesInRange([e], j2d(1403, 1, 1), j2d(1409, 1, 31));
  assert.deepEqual(jalaliList(occ), [
    // 1403 and 1408 are leap years (5-year gap); in between, Esfand has 29
    '1403/12/30', '1404/12/29', '1405/12/29', '1406/12/29', '1407/12/29', '1408/12/30',
  ]);
  const birthday = ev({ id: 'y2', startJdn: j2d(1400, 5, 10), repeat: 'yearly' });
  assert.equal(nextOccurrence(birthday, j2d(1404, 5, 11)), j2d(1405, 5, 10));
});

test('occurrencesInRange sorts by day and handles inverted ranges', () => {
  const a = ev({ id: 'a', title: 'الف', startJdn: j2d(1404, 1, 20) });
  const b = ev({ id: 'b', title: 'ب', startJdn: j2d(1404, 1, 5), repeat: 'weekly' });
  const occ = occurrencesInRange([a, b], j2d(1404, 1, 1), j2d(1404, 1, 31));
  assert.deepEqual(occ.map((o) => o.event.id), ['b', 'b', 'b', 'a', 'b']);
  assert.deepEqual(occurrencesInRange([a], j2d(1404, 2, 1), j2d(1404, 1, 1)), []);
});

test('search matches title, note and category (Arabic/Persian tolerant)', () => {
  const events: CalEvent[] = [
    ev({ id: '1', title: 'جلسهٔ کاری با تیم', category: 'work', startJdn: j2d(1404, 1, 10), note: 'ارائهٔ گزارش ماهانه' }),
    ev({ id: '2', title: 'تولد مادر', category: 'family', startJdn: j2d(1404, 2, 3), repeat: 'yearly' }),
    ev({ id: '3', title: 'دندان‌پزشکی', category: 'health', startJdn: j2d(1404, 1, 12) }),
  ];
  assert.deepEqual(searchEvents(events, 'جلسه').map((e) => e.id), ['1']);
  assert.deepEqual(searchEvents(events, 'گزارش').map((e) => e.id), ['1']); // note
  assert.deepEqual(searchEvents(events, 'خانوادگی').map((e) => e.id), ['2']); // category label
  assert.deepEqual(searchEvents(events, 'كاري').map((e) => e.id), ['1']); // Arabic ك/ي
  assert.deepEqual(searchEvents(events, 'سالانه').map((e) => e.id), ['2']); // repeat label
  assert.deepEqual(searchEvents(events, 'دندان پزشکی').map((e) => e.id), ['3']); // ZWNJ vs space
  assert.deepEqual(searchEvents(events, ''), []);
  assert.deepEqual(searchEvents(events, 'ناموجود'), []);
});

test('ICS export contains VEVENT, DATE DTSTART, RRULE and X-TAQVIM-REPEAT', () => {
  const e = ev({
    id: 'abc-123', title: 'جلسه, مهم; فوری', note: 'خط اول\nخط دوم',
    category: 'work', startJdn: j2d(1403, 1, 1), repeat: 'monthly',
    untilJdn: j2d(1404, 1, 1),
  });
  const ics = exportICS([e], new Date(Date.UTC(2025, 0, 1)));
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /BEGIN:VEVENT/);
  assert.match(ics, /UID:abc-123@taqvim/);
  assert.match(ics, /DTSTART;VALUE=DATE:20240320/); // 1 Farvardin 1403
  assert.match(ics, /SUMMARY:جلسه\\, مهم\\; فوری/);
  assert.match(ics, /DESCRIPTION:خط اول\\nخط دوم/);
  assert.match(ics, /CATEGORIES:کاری/);
  assert.match(ics, /X-TAQVIM-REPEAT:monthly/);
  assert.match(ics, /RRULE:FREQ=MONTHLY;UNTIL=20250321/);
  assert.match(ics, /END:VCALENDAR/);
});

test('ICS round-trip preserves events exactly (incl. Jalali repeat)', () => {
  const events: CalEvent[] = [
    ev({ id: 'one', title: 'سفر به شیراز', category: 'family', startJdn: j2d(1404, 3, 14), note: 'رزرو هتل, بلیت; قطار' }),
    ev({ id: 'two', title: 'پرداخت اجاره', category: 'personal', startJdn: j2d(1403, 6, 31), repeat: 'monthly' }),
    ev({ id: 'three@other.app', title: 'سالگرد', category: 'religious', startJdn: j2d(1403, 12, 30), repeat: 'yearly', untilJdn: j2d(1410, 12, 29) }),
    ev({ id: 'four', title: 'ورزش صبحگاهی', category: 'health', startJdn: j2d(1404, 1, 2), repeat: 'weekly' }),
    ev({ id: 'five', title: 'دارو', category: 'health', startJdn: j2d(1404, 1, 2), repeat: 'daily', untilJdn: j2d(1404, 1, 20) }),
  ];
  const parsed = parseICS(exportICS(events));
  assert.deepEqual(parsed, [...events].sort((a, b) => a.startJdn - b.startJdn));
});

test('ICS import is tolerant: folding, datetime DTSTART, foreign RRULE/CATEGORIES', () => {
  const foreign = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:foreign-1@example.com',
    'DTSTART:20250321T090000Z',
    'SUMMARY:Weekly standup meeting with a very long title that ',
    ' continues on the next line',
    'DESCRIPTION:Notes\\, with comma',
    'CATEGORIES:Work',
    'RRULE:FREQ=WEEKLY;COUNT=4',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20240401',
    'SUMMARY:No UID event',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY:Broken event without a date',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const parsed = parseICS(foreign);
  assert.equal(parsed.length, 2); // broken event skipped

  const standup = parsed.find((e) => e.id === 'foreign-1@example.com');
  assert.ok(standup);
  assert.equal(standup.startJdn, j2d(1404, 1, 1)); // 2025-03-21
  assert.match(standup.title, /continues on the next line$/);
  assert.equal(standup.note, 'Notes, with comma');
  assert.equal(standup.category, 'work');
  assert.equal(standup.repeat, 'weekly');
  assert.equal(standup.untilJdn, j2d(1404, 1, 1) + 21); // COUNT=4 weekly

  const noUid = parsed.find((e) => e.title === 'No UID event');
  assert.ok(noUid);
  assert.ok(noUid.id.length > 0); // generated
  assert.equal(noUid.repeat, 'none');
  assert.equal(noUid.category, 'other');
});

test('mergeEvents dedupes by id', () => {
  const a = ev({ id: 'a', startJdn: j2d(1404, 1, 1) });
  const b = ev({ id: 'b', startJdn: j2d(1404, 1, 2) });
  const { merged, added } = mergeEvents([a], [a, b, b]);
  assert.equal(added, 1);
  assert.deepEqual(merged.map((e) => e.id), ['a', 'b']);
});
