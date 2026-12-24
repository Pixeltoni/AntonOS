/**
 * Werkzeuge der Claude-Verbindung (MCP-Server `supabase/functions/claude`): Claude trägt damit
 * Aufgaben, Termine, Einkäufe, Geld, Notizen und Gewohnheiten direkt in Antons Daten ein.
 *
 * Reine Logik ohne Abhängigkeiten (läuft im Browser-Test und in Deno): bekommt den Datenblock aus
 * `user_data`, gibt den geänderten Block und eine kurze Antwort für Claude zurück. Werte-Importe nur
 * mit Endung `.ts` und aus Dateien ohne eigene Werte-Importe (Deno) – deshalb die Datumshelfer hier.
 */
import type { CalEvent, Course, DateStr, Habit, HabitLog, Note, ShoppingItem, Task, Transaction } from '../types';
import { categorize } from './shopping.ts';

/** Was die Werkzeuge vom Datenblock brauchen – alles andere bleibt unangetastet */
export interface ToolData {
  tasks?: Task[];
  events?: CalEvent[];
  shopping?: ShoppingItem[];
  transactions?: Transaction[];
  notes?: Note[];
  habits?: Habit[];
  habitLogs?: HabitLog[];
  courses?: Course[];
  [key: string]: unknown;
}

export interface ToolResult {
  /** Geänderter Datenblock, `null` = nur gelesen */
  data: ToolData | null;
  text: string;
}

/** Fehler in der Eingabe: geht als Werkzeug-Fehler an Claude zurück (Claude kann es neu versuchen) */
export class ToolInputError extends Error {}

/** Gleich halten mit MONEY_CATEGORIES in lib/braindump.ts */
export const MONEY_CATEGORIES = ['Lebensmittel', 'Essen', 'Miete', 'Mobilität', 'Freizeit', 'Studium', 'Abos', 'Kleidung', 'Gesundheit', 'Sparen', 'Gehalt', 'BAföG', 'Sonstiges'];

const ZONE = 'Europe/Berlin';
const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

/* ---------- Datum (in Antons Zeitzone, der Server läuft in UTC) ---------- */

