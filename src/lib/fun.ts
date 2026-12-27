import type { DateStr, HealthDay, Task, Transaction, WakeLog, Workout } from '../types';
import { addDays } from './dates';
import { times } from './headline';
import { volume } from './training';
import { monthKey } from './life';
import { onDay, type CalendarEntry } from './calendar';
import { MONEY_THINGS, type MoneyThing } from './smoking';

/* ---------- Gemeinsamer Maßstab ---------- */

/** Vergleichsgröße, z. B. „ein Elefant“ mit 6000 kg */
export interface Yardstick {
  key: string;
  label: string;
  value: number;
}

export interface Measured {
  value: number;
  /** Größte Vergleichsgröße, die schon erreicht ist */
  passed: Yardstick | null;
  /** So oft passt `passed` hinein */
  times: number;
  /** Nächste Vergleichsgröße */
  next: Yardstick | null;
  /** Weg bis `next` (0–1) */
  share: number;
}

/** Ordnet einen Wert auf einer Leiter von Vergleichsgrößen ein */
export function measure(value: number, list: Yardstick[]): Measured {
  const sorted = [...list].sort((a, b) => a.value - b.value);
  const passed = [...sorted].reverse().find((y) => value >= y.value) ?? null;
  const next = sorted.find((y) => value < y.value) ?? null;
  return { value, passed, times: passed ? value / passed.value : 0, next, share: next ? Math.max(0, value / next.value) : 1 };
}

/** „2 Elefanten“ bzw. „1,4 Elefanten“ – ganze Zahlen ab 10 ohne Komma */
const roundTimes = (n: number) => (n >= 10 ? Math.floor(n) : Math.floor(n * 10) / 10);
export const timesLabel = (n: number): string => roundTimes(n).toLocaleString('de-DE', { maximumFractionDigits: 1 });
/** „dreimal“, „2,5-mal“ */
export const howOften = (n: number): string => times(roundTimes(n));

/* ---------- Training: Was du gestemmt hast ---------- */

/** Gewichte zum Vergleich (kg) */
export const WEIGHTS: Yardstick[] = [
  { key: 'kuehlschrank', label: 'Kühlschrank', value: 70 },
  { key: 'fluegel', label: 'Konzertflügel', value: 480 },
  { key: 'auto', label: 'VW Golf', value: 1300 },
  { key: 'elefant', label: 'Elefant', value: 6000 },
  { key: 'tram', label: 'Straßenbahn', value: 40000 },
  { key: 'wal', label: 'Blauwal', value: 150000 },
];
export const WEIGHT_PLURAL: Record<string, string> = {
  kuehlschrank: 'Kühlschränke', fluegel: 'Konzertflügel', auto: 'VW Golfs', elefant: 'Elefanten', tram: 'Straßenbahnen', wal: 'Blauwale',
};

export interface Lifted {
  /** Bewegte Last (Gewicht × Wiederholungen) in kg */
  kg: number;
  /** Wiederholungen ohne Gewicht (Körpertraining) */
  bodyReps: number;
  sets: number;
}

/** Bewegte Last aller erledigten Trainings von `from` bis `to` */
export function liftedBetween(workouts: Workout[], from: DateStr, to: DateStr): Lifted {
  let kg = 0;
  let bodyReps = 0;
  let sets = 0;
  for (const w of workouts) {
    if (!w.done || w.date < from || w.date > to) continue;
    for (const e of w.exercises ?? []) {
      kg += volume(e.sets);
      for (const s of e.sets) {
        if (s.reps > 0) sets++;
        if (s.reps > 0 && !(s.weight > 0)) bodyReps += s.reps;
      }
    }
  }
  return { kg, bodyReps, sets };
}

/** Spruch zur bewegten Last */
export function liftLine(m: Measured): string {
  if (m.value <= 0) return 'Die Hanteln warten noch. Geduldig, aber sie warten.';
  if (!m.passed) return 'Ein Anfang. Der Kühlschrank zittert schon ein bisschen.';
  switch (m.passed.key) {
    case 'kuehlschrank': return 'Kühlschrank gestemmt. Hoffentlich war Pudding drin.';
    case 'fluegel': return 'Ein ganzer Konzertflügel. Spielen musst du ihn aber nicht.';
    case 'auto': return 'Du hättest dein Auto aus der Parklücke tragen können.';
    case 'elefant': return 'Die Elefanten wussten nicht, wie ihnen geschieht.';
    case 'tram': return 'Straßenbahn-Niveau. Bitte nicht an der Haltestelle ausprobieren.';
    default: return 'Ein Blauwal. Mehr gibt die Natur nicht her.';
  }
}

