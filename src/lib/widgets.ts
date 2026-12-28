/**
 * iOS-Widgets: Die App rechnet hier einen kleinen Stand („Schnappschuss“) aus, den sie
 * in den gemeinsamen Speicher (App Group) legt. Die Widget-Erweiterung (ios/App/AntonOSWidgets)
 * liest nur diesen Stand – sie kennt Daywerk-Daten sonst nicht.
 *
 * Abhaken im Widget landet als Aktion in einer Warteschlange, die die App beim nächsten
 * Öffnen mit `resolveWidgetActions` übernimmt.
 */
import type { Alarm, Card, Course, Data, DateStr, ID, Task } from '../types';
import { addDays, daysBetween, parseDate, toDateStr, hhmm } from './dates';
import { listTasks } from './tasks';
import { CHALLENGES, hasTask, nextRings, repeatLabel, alarmTitle } from './alarm';
import { onDay, sortEntries, startAt, type CalendarEntry } from './calendar';
import { defaultRingGoals, ringDay, weekOf } from './rings';
import { isHabitDone, habitAmount, habitSteps, monthKey, streak } from './life';
import { budgetStatus } from './finance';
import { nextTrainingDay } from './training';
import { toneLabel } from './tones';
import { review } from './srs';
import { resolveRepsEntries, widgetBodyweight, type BodyweightOp, type WidgetBodyweight } from './bodyweight';
import { resolveCigaretteActions, widgetSmoking, type CigaretteOp, type WidgetSmoking } from './smoking';
import { customWidgets, type WidgetCustom } from './baukasten';
import { habitYears, learnedDays, widgetBands, widgetJournal, widgetWater, type WidgetBand, type WidgetJournal, type WidgetWater } from './widgetday';
import { isLockedPage } from './lock';

export type { WidgetBodyExercise, WidgetBodyweight } from './bodyweight';
export type { WidgetSmoking } from './smoking';

/** Erhöhen, wenn sich das Format so ändert, dass alte Widgets es nicht mehr lesen können */
export const WIDGET_SNAPSHOT_VERSION = 1;

export interface WidgetAlarmRing {
  /** Zeitpunkt (ms) */
  at: number;
  title: string;
  repeat: string;
  sound: string;
}

/** Ein eingeschalteter Wecker mit seinen nächsten Weckzeiten – für die Liste „Aktive Wecker“ */
export interface WidgetAlarmItem {
  id: string;
  /** „Wecker“ bzw. Name des Weckers */
  title: string;
  /** „Werktags“, „Einmalig“ … */
  repeat: string;
  /** „Schütteln“, „Rechnen“ … – leer ohne Aufgabe */
  task: string;
  /** Nächste Weckzeiten (ms), damit das Widget ohne App weiterrückt */
  at: number[];
}

export interface WidgetAlarm {
  /** Nächste Weckzeiten aller Wecker samt Angaben, damit das Widget ohne App weiterzählen kann */
  rings: WidgetAlarmRing[];
  /** Alle eingeschalteten Wecker (fehlt bei älteren Ständen) */
  list?: WidgetAlarmItem[];
}

export interface WidgetRing {
  label: string;
  share: number;
  text: string;
  color: string;
  track: string;
}

export interface WidgetAgendaItem {
  day: DateStr;
  title: string;
  /** HH:MM, leer = ganztägig */
  time: string;
  endTime: string;
  color: string;
  kind: CalendarEntry['kind'];
  location: string;
  /** Ende in ms – danach blendet das Widget den Eintrag aus */
  endsAt: number;
}

export interface WidgetTask {
  id: ID;
  title: string;
  done: boolean;
  overdue: boolean;
  /** „Heute“, „Gestern“ … leer ohne Frist */
  dueLabel: string;
}

