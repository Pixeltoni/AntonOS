/**
 * Daywerk in der iPhone-Suche: Aufgaben, Notizen, Termine, Prüfungen, Kurse, Projekte, Rezepte,
 * Menschen und Reisen als Einträge für Spotlight (Core Spotlight in ios/App/App/AntonSearch.swift,
 * hochgeladen von components/ioswidgets.tsx). Tippt man einen Treffer an, öffnet Daywerk `link`.
 * Siri liest für „Was steht heute an?“ den Widget-Stand (lib/widgets.ts), nicht diesen Index.
 */
import type { Data, DateStr } from '../types';
import { addDays, formatDate } from './dates';

export type SearchKind = 'aufgabe' | 'notiz' | 'termin' | 'pruefung' | 'kurs' | 'projekt' | 'rezept' | 'mensch' | 'reise';

/** Gleich halten mit `SearchItem` in ios/App/App/AntonSearch.swift */
export interface SearchItem {
  /** Eindeutig über alle Arten, z. B. „notiz:<id>“ */
  id: string;
  kind: SearchKind;
  title: string;
  detail: string;
  /** Seite in Daywerk, nur Zeichen, die die Warteschlange der Intents annimmt (#/seite/param) */
  link: string;
  keywords: string[];
}

/** Höchstens so viele Einträge (Spotlight hat keine harte Grenze, aber das Hochladen soll schnell bleiben) */
export const MAX_SEARCH_ITEMS = 600;

export const KIND_LABELS: Record<SearchKind, string> = {
  aufgabe: 'Aufgabe', notiz: 'Notiz', termin: 'Termin', pruefung: 'Prüfung', kurs: 'Kurs', projekt: 'Projekt', rezept: 'Rezept', mensch: 'Mensch', reise: 'Reise',
};

const safeId = (id: string) => id.replace(/[^\w-]/g, '');
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** Erste Zeilen einer Notiz ohne Markdown-Zeichen */
const plain = (s: string) => s.replace(/^\s*(?:[-*>!#]+|\[[ x]\])\s*/gm, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();

export function searchItems(
  data: Pick<Data, 'tasks' | 'notes' | 'events' | 'exams' | 'courses' | 'projects' | 'recipes' | 'people' | 'trips'>,
  on: DateStr,
): SearchItem[] {
  const course = new Map(data.courses.map((c) => [c.id, c]));
  const courseWords = (id: string | null) => {
    const c = id ? course.get(id) : undefined;
    return c ? [c.name, c.code].filter(Boolean) : [];
  };
  const out: SearchItem[] = [];
  // Offene Aufgaben zuerst, dann Kommendes, dann der Rest
  for (const t of data.tasks) {
    if (t.status === 'erledigt' || !t.title.trim()) continue;
    out.push({
      id: `aufgabe:${t.id}`, kind: 'aufgabe', title: t.title,
      detail: [t.due ? `fällig ${formatDate(t.due)}` : 'Aufgabe', courseWords(t.courseId)[0]].filter(Boolean).join(' · '),
      link: '#/aufgaben', keywords: ['Aufgabe', ...courseWords(t.courseId)],
    });
  }
  for (const e of data.exams) {
    if (e.date < on || !e.title.trim()) continue;
    out.push({ id: `pruefung:${e.id}`, kind: 'pruefung', title: e.title, detail: `Prüfung · ${formatDate(e.date)}${e.location ? ` · ${e.location}` : ''}`, link: '#/pruefungen', keywords: ['Prüfung', 'Klausur', ...courseWords(e.courseId)] });
  }
  const soon = addDays(on, 60);
  for (const e of data.events) {
    const last = e.end ?? e.start;
    if (!e.title.trim() || (!e.repeat && (last < on || e.start > soon))) continue;
    out.push({
      id: `termin:${e.id}`, kind: 'termin', title: e.title,
      detail: [e.repeat ? 'Serie' : formatDate(e.start), e.startTime, e.location].filter(Boolean).join(' · '),
      link: '#/kalender', keywords: ['Termin', e.location ?? ''].filter(Boolean),
    });
  }
  for (const c of data.courses) out.push({ id: `kurs:${c.id}`, kind: 'kurs', title: c.name, detail: c.code ? `Kurs · ${c.code}` : 'Kurs', link: `#/kurse/${safeId(c.id)}`, keywords: ['Kurs', c.code].filter(Boolean) });
  for (const p of data.projects) {
    if (p.status === 'abgeschlossen' || !p.title.trim()) continue;
    out.push({ id: `projekt:${p.id}`, kind: 'projekt', title: p.title, detail: `Projekt${p.due ? ` · bis ${formatDate(p.due)}` : ''}`, link: `#/projekte/${safeId(p.id)}`, keywords: ['Projekt'] });
  }
  for (const t of data.trips) {
    if (t.end < on || !t.title.trim()) continue;
    out.push({ id: `reise:${t.id}`, kind: 'reise', title: t.title, detail: `Reise · ${formatDate(t.start)}`, link: `#/reisen/${safeId(t.id)}`, keywords: ['Reise', 'Urlaub'] });
  }
  for (const p of data.people) if (p.name.trim()) out.push({ id: `mensch:${p.id}`, kind: 'mensch', title: p.name, detail: 'Mensch', link: `#/menschen/${safeId(p.id)}`, keywords: ['Mensch', 'Geburtstag'] });
  for (const r of data.recipes) {
    if (!r.title.trim()) continue;
    out.push({ id: `rezept:${r.id}`, kind: 'rezept', title: r.title, detail: ['Rezept', r.tags].filter(Boolean).join(' · '), link: `#/essen/${safeId(r.id)}`, keywords: ['Rezept', ...r.tags.split(/[,#]/).map((x) => x.trim()).filter(Boolean)] });
  }
  // Notizen: neueste zuerst
  for (const n of [...data.notes].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''))) {
    const text = plain(n.content);
    const title = n.title.trim() || clip(text, 60);
    if (!title) continue;
    out.push({ id: `notiz:${n.id}`, kind: 'notiz', title, detail: clip(text, 140) || 'Notiz', link: `#/notizen/${safeId(n.id)}`, keywords: ['Notiz', ...courseWords(n.courseId)] });
  }
  return out.slice(0, MAX_SEARCH_ITEMS);
}

/** Kurzer Fingerabdruck, damit nur bei Änderungen neu hochgeladen wird */
export function searchHash(items: SearchItem[]): string {
  let h = 0;
  for (const it of items) for (const s of [it.id, it.title, it.detail]) for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return `${items.length}:${h >>> 0}`;
}
