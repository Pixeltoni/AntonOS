import type { Data, DateStr, MoodEntry } from '../types';
import { addDays } from './dates';
import { inline, word, type Line } from './headline';
import { streak } from './life';
import { defaultRingGoals, ringDay, weekOf } from './rings';

export const MOODS = [
  { value: 1, label: 'Schwer' },
  { value: 2, label: 'Zäh' },
  { value: 3, label: 'Geht so' },
  { value: 4, label: 'Gut' },
  { value: 5, label: 'Richtig gut' },
] as const;

export const moodOf = (value: number) => MOODS[Math.min(5, Math.max(1, Math.round(value))) - 1];

export interface WeekReview {
  days: DateStr[];
  learnMinutes: number;
  /** Lernminuten pro Kurs, absteigend */
  courses: { courseId: string | null; minutes: number }[];
  tasksDone: number;
  /** Erledigte Aufgaben mit Schätzung: geschätzte und tatsächlich gearbeitete Minuten */
  estimate: { planned: number; worked: number; tasks: number };
  ringsClosed: number;
  habitChecks: number;
  bestStreak: { name: string; icon: string; days: number } | null;
  workouts: number;
  moveMinutes: number;
  spent: number;
  income: number;
  topCategory: { category: string; amount: number } | null;
  moodAvg: number | null;
  moodDays: number;
  bestDay: DateStr | null;
}

/** Zahlen einer Woche (Montag bis Sonntag, in der `day` liegt) – nur Tage bis `until`. */
export function weekReview(data: Data, day: DateStr, until: DateStr): WeekReview {
  const days = weekOf(day).filter((d) => d <= until);
  const inWeek = (d: string | undefined | null) => !!d && days.includes(d.slice(0, 10));
  const goals = data.settings.rings ?? defaultRingGoals();

  const sessions = data.sessions.filter((s) => inWeek(s.date));
  const byCourse = new Map<string | null, number>();
  for (const s of sessions) if (!s.mode || s.mode === 'lernen') byCourse.set(s.courseId, (byCourse.get(s.courseId) ?? 0) + s.minutes);
  const courses = [...byCourse].map(([courseId, minutes]) => ({ courseId, minutes })).sort((a, b) => b.minutes - a.minutes);

  const rings = days.map((d) => ringDay(data, goals, d));
  const workouts = data.workouts.filter((w) => w.done && inWeek(w.date));
  const txs = data.transactions.filter((t) => inWeek(t.date));
  const cats = new Map<string, number>();
  for (const t of txs) if (t.type === 'Ausgabe' && t.category !== 'Sparen') cats.set(t.category, (cats.get(t.category) ?? 0) + t.amount);
  const top = [...cats].sort((a, b) => b[1] - a[1])[0];
  const moods = data.moods.filter((m) => inWeek(m.date));
  const last = days[days.length - 1] ?? day;
  const streaks = data.habits.map((h) => ({ name: h.name, icon: h.icon, days: streak(data.habitLogs, h, last) })).sort((a, b) => b.days - a.days);
  const best = [...moods].sort((a, b) => b.mood - a.mood)[0];

  return {
    days,
    learnMinutes: courses.reduce((s, c) => s + c.minutes, 0),
    courses,
    // Ältere Aufgaben ohne Erledigt-Datum zählen am Fälligkeitstag
    tasksDone: data.tasks.filter((t) => t.status === 'erledigt' && inWeek(t.completedAt ?? t.due)).length,
    estimate: data.tasks
      .filter((t) => t.status === 'erledigt' && t.estimate && inWeek(t.completedAt))
      .reduce((acc, t) => ({ planned: acc.planned + (t.estimate ?? 0), worked: acc.worked + (t.spent ?? 0), tasks: acc.tasks + 1 }), { planned: 0, worked: 0, tasks: 0 }),
    ringsClosed: rings.filter((r) => r.closed).length,
    habitChecks: rings.reduce((s, r) => s + r.habitsDone, 0),
    bestStreak: streaks[0] && streaks[0].days > 0 ? streaks[0] : null,
    workouts: workouts.length,
    moveMinutes: rings.reduce((s, r) => s + r.move, 0),
    spent: txs.filter((t) => t.type === 'Ausgabe').reduce((s, t) => s + t.amount, 0),
    income: txs.filter((t) => t.type === 'Einnahme').reduce((s, t) => s + t.amount, 0),
    topCategory: top ? { category: top[0], amount: top[1] } : null,
    moodAvg: moods.length ? moods.reduce((s, m) => s + m.mood, 0) / moods.length : null,
    moodDays: moods.length,
    bestDay: best && best.mood >= 4 ? best.date : null,
  };
}