export interface WidgetHabit {
  id: ID;
  name: string;
  icon: string;
  done: boolean;
  amount: number;
  target: number;
  unit: string;
  streak: number;
  /** Menge pro Tipp im Widget (erste Schrittweite), 0 ohne Tagesziel */
  step: number;
  /** Erledigt an den letzten 7 Tagen, ältester zuerst, heute zuletzt */
  week: boolean[];
}

export interface WidgetTraining {
  title: string;
  detail: string;
  /** Aus dem Plan statt fest eingetragen */
  fromPlan: boolean;
  doneToday: boolean;
  weekDone: number;
  weekGoal: number;
}

export interface WidgetCountdown {
  kind: 'exam' | 'trip';
  title: string;
  date: DateStr;
  time: string;
  color: string;
}

export interface WidgetBudget {
  month: string;
  available: number;
  budget: number;
  spent: number;
  perDay: number;
}

export interface WidgetShoppingItem {
  id: ID;
  name: string;
  amount: string;
  done: boolean;
}

/** Fällige Lernkarte fürs Widget zum Umdrehen */
export interface WidgetCard {
  id: ID;
  front: string;
  back: string;
  /** Kurs (Kürzel oder Name), leer ohne Kurs */
  course: string;
  color: string;
}

export interface WidgetSnapshot {
  version: number;
  /** Erstellt (ms) */
  at: number;
  /** Tag, für den Ringe, Gewohnheiten und Aufgaben gelten */
  day: DateStr;
  alarm: WidgetAlarm | null;
  rings: WidgetRing[];
  ringsClosed: boolean;
  agenda: WidgetAgendaItem[];
  tasks: WidgetTask[];
  tasksOpen: number;
  habits: WidgetHabit[];
  training: WidgetTraining | null;
  exam: WidgetCountdown | null;
  trip: WidgetCountdown | null;
  budget: WidgetBudget | null;
  shopping: WidgetShoppingItem[];
  shoppingOpen: number;
  /** Heute fällige Lernkarten (die ersten), dazu wie viele insgesamt fällig sind */
  cards: WidgetCard[];
  cardsDue: number;
  /** Körpertraining zum schnellen Eintragen (Wiederholungen ohne Gewicht), null ohne solchen Plan-Tag */
  bodyweight: WidgetBodyweight | null;
  /** Zigaretten-Zähler, null solange nie gezählt */
  smoking: WidgetSmoking | null;
  /** Heute und morgen als Band (lib/widgetday.ts) */
  bands: WidgetBand[];
  /** Jahr in Punkten je Gewohnheit */
  habitYears: { id: ID; days: string }[];
  water: WidgetWater;
  journal: WidgetJournal;
  /** Lerntage für die nächste Prüfung (Countdown-Kette) */
  examLearned: DateStr[];
  /** Finanzen mit Face ID gesperrt: „Ein Satz“ und „Cockpit“ zeigen kein Budget */
  moneyLocked: boolean;
  /** Selbst gebaute Widgets (Widget-Baukasten, lib/baukasten.ts) */
  custom: WidgetCustom[];
}

const KIND_COLORS: Record<CalendarEntry['kind'], string> = {
  event: '#007AFF',
  lecture: '#5856D6',
  exam: '#FF3B30',
  birthday: '#FF2D55',
  trip: '#34C759',
  project: '#FF9500',
  task: '#8E8E93',
  study: '#30B0C7',
};

function alarmSound(a: Alarm): string {
  if (a.sound === 'datei') return a.soundName?.trim() || 'Eigene Datei';
  if (a.sound === 'spotify') return a.soundName?.trim() || 'Spotify';
  if (a.sound === 'youtube') return 'YouTube';
  return toneLabel(a.tone);
}

