/**
 * Zeitmaschine: frühere Tagesstände mit heute vergleichen und Einzelnes oder alles zurückholen.
 * Die Stände kommen aus der Cloud (Tabelle `user_data_history`, ein Stand je Tag, 60 Tage) und
 * vom Gerät selbst (IndexedDB, lib/vault.ts, 30 Tage).
 */
import type { Collection, Data, DateStr } from '../types';
import { same } from './merge';

/** Sammlungen, die in der Zeitmaschine mit Namen erscheinen (Rest zählt nur beim Zurücksetzen) */
export const COLLECTION_LABELS: Partial<Record<Collection, string>> = {
  tasks: 'Aufgaben',
  notes: 'Notizen',
  cards: 'Lernkarten',
  events: 'Termine',
  exams: 'Prüfungen',
  grades: 'Noten',
  courses: 'Kurse',
  projects: 'Projekte',
  goals: 'Ziele',
  habits: 'Gewohnheiten',
  routines: 'Routinen',
  recipes: 'Rezepte',
  meals: 'Essensplan',
  shopping: 'Einkaufsliste',
  transactions: 'Buchungen',
  recurring: 'Daueraufträge',
  pots: 'Spartöpfe',
  people: 'Menschen',
  trips: 'Reisen',
  media: 'Watchlist und Bücher',
  workouts: 'Trainings',
  trainingPlan: 'Trainingsplan',
  alarms: 'Wecker',
  albums: 'Alben',
  tools: 'Tools',
  loans: 'Verliehen',
  warranties: 'Garantien',
  moods: 'Stimmung',
  journal: 'Tagebuch',
  foods: 'Lebensmittel',
  taskLists: 'Aufgabenlisten',
  sheets: 'Übungsblätter',
};

type Item = { id: string } & Record<string, unknown>;

/** Lesbarer Name eines Eintrags */
export function itemTitle(item: Record<string, unknown>): string {
  for (const k of ['title', 'name', 'front', 'label', 'text', 'note', 'description']) {
    const v = item[k];
    if (typeof v === 'string' && v.trim()) return v.trim().length > 80 ? `${v.trim().slice(0, 79)}…` : v.trim();
  }
  if (typeof item.date === 'string') return item.date;
  return 'Ohne Titel';
}

export interface CollectionDiff {
  collection: Collection;
  label: string;
  /** Damals da, heute weg */
  removed: Item[];
  /** Damals anders als heute */
  changed: Item[];
  /** Heute neu dazugekommen */
  added: number;
}

/** Was zwischen einem früheren Stand und heute anders ist – je Sammlung */
export function compareStates(then: Data, now: Data): CollectionDiff[] {
  const out: CollectionDiff[] = [];
  for (const key of Object.keys(COLLECTION_LABELS) as Collection[]) {
    const old = (then[key] ?? []) as unknown as Item[];
    const cur = (now[key] ?? []) as unknown as Item[];
    if (!Array.isArray(old) || !Array.isArray(cur)) continue;
    const curById = new Map(cur.map((x) => [x.id, x]));
    const oldIds = new Set(old.map((x) => x.id));
    const removed = old.filter((x) => !curById.has(x.id));
    const changed = old.filter((x) => curById.has(x.id) && !same(x, curById.get(x.id)));
    const added = cur.filter((x) => !oldIds.has(x.id)).length;
    if (removed.length || changed.length || added) out.push({ collection: key, label: COLLECTION_LABELS[key]!, removed, changed, added });
  }
  return out.sort((a, b) => b.removed.length - a.removed.length || b.changed.length - a.changed.length);
}

/** Einträge von damals zurückholen (gibt es sie noch, wird der alte Stand eingesetzt) */
export function restoreItems(now: Data, collection: Collection, items: Item[]): Data {
  if (!items.length) return now;
  const list = (now[collection] ?? []) as unknown as Item[];
  const byId = new Map(items.map((x) => [x.id, x]));
  const kept = list.map((x) => byId.get(x.id) ?? x);
  const fresh = items.filter((x) => !list.some((y) => y.id === x.id));
  return { ...now, [collection]: [...kept, ...fresh] };
}

/** „Samstag, 3. Oktober“ bzw. „Gestern“ */
export function dayTitle(day: DateStr, today: DateStr, yesterday: DateStr): string {
  if (day === today) return 'Heute';
  if (day === yesterday) return 'Gestern';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Ring-Speicher in der Cloud: Platz eines Tages (gleich wie in der SQL-Funktion) */
export function historySlot(day: DateStr): number {
  const [y, m, d] = day.split('-').map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 1)) / 86_400_000);
  return ((days % 60) + 60) % 60;
}
