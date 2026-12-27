import type { DateStr, ExerciseLog, ID, PlanExercise, SetLog, TrainingDay, Workout } from '../types';
import { addDays, daysBetween, relativeLabel } from './dates';
import { inline, roughly, word, type Line } from './headline';
import { weekdayOf } from './recurrence';

/** Vorlage für einen Push/Pull-Split (ohne IDs, die vergibt der Aufrufer) */
export const PUSH_PULL_TEMPLATE: { name: string; exercises: { name: string; sets: number; reps: string }[] }[] = [
  {
    name: 'Push',
    exercises: [
      { name: 'Bankdrücken', sets: 3, reps: '6–10' },
      { name: 'Schulterdrücken', sets: 3, reps: '8–12' },
      { name: 'Schrägbankdrücken (KH)', sets: 3, reps: '8–12' },
      { name: 'Seitheben', sets: 3, reps: '12–15' },
      { name: 'Trizepsdrücken am Kabel', sets: 3, reps: '10–15' },
    ],
  },
  {
    name: 'Pull',
    exercises: [
      { name: 'Klimmzüge', sets: 3, reps: '6–10' },
      { name: 'Langhantelrudern', sets: 3, reps: '8–12' },
      { name: 'Latzug', sets: 3, reps: '10–12' },
      { name: 'Face Pulls', sets: 3, reps: '12–15' },
      { name: 'Bizepscurls', sets: 3, reps: '10–12' },
    ],
  },
];

/** Dritter Plan: eigenes Körpertraining, läuft neben Push/Pull und verschiebt deren Reihenfolge nicht */
export const SEPARATE_TEMPLATE: { name: string; exercises: { name: string; sets: number; reps: string }[] } = {
  name: 'Körpertraining',
  exercises: [
    { name: 'Liegestütze', sets: 3, reps: '10–20' },
    { name: 'Kniebeugen', sets: 3, reps: '15–20' },
    { name: 'Ausfallschritte', sets: 3, reps: '10–12' },
    { name: 'Wadenheben', sets: 3, reps: '15–20' },
    { name: 'Beinheben', sets: 3, reps: '10–15' },
    { name: 'Plank (Sek.)', sets: 3, reps: '30–60' },
  ],
};

export function buildSeparateDay(makeId: () => ID): TrainingDay {
  return { id: makeId(), name: SEPARATE_TEMPLATE.name, separate: true, repsOnly: true, exercises: SEPARATE_TEMPLATE.exercises.map((e) => ({ id: makeId(), ...e })) };
}

/**
 * Zählt dieser Tag nur Wiederholungen (kein Gewicht)? Ausdrücklich eingestellt oder –
 * für Pläne von vor dieser Einstellung – ein separates Training namens „Körpertraining“.
 */
export const isRepsOnly = (day?: Pick<TrainingDay, 'name' | 'separate' | 'repsOnly'> | null): boolean =>
  !!day && (day.repsOnly ?? (!!day.separate && /k(ö|oe)rper/i.test(day.name)));

/** Sätze ohne Gewicht (für Tage, die nur Wiederholungen zählen) */
export const withoutWeight = (sets: SetLog[]): SetLog[] => sets.map((s) => ({ weight: 0, reps: s.reps }));

/** Push, Pull und das separate Körpertraining */
export function buildPlan(makeId: () => ID): TrainingDay[] {
  const rotation = PUSH_PULL_TEMPLATE.map((d) => ({ id: makeId(), name: d.name, exercises: d.exercises.map((e) => ({ id: makeId(), ...e })) }));
  return [...rotation, buildSeparateDay(makeId)];
}

/** Tage, die sich in der Reihenfolge abwechseln (ohne separate Trainings) */
export const rotationDays = (plan: TrainingDay[]) => plan.filter((d) => !d.separate);

/** Zahl aus einem Eingabefeld, auch mit Komma („62,5“). Leer oder ungültig = null. */
export function parseNumber(input: string): number | null {
  const s = input.trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** 62.5 → „62,5“ */
export const formatNumber = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });

/** Sätze mit mindestens einer Wiederholung */
export const validSets = (sets: SetLog[]) => sets.filter((s) => s.reps > 0);