/** Die nächsten Weckzeiten aller Wecker, jede mit Titel, Wiederholung und Ton ihres Weckers */
export function widgetAlarm(alarms: Alarm[], now: Date): WidgetAlarm | null {
  const rings = alarms
    .flatMap((alarm) => nextRings(alarm, now, 8).map((d) => ({ at: d.getTime(), title: alarmTitle(alarm), repeat: repeatLabel(alarm), sound: alarmSound(alarm) })))
    .sort((a, b) => a.at - b.at)
    // Gleiche Uhrzeit bei mehreren Weckern nur einmal – sonst reichen die Plätze nicht weit
    .filter((r, i, all) => i === 0 || all[i - 1].at !== r.at)
    .slice(0, 10);
  const list = alarms
    .map((alarm) => ({
      id: alarm.id,
      title: alarmTitle(alarm),
      repeat: repeatLabel(alarm),
      task: hasTask(alarm) ? (CHALLENGES.find((c) => c.id === alarm.challenge)?.label ?? '') : '',
      at: nextRings(alarm, now, 4).map((d) => d.getTime()),
    }))
    .filter((a) => a.at.length > 0)
    .sort((a, b) => a.at[0] - b.at[0]);
  return rings.length > 0 ? { rings, list } : null;
}

/** Termine von heute und morgen (ohne Aufgaben – die haben ihre eigene Liste) */
export function widgetAgenda(entries: CalendarEntry[], day: DateStr, max = 10): WidgetAgendaItem[] {
  const out: WidgetAgendaItem[] = [];
  for (const d of [day, addDays(day, 1)]) {
    const list = sortEntries(entries.filter((e) => e.kind !== 'task' && !e.done && onDay(e, d)));
    for (const e of list) {
      const endsAt = e.time ? startAt(d, e.endTime || e.time) + (e.endTime ? 0 : 60 * 60_000) : startAt(addDays(d, 1), '00:00');
      out.push({ day: d, title: e.label, time: e.time, endTime: e.endTime, color: e.color ?? KIND_COLORS[e.kind], kind: e.kind, location: e.location ?? '', endsAt });
    }
  }
  return out.slice(0, max);
}

const dueLabel = (due: DateStr | null, day: DateStr): string => {
  if (!due) return '';
  const diff = daysBetween(day, due);
  if (diff === 0) return 'Heute';
  if (diff === -1) return 'Gestern';
  if (diff < 0) return `vor ${-diff} Tagen`;
  return parseDate(due).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
};

/** Gehört die offene Aufgabe zu „Heute“? (fällig, überfällig oder für heute eingeplant) */
const isToday = (t: Task, day: DateStr) => !t.someday && ((!!t.due && t.due <= day) || (!!t.plannedFor && t.plannedFor <= day));

/** Aufgaben für heute: offene zuerst (überfällige oben), danach heute erledigte */
export function widgetTasks(tasks: Task[], day: DateStr, max = 8): { tasks: WidgetTask[]; open: number } {
  const open = tasks
    .filter((t) => t.status !== 'erledigt' && isToday(t, day))
    .sort((a, b) => (a.due ?? a.plannedFor ?? '').localeCompare(b.due ?? b.plannedFor ?? '') || (a.order ?? 0) - (b.order ?? 0));
  const done = tasks.filter((t) => t.status === 'erledigt' && t.completedAt === day);
  const list = [...open, ...done].slice(0, max).map((t) => ({
    id: t.id,
    title: t.title,
    done: t.status === 'erledigt',
    overdue: t.status !== 'erledigt' && !!t.due && t.due < day,
    dueLabel: dueLabel(t.due, day),
  }));
  return { tasks: list, open: open.length };
}

