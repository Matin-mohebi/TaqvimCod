import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  d2j, d2g, hijriFromJdn, j2d, weekdayFromJdn, jalaaliMonthLength,
} from '../lib/dates';
import { forDay, nextHoliday, daysToNowruz } from '../lib/holidays';
import { faNum, faPad2, WEEKDAYS, WEEKDAYS_SHORT, JALALI_MONTHS, HIJRI_MONTHS, GREGORIAN_MONTHS } from '../lib/fa';
import {
  CATEGORIES, REPEAT_LABELS, categoryInfo, eventsOnDay, exportICS, loadEvents,
  mergeEvents, newEventId, nextOccurrence, occurrencesInRange, parseICS,
  saveEvents, searchEvents,
  type CalEvent, type EventCategory, type RepeatKind,
} from '../lib/events';
import {
  IconCheck, IconCopy, IconGift, IconNote, IconShare, IconSparkle,
  IconChevronLeft, IconChevronRight, IconWarning,
} from './icons';

interface Todo { id: number; text: string; done: boolean }
type PlannerData = Record<string, Todo[]>;
type ViewMode = 'month' | 'week' | 'year';

function loadPlanner(): PlannerData {
  try {
    const raw = localStorage.getItem('taqvim.planner.v1');
    return raw ? (JSON.parse(raw) as PlannerData) : {};
  } catch {
    return {};
  }
}

