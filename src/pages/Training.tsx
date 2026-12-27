import { useState, type CSSProperties } from 'react';
import { CalendarPlus, Pencil, Plus, Trash2, TrendingUp, Undo2 } from 'lucide-react';
import type { DateStr, TrainingDay, Workout } from '../types';
import { addDays, longDate, parseDate, shortDay, today } from '../lib/dates';
import { DEFAULT_WORKOUT_MINUTES, weekOf } from '../lib/rings';
import { roughly } from '../lib/headline';
import { doneSets } from '../lib/rest';
import { Bars, CheckCircle, Choice, Empty, GrowArea, NameField, PageHeader, Panel } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { DaySheet, DeleteSeriesButton, LogSheet, ProgressSheet, readDraft, TrainingPlan } from '../components/lifting';
import { RestBar } from '../components/rest';
import { MoreButton, usePressMenu } from '../components/pressmenu';
import { buildSeparateDay, formatNumber, MAX_SERIES, nextTrainingDay, seriesDates, trainingLine, volume, type WorkoutRepeat } from '../lib/training';
import { weekdayOf } from '../lib/recurrence';
import { newId, useStore } from '../store';
import { LiftFun } from '../components/fun';
import { useDelete } from '../components/undo';

const TYPES = ['Laufen', 'Krafttraining', 'Radfahren', 'Schwimmen', 'Yoga', 'Dehnen', 'Mannschaftssport', 'Sonstiges'];
const minutesOf = (w: Workout) => (w.minutes && w.minutes > 0 ? w.minutes : DEFAULT_WORKOUT_MINUTES);

/** Trainings als Zeilen: Geplantes mit Kreis zum Abhaken, Geschafftes schlicht */
export function WorkoutList({ workouts, onOpen }: { workouts: Workout[]; onOpen?: (w: Workout) => void }) {
  const { update } = useStore();
  const del = useDelete();
  const menu = usePressMenu();
  const t = today();
  if (workouts.length === 0) return <Empty>Keine Trainings.</Empty>;
  const planned = workouts.some((w) => !w.done);
  const text = (w: Workout) => [
    w.type !== w.title && !w.exercises?.length && w.type,
    w.minutes && `${w.minutes} Min.`,
    w.exercises?.length && `${w.exercises.length} ${w.exercises.length === 1 ? 'Übung' : 'Übungen'}`,
    w.exercises?.some((e) => volume(e.sets) > 0) && `${formatNumber(w.exercises.reduce((s, e) => s + volume(e.sets), 0))} kg`,
    w.notes,
  ].filter(Boolean).join(', ');
  return (
    <>
      <ul className="list" style={planned ? ({ ['--inset']: '42px' } as CSSProperties) : undefined}>
        {workouts.map((w) => {
          const toggle = () => update('workouts', w.id, { done: !w.done });
          const body = <><span className="grow"><strong>{w.title}</strong>{text(w) && <small>{text(w)}</small>}</span><span className="value">{shortDay(w.date, t)}</span></>;
          return (
            <li key={w.id} {...menu.press(() => ({
              title: w.title, hint: longDate(w.date),
              entries: [
                ...(onOpen ? [{ label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => onOpen(w) }] : []),
                ...(w.done ? [{ label: 'Doch noch offen', icon: <Undo2 size={22} />, run: toggle }] : []),
                { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('workouts', w.id, 'Training') },
              ],
            }))}>
              {planned && <CheckCircle on={w.done} label={`${w.title} ${w.done ? 'wieder offen' : 'erledigt'}`} onClick={toggle} />}
              {onOpen ? <button type="button" className="row-button" onClick={() => onOpen(w)}>{body}</button> : body}
            </li>
          );
        })}
      </ul>
      {menu.element}
    </>
  );
}

type Draft = Omit<Workout, 'id'>;

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const REPEATS: [WorkoutRepeat, string][] = [['einmal', 'Einmal'], ['woechentlich', 'Jede Woche'], ['monatlich', 'Jeden Monat']];

