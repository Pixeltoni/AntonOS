import type { Course, Grade, ID } from '../types';
import type { Line } from './headline';

export const PASS_LIMIT = 4.0;

/** Gewichteter Schnitt der Teilnoten eines Kurses, oder null ohne Noten. */
export function courseGrade(grades: Grade[], courseId: ID): number | null {
  const own = grades.filter((g) => g.courseId === courseId && g.weight > 0);
  const total = own.reduce((s, g) => s + g.weight, 0);
  if (total === 0) return null;
  return own.reduce((s, g) => s + g.value * g.weight, 0) / total;
}

export interface Summary {
  /** Nach ECTS gewichteter Schnitt aller benoteten Kurse */
  average: number | null;
  /** Nach deutscher Prüfungsordnung üblich: nach der ersten Nachkommastelle abgeschnitten */
  truncated: number | null;
  earnedEcts: number;
  plannedEcts: number;
}

export function summary(courses: Course[], grades: Grade[]): Summary {
  let weighted = 0;
  let weightSum = 0;
  let earnedEcts = 0;
  for (const c of courses) {
    const g = courseGrade(grades, c.id);
    if (g === null || c.ects <= 0) continue;
    weighted += g * c.ects;
    weightSum += c.ects;
    if (g <= PASS_LIMIT) earnedEcts += c.ects;
  }
  const average = weightSum > 0 ? weighted / weightSum : null;
  return {
    average,
    truncated: average === null ? null : Math.floor(average * 10 + 1e-9) / 10,
    earnedEcts,
    plannedEcts: courses.reduce((s, c) => s + Math.max(0, c.ects), 0),
  };
}

export function gradeLabel(value: number): string {
  if (value <= 1.5) return 'sehr gut';
  if (value <= 2.5) return 'gut';
  if (value <= 3.5) return 'befriedigend';
  if (value <= PASS_LIMIT) return 'ausreichend';
  return 'nicht bestanden';
}

export function formatGrade(value: number | null, digits = 2): string {
  return value === null ? 'offen' : value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Notenstufen einer einzelnen bestandenen Prüfung */
export const GRADE_STEPS = [1.0, 1.3, 1.7, 2.0, 2.3, 2.7, 3.0, 3.3, 3.7, 4.0] as const;

/** Mögliche Notenziele (eine Nachkommastelle) */
export const TARGET_STEPS = [1.0, 1.3, 1.5, 1.7, 2.0, 2.3, 2.5, 2.7, 3.0, 3.3, 3.5, 3.7, 4.0] as const;

/** Nach der ersten Nachkommastelle abschneiden (wie in den meisten Prüfungsordnungen): 2,08 → 2,0 */
export const truncateGrade = (value: number) => Math.floor(value * 10 + 1e-9) / 10;

export interface CourseNeed {
  /** Noch offene Gewichtung in Prozent */
  open: number;
  /** Schlechteste Notenstufe in den offenen Teilen, mit der das Ziel klappt; null = nicht mehr erreichbar */
  needed: number | null;
  /** Bestmögliche Kursnote (alles Offene mit 1,0), abgeschnitten */
  best: number;
}

/**
 * „Was brauche ich noch?“ für einen Kurs: Die offenen Teile sind alles, was zu 100 % Gewichtung fehlt.
 * Gesucht ist die schlechteste Notenstufe dafür, mit der die Kursnote (abgeschnitten) das Ziel erreicht.
 * null, wenn schon alles benotet ist.
 */
export function courseNeed(grades: Grade[], courseId: ID, target: number): CourseNeed | null {
  const own = grades.filter((g) => g.courseId === courseId && g.weight > 0);
  const used = own.reduce((s, g) => s + g.weight, 0);
  const open = 100 - used;
  if (open <= 1e-6) return null;
  const sum = own.reduce((s, g) => s + g.value * g.weight, 0);
  const result = (x: number) => (sum + x * open) / 100;
  const ok = GRADE_STEPS.filter((x) => truncateGrade(result(x)) <= target + 1e-9);
  return { open, needed: ok.length ? ok[ok.length - 1] : null, best: truncateGrade(result(1)) };
}

export interface DegreeNeed {
  /** Benotete ECTS */
  graded: number;
  /** Noch offene ECTS bis zum Abschluss */
  open: number;
  /** Bisheriger Schnitt (exakt), null ohne Noten */
  current: number | null;
  /** Nötiger Schnitt in den offenen ECTS (eine Nachkommastelle, sicher gerundet); null = nicht mehr erreichbar */
  needed: number | null;
  /** Bestmöglicher Abschluss (alles Offene mit 1,0), abgeschnitten */
  best: number;
}

/**
 * Notenziel fürs ganze Studium: Welchen Schnitt brauche ich in den restlichen ECTS,
 * damit der Abschluss-Schnitt (abgeschnitten) das Ziel erreicht? Zählt wie `summary` alle benoteten Kurse.
 */
export function degreeNeed(courses: Course[], grades: Grade[], totalEcts: number, target: number): DegreeNeed | null {
  let sum = 0;
  let graded = 0;
  for (const c of courses) {
    const g = courseGrade(grades, c.id);
    if (g === null || c.ects <= 0) continue;
    sum += g * c.ects;
    graded += c.ects;
  }
  const open = totalEcts - graded;
  if (open <= 0) return null;
  // Abgeschnitten ≤ Ziel heißt: der Schnitt bleibt unter Ziel + 0,1
  const limit = ((target + 0.1) * (graded + open) - sum) / open;
  let needed: number | null;
  if (limit > 4 + 1e-9) needed = 4;
  else if (limit <= 1 + 1e-9) needed = null;
  else needed = Math.max(1, (Math.ceil(limit * 10 - 1e-9) - 1) / 10);
  return { graded, open, current: graded > 0 ? sum / graded : null, needed, best: truncateGrade((sum + open) / (graded + open)) };
}

const number = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });

/** Prüft eine Note nach deutschem System. Gibt eine Fehlermeldung oder null zurück. */
export function checkGrade(raw: string, weightRaw: string): string | null {
  const v = Number(raw.replace(',', '.'));
  const w = Number(weightRaw.replace(',', '.'));
  if (!raw.trim()) return 'Bitte gib eine Note ein.';
  if (!Number.isFinite(v) || v < 1 || v > 5) return 'Noten gehen von 1,0 (sehr gut) bis 5,0 (nicht bestanden).';
  if (!(w > 0) || w > 100) return 'Die Gewichtung muss zwischen 1 und 100 % liegen.';
  return null;
}

/** „1,9 im Schnitt. Das ist gut, 45 von 75 ECTS sind geschafft.“ */
export function gradesLine(s: Summary): Line {
  if (s.average === null) return ['Noch keine Noten.', 'Trag die erste ein, den Schnitt rechnet Daywerk aus.'];
  return [`${formatGrade(s.truncated, 1)} im Schnitt.`, `Das ist ${gradeLabel(s.average)}, ${number(s.earnedEcts)} von ${number(s.plannedEcts)} ECTS sind geschafft.`];
}

/** Ein Satz zum Ziel; `warn`: es wird eng oder klappt nicht mehr */
export interface GoalText { text: string; warn: boolean }

/** Was in den offenen Teilen eines Kurses für das Notenziel noch nötig ist */
export function courseGoalText(course: Course, grades: Grade[]): GoalText | null {
  const target = course.target ?? null;
  if (target === null) return null;
  const need = courseNeed(grades, course.id, target);
  if (!need) {
    const g = courseGrade(grades, course.id);
    if (g === null) return null;
    const final = truncateGrade(g);
    return final <= target + 1e-9 ? { text: `Ziel erreicht: ${formatGrade(final, 1)}.`, warn: false } : { text: `Ziel knapp verfehlt: ${formatGrade(final, 1)}.`, warn: true };
  }
  const where = need.open >= 100 - 1e-6 ? 'Du brauchst' : `In den restlichen ${number(need.open)} % brauchst du`;
  if (need.needed === null) return { text: `${formatGrade(target, 1)} ist nicht mehr drin, bestenfalls ${formatGrade(need.best, 1)}.`, warn: true };
  if (need.needed >= 4) return { text: `Sicher: Jede bestandene Note reicht für ${formatGrade(target, 1)}.`, warn: false };
  return { text: `${where} mindestens eine ${formatGrade(need.needed, 1)}.`, warn: need.needed <= 1.3 };
}

/** Dasselbe fürs ganze Studium */
export function degreeGoalText(courses: Course[], grades: Grade[], degree: { ects: number; target: number | null }): GoalText {
  if (degree.target === null) return { text: 'Wähl einen Wunsch-Schnitt, dann rechnet Daywerk rückwärts.', warn: false };
  const need = degreeNeed(courses, grades, degree.ects, degree.target);
  const goal = formatGrade(degree.target, 1);
  if (!need) return { text: 'Alle ECTS sind benotet, oder die ECTS bis zum Abschluss sind zu niedrig eingestellt.', warn: false };
  if (need.needed === null) return { text: `${goal} ist nicht mehr erreichbar, bestenfalls ${formatGrade(need.best, 1)}.`, warn: true };
  if (need.needed >= 4) return { text: `${goal} ist sicher: Jede bestandene Note reicht.`, warn: false };
  return { text: `Für ${goal} brauchst du in den restlichen ${number(need.open)} ECTS im Schnitt ${formatGrade(need.needed, 1)} oder besser.`, warn: need.needed <= 1.3 };
}

/** Lage einer Note auf der Linie von 1,0 (links) bis 4,0 (rechts) in Prozent; schlechter bleibt am Rand */
export const gradeAt = (v: number): number => Math.min(100, Math.max(0, ((v - 1) / 3) * 100));