/** Bewegtes Gewicht: Summe aus Gewicht × Wiederholungen */
export const volume = (sets: SetLog[]) => validSets(sets).reduce((sum, s) => sum + s.weight * s.reps, 0);

export const totalReps = (sets: SetLog[]) => validSets(sets).reduce((sum, s) => sum + s.reps, 0);

/** Bester Satz: höchstes Gewicht, bei Gleichstand mehr Wiederholungen */
export function bestSet(sets: SetLog[]): SetLog | null {
  let best: SetLog | null = null;
  for (const s of validSets(sets)) {
    if (!best || s.weight > best.weight || (s.weight === best.weight && s.reps > best.reps)) best = s;
  }
  return best;
}

/** „60 kg × 10, 10, 8“, „60 kg × 10, 62,5 kg × 8“ bei wechselndem Gewicht, ohne Gewicht „15, 12, 10 Wdh.“ */
export function formatSets(sets: SetLog[], timed = false): string {
  const v = validSets(sets);
  if (v.length === 0) return 'nichts';
  const same = v.every((s) => s.weight === v[0].weight);
  if (same && v[0].weight <= 0) return `${v.map((s) => s.reps).join(', ')} ${timed ? 'Sek.' : 'Wdh.'}`;
  if (same) return `${formatNumber(v[0].weight)} kg × ${v.map((s) => s.reps).join(', ')}`;
  return v.map((s) => `${formatNumber(s.weight)} kg × ${s.reps}`).join(', ');
}

const sameExercise = (log: ExerciseLog, exerciseId: ID, name: string) =>
  log.exerciseId === exerciseId || log.name.trim().toLowerCase() === name.trim().toLowerCase();

export interface ExerciseEntry {
  date: DateStr;
  workoutId: ID;
  sets: SetLog[];
}

/** Alle eingetragenen Durchgänge einer Übung, neueste zuerst (erkennt die Übung auch am Namen). */
export function exerciseHistory(workouts: Workout[], exerciseId: ID, name: string): ExerciseEntry[] {
  const out: (ExerciseEntry & { order: number })[] = [];
  workouts.forEach((w, order) => {
    if (!w.done || !w.exercises) return;
    const log = w.exercises.find((l) => sameExercise(l, exerciseId, name));
    if (log && validSets(log.sets).length) out.push({ date: w.date, workoutId: w.id, sets: log.sets, order });
  });
  // Am selben Tag gilt das später eingetragene Training als neuer
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order).map(({ order: _, ...e }) => e);
}

/** Letzter Durchgang vor einem Training (ohne das Training selbst, z. B. beim Bearbeiten) */
export function previousEntry(workouts: Workout[], exerciseId: ID, name: string, date: DateStr, skipWorkoutId?: ID): ExerciseEntry | null {
  return exerciseHistory(workouts, exerciseId, name).find((e) => e.workoutId !== skipWorkoutId && e.date <= date) ?? null;
}

export type Trend = 'besser' | 'gleich' | 'schlechter';

export interface Comparison {
  /** Unterschied beim besten Satz in kg */
  weight: number;
  /** Unterschied bei allen Wiederholungen zusammen */
  reps: number;
  /** Unterschied beim bewegten Gewicht in kg */
  volume: number;
  trend: Trend;
}

/** Vergleicht einen Durchgang mit dem letzten: erst das Gewicht, dann die Wiederholungen. */
export function compareSets(current: SetLog[], previous: SetLog[]): Comparison | null {
  const a = bestSet(current);
  const b = bestSet(previous);
  if (!a || !b) return null;
  const weight = a.weight - b.weight;
  const reps = totalReps(current) - totalReps(previous);
  const vol = volume(current) - volume(previous);
  // Gewicht zählt zuerst; bei gleichem Gewicht entscheiden die Wiederholungen (bzw. bei Körpergewicht)
  const score = weight !== 0 ? weight : a.reps - b.reps !== 0 ? a.reps - b.reps : reps;
  return { weight, reps, volume: vol, trend: score > 0 ? 'besser' : score < 0 ? 'schlechter' : 'gleich' };
}