function WorkoutSheet({ initial, id, onClose }: { initial: Draft; id?: string; onClose: () => void }) {
  const { data, add, update, mutate } = useStore();
  const del = useDelete();
  const [w, setW] = useState<Draft>(initial);
  const [minutes, setMinutes] = useState(initial.minutes ? String(initial.minutes) : '');
  const [repeat, setRepeat] = useState<WorkoutRepeat>('einmal');
  const [weekdays, setWeekdays] = useState<number[]>([weekdayOf(initial.date)]);
  const [until, setUntil] = useState<DateStr>(addDays(initial.date, 7 * 8 - 1));
  const t = today();
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setW((x) => ({ ...x, [k]: v }));
  const plan = data.trainingPlan;
  const dates = id ? [w.date] : seriesDates(repeat, w.date, until, weekdays);
  const series = dates.length > 1;
  const toggleDay = (n: number) => setWeekdays((ds) => (ds.includes(n) ? (ds.length > 1 ? ds.filter((x) => x !== n) : ds) : [...ds, n].sort()));
  const pickRepeat = (r: WorkoutRepeat) => {
    setRepeat(r);
    setUntil(addDays(w.date, r === 'monatlich' ? 182 : 7 * 8 - 1));
  };
  const day = (d: DateStr) => parseDate(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  return (
    <Sheet
      title={id ? 'Training' : series ? 'Trainings planen' : 'Neues Training'}
      submitLabel={id ? 'Sichern' : series ? `${dates.length} planen` : 'Hinzufügen'}
      onClose={onClose}
      submitDisabled={!w.title.trim() && !w.type}
      onSubmit={() => {
        const m = Number(minutes);
        const final: Draft = { ...w, title: w.title.trim() || w.type, notes: w.notes.trim(), minutes: m > 0 ? m : undefined, done: id ? w.done : w.date <= t };
        if (id) update('workouts', id, final);
        else if (!series) add('workouts', final);
        else {
          // Serie: jeder Termin wird ein eigenes, geplantes Training
          const seriesId = newId();
          mutate((d) => ({ ...d, workouts: [...d.workouts, ...dates.map((date) => ({ ...final, id: newId(), date, done: false, seriesId }))] }));
        }
        onClose();
      }}
    >
      <NameField label="Titel" value={w.title} placeholder={w.type === 'Laufen' ? '5 km Lauf' : w.type} onChange={(title) => set('title', title)} />
      <label>Art
        <select
          value={w.planDayId ?? w.type}
          onChange={(e) => {
            const d = plan.find((x) => x.id === e.target.value);
            setW((x) => (d ? { ...x, planDayId: d.id, title: d.name, type: 'Krafttraining' } : { ...x, type: e.target.value, planDayId: undefined, title: x.planDayId ? '' : x.title }));
          }}
        >
          {plan.length > 0 && <optgroup label="Aus dem Plan">{plan.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>}
          <optgroup label="Sport">{TYPES.map((x) => <option key={x}>{x}</option>)}</optgroup>
        </select>
      </label>
      {!id && <Choice label="Wiederholen" value={repeat} options={REPEATS} onChange={pickRepeat} />}
      {!id && repeat === 'woechentlich' && (
        <div className="days" role="group" aria-label="Wochentage">
          {WEEKDAYS.map((label, i) => (
            <button key={label} type="button" aria-pressed={weekdays.includes(i + 1)} className={weekdays.includes(i + 1) ? 'selected' : ''} onClick={() => toggleDay(i + 1)}>{label}</button>
          ))}
        </div>
      )}
      <label>{!id && repeat !== 'einmal' ? 'Ab' : 'Datum'}<input type="date" value={w.date} onChange={(e) => e.target.value && set('date', e.target.value)} /></label>
      {!id && repeat !== 'einmal' && <label>Bis<input type="date" value={until} min={w.date} onChange={(e) => e.target.value && setUntil(e.target.value)} /></label>}
      <label>Minuten<input inputMode="numeric" value={minutes} placeholder={String(DEFAULT_WORKOUT_MINUTES)} onChange={(e) => setMinutes(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
      <label>Notiz<GrowArea value={w.notes} placeholder="Zeit, Strecke, Gefühl" onChange={(e) => set('notes', e.target.value)} /></label>
      {!id && repeat !== 'einmal' && (
        <p className="note">{dates.length === 1 ? `Ein Termin am ${day(dates[0])}.` : `${dates.length} Termine vom ${day(dates[0])} bis zum ${day(dates[dates.length - 1])}.`}{dates.length >= MAX_SERIES ? ` Mehr als ${MAX_SERIES} gehen nicht auf einmal.` : ''}</p>
      )}
      {id && <button type="button" className="row-button ruled danger" onClick={() => { del('workouts', id, 'Training'); onClose(); }}>Training löschen</button>}
      {id && <DeleteSeriesButton workout={{ ...initial, id } as Workout} onDone={onClose} />}
    </Sheet>
  );
}

type Open = { kind: 'training'; initial: Draft; id?: string } | { kind: 'eintragen'; day?: TrainingDay; workout?: Workout } | { kind: 'tag'; day?: TrainingDay } | { kind: 'fortschritt' };

export function Training() {
  const { data, mutate } = useStore();
  const t = today();
  const [open, setOpen] = useState<Open | null>(null);
  const [all, setAll] = useState(false);
  const close = () => setOpen(null);

  const sorted = [...data.workouts].sort((a, b) => b.date.localeCompare(a.date));
  const planned = sorted.filter((w) => !w.done).reverse();
  const done = sorted.filter((w) => w.done);
  const week = weekOf(t).map((d) => ({ d, minutes: done.filter((w) => w.date === d).reduce((s, w) => s + minutesOf(w), 0) }));
  const weekMinutes = week.reduce((s, x) => s + x.minutes, 0);
  const plan = data.trainingPlan;
  const draft = readDraft();
  const running = plan.find((d) => d.id === draft?.dayId);
  const next = running ?? nextTrainingDay(plan, data.workouts);
  // Trainings aus dem Plan öffnen die Eintragsansicht mit Gewicht und Wiederholungen
  const openWorkout = (w: Workout) => setOpen(w.planDayId || w.exercises?.length ? { kind: 'eintragen', workout: w, day: plan.find((d) => d.id === w.planDayId) } : { kind: 'training', initial: { ...w }, id: w.id });
  const addNew = () => setOpen({ kind: 'training', initial: { title: '', type: TYPES[0], date: t, done: true, notes: '' } });

  return (
    <>
      <PageHeader
        title="Training"
        headline={trainingLine({ plan, workouts: data.workouts, day: t, weekMinutes, running: running && draft ? { name: running.name, sets: doneSets(draft) } : null })}
        actions={
          <>
            {plan.length > 0 && (
              <MoreButton label="Plan" entries={[
                { label: 'Fortschritt', icon: <TrendingUp size={22} />, run: () => setOpen({ kind: 'fortschritt' }) },
                { label: 'Trainingstag hinzufügen', icon: <CalendarPlus size={22} />, run: () => setOpen({ kind: 'tag' }) },
                ...(plan.some((d) => d.separate) ? [] : [{ label: 'Körpertraining hinzufügen', icon: <Plus size={22} />, run: () => mutate((d) => ({ ...d, trainingPlan: [...d.trainingPlan, buildSeparateDay(newId)] })) }]),
              ]} />
            )}
            <AddButton label="Neues Training" onClick={addNew} />
          </>
        }
      />
      {!open && <RestBar />}
      {next && <button type="button" className="primary wide" onClick={() => setOpen({ kind: 'eintragen', day: next })}>{running ? 'Weiter trainieren' : `${next.name} starten`}</button>}
      <TrainingPlan onLog={(day) => setOpen({ kind: 'eintragen', day })} onEdit={(day) => setOpen({ kind: 'tag', day })} />
      <Panel title="Diese Woche">
        <Bars label={`Minuten pro Tag, zusammen ${roughly(weekMinutes)}`} max={30} bars={week.map((x) => ({ key: x.d, text: x.minutes ? String(x.minutes) : parseDate(x.d).toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', ''), value: x.minutes, now: x.d === t }))} />
      </Panel>
      {planned.length > 0 && (
        <Panel title="Geplant">
          <WorkoutList workouts={planned.slice(0, 12)} onOpen={openWorkout} />
          {planned.length > 12 && <p className="note">Dazu {planned.length - 12} weitere danach.</p>}
        </Panel>
      )}
      <LiftFun />
      {done.length > 0 && (
        <Panel title="Verlauf">
          <WorkoutList workouts={done.slice(0, all ? undefined : 8)} onOpen={openWorkout} />
          {done.length > 8 && !all && <button type="button" className="row-button ruled" onClick={() => setAll(true)}><span className="grow">Alle {done.length} zeigen</span></button>}
        </Panel>
      )}
      {open?.kind === 'eintragen' && <LogSheet key={open.workout?.id ?? open.day?.id} workout={open.workout} day={open.day} onClose={close} />}
      {open?.kind === 'training' && <WorkoutSheet initial={open.initial} id={open.id} onClose={close} />}
      {open?.kind === 'tag' && <DaySheet day={open.day} onClose={close} />}
      {open?.kind === 'fortschritt' && <ProgressSheet onClose={close} />}
    </>
  );
}
