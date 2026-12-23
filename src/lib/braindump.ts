/**
 * Gedanken-Dump: Eine Minute drauflosreden (oder tippen), die Supabase-Funktion „gedanken“ (Claude)
 * zerlegt das in einzelne Einträge. Hier: Anfrage bauen, Antwort prüfen und in die Eintragsarten der
 * Assistentin (`Intent`) übersetzen – angelegt wird erst, was man abhakt (components/braindump.tsx).
 */
import type { Course, DateStr, Habit } from '../types';
import type { Intent } from './assistant';
import { toDateStr } from './dates';

/** So viel Text geht an die KI (etwa fünf Minuten Reden) */
export const MAX_DUMP_CHARS = 6000;

/** Eintragsarten der Antwort – gleich halten mit ENTRY_SCHEMA in supabase/functions/gedanken */
export const DUMP_KINDS = ['aufgabe', 'erinnerung', 'termin', 'einkauf', 'ausgabe', 'einnahme', 'gewohnheit', 'notiz'] as const;
export type DumpKind = (typeof DUMP_KINDS)[number];

/** Ein Eintrag der Antwort, wie ihn die Funktion liefert */
export interface DumpEntry {
  art: DumpKind;
  titel: string;
  datum: string;
  uhrzeit: string;
  ende: string;
  ort: string;
  betrag: number;
  kategorie: string;
  artikel: { name: string; menge: string }[];
  kurs: string;
  gewohnheit: string;
  menge: number;
  wichtig: boolean;
  abends: boolean;
  text: string;
}

export const MONEY_CATEGORIES = ['Lebensmittel', 'Essen', 'Miete', 'Mobilität', 'Freizeit', 'Studium', 'Abos', 'Kleidung', 'Gesundheit', 'Sparen', 'Gehalt', 'BAföG', 'Sonstiges'];

const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const pad = (n: number) => String(n).padStart(2, '0');

export interface DumpContext {
  habits: Pick<Habit, 'id' | 'name' | 'target' | 'unit'>[];
  courses: Pick<Course, 'id' | 'name' | 'code'>[];
}

/** Was an die Funktion geht: Text plus heutiges Datum, damit „morgen“ und „Freitag“ stimmen */
export function dumpRequest(text: string, now: Date, ctx: DumpContext) {
  return {
    text: text.trim().slice(0, MAX_DUMP_CHARS),
    heute: toDateStr(now),
    wochentag: WEEKDAYS[now.getDay()],
    uhrzeit: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    kurse: ctx.courses.map((c) => c.name).slice(0, 40),
    gewohnheiten: ctx.habits.map((h) => h.name).slice(0, 40),
    kategorien: MONEY_CATEGORIES,
  };
}

