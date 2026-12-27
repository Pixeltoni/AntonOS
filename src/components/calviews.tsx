import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as Click, type PointerEvent as Pointer, type ReactNode, type RefObject } from 'react';
import { CalendarPlus, NotebookPen, SunMedium } from 'lucide-react';
import { useStore } from '../store';
import type { CalEvent, DateStr } from '../types';
import { formatDate, isoWeek, longDate, parseDate, today } from '../lib/dates';
import { fromMin, isMultiDay, isTimedOn, layoutTimed, moveEvent, onDay, resizeEvent, sortEntries, spanLanes, timeRange, type CalendarEntry } from '../lib/calendar';
import { busyMinutes, dayStroke, monthDays, shownHours, spanLabel, untilLabel } from '../lib/calline';
import { stripEmoji } from '../lib/headline';
import { monthGrid, monthKey } from '../lib/life';
import { bump } from '../lib/haptics';
import { blankEvent, EventSheet, useCalendarEntries, type EventDraft } from './calendar';
import { useEntryMenu } from './entrymenu';
import { usePressMenu } from './pressmenu';
import { useUndoable } from './undo';

type OpenSheet = { initial: EventDraft; eventId?: string; occurrence?: DateStr };

interface Scope {
  entries: CalendarEntry[];
  /** Eigene Termine öffnen das Blatt, alles andere führt zu seiner Seite */
  open: (e: CalendarEntry, day: DateStr) => void;
  openNew: (day: DateStr, time?: string) => void;
  edit: (sheet: OpenSheet) => void;
  press: (e: CalendarEntry, day: DateStr) => ReturnType<ReturnType<typeof usePressMenu>['press']>;
  pressDay: (day: DateStr) => ReturnType<ReturnType<typeof usePressMenu>['press']>;
  menu: (el: HTMLElement, e: CalendarEntry, day: DateStr) => void;
  move: (e: CalendarEntry, days: number, minutes?: number) => void;
  resize: (e: CalendarEntry, minutes: number) => void;
}

const ScopeCtx = createContext<Scope | null>(null);
export const useCalendarScope = () => useContext(ScopeCtx)!;

/** Alles, was die Ansichten gemeinsam haben: Blatt, Menü beim Halten, Verschieben */
export function CalendarScope({ entries, onShowDay, children }: { entries: CalendarEntry[]; onShowDay?: (day: DateStr) => void; children: ReactNode }) {
  const { data } = useStore();
  const undoable = useUndoable();
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const pressMenu = usePressMenu();
  const open = (e: CalendarEntry, day: DateStr) => {
    const ev = data.events.find((x) => x.id === e.eventId);
    if (ev) setSheet({ initial: { ...ev }, eventId: ev.id, occurrence: day });
    else if (e.href) location.hash = e.href;
  };
  const entryMenu = useEntryMenu(open);
  const change = (e: CalendarEntry, text: string, patch: (ev: CalEvent) => Partial<CalEvent>) => {
    const ev = data.events.find((x) => x.id === e.eventId);
    if (ev && !ev.repeat) undoable(`„${ev.title}“ ${text}`, (d) => ({ ...d, events: d.events.map((x) => (x.id === ev.id ? { ...x, ...patch(x) } : x)) }));
  };
  const openNew = (day: DateStr, time = '') => setSheet({ initial: blankEvent(day, time) });
  const scope: Scope = {
    entries,
    open,
    openNew,
    edit: setSheet,
    press: (e, day) => pressMenu.press(() => entryMenu(e, day)),
    pressDay: (day) => pressMenu.press(() => ({
      title: longDate(day),
      entries: [
        { label: 'Neuer Termin', icon: <CalendarPlus size={22} />, run: () => openNew(day) },
        ...(onShowDay ? [{ label: 'Tag zeigen', icon: <SunMedium size={22} />, run: () => onShowDay(day) }] : []),
        ...(day <= today() ? [{ label: 'Im Tagebuch öffnen', icon: <NotebookPen size={22} />, run: () => { location.hash = `#/tagebuch/${day}`; } }] : []),
      ],
    })),
    menu: (el, e, day) => pressMenu.open(el, entryMenu(e, day)),
    move: (e, days, minutes = 0) => change(e, 'verschoben', (ev) => moveEvent(ev, days, minutes)),
    resize: (e, minutes) => change(e, 'geändert', (ev) => resizeEvent(ev, minutes)),
  };
  return (
    <ScopeCtx.Provider value={scope}>
      {children}
      {sheet && <EventSheet {...sheet} onClose={() => setSheet(null)} />}
      {pressMenu.element}
    </ScopeCtx.Provider>
  );
}

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
/** Eigene Termine ohne Wiederholung lassen sich ziehen */
const movable = (e: CalendarEntry) => !!e.eventId && !e.recur;
const colorOf = (e: CalendarEntry) => (e.color ? ({ ['--c']: e.color } as CSSProperties) : undefined);
/** Kurs- bzw. Kalenderfarbe als kleiner Punkt, Wichtiges als oranger */
const Mark = ({ e }: { e: CalendarEntry }) => (e.priority === 'hoch' ? <i className="dot" aria-label="wichtig" /> : e.color ? <i className="dot" style={colorOf(e)} aria-hidden="true" /> : null);
const hint = (e: CalendarEntry) => [e.label, timeRange(e), e.location, e.note].filter(Boolean).join('\n');

