/** Sätze und kleine Rechnungen fürs Studium: nächste Kurszeit, Prüfungen, Lernkarten */
import type { Card, Course, CourseSlot, DateStr, Exam } from '../types';
import { addDays, dayMonth, daysBetween, parseDate, relativeLabel } from './dates';
import { amount, inline, onDate, word, type Line } from './headline';
import { guessSemesterStart, nextOccurrence, slotSeries } from './recurrence';
import { isDue } from './srs';

export interface NextSlot {
  slot: CourseSlot;
  course: Pick<Course, 'id' | 'name' | 'color' | 'code'>;
  day: DateStr;
}

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** Die nächste Kurszeit ab `day`, `at` (HH:MM); was gerade läuft, zählt noch */
export function nextSlot(courses: Course[], semester: { start: DateStr; end: DateStr }, day: DateStr, at: string): NextSlot | null {
  let best: NextSlot | null = null;
  for (const s of slotSeries(courses, semester, guessSemesterStart(day))) {
    const from = s.slot.end <= at ? addDays(day, 1) : day;
    const next = nextOccurrence(s.rule, s.start, from);
    if (next && (!best || `${next} ${s.slot.start}` < `${best.day} ${best.slot.start}`)) best = { slot: s.slot, course: s.course, day: next };
  }
  return best;
}

/** „heute um 10:15, H 1“ */
export const slotWhen = (n: NextSlot, day: DateStr): string => `${onDate(n.day, day)} um ${n.slot.start}${n.slot.room ? `, ${n.slot.room}` : ''}`;

/** „Fünf Kurse. Als Nächstes Analysis I, heute um 10:15, H 1.“ */
export function coursesLine(courses: Course[], next: NextSlot | null, day: DateStr): Line {
  if (courses.length === 0) return ['Noch keine Kurse.', 'Leg den ersten an, dann füllt sich dein Stundenplan.'];
  const ects = courses.reduce((s, c) => s + Math.max(0, c.ects), 0);
  return [`${amount(courses.length, 'Kurs', 'Kurse', '')}.`, next ? `Als Nächstes ${inline(next.course.name)}, ${slotWhen(next, day)}.` : `Zusammen sind das ${ects.toLocaleString('de-DE')} ECTS.`];
}

/** Was in einem Kurs als Nächstes kommt: die Prüfung, sobald sie nah ist, sonst die nächste Kurszeit */
export function courseLine(course: Course, exams: Exam[], next: NextSlot | null, day: DateStr): Line {
  const name = `${course.name.replace(/[.!?]+$/, '')}.`;
  const exam = exams.filter((e) => e.courseId === course.id && e.date >= day).sort((a, b) => a.date.localeCompare(b.date))[0];
  const soon = exam && daysBetween(day, exam.date) <= 21;
  if (soon) return [name, `${inline(exam.title)} ist ${relativeLabel(exam.date, day)}${exam.time ? ` um ${exam.time}` : ''}.`];
  if (next) return [name, `${cap(onDate(next.day, day))} um ${next.slot.start} ist ${next.slot.kind}${next.slot.room ? `, ${next.slot.room}` : ''}.`];
  if (exam) return [name, `${inline(exam.title)} ist am ${dayMonth(exam.date, day)}.`];
  return [name, course.lecturer ? `Bei ${course.lecturer}.` : undefined];
}

/** „Noch 12 Tage. Dann ist Klausur Analysis I, am 8. Januar um 10:00.“ */
export function examsLine(exams: Exam[], day: DateStr): Line {
  const next = exams.filter((e) => e.date >= day).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))[0];
  if (!next) return ['Keine Prüfung in Sicht.', exams.length ? undefined : 'Trag die nächste ein, dann zählt Daywerk die Tage.'];
  const days = daysBetween(day, next.date);
  const title = inline(next.title);
  const where = next.location ? ` ${/^(im|in|am|auf|bei)\b/i.test(next.location) ? '' : 'in '}${next.location}` : '';
  if (days <= 1) return [`${days === 0 ? 'Heute' : 'Morgen'} ist ${title}.`, next.time ? `Um ${next.time}${where}.` : where ? `${cap(where.trim())}.` : 'Viel Erfolg.'];
  return [`Noch ${days < 13 ? word(days).toLowerCase() : days} Tage.`, `Dann ist ${title}, ${onDate(next.date, day)}${next.time ? ` um ${next.time}` : ''}.`];
}

/** Neu = noch nie gelernt, sitzt = Abstand von drei Wochen oder mehr, sonst dazwischen */
export const cardStage = (c: Card): 'neu' | 'lernen' | 'sitzt' => (c.reps === 0 && c.lapses === 0 ? 'neu' : c.interval >= 21 ? 'sitzt' : 'lernen');

