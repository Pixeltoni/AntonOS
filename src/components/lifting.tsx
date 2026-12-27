import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, Pencil, Play, Trash2 } from 'lucide-react';
import { newId, useStore } from '../store';
import type { DateStr, ExerciseLog, ID, PlanExercise, SetLog, TrainingDay, Workout } from '../types';
import { dayMonth, relativeLabel, shortDay, today } from '../lib/dates';
import { listing } from '../lib/headline';
import {
  bestSet, buildPlan, compareSets, dayTargetSummary, describeComparison, describeTarget, exerciseHistory, formatNumber,
  formatSets, formatTarget, isRepsOnly, lastSessionOf, nextTrainingDay, parseNumber, previousEntry, removeSeriesFrom, setText, targetFor, timedExercise,
  totalReps, volume, withoutWeight, type ExerciseEntry, type NextTarget,
} from '../lib/training';
import { DEFAULT_REST, doneSets, minutesSince, nextOpenSet, parseDraft, REST_CHOICES, setLabel, type DraftSet, type WorkoutDraft } from '../lib/rest';
import { success, tap } from '../lib/haptics';
import { AddRow, CheckCircle, CheckMark, Choice, Empty, Field, GrowArea, NameField, Panel, Stepper, Toggle } from './ui';
import { Curve } from './line';
import { usePressMenu } from './pressmenu';
import { Sheet } from './sheet';
import { RestBar, useNow, useRest } from './rest';
import { useToast } from './toast';
import { useDelete, useUndoable } from './undo';
import { askConfirm } from './dialog';

/* ---------- Training eintragen ---------- */

type SetDraft = DraftSet;
type RowDraft = {
  exerciseId: ID;
  name: string;
  target: string;
  prev: ExerciseEntry | null;
  /** Ziel für heute (nur bei neuen Trainings) */
  goal: NextTarget | null;
  timed: boolean;
  sets: SetDraft[];
};

const DRAFT_KEY = 'antonos:training-entwurf';

