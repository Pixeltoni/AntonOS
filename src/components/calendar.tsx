import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useStore } from '../store';
import type { CalEvent, DateStr, EventColor, EventPriority, RepeatFreq } from '../types';
import { addDays, today } from '../lib/dates';
import { describeRepeat, guessSemesterStart, REPEAT_LABELS, slotSeries } from '../lib/recurrence';
import { defaultSemester } from '../demo';
import { askNotifications, notify } from '../lib/notify';
import { useToast } from './toast';
import { detachOccurrence, dueReminders, editWholeSeries, EVENT_COLORS, occurrenceDraft, validateEvent, type CalendarEntry } from '../lib/calendar';
import { ageOn, birthdayIn } from '../lib/people';
import { defaultStudy, planStudy } from '../lib/studyplan';
import { deleteEvent, feedIdFor, ownCopy } from '../lib/ioscal';
import { useDelete, useUndoable } from './undo';
import { askPhoneDelete } from './entrymenu';
import { Sheet } from './sheet';
import { Choice, Field, GrowArea, Toggle } from './ui';

/** Alle Einträge für den Kalender: eigene Termine plus Fristen aus anderen Bereichen. */
export function useCalendarEntries(): (CalendarEntry & { remind?: number | null })[] {
  const { data } = useStore();
  return useMemo(() => {
    const base = baseEntries(data);
    // Lernplan: Blöcke in freien Lücken bis zu den Prüfungen
    const { blocks } = planStudy(data.exams, data.sessions, base, data.settings.study ?? defaultStudy(), new Date());
    const study = blocks.map((b) => {
      const course = data.courses.find((c) => c.id === b.courseId);
      const exam = data.exams.find((x) => x.id === b.examId);
      return {
        key: `s-${b.examId}-${b.day}-${b.start}`,
        start: b.day,
        end: b.day,
        time: b.start,
        endTime: b.end,
        label: `Lernen: ${course?.code || course?.name || exam?.title || 'Prüfung'}`,
        note: exam ? `Lernplan für ${exam.title}` : 'Lernplan',
        kind: 'study' as const,
        href: '#/pruefungen',
        color: course?.color,
      };
    });
    return [...base, ...study];
  }, [data]);
}

/** Einträge ohne Lernplan (auch fürs Spiegeln in den iPhone-Kalender, components/ioscal.tsx) */
export function baseEntries(data: ReturnType<typeof useStore>['data']): (CalendarEntry & { remind?: number | null })[] {
  const single = (date: DateStr) => ({ start: date, end: date, endTime: '' });
  return [
    ...data.events.map((e) => ({
      key: `ev-${e.id}`,
      start: e.start,
      end: e.end && e.end >= e.start ? e.end : e.start,
      time: e.startTime,
      endTime: e.endTime,
      label: e.title,
      kind: 'event' as const,
      priority: e.priority,
      note: e.note,
      location: e.location || undefined,
      color: e.color ? EVENT_COLORS[e.color]?.hex : undefined,
      eventId: e.id,
      recur: e.repeat ?? undefined,
      remind: e.remind ?? null,
    })),
    // Stundenplan: Kurszeiten als wöchentliche Serien
    ...slotSeries(data.courses, data.settings.semester ?? defaultSemester(), guessSemesterStart(today())).map((s) => ({
      key: `l-${s.slot.id}`,
      start: s.start,
      end: s.start,
      time: s.slot.start,
      endTime: s.slot.end,
      // Lange Kursnamen als Kürzel, damit sie in Monats- und Wochenansicht lesbar bleiben
      label: s.course.name.length > 16 && s.course.code ? s.course.code : s.course.name,
      note: [s.course.name.length > 16 && s.course.code ? s.course.name : '', s.slot.kind, s.slot.room].filter(Boolean).join(', '),
      kind: 'lecture' as const,
      href: `#/kurse/${s.course.id}`,
      recur: s.rule,
      color: s.course.color,
      remind: data.settings.semester?.remind || null,
    })),
    ...data.tasks.filter((t) => t.due).map((t) => ({ key: `t-${t.id}`, ...single(t.due!), time: '', label: t.title, kind: 'task' as const, href: '#/aufgaben', done: t.status === 'erledigt' })),
    ...data.exams.map((e) => ({ key: `x-${e.id}`, ...single(e.date), time: e.time, label: e.title, kind: 'exam' as const, href: '#/pruefungen' })),
    ...data.projects.filter((p) => p.due).map((p) => ({ key: `p-${p.id}`, ...single(p.due!), time: '', label: p.title, kind: 'project' as const, href: `#/projekte/${p.id}`, done: p.status === 'abgeschlossen' })),
    // Geburtstage im letzten, diesem und den nächsten beiden Jahren
    ...(data.people ?? []).filter((p) => p.birthday).flatMap((p) => {
      const year = Number(today().slice(0, 4));
      return [year - 1, year, year + 1, year + 2].map((y) => {
        const date = birthdayIn(p.birthday, y);
        const age = ageOn(p, date);
        return { key: `b-${p.id}-${y}`, ...single(date), time: '', label: `${p.name}${age && age > 0 ? ` (${age})` : ''}`, note: 'Geburtstag', kind: 'birthday' as const, href: `#/menschen/${p.id}`, color: p.color || undefined };
      });
    }),
    ...(data.trips ?? []).map((tr) => ({ key: `r-${tr.id}`, start: tr.start, end: tr.end >= tr.start ? tr.end : tr.start, time: '', endTime: '', label: tr.title, note: 'Reise', kind: 'trip' as const, href: `#/reisen/${tr.id}` })),
  ];
}

