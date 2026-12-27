import { useState, type CSSProperties } from 'react';
import { CalendarOff, Pencil, Trash2 } from 'lucide-react';
import { useStore, newId } from '../store';
import type { Course, CourseSlot, ID } from '../types';
import { defaultSemester } from '../demo';
import { guessSemesterStart, nextOccurrence, slotSeries, WEEKDAY_NAMES } from '../lib/recurrence';
import { daysBetween, longDate, shortDay, today } from '../lib/dates';
import { slotTime, weekLines } from '../lib/studium';
import { listing } from '../lib/headline';
import { askNotifications } from '../lib/notify';
import { Empty, Panel, Toggle } from './ui';
import { AddButton, Sheet } from './sheet';
import { usePressMenu } from './pressmenu';
import { useUndoable } from './undo';

const SLOT_KINDS = ['Vorlesung', 'Übung', 'Tutorium', 'Seminar', 'Praktikum'];
const SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

function SlotSheet({ course, slot, next, onClose }: { course: Course; slot?: CourseSlot; next?: string | null; onClose: () => void }) {
  const { update } = useStore();
  const undoable = useUndoable();
  const [d, setD] = useState<Omit<CourseSlot, 'id'>>(slot ?? { day: 1, start: '08:15', end: '09:45', room: course.room, kind: 'Vorlesung', every: 1 });
  const set = (patch: Partial<CourseSlot>) => setD((x) => ({ ...x, ...patch }));
  const wrong = !!d.start && !!d.end && d.end <= d.start;
  const slots = course.slots ?? [];
  const except = d.except ?? [];
  const save = () => {
    const final = { ...d, room: d.room.trim(), from: d.every === 2 ? d.from : undefined };
    update('courses', course.id, { slots: slot ? slots.map((x) => (x.id === slot.id ? { ...final, id: slot.id } : x)) : [...slots, { ...final, id: newId() }] });
    onClose();
  };
  return (
    <Sheet title={slot ? 'Kurszeit' : 'Neue Kurszeit'} submitLabel={slot ? 'Sichern' : 'Hinzufügen'} submitDisabled={!d.start || !d.end || wrong} onSubmit={save} onClose={onClose}>
      <label>Tag<select value={d.day} onChange={(e) => set({ day: Number(e.target.value) })}>{WEEKDAY_NAMES.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</select></label>
      <label>Von<input type="time" value={d.start} onChange={(e) => set({ start: e.target.value })} required /></label>
      <label>Bis<input type="time" value={d.end} onChange={(e) => set({ end: e.target.value })} required /></label>
      {wrong && <p className="alert" role="alert">Das Ende muss nach dem Beginn liegen.</p>}
      <label>Art<select value={d.kind} onChange={(e) => set({ kind: e.target.value })}>{[...new Set([...SLOT_KINDS, d.kind])].map((k) => <option key={k}>{k}</option>)}</select></label>
      <label>Raum<input value={d.room} placeholder="H 1" onChange={(e) => set({ room: e.target.value })} /></label>
      <Toggle title="Nur alle zwei Wochen" on={d.every === 2} onChange={(on) => set({ every: on ? 2 : 1 })} />
      {d.every === 2 && <label>Erster Termin<input type="date" value={d.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} /></label>}
      {next && !except.includes(next) && <Toggle title="Fällt aus" text={longDate(next)} on={false} onChange={() => set({ except: [...except, next] })} />}
      {except.filter((x) => x >= today()).map((x) => <Toggle key={x} title="Fällt aus" text={longDate(x)} on onChange={() => set({ except: except.filter((y) => y !== x) })} />)}
      {slot && (
        <button
          type="button" className="row-button ruled danger"
          onClick={() => { onClose(); undoable('Kurszeit gelöscht', (all) => ({ ...all, courses: all.courses.map((c) => (c.id === course.id ? { ...c, slots: (c.slots ?? []).filter((x) => x.id !== slot.id) } : c)) })); }}
        >
          Kurszeit löschen
        </button>
      )}
    </Sheet>
  );
}

/** Zeiten eines Kurses auf der Kursseite; sie stehen dann jede Woche im Kalender */
export function CourseSlots({ course }: { course: Course }) {
  const { data, update } = useStore();
  const undoable = useUndoable();
  const menu = usePressMenu();
  const [open, setOpen] = useState<ID | 'neu' | null>(null);
  const t = today();
  const series = slotSeries([course], data.settings.semester ?? defaultSemester(), guessSemesterStart(t));
  const next = (s: CourseSlot) => {
    const x = series.find((y) => y.slot.id === s.id);
    return x ? nextOccurrence(x.rule, x.start, t) : null;
  };
  const slots = [...(course.slots ?? [])].sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
  const edited = slots.find((s) => s.id === open);
  return (
    <Panel title="Zeiten" actions={<AddButton label="Neue Kurszeit" onClick={() => setOpen('neu')} />}>
      {slots.length === 0 ? <Empty>Trag die Zeiten einmal ein, dann stehen sie jede Woche im Kalender.</Empty> : (
        <ul className="list">
          {slots.map((s) => {
            const n = next(s);
            const gone = (s.except ?? []).filter((x) => x >= t);
            return (
              <li key={s.id} {...menu.press(() => ({
                title: `${WEEKDAY_NAMES[s.day - 1]}, ${slotTime(s)}`, hint: [s.kind, s.room].filter(Boolean).join(', '),
                entries: [
                  { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setOpen(s.id) },
                  ...(n ? [{ label: `Fällt ${shortDay(n, t)} aus`, icon: <CalendarOff size={22} />, run: () => update('courses', course.id, { slots: slots.map((x) => (x.id === s.id ? { ...x, except: [...(x.except ?? []), n] } : x)) }) }] : []),
                  { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => undoable('Kurszeit gelöscht', (d) => ({ ...d, courses: d.courses.map((c) => (c.id === course.id ? { ...c, slots: (c.slots ?? []).filter((x) => x.id !== s.id) } : c)) })) },
                ],
              }))}>
                <button type="button" className="row-button" onClick={() => setOpen(s.id)}>
                  <span className="grow">
                    <strong>{WEEKDAY_NAMES[s.day - 1]}, {slotTime(s)}</strong>
                    <small>{[s.kind, s.room, s.every === 2 && 'alle zwei Wochen', gone.length && `fällt ${listing(gone.map((x) => shortDay(x, t)))} aus`].filter(Boolean).join(', ')}</small>
                  </span>
                  <span className="value">{!n ? 'vorbei' : daysBetween(t, n) > 1 && daysBetween(t, n) < 8 ? '' : shortDay(n, t)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {menu.element}
      {edited && <SlotSheet key={edited.id} course={course} slot={edited} next={next(edited)} onClose={() => setOpen(null)} />}
      {open === 'neu' && <SlotSheet course={course} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

/** Die Woche als Linien: ein Strich je Kurszeit, auf der Linie von heute steht der Punkt */
export function Timetable() {
  const { data } = useStore();
  const week = weekLines(data.courses);
  if (!week) return null;
  const now = new Date();
  const day = (now.getDay() + 6) % 7;
  const at = ((now.getHours() + now.getMinutes() / 60 - week.from) / (week.to - week.from)) * 100;
  const step = week.to - week.from > 9 ? 2 : 1;
  const first = week.from + ((step - (week.from % step)) % step);
  return (
    <div className="week-lines" role="group" aria-label="Stundenplan">
      {week.days.map((slots, d) => (
        <div key={d} className={d === day ? 'today' : ''} style={{ ['--lanes']: Math.max(1, ...slots.map((s) => s.lane + 1)) } as CSSProperties}>
          <b>{SHORT[d]}</b>
          <div>
            {slots.map((s) => (
              <a
                key={s.slot.id} href={`#/kurse/${s.course.id}`} style={{ left: `${s.left}%`, width: `${s.room}%`, ['--lane']: s.lane } as CSSProperties}
                aria-label={`${WEEKDAY_NAMES[d]}, ${slotTime(s.slot)}: ${s.course.name}, ${s.slot.kind}${s.slot.room ? `, ${s.slot.room}` : ''}`}
              >
                <i style={{ width: `${(s.width / s.room) * 100}%` }} />
                <strong>{s.course.name}</strong>
                <small>{s.slot.start}{s.slot.room ? `, ${s.slot.room}` : ''}</small>
              </a>
            ))}
            {d === day && at >= 0 && at <= 100 && <em style={{ left: `${at}%` }} aria-hidden="true" />}
          </div>
        </div>
      ))}
      <p aria-hidden="true">{Array.from({ length: Math.floor((week.to - first) / step) + 1 }, (_, i) => first + i * step).map((h) => <span key={h} style={{ left: `${((h - week.from) / (week.to - week.from)) * 100}%` }}>{h}</span>)}</p>
    </div>
  );
}

const REMIND: [number, string][] = [[0, 'keine'], [10, '10 Min. vorher'], [15, '15 Min. vorher'], [30, '30 Min. vorher'], [60, '1 Std. vorher']];

/** Vorlesungszeit und Erinnerung vor Vorlesungen */
export function SemesterSheet({ onClose }: { onClose: () => void }) {
  const { data, updateSettings } = useStore();
  const sem = data.settings.semester ?? defaultSemester();
  const set = (patch: Partial<typeof sem>) => updateSettings({ semester: { ...sem, ...patch } });
  return (
    <Sheet title="Semester" onClose={onClose}>
      <label>Vorlesungen ab<input type="date" value={sem.start} onChange={(e) => set({ start: e.target.value })} /></label>
      <label>Vorlesungen bis<input type="date" value={sem.end} min={sem.start} onChange={(e) => set({ end: e.target.value })} /></label>
      <label>Erinnerung<select value={sem.remind} onChange={(e) => { const remind = Number(e.target.value); set({ remind }); if (remind) void askNotifications(); }}>{REMIND.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
      <p className="note">Ohne Datum beginnt das Semester am 1. Oktober oder 1. April, und die Kurszeiten laufen ohne Ende weiter.</p>
    </Sheet>
  );
}
