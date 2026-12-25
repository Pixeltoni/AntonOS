/**
 * Löschen mit „Widerrufen“: Löschen passiert sofort, der Hinweis unten holt alles zurück.
 * Zurückgeholt wird per Drei-Wege-Abgleich (`mergeData`) – was seit dem Löschen dazugekommen ist, bleibt.
 */
import type { Collection, Data, ID } from '../types';
import { mergeData } from './merge';

/** Daten ohne den Eintrag; abhängige Einträge werden mitgepflegt */
export function without(d: Data, collection: Collection, id: ID): Data {
  const next = { ...d, [collection]: (d[collection] as { id: ID }[]).filter((x) => x.id !== id) };
  if (collection === 'habits') next.habitLogs = d.habitLogs.filter((l) => l.habitId !== id);
  if (collection === 'recipes') next.meals = d.meals.map((m) => (m.recipeId === id ? { ...m, recipeId: null } : m));
  if (collection === 'trips') next.transactions = d.transactions.map((t) => (t.tripId === id ? { ...t, tripId: undefined } : t));
  if (collection === 'taskLists') next.tasks = d.tasks.map((t) => (t.listId === id ? { ...t, listId: null } : t));
  if (collection === 'projects') next.tasks = d.tasks.map((t) => (t.projectId === id ? { ...t, projectId: null } : t));
  if (collection === 'notes') next.tasks = d.tasks.map((t) => (t.noteId === id ? { ...t, noteId: null, noteLine: undefined } : t));
  return next;
}

/** Daten ohne den Kurs und alles, was dazugehört */
export function withoutCourse(d: Data, id: ID): Data {
  return {
    ...d,
    courses: d.courses.filter((c) => c.id !== id),
    tasks: d.tasks.filter((x) => x.courseId !== id),
    notes: d.notes.filter((x) => x.courseId !== id),
    cards: d.cards.filter((x) => x.courseId !== id),
    exams: d.exams.filter((x) => x.courseId !== id),
    grades: d.grades.filter((x) => x.courseId !== id),
    sheets: d.sheets.filter((x) => x.courseId !== id),
    sessions: d.sessions.map((x) => (x.courseId === id ? { ...x, courseId: null } : x)),
  };
}

/** Nimmt die Änderung von `before` zu `after` zurück und behält, was danach passiert ist (`now`) */
export function undoChange(before: Data, after: Data, now: Data): Data {
  return mergeData(after, now, before).data;
}