/** Was heute im Training dran ist und wie viele Einheiten diese Woche geschafft sind */
export function widgetTraining(data: Pick<Data, 'workouts' | 'trainingPlan'>, day: DateStr): WidgetTraining | null {
  const week = new Set(weekOf(day));
  const thisWeek = data.workouts.filter((w) => week.has(w.date));
  const weekDone = thisWeek.filter((w) => w.done).length;
  const weekGoal = Math.max(thisWeek.length, weekDone);
  const todays = data.workouts.filter((w) => w.date === day);
  const planned = todays.find((w) => !w.done) ?? todays[0];
  if (planned) {
    const plan = data.trainingPlan.find((d) => d.id === planned.planDayId);
    const detail = plan ? plan.exercises.slice(0, 3).map((x) => x.name).join(', ') : planned.type;
    return { title: planned.title || planned.type, detail, fromPlan: false, doneToday: planned.done, weekDone, weekGoal };
  }
  const next = nextTrainingDay(data.trainingPlan, data.workouts);
  if (!next) return weekGoal > 0 ? { title: 'Kein Training heute', detail: '', fromPlan: false, doneToday: false, weekDone, weekGoal } : null;
  return { title: next.name, detail: next.exercises.slice(0, 3).map((x) => x.name).join(', '), fromPlan: true, doneToday: false, weekDone, weekGoal };
}