export function localNow(now: Date): { day: DateStr; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function plusDays(day: DateStr, n: number): DateStr {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

function weekday(day: DateStr): string {
  const [y, m, d] = day.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function isDay(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/* ---------- Eingaben lesen ---------- */

type Args = Record<string, unknown>;

function str(args: Args, key: string, max = 500): string {
  const v = args[key];
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new ToolInputError(`„${key}“ muss Text sein.`);
  return v.trim().slice(0, max);
}

function need(args: Args, key: string, max = 500): string {
  const v = str(args, key, max);
  if (!v) throw new ToolInputError(`„${key}“ fehlt.`);
  return v;
}

function day(args: Args, key: string): DateStr | null {
  const v = str(args, key, 10);
  if (!v) return null;
  if (!isDay(v)) throw new ToolInputError(`„${key}“ muss ein Datum im Format JJJJ-MM-TT sein.`);
  return v;
}

function time(args: Args, key: string): string {
  const v = str(args, key, 5);
  if (!v) return '';
  const m = /^(\d{1,2}):(\d{2})$/.exec(v);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new ToolInputError(`„${key}“ muss eine Uhrzeit HH:MM sein.`);
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function num(args: Args, key: string): number | null {
  const v = args[key];
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ToolInputError(`„${key}“ muss eine Zahl sein.`);
  return n;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ß]+/g, ' ').trim();

/** Eintrag per Name finden: genau, sonst eindeutiger Anfang/Teil */
function byName<T>(list: T[], name: string, get: (t: T) => string[]): T | null {
  const n = norm(name);
  if (!n) return null;
  const exact = list.filter((t) => get(t).some((s) => norm(s) === n));
  if (exact.length) return exact[0];
  const part = list.filter((t) => get(t).some((s) => norm(s).includes(n) || (norm(s) && n.includes(norm(s)))));
  return part.length === 1 ? part[0] : null;
}

function euro(n: number): string {
  return n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

function when(d: DateStr | null, t: string, today: DateStr): string {
  if (!d) return t ? `um ${t}` : 'ohne Datum';
  const label = d === today ? 'heute' : d === plusDays(today, 1) ? 'morgen' : `${weekday(d)}, ${d}`;
  return t ? `${label} um ${t}` : label;
}

/* ---------- Werkzeuge ---------- */

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean | string>;
}

const S = (description: string) => ({ type: 'string', description });
const DATE = S('Datum JJJJ-MM-TT (aus „morgen“, „Freitag“ usw. ausgerechnet, Zeitzone Europe/Berlin)');
const TIME = S('Uhrzeit HH:MM (24 Stunden)');

const write = (title: string) => ({ title, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });

export const TOOLS: ToolDef[] = [
  {
    name: 'daywerk_ueberblick',
    title: 'Überblick',
    description:
      'Liest das heutige Datum (Europe/Berlin) und die Namen, die die anderen Werkzeuge brauchen: Gewohnheiten, Kurse, Geld-Kategorien, offene Aufgaben, Termine der nächsten 7 Tage und die Einkaufsliste. Nur aufrufen, wenn du einen Namen oder das Datum nicht sicher weißt.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'Überblick', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'aufgabe_anlegen',
    title: 'Aufgabe anlegen',
    description: 'Legt eine Aufgabe (To-do) an. Auch für „Erinner mich …“: dann `erinnern` true und Datum mit Uhrzeit setzen.',
    inputSchema: {
      type: 'object',
      required: ['titel'],
      additionalProperties: false,
      properties: {
        titel: S('Kurz, wie man es in eine Liste schreibt, z. B. „Mathe-Blatt abgeben“'),
        datum: DATE,
        uhrzeit: TIME,
        erinnern: { type: 'boolean', description: 'Zur Uhrzeit mit einer Mitteilung erinnern' },
        wichtig: { type: 'boolean', description: 'Hohe Priorität' },
        abends: { type: 'boolean', description: 'Für heute Abend' },
        kurs: S('Name eines Kurses aus dem Überblick, falls es ums Studium geht'),
        notiz: S('Weitere Details'),
      },
    },
    annotations: write('Aufgabe anlegen'),
  },
  {
    name: 'aufgabe_erledigen',
    title: 'Aufgabe abhaken',
    description: 'Hakt eine offene Aufgabe ab („Mathe-Blatt hab ich abgegeben“). Findet sie über den Titel.',
    inputSchema: { type: 'object', required: ['titel'], additionalProperties: false, properties: { titel: S('Titel oder eindeutiger Teil davon') } },
    annotations: { ...write('Aufgabe abhaken'), idempotentHint: true },
  },
  {
    name: 'termin_anlegen',
    title: 'Termin eintragen',
    description: 'Trägt einen Termin in den Daywerk-Kalender ein. Ohne Uhrzeit ganztägig.',
    inputSchema: {
      type: 'object',
      required: ['titel', 'datum'],
      additionalProperties: false,
      properties: {
        titel: S('z. B. „Zahnarzt“, „Kino mit Lea“'),
        datum: DATE,
        beginn: TIME,
        ende: S('Endzeit HH:MM; ohne Angabe eine Stunde nach Beginn'),
        bis_datum: S('Letzter Tag bei mehrtägigen Terminen, JJJJ-MM-TT'),
        ort: S('Ort oder Adresse'),
        notiz: S('Weitere Details'),
        wiederholung: { type: 'string', enum: ['taeglich', 'woechentlich', 'zweiwoechentlich', 'monatlich', 'jaehrlich'] },
        erinnerung_minuten: { type: 'number', description: 'So viele Minuten vorher erinnern' },
        wichtig: { type: 'boolean' },
      },
    },
    annotations: write('Termin eintragen'),
  },
  {
    name: 'einkauf_hinzufuegen',
    title: 'Auf die Einkaufsliste',
    description: 'Setzt einen oder mehrere Artikel auf die Einkaufsliste (jeden Artikel einzeln).',
    inputSchema: {
      type: 'object',
      required: ['artikel'],
      additionalProperties: false,
      properties: {
        artikel: {
          type: 'array',
          minItems: 1,
          items: { type: 'object', required: ['name'], additionalProperties: false, properties: { name: S('z. B. „Milch“'), menge: S('z. B. „2“, „500 g“') } },
        },
      },
    },
    annotations: write('Auf die Einkaufsliste'),
  },
  {
    name: 'geld_eintragen',
    title: 'Ausgabe oder Einnahme buchen',
    description: `Bucht eine Ausgabe oder Einnahme in den Finanzen. Kategorie genau eine von: ${MONEY_CATEGORIES.join(', ')}.`,
    inputSchema: {
      type: 'object',
      required: ['art', 'betrag', 'beschreibung'],
      additionalProperties: false,
      properties: {
        art: { type: 'string', enum: ['ausgabe', 'einnahme'] },
        betrag: { type: 'number', description: 'Euro, positiv' },
        beschreibung: S('z. B. „Mensa“, „Tanken“'),
        kategorie: { type: 'string', enum: MONEY_CATEGORIES },
        datum: S('JJJJ-MM-TT, ohne Angabe heute'),
      },
    },
    annotations: write('Geld buchen'),
  },
  {
    name: 'notiz_anlegen',
    title: 'Notiz anlegen',
    description: 'Legt eine Notiz an (Gedanke, Idee, Info zum Merken).',
    inputSchema: { type: 'object', required: ['text'], additionalProperties: false, properties: { titel: S('Kurzer Titel'), text: S('Der ganze Inhalt') } },
    annotations: write('Notiz anlegen'),
  },
  {
    name: 'gewohnheit_eintragen',
    title: 'Gewohnheit abhaken',
    description: 'Hakt eine Gewohnheit für einen Tag ab oder trägt bei Mengen-Gewohnheiten (z. B. Wasser in Litern) eine Menge ein. Name genau wie im Überblick.',
    inputSchema: {
      type: 'object',
      required: ['gewohnheit'],
      additionalProperties: false,
      properties: { gewohnheit: S('Name der Gewohnheit'), menge: { type: 'number', description: 'Menge in der Einheit der Gewohnheit, z. B. 0.5' }, datum: S('JJJJ-MM-TT, ohne Angabe heute') },
    },
    annotations: write('Gewohnheit abhaken'),
  },
];

/** Hinweise für Claude beim Verbinden (MCP `instructions`) */
export const INSTRUCTIONS = `Daywerk ist Antons persönlicher Organizer (Aufgaben, Kalender, Einkauf, Finanzen, Notizen, Gewohnheiten).
Wenn Anton etwas eintragen, aufschreiben, merken, kaufen, buchen oder abhaken will – oder einfach eine Sache nennt, die in seinen Alltag gehört („morgen 10 Uhr Zahnarzt“, „Milch und Eier“, „12 € Mensa“) –, trag es sofort mit diesen Werkzeugen in Daywerk ein, ohne nachzufragen. Mehrere Dinge in einem Satz: jedes einzeln eintragen.
Rechne „heute“, „morgen“, „Freitag“ selbst in ein Datum um (Zeitzone Europe/Berlin); wenn du das Datum nicht sicher weißt oder einen Namen (Gewohnheit, Kurs) brauchst, ruf zuerst daywerk_ueberblick auf.
Antworte danach in einem kurzen Satz auf Deutsch, was eingetragen wurde. Frag nur nach, wenn wirklich etwas Wichtiges fehlt (z. B. der Tag eines Termins).`;

const list = <T>(d: ToolData, key: string): T[] => (Array.isArray(d[key]) ? (d[key] as T[]) : []);

export function runTool(name: string, rawArgs: unknown, data: ToolData, now: Date, newId: () => string): ToolResult {
  const args: Args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Args) : {};
  const { day: today, time: nowTime } = localNow(now);
  const with_ = <K extends string>(key: K, items: unknown[]): ToolData => ({ ...data, [key]: items });

  switch (name) {
    case 'daywerk_ueberblick':
      return { data: null, text: overview(data, today, nowTime) };

    case 'aufgabe_anlegen': {
      const title = need(args, 'titel', 200);
      const due = day(args, 'datum');
      const dueTime = time(args, 'uhrzeit');
      const remind = args.erinnern === true && !!dueTime;
      const course = str(args, 'kurs') ? byName(list<Course>(data, 'courses'), str(args, 'kurs'), (c) => [c.name, c.code]) : null;
      const note = str(args, 'notiz', 2000);
      const task: Task = {
        id: newId(), title, courseId: course?.id ?? null, kind: 'Aufgabe', status: 'offen', priority: args.wichtig === true ? 'hoch' : 'mittel',
        due: due ?? (dueTime ? today : null),
        ...(dueTime ? { dueTime } : {}), ...(remind ? { remind: true } : {}), ...(note ? { note } : {}),
        ...(args.abends === true ? { evening: true, due: due ?? today } : {}),
      };
      const extra = [course ? `Kurs ${course.name}` : '', remind ? 'mit Erinnerung' : ''].filter(Boolean).join(', ');
      return { data: with_('tasks', [...list<Task>(data, 'tasks'), task]), text: `Aufgabe „${title}“ angelegt (${when(task.due, dueTime, today)}${extra ? ', ' + extra : ''}).` };
    }

    case 'aufgabe_erledigen': {
      const title = need(args, 'titel', 200);
      const tasks = list<Task>(data, 'tasks');
      const open = tasks.filter((t) => t.status !== 'erledigt');
      const hit = byName(open, title, (t) => [t.title]);
      if (!hit) {
        const similar = open.filter((t) => norm(t.title).split(' ').some((w) => w.length > 3 && norm(title).includes(w))).slice(0, 5);
        throw new ToolInputError(`Keine eindeutige offene Aufgabe „${title}“ gefunden.${similar.length ? ' Ähnlich: ' + similar.map((t) => `„${t.title}“`).join(', ') : ''}`);
      }
      if (hit.repeat) throw new ToolInputError(`„${hit.title}“ wiederholt sich – bitte in der App abhaken, damit die nächste Runde entsteht.`);
      const next = tasks.map((t) => (t.id === hit.id ? { ...t, status: 'erledigt' as const, completedAt: today } : t));
      return { data: with_('tasks', next), text: `„${hit.title}“ abgehakt.` };
    }

    case 'termin_anlegen': {
      const title = need(args, 'titel', 200);
      const start = day(args, 'datum');
      if (!start) throw new ToolInputError('„datum“ fehlt.');
      const startTime = time(args, 'beginn');
      let endTime = time(args, 'ende');
      if (startTime && !endTime) {
        const [h, m] = startTime.split(':').map(Number);
        endTime = h >= 23 ? '23:59' : `${String(h + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      }
      if (!startTime) endTime = '';
      const until = day(args, 'bis_datum');
      const freq = str(args, 'wiederholung');
      if (freq && !['taeglich', 'woechentlich', 'zweiwoechentlich', 'monatlich', 'jaehrlich'].includes(freq)) throw new ToolInputError('Unbekannte Wiederholung.');
      const remind = num(args, 'erinnerung_minuten');
      const location = str(args, 'ort', 200);
      const event: CalEvent = {
        id: newId(), title, note: str(args, 'notiz', 2000), start, end: until && until > start ? until : null, startTime, endTime,
        priority: args.wichtig === true ? 'hoch' : 'mittel', repeat: freq ? { freq: freq as NonNullable<CalEvent['repeat']>['freq'], until: null } : null,
        color: null, ...(location ? { location } : {}), ...(remind !== null && remind >= 0 ? { remind: Math.round(remind) } : {}),
      };
      const span = startTime ? `${when(start, '', today)}, ${startTime}–${endTime}` : `${when(start, '', today)}, ganztägig`;
      return { data: with_('events', [...list<CalEvent>(data, 'events'), event]), text: `Termin „${title}“ eingetragen (${span}${location ? ', ' + location : ''}${freq ? ', ' + freq : ''}).` };
    }

    case 'einkauf_hinzufuegen': {
      const raw = Array.isArray(args.artikel) ? args.artikel.slice(0, 50) : [];
      const items: ShoppingItem[] = [];
      const shopping = list<ShoppingItem>(data, 'shopping');
      const skipped: string[] = [];
      for (const a of raw) {
        const entry = a && typeof a === 'object' ? (a as Args) : { name: a };
        const name = str(entry, 'name', 100);
        if (!name) continue;
        // Steht schon offen auf der Liste: nicht doppelt
        if (shopping.some((s) => !s.done && norm(s.name) === norm(name)) || items.some((s) => norm(s.name) === norm(name))) {
          skipped.push(name);
          continue;
        }
        items.push({ id: newId(), name, amount: str(entry, 'menge', 40), aisle: categorize(name), done: false, added: today });
      }
      if (!items.length && !skipped.length) throw new ToolInputError('„artikel“ ist leer.');
      const text = [items.length ? `Auf der Einkaufsliste: ${items.map((i) => (i.amount ? `${i.amount} ${i.name}` : i.name)).join(', ')}.` : '', skipped.length ? `Stand schon drauf: ${skipped.join(', ')}.` : '']
        .filter(Boolean)
        .join(' ');
      return { data: items.length ? with_('shopping', [...shopping, ...items]) : null, text };
    }

    case 'geld_eintragen': {
      const art = need(args, 'art');
      if (art !== 'ausgabe' && art !== 'einnahme') throw new ToolInputError('„art“ muss „ausgabe“ oder „einnahme“ sein.');
      const amount = num(args, 'betrag');
      if (amount === null || amount === 0) throw new ToolInputError('„betrag“ fehlt.');
      const description = need(args, 'beschreibung', 200);
      const wanted = str(args, 'kategorie');
      const category = MONEY_CATEGORIES.find((c) => norm(c) === norm(wanted)) ?? 'Sonstiges';
      const date = day(args, 'datum') ?? today;
      const tx: Transaction = {
        id: newId(), type: art === 'einnahme' ? 'Einnahme' : 'Ausgabe', description, amount: Math.round(Math.abs(amount) * 100) / 100, category, account: 'Girokonto', date,
      };
      return { data: with_('transactions', [...list<Transaction>(data, 'transactions'), tx]), text: `${tx.type} gebucht: ${description}, ${euro(tx.amount)} (${category}, ${when(date, '', today)}).` };
    }

    case 'notiz_anlegen': {
      const content = need(args, 'text', 20000);
      const title = str(args, 'titel', 120) || content.split('\n')[0].slice(0, 60);
      const note: Note = { id: newId(), title, courseId: null, content, updated: now.toISOString() };
      return { data: with_('notes', [...list<Note>(data, 'notes'), note]), text: `Notiz „${title}“ angelegt.` };
    }

    case 'gewohnheit_eintragen': {
      const wanted = need(args, 'gewohnheit', 100);
      const habits = list<Habit>(data, 'habits');
      const habit = byName(habits, wanted, (h) => [h.name]);
      if (!habit) throw new ToolInputError(`Keine Gewohnheit „${wanted}“. Vorhanden: ${habits.map((h) => h.name).join(', ') || 'keine'}.`);
      const date = day(args, 'datum') ?? today;
      if (date > today) throw new ToolInputError('Gewohnheiten lassen sich nicht im Voraus abhaken.');
      const logs = list<HabitLog>(data, 'habitLogs');
      const log = logs.find((l) => l.habitId === habit.id && l.date === date);
      if (!habit.target) {
        if (log) return { data: null, text: `„${habit.name}“ war ${when(date, '', today)} schon abgehakt.` };
        return { data: with_('habitLogs', [...logs, { id: newId(), habitId: habit.id, date }]), text: `„${habit.name}“ für ${when(date, '', today)} abgehakt.` };
      }
      const steps = (habit.steps ?? []).filter((n) => Number.isFinite(n) && n > 0);
      const amount = num(args, 'menge') ?? steps[0] ?? (habit.step && habit.step > 0 ? habit.step : 1);
      if (amount <= 0) throw new ToolInputError('„menge“ muss positiv sein.');
      const total = Math.round(((log?.amount ?? 0) + amount) * 1000) / 1000;
      const next = log ? logs.map((l) => (l.id === log.id ? { ...l, amount: total } : l)) : [...logs, { id: newId(), habitId: habit.id, date, amount: total }];
      const unit = habit.unit ? ` ${habit.unit}` : '';
      const fmt = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 3 });
      return { data: with_('habitLogs', next), text: `„${habit.name}“: +${fmt(amount)}${unit}, ${when(date, '', today)} jetzt ${fmt(total)} von ${fmt(habit.target)}${unit}.` };
    }

    default:
      throw new ToolInputError(`Unbekanntes Werkzeug „${name}“.`);
  }
}

function overview(data: ToolData, today: DateStr, nowTime: string): string {
  const week = plusDays(today, 7);
  const lines: string[] = [`Heute: ${weekday(today)}, ${today}, ${nowTime} Uhr (Europe/Berlin).`];

  const habits = list<Habit>(data, 'habits');
  lines.push(`Gewohnheiten: ${habits.map((h) => (h.target ? `${h.name} (Ziel ${h.target}${h.unit ? ' ' + h.unit : ''})` : h.name)).join('; ') || 'keine'}.`);
  const courses = list<Course>(data, 'courses');
  if (courses.length) lines.push(`Kurse: ${courses.map((c) => c.name).join('; ')}.`);
  lines.push(`Geld-Kategorien: ${MONEY_CATEGORIES.join(', ')}.`);

  const open = list<Task>(data, 'tasks')
    .filter((t) => t.status !== 'erledigt' && !t.someday && (!t.due || t.due <= week))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'))
    .slice(0, 25);
  lines.push(open.length ? `Offene Aufgaben:\n${open.map((t) => `- ${t.title} (${t.due ? when(t.due, t.dueTime ?? '', today) + (t.due < today ? ', überfällig' : '') : 'ohne Datum'})`).join('\n')}` : 'Keine offenen Aufgaben.');

  const events = list<CalEvent>(data, 'events')
    .filter((e) => !e.repeat && (e.end ?? e.start) >= today && e.start <= week)
    .sort((a, b) => (a.start + a.startTime).localeCompare(b.start + b.startTime))
    .slice(0, 25);
  lines.push(events.length ? `Termine bis ${week} (ohne Serientermine):\n${events.map((e) => `- ${e.title} (${when(e.start, e.startTime, today)})`).join('\n')}` : 'Keine einzelnen Termine in den nächsten 7 Tagen.');

  const shopping = list<ShoppingItem>(data, 'shopping').filter((s) => !s.done);
  lines.push(`Einkaufsliste: ${shopping.map((s) => (s.amount ? `${s.amount} ${s.name}` : s.name)).join(', ') || 'leer'}.`);
  return lines.join('\n');
}
