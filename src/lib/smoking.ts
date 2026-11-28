import type { Cigarette, DateStr, SmokingSettings } from '../types';
import { addDays, daysBetween, parseDate, toDateStr } from './dates';

/** Standard: Schachtel mit 20 Stück für 9 € (Deutschland 2026), kein Limit */
export const DEFAULT_SMOKING: SmokingSettings = { packPrice: 9, perPack: 20, limit: 0, baseline: 0 };

export function smokingSettings(s?: Partial<SmokingSettings>): SmokingSettings {
  return { ...DEFAULT_SMOKING, ...(s ?? {}) };
}

/** Preis einer Zigarette in € */
export function pricePer(s: SmokingSettings): number {
  return s.perPack > 0 ? s.packPrice / s.perPack : 0;
}

/** Lebenszeit, die eine Zigarette im Schnitt kostet (UCL-Studie 2024: rund 20 Minuten) */
export const LIFE_MINUTES_PER_CIGARETTE = 20;
/** Halbwertszeit von Nikotin im Blut in Stunden (rund 2 h) */
export const NICOTINE_HALF_LIFE_H = 2;

/** Zeitpunkt einer eingetragenen Zigarette */
export const cigaretteTime = (c: Pick<Cigarette, 'date' | 'time'>): Date => {
  const d = parseDate(c.date);
  const [h, m] = (c.time || '12:00').split(':').map(Number);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
};

/** Neue Zigarette „jetzt“ */
export const cigaretteAt = (now: Date): Omit<Cigarette, 'id'> => ({
  date: toDateStr(now),
  time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
});

export const sortCigarettes = (logs: Cigarette[]): Cigarette[] =>
  [...logs].sort((a, b) => (a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date)));

export function countByDay(logs: Cigarette[]): Map<DateStr, number> {
  const m = new Map<DateStr, number>();
  for (const c of logs) m.set(c.date, (m.get(c.date) ?? 0) + 1);
  return m;
}

/** Anzahl je Tag für `days` Tage bis einschließlich `end` */
export function daySeries(logs: Cigarette[], end: DateStr, days: number): { date: DateStr; count: number }[] {
  const m = countByDay(logs);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(end, i - days + 1);
    return { date, count: m.get(date) ?? 0 };
  });
}

/** Summe je Monat für die letzten `months` Monate bis zum Monat von `end` */
export function monthSeries(logs: Cigarette[], end: DateStr, months: number): { month: string; count: number; days: number }[] {
  const [y, m] = end.split('-').map(Number);
  const out = Array.from({ length: months }, (_, i) => {
    const d = new Date(y, m - 1 - (months - 1 - i), 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const days = key === end.slice(0, 7) ? Number(end.slice(8)) : last;
    return { month: key, count: 0, days };
  });
  const idx = new Map(out.map((o, i) => [o.month, i]));
  for (const c of logs) {
    const i = idx.get(c.date.slice(0, 7));
    if (i !== undefined && c.date <= end) out[i].count++;
  }
  return out;
}

const sumBetween = (m: Map<DateStr, number>, from: DateStr, to: DateStr) => {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) n += m.get(d) ?? 0;
  return n;
};

/** Montag der Woche von `t` */
export function weekStart(t: DateStr): DateStr {
  const wd = (parseDate(t).getDay() + 6) % 7;
  return addDays(t, -wd);
}