const isDate = (s: unknown): s is DateStr => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00`));
const isTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const norm = (s: string) => s.trim().toLowerCase();

/** Kurs oder Gewohnheit nach Namen finden: genau, sonst „enthält“ */
function byName<T extends { name: string; code?: string }>(list: T[], name: string): T | undefined {
  const n = norm(name);
  if (!n) return undefined;
  return list.find((x) => norm(x.name) === n || (x.code && norm(x.code) === n)) ?? list.find((x) => norm(x.name).includes(n) || n.includes(norm(x.name)));
}

/** Ein Eintrag der Antwort → Eintragsart der Assistentin (oder null, wenn unbrauchbar) */
export function entryToIntent(raw: unknown, ctx: DumpContext, today: DateStr): Intent | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Partial<Record<keyof DumpEntry, unknown>>;
  const art = DUMP_KINDS.includes(e.art as DumpKind) ? (e.art as DumpKind) : null;
  if (!art) return null;
  const titel = str(e.titel, 200);
  const datum = isDate(e.datum) ? e.datum : null;
  const uhrzeit = isTime(e.uhrzeit) ? e.uhrzeit : '';
  const wichtig = e.wichtig === true;
  switch (art) {
    case 'aufgabe':
    case 'erinnerung': {
      if (!titel) return null;
      return {
        kind: 'task', title: titel, due: datum, dueTime: datum ? uhrzeit : '', priority: wichtig ? 'hoch' : null,
        courseId: byName(ctx.courses, str(e.kurs))?.id ?? null, evening: e.abends === true && datum === today, someday: false,
        remind: art === 'erinnerung' && !!datum && !!uhrzeit,
      };
    }
    case 'termin': {
      if (!titel) return null;
      // Ohne Tag kein Termin – dann wenigstens als Aufgabe
      if (!datum) return { kind: 'task', title: titel, due: null, dueTime: '', priority: wichtig ? 'hoch' : null, courseId: null, evening: false, someday: false, remind: false };
      const ende = isTime(e.ende) && uhrzeit && e.ende > uhrzeit ? e.ende : '';
      return { kind: 'event', event: { title: titel, start: datum, end: null, startTime: uhrzeit, endTime: ende, priority: wichtig ? 'hoch' : null, repeat: null, location: str(e.ort, 120) } };
    }
    case 'einkauf': {
      const items = (Array.isArray(e.artikel) ? e.artikel : [])
        .map((a) => ({ name: str((a as { name?: unknown })?.name, 80), amount: str((a as { menge?: unknown })?.menge, 30) }))
        .filter((a) => a.name);
      if (!items.length && titel) items.push({ name: titel, amount: '' });
      return items.length ? { kind: 'shopping', items: items.slice(0, 40) } : null;
    }
    case 'ausgabe':
    case 'einnahme': {
      const amount = typeof e.betrag === 'number' && Number.isFinite(e.betrag) ? Math.round(Math.abs(e.betrag) * 100) / 100 : 0;
      if (!(amount > 0) || amount > 100_000) return null;
      const kategorie = str(e.kategorie, 40);
      const category = MONEY_CATEGORIES.find((c) => norm(c) === norm(kategorie)) ?? (art === 'einnahme' ? 'Sonstiges' : 'Sonstiges');
      return { kind: 'expense', type: art === 'einnahme' ? 'Einnahme' : 'Ausgabe', amount, description: titel, category, date: datum && datum <= today ? datum : today };
    }
    case 'gewohnheit': {
      const habit = byName(ctx.habits, str(e.gewohnheit) || titel);
      if (!habit) return null;
      const menge = typeof e.menge === 'number' && e.menge > 0 && Number.isFinite(e.menge) ? Math.round(e.menge * 1000) / 1000 : null;
      return { kind: 'habit', habitId: habit.id, amount: habit.target ? menge : null, date: datum && datum <= today ? datum : today };
    }
    case 'notiz': {
      const text = str(e.text, 4000) || titel;
      if (!text) return null;
      return { kind: 'note', title: titel || text.split(/[.!?\n]/)[0].slice(0, 60), content: text };
    }
  }
}

/** Ganze Antwort lesen: { eintraege: [...] } */
export function parseDump(json: unknown, ctx: DumpContext, today: DateStr): Intent[] {
  const list = (json as { eintraege?: unknown })?.eintraege;
  if (!Array.isArray(list)) return [];
  return list.slice(0, 40).map((x) => entryToIntent(x, ctx, today)).filter((x): x is Intent => x !== null);
}

const ERRORS: Record<string, string> = {
  nicht_angemeldet: 'Für den Gedanken-Dump musst du in den Einstellungen bei der Synchronisierung angemeldet sein.',
  kontingent_aufgebraucht: 'Das KI-Kontingent für heute ist aufgebraucht (zusammen mit den Lernkarten). Morgen geht es wieder.',
  kontingent_unbekannt: 'Das KI-Kontingent ließ sich gerade nicht prüfen. Versuch es gleich noch mal.',
  schluessel_fehlt: 'Auf dem Server fehlt der Schlüssel für die KI.',
  schluessel_falsch: 'Der Schlüssel für die KI auf dem Server stimmt nicht.',
  kein_text: 'Sag oder tippe erst etwas.',
  zu_lang: 'Das war zu viel auf einmal. Teil es in zwei Runden auf.',
  zeit: 'Das hat zu lange gedauert. Versuch es noch mal.',
  keine_antwort: 'Die KI hat nichts zurückgegeben. Versuch es noch mal.',
  ueberlastet: 'Die KI ist gerade ausgelastet. Versuch es in einer Minute noch mal.',
  abgelehnt: 'Die KI hat das abgelehnt.',
  dienst: 'Die KI ist gerade nicht erreichbar. Versuch es später noch mal.',
};

export function dumpError(code: string | undefined, status?: number): string {
  if (code && ERRORS[code]) return ERRORS[code];
  if (status === 404) return 'Die Funktion „gedanken“ ist in Supabase noch nicht veröffentlicht.';
  if (status === 504 || status === 546) return ERRORS.zeit;
  return 'Das hat nicht geklappt. Bist du online?';
}

/**
 * Mehrere Gewohnheits-Einträge für dieselbe Gewohnheit am selben Tag zu einem zusammenfassen
 * (Mengen addiert) – sonst würden sie beim Übernehmen alle vom selben Stand ausgehen.
 */
export function mergeHabitIntents(intents: Intent[]): Intent[] {
  const out: Intent[] = [];
  const seen = new Map<string, number>();
  for (const it of intents) {
    if (it.kind !== 'habit') {
      out.push(it);
      continue;
    }
    const key = `${it.habitId}|${it.date}`;
    const at = seen.get(key);
    if (at === undefined) {
      seen.set(key, out.length);
      out.push(it);
      continue;
    }
    const prev = out[at] as Extract<Intent, { kind: 'habit' }>;
    const amount = prev.amount === null && it.amount === null ? null : (prev.amount ?? 0) + (it.amount ?? 0);
    out[at] = { ...prev, amount };
  }
  return out;
}
