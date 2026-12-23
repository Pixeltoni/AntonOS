/**
 * Zusatzdaten für die Widgets Tagesband, Jahr in Punkten, Wasser, Tagebuch und Countdown-Kette.
 * Gerechnet wird hier, gezeichnet in `IdeenWidgets.swift` (Felder gleich halten mit `WidgetData.swift`).
 */
import type { Data, DateStr, ID } from '../types';
import { addDays, daysBetween } from './dates';
import { buildDayPlan, suggestFocus, type PlanKind } from './dayplan';
import type { CalendarEntry } from './calendar';
import { dayFacts, daySentence, entryOf, weatherOf, yearAgo } from './journal';
import { isLockedPage } from './lock';
import { habitSteps, isHabitDone } from './life';
import { defaultNutrition, waterHabit, waterOn } from './nutrition';

/* ---------- Tagesband ---------- */

export interface WidgetBandBlock {
  title: string;
  /** Minuten seit Mitternacht */
  start: number;
  end: number;
  kind: PlanKind;
}

/** Ein Tag als Band: alle Blöcke der Zeitleiste und die vorgeschlagene Fokuszeit */
export interface WidgetBand {
  day: DateStr;
  blocks: WidgetBandBlock[];
  focus: { title: string; start: number; end: number } | null;
}

/** Heute und morgen (damit das Band um Mitternacht ohne App weiterläuft) */
export function widgetBands(data: Data, entries: CalendarEntry[], day: DateStr, nowMin: number): WidgetBand[] {
  return [day, addDays(day, 1)].map((d, i) => {
    const plan = buildDayPlan(data, entries, d);
    const focus = suggestFocus(plan, i === 0 ? nowMin : plan.wake);
    return {
      day: d,
      blocks: plan.blocks.filter((b) => !b.done).map((b) => ({ title: b.title, start: b.start, end: b.end, kind: b.kind })),
      focus: focus ? { title: focus.item.title, start: focus.start, end: focus.end } : null,
    };
  });
}

/* ---------- Jahr in Punkten ---------- */

export const HABIT_YEAR_DAYS = 365;

/** Die letzten 365 Tage einer Gewohnheit, ältester zuerst, heute zuletzt: „1“ erledigt, „0“ nicht, „-“ vor dem ersten Eintrag */
export function habitYears(data: Pick<Data, 'habits' | 'habitLogs'>, day: DateStr): { id: ID; days: string }[] {
  const from = addDays(day, 1 - HABIT_YEAR_DAYS);
  return data.habits.map((h) => {
    const logs = data.habitLogs.filter((l) => l.habitId === h.id);
    const first = logs.reduce<DateStr>((min, l) => (l.date < min ? l.date : min), day);
    const done = new Set(logs.filter((l) => l.date >= from && l.date <= day && isHabitDone(logs, h, l.date)).map((l) => l.date));
    let days = '';
    for (let i = 0; i < HABIT_YEAR_DAYS; i++) {
      const d = addDays(from, i);
      days += done.has(d) ? '1' : d < first ? '-' : '0';
    }
    return { id: h.id, days };
  });
}

/* ---------- Wasser ---------- */

export interface WidgetWater {
  /** Verknüpfte Wasser-Gewohnheit (leer = nur unter Essen gezählt) */
  habitId: ID;
  /** Milliliter je Einheit der Gewohnheit */
  perUnit: number;
  ml: number;
  goal: number;
  step: number;
}

export function widgetWater(data: Pick<Data, 'habits' | 'habitLogs' | 'water' | 'settings'>, day: DateStr): WidgetWater {
  const link = waterHabit(data.habits);
  const habit = link && data.habits.find((h) => h.id === link.id);
  const ml = waterOn(data.water ?? [], day);
  if (!link || !habit) return { habitId: '', perUnit: 1, ml, goal: (data.settings.nutrition ?? defaultNutrition()).water, step: 250 };
  // Eigene Schrittweite der Gewohnheit, sonst ein Glas
  const own = habit.steps?.length || habit.step ? Math.round(habitSteps(habit)[0] * link.ml) : 250;
  return { habitId: habit.id, perUnit: link.ml, ml, goal: Math.round((habit.target ?? 0) * link.ml), step: own > 0 ? own : 250 };
}

/* ---------- Tagebuch ---------- */

export interface WidgetJournalDay {
  date: DateStr;
  text: string;
  /** „3° Schnee · 9.840 Schritte“ */
  facts: string;
  starred: boolean;
}

export interface WidgetJournal {
  /** Tagebuch oder Stimmung mit Face ID gesperrt: keine Texte auf dem Homescreen */
  locked: boolean;
  days: WidgetJournalDay[];
}

/** Gestern, heute (ab Mitternacht „gestern“) und dieselben Tage vor einem Jahr – nur Tage mit Inhalt */
export function widgetJournal(data: Data, day: DateStr): WidgetJournal {
  const lock = data.settings.lock;
  if (isLockedPage(lock, 'tagebuch') || isLockedPage(lock, 'rueckblick')) return { locked: true, days: [] };
  const days: WidgetJournalDay[] = [];
  for (const date of [addDays(day, -1), day, yearAgo(day), yearAgo(addDays(day, 1))]) {
    if (days.some((d) => d.date === date)) continue;
    const f = dayFacts(data, date);
    const entry = entryOf(data, date);
    const facts: string[] = [];
    if (entry?.weather) facts.push(`${entry.weather.max}° ${weatherOf(entry.weather.code).label}`);
    if (f.steps) facts.push(`${f.steps.toLocaleString('de-DE')} Schritte`);
    if (!facts.length && f.learnMinutes) facts.push(`${Math.round(f.learnMinutes)} Min. gelernt`);
    // Ohne eigenen Satz: was an dem Tag los war
    const text = daySentence(data, date) || f.trip || [...f.workouts.map((w) => w.title), ...f.events].slice(0, 3).join(', ');
    if (text || facts.length) days.push({ date, text: text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text, facts: facts.join(' · '), starred: !!entry?.starred });
  }
  return { locked: false, days };
}

/* ---------- Countdown-Kette ---------- */

/** Tage der letzten 60, an denen für den Kurs der Prüfung gelernt wurde (ohne Kurs: an denen überhaupt gelernt wurde) */
export function learnedDays(data: Pick<Data, 'sessions'>, courseId: ID | null, day: DateStr): DateStr[] {
  const days = new Set<DateStr>();
  for (const s of data.sessions) {
    const age = daysBetween(s.date, day);
    if (age < 0 || age > 60 || s.minutes <= 0) continue;
    if (courseId ? s.courseId === courseId : (s.mode ?? 'lernen') === 'lernen') days.add(s.date);
  }
  return [...days].sort();
}