function savePlanner(d: PlannerData) {
  try { localStorage.setItem('taqvim.planner.v1', JSON.stringify(d)); } catch { /* ignore */ }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function formatJalali(jdn: number): string {
  const j = d2j(jdn);
  return `${faNum(j.jd)} ${JALALI_MONTHS[j.jm - 1]} ${faNum(j.jy)}`;
}

/* ================= Hero: today ================= */
function Hero({ today, hijriAdj, toast }: { today: number; hijriAdj: number; toast: (s: string) => void }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const iv = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(iv);
  }, []);

  const j = d2j(today);
  const g = d2g(today);
  const h = hijriFromJdn(today, hijriAdj);
  const nextHol = useMemo(() => nextHoliday(today, hijriAdj, 400), [today, hijriAdj]);
  const nowruz = useMemo(() => daysToNowruz(today), [today]);
  const info = forDay(today, hijriAdj);

  const hh = faPad2(now.getHours());
  const mm = faPad2(now.getMinutes());
  const ss = faPad2(now.getSeconds());

  const triple = `${faNum(j.jd)} ${JALALI_MONTHS[j.jm - 1]} ${faNum(j.jy)} — ${faNum(g.gd)} ${GREGORIAN_MONTHS[g.gm - 1]} ${faNum(g.gy)} — ${faNum(h.hd)} ${HIJRI_MONTHS[h.hm - 1]} ${faNum(h.hy)}`;

  const shareToday = async () => {
    const text = `امروز: ${WEEKDAYS[weekdayFromJdn(today)]} ${triple}`;
    try {
      if (navigator.share) await navigator.share({ title: 'تاریخ امروز', text });
      else throw new Error('no share');
    } catch {
      if (await copyText(text)) toast('تاریخ امروز کپی شد');
    }
  };

  return (
    <section className="hero" aria-label="امروز">
      <div className="hero-top">
        <div>
          <div className="hero-label">امروز · {WEEKDAYS[weekdayFromJdn(today)]}</div>
          <div className="hero-jdate">{faNum(j.jd)} {JALALI_MONTHS[j.jm - 1]} {faNum(j.jy)}</div>
        </div>
        <div>
          <div className="hero-clock" dir="ltr">{hh}:{mm}:{ss}</div>
          <div className="hero-gdate">{g.gd} {GREGORIAN_MONTHS[g.gm - 1]} {g.gy}</div>
        </div>
      </div>
      <div className="hero-row">
        {info.holiday && info.events.length > 0 && (
          <span className="hero-chip holiday-chip">
            <IconWarning /> {info.events.find((e) => e.holiday)?.fa ?? info.events[0].fa}
          </span>
        )}
        {nextHol && nextHol.days > 0 && (
          <button className="hero-chip" onClick={() => { document.getElementById('dp')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
            <IconGift /> تعطیلی بعدی: {nextHol.ev.fa} — {faNum(nextHol.days)} روز مانده
          </button>
        )}
        <button className="hero-chip" onClick={shareToday}>
          <IconShare /> کپی / اشتراک تاریخ
        </button>
        <span className="hero-chip" style={{ cursor: 'default' }}>
          <IconSparkle /> نوروز {faNum(nowruz.jy)}: {faNum(nowruz.days)} روز مانده
        </span>
      </div>
    </section>
  );
}

/* ================= Toolbar: view switch, search, filters, ICS ================= */
function CalendarToolbar({
  mode, setMode, query, setQuery, results, onJump,
  activeCats, onToggleCat, onAllCats, eventCount, onExport, onImport,
}: {
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  query: string;
  setQuery: (q: string) => void;
  results: { event: CalEvent; jdn: number; upcoming: boolean }[];
  onJump: (jdn: number) => void;
  activeCats: EventCategory[];
  onToggleCat: (c: EventCategory) => void;
  onAllCats: () => void;
  eventCount: number;
  onExport: () => void;
  onImport: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const modes: { id: ViewMode; label: string }[] = [
    { id: 'month', label: 'ماه' },
    { id: 'week', label: 'هفته' },
    { id: 'year', label: 'سال' },
  ];
  return (
    <section className="card cal-toolbar" aria-label="نما و رویدادها">
      <div className="seg cal-seg" role="tablist" aria-label="نوع نما">
        {modes.map((m) => (
          <button
            key={m.id}
            role="tab"
            aria-selected={mode === m.id}
            className={mode === m.id ? 'active' : ''}
            onClick={() => setMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="event-search">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="جست‌وجوی رویداد… (عنوان، یادداشت یا دسته)"
          aria-label="جست‌وجوی رویداد"
          maxLength={80}
        />
        {query && (
          <button className="search-clear" onClick={() => setQuery('')} aria-label="پاک کردن جست‌وجو">×</button>
        )}
      </div>
      {query.trim() && (
        <div className="search-results" aria-label="نتیجه‌های جست‌وجو">
          {results.length === 0 && <div className="empty-line">رویدادی با این جست‌وجو پیدا نشد.</div>}
          {results.map(({ event, jdn, upcoming }) => (
            <button key={event.id} className="search-hit" onClick={() => onJump(jdn)}>
              <span className="cat-dot" style={{ background: categoryInfo(event.category).color }} />
              <span className="search-hit-main">
                <span className="search-hit-title">{event.title}</span>
                <span className="search-hit-sub">
                  {categoryInfo(event.category).label}
                  {event.repeat !== 'none' ? ` · ${REPEAT_LABELS[event.repeat]}` : ''}
                  {' · '}{upcoming ? 'نزدیک‌ترین: ' : 'آغاز: '}{formatJalali(jdn)}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="cat-chips" aria-label="پالایهٔ دسته‌بندی رویدادها">
        <button
          className={`cat-chip${activeCats.length === CATEGORIES.length ? ' active' : ''}`}
          onClick={onAllCats}
        >
          همه
        </button>
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            className={`cat-chip${activeCats.includes(c.id) ? ' active' : ''}`}
            onClick={() => onToggleCat(c.id)}
            aria-pressed={activeCats.includes(c.id)}
          >
            <span className="cat-dot" style={{ background: c.color }} />
            {c.label}
          </button>
        ))}
      </div>

      <div className="ics-actions">
        <button className="mini-btn" onClick={onExport}>
          خروجی ICS{eventCount > 0 ? ` (${faNum(eventCount)} رویداد)` : ''}
        </button>
        <button className="mini-btn ghost" onClick={() => fileRef.current?.click()}>
          ورود ICS
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".ics,text/calendar"
          hidden
          aria-label="انتخاب فایل ICS"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onImport(file);
          }}
        />
      </div>
      <div className="ics-note">
        تکرار ماهانه و سالانه بر پایهٔ تقویم شمسی است؛ در برنامه‌های دیگر ممکن است روز آن متفاوت دیده شود.
      </div>
    </section>
  );
}

/* ================= Month grid ================= */
function MonthGrid({ selected, setSelected, today, hijriAdj, events }:
{ selected: number; setSelected: (jdn: number) => void; today: number; hijriAdj: number; events: CalEvent[] }) {
  const sel = d2j(selected);
  const [view, setView] = useState<{ jy: number; jm: number }>(() => ({ jy: sel.jy, jm: sel.jm }));
  const touchX = useRef<number | null>(null);

  // keep the grid month in sync when the selection jumps (e.g. another view)
  useEffect(() => {
    if (sel.jy !== view.jy || sel.jm !== view.jm) setView({ jy: sel.jy, jm: sel.jm });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const shiftMonth = useCallback((delta: number) => {
    setView((v) => {
      let jm = v.jm + delta;
      let jy = v.jy;
      if (jm > 12) { jm = 1; jy++; }
      if (jm < 1) { jm = 12; jy--; }
      return { jy, jm };
    });
  }, []);

  const cells = useMemo(() => {
    const first = j2d(view.jy, view.jm, 1);
    const lead = weekdayFromJdn(first); // 0 = Saturday
    const list: { jdn: number; inMonth: boolean }[] = [];
    for (let i = lead; i > 0; i--) list.push({ jdn: first - i, inMonth: false });
    const len = jalaaliMonthLength(view.jy, view.jm);
    for (let d = 0; d < len; d++) list.push({ jdn: first + d, inMonth: true });
    while (list.length % 7 !== 0 || list.length < 42) {
      const last = list[list.length - 1].jdn;
      list.push({ jdn: last + 1, inMonth: false });
      if (list.length >= 42) break;
    }
    return list;
  }, [view]);

  const dotsByJdn = useMemo(() => {
    const map = new Map<number, CalEvent[]>();
    if (cells.length === 0) return map;
    for (const occ of occurrencesInRange(events, cells[0].jdn, cells[cells.length - 1].jdn)) {
      const list = map.get(occ.jdn) ?? [];
      if (list.length < 3) list.push(occ.event);
      map.set(occ.jdn, list);
    }
    return map;
  }, [events, cells]);

  const isSelMonthToday = view.jy === sel.jy && view.jm === sel.jm;

  return (
    <section className="card" aria-label="تقویم ماه">
      <div className="month-nav">
        <button className="nav-btn" onClick={() => shiftMonth(-1)} aria-label="ماه قبل">
          <IconChevronRight />
        </button>
        <div className="month-title">{JALALI_MONTHS[view.jm - 1]} {faNum(view.jy)}</div>
        <button className="nav-btn" onClick={() => shiftMonth(1)} aria-label="ماه بعد">
          <IconChevronLeft />
        </button>
      </div>
      <div className="month-picks">
        <select
          className="pick"
          value={view.jm}
          onChange={(e) => setView((v) => ({ ...v, jm: +e.target.value }))}
          aria-label="انتخاب ماه"
        >
          {JALALI_MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>{m}</option>
          ))}
        </select>
        <select
          className="pick"
          value={view.jy}
          onChange={(e) => setView((v) => ({ ...v, jy: +e.target.value }))}
          aria-label="انتخاب سال"
        >
          {Array.from({ length: 121 }, (_, i) => 1350 + i).map((y) => (
            <option key={y} value={y}>{faNum(y)}</option>
          ))}
        </select>
        {!isSelMonthToday && (
          <button className="mini-btn ghost" onClick={() => setSelected(today)}>امروز</button>
        )}
      </div>

      <div
        className="grid-wrap"
        onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          if (Math.abs(dx) > 56) shiftMonth(dx > 0 ? -1 : 1);
          touchX.current = null;
        }}
      >
        <div className="grid-head">
          {WEEKDAYS_SHORT.map((w, i) => (
            <div key={w} className={`dow${i === 6 ? ' friday' : ''}`}>{w}</div>
          ))}
        </div>
        <div className="grid">
          {cells.map(({ jdn, inMonth }) => {
            const info = forDay(jdn, hijriAdj);
            const dayEvents = dotsByJdn.get(jdn) ?? [];
            const classes = [
              'day-cell',
              !inMonth ? 'other' : '',
              info.holiday ? 'holiday' : '',
              !info.holiday && weekdayFromJdn(jdn) === 6 ? 'friday' : '',
              jdn === selected ? 'selected' : '',
              jdn === today ? 'today' : '',
            ].filter(Boolean).join(' ');
            const jd = d2j(jdn).jd;
            return (
              <button
                key={jdn}
                className={classes}
                onClick={() => setSelected(jdn)}
                aria-label={`${WEEKDAYS[weekdayFromJdn(jdn)]} ${faNum(jd)} ${JALALI_MONTHS[d2j(jdn).jm - 1]}${dayEvents.length ? `، ${faNum(dayEvents.length)} رویداد` : ''}`}
              >
                <span>{faNum(jd)}</span>
                {(info.events.length > 0 || dayEvents.length > 0) && (
                  <span className="dots">
                    {info.events.length > 0 && (
                      <span className={`dot${info.holiday ? ' off' : ''}`} />
                    )}
                    {dayEvents.slice(0, 3).map((ev) => (
                      <span
                        key={ev.id}
                        className="dot ev-dot"
                        style={{ background: categoryInfo(ev.category).color }}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="grid-hint">برای جابه‌جایی ماه‌ها، صفحه را به چپ و راست بکشید</div>
      </div>
    </section>
  );
}

/* ================= Week view ================= */
function WeekView({ selected, setSelected, today, hijriAdj, events }:
{ selected: number; setSelected: (jdn: number) => void; today: number; hijriAdj: number; events: CalEvent[] }) {
  const weekStart = selected - weekdayFromJdn(selected); // Saturday
  const days = Array.from({ length: 7 }, (_, i) => weekStart + i);
  const first = d2j(weekStart);
  const last = d2j(weekStart + 6);
  const title = first.jm === last.jm && first.jy === last.jy
    ? `${faNum(first.jd)} تا ${faNum(last.jd)} ${JALALI_MONTHS[first.jm - 1]} ${faNum(first.jy)}`
    : `${formatJalali(weekStart)} تا ${formatJalali(weekStart + 6)}`;

  const byJdn = useMemo(() => {
    const map = new Map<number, CalEvent[]>();
    for (const occ of occurrencesInRange(events, weekStart, weekStart + 6)) {
      const list = map.get(occ.jdn) ?? [];
      list.push(occ.event);
      map.set(occ.jdn, list);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, weekStart]);

  return (
    <section className="card" aria-label="تقویم هفته">
      <div className="month-nav">
        <button className="nav-btn" onClick={() => setSelected(selected - 7)} aria-label="هفتهٔ قبل">
          <IconChevronRight />
        </button>
        <div className="month-title">{title}</div>
        <button className="nav-btn" onClick={() => setSelected(selected + 7)} aria-label="هفتهٔ بعد">
          <IconChevronLeft />
        </button>
      </div>
      {!(today >= weekStart && today <= weekStart + 6) && (
        <div className="month-picks">
          <button className="mini-btn ghost" onClick={() => setSelected(today)}>امروز</button>
        </div>
      )}
      <div className="week-grid">
        {days.map((jdn) => {
          const info = forDay(jdn, hijriAdj);
          const dayEvents = byJdn.get(jdn) ?? [];
          const j = d2j(jdn);
          const g = d2g(jdn);
          const classes = [
            'week-day',
            info.holiday ? 'holiday' : '',
            jdn === selected ? 'selected' : '',
            jdn === today ? 'today' : '',
          ].filter(Boolean).join(' ');
          return (
            <button key={jdn} className={classes} onClick={() => setSelected(jdn)}>
              <span className="week-day-head">
                <span className="week-dow">{WEEKDAYS[weekdayFromJdn(jdn)]}</span>
                <span className="week-jd">{faNum(j.jd)}</span>
                <span className="week-sub">
                  {JALALI_MONTHS[j.jm - 1]} · {faNum(g.gd)} {GREGORIAN_MONTHS[g.gm - 1]}
                  {jdn === today ? ' · امروز' : ''}
                </span>
              </span>
              {(info.events.length > 0 || dayEvents.length > 0) && (
                <span className="week-chips">
                  {info.events.map((ev, i) => (
                    <span key={`h${i}`} className={`week-chip${ev.holiday ? ' off' : ''}`}>{ev.fa}</span>
                  ))}
                  {dayEvents.map((ev) => (
                    <span key={ev.id} className="week-chip ev">
                      <span className="cat-dot" style={{ background: categoryInfo(ev.category).color }} />
                      {ev.title}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ================= Year view ================= */
function YearView({ selected, today, hijriAdj, onPickDay }:
{ selected: number; today: number; hijriAdj: number; onPickDay: (jdn: number) => void }) {
  const [viewYear, setViewYear] = useState(() => d2j(selected).jy);
  useEffect(() => {
    setViewYear(d2j(selected).jy);
  }, [selected]);

  return (
    <section className="card" aria-label="تقویم سال">
      <div className="month-nav">
        <button className="nav-btn" onClick={() => setViewYear((y) => y - 1)} aria-label="سال قبل">
          <IconChevronRight />
        </button>
        <div className="month-title">سال {faNum(viewYear)}</div>
        <button className="nav-btn" onClick={() => setViewYear((y) => y + 1)} aria-label="سال بعد">
          <IconChevronLeft />
        </button>
      </div>
      {viewYear !== d2j(today).jy && (
        <div className="month-picks">
          <button className="mini-btn ghost" onClick={() => onPickDay(today)}>امروز</button>
        </div>
      )}
      <div className="year-grid">
        {JALALI_MONTHS.map((monthName, mi) => {
          const jm = mi + 1;
          const first = j2d(viewYear, jm, 1);
          const lead = weekdayFromJdn(first);
          const len = jalaaliMonthLength(viewYear, jm);
          return (
            <div key={monthName} className="mini-month">
              <div className="mini-month-title">{monthName}</div>
              <div className="mini-head">
                {WEEKDAYS_SHORT.map((w, i) => (
                  <span key={w} className={i === 6 ? 'friday' : ''}>{w}</span>
                ))}
              </div>
              <div className="mini-grid">
                {Array.from({ length: lead }, (_, i) => (
                  <span key={`b${i}`} className="mini-blank" />
                ))}
                {Array.from({ length: len }, (_, i) => {
                  const jdn = first + i;
                  const info = forDay(jdn, hijriAdj);
                  const classes = [
                    'mini-day',
                    info.holiday ? 'holiday' : '',
                    jdn === selected ? 'selected' : '',
                    jdn === today ? 'today' : '',
                  ].filter(Boolean).join(' ');
                  return (
                    <button
                      key={jdn}
                      className={classes}
                      onClick={() => onPickDay(jdn)}
                      aria-label={`${faNum(i + 1)} ${monthName} ${faNum(viewYear)}`}
                    >
                      {faNum(i + 1)}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ================= Day panel: occasions, events, planner ================= */
function DayPanel({
  selected, today, hijriAdj, toast, events, onAddEvent, onDeleteEvent,
}: {
  selected: number;
  today: number;
  hijriAdj: number;
  toast: (s: string) => void;
  events: CalEvent[];
  onAddEvent: (ev: CalEvent) => void;
  onDeleteEvent: (id: string) => void;
}) {
  const [planner, setPlanner] = useState<PlannerData>(loadPlanner);
  const [text, setText] = useState('');
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const [confirmDelEvent, setConfirmDelEvent] = useState<string | null>(null);
  const [evTitle, setEvTitle] = useState('');
  const [evNote, setEvNote] = useState('');
  const [evCategory, setEvCategory] = useState<EventCategory>('personal');
  const [evRepeat, setEvRepeat] = useState<RepeatKind>('none');

  const j = d2j(selected);
  const g = d2g(selected);
  const h = hijriFromJdn(selected, hijriAdj);
  const info = forDay(selected, hijriAdj);
  const wd = weekdayFromJdn(selected);
  const key = String(selected);
  const todos = planner[key] ?? [];
  const doneCount = todos.filter((t) => t.done).length;
  const dayEvents = useMemo(() => eventsOnDay(events, selected), [events, selected]);

  const addTodo = () => {
    const t = text.trim();
    if (!t) return;
    const next = { ...planner, [key]: [...todos, { id: Date.now(), text: t, done: false }] };
    setPlanner(next);
    savePlanner(next);
    setText('');
  };

  const toggleTodo = (id: number) => {
    const next = { ...planner, [key]: todos.map((t) => (t.id === id ? { ...t, done: !t.done } : t)) };
    setPlanner(next);
    savePlanner(next);
  };

  const removeTodo = (id: number) => {
    if (confirmDel !== id) { setConfirmDel(id); window.setTimeout(() => setConfirmDel((c) => (c === id ? null : c)), 2600); return; }
    const next = { ...planner, [key]: todos.filter((t) => t.id !== id) };
    setPlanner(next);
    savePlanner(next);
    setConfirmDel(null);
    toast('کار حذف شد');
  };

  const addEvent = () => {
    const title = evTitle.trim();
    if (!title) { toast('عنوان رویداد را بنویسید'); return; }
    const ev: CalEvent = {
      id: newEventId(),
      title,
      category: evCategory,
      startJdn: selected,
      repeat: evRepeat,
    };
    if (evNote.trim()) ev.note = evNote.trim();
    onAddEvent(ev);
    setEvTitle('');
    setEvNote('');
    toast('رویداد افزوده شد');
  };

  const removeEvent = (id: string) => {
    if (confirmDelEvent !== id) {
      setConfirmDelEvent(id);
      window.setTimeout(() => setConfirmDelEvent((c) => (c === id ? null : c)), 2600);
      return;
    }
    onDeleteEvent(id);
    setConfirmDelEvent(null);
    toast('رویداد حذف شد');
  };

  const triple = `${WEEKDAYS[wd]} ${faNum(j.jd)} ${JALALI_MONTHS[j.jm - 1]} ${faNum(j.jy)} — ${faNum(g.gd)} ${GREGORIAN_MONTHS[g.gm - 1]} ${faNum(g.gy)} — ${faNum(h.hd)} ${HIJRI_MONTHS[h.hm - 1]} ${faNum(h.hy)}`;

  const copyDay = async () => {
    if (await copyText(triple)) toast('تاریخ کپی شد');
    else toast('کپی ممکن نشد');
  };
  const shareDay = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'تاریخ', text: triple });
      else throw new Error('no share');
    } catch {
      void copyDay();
    }
  };

  return (
    <section className="card" id="dp" aria-label="روز انتخاب‌شده">
      <div className="dp-head">
        <div>
          <div className="dp-jdate">
            {faNum(j.jd)} {JALALI_MONTHS[j.jm - 1]} {faNum(j.jy)}
            {selected === today && <span style={{ color: 'var(--accent-strong)', fontSize: 12 }}> · امروز</span>}
          </div>
          <div className="dp-gdate">{g.gd} {GREGORIAN_MONTHS[g.gm - 1]} {g.gy}</div>
          <div className="dp-hdate">{faNum(h.hd)} {HIJRI_MONTHS[h.hm - 1]} {faNum(h.hy)}</div>
        </div>
        <span className={`dp-weekday${info.holiday ? ' off' : ''}`}>{WEEKDAYS[wd]}</span>
      </div>

      {info.events.length > 0 && (
        <div className="events">
          {info.events.map((ev, i) => (
            <div key={i} className={`event${ev.holiday ? ' off' : ' plain'}`}>
              <span className="badge">{ev.holiday ? 'تعطیل' : 'مناسبت'}</span>
              <span>{ev.fa}</span>
            </div>
          ))}
        </div>
      )}

      <div className="mini-actions">
        <button className="mini-btn" onClick={copyDay}><IconCopy /> کپی تاریخ</button>
        <button className="mini-btn ghost" onClick={shareDay}><IconShare /> اشتراک‌گذاری</button>
      </div>

      <h4 className="card-title" style={{ marginTop: 18 }}>
        <IconSparkle /> رویدادهای این روز
      </h4>
      {dayEvents.length === 0 ? (
        <div className="empty-line">برای این روز رویدادی ثبت نشده است.</div>
      ) : (
        <div className="cal-events">
          {dayEvents.map((ev) => (
            <div key={ev.id} className="cal-event">
              <span className="cal-event-bar" style={{ background: categoryInfo(ev.category).color }} />
              <span className="cal-event-main">
                <span className="cal-event-title">{ev.title}</span>
                <span className="cal-event-sub">
                  {categoryInfo(ev.category).label}
                  {ev.repeat !== 'none' ? ` · ${REPEAT_LABELS[ev.repeat]}` : ''}
                  {ev.startJdn !== selected ? ` · از ${formatJalali(ev.startJdn)}` : ''}
                  {ev.untilJdn !== undefined ? ` · تا ${formatJalali(ev.untilJdn)}` : ''}
                </span>
                {ev.note && <span className="cal-event-note">{ev.note}</span>}
              </span>
              <button
                className={`del${confirmDelEvent === ev.id ? ' confirm' : ''}`}
                onClick={() => removeEvent(ev.id)}
              >
                {confirmDelEvent === ev.id ? 'تأیید؟' : 'حذف'}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="event-form" aria-label="افزودن رویداد">
        <input
          value={evTitle}
          onChange={(e) => setEvTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') addEvent(); }}
          placeholder={`رویداد تازه برای ${formatJalali(selected)}…`}
          maxLength={120}
          aria-label="عنوان رویداد"
        />
        <div className="event-form-row">
          <select
            className="pick"
            value={evCategory}
            onChange={(e) => setEvCategory(e.target.value as EventCategory)}
            aria-label="دسته‌بندی رویداد"
          >
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
          <select
            className="pick"
            value={evRepeat}
            onChange={(e) => setEvRepeat(e.target.value as RepeatKind)}
            aria-label="تکرار رویداد"
          >
            {(Object.keys(REPEAT_LABELS) as RepeatKind[]).map((r) => (
              <option key={r} value={r}>{REPEAT_LABELS[r]}</option>
            ))}
          </select>
        </div>
        <div className="event-form-row">
          <input
            value={evNote}
            onChange={(e) => setEvNote(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addEvent(); }}
            placeholder="یادداشت (اختیاری)…"
            maxLength={300}
            aria-label="یادداشت رویداد"
          />
          <button className="mini-btn event-add" onClick={addEvent}>افزودن رویداد</button>
        </div>
      </div>

      <h4 className="card-title" style={{ marginTop: 18 }}>
        <IconNote /> برنامه‌ریز این روز
      </h4>
      <div className="planner-add">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') addTodo(); }}
          placeholder="یک کار برای این روز بنویس…"
          maxLength={140}
        />
        <button className="add-btn" onClick={addTodo} aria-label="افزودن کار">+</button>
      </div>
      {todos.length > 0 && (
        <>
          <div className="todos">
            {todos.map((t) => (
              <div key={t.id} className={`todo${t.done ? ' done' : ''}`}>
                <button className="check" onClick={() => toggleTodo(t.id)} aria-label="انجام شد">
                  <IconCheck />
                </button>
                <span className="txt">{t.text}</span>
                <button
                  className={`del${confirmDel === t.id ? ' confirm' : ''}`}
                  onClick={() => removeTodo(t.id)}
                >
                  {confirmDel === t.id ? 'تأیید؟' : 'حذف'}
                </button>
              </div>
            ))}
          </div>
          <div className="progress-line">
            <div className="progress-fill" style={{ width: `${Math.round((doneCount / todos.length) * 100)}%` }} />
          </div>
          <div className="progress-text">
            {faNum(doneCount)} از {faNum(todos.length)} انجام شد
          </div>
        </>
      )}
    </section>
  );
}

/* ================= View ================= */
export default function CalendarView({ today, hijriAdj, toast }: { today: number; hijriAdj: number; toast: (s: string) => void }) {
  const [selected, setSelected] = useState(today);
  const [mode, setMode] = useState<ViewMode>('month');
  const [events, setEvents] = useState<CalEvent[]>(loadEvents);
  const [activeCats, setActiveCats] = useState<EventCategory[]>(() => CATEGORIES.map((c) => c.id));
  const [query, setQuery] = useState('');

  const persist = useCallback((next: CalEvent[]) => {
    setEvents(next);
    saveEvents(next);
  }, []);

  const filteredEvents = useMemo(
    () => events.filter((ev) => activeCats.includes(ev.category)),
    [events, activeCats],
  );

  const searchResults = useMemo(
    () => searchEvents(events, query).slice(0, 20).map((event) => {
      const next = nextOccurrence(event, today);
      return { event, jdn: next ?? event.startJdn, upcoming: next !== null };
    }),
    [events, query, today],
  );

  const jumpTo = useCallback((jdn: number) => {
    setSelected(jdn);
    setMode('month');
    window.setTimeout(() => {
      document.getElementById('dp')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }, []);

  const toggleCat = useCallback((c: EventCategory) => {
    setActiveCats((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  }, []);

  const exportEvents = useCallback(() => {
    if (events.length === 0) {
      toast('هنوز رویدادی برای خروجی گرفتن نیست');
      return;
    }
    const blob = new Blob([exportICS(events)], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'taqvim-events.ics';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`${faNum(events.length)} رویداد صادر شد`);
  }, [events, toast]);

  const importEvents = useCallback(async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseICS(text);
      if (parsed.length === 0) {
        toast('در این فایل رویدادی پیدا نشد');
        return;
      }
      const { merged, added } = mergeEvents(events, parsed);
      persist(merged);
      toast(added > 0
        ? `${faNum(added)} رویداد وارد شد`
        : 'همهٔ رویدادهای فایل از پیش موجود بودند');
    } catch {
      toast('خواندن فایل ممکن نشد');
    }
  }, [events, persist, toast]);

  return (
    <>
      <Hero today={today} hijriAdj={hijriAdj} toast={toast} />
      <CalendarToolbar
        mode={mode}
        setMode={setMode}
        query={query}
        setQuery={setQuery}
        results={searchResults}
        onJump={(jdn) => { setQuery(''); jumpTo(jdn); }}
        activeCats={activeCats}
        onToggleCat={toggleCat}
        onAllCats={() => setActiveCats(CATEGORIES.map((c) => c.id))}
        eventCount={events.length}
        onExport={exportEvents}
        onImport={(f) => { void importEvents(f); }}
      />
      {mode === 'month' && (
        <MonthGrid selected={selected} setSelected={setSelected} today={today} hijriAdj={hijriAdj} events={filteredEvents} />
      )}
      {mode === 'week' && (
        <WeekView selected={selected} setSelected={setSelected} today={today} hijriAdj={hijriAdj} events={filteredEvents} />
      )}
      {mode === 'year' && (
        <YearView selected={selected} today={today} hijriAdj={hijriAdj} onPickDay={jumpTo} />
      )}
      <DayPanel
        selected={selected}
        today={today}
        hijriAdj={hijriAdj}
        toast={toast}
        events={events}
        onAddEvent={(ev) => persist([...events, ev])}
        onDeleteEvent={(id) => persist(events.filter((ev) => ev.id !== id))}
      />
    </>
  );
}