/** Wie lange die nächste Wiederholung hin ist: „heute“, „1 Tag“, „3 Wochen“ */
export function intervalLabel(days: number): string {
  if (days <= 0) return 'heute';
  if (days < 14) return days === 1 ? '1 Tag' : `${days} Tage`;
  if (days < 60) return `${Math.round(days / 7)} Wochen`;
  return days < 700 ? `${Math.round(days / 30)} Monate` : `${Math.round(days / 365)} Jahre`;
}

/** Satz über den Karten eines Stapels (mit `name`) oder über allen */
export function cardsLine(cards: Card[], day: DateStr, name?: string): Line {
  const due = cards.filter((c) => isDue(c, day)).length;
  const lead = name ? `${name.replace(/[.!?]+$/, '')}.` : '';
  if (cards.length === 0) return [lead || 'Noch keine Karten.', name ? 'Hier gibt es noch keine Karten.' : 'Schreib sie selbst oder lass sie aus deinen Folien machen.'];
  if (due > 0) {
    const minutes = Math.ceil(due / 3);
    const now = `${amount(due, 'Karte', 'Karten')} ${due === 1 ? 'ist' : 'sind'} fällig`;
    const long = `das dauert etwa ${minutes === 1 ? 'eine Minute' : `${minutes} Minuten`}.`;
    return lead ? [lead, `${now}, ${long}`] : [`${now}.`, cap(long)];
  }
  const next = cards.reduce((m, c) => (c.due < m ? c.due : m), cards[0].due);
  const count = cards.filter((c) => c.due === next).length;
  const then = `${cap(onDate(next, day))} ${count === 1 ? 'kommt eine' : `kommen ${count < 13 ? word(count).toLowerCase() : count}`} wieder dran.`;
  return lead ? [lead, then] : ['Alles wiederholt.', then];
}

/** „Mo, 8:15 bis 9:45“ mit langem Wochentag für Zeilen */
export const slotTime = (s: Pick<CourseSlot, 'start' | 'end'>): string => `${s.start} bis ${s.end}`;

export interface SlotStroke {
  course: Course;
  slot: CourseSlot;
  /** Lage auf der Linie in Prozent */
  left: number;
  width: number;
  /** Platz für den Namen bis zum nächsten Strich */
  room: number;
  /** Zeile, wenn sich zwei Kurse überschneiden */
  lane: number;
}

export interface WeekLines {
  from: number;
  to: number;
  /** Montag bis Freitag, mit Samstag und Sonntag nur, wenn dort etwas liegt */
  days: SlotStroke[][];
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** Stundenplan als Linien: ein Strich je Kurszeit */
export function weekLines(courses: Course[]): WeekLines | null {
  const all = courses.flatMap((course) => (course.slots ?? []).map((slot) => ({ course, slot, a: minutes(slot.start), b: minutes(slot.end) }))).filter((x) => x.b > x.a);
  if (all.length === 0) return null;
  const from = Math.floor(Math.min(...all.map((x) => x.a)) / 60);
  const to = Math.max(from + 1, Math.ceil(Math.max(...all.map((x) => x.b)) / 60));
  const x = (m: number) => ((m / 60 - from) / (to - from)) * 100;
  const count = all.some((e) => e.slot.day >= 6) ? 7 : 5;
  const days = Array.from({ length: count }, (_, i) => {
    const ends: number[] = [];
    const list = all.filter((e) => e.slot.day === i + 1).sort((p, q) => p.a - q.a || q.b - p.b).map((e) => {
      let lane = ends.findIndex((end) => end <= e.a);
      if (lane < 0) lane = ends.length;
      ends[lane] = e.b;
      return { ...e, lane };
    });
    return list.map((e, j) => {
      const next = list.slice(j + 1).find((o) => o.lane === e.lane);
      return { course: e.course, slot: e.slot, lane: e.lane, left: x(e.a), width: x(e.b) - x(e.a), room: (next ? x(next.a) : 100) - x(e.a) };
    });
  });
  return { from, to, days };
}

/** Prüfungen auf einer Linie von heute bis zur letzten: Lage in Prozent, Beschriftung nur mit genug Abstand */
export function examMarks(exams: Exam[], day: DateStr): { exam: Exam; at: number; label: string }[] {
  const list = exams.filter((e) => e.date >= day).sort((a, b) => a.date.localeCompare(b.date));
  if (list.length === 0) return [];
  const span = Math.max(1, daysBetween(day, list[list.length - 1].date));
  let last = -100;
  return list.map((exam, i) => {
    const at = (daysBetween(day, exam.date) / span) * 100;
    const free = at - last >= 17 && (i === list.length - 1 || at >= 8);
    if (free) last = at;
    return { exam, at, label: free ? parseDate(exam.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }).replace(/\.$/, '') : '' };
  });
}