const clip = (text: string, max: number) => {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** Fällige Lernkarten in der Reihenfolge der Lern-Sitzung: am längsten überfällige zuerst, neue zum Schluss */
export function widgetCards(cards: Card[], courses: Pick<Course, 'id' | 'name' | 'code' | 'color'>[], day: DateStr, max = 20): { cards: WidgetCard[]; due: number } {
  const due = cards.filter((c) => c.due <= day && c.front.trim());
  const isNew = (c: Card) => c.reps === 0 && c.lapses === 0;
  const sorted = [...due].sort((a, b) => Number(isNew(a)) - Number(isNew(b)) || a.due.localeCompare(b.due));
  return {
    due: due.length,
    cards: sorted.slice(0, max).map((c) => {
      const course = courses.find((x) => x.id === c.courseId);
      return {
        id: c.id,
        front: clip(c.front, 180),
        back: clip(c.back, 260),
        course: course ? (course.name.length > 16 && course.code ? course.code : course.name) : '',
        color: course?.color || '#AF52DE',
      };
    }),
  };
}

/** Kompletter Stand für alle Widgets */
export function widgetSnapshot(data: Data, entries: CalendarEntry[], now: Date): WidgetSnapshot {
  const day = toDateStr(now);
  const ring = ringDay(data, data.settings.rings ?? defaultRingGoals(), day);
  const { tasks, open } = widgetTasks(listTasks(data.tasks), day);

  const clock = hhmm(now);
  // Heute schon vorbei? Dann zählt die nächste
  const exam = [...data.exams].filter((e) => e.date > day || (e.date === day && (!e.time || e.time >= clock))).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
  const trip = [...(data.trips ?? [])].filter((t) => t.start >= day).sort((a, b) => a.start.localeCompare(b.start))[0];

  const month = monthKey(day);
  const finance = data.settings.finance ?? { budget: 0, categoryBudgets: [] };
  const status = budgetStatus(data.transactions, finance, month, day);
  const hasMoney = finance.budget > 0 || data.transactions.some((t) => monthKey(t.date) === month);

  const shoppingOpen = data.shopping.filter((s) => !s.done);
  const shoppingDone = data.shopping.filter((s) => s.done);
  const cards = widgetCards(data.cards, data.courses, day);

  const base: Omit<WidgetSnapshot, 'custom'> = {
    version: WIDGET_SNAPSHOT_VERSION,
    at: now.getTime(),
    day,
    alarm: widgetAlarm(data.alarms ?? [], now),
    rings: ring.rings.map((r) => ({ label: r.label, share: Math.max(0, r.share), text: r.text, color: r.color, track: r.track })),
    ringsClosed: ring.closed,
    agenda: widgetAgenda(entries, day),
    tasks,
    tasksOpen: open,
    habits: data.habits.map((h) => ({
      id: h.id,
      name: h.name,
      icon: h.icon,
      done: isHabitDone(data.habitLogs, h, day),
      amount: habitAmount(data.habitLogs, h.id, day),
      target: h.target ?? 0,
      unit: h.unit ?? '',
      streak: streak(data.habitLogs, h, day),
      step: h.target ? habitSteps(h)[0] : 0,
      week: Array.from({ length: 7 }, (_, i) => isHabitDone(data.habitLogs, h, addDays(day, i - 6))),
    })),
    training: widgetTraining(data, day),
    exam: exam
      ? { kind: 'exam', title: exam.title, date: exam.date, time: exam.time, color: data.courses.find((c) => c.id === exam.courseId)?.color ?? '#FF9500' }
      : null,
    trip: trip ? { kind: 'trip', title: trip.title, date: trip.start, time: '', color: '#34C759' } : null,
    budget: hasMoney
      ? {
          month: parseDate(`${month}-01`).toLocaleDateString('de-DE', { month: 'long' }),
          available: Math.round(status.available * 100) / 100,
          budget: status.budget,
          spent: Math.round(status.spent * 100) / 100,
          perDay: Math.round((Math.max(0, status.available) / (status.daysLeft + 1)) * 100) / 100,
        }
      : null,
    shopping: [...shoppingOpen, ...shoppingDone].slice(0, 12).map((s) => ({ id: s.id, name: s.name, amount: s.amount, done: s.done })),
    shoppingOpen: shoppingOpen.length,
    cards: cards.cards,
    cardsDue: cards.due,
    bodyweight: widgetBodyweight(data, day),
    smoking: widgetSmoking(data.cigarettes ?? [], data.settings.smoking, day),
    bands: widgetBands(data, entries, day, now.getHours() * 60 + now.getMinutes()),
    habitYears: habitYears(data, day),
    water: widgetWater(data, day),
    journal: widgetJournal(data, day),
    examLearned: exam ? learnedDays(data, exam.courseId, day) : [],
    moneyLocked: isLockedPage(data.settings.lock, 'finanzen'),
  };
  return { ...base, custom: customWidgets(data, base, now) };
}

/* ---------- Abhaken im Widget ---------- */

/**
 * Eine Aktion aus dem Widget: gewünschter Zustand (nicht „umschalten“), damit doppeltes Übernehmen nichts kaputt macht.
 * Bei Lernkarten heißt `done`: gewusst („Wusste ich“ = gut), sonst „Nochmal“ – sie zählen alle der Reihe nach.
 * Bei `reps` (Körpertraining) ist `id` die Übung und `amount` die Wiederholungen dieses Tipps
 * (negativ = wieder abziehen); auch sie zählen alle der Reihe nach.
 * Bei `water` (Wasser ohne verknüpfte Gewohnheit) ist `amount` die gewünschte Tagesmenge in ml; es zählt die letzte.
 * Bei `cigarette` (Rauchen) heißt `done`: eine mehr, sonst die letzte des Tages weg – ebenfalls der Reihe nach.
 */
export interface WidgetAction {
  kind: 'task' | 'habit' | 'shopping' | 'card' | 'reps' | 'cigarette' | 'water';
  id: ID;
  done: boolean;
  /** Tag, an dem im Widget getippt wurde (für Gewohnheiten) */
  day: DateStr;
  /** Nur Mengen-Gewohnheiten: gewünschte Tagesmenge nach dem Tipp (z. B. 1,5 l) */
  amount?: number;
  /** Zeitpunkt (ms) */
  at: number;
}

export type StoreOp =
  | { op: 'update'; collection: 'tasks' | 'shopping' | 'habitLogs' | 'cards'; id: ID; patch: Record<string, unknown> }
  | { op: 'add'; collection: 'habitLogs'; item: { habitId: ID; date: DateStr; amount?: number } }
  | { op: 'remove'; collection: 'habitLogs'; id: ID }
  | { op: 'update'; collection: 'water'; id: ID; patch: { ml: number } }
  | { op: 'add'; collection: 'water'; item: { date: DateStr; ml: number } }
  | BodyweightOp
  | CigaretteOp;

/** Liest die Warteschlange aus dem Speicher – kaputte Einträge fallen weg. */
export function parseWidgetActions(raw: unknown): WidgetAction[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (a): a is WidgetAction =>
      !!a && typeof a === 'object' &&
      ['task', 'habit', 'shopping', 'card', 'reps', 'cigarette', 'water'].includes((a as WidgetAction).kind) &&
      typeof (a as WidgetAction).id === 'string' &&
      typeof (a as WidgetAction).done === 'boolean' &&
      typeof (a as WidgetAction).day === 'string',
  );
}

