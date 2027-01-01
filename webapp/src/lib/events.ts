/**
 * User calendar events: storage, Jalali-aware recurrence expansion,
 * search, and iCalendar (ICS) export/import.
 *
 * Recurrence semantics: `monthly` / `yearly` repeat on the same *Jalali*
 * day-of-month / day-of-year, clamped to the target month's length
 * (e.g. a 31st event falls on the 30th/29th in shorter months, and an
 * Esfand-30 yearly event falls on Esfand 29 in non-leap years, returning
 * to the 30th in leap years — the anchor day never drifts).
 *
 * ICS note: monthly/yearly events are exported with a Gregorian
 * RRULE:FREQ=MONTHLY/YEARLY for compatibility, so other calendar apps may
 * expand them on Gregorian dates and differ from the Jalali semantics
 * above. The X-TAQVIM-REPEAT custom property records the exact repeat
 * kind so re-importing into Taqvim round-trips losslessly.
 */
import { d2g, d2j, g2d, j2d, jalaaliMonthLength } from './dates.ts';

export type RepeatKind = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type EventCategory = 'work' | 'personal' | 'family' | 'religious' | 'health' | 'other';

export interface CalEvent {
  id: string;
  title: string;
  note?: string;
  category: EventCategory;
  /** Julian Day Number of the first occurrence */
  startJdn: number;
  repeat: RepeatKind;
  /** last allowed occurrence (inclusive), if bounded */
  untilJdn?: number;
}

export interface Occurrence {
  event: CalEvent;
  jdn: number;
}

export interface CategoryInfo {
  id: EventCategory;
  label: string;
  color: string;
}

export const CATEGORIES: CategoryInfo[] = [
  { id: 'work', label: 'کاری', color: '#2563eb' },
  { id: 'personal', label: 'شخصی', color: '#0c8a82' },
  { id: 'family', label: 'خانوادگی', color: '#d97706' },
  { id: 'religious', label: 'مذهبی', color: '#7c3aed' },
  { id: 'health', label: 'سلامت', color: '#db2777' },
  { id: 'other', label: 'سایر', color: '#64748b' },
];

export const REPEAT_LABELS: Record<RepeatKind, string> = {
  none: 'بدون تکرار',
  daily: 'روزانه',
  weekly: 'هفتگی',
  monthly: 'ماهانه (شمسی)',
  yearly: 'سالانه (شمسی)',
};

export function categoryInfo(id: EventCategory): CategoryInfo {
  return CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];
}

const STORAGE_KEY = 'taqvim.events.v1';

export function newEventId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isRepeat(v: unknown): v is RepeatKind {
  return v === 'none' || v === 'daily' || v === 'weekly' || v === 'monthly' || v === 'yearly';
}

function isCategory(v: unknown): v is EventCategory {
  return CATEGORIES.some((c) => c.id === v);
}

/** Validate/normalize an unknown record into a CalEvent (null if unusable). */
export function normalizeEvent(raw: unknown): CalEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title.trim() : '';
  const startJdn = typeof r.startJdn === 'number' ? Math.trunc(r.startJdn) : NaN;
  if (!title || !Number.isFinite(startJdn)) return null;
  const ev: CalEvent = {
    id: typeof r.id === 'string' && r.id ? r.id : newEventId(),
    title,
    category: isCategory(r.category) ? r.category : 'other',
    startJdn,
    repeat: isRepeat(r.repeat) ? r.repeat : 'none',
  };
  if (typeof r.note === 'string' && r.note.trim()) ev.note = r.note.trim();
  if (typeof r.untilJdn === 'number' && Number.isFinite(r.untilJdn)) {
    ev.untilJdn = Math.trunc(r.untilJdn);
  }
  return ev;
}

export function loadEvents(): CalEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeEvent)
      .filter((e): e is CalEvent => e !== null);
  } catch {
    return [];
  }
}

export function saveEvents(events: CalEvent[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  } catch {
    /* storage unavailable (private mode / node) — ignore */
  }
}

/* ================= recurrence expansion ================= */

function pushIfInRange(
  out: Occurrence[],
  event: CalEvent,
  jdn: number,
  fromJdn: number,
  toJdn: number,
): void {
  if (jdn < fromJdn || jdn > toJdn) return;
  if (jdn < event.startJdn) return;
  if (event.untilJdn !== undefined && jdn > event.untilJdn) return;
  out.push({ event, jdn });
}