const REMINDED_KEY = 'antonos:erinnert';

/** Erinnert vor Terminen und Vorlesungen – solange Daywerk offen ist (bzw. als App im Hintergrund läuft). */
export function useEventReminders() {
  const entries = useCalendarEntries();
  const { show } = useToast();
  const ref = useRef(entries);
  ref.current = entries;
  useEffect(() => {
    const check = () => {
      let done: string[] = [];
      try {
        done = JSON.parse(localStorage.getItem(REMINDED_KEY) ?? '[]');
      } catch {
        done = [];
      }
      const due = dueReminders(ref.current, new Date()).filter((r) => !done.includes(r.id));
      if (due.length === 0) return;
      for (const { entry, day } of due) {
        const when = day === today() ? `um ${entry.time}` : `morgen um ${entry.time}`;
        const body = [when, entry.location, entry.note].filter(Boolean).join(', ');
        notify(entry.label, body, entry.key).then((ok) => {
          if (!ok) show(`${entry.label} ${body}`, undefined, 10000);
        });
      }
      try {
        // Nur die letzten 200 merken
        localStorage.setItem(REMINDED_KEY, JSON.stringify([...done, ...due.map((r) => r.id)].slice(-200)));
      } catch {
        // dann eben ohne Merken
      }
    };
    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, [show]);
}

export type EventDraft = Omit<CalEvent, 'id'>;
export const blankEvent = (date: DateStr, startTime = ''): EventDraft => ({ title: '', note: '', location: '', start: date, end: null, startTime, endTime: '', priority: 'mittel', color: null });

const PRIORITIES: readonly (readonly [EventPriority, string])[] = [['niedrig', 'Niedrig'], ['mittel', 'Mittel'], ['hoch', 'Hoch']];
const REMINDERS: readonly (readonly [number, string])[] = [[0, 'Keine'], [5, '5 Min. vorher'], [15, '15 Min. vorher'], [30, '30 Min. vorher'], [60, '1 Std. vorher'], [1440, '1 Tag vorher']];

/** Blatt zum Anlegen und Bearbeiten eines Termins. `occurrence` = angeklickter Tag einer Serie. */
export function EventSheet({ initial, eventId, occurrence, onClose }: { initial: EventDraft; eventId?: string; occurrence?: DateStr; onClose: () => void }) {
  const { data, add, update, mutate } = useStore();
  const { show } = useToast();
  const del = useDelete();
  const undoable = useUndoable();
  // Aus einem iPhone-Kalender übernommen (lib/ioscal.ts)
  const iosCal = initial.ext ? data.settings.iosCal?.calendars.find((c) => feedIdFor(c.id) === initial.feedId) : undefined;
  const fromPhone = !!eventId && !!initial.ext;
  // Bei Serien zeigt das Blatt das angeklickte Vorkommen
  const inSeries = !!eventId && !!initial.repeat && !!occurrence;
  const [e, setE] = useState<EventDraft>(() => (inSeries ? occurrenceDraft(initial, occurrence!) : initial));
  const [multiDay, setMultiDay] = useState(!!initial.end && initial.end !== initial.start);
  const [allDay, setAllDay] = useState(!initial.startTime);
  const [error, setError] = useState('');
  const set = <K extends keyof EventDraft>(k: K, v: EventDraft[K]) => {
    setError('');
    setE((x) => ({ ...x, [k]: v }));
  };
  const overnight = !multiDay && !allDay && !!e.startTime && !!e.endTime && e.endTime < e.startTime;

  /** Eingaben bereinigen und prüfen; null bei Fehler */
  const finalDraft = (): EventDraft | null => {
    const final: EventDraft = {
      ...e,
      title: e.title.trim(),
      note: e.note.trim(),
      location: (e.location ?? '').trim(),
      // „22:00 bis 02:00“ an einem Tag heißt: endet am nächsten Tag
      end: overnight ? addDays(e.start, 1) : multiDay && e.end && e.end !== e.start ? e.end : null,
      startTime: allDay ? '' : e.startTime,
      endTime: allDay ? '' : e.endTime,
      repeat: e.repeat ? { ...e.repeat, until: e.repeat.until || null } : null,
      remind: !allDay && e.remind ? e.remind : null,
    };
    const problem = !allDay && !e.startTime ? 'Bitte gib eine Uhrzeit an oder wähle „Ganztägig“.' : validateEvent(final);
    setError(problem ?? '');
    return problem ? null : final;
  };

  const save = (scope: 'one' | 'all') => {
    const final = finalDraft();
    if (!final) return;
    if (final.remind) void askNotifications();
    if (inSeries && scope === 'one') {
      const { seriesPatch, single } = detachOccurrence(initial, occurrence!, final);
      update('events', eventId!, seriesPatch);
      add('events', single);
    } else if (inSeries) update('events', eventId!, editWholeSeries(initial, occurrence!, final));
    else if (eventId) update('events', eventId, final);
    else add('events', final);
    onClose();
  };

  const duplicate = () => {
    const final = finalDraft();
    if (!final) return;
    // Die Kopie ist ein eigener Termin, auch wenn das Original aus einem Abo oder vom iPhone kommt
    add('events', ownCopy(inSeries ? { ...final, repeat: null } : final));
    show(`„${final.title}“ dupliziert`);
    onClose();
  };

  const removeOne = () => {
    const repeat = initial.repeat!;
    undoable(`„${initial.title}“ gelöscht`, (d) => ({ ...d, events: d.events.map((x) => (x.id === eventId ? { ...x, repeat: { ...repeat, except: [...(repeat.except ?? []), occurrence!] } } : x)) }));
    onClose();
  };
  const removeAll = async () => {
    if (fromPhone) {
      if (!(await askPhoneDelete(iosCal))) return;
      mutate((d) => deleteEvent(d, eventId!));
    } else del('events', eventId!, initial.repeat ? 'Serie' : `„${initial.title}“`);
    onClose();
  };

  return (
    <Sheet
      title={eventId ? 'Termin bearbeiten' : 'Neuer Termin'}
      onClose={onClose}
      onSubmit={() => save('all')}
      submitLabel={eventId ? 'Sichern' : 'Eintragen'}
      submitDisabled={!e.title.trim()}
      foot={inSeries && (
        <div className="row fill">
          <button type="button" onClick={() => save('one')} disabled={!e.title.trim()}>Nur diesen</button>
          <button type="submit" className="primary" disabled={!e.title.trim()}>Alle Termine</button>
        </div>
      )}
      head={(
        <GrowArea
          className="sheet-name" autoFocus={!eventId} value={e.title} placeholder="Neuer Termin" aria-label="Name"
          onChange={(x) => set('title', x.target.value.replace(/\n/g, ' '))}
          onKeyDown={(x) => x.key === 'Enter' && (x.preventDefault(), x.currentTarget.blur())}
        />
      )}
    >
      {e.repeat && (
        <p className="note">
          {describeRepeat(e.repeat, e.start)}.
          {(e.repeat.except?.length ?? 0) > 0 && (
            <> {e.repeat.except!.length === 1 ? 'Ein Tag ist' : `${e.repeat.except!.length} Tage sind`} ausgelassen. <button type="button" className="link" onClick={() => set('repeat', { ...e.repeat!, except: [] })}>Wiederherstellen</button></>
          )}
        </p>
      )}
      {fromPhone && (
        <p className="note">
          Aus deinem iPhone-Kalender „{iosCal?.name ?? 'iPhone'}“.{' '}
          {iosCal?.writable === false ? 'Er ist schreibgeschützt: Änderungen gelten nur hier und werden beim nächsten Abgleich ersetzt.' : 'Änderungen landen auch dort.'}
        </p>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
      <textarea className="sheet-note" rows={1} value={e.note} onChange={(x) => set('note', x.target.value)} placeholder="Notiz" aria-label="Notiz" />

      <Toggle title="Ganztägig" on={allDay} onChange={setAllDay} />
      <label>{multiDay ? 'Von' : 'Tag'}<input type="date" value={e.start} onChange={(x) => x.target.value && set('start', x.target.value)} required /></label>
      {multiDay && <label>Bis<input type="date" value={e.end ?? ''} min={e.start} onChange={(x) => set('end', x.target.value || null)} /></label>}
      {!allDay && (
        <>
          <label>Beginn<input type="time" value={e.startTime} onChange={(x) => set('startTime', x.target.value)} /></label>
          <label>
            Ende<input type="time" value={e.endTime} onChange={(x) => set('endTime', x.target.value)} />
            {overnight && <small>Endet am nächsten Tag.</small>}
          </label>
        </>
      )}
      <Toggle title="Mehrere Tage" on={multiDay} onChange={(on) => { setMultiDay(on); if (on && !e.end) set('end', addDays(e.start, 1)); }} />
      <label>Ort<input value={e.location ?? ''} onChange={(x) => set('location', x.target.value)} placeholder="z. B. Bibliothek" /></label>
      {!fromPhone && (
        <label>Wiederholen
          <select value={e.repeat?.freq ?? ''} onChange={(x) => set('repeat', x.target.value ? { freq: x.target.value as RepeatFreq, until: e.repeat?.until ?? null, except: e.repeat?.except ?? [] } : null)}>
            <option value="">Nie</option>
            {(Object.keys(REPEAT_LABELS) as RepeatFreq[]).map((f) => <option key={f} value={f}>{REPEAT_LABELS[f]}</option>)}
          </select>
        </label>
      )}
      {e.repeat && <label>Endet am<input type="date" value={e.repeat.until ?? ''} min={e.start} onChange={(x) => set('repeat', { ...e.repeat!, until: x.target.value || null })} /></label>}
      {!allDay && (
        <label>Erinnerung
          <select value={e.remind ?? 0} onChange={(x) => set('remind', Number(x.target.value) || null)}>
            {REMINDERS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
          </select>
        </label>
      )}
      <Field title="Wichtigkeit" wrap>
        <div className="grow"><Choice label="Wichtigkeit" value={e.priority} options={PRIORITIES} onChange={(p) => set('priority', p)} /></div>
      </Field>
      <Field title="Farbe" text="Als kleiner Punkt im Kalender" wrap><ColorDots value={e.color} onChange={(c) => set('color', c)} /></Field>

      {eventId && (
        <>
          <button type="button" className="row-button ruled" onClick={duplicate}>Duplizieren</button>
          {inSeries && <button type="button" className="row-button ruled danger" onClick={removeOne}>Nur diesen Termin löschen</button>}
          <button type="button" className="row-button ruled danger" onClick={() => void removeAll()}>
            {initial.repeat ? 'Ganze Serie löschen' : iosCal?.writable === false ? 'Termin ausblenden' : 'Termin löschen'}
          </button>
        </>
      )}
    </Sheet>
  );
}

/** Farbe als Reihe kleiner Punkte; der erste steht für „keine“ (außer mit `none={false}`) */
export function ColorDots({ value, onChange, none = true }: { value: EventColor | null | undefined; onChange: (c: EventColor | null) => void; none?: boolean }) {
  return (
    <div className="color-dots" role="radiogroup" aria-label="Farbe">
      {none && <button type="button" role="radio" aria-checked={!value} aria-label="Keine Farbe" title="Keine" onClick={() => onChange(null)}><i className="none" /></button>}
      {(Object.keys(EVENT_COLORS) as EventColor[]).map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={EVENT_COLORS[c].label} title={EVENT_COLORS[c].label} style={{ ['--c']: EVENT_COLORS[c].hex } as CSSProperties} onClick={() => onChange(c)}><i /></button>
      ))}
    </div>
  );
}