/**
 * Was die App mit den Aktionen aus dem Widget tun muss. Pro Eintrag zählt nur die letzte Aktion;
 * was schon so ist, wie im Widget gewünscht, bleibt unberührt.
 */
export function resolveWidgetActions(
  data: Pick<Data, 'tasks' | 'shopping' | 'habits' | 'habitLogs' | 'cards'> & Partial<Pick<Data, 'workouts' | 'trainingPlan' | 'cigarettes' | 'water'>>,
  actions: WidgetAction[],
): StoreOp[] {
  const sorted = [...actions].sort((x, y) => x.at - y.at);
  const last = new Map<string, WidgetAction>();
  for (const a of sorted) if (a.kind !== 'card' && a.kind !== 'reps' && a.kind !== 'cigarette') last.set(`${a.kind}:${a.id}:${a.kind === 'habit' || a.kind === 'water' ? a.day : ''}`, a);
  const ops: StoreOp[] = [];
  // Lernkarten: jede Bewertung zählt, der Reihe nach (wie in der Lern-Sitzung)
  const reviewed = new Map<ID, Card>();
  for (const a of sorted) {
    if (a.kind !== 'card') continue;
    const card = reviewed.get(a.id) ?? data.cards.find((c) => c.id === a.id);
    if (card) reviewed.set(a.id, review(card, a.done ? 'gut' : 'nochmal', a.day));
  }
  for (const [id, c] of reviewed) ops.push({ op: 'update', collection: 'cards', id, patch: { interval: c.interval, ease: c.ease, reps: c.reps, lapses: c.lapses, due: c.due, reviewed: c.reviewed } });
  // Körpertraining: jeder Tipp ist ein Satz (bzw. zieht Wiederholungen wieder ab)
  const reps = sorted.filter((a) => a.kind === 'reps' && typeof a.amount === 'number').map((a) => ({ exerciseId: a.id, day: a.day, reps: a.amount!, at: a.at }));
  if (reps.length) ops.push(...resolveRepsEntries({ workouts: data.workouts ?? [], trainingPlan: data.trainingPlan ?? [] }, reps));
  // Rauchen: jeder Tipp zählt, der Reihe nach
  const smokes = sorted.filter((a) => a.kind === 'cigarette');
  if (smokes.length) ops.push(...resolveCigaretteActions(data.cigarettes ?? [], smokes));
  for (const a of last.values()) {
    if (a.kind === 'task') {
      const task = data.tasks.find((t) => t.id === a.id);
      if (task && (task.status === 'erledigt') !== a.done) ops.push({ op: 'update', collection: 'tasks', id: a.id, patch: { status: a.done ? 'erledigt' : 'offen' } });
    } else if (a.kind === 'shopping') {
      const item = data.shopping.find((s) => s.id === a.id);
      if (item && item.done !== a.done) ops.push({ op: 'update', collection: 'shopping', id: a.id, patch: { done: a.done } });
    } else if (a.kind === 'water') {
      if (typeof a.amount !== 'number' || !Number.isFinite(a.amount)) continue;
      const ml = Math.max(0, Math.min(10_000, Math.round(a.amount)));
      const log = (data.water ?? []).find((w) => w.date === a.day);
      if (log && log.ml !== ml) ops.push({ op: 'update', collection: 'water', id: log.id, patch: { ml } });
      else if (!log && ml > 0) ops.push({ op: 'add', collection: 'water', item: { date: a.day, ml } });
    } else {
      const habit = data.habits.find((h) => h.id === a.id);
      if (!habit) continue;
      const log = data.habitLogs.find((l) => l.habitId === a.id && l.date === a.day);
      const done = isHabitDone(data.habitLogs, habit, a.day);
      if (habit.target && typeof a.amount === 'number' && Number.isFinite(a.amount)) {
        // Mengen-Gewohnheit: gewünschte Menge übernehmen (0 = Eintrag weg)
        const amount = Math.max(0, Math.round(a.amount * 1000) / 1000);
        if (amount === 0) {
          if (log) ops.push({ op: 'remove', collection: 'habitLogs', id: log.id });
        } else if (!log) {
          ops.push({ op: 'add', collection: 'habitLogs', item: { habitId: a.id, date: a.day, amount } });
        } else if (log.amount !== amount) {
          ops.push({ op: 'update', collection: 'habitLogs', id: log.id, patch: { amount } });
        }
      } else if (a.done && !done) {
        if (log) ops.push({ op: 'update', collection: 'habitLogs', id: log.id, patch: { amount: habit.target } });
        else ops.push({ op: 'add', collection: 'habitLogs', item: habit.target ? { habitId: a.id, date: a.day, amount: habit.target } : { habitId: a.id, date: a.day } });
      } else if (!a.done && log) {
        ops.push({ op: 'remove', collection: 'habitLogs', id: log.id });
      }
    }
  }
  return ops;
}