function useNow(): number {
  const read = () => new Date().getHours() * 60 + new Date().getMinutes();
  const [m, setM] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setM(read()), 30_000);
    return () => clearInterval(id);
  }, []);
  return m;
}

/** Der Monat am Handy: eine Zahl je Tag, darunter ein Strich. Je länger, desto voller. Die Lupe gleitet zum gewählten Tag. */
export function MonthGrid({ picked, onPick }: { picked: DateStr; onPick: (day: DateStr) => void }) {
  const { entries, pressDay } = useCalendarScope();
  const t = today();
  const month = monthKey(picked);
  const days = useMemo(() => monthDays(`${month}-01`), [month]);
  const load = useMemo(() => busyMinutes(entries, days), [entries, days]);
  const lead = (parseDate(days[0]).getDay() + 6) % 7;
  const at = lead + days.indexOf(picked);
  return (
    <div className="cal-month" role="group" aria-label={parseDate(picked).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}>
      <div className="cal-head" aria-hidden="true">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
      <div key={month} className="cal-grid turned">
        <i className="cal-lens" style={{ ['--c']: at % 7, ['--r']: Math.floor(at / 7) } as CSSProperties} aria-hidden="true" />
        {days.map((d, i) => (
          <button
            key={d} type="button" aria-pressed={d === picked} aria-label={`${longDate(d)}${load[i] ? ', mit Einträgen' : ''}`}
            className={`cal-day ${d === t ? 'today' : ''} ${d < t ? 'past' : ''}`}
            style={{ ['--l']: dayStroke(load[i]), gridColumn: i === 0 ? lead + 1 : undefined } as CSSProperties}
            onClick={() => onPick(d)} {...pressDay(d)}
          >
            <b>{i + 1}</b><i aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Tage nebeneinander, wie im Monat mit Strich und Lupe (auch bei den Aufgaben unter „Bald“) */
export function DayStrip({ days, load, picked, onPick, drop }: { days: DateStr[]; load: number[]; picked?: DateStr; onPick: (day: DateStr) => void; drop?: (day: DateStr) => string }) {
  const t = today();
  const at = picked ? days.indexOf(picked) : -1;
  return (
    <div className="cal-grid strip" role="group" aria-label="Tage">
      {at >= 0 && <i className="cal-lens" style={{ ['--c']: at } as CSSProperties} aria-hidden="true" />}
      {days.map((d, i) => (
        <button key={d} type="button" className={`cal-day ${d === t ? 'today' : ''} ${picked && d < t ? 'past' : ''}`} aria-pressed={picked ? d === picked : undefined} aria-label={longDate(d)} style={{ ['--l']: dayStroke(load[i]) } as CSSProperties} onClick={() => onPick(d)} data-drop={drop?.(d)}>
          <small>{WEEKDAYS[(parseDate(d).getDay() + 6) % 7]}</small>
          <b>{Number(d.slice(8))}</b>
          <i aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/** Die Einträge eines Tages als Zeilen: vorne die Uhrzeit, rechts leise bis wann */
export function DayEntries({ day }: { day: DateStr }) {
  const { entries, open, press } = useCalendarScope();
  const items = sortEntries(entries.filter((e) => onDay(e, day)));
  return (
    <ul className="list day-list">
      {items.map((e) => {
        const body = (
          <>
            <time>{isTimedOn(e, day) ? e.time : e.kind === 'task' || e.kind === 'project' ? 'Frist' : 'Tag'}</time>
            <span className="grow"><strong>{stripEmoji(e.label)}<Mark e={e} /></strong>{(e.location || e.note) && <small>{[e.location, e.note].filter(Boolean).join(', ')}</small>}</span>
            <span className="value">{untilLabel(e, day)}</span>
          </>
        );
        return (
          <li key={e.key} className={e.done ? 'done' : ''} {...press(e, day)}>
            {e.eventId ? <button type="button" className="grow" onClick={() => open(e, day)}>{body}</button> : <a className="grow" href={e.href}>{body}</a>}
          </li>
        );
      })}
    </ul>
  );
}

interface Drag {
  entry: CalendarEntry;
  col: number;
  mode: 'move' | 'resize';
  x0: number;
  y0: number;
  colW: number;
  active: boolean;
  timer?: ReturnType<typeof setTimeout>;
  /** Mit dem Finger gehalten und nicht bewegt: Menü statt Verschieben */
  menuTimer?: ReturnType<typeof setTimeout>;
  el: HTMLElement;
  days: number;
  minutes: number;
}

/**
 * Zeitraster für einen oder mehrere Tage. Was läuft, ist schwarz; eine orange Linie zeigt „jetzt“.
 * Eigene Termine lassen sich verschieben (auch auf andere Tage) und an der Unterkante verlängern,
 * mit dem Finger nach kurzem Halten. Ein Tipp ins Leere legt einen Termin an.
 */
export function Timeline({ days, onPickDay }: { days: DateStr[]; onPickDay?: (d: DateStr) => void }) {
  const { entries, open, openNew, press, menu, move, resize } = useCalendarScope();
  const n = days.length;
  const now = useNow();
  const t = today();
  const todayCol = days.indexOf(t);
  const [night, setNight] = useState(false);
  const [from, to] = night ? [0, 24] : shownHours(entries, days, todayCol >= 0 ? now : undefined);
  const hour = n > 1 ? 50 : 56;
  const y = (minute: number) => ((minute - from * 60) / 60) * hour;
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const quiet = useRef(false);
  const [preview, setPreview] = useState<{ key: string; mode: 'move' | 'resize'; days: number; minutes: number } | null>(null);
  const columns = days.map((d) => layoutTimed(entries, d));
  const { segments, lanes } = spanLanes(entries, days);
  const singles = days.map((d) => sortEntries(entries.filter((e) => onDay(e, d) && !isTimedOn(e, d) && !isMultiDay(e))));
  const wide = `calc((100% - var(--gutter-w)) / ${n})`;
  const left = (i: number) => `calc(var(--gutter-w) + ${wide} * ${i})`;

  // Während des Ziehens mit dem Finger nicht scrollen
  useEffect(() => {
    const el = canvas.current;
    const block = (ev: TouchEvent) => { if (drag.current?.active) ev.preventDefault(); };
    el?.addEventListener('touchmove', block, { passive: false });
    return () => el?.removeEventListener('touchmove', block);
  }, []);

  /** Den Klick direkt nach dem Loslassen nicht als „Öffnen“ werten */
  const swallow = () => {
    quiet.current = true;
    setTimeout(() => (quiet.current = false), 50);
  };
  const openMenu = (d: Drag) => {
    clearTimeout(d.menuTimer);
    drag.current = null;
    setPreview(null);
    quiet.current = true;
    menu(d.el, d.entry, days[d.col]);
    // Der Klick kommt erst beim Loslassen
    window.addEventListener('pointerup', swallow, { once: true });
  };
  const start = (ev: Pointer<HTMLElement>, entry: CalendarEntry, col: number, mode: Drag['mode']) => {
    if (ev.button > 0) return;
    ev.stopPropagation();
    const grid = canvas.current!.querySelector('.tl-col')?.getBoundingClientRect();
    const d: Drag = { entry, col, mode, x0: ev.clientX, y0: ev.clientY, colW: grid?.width ?? canvas.current!.clientWidth, active: ev.pointerType !== 'touch', el: ev.currentTarget, days: 0, minutes: 0 };
    if (!d.active) {
      d.timer = setTimeout(() => {
        d.active = true;
        bump();
        setPreview({ key: entry.key, mode, days: 0, minutes: 0 });
        if (mode === 'move') d.menuTimer = setTimeout(() => openMenu(d), 350);
      }, 350);
    }
    drag.current = d;
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
  };
  const dragging = (ev: Pointer) => {
    const d = drag.current;
    if (!d) return;
    const dx = ev.clientX - d.x0;
    const dy = ev.clientY - d.y0;
    if (!d.active) {
      // Bewegt, bevor das Halten erkannt wurde: das ist Scrollen
      if (Math.hypot(dx, dy) > 8) {
        clearTimeout(d.timer);
        drag.current = null;
      }
      return;
    }
    if (d.menuTimer) {
      if (Math.hypot(dx, dy) < 6) return;
      clearTimeout(d.menuTimer);
      d.menuTimer = undefined;
    }
    d.minutes = Math.round((dy / hour) * 4) * 15;
    d.days = d.mode === 'move' ? Math.max(-d.col, Math.min(n - 1 - d.col, Math.round(dx / d.colW))) : 0;
    setPreview({ key: d.entry.key, mode: d.mode, days: d.days, minutes: d.minutes });
  };
  const end = (cancel = false) => {
    const d = drag.current;
    drag.current = null;
    setPreview(null);
    if (!d) return;
    clearTimeout(d.timer);
    clearTimeout(d.menuTimer);
    if (!cancel && d.menuTimer) return openMenu(d);
    if (cancel || !d.active || (!d.days && !d.minutes)) {
      if (d.active && d.timer) swallow();
      return;
    }
    swallow();
    if (d.mode === 'move') move(d.entry, d.days, d.minutes);
    else resize(d.entry, d.minutes);
  };
  const handlers = { onPointerMove: dragging, onPointerUp: () => end(), onPointerCancel: () => end(true) };

  const addAt = (ev: Click<HTMLElement>, col: number) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const half = Math.floor(((ev.clientY - rect.top) / hour) * 2);
    openNew(days[col], fromMin(Math.min(47, Math.max(0, from * 2 + half)) * 30));
  };

  return (
    <div className={`tl ${n > 1 ? 'multi' : ''}`} style={{ ['--cols']: n } as CSSProperties}>
      {n > 1 && (
        <div className="tl-heads">
          {days.map((d, i) => (
            <button key={d} type="button" className={`cal-day ${d === t ? 'today' : ''} ${d < t ? 'past' : ''}`} onClick={() => onPickDay?.(d)} aria-label={longDate(d)}>
              <small>{WEEKDAYS[i]}</small><b>{Number(d.slice(8))}</b>
            </button>
          ))}
        </div>
      )}
      {(segments.length > 0 || singles.some((x) => x.length > 0)) && (
        <div className="tl-allday">
          {segments.map((s) => <EntryLine key={`${s.entry.key}-${s.col}`} e={s.entry} day={days[s.col]} className="bar" style={{ gridColumn: `${s.col + 2} / span ${s.span}`, gridRow: s.lane + 1 }} />)}
          {singles.map((list, i) => list.length > 0 && <div key={days[i]} style={{ gridColumn: i + 2, gridRow: lanes + 1 }}>{list.map((e) => <EntryLine key={e.key} e={e} day={days[i]} className="bar" />)}</div>)}
        </div>
      )}
      {!night && from > 0 && <button type="button" className="tl-night" onClick={() => setNight(true)}>Ab 0 Uhr zeigen</button>}
      <div ref={canvas} className="tl-canvas" style={{ height: (to - from) * hour }}>
        {Array.from({ length: to - from + 1 }, (_, i) => from + i).map((h) => (
          <div key={h} className="tl-hour" style={{ top: (h - from) * hour }} aria-hidden="true"><span className={todayCol >= 0 && Math.abs(h * 60 - now) < 22 ? 'near' : ''}>{h < 24 && `${String(h).padStart(2, '0')}:00`}</span></div>
        ))}
        {days.map((d, i) => <div key={d} className="tl-col" style={{ left: left(i), width: wide }} onClick={(ev) => !quiet.current && addAt(ev, i)} aria-hidden="true" />)}
        {columns.map((blocks, i) => blocks.map((b) => {
          const e = b.entry;
          const p = preview?.key === e.key ? preview : null;
          const begin = b.start + (p?.mode === 'move' ? p.minutes : 0);
          const stop = Math.max(begin + 15, b.end + (p ? p.minutes : 0));
          const height = Math.max(24, y(stop) - y(begin) - 3);
          const mine = movable(e);
          const running = days[i] === t && b.start <= now && now < b.end;
          const over = days[i] < t || (days[i] === t && b.end <= now);
          const props = {
            className: `tl-event ${running ? 'running' : over ? 'over' : ''} ${p ? 'dragging' : ''} ${mine ? 'mine' : ''} ${e.done ? 'done' : ''} ${height < 40 ? 'low' : ''}`,
            title: hint(e),
            style: { ...colorOf(e), top: y(begin) + 1, height, left: `calc(${left(i + (p?.days ?? 0))} + ${wide} * ${b.col / b.cols})`, width: `calc(${wide} / ${b.cols} - 4px)` } as CSSProperties,
          };
          const inner = (
            <>
              <strong><Mark e={e} />{stripEmoji(e.label)}</strong>
              {(height >= 40 || p) && <span>{p ? spanLabel(begin, stop) : timeRange(e)}</span>}
              {height > 66 && (e.location || e.note) && <span>{e.location || e.note}</span>}
              {mine && <i className="tl-grip" aria-hidden="true" onPointerDown={(ev) => start(ev, e, i, 'resize')} onClick={(ev) => ev.stopPropagation()} {...handlers} />}
            </>
          );
          if (!e.eventId) return <a key={e.key} href={e.href} {...props} {...press(e, days[i])}>{inner}</a>;
          return (
            <button
              key={e.key} type="button" {...props}
              {...(mine ? {
                onPointerDown: (ev: Pointer<HTMLElement>) => start(ev, e, i, 'move'), ...handlers,
                onContextMenu: (ev: Click<HTMLElement>) => { ev.preventDefault(); if (!drag.current?.timer) menu(ev.currentTarget, e, days[i]); },
              } : press(e, days[i]))}
              onClick={() => !quiet.current && open(e, days[i])}
            >
              {inner}
            </button>
          );
        }))}
        {todayCol >= 0 && now >= from * 60 && <div className="tl-now" style={{ top: y(now), ['--at']: left(todayCol), ['--w']: wide } as CSSProperties} aria-label="Jetzt"><time>{fromMin(now)}</time><i /></div>}
      </div>
    </div>
  );
}

const DRAG_TYPE = 'application/x-antonos-termin';

/** Ein Eintrag als eine Zeile Text: im Monat am PC und bei „ganztägig“ */
function EntryLine({ e, day, className = '', style, time = false, drag = false }: { e: CalendarEntry; day: DateStr; className?: string; style?: CSSProperties; time?: boolean; drag?: boolean }) {
  const { open, press } = useCalendarScope();
  const props = { className: `cal-line ${className} ${e.done ? 'done' : ''}`, style, title: hint(e), ...press(e, day) };
  const body = <><Mark e={e} />{time && e.time && <time>{e.time}</time>}<span>{stripEmoji(e.label)}</span></>;
  if (!e.eventId) return <a href={e.href} {...props} onClick={(ev) => ev.stopPropagation()}>{body}</a>;
  return (
    <button
      type="button" {...props} draggable={drag && movable(e)}
      onDragStart={(ev) => {
        ev.dataTransfer.setData(DRAG_TYPE, `${e.eventId}|${day}`);
        ev.dataTransfer.effectAllowed = 'move';
      }}
      onClick={(ev) => { ev.stopPropagation(); open(e, day); }}
    >
      {body}
    </button>
  );
}

/** So viele Zeilen je Tag in der Monatsansicht am PC, danach „3 weitere“ */
const MONTH_LINES = 4;

/** Der Monat am PC: Wochen mit Haarlinien, Einträge als Zeilen, mehrtägige als Balken; Termine lassen sich auf andere Tage ziehen */
export function MonthBoard({ anchor, onPickDay }: { anchor: DateStr; onPickDay: (d: DateStr) => void }) {
  const { entries, openNew, pressDay, move } = useCalendarScope();
  const t = today();
  const month = monthKey(anchor);
  const [over, setOver] = useState<DateStr | null>(null);
  const d0 = parseDate(anchor);
  const grid = monthGrid(d0.getFullYear(), d0.getMonth());
  const weeks = Array.from({ length: 6 }, (_, i) => grid.slice(i * 7, i * 7 + 7)).filter((w) => w.some((d) => monthKey(d) === month));
  return (
    <div className="mb">
      <div className="mb-heads" aria-hidden="true">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
      {weeks.map((days) => {
        const { segments, lanes } = spanLanes(entries, days);
        const bars = Math.min(lanes, MONTH_LINES - 1);
        return (
          <div key={days[0]} className="mb-week" style={{ gridTemplateRows: `40px ${'26px '.repeat(bars)}1fr` }}>
            {days.map((d, i) => (
              <div
                key={d} className={`mb-day ${over === d ? 'over' : ''}`} style={{ gridColumn: i + 1, gridRow: '1 / -1' }} onClick={() => openNew(d)} title={`${formatDate(d)}: klicken für neuen Termin`}
                onDragOver={(ev) => { if (ev.dataTransfer.types.includes(DRAG_TYPE)) { ev.preventDefault(); setOver(d); } }}
                onDragLeave={() => setOver((x) => (x === d ? null : x))}
                onDrop={(ev) => {
                  setOver(null);
                  const [id, was] = ev.dataTransfer.getData(DRAG_TYPE).split('|');
                  const e = entries.find((x) => x.eventId === id);
                  if (e && was && was !== d) move(e, Math.round((parseDate(d).getTime() - parseDate(was).getTime()) / 86_400_000));
                }}
              />
            ))}
            {days.map((d, i) => (
              <button key={d} type="button" className={`cal-day ${d === t ? 'today' : ''} ${d < t ? 'past' : ''} ${monthKey(d) !== month ? 'other' : ''}`} style={{ gridColumn: i + 1, gridRow: 1 }} onClick={() => onPickDay(d)} {...pressDay(d)} aria-label={longDate(d)}><b>{Number(d.slice(8))}</b></button>
            ))}
            <span className="mb-week-no" aria-label={`Woche ${isoWeek(parseDate(days[0]))}`}>{isoWeek(parseDate(days[0]))}</span>
            {segments.filter((s) => s.lane < bars).map((s) => <EntryLine key={`${s.entry.key}-${s.col}`} e={s.entry} day={days[s.col]} drag className={`bar ${s.before ? 'before' : ''} ${s.after ? 'after' : ''}`} style={{ gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: s.lane + 2 }} />)}
            {days.map((d, i) => {
              const items = sortEntries(entries.filter((e) => onDay(e, d) && !isMultiDay(e)));
              const hidden = segments.filter((s) => s.lane >= bars && s.col <= i && i < s.col + s.span).length;
              const room = MONTH_LINES - bars;
              const more = Math.max(0, items.length - room) + hidden;
              return (
                <div key={d} className={`mb-items ${d < t ? 'past' : ''}`} style={{ gridColumn: i + 1, gridRow: bars + 2 }}>
                  {items.slice(0, room).map((e) => <EntryLine key={e.key} e={e} day={d} time drag />)}
                  {more > 0 && <button type="button" className="cal-line more-line" onClick={() => onPickDay(d)}>{more} weitere</button>}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** Der Kalender klein für die Übersicht: Monat und darunter der gewählte Tag */
export function CalendarCard() {
  const entries = useCalendarEntries();
  const [day, setDay] = useState(today());
  return (
    <CalendarScope entries={entries}>
      <MonthGrid picked={day} onPick={setDay} />
      <DayEntries key={day} day={day} />
    </CalendarScope>
  );
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Wischen blättert: die Ansicht folgt dem Finger und gleitet beim Loslassen hinaus (nicht beim Ziehen von Terminen) */
export function useSwipeNav(ref: RefObject<HTMLElement | null>, go: (dir: -1 | 1) => void) {
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let from: { x: number; y: number } | null = null;
    let axis: 'x' | 'y' | null = null;
    let dx = 0;
    // Letzte Fingerpositionen für die Geschwindigkeit am Ende (ein kurzer Schnipser zählt auch nach langem Halten)
    let trail: { x: number; at: number }[] = [];
    // Nach dem Wischen kann noch ein Klick auf den Tag unter dem Finger folgen
    let deaf = 0;
    const onClick = (ev: MouseEvent) => {
      if (Date.now() >= deaf) return;
      ev.stopPropagation();
      ev.preventDefault();
    };
    const onStart = (ev: TouchEvent) => {
      const free = ev.touches.length === 1 && !(ev.target as HTMLElement).closest('.tl-event, input, textarea, .scroll-x');
      from = free ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null;
      axis = null;
      dx = 0;
      trail = [{ x: 0, at: Date.now() }];
    };
    const onMove = (ev: TouchEvent) => {
      if (!from) return;
      const x = ev.touches[0].clientX - from.x;
      const yy = ev.touches[0].clientY - from.y;
      if (!axis) {
        if (Math.hypot(x, yy) < 8) return;
        axis = Math.abs(x) > Math.abs(yy) * 1.2 ? 'x' : 'y';
      }
      if (axis !== 'x') return;
      if (ev.cancelable) ev.preventDefault();
      dx = x;
      const now = Date.now();
      trail.push({ x, at: now });
      while (trail.length > 2 && now - trail[0].at > 100) trail.shift();
      el.style.transform = `translateX(${x}px)`;
    };
    // iOS bricht die Berührung ab, wenn es die Geste selbst übernimmt: wie ein normales Loslassen behandeln
    const onEnd = () => {
      const moved = from && axis === 'x';
      from = null;
      if (!moved) return;
      deaf = Date.now() + 600;
      const w = el.getBoundingClientRect().width;
      const first = trail[0];
      const speed = (dx - first.x) / Math.max(1, Date.now() - first.at);
      const flick = Math.abs(dx) >= 30 && Math.abs(speed) >= 0.35 && Math.sign(speed) === Math.sign(dx);
      const turn = flick || Math.abs(dx) >= Math.min(w * 0.2, 90);
      const dir: -1 | 1 = dx < 0 ? 1 : -1;
      if (still()) {
        el.style.transform = '';
        if (turn) goRef.current(dir);
        return;
      }
      const at = `translateX(${dx}px)`;
      const move = turn
        ? el.animate([{ transform: at, opacity: 1 }, { transform: `translateX(${-dir * w * 0.6}px)`, opacity: 0 }], { duration: Math.max(90, Math.min(180, (w - Math.abs(dx)) / Math.max(Math.abs(speed), 1.2))), easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' })
        : el.animate([{ transform: at }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      el.style.transform = '';
      if (!turn) return;
      move.onfinish = () => {
        goRef.current(dir);
        move.cancel();
        el.animate([{ transform: `translateX(${dir * w * 0.25}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      };
    };
    el.addEventListener('click', onClick, true);
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('click', onClick, true);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [ref]);
}