export interface SmokingStats {
  today: number;
  yesterday: number;
  /** Diese Woche (Mo bis heute) und gleicher Zeitraum der Vorwoche */
  week: number;
  lastWeek: number;
  /** Dieser Monat bis heute */
  month: number;
  /** Schnitt pro Tag der letzten 7 und 30 Tage (ohne heute, der Tag läuft noch) */
  avg7: number;
  avg30: number;
  /** Schnitt der 7 Tage davor, für den Trend */
  prevAvg7: number;
  /** Veränderung avg7 gegenüber prevAvg7 in Prozent (null = kein Vergleich möglich) */
  trend: number | null;
  total: number;
  firstDate: DateStr | null;
  /** Tage seit dem ersten Eintrag (mindestens 1) */
  trackedDays: number;
  costToday: number;
  costWeek: number;
  costMonth: number;
  costTotal: number;
  /** Hochrechnung auf ein Jahr mit dem 30-Tage-Schnitt */
  costYear: number;
  /** Lebenszeit aller eingetragenen Zigaretten in Minuten */
  lifeMinutes: number;
  /** Tage in Folge im Limit (null = kein Limit gesetzt) */
  streak: number | null;
  /** Gespart gegenüber dem früheren Schnitt (null = kein früherer Wert) */
  saved: number | null;
}

export function smokingStats(logs: Cigarette[], t: DateStr, s: SmokingSettings): SmokingStats {
  const m = countByDay(logs);
  const price = pricePer(s);
  const first = logs.reduce<DateStr | null>((a, c) => (a === null || c.date < a ? c.date : a), null);
  const trackedDays = first ? Math.max(1, daysBetween(first, t) + 1) : 0;
  const window = (from: DateStr, to: DateStr) => {
    // Nur Tage seit dem ersten Eintrag zählen, sonst wird der Schnitt künstlich klein
    const start = first && first > from ? first : from;
    const days = first && start <= to ? daysBetween(start, to) + 1 : 0;
    return days ? sumBetween(m, start, to) / days : 0;
  };
  const yest = addDays(t, -1);
  const avg7 = window(addDays(t, -7), yest);
  const avg30 = window(addDays(t, -30), yest);
  const prevAvg7 = window(addDays(t, -14), addDays(t, -8));
  const hasPrev = !!first && first <= addDays(t, -8);
  const ws = weekStart(t);
  const week = sumBetween(m, ws, t);
  const lastWeek = sumBetween(m, addDays(ws, -7), addDays(t, -7));
  const month = sumBetween(m, `${t.slice(0, 7)}-01`, t);
  const total = logs.length;
  const today = m.get(t) ?? 0;

  let streak: number | null = null;
  if (s.limit > 0 && first) {
    streak = 0;
    for (let d = yest; d >= first; d = addDays(d, -1)) {
      if ((m.get(d) ?? 0) > s.limit) break;
      streak++;
    }
    if (today <= s.limit) streak++;
  }
  const rate = avg30 || (trackedDays ? total / trackedDays : 0);
  return {
    today,
    yesterday: m.get(yest) ?? 0,
    week,
    lastWeek,
    month,
    avg7,
    avg30,
    prevAvg7,
    trend: hasPrev && prevAvg7 > 0 ? Math.round(((avg7 - prevAvg7) / prevAvg7) * 100) : null,
    total,
    firstDate: first,
    trackedDays,
    costToday: today * price,
    costWeek: week * price,
    costMonth: month * price,
    costTotal: total * price,
    costYear: rate * 365 * price,
    lifeMinutes: total * LIFE_MINUTES_PER_CIGARETTE,
    streak,
    saved: s.baseline > 0 && first ? Math.max(0, s.baseline * trackedDays - total) * price : null,
  };
}

/** Letzte Zigarette (oder null) */
export function lastCigarette(logs: Cigarette[]): Date | null {
  let best: Date | null = null;
  for (const c of logs) {
    const d = cigaretteTime(c);
    if (!best || d > best) best = d;
  }
  return best;
}