function expandEvent(event: CalEvent, fromJdn: number, toJdn: number, out: Occurrence[]): void {
  const end = event.untilJdn !== undefined ? Math.min(toJdn, event.untilJdn) : toJdn;
  if (end < fromJdn || end < event.startJdn) return;

  switch (event.repeat) {
    case 'none': {
      pushIfInRange(out, event, event.startJdn, fromJdn, toJdn);
      return;
    }
    case 'daily': {
      for (let jdn = Math.max(fromJdn, event.startJdn); jdn <= end; jdn++) {
        out.push({ event, jdn });
      }
      return;
    }
    case 'weekly': {
      const start = Math.max(fromJdn, event.startJdn);
      const offset = ((start - event.startJdn) % 7 + 7) % 7;
      const first = offset === 0 ? start : start + (7 - offset);
      for (let jdn = first; jdn <= end; jdn += 7) out.push({ event, jdn });
      return;
    }
    case 'monthly': {
      const anchor = d2j(event.startJdn);
      const from = d2j(Math.max(fromJdn, event.startJdn));
      const to = d2j(end);
      // month index arithmetic; start at the later of anchor/from month
      const startIdx = Math.max(anchor.jy * 12 + (anchor.jm - 1), from.jy * 12 + (from.jm - 1));
      const endIdx = to.jy * 12 + (to.jm - 1);
      for (let idx = startIdx; idx <= endIdx; idx++) {
        const jy = Math.floor(idx / 12);
        const jm = (idx % 12) + 1;
        const jd = Math.min(anchor.jd, jalaaliMonthLength(jy, jm));
        pushIfInRange(out, event, j2d(jy, jm, jd), fromJdn, toJdn);
      }
      return;
    }
    case 'yearly': {
      const anchor = d2j(event.startJdn);
      const fromYear = Math.max(anchor.jy, d2j(Math.max(fromJdn, event.startJdn)).jy);
      const toYear = d2j(end).jy;
      for (let jy = fromYear; jy <= toYear; jy++) {
        const jd = Math.min(anchor.jd, jalaaliMonthLength(jy, anchor.jm));
        pushIfInRange(out, event, j2d(jy, anchor.jm, jd), fromJdn, toJdn);
      }
      return;
    }
  }
}

/** All occurrences of `events` with fromJdn <= jdn <= toJdn, sorted by day. */
export function occurrencesInRange(events: CalEvent[], fromJdn: number, toJdn: number): Occurrence[] {
  if (toJdn < fromJdn) return [];
  const out: Occurrence[] = [];
  for (const event of events) expandEvent(event, fromJdn, toJdn, out);
  out.sort((a, b) => a.jdn - b.jdn || a.event.title.localeCompare(b.event.title, 'fa'));
  return out;
}

/** Events occurring on one day. */
export function eventsOnDay(events: CalEvent[], jdn: number): CalEvent[] {
  return occurrencesInRange(events, jdn, jdn).map((o) => o.event);
}

/** First occurrence on/after `fromJdn`, or null if the event has ended. */
export function nextOccurrence(event: CalEvent, fromJdn: number): number | null {
  if (event.repeat === 'none') {
    return event.startJdn >= fromJdn ? event.startJdn : null;
  }
  // monthly/yearly always recur within ~13 months; daily/weekly within a week.
  // Search a generous window, then (for bounded events) respect untilJdn.
  const horizon = fromJdn + 800;
  const found = occurrencesInRange([event], fromJdn, horizon);
  return found.length > 0 ? found[0].jdn : null;
}

/* ================= search ================= */

/** Normalize Persian/Arabic text for forgiving matching. */
export function normalizeFaText(s: string): string {
  return s
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[ً-ٰٟ]/g, '') // Arabic diacritics
    .replace(/[‌‍]/g, ' ') // ZWNJ / ZWJ -> space
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Match title, note, category label/id and repeat label. Empty query -> []. */
export function searchEvents(events: CalEvent[], query: string): CalEvent[] {
  const q = normalizeFaText(query);
  if (!q) return [];
  return events.filter((ev) => {
    const haystack = normalizeFaText(
      [ev.title, ev.note ?? '', categoryInfo(ev.category).label, ev.category, REPEAT_LABELS[ev.repeat]].join(' '),
    );
    return q.split(' ').every((word) => haystack.includes(word));
  });
}

/** Merge imported events into existing ones, deduping by id. */
export function mergeEvents(
  existing: CalEvent[],
  incoming: CalEvent[],
): { merged: CalEvent[]; added: number } {
  const seen = new Set(existing.map((e) => e.id));
  const merged = [...existing];
  let added = 0;
  for (const ev of incoming) {
    if (seen.has(ev.id)) continue;
    seen.add(ev.id);
    merged.push(ev);
    added++;
  }
  return { merged, added };
}

/* ================= ICS export ================= */