/** Treppen-Stockwerke für Körpertraining: grob 1 Stockwerk je 15 Wiederholungen */
export const REPS_PER_FLOOR = 15;

/* ---------- Gewohnheiten: Garten ---------- */

export type PlantStage = 'welk' | 'samen' | 'keim' | 'busch' | 'blume' | 'baum';

/** Pflanze zur Serie; `hadBefore` = es gab schon mal einen Eintrag (sonst ist es ein Samen) */
export function plantStage(streak: number, hadBefore: boolean): PlantStage {
  if (streak <= 0) return hadBefore ? 'welk' : 'samen';
  if (streak < 3) return 'keim';
  if (streak < 14) return 'busch';
  if (streak < 30) return 'blume';
  return 'baum';
}

export const PLANT_LABELS: Record<PlantStage, string> = {
  welk: 'lässt den Kopf hängen', samen: 'noch ein Samen', keim: 'ein Keimling', busch: 'ein Busch', blume: 'eine Sonnenblume', baum: 'ein Baum',
};

/** Spruch für den ganzen Garten */
export function gardenLine(stages: { name: string; stage: PlantStage }[]): string {
  if (!stages.length) return 'Noch kein Beet angelegt. Leg eine Gewohnheit an und säe los.';
  const order: PlantStage[] = ['baum', 'blume', 'busch', 'keim', 'samen', 'welk'];
  const best = [...stages].sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage))[0];
  const wilted = stages.find((s) => s.stage === 'welk');
  if (wilted && best.stage !== 'welk') {
    return `„${best.name}“ ist ${PLANT_LABELS[best.stage]}. „${wilted.name}“ … sagen wir, ein Kaktus mit Durst.`;
  }
  if (wilted) return 'Alles ein bisschen schlapp hier. Ein Haken heute, und es geht wieder bergauf.';
  if (best.stage === 'baum') return `„${best.name}“ ist schon ein Baum. Da könnte man eine Hängematte aufhängen.`;
  if (best.stage === 'blume') return `„${best.name}“ blüht. Die Bienen haben schon angefragt.`;
  return 'Alles grün. Weiter gießen!';
}

/* ---------- Finanzen: Sparschwein und Döner-Kurs ---------- */

export type PigMood = 'leer' | 'traurig' | 'ok' | 'dick';

export interface MonthMoney {
  income: number;
  expenses: number;
  /** Einnahmen minus Ausgaben (Spartopf-Buchungen zählen nicht als Ausgabe) */
  net: number;
  mood: PigMood;
  /** Größte frei wählbare Ausgaben-Kategorie (ohne Daueraufträge und Spartöpfe) */
  top: { category: string; amount: number } | null;
}

/** Feste Kosten taugen nicht für den Döner-Vergleich */
const FIXED_CATEGORIES = new Set(['miete', 'wohnen', 'nebenkosten', 'strom', 'versicherung', 'versicherungen', 'internet', 'handy', 'abos', 'sparen', 'steuern']);

export function monthMoney(txs: Transaction[], key: string): MonthMoney {
  const inMonth = txs.filter((t) => monthKey(t.date) === key && !t.potId);
  const income = inMonth.filter((t) => t.type === 'Einnahme').reduce((s, t) => s + t.amount, 0);
  const expenses = inMonth.filter((t) => t.type === 'Ausgabe').reduce((s, t) => s + t.amount, 0);
  const net = income - expenses;
  const byCat = new Map<string, number>();
  for (const t of inMonth) {
    if (t.type !== 'Ausgabe' || t.id.startsWith('rec-') || FIXED_CATEGORIES.has(t.category.trim().toLowerCase())) continue;
    byCat.set(t.category, (byCat.get(t.category) ?? 0) + t.amount);
  }
  const best = [...byCat].sort((a, b) => b[1] - a[1])[0];
  const mood: PigMood = income === 0 && expenses === 0 ? 'ok' : net < 0 ? (income === 0 ? 'leer' : 'traurig') : income > 0 && net / income >= 0.2 ? 'dick' : 'ok';
  return { income, expenses, net, mood, top: best ? { category: best[0], amount: best[1] } : null };
}