/** Der Satz über der Woche: das Bemerkenswerteste zuerst */
export function weekLine(week: WeekReview, previous: WeekReview[]): Line {
  const prevLearn = previous.map((w) => w.learnMinutes);
  if (week.learnMinutes >= 60 && prevLearn.length >= 2 && week.learnMinutes > Math.max(...prevLearn)) return ['Deine stärkste Lernwoche.', `Seit ${prevLearn.length + 1} Wochen war es nicht so viel.`];
  if (week.ringsClosed >= 5) return [`${word(week.ringsClosed)} Tage alle Ringe zu.`, 'Besser geht es kaum.'];
  if (week.tasksDone >= 10) return [`${word(week.tasksDone)} Aufgaben erledigt.`, 'Eine starke Woche.'];
  if (week.bestStreak && week.bestStreak.days >= 7) return [`${word(week.bestStreak.days)} Tage am Stück.`, `So lange hältst du ${inline(week.bestStreak.name)} schon durch.`];
  if (week.workouts >= 3) return [`${word(week.workouts)} Trainings.`, 'So viel hast du dich diese Woche bewegt.'];
  if (prevLearn.length && week.learnMinutes > prevLearn[0] && week.learnMinutes > 0) return ['Mehr gelernt.', 'Zumindest mehr als in der Woche davor.'];
  if (week.moodAvg !== null && week.moodAvg >= 4) return ['Eine richtig gute Woche.'];
  return ['Deine Woche.', 'Das ist passiert.'];
}

/** Veränderung in Prozent gegenüber dem Vorwert (null, wenn es keinen gibt) */
export function change(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

export interface Insight {
  text: string;
  /** Wie stark der Unterschied ist (für die Reihenfolge) */
  strength: number;
}

/**
 * Zusammenhänge zwischen Stimmung und dem Tag: Training, Lernzeit, Schlaf.
 * Erst ab je 3 Tagen mit und ohne – sonst ist es Zufall.
 */
export function moodInsights(data: Data, moods: MoodEntry[]): Insight[] {
  const goals = data.settings.rings ?? defaultRingGoals();
  const compare = (label: string, test: (m: MoodEntry) => boolean): Insight | null => {
    const yes = moods.filter(test);
    const no = moods.filter((m) => !test(m));
    if (yes.length < 3 || no.length < 3) return null;
    const avg = (l: MoodEntry[]) => l.reduce((s, m) => s + m.mood, 0) / l.length;
    const diff = avg(yes) - avg(no);
    if (Math.abs(diff) < 0.3) return null;
    return { text: `${label} ist deine Stimmung im Schnitt ${diff > 0 ? 'besser' : 'schlechter'} (${diff > 0 ? '+' : ''}${diff.toFixed(1).replace('.', ',')}).`, strength: Math.abs(diff) };
  };
  return [
    compare('An Tagen mit Training', (m) => data.workouts.some((w) => w.done && w.date === m.date)),
    compare('An Tagen mit mindestens einer Stunde Lernen', (m) => ringDay(data, goals, m.date).learn >= 60),
    compare('Nach mindestens 7 Stunden Schlaf', (m) => (m.sleep ?? 0) >= 7),
    compare('An Tagen mit allen Gewohnheiten', (m) => ringDay(data, goals, m.date).habitsShare >= 1),
  ].filter((x): x is Insight => x !== null).sort((a, b) => b.strength - a.strength);
}

/** Letzte `n` Tage bis `until` (älteste zuerst) */
export const lastDays = (until: DateStr, n: number): DateStr[] => Array.from({ length: n }, (_, i) => addDays(until, i - n + 1));