function escapeIcsText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function unescapeIcsText(s: string): string {
  return s.replace(/\\(.)/g, (_m, ch: string) => {
    if (ch === 'n' || ch === 'N') return '\n';
    return ch; // \, \; \\ and anything else -> the char itself
  });
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function icsDate(jdn: number): string {
  const g = d2g(jdn);
  return `${String(g.gy).padStart(4, '0')}${pad2(g.gm)}${pad2(g.gd)}`;
}

function icsTimestamp(d: Date): string {
  return (
    `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}` +
    `T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`
  );
}

/** Fold a content line to <=75 octets (RFC 5545), never splitting a code point. */
function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (currentBytes + b > limit) {
      parts.push(current);
      current = ' ' + ch;
      currentBytes = 1 + b;
      limit = 75;
    } else {
      current += ch;
      currentBytes += b;
    }
  }
  if (current) parts.push(current);
  return parts.join('\r\n');
}

const RRULE_FREQ: Record<Exclude<RepeatKind, 'none'>, string> = {
  daily: 'DAILY',
  weekly: 'WEEKLY',
  monthly: 'MONTHLY',
  yearly: 'YEARLY',
};

export function exportICS(events: CalEvent[], now: Date = new Date()): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Taqvim//Taqvim Web//FA',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:تقویم',
  ];
  for (const ev of events) {
    const uid = ev.id.includes('@') ? ev.id : `${ev.id}@taqvim`;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${icsTimestamp(now)}`);
    lines.push(`DTSTART;VALUE=DATE:${icsDate(ev.startJdn)}`);
    lines.push(`DTEND;VALUE=DATE:${icsDate(ev.startJdn + 1)}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    if (ev.note) lines.push(`DESCRIPTION:${escapeIcsText(ev.note)}`);
    lines.push(`CATEGORIES:${escapeIcsText(categoryInfo(ev.category).label)}`);
    lines.push(`X-TAQVIM-CATEGORY:${ev.category}`);
    lines.push(`X-TAQVIM-REPEAT:${ev.repeat}`);
    if (ev.repeat === 'monthly' || ev.repeat === 'yearly') {
      // Jalali semantics; other apps expanding the Gregorian RRULE below
      // may land on different days.
      lines.push('X-TAQVIM-REPEAT-CALENDAR:JALALI');
    }
    if (ev.repeat !== 'none') {
      let rrule = `RRULE:FREQ=${RRULE_FREQ[ev.repeat]}`;
      if (ev.untilJdn !== undefined) rrule += `;UNTIL=${icsDate(ev.untilJdn)}`;
      lines.push(rrule);
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/* ================= ICS import ================= */

const CATEGORY_ALIASES: Record<string, EventCategory> = {
  work: 'work', کاری: 'work', کار: 'work',
  personal: 'personal', شخصی: 'personal',
  family: 'family', خانوادگی: 'family', خانواده: 'family',
  religious: 'religious', religion: 'religious', مذهبی: 'religious',
  health: 'health', سلامت: 'health', پزشکی: 'health',
  other: 'other', سایر: 'other',
};

function parseIcsDateToJdn(value: string): number | null {
  const v = value.trim();
  // 20240320 | 20240320T120000 | 20240320T120000Z | 2024-03-20[ T...]
  const m = v.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (!m) return null;
  const gy = +m[1], gm = +m[2], gd = +m[3];
  if (gm < 1 || gm > 12 || gd < 1 || gd > 31) return null;
  const jdn = g2d(gy, gm, gd);
  const back = d2g(jdn);
  if (back.gy !== gy || back.gm !== gm || back.gd !== gd) return null; // e.g. Feb 30
  return jdn;
}

function repeatFromFreq(freq: string): RepeatKind {
  switch (freq.toUpperCase()) {
    case 'DAILY': return 'daily';
    case 'WEEKLY': return 'weekly';
    case 'MONTHLY': return 'monthly';
    case 'YEARLY': return 'yearly';
    default: return 'none';
  }
}

/** JDN of the n-th (1-based) occurrence, for RRULE COUNT support. */
function nthOccurrenceJdn(event: CalEvent, n: number): number | null {
  if (n < 1) return null;
  if (event.repeat === 'none') return n === 1 ? event.startJdn : null;
  if (event.repeat === 'daily') return event.startJdn + (n - 1);
  if (event.repeat === 'weekly') return event.startJdn + (n - 1) * 7;
  const anchor = d2j(event.startJdn);
  if (event.repeat === 'monthly') {
    const idx = anchor.jy * 12 + (anchor.jm - 1) + (n - 1);
    const jy = Math.floor(idx / 12);
    const jm = (idx % 12) + 1;
    return j2d(jy, jm, Math.min(anchor.jd, jalaaliMonthLength(jy, jm)));
  }
  const jy = anchor.jy + (n - 1);
  return j2d(jy, anchor.jm, Math.min(anchor.jd, jalaaliMonthLength(jy, anchor.jm)));
}

/**
 * Tolerant ICS parser: line unfolding, DATE and DATE-TIME DTSTART,
 * SUMMARY / DESCRIPTION / CATEGORIES / RRULE / X-TAQVIM-* properties.
 * Events without a parseable DTSTART are skipped; a missing SUMMARY
 * becomes «رویداد بدون عنوان». UIDs are preserved as event ids
 * (a trailing "@taqvim" from our own export is stripped to round-trip).
 */
export function parseICS(text: string): CalEvent[] {
  // unfold: CRLF/LF followed by space/tab continues the previous line
  const rawLines = text.replace(/\r\n|\r/g, '\n').split('\n');
  const lines: string[] = [];
  for (const raw of rawLines) {
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += raw.slice(1);
    } else if (raw.trim() !== '') {
      lines.push(raw);
    }
  }

  const events: CalEvent[] = [];
  const usedIds = new Set<string>();
  let cur: Record<string, string> | null = null;

  const flush = () => {
    if (!cur) return;
    const props = cur;
    cur = null;
    const startJdn = props.DTSTART !== undefined ? parseIcsDateToJdn(props.DTSTART) : null;
    if (startJdn === null) return;

    let repeat: RepeatKind = 'none';
    let untilJdn: number | undefined;
    let count: number | undefined;
    if (props.RRULE) {
      for (const part of props.RRULE.split(';')) {
        const eq = part.indexOf('=');
        if (eq < 0) continue;
        const k = part.slice(0, eq).trim().toUpperCase();
        const v = part.slice(eq + 1).trim();
        if (k === 'FREQ') repeat = repeatFromFreq(v);
        else if (k === 'UNTIL') {
          const u = parseIcsDateToJdn(v);
          if (u !== null) untilJdn = u;
        } else if (k === 'COUNT') {
          const c = parseInt(v, 10);
          if (Number.isFinite(c) && c > 0) count = c;
        }
      }
    }
    // exact Taqvim semantics win over the Gregorian RRULE approximation
    const xRepeat = props['X-TAQVIM-REPEAT']?.trim().toLowerCase();
    if (isRepeat(xRepeat)) repeat = xRepeat;

    let category: EventCategory = 'other';
    const xCat = props['X-TAQVIM-CATEGORY']?.trim().toLowerCase();
    if (isCategory(xCat)) {
      category = xCat;
    } else if (props.CATEGORIES) {
      const first = props.CATEGORIES.split(/(?<!\\),/)[0];
      const key = normalizeFaText(unescapeIcsText(first));
      if (CATEGORY_ALIASES[key]) category = CATEGORY_ALIASES[key];
    }

    let id = props.UID?.trim() ?? '';
    if (id.endsWith('@taqvim')) id = id.slice(0, -'@taqvim'.length);
    if (!id) id = newEventId();
    if (usedIds.has(id)) {
      let n = 2;
      while (usedIds.has(`${id}-${n}`)) n++;
      id = `${id}-${n}`;
    }
    usedIds.add(id);

    const title = props.SUMMARY !== undefined
      ? unescapeIcsText(props.SUMMARY).trim()
      : '';
    const ev: CalEvent = {
      id,
      title: title || 'رویداد بدون عنوان',
      category,
      startJdn,
      repeat,
    };
    if (props.DESCRIPTION !== undefined) {
      const note = unescapeIcsText(props.DESCRIPTION).trim();
      if (note) ev.note = note;
    }
    if (untilJdn === undefined && count !== undefined && repeat !== 'none') {
      const last = nthOccurrenceJdn(ev, Math.min(count, 100000));
      if (last !== null) untilJdn = last;
    }
    if (untilJdn !== undefined) ev.untilJdn = untilJdn;
    events.push(ev);
  };

  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const namePart = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const name = namePart.split(';')[0].trim().toUpperCase();
    if (name === 'BEGIN' && value.trim().toUpperCase() === 'VEVENT') {
      cur = {};
    } else if (name === 'END' && value.trim().toUpperCase() === 'VEVENT') {
      flush();
    } else if (cur) {
      // keep first occurrence of each property (e.g. ignore later DTSTARTs)
      if (cur[name] === undefined) cur[name] = value;
    }
  }
  flush(); // tolerate a missing END:VEVENT

  events.sort((a, b) => a.startJdn - b.startJdn);
  return events;
}