export function pigLine(m: MonthMoney): string {
  if (m.income === 0 && m.expenses === 0) return 'Das Schweinchen wartet auf die erste Buchung des Monats.';
  switch (m.mood) {
    case 'dick': return 'Schweinchen hat zugenommen und ist stolz drauf.';
    case 'ok': return m.net > 0 ? 'Ein bisschen was ist hängen geblieben. Das Schwein nickt anerkennend.' : 'Plus minus null. Das Schwein bleibt auf Diät.';
    case 'traurig': return 'Mehr raus als rein. Das Schwein schaut traurig in seinen Bauch.';
    default: return 'Noch keine Einnahme diesen Monat. Das Schwein hört nur sein Echo.';
  }
}

/** Was es sonst gewesen wäre (nur Sachen, die mindestens einmal drin sind) */
export function insteadOf(amount: number): { thing: MoneyThing; count: number }[] {
  return MONEY_THINGS.map((thing) => ({ thing, count: Math.floor(amount / thing.price) })).filter((x) => x.count > 0);
}

/* ---------- Fokus: Kerze und Filmvergleich ---------- */

/** Laufzeiten zum Vergleich (Minuten) */
export const FILMS: Yardstick[] = [
  { key: 'folge', label: 'eine Folge Sitcom', value: 22 },
  { key: 'serie', label: 'eine Serienfolge', value: 50 },
  { key: 'film', label: 'ein Spielfilm', value: 100 },
  { key: 'titanic', label: '„Titanic“', value: 194 },
  { key: 'hdr', label: 'die „Herr der Ringe“-Trilogie (Kinofassung)', value: 558 },
  { key: 'hp', label: 'alle acht „Harry Potter“-Filme', value: 1179 },
];

export function filmLine(minutes: number): string {
  if (minutes <= 0) return 'Noch keine Fokus-Zeit. Popcorn bleibt heute zu.';
  const m = measure(minutes, FILMS);
  if (!m.passed) return `Fast ${FILMS[0].label}. Nur ohne Lacher vom Band.`;
  if (m.times >= 2) return `Das ist ${howOften(m.times)} ${m.passed.label}, nur produktiver.`;
  return `Reicht für ${m.passed.label}. Abspann inklusive.`;
}

/** Wie weit die Kerze heruntergebrannt ist (0 = neu, 1 = aus) */
export function candleBurn(progress: number): number {
  return Math.min(1, Math.max(0, progress));
}

/* ---------- Wecker: Schlummer-Konto ---------- */

export interface SnoozeBank {
  /** Minuten zwischen Klingeln und Ausschalten im Zeitraum */
  minutes: number;
  presses: number;
  mornings: number;
  /** Längste Folge von Morgen ohne Schlummern (insgesamt) */
  best: number;
  /** Aktuelle Folge ohne Schlummern */
  current: number;
}