/** „+2,5 kg“, „+3 Wdh.“ oder „gleich“ */
export function describeComparison(c: Comparison): string {
  const parts: string[] = [];
  if (c.weight !== 0) parts.push(`${c.weight > 0 ? '+' : '−'}${formatNumber(Math.abs(c.weight))} kg`);
  if (c.reps !== 0) parts.push(`${c.reps > 0 ? '+' : '−'}${Math.abs(c.reps)} Wdh.`);
  return parts.length ? parts.join(', ') : 'gleich';
}

/**
 * Welcher Tag ist dran? Der, der am längsten nicht (oder noch nie) trainiert wurde.
 * Separate Trainings (z. B. Körpertraining) zählen dabei nicht mit.
 */
export function nextTrainingDay(allDays: TrainingDay[], workouts: Pick<Workout, 'done' | 'planDayId' | 'date'>[]): TrainingDay | null {
  const plan = rotationDays(allDays);
  if (plan.length === 0) return null;
  const last = (id: ID) => workouts.filter((w) => w.done && w.planDayId === id).reduce<DateStr>((m, w) => (w.date > m ? w.date : m), '');
  let pick = plan[0];
  for (const d of plan) if (last(d.id) < last(pick.id)) pick = d;
  return pick;
}

/** Letztes Training eines Plan-Tags */
export function lastSessionOf(workouts: Workout[], dayId: ID): Workout | null {
  return workouts.filter((w) => w.done && w.planDayId === dayId).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

/**
 * Startwerte für ein neues Training: die Sätze vom letzten Mal, sonst leere Sätze nach Plan.
 * So muss man meist nur noch bestätigen oder eine Zahl ändern.
 */
export function prefillSets(planned: number, previous: SetLog[] | undefined): SetLog[] {
  const prev = previous ? validSets(previous) : [];
  if (prev.length) return prev.map((s) => ({ ...s }));
  return Array.from({ length: Math.max(1, planned) }, () => ({ weight: 0, reps: 0 }));
}

export type WorkoutRepeat = 'einmal' | 'woechentlich' | 'monatlich';

/** Höchstzahl an Terminen, die eine Serie auf einmal anlegt */
export const MAX_SERIES = 120;

/**
 * Alle Termine einer Trainings-Serie:
 * - einmal: nur `start`
 * - wöchentlich: an jedem gewählten Wochentag (1 = Mo … 7 = So) von `start` bis `until`
 * - monatlich: jeden Monat am Tag von `start` (in kürzeren Monaten am letzten Tag)
 */
export function seriesDates(repeat: WorkoutRepeat, start: DateStr, until: DateStr, weekdays: number[] = []): DateStr[] {
  if (repeat === 'einmal' || until < start) return [start];
  const out: DateStr[] = [];
  if (repeat === 'woechentlich') {
    const days = new Set(weekdays.length ? weekdays : [weekdayOf(start)]);
    for (let d = start; d <= until && out.length < MAX_SERIES; d = addDays(d, 1)) if (days.has(weekdayOf(d))) out.push(d);
    return out;
  }
  const [y, m, day] = start.split('-').map(Number);
  for (let i = 0; out.length < MAX_SERIES; i++) {
    const year = y + Math.floor((m - 1 + i) / 12);
    const month = ((m - 1 + i) % 12) + 1;
    const last = new Date(year, month, 0).getDate();
    const d = `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
    if (d > until) break;
    out.push(d);
  }
  return out;
}

/** Entfernt die noch offenen Termine einer Serie ab `from` (erledigte Trainings bleiben). */
export function removeSeriesFrom(workouts: Workout[], seriesId: ID, from: DateStr): Workout[] {
  return workouts.filter((w) => !(w.seriesId === seriesId && !w.done && w.date >= from));
}

/* ---------- Nächstes Ziel (doppelte Progression) ---------- */

/** „8–12“ → [8, 12], „10“ → [10, 10]; leer oder ohne Zahl → null */
export function parseRepRange(text?: string): [number, number] | null {
  const nums = (text ?? '').match(/\d+/g)?.map(Number).filter((n) => n > 0) ?? [];
  if (!nums.length) return null;
  const a = nums[0];
  const b = nums[1] ?? nums[0];
  return [Math.min(a, b), Math.max(a, b)];
}

/** Gewichtsschritt: 2,5 kg, bei leichten Hanteln (unter 10 kg) 1 kg */
export const weightStep = (weight: number) => (weight < 10 ? 1 : 2.5);

/** Übungen auf Zeit (z. B. „Plank (Sek.)“) zählen Sekunden statt Wiederholungen und steigen in 5er-Schritten */
export const timedExercise = (e: Pick<PlanExercise, 'name' | 'reps'>) => /sek/i.test(`${e.name} ${e.reps ?? ''}`);

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface NextTarget {
  /** Zielgewicht in kg (0 = Körpergewicht) */
  weight: number;
  /** Ziel-Wiederholungen (bzw. Sekunden) pro Satz */
  reps: number[];
  /**
   * steigern = mehr Gewicht, mehr = gleiches Gewicht und mehr Wiederholungen,
   * halten = alle Sätze so wie zuletzt schaffen, leichter = Entlastung nach Stillstand
   */
  kind: 'steigern' | 'mehr' | 'halten' | 'leichter';
  /** steigern: kg mehr; mehr: Wiederholungen (Sekunden) mehr insgesamt; leichter: kg weniger */
  plus: number;
}

/** Stillstand: drei Einheiten in Folge mit gleichem Arbeitsgewicht und ohne Fortschritt (Durchgänge neueste zuerst) */
export function stalled(history: SetLog[][]): boolean {
  if (history.length < 4) return false;
  const weight = bestSet(history[0])?.weight ?? 0;
  if (weight <= 0) return false;
  for (let i = 0; i < 3; i++) {
    if (bestSet(history[i + 1])?.weight !== weight) return false;
    if (compareSets(history[i], history[i + 1])?.trend === 'besser') return false;
  }
  return true;
}

/**
 * Ziel fürs nächste Training (doppelte Progression), aus den letzten Durchgängen (neueste zuerst):
 * - Alle geplanten Sätze am oberen Ende des Bereichs („8–12“) → mehr Gewicht, wieder unten im Bereich anfangen
 * - sonst gleiches Gewicht und in jedem Satz unter dem oberen Ende eine Wiederholung mehr
 * - drei Einheiten Stillstand → leichtere Einheit mit etwa 10 % weniger Gewicht
 * Ohne letzten Durchgang gibt es kein Ziel.
 */
export function nextTarget(planned: Pick<PlanExercise, 'name' | 'sets' | 'reps'>, history: SetLog[][]): NextTarget | null {
  const sets = history[0] ? validSets(history[0]) : [];
  const best = bestSet(sets);
  if (!best) return null;
  const working = sets.filter((x) => x.weight === best.weight);
  const count = Math.max(1, planned.sets || working.length);
  const step = timedExercise(planned) ? 5 : 1;
  const [lo, hi] = parseRepRange(planned.reps) ?? [Math.min(...working.map((x) => x.reps)), Math.max(...working.map((x) => x.reps))];
  const done = Array.from({ length: count }, (_, i) => (working[i] ?? working[working.length - 1]).reps);
  if (stalled(history)) {
    const s = weightStep(best.weight);
    const lighter = round2(Math.max(0, Math.min(best.weight - s, Math.round((best.weight * 0.9) / s) * s)));
    return { weight: lighter, reps: done, kind: 'leichter', plus: round2(best.weight - lighter) };
  }
  const allTop = working.length >= count && done.every((r) => r >= hi);
  if (allTop && best.weight > 0) {
    const plus = weightStep(best.weight);
    return { weight: round2(best.weight + plus), reps: Array(count).fill(lo), kind: 'steigern', plus };
  }
  // Körpergewicht oben im Bereich: einfach weiter mehr Wiederholungen
  if (allTop) return { weight: 0, reps: done.map((r) => r + step), kind: 'mehr', plus: step * count };
  const reps = done.map((r) => (r < hi ? Math.min(hi, r + step) : r));
  const plus = reps.reduce((sum, r, i) => sum + r - done[i], 0);
  return { weight: best.weight, reps, kind: plus > 0 ? 'mehr' : 'halten', plus };
}

/**
 * Ziel einer Übung für ein Training am Tag `date` (ohne das Training selbst, z. B. beim Bearbeiten).
 * `repsOnly`: Gewicht aus älteren Einträgen zählt nicht, es geht nur um mehr Wiederholungen.
 */
export function targetFor(workouts: Workout[], exercise: Pick<PlanExercise, 'id' | 'name' | 'sets' | 'reps'>, date: DateStr, skipWorkoutId?: ID, repsOnly = false): NextTarget | null {
  const history = exerciseHistory(workouts, exercise.id, exercise.name).filter((e) => e.workoutId !== skipWorkoutId && e.date <= date);
  return nextTarget(exercise, history.slice(0, 4).map((e) => (repsOnly ? withoutWeight(e.sets) : e.sets)));
}

/** Ein Satz als Text: „62,5 kg × 8“, „12 Wdh.“ (Körpergewicht) oder „45 Sek.“ */
export function setText(weight: number, reps: number, timed = false): string {
  const count = reps > 0 ? (timed ? `${reps} Sek.` : `${reps} Wdh.`) : '';
  if (weight > 0) return reps > 0 ? `${formatNumber(weight)} kg × ${reps}` : `${formatNumber(weight)} kg`;
  return count;
}

/** „62,5 kg × 6, 6, 6“ bzw. „40, 40, 40 Sek.“ */
export function formatTarget(t: NextTarget, timed = false): string {
  if (t.weight <= 0) return `${t.reps.join(', ')} ${timed ? 'Sek.' : 'Wdh.'}`;
  return formatSets(t.reps.map((reps) => ({ weight: t.weight, reps })));
}

/** „2,5 kg mehr“, „2 Wdh. mehr“, „alle Sätze schaffen“ bzw. „5 kg weniger“ */
export function describeTarget(t: NextTarget, timed = false): string {
  if (t.kind === 'steigern') return `${formatNumber(t.plus)} kg mehr`;
  if (t.kind === 'leichter') return `${formatNumber(t.plus)} kg weniger`;
  if (t.kind === 'halten') return 'alle Sätze schaffen';
  return `${t.plus} ${timed ? 'Sek.' : 'Wdh.'} mehr`;
}

/** Für die Karte eines Trainingstags: Wo kommt heute mehr Gewicht drauf, wo ist eine leichtere Einheit dran? */
export function dayTargetSummary(day: TrainingDay, workouts: Workout[], date: DateStr): { up: string[]; lighter: string[] } {
  const up: string[] = [];
  const lighter: string[] = [];
  const repsOnly = isRepsOnly(day);
  for (const e of day.exercises) {
    const t = targetFor(workouts, e, date, undefined, repsOnly);
    if (t?.kind === 'steigern') up.push(e.name);
    else if (t?.kind === 'leichter') lighter.push(e.name);
  }
  return { up, lighter };
}

/* ---------- Der Satz oben ---------- */

/** „Push ist dran. Zuletzt vor 4 Tagen, diese Woche 1:14 Stunden.“ `running` sind die geschafften Sätze des laufenden Trainings */
export function trainingLine({ plan, workouts, day, weekMinutes, running }: {
  plan: TrainingDay[]; workouts: Workout[]; day: DateStr; weekMinutes: number; running: { name: string; sets: number } | null;
}): Line {
  if (running) return [`${inline(running.name)} läuft.`, running.sets ? `${running.sets === 1 ? 'Ein Satz ist' : `${word(running.sets)} Sätze sind`} geschafft.` : undefined];
  const week = weekMinutes ? `Diese Woche ${roughly(weekMinutes)}.` : 'Diese Woche noch nichts.';
  const today = workouts.filter((w) => w.done && w.date === day);
  if (today.length) return [`${inline(today[today.length - 1].title)} ist geschafft.`, week];
  const next = nextTrainingDay(plan, workouts);
  const due = workouts.filter((w) => !w.done && w.date >= day).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (due && (due.date === day || !next)) return [`${inline(due.title)} ist ${relativeLabel(due.date, day)} dran.`, week];
  if (next) {
    const last = lastSessionOf(workouts, next.id);
    const ago = last ? daysBetween(last.date, day) : 0;
    return [`${inline(next.name)} ist dran.`, last ? `Zuletzt ${ago === 1 ? 'gestern' : `vor ${ago} Tagen`}, ${week.charAt(0).toLowerCase()}${week.slice(1)}` : week];
  }
  return workouts.some((w) => w.done) ? [week, 'Leg einen Plan an, dann siehst du bei jedem Satz das Ziel.'] : ['Noch kein Training.', 'Trag eins ein oder leg einen Plan an.'];
}