/** „2 h 14 min“, „3 Tage 4 h“ */
export function durationLabel(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'Tag' : 'Tage'} ${h % 24} h`;
}

/** Längste Pause zwischen zwei Zigaretten (in ms) seit `from` – Nächte zählen mit */
export function longestBreak(logs: Cigarette[], from: DateStr): number {
  const times = sortCigarettes(logs.filter((c) => c.date >= from)).map(cigaretteTime);
  let best = 0;
  for (let i = 1; i < times.length; i++) best = Math.max(best, times[i].getTime() - times[i - 1].getTime());
  return best;
}

/** Zigaretten je Stunde (0–23) seit `from` */
export function hourHistogram(logs: Cigarette[], from: DateStr): number[] {
  const bins = Array(24).fill(0) as number[];
  for (const c of logs) if (c.date >= from) bins[Number(c.time.slice(0, 2)) || 0]++;
  return bins;
}

/** Stunde mit den meisten Zigaretten (null = keine Daten) */
export function peakHour(bins: number[]): number | null {
  const max = Math.max(...bins);
  return max > 0 ? bins.indexOf(max) : null;
}

/** Schnitt je Wochentag (Mo = 0) über die letzten `weeks` Wochen bis gestern */
export function weekdayAverages(logs: Cigarette[], t: DateStr, weeks: number): number[] {
  const m = countByDay(logs);
  const first = logs.reduce<DateStr | null>((a, c) => (a === null || c.date < a ? c.date : a), null);
  const sums = Array(7).fill(0) as number[];
  const days = Array(7).fill(0) as number[];
  if (!first) return sums;
  for (let i = 1; i <= weeks * 7; i++) {
    const d = addDays(t, -i);
    if (d < first) break;
    const wd = (parseDate(d).getDay() + 6) % 7;
    sums[wd] += m.get(d) ?? 0;
    days[wd]++;
  }
  return sums.map((s, i) => (days[i] ? s / days[i] : 0));
}

/**
 * Grobe Nikotin-Kurve: jede Zigarette bringt eine Einheit, die mit einer
 * Halbwertszeit von 2 h abgebaut wird. Werte von `start` bis `end` alle `stepMin` Minuten.
 */
export function nicotineCurve(logs: Cigarette[], start: Date, end: Date, stepMin = 15): { at: Date; level: number }[] {
  const times = logs.map(cigaretteTime).filter((d) => d <= end && end.getTime() - d.getTime() < 48 * 3600_000);
  const out: { at: Date; level: number }[] = [];
  for (let ms = start.getTime(); ms <= end.getTime(); ms += stepMin * 60_000) {
    let level = 0;
    for (const d of times) {
      const dt = (ms - d.getTime()) / 3600_000;
      if (dt >= 0) level += Math.pow(0.5, dt / NICOTINE_HALF_LIFE_H);
    }
    out.push({ at: new Date(ms), level });
  }
  return out;
}

export interface Milestone {
  /** Minuten nach der letzten Zigarette */
  minutes: number;
  label: string;
  text: string;
}

/** Was im Körper passiert, wenn du nicht weiterrauchst (nach WHO und DKFZ) */
export const MILESTONES: Milestone[] = [
  { minutes: 20, label: '20 Minuten', text: 'Puls und Blutdruck sinken wieder Richtung normal.' },
  { minutes: 12 * 60, label: '12 Stunden', text: 'Das Kohlenmonoxid im Blut ist wieder auf normalem Stand, dein Blut transportiert mehr Sauerstoff.' },
  { minutes: 24 * 60, label: '1 Tag', text: 'Das Nikotin ist fast vollständig abgebaut.' },
  { minutes: 48 * 60, label: '2 Tage', text: 'Geruchs- und Geschmackssinn fangen an, sich zu erholen.' },
  { minutes: 72 * 60, label: '3 Tage', text: 'Die Bronchien entspannen sich, das Atmen fällt leichter.' },
  { minutes: 14 * 1440, label: '2 Wochen', text: 'Kreislauf und Lungenfunktion verbessern sich spürbar.' },
  { minutes: 30 * 1440, label: '1 Monat', text: 'Husten und Kurzatmigkeit lassen nach, die Flimmerhärchen in der Lunge arbeiten wieder.' },
  { minutes: 365 * 1440, label: '1 Jahr', text: 'Das Risiko für Herzkrankheiten ist nur noch etwa halb so hoch.' },
  { minutes: 5 * 365 * 1440, label: '5 Jahre', text: 'Das Schlaganfallrisiko sinkt Richtung Nichtraucher-Niveau.' },
  { minutes: 10 * 365 * 1440, label: '10 Jahre', text: 'Das Risiko, an Lungenkrebs zu sterben, ist etwa halbiert.' },
];

/** Stand der Erholung seit der letzten Zigarette */
export function milestoneProgress(sinceMs: number): { reached: number; next: Milestone | null; share: number } {
  const min = sinceMs / 60_000;
  const reached = MILESTONES.filter((m) => min >= m.minutes).length;
  const next = MILESTONES[reached] ?? null;
  const prev = reached ? MILESTONES[reached - 1].minutes : 0;
  const share = next ? Math.max(0, Math.min(1, (min - prev) / (next.minutes - prev))) : 1;
  return { reached, next, share };
}

/** Allgemeine Fakten, eins pro Tag im Wechsel */
export const FACTS: string[] = [
  'Tabakrauch enthält über 7.000 Stoffe, rund 70 davon gelten als krebserregend.',
  'Nikotin hat eine Halbwertszeit von etwa zwei Stunden. Deshalb meldet sich das Verlangen oft im Ein- bis Zwei-Stunden-Takt.',
  'Ein Rauchverlangen dauert meist nur drei bis fünf Minuten. Ein Glas Wasser oder ein paar Schritte überbrücken es oft.',
  'Eine Zigarette kostet im Schnitt rund 20 Minuten Lebenszeit (Studie des University College London, 2024).',
  'Schon wenige Zigaretten am Tag erhöhen das Herzinfarktrisiko deutlich. Beim Herzen zählt jede einzelne.',
  'Nach einem Jahr ohne Rauchen ist das Risiko für Herzkrankheiten etwa halbiert.',
  'Rauchen verengt die Blutgefäße, die Haut wird schlechter durchblutet und altert schneller.',
  'Wer weniger raucht, schläft meist besser: Nikotin wirkt anregend und stört den Tiefschlaf.',
];

export function factOfDay(t: DateStr): string {
  const n = Math.floor(parseDate(t).getTime() / 86_400_000);
  return FACTS[((n % FACTS.length) + FACTS.length) % FACTS.length];
}

const num = (v: number, digits = 0) => v.toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** Fakten aus den eigenen Zahlen */
export function personalFacts(st: SmokingStats, s: SmokingSettings): string[] {
  const facts: string[] = [];
  if (!st.total) return facts;
  const rate = st.avg30 || st.total / Math.max(1, st.trackedDays);
  const perYear = rate * 365;
  if (perYear >= 1) {
    facts.push(`Bei deinem Schnitt sind das rund ${num(perYear)} Zigaretten im Jahr, also etwa ${num(perYear / Math.max(1, s.perPack))} Schachteln.`);
    // Eine Zigarette ist etwa 8,4 cm lang
    const meters = (perYear * 0.084);
    facts.push(`Aneinandergelegt wären die Zigaretten eines Jahres etwa ${num(meters)} Meter lang.`);
  }
  const hours = st.lifeMinutes / 60;
  if (hours >= 1) facts.push(`Seit du zählst, haben dich deine Zigaretten rechnerisch etwa ${hours >= 48 ? `${num(hours / 24, 1)} Tage` : `${num(hours)} Stunden`} Lebenszeit gekostet.`);
  else facts.push(`Seit du zählst, sind es rechnerisch etwa ${num(st.lifeMinutes)} Minuten Lebenszeit.`);
  if (st.costYear >= 1) facts.push(`Hochgerechnet gibst du ${num(st.costYear)} € im Jahr aus. In zehn Jahren wären das ${num(st.costYear * 10)} €.`);
  return facts;
}

/** Kurzer Hinweis für die Bereiche-Kachel */
export function smokingHint(logs: Cigarette[], t: DateStr, s: SmokingSettings): string | null {
  if (!logs.length) return null;
  const n = countByDay(logs).get(t) ?? 0;
  return s.limit > 0 ? `${n} von ${s.limit} heute` : `${n} heute`;
}