/** Schlummer-Bilanz für alle Aufsteh-Einträge ab `from` (ein Eintrag je Tag, der erste zählt) */
export function snoozeBank(logs: WakeLog[], from: DateStr): SnoozeBank {
  const byDay = new Map<DateStr, WakeLog>();
  for (const l of [...logs].sort((a, b) => a.offAt - b.offAt)) if (!byDay.has(l.date)) byDay.set(l.date, l);
  const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  let minutes = 0;
  let presses = 0;
  let mornings = 0;
  for (const l of days) {
    if (l.date < from) continue;
    mornings++;
    presses += l.snoozes;
    minutes += Math.max(0, Math.round((l.offAt - l.ringAt) / 60_000));
  }
  let best = 0;
  let run = 0;
  for (const l of days) {
    run = l.snoozes === 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { minutes, presses, mornings, best, current: run };
}

export type SleeperMood = 'wach' | 'muede' | 'tief';

export function sleeperMood(b: SnoozeBank): SleeperMood {
  if (!b.mornings) return 'muede';
  const per = b.presses / b.mornings;
  return per < 0.3 ? 'wach' : per < 1.5 ? 'muede' : 'tief';
}

export function snoozeLine(b: SnoozeBank): string {
  if (!b.mornings) return 'Noch kein Morgen gezählt. Das Kissen ist gespannt.';
  if (b.presses === 0) return 'Kein einziges Mal geschlummert. Der Wecker fühlt sich ernst genommen.';
  const m = measure(b.minutes, FILMS);
  const film = m.passed ? (m.times >= 2 ? `${howOften(m.times)} ${m.passed.label}` : m.passed.label) : null;
  const mood = sleeperMood(b);
  const tail = mood === 'tief' ? 'Der Wecker hat aufgegeben, dich zu überzeugen.' : mood === 'muede' ? 'Das Kissen sagt danke.' : 'Fast schon ein Frühaufsteher.';
  return film ? `Das ist ${film}, und zwar im Halbschlaf. ${tail}` : tail;
}

/* ---------- Kalender: Wochen-Tetris ---------- */

export interface DayLoad {
  date: DateStr;
  /** Belegte Minuten (ganztägige Termine zählen als eine Stunde) */
  minutes: number;
  blocks: { key: string; minutes: number; color?: string }[];
}

type LoadEntry = Pick<CalendarEntry, 'key' | 'start' | 'end' | 'time' | 'endTime' | 'recur' | 'kind' | 'color' | 'done'>;

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Belegung je Tag; Aufgaben und Geburtstage zählen nicht als Termin */
export function weekLoad(entries: LoadEntry[], days: DateStr[]): DayLoad[] {
  return days.map((date) => {
    const blocks = entries
      .filter((e) => e.kind !== 'task' && e.kind !== 'birthday' && e.kind !== 'study' && onDay(e as CalendarEntry, date))
      .map((e) => {
        let minutes = 60;
        if (e.time) {
          const end = e.endTime ? toMin(e.endTime) : toMin(e.time) + 60;
          minutes = Math.max(15, Math.min(12 * 60, end - toMin(e.time)));
        }
        return { key: e.key, minutes, color: e.color };
      });
    return { date, minutes: blocks.reduce((s, b) => s + b.minutes, 0), blocks };
  });
}

/** Wach-Stunden pro Tag, die als „frei“ zählen können */
export const AWAKE_HOURS = 14;

export interface WeekVerdict {
  busiest: DayLoad | null;
  freest: DayLoad | null;
  freeHours: number;
}

export function weekVerdict(load: DayLoad[]): WeekVerdict {
  const busiest = load.reduce<DayLoad | null>((a, d) => (d.minutes > 0 && (!a || d.minutes > a.minutes) ? d : a), null);
  const freest = load.reduce<DayLoad | null>((a, d) => (!a || d.minutes < a.minutes ? d : a), null);
  const freeHours = Math.max(0, Math.round(load.reduce((s, d) => s + Math.max(0, AWAKE_HOURS * 60 - d.minutes), 0) / 60));
  return { busiest, freest: busiest && freest && freest.date === busiest.date ? null : freest, freeHours };
}

export function busyLine(day: DayLoad): string {
  const h = day.minutes / 60;
  if (h >= 8) return 'randvoll, voller als die S-Bahn um acht.';
  if (h >= 5) return 'ganz schön gut gefüllt. Snacks einpacken.';
  if (h >= 2) return 'der vollste Tag, aber noch entspannt.';
  return 'der „vollste“ Tag. Wir reden von einem Termin.';
}

export function freeLine(day: DayLoad): string {
  return day.minutes === 0 ? 'komplett leer. Gönn dir.' : 'fast frei. Da passt noch ein Mittagsschlaf rein.';
}

/** Spaziergänge à zwei Stunden in den freien Stunden */
export const WALK_HOURS = 2;

/* ---------- Aufgaben: Erledigt-Turm ---------- */

/** Jede erledigte Aufgabe ist ein Bauklötzchen mit dieser Höhe (m) */
export const BLOCK_M = 0.03;

export const HEIGHTS: Yardstick[] = [
  { key: 'dackel', label: 'ein Dackel', value: 0.25 },
  { key: 'zwerg', label: 'ein Gartenzwerg', value: 0.4 },
  { key: 'kind', label: 'ein Kindergartenkind', value: 1.1 },
  { key: 'kuehlschrank', label: 'ein Kühlschrank', value: 1.8 },
  { key: 'giraffe', label: 'eine Giraffe', value: 5.5 },
  { key: 'haus', label: 'ein Einfamilienhaus', value: 10 },
  { key: 'baum', label: 'eine alte Eiche', value: 30 },
  { key: 'dom', label: 'der Kölner Dom', value: 157 },
];

export function doneCount(tasks: Pick<Task, 'status'>[]): number {
  return tasks.filter((t) => t.status === 'erledigt').length;
}

/** Erledigte Aufgaben seit `from` (nach Erledigt-Datum) */
export function doneSince(tasks: Pick<Task, 'status' | 'completedAt'>[], from: DateStr): number {
  return tasks.filter((t) => t.status === 'erledigt' && t.completedAt && t.completedAt >= from).length;
}

export function towerLine(count: number): string {
  if (count === 0) return 'Noch kein Klötzchen. Der Turm wartet auf sein Fundament.';
  const m = measure(count * BLOCK_M, HEIGHTS);
  if (!m.passed) return `${count === 1 ? 'Ein Klötzchen' : `${count} Klötzchen`}. Ein Dackel würde noch drüberspringen.`;
  const next = m.next ? ` Nächstes Ziel: ${m.next.label}.` : ' Höher wird es nicht mehr.';
  return `Gestapelt so hoch wie ${m.passed.label}.${next}`;
}

/* ---------- Schritte und Schlaf ---------- */

/** Schrittlänge in Metern */
export const STEP_M = 0.75;

export const DISTANCES: Yardstick[] = [
  { key: 'halb', label: 'einen Halbmarathon', value: 21.1 },
  { key: 'marathon', label: 'einen Marathon', value: 42.2 },
  { key: 'bodensee', label: 'den Bodensee der Länge nach', value: 63 },
  { key: 'wien-salzburg', label: 'von Wien nach Salzburg', value: 295 },
  { key: 'berlin-muenchen', label: 'von Berlin nach München', value: 585 },
  { key: 'jakobsweg', label: 'den Jakobsweg', value: 800 },
  { key: 'rhein', label: 'den ganzen Rhein', value: 1233 },
];

export const stepsKm = (steps: number) => (steps * STEP_M) / 1000;

export interface Walked {
  weekKm: number;
  yearKm: number;
  weekSleepMin: number;
  sleepNights: number;
}

export function walked(days: HealthDay[], t: DateStr): Walked {
  const weekFrom = addDays(t, -6);
  const yearFrom = `${t.slice(0, 4)}-01-01`;
  let week = 0;
  let year = 0;
  let sleep = 0;
  let nights = 0;
  for (const d of days) {
    if (d.date > t) continue;
    if (d.date >= yearFrom) year += d.steps;
    if (d.date >= weekFrom) {
      week += d.steps;
      if (d.sleepMinutes > 0) {
        sleep += d.sleepMinutes;
        nights++;
      }
    }
  }
  return { weekKm: stepsKm(week), yearKm: stepsKm(year), weekSleepMin: sleep, sleepNights: nights };
}

export function walkLine(km: number): string {
  if (km <= 0) return 'Diese Woche noch keine Schritte. Die Schuhe stehen bereit.';
  const m = measure(km, DISTANCES);
  if (!m.passed) {
    const s = Math.round((km / DISTANCES[0].value) * 100);
    return s >= 50 ? `${s} % von einem Halbmarathon, nur mit mehr Kühlschrank-Pausen.` : `${s} % Halbmarathon. Jeder Schritt zählt, wirklich jeder.`;
  }
  return m.times >= 2 ? `Zu Fuß ${howOften(m.times)} ${m.passed.label}. Die Sohlen melden sich.` : `Zu Fuß schon ${m.passed.label} geschafft. Respekt.`;
}

/** Schäfchen je Stunde Schlaf (zum Zählen) */
export const SHEEP_PER_HOUR = 20;

export function sheepLine(avgMin: number): string {
  if (avgMin <= 0) return 'Keine Schlafdaten. Die Schafe stehen arbeitslos am Zaun.';
  const h = avgMin / 60;
  if (h < 6) return 'Die Schafe sind erschöpft. Heute früher ins Bett?';
  if (h < 7) return 'Ganz okay. Ein, zwei Schafe hätten noch springen dürfen.';
  if (h < 9) return 'Ausgeschlafen. Die Schafe machen Feierabend.';
  return 'Murmeltier-Modus. Die Schafe haben Überstunden.';
}