/* ---------- Links aus Widgets und Kontrollzentrum ---------- */

export type WidgetLink =
  | { type: 'page'; hash: string }
  | { type: 'assistant' }
  | { type: 'alarm' }
  | { type: 'focus'; action: 'start' | 'pause' | 'stop' }
  | { type: 'rest'; action: 'plus' | 'skip' }
  | { type: 'routine'; action: 'next' | 'plus' };

/**
 * `antonos://open/kalender` → Seite, `antonos://assistent` → Schnell-Eintrag, `antonos://wecker-aufgabe` → Aufgabe des laufenden Weckers,
 * `antonos://fokus-start` → Fokus starten, `antonos://fokus-pause` → Pause/Weiter, `antonos://fokus-stop` → Beenden,
 * `antonos://satzpause-plus` → Satzpause +30 s, `antonos://satzpause-skip` → Pause überspringen,
 * `antonos://routine-weiter` → Schritt der Routine erledigt, `antonos://routine-plus` → +1 Min.
 * (aus der Live-Aktivität). Andere Adressen (z. B. Spotify) → null.
 */
export function parseWidgetLink(url: string): WidgetLink | null {
  const m = /^antonos:\/\/([^?#]*)/i.exec(url.trim());
  if (!m) return null;
  const path = m[1].split('/').filter(Boolean);
  if (path[0] === 'assistent') return { type: 'assistant' };
  if (path[0] === 'wecker-aufgabe') return { type: 'alarm' };
  if (path[0] === 'fokus-start') return { type: 'focus', action: 'start' };
  if (path[0] === 'fokus-pause') return { type: 'focus', action: 'pause' };
  if (path[0] === 'fokus-stop') return { type: 'focus', action: 'stop' };
  if (path[0] === 'satzpause-plus') return { type: 'rest', action: 'plus' };
  if (path[0] === 'satzpause-skip') return { type: 'rest', action: 'skip' };
  if (path[0] === 'routine-weiter') return { type: 'routine', action: 'next' };
  if (path[0] === 'routine-plus') return { type: 'routine', action: 'plus' };
  if (path[0] === 'open') {
    const rest = path.slice(1).filter((p) => /^[\w-]+$/.test(p));
    return { type: 'page', hash: `#/${rest.join('/')}` };
  }
  return null;
}