/** Laufendes Training von heute (optional nur für einen Plan-Tag) */
export function readDraft(dayId?: ID): WorkoutDraft | null {
  try {
    const d = parseDraft(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null'));
    return d && d.date === today() && (!dayId || d.dayId === dayId) ? d : null;
  } catch {
    return null;
  }
}

function writeDraft(d: WorkoutDraft | null) {
  try {
    if (d) localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // dann eben ohne Entwurf
  }
}

const toSets = (sets: SetDraft[], repsOnly = false): SetLog[] =>
  sets.map((s) => ({ weight: repsOnly ? 0 : parseNumber(s.w) ?? 0, reps: Math.round(parseNumber(s.r) ?? 0) })).filter((s) => s.reps > 0);

/** Letztes Mal – bei Tagen nur mit Wiederholungen ohne Gewicht */
function prevFor(workouts: Workout[], id: ID, name: string, date: DateStr, skip: ID | undefined, repsOnly: boolean): ExerciseEntry | null {
  const prev = previousEntry(workouts, id, name, date, skip);
  return prev && repsOnly ? { ...prev, sets: withoutWeight(prev.sets) } : prev;
}

function buildRows(day: TrainingDay | undefined, workout: Workout | undefined, workouts: Workout[], date: DateStr): RowDraft[] {
  const logged = workout?.exercises ?? [];
  const repsOnly = isRepsOnly(day);
  const planned: { ex?: PlanExercise; id: ID; name: string; target: string; count: number }[] = (day?.exercises ?? []).map((e) => ({ ex: e, id: e.id, name: e.name, target: e.reps ? `${e.sets} × ${e.reps}` : `${e.sets} Sätze`, count: e.sets }));
  // Beim Bearbeiten auch Übungen zeigen, die inzwischen aus dem Plan entfernt wurden
  for (const l of logged) if (!planned.some((p) => p.id === l.exerciseId)) planned.push({ id: l.exerciseId, name: l.name, target: '', count: l.sets.length });
  return planned.map((p) => {
    const prev = prevFor(workouts, p.id, p.name, date, workout?.id, repsOnly);
    const own = logged.find((l) => l.exerciseId === p.id);
    const goal = !workout && p.ex ? targetFor(workouts, p.ex, date, undefined, repsOnly) : null;
    const sets: SetDraft[] = own
      ? own.sets.map((s) => ({ w: repsOnly ? '' : formatNumber(s.weight), r: String(s.reps) }))
      : goal
        // Neu mit Ziel: Zielgewicht vorbelegen, Ziel-Wiederholungen nur als Vorschlag (grau)
        ? goal.reps.map(() => ({ w: goal.weight > 0 ? formatNumber(goal.weight) : '', r: '' }))
        // Ohne Ziel: Gewicht vom letzten Mal vorbelegen
        : Array.from({ length: Math.max(1, prev?.sets.length ?? p.count) }, (_, i) => {
            const last = prev?.sets[Math.min(i, (prev?.sets.length ?? 1) - 1)];
            return { w: last && last.weight > 0 ? formatNumber(last.weight) : '', r: '' };
          });
    return { exerciseId: p.id, name: p.name, target: p.target, prev, goal, timed: timedExercise({ name: p.name, reps: p.ex?.reps }), sets };
  });
}

/** Grauer Vorschlag für einen Satz: das Ziel, sonst der Satz vom letzten Mal */
function hintFor(r: RowDraft, k: number): SetLog | null {
  if (r.goal) return { weight: r.goal.weight, reps: r.goal.reps[Math.min(k, r.goal.reps.length - 1)] };
  const sets = r.prev?.sets ?? [];
  return sets.length ? sets[Math.min(k, sets.length - 1)] : null;
}

export function LogSheet({ day, workout, onClose }: { day?: TrainingDay; workout?: Workout; onClose: () => void }) {
  const { data, add, update, updateSettings } = useStore();
  const del = useDelete();
  const rest = useRest();
  const { show } = useToast();
  const t = today();
  /** Neues Training von einem Plan-Tag: Sätze abhaken, Satzpause, Entwurf */
  const live = !workout && !!day;
  const [restored] = useState(() => (live ? readDraft(day!.id) : null));
  const [date, setDate] = useState<DateStr>(workout?.date ?? t);
  const [minutes, setMinutes] = useState(restored?.minutes ?? (workout?.minutes ? String(workout.minutes) : ''));
  const [notes, setNotes] = useState(restored?.notes ?? workout?.notes ?? '');
  const [startedAt, setStartedAt] = useState<number | null>(restored?.startedAt ?? null);
  const [rows, setRows] = useState<RowDraft[]>(() => {
    const built = buildRows(day, workout, data.workouts, workout?.date ?? t);
    if (!restored) return built;
    return built.map((r) => {
      const saved = restored.rows.find((x) => x.exerciseId === r.exerciseId);
      return saved && saved.sets.length ? { ...r, sets: saved.sets } : r;
    });
  });
  const name = day?.name ?? workout?.title ?? 'Training';
  /** Körpertraining & Co.: nur Wiederholungen, kein Gewicht */
  const repsOnly = isRepsOnly(day);
  const restSeconds = data.settings.restSeconds ?? DEFAULT_REST;
  const now = useNow(live && startedAt !== null, 30_000);
  const list = useRef<HTMLDivElement>(null);

  // Laufendes Training merken, sobald der erste Satz abgehakt ist
  useEffect(() => {
    if (!live || startedAt === null) return;
    writeDraft({ dayId: day!.id, date, startedAt, minutes, notes, rows: rows.map((r) => ({ exerciseId: r.exerciseId, sets: r.sets })) });
  }, [live, day, date, startedAt, minutes, notes, rows]);

  // Beim Nachtragen mit anderem Datum „Letztes Mal“ neu bestimmen, eingetragene Sätze bleiben
  const changeDate = (d: DateStr) => {
    setDate(d);
    setRows((rs) => rs.map((r) => ({ ...r, prev: prevFor(data.workouts, r.exerciseId, r.name, d, workout?.id, repsOnly) })));
  };
  const setRow = (i: number, fn: (r: RowDraft) => RowDraft) => setRows((rs) => rs.map((r, j) => (j === i ? fn(r) : r)));
  const setCell = (i: number, k: number, key: 'w' | 'r', v: string) =>
    setRow(i, (r) => ({ ...r, sets: r.sets.map((s, j) => (j === k ? { ...s, [key]: v } : s)) }));
  const addSet = (i: number) => setRow(i, (r) => ({ ...r, sets: [...r.sets, { ...(r.sets[r.sets.length - 1] ?? { w: '', r: '' }), done: false }] }));
  const removeSet = (i: number, k: number) => setRow(i, (r) => ({ ...r, sets: r.sets.filter((_, j) => j !== k) }));
  const sameAsLast = (i: number) => setRow(i, (r) => (r.prev ? { ...r, sets: r.prev.sets.map((s) => ({ w: s.weight > 0 ? formatNumber(s.weight) : '', r: String(s.reps) })) } : r));

  /** Satz geschafft: leere Felder übernehmen den Vorschlag, dann startet die Satzpause */
  const toggleDone = (i: number, k: number) => {
    const row = rows[i];
    const set = row.sets[k];
    if (set.done) {
      setRow(i, (r) => ({ ...r, sets: r.sets.map((s, j) => (j === k ? { ...s, done: false } : s)) }));
      return;
    }
    const hint = hintFor(row, k);
    const w = repsOnly ? '' : set.w.trim() || (hint && hint.weight > 0 ? formatNumber(hint.weight) : '');
    const r = set.r.trim() || (hint && hint.reps > 0 ? String(hint.reps) : '');
    if (!r) {
      show(`Trag erst die ${row.timed ? 'Sekunden' : 'Wiederholungen'} für Satz ${k + 1} ein.`);
      return;
    }
    const next = rows.map((x, j) => (j === i ? { ...x, sets: x.sets.map((s, m) => (m === k ? { ...s, w, r, done: true } : s)) } : x));
    setRows(next);
    if (startedAt === null) setStartedAt(Date.now());
    const pos = nextOpenSet(next, i, k);
    if (!pos) {
      rest.skip();
      success();
      show('Alle Sätze geschafft, jetzt nur noch sichern.', undefined, 5000);
      return;
    }
    tap();
    const nr = next[pos.row];
    const ns = nr.sets[pos.set];
    const nh = hintFor(nr, pos.set);
    const goalWeight = repsOnly ? 0 : parseNumber(ns.w) ?? nh?.weight ?? 0;
    const goalReps = Math.round(parseNumber(ns.r) ?? nh?.reps ?? 0);
    rest.start(restSeconds, { exercise: row.name, next: setLabel(nr.name, pos.set, nr.sets.length), goal: setText(goalWeight, goalReps, nr.timed) });
  };

  const logs: ExerciseLog[] = rows.map((r) => ({ exerciseId: r.exerciseId, name: r.name, sets: toSets(r.sets, repsOnly) })).filter((l) => l.sets.length > 0);
  const suggested = startedAt !== null ? minutesSince(startedAt, now) : null;

  const save = () => {
    const m = Number(minutes) || suggested || 0;
    const final: Omit<Workout, 'id'> = {
      title: name, type: 'Krafttraining', date, done: true, notes: notes.trim(),
      minutes: m > 0 ? m : undefined, planDayId: day?.id ?? workout?.planDayId, exercises: logs,
    };
    if (workout) update('workouts', workout.id, final);
    else add('workouts', final);
    if (live) {
      writeDraft(null);
      rest.skip();
    }
    onClose();
  };

  const discard = async () => {
    if (!(await askConfirm({ title: 'Laufendes Training verwerfen?', message: 'Abgehakte Sätze gehen verloren.', action: 'Verwerfen', danger: true }))) return;
    writeDraft(null);
    rest.skip();
    onClose();
  };

  /** Der nächste offene Satz: hier steht der Punkt, und „Satz geschafft“ hakt ihn ab */
  const next = live ? nextOpenSet(rows, 0, -1) : null;
  useEffect(() => {
    if (startedAt !== null) list.current?.querySelector('.set.now')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [next?.row, next?.set, startedAt]);

  return (
    <Sheet title={name} submitLabel={next ? 'Satz geschafft' : 'Sichern'} submitDisabled={!next && logs.length === 0} onClose={onClose} onSubmit={() => (next ? toggleDone(next.row, next.set) : save())}>
      {live && <RestBar />}
      {rows.length === 0 && <Empty>Dieser Tag hat noch keine Übungen. Halte ihn im Plan gedrückt, um welche einzutragen.</Empty>}
      <div className="sets" ref={list}>
        {rows.map((r, i) => {
          const current = toSets(r.sets, repsOnly);
          // Beim Abhaken erst vergleichen, wenn alle Sätze der Übung stehen
          const compared = r.prev && current.length > 0 && (!live || current.length === r.sets.length) ? compareSets(current, r.prev.sets) : null;
          return (
            <section key={r.exerciseId}>
              <h3>{r.name}</h3>
              <p className="note">
                {r.goal ? <>Ziel {formatTarget(r.goal, r.timed)}{r.goal.kind !== 'halten' && `, ${describeTarget(r.goal, r.timed)}`}<br /></> : r.target && <>Geplant {r.target}<br /></>}
                {r.prev ? <>{relativeLabel(r.prev.date, t).replace(/^./, (c) => c.toUpperCase())} {formatSets(r.prev.sets, r.timed)} <button type="button" className="link" onClick={() => sameAsLast(i)}>Übernehmen</button></> : 'Heute ist der Startwert.'}
                {r.goal?.kind === 'leichter' && <><br />Dreimal kein Fortschritt: Eine leichtere Einheit gibt dem Körper Zeit.</>}
              </p>
              {r.sets.map((s, k) => {
                const hint = hintFor(r, k);
                const now = next?.row === i && next.set === k;
                return (
                  <div key={k} className={`set ${repsOnly ? 'plain' : ''} ${s.done ? 'done' : ''} ${now ? 'now' : ''}`}>
                    <span className="quiet-num">{k + 1}</span>
                    {!repsOnly && <label><input inputMode="decimal" aria-label={`${r.name} Satz ${k + 1} Gewicht`} value={s.w} placeholder={hint ? formatNumber(hint.weight) : '0'} onChange={(e) => setCell(i, k, 'w', e.target.value)} />kg</label>}
                    <label><input inputMode="numeric" aria-label={`${r.name} Satz ${k + 1} ${r.timed ? 'Sekunden' : 'Wiederholungen'}`} value={s.r} placeholder={hint && hint.reps > 0 ? String(hint.reps) : '0'} onChange={(e) => setCell(i, k, 'r', e.target.value)} />{r.timed ? 'Sek.' : 'Wdh.'}</label>
                    {live && <CheckCircle on={!!s.done} label={`Satz ${k + 1} ${s.done ? 'wieder öffnen' : 'geschafft'}`} onClick={() => toggleDone(i, k)} />}
                  </div>
                );
              })}
              <div className="set-foot">
                <span className="note" aria-live="polite">{compared && (compared.trend === 'gleich' ? 'Genau wie letztes Mal.' : <>{compared.trend === 'besser' && <i className="dot" />}{describeComparison(compared)}</>)}</span>
                <Stepper value={r.sets.length === 1 ? '1 Satz' : `${r.sets.length} Sätze`} label={`Sätze ${r.name}`} canDown={r.sets.length > 1} onStep={(dir) => (dir > 0 ? addSet(i) : removeSet(i, r.sets.length - 1))} />
              </div>
            </section>
          );
        })}
      </div>
      <p className="note">{live ? 'Leere Felder übernehmen beim Abhaken den grauen Vorschlag. ' : 'Leere Sätze werden nicht gespeichert. '}{!repsOnly && 'Gewicht 0 heißt Körpergewicht.'}</p>
      {live && (
        <Field title="Satzpause" wrap>
          <div className="grow"><Choice label="Länge der Satzpause" value={restSeconds} options={REST_CHOICES.map((s) => [s, s === 90 ? '1:30' : `${s / 60} Min.`] as const)} onChange={(s) => updateSettings({ restSeconds: s })} /></div>
        </Field>
      )}
      <label>Datum<input type="date" value={date} onChange={(e) => e.target.value && changeDate(e.target.value)} /></label>
      <label>Minuten<input inputMode="numeric" value={minutes} placeholder={suggested ? `etwa ${suggested}` : 'ohne'} onChange={(e) => setMinutes(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
      <label>Notiz<GrowArea value={notes} placeholder="Schulter hat gezwickt" onChange={(e) => setNotes(e.target.value)} /></label>
      {next && logs.length > 0 && <button type="button" className="row-button ruled" onClick={save}>Jetzt schon sichern</button>}
      {live && startedAt !== null && <button type="button" className="row-button ruled danger" onClick={() => void discard()}>Training verwerfen</button>}
      {workout && <button type="button" className="row-button ruled danger" onClick={() => { del('workouts', workout.id, 'Training'); onClose(); }}>Training löschen</button>}
      {workout && <DeleteSeriesButton workout={workout} onDone={onClose} />}
    </Sheet>
  );
}

/** Knopf „Alle künftigen Termine dieser Serie löschen“ */
export function DeleteSeriesButton({ workout, onDone }: { workout: Workout; onDone: () => void }) {
  const { data } = useStore();
  const undoable = useUndoable();
  if (!workout.seriesId) return null;
  const count = data.workouts.length - removeSeriesFrom(data.workouts, workout.seriesId, workout.date).length;
  if (count < 2) return null;
  return (
    <button type="button" className="row-button ruled danger" onClick={() => {
      undoable(`${count} Termine ab ${dayMonth(workout.date)} gelöscht`, (d) => ({ ...d, workouts: removeSeriesFrom(d.workouts, workout.seriesId!, workout.date) }));
      onDone();
    }}>Diesen und die folgenden löschen, {count} Termine</button>
  );
}

/* ---------- Plan bearbeiten ---------- */

/** Ein Trainingstag: Name, wie er zählt und seine Übungen */
export function DaySheet({ day, onClose }: { day?: TrainingDay; onClose: () => void }) {
  const { mutate } = useStore();
  const undoable = useUndoable();
  const menu = usePressMenu();
  const [d, setD] = useState<TrainingDay>(() => (day ? { ...day, exercises: day.exercises.map((e) => ({ ...e })) } : { id: newId(), name: '', exercises: [] }));
  const [text, setText] = useState('');
  const [sel, setSel] = useState<ID | null>(null);
  const set = (patch: Partial<TrainingDay>) => setD((x) => ({ ...x, ...patch }));
  const setEx = (id: ID, patch: Partial<PlanExercise>) => setD((x) => ({ ...x, exercises: x.exercises.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
  const move = (k: number, dir: -1 | 1) => setD((x) => {
    const ex = [...x.exercises];
    [ex[k], ex[k + dir]] = [ex[k + dir], ex[k]];
    return { ...x, exercises: ex };
  });
  const save = () => {
    const clean: TrainingDay = { ...d, name: d.name.trim(), exercises: d.exercises.filter((e) => e.name.trim()).map((e) => ({ ...e, name: e.name.trim(), sets: Math.max(1, Math.round(e.sets) || 3), reps: e.reps?.trim() || undefined })) };
    mutate((x) => ({ ...x, trainingPlan: day ? x.trainingPlan.map((y) => (y.id === day.id ? clean : y)) : [...x.trainingPlan, clean] }));
    onClose();
  };
  const ex = d.exercises.find((e) => e.id === sel);
  return (
    <Sheet title={day ? 'Trainingstag' : 'Neuer Trainingstag'} submitLabel={day ? 'Sichern' : 'Anlegen'} submitDisabled={!d.name.trim()} onClose={onClose} onSubmit={save}>
      <NameField label="Name" placeholder="Beine" value={d.name} onChange={(name) => set({ name })} autoFocus={!day} />
      {d.exercises.length > 0 && (
        <ul className="list">
          {d.exercises.map((e, k) => (
            <li key={e.id} {...menu.press(() => ({
              title: e.name || 'Übung',
              entries: [
                { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setSel(e.id) },
                ...(k > 0 ? [{ label: 'Nach oben', icon: <ArrowUp size={22} />, run: () => move(k, -1) }] : []),
                ...(k < d.exercises.length - 1 ? [{ label: 'Nach unten', icon: <ArrowDown size={22} />, run: () => move(k, 1) }] : []),
                { label: 'Entfernen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => set({ exercises: d.exercises.filter((x) => x.id !== e.id) }) },
              ],
            }))}>
              <button type="button" className="row-button" onClick={() => setSel(e.id)}><span className="grow">{e.name}</span><span className="value">{e.reps ? `${e.sets} × ${e.reps}` : `${e.sets} Sätze`}</span></button>
            </li>
          ))}
        </ul>
      )}
      <AddRow value={text} onChange={setText} onAdd={() => { set({ exercises: [...d.exercises, { id: newId(), name: text.trim(), sets: 3, reps: '8–12' }] }); setText(''); }} placeholder={d.exercises.length ? 'Nächste Übung' : 'Erste Übung, z. B. Kniebeugen'} label="Übung hinzufügen" />
      <Toggle title="Wechselt sich ab" text="Zählt zur Reihenfolge der Tage. Sonst läuft er separat und wird nie vorgeschlagen." on={!d.separate} onChange={(on) => set({ separate: on ? undefined : true })} />
      <Toggle title="Nur Wiederholungen" text="Ganz ohne Gewicht, zum Beispiel für Liegestütze." on={isRepsOnly(d)} onChange={(on) => set({ repsOnly: on })} />
      {day && (
        <button type="button" className="row-button ruled danger" onClick={() => {
          onClose();
          undoable(`„${day.name}“ aus dem Plan gelöscht`, (x) => ({ ...x, trainingPlan: x.trainingPlan.filter((y) => y.id !== day.id) }));
        }}>Aus dem Plan löschen</button>
      )}
      {menu.element}
      {ex && (
        <Sheet title="Übung" onClose={() => setSel(null)}>
          <NameField label="Name" value={ex.name} onChange={(name) => setEx(ex.id, { name })} />
          <Field title="Sätze"><Stepper value={ex.sets} label="Sätze" canDown={ex.sets > 1} canUp={ex.sets < 10} onStep={(dir) => setEx(ex.id, { sets: ex.sets + dir })} /></Field>
          <label>Wiederholungen<input value={ex.reps ?? ''} placeholder="8–12" onChange={(e) => setEx(ex.id, { reps: e.target.value })} /></label>
          <p className="note">Schaffst du in allen Sätzen die obere Zahl, kommt beim nächsten Mal mehr Gewicht drauf.</p>
        </Sheet>
      )}
    </Sheet>
  );
}

/* ---------- Fortschritt einer Übung ---------- */

export function ProgressSheet({ onClose }: { onClose: () => void }) {
  const { data } = useStore();
  const all = data.trainingPlan.flatMap((d) => d.exercises.map((e) => ({ ...e, dayId: d.id })));
  const logged = all.find((e) => exerciseHistory(data.workouts, e.id, e.name).length > 0);
  const [sel, setSel] = useState<ID | undefined>((logged ?? all[0])?.id);
  const [at, setAt] = useState<number | null>(null);
  const ex = all.find((e) => e.id === sel);
  /** Übung aus einem Tag nur mit Wiederholungen: Fortschritt = Wiederholungen insgesamt */
  const repsOnly = isRepsOnly(data.trainingPlan.find((d) => d.id === ex?.dayId));
  const timed = !!ex && timedExercise(ex);
  const history = useMemo(() => {
    const list = ex ? exerciseHistory(data.workouts, ex.id, ex.name) : [];
    return repsOnly ? list.map((h) => ({ ...h, sets: withoutWeight(h.sets) })) : list;
  }, [ex, data.workouts, repsOnly]);
  const chart = history.slice(0, 24).reverse();
  const bodyweight = repsOnly || chart.every((h) => !bestSet(h.sets)?.weight);
  const value = (sets: SetLog[]) => (bodyweight ? totalReps(sets) : bestSet(sets)?.weight ?? 0);
  const label = (sets: SetLog[]) => (bodyweight ? `${totalReps(sets)} ${timed ? 'Sekunden' : 'Wiederholungen'}` : `${formatNumber(value(sets))} kg`);
  const here = chart[at ?? chart.length - 1];
  const change = here && chart.length > 1 ? value(here.sets) - value(chart[0].sets) : 0;
  const t = today();

  return (
    <Sheet title="Fortschritt" onClose={onClose}>
      {!ex ? <Empty>Noch keine Übungen im Plan.</Empty> : (
        <>
          <label>Übung<select value={sel} onChange={(e) => { setSel(e.target.value); setAt(null); }}>{data.trainingPlan.map((d) => <optgroup key={d.id} label={d.name}>{d.exercises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</optgroup>)}</select></label>
          {!here ? <Empty>Dafür ist noch nichts eingetragen.</Empty> : (
            <>
              <p className="lead">
                {label(here.sets)}.{' '}
                <span>
                  {at !== null ? `Am ${dayMonth(here.date, t)}.` : change === 0 ? (chart.length > 1 ? `So viel wie am ${dayMonth(chart[0].date, t)}.` : 'Das ist der Startwert.')
                    : `${formatNumber(Math.abs(change))} ${bodyweight ? '' : 'kg '}${change > 0 ? 'mehr' : 'weniger'} als am ${dayMonth(chart[0].date, t)}.`}
                </span>
              </p>
              {chart.length > 1 && <Curve values={chart.map((h) => value(h.sets))} at={at} onAt={setAt} label={`Verlauf ${ex.name}`} text={`${dayMonth(here.date, t)}: ${label(here.sets)}`} bubble={at === null ? undefined : label(here.sets).replace('Wiederholungen', 'Wdh.')} ends={[shortDay(chart[0].date, t), shortDay(chart[chart.length - 1].date, t)]} />}
              <ul className="list">
                {history.map((h, i) => {
                  const c = history[i + 1] ? compareSets(h.sets, history[i + 1].sets) : null;
                  return (
                    <li key={h.workoutId}>
                      <span className="grow"><strong>{formatSets(h.sets, timed)}</strong><small>{relativeLabel(h.date, t).replace(/^./, (x) => x.toUpperCase())}{!bodyweight && `, ${formatNumber(volume(h.sets))} kg bewegt`}</small></span>
                      {c && <span className="value">{describeComparison(c)}</span>}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

/* ---------- Plan auf der Trainingsseite ---------- */

/** Die Tage des Plans: antippen trainiert, halten bearbeitet */
export function TrainingPlan({ onLog, onEdit }: { onLog: (day: TrainingDay) => void; onEdit: (day?: TrainingDay) => void }) {
  const { data, mutate } = useStore();
  const menu = usePressMenu();
  const plan = data.trainingPlan;
  const next = nextTrainingDay(plan, data.workouts);
  const t = today();
  const draft = readDraft();
  if (plan.length === 0) {
    return (
      <Panel title="Plan">
        <p className="note">Mit einem Plan trägst du nur noch Gewicht und Wiederholungen ein. Daywerk zeigt dir bei jedem Satz das Ziel und ob du besser bist als letztes Mal.</p>
        <ul className="list" style={{ ['--inset']: '42px' } as CSSProperties}>
          <li><button type="button" className="row-button" onClick={() => mutate((d) => ({ ...d, trainingPlan: buildPlan(newId) }))}><CheckMark plus /><span className="grow"><strong>Push, Pull und Körpertraining</strong><small>Fertiger Plan mit 16 Übungen</small></span></button></li>
          <li><button type="button" className="row-button" onClick={() => onEdit()}><CheckMark plus /><span className="grow"><strong>Eigener Plan</strong><small>Tag für Tag selbst zusammenstellen</small></span></button></li>
        </ul>
      </Panel>
    );
  }
  return (
    <Panel title="Plan">
      <ul className="list">
        {plan.map((d) => {
          const last = lastSessionOf(data.workouts, d.id);
          const running = draft?.dayId === d.id ? draft : null;
          const goals = dayTargetSummary(d, data.workouts, t);
          const sub = [d.exercises.length === 1 ? '1 Übung' : `${d.exercises.length} Übungen`, goals.up.length > 0 && `mehr Gewicht bei ${listing(goals.up, 2)}`, goals.lighter.length > 0 && `leichter bei ${listing(goals.lighter, 2)}`].filter(Boolean).join(', ');
          return (
            <li key={d.id} {...menu.press(() => ({
              title: d.name, hint: sub, detail: d.exercises.map((e) => e.name).join(', '),
              entries: [
                { label: running ? 'Weiter trainieren' : 'Trainieren', icon: <Play size={22} />, run: () => onLog(d) },
                { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => onEdit(d) },
              ],
            }))}>
              <button type="button" className="row-button" onClick={() => onLog(d)}>
                <span className="grow"><strong>{d.name}{(running || next?.id === d.id) && <i className="dot" aria-label={running ? 'läuft' : 'als Nächstes dran'} />}</strong><small>{sub}</small></span>
                <span className="value">{running ? `${doneSets(running)} ${doneSets(running) === 1 ? 'Satz' : 'Sätze'}` : last ? relativeLabel(last.date, t) : 'noch nie'}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {menu.element}
    </Panel>
  );
}
