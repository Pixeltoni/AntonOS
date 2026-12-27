import type { DateStr, Recurring, Transaction } from '../types';
import { addDays, addMonths, dayMonth, daysBetween } from './dates';
import { monthKey } from './life';

/** Abstände für Abos und Verträge */
export const INTERVALS: { months: number; label: string }[] = [
  { months: 1, label: 'monatlich' },
  { months: 3, label: 'vierteljährlich' },
  { months: 6, label: 'halbjährlich' },
  { months: 12, label: 'jährlich' },
];

const every = (r: Pick<Recurring, 'every'>) => Math.max(1, Math.round(r.every ?? 1));

/** Kosten auf einen Monat umgerechnet (jährlich 60 € → 5 € im Monat) */
export const perMonth = (r: Pick<Recurring, 'amount' | 'every'>) => r.amount / every(r);

/** Läuft die Zahlung noch (nicht pausiert und nicht schon beendet)? */
export const isRunning = (r: Pick<Recurring, 'paused' | 'endsOn'>, on: DateStr) => !r.paused && (!r.endsOn || r.endsOn >= on);

/**
 * Laufzeitende, zu dem als Nächstes gekündigt werden kann. Verlängert sich der Vertrag
 * von selbst, rückt es so lange um die Verlängerung weiter, bis die Frist noch erreichbar ist.
 */
export function currentTermEnd(r: Pick<Recurring, 'termEnd' | 'noticeDays' | 'renewMonths'>, on: DateStr): DateStr | null {
  if (!r.termEnd) return null;
  let end = r.termEnd;
  const renew = Math.max(0, Math.round(r.renewMonths ?? 0));
  for (let i = 0; renew > 0 && i < 200 && addDays(end, -(r.noticeDays ?? 0)) < on; i++) end = addMonths(r.termEnd, renew * (i + 1));
  return end;
}

/** Letzter Tag, an dem die Kündigung noch rechtzeitig ist */
export function cancelDeadline(r: Pick<Recurring, 'termEnd' | 'noticeDays' | 'renewMonths'>, on: DateStr): DateStr | null {
  const end = currentTermEnd(r, on);
  return end ? addDays(end, -(r.noticeDays ?? 0)) : null;
}

export type ContractState = 'pausiert' | 'gekuendigt' | 'beendet' | 'frist' | 'laufzeit' | 'flexibel';

export interface ContractStatus {
  state: ContractState;
  /** Kündigungsfrist bzw. Laufzeitende */
  deadline: DateStr | null;
  termEnd: DateStr | null;
  /** Tage bis zur Kündigungsfrist */
  daysLeft: number | null;
}

/** Ab so vielen Tagen vor der Frist warnt Daywerk */
export const WARN_DAYS = 30;

export function contractStatus(r: Recurring, on: DateStr): ContractStatus {
  const termEnd = currentTermEnd(r, on);
  const deadline = cancelDeadline(r, on);
  const daysLeft = deadline ? daysBetween(on, deadline) : null;
  const base = { termEnd, deadline, daysLeft };
  if (r.endsOn) return { ...base, state: r.endsOn < on ? 'beendet' : 'gekuendigt', deadline: r.endsOn, daysLeft: daysBetween(on, r.endsOn) };
  if (r.paused) return { ...base, state: 'pausiert' };
  if (!deadline) return { ...base, state: 'flexibel' };
  if (daysLeft !== null && daysLeft >= 0 && daysLeft <= WARN_DAYS) return { ...base, state: 'frist' };
  return { ...base, state: 'laufzeit' };
}

/** Wie es um den Vertrag steht, leise unter dem Namen; leer, wenn jederzeit Schluss sein kann */
export function contractText(s: ContractStatus, on: DateStr): string {
  switch (s.state) {
    case 'gekuendigt':
      return `gekündigt zum ${dayMonth(s.deadline!, on)}`;
    case 'beendet':
      return `beendet am ${dayMonth(s.deadline!, on)}`;
    case 'pausiert':
      return 'pausiert';
    case 'frist':
      return s.daysLeft === 0 ? 'nur noch heute kündbar' : `kündbar bis ${dayMonth(s.deadline!, on)}`;
    case 'laufzeit':
      return `läuft bis ${dayMonth(s.termEnd!, on)}`;
    case 'flexibel':
      return '';
  }
}

export interface SubscriptionTotals {
  month: number;
  year: number;
  byCategory: { category: string; amount: number }[];
}

/** Laufende Ausgaben pro Monat und Jahr, nach Kategorie */
export function subscriptionTotals(list: Recurring[], on: DateStr): SubscriptionTotals {
  const running = list.filter((r) => r.type === 'Ausgabe' && isRunning(r, on));
  const map = new Map<string, number>();
  for (const r of running) map.set(r.category, (map.get(r.category) ?? 0) + perMonth(r));
  const month = running.reduce((s, r) => s + perMonth(r), 0);
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    month: round(month),
    year: round(month * 12),
    byCategory: [...map.entries()].map(([category, amount]) => ({ category, amount: round(amount) })).sort((a, b) => b.amount - a.amount),
  };
}

export interface SubscriptionHint {
  description: string;
  /** Zuletzt gezahlter Betrag */
  amount: number;
  category: string;
  account: string;
  day: number;
  /** So oft gefunden */
  months: number;
  /** Abstand in Monaten: 1, 3, 6 oder 12 */
  every: number;
  /** Erste Zahlung im Abo-Rhythmus (YYYY-MM) und letzte (YYYY-MM) */
  first: string;
  last: string;
  /** Betrag hat sich zuletzt geändert (z. B. Preiserhöhung) */
  priceChange?: { from: number; to: number };
}

const key = (s: string) => s.trim().toLowerCase();
const cents = (v: number) => Math.round(v * 100) / 100;

/** Abstände (in Tagen), die als Abo zählen, mit Monaten und Spielraum */
const RHYTHMS = [
  { every: 1, days: 30, slack: 6 },
  { every: 3, days: 91, slack: 12 },
  { every: 6, days: 182, slack: 18 },
  { every: 12, days: 365, slack: 21 },
];

/** Passt ein Abstand in Tagen zu einem Abo-Rhythmus? */
export function rhythmOf(gapDays: number): number | null {
  return RHYTHMS.find((r) => Math.abs(gapDays - r.days) <= r.slack)?.every ?? null;
}

/** Ähnlicher Betrag: höchstens 15 % Unterschied (Preiserhöhungen bleiben dasselbe Abo) */
const similar = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * 0.15 + 0.005;

/**
 * Abo-Detektiv: sucht in den Buchungen der letzten 13 Monate nach Zahlungen, die regelmäßig
 * kommen und noch nicht als Abo erfasst sind – gleiche Beschreibung, ähnlicher Betrag und ein
 * fester Abstand (monatlich, vierteljährlich, halbjährlich oder jährlich). Wer nur gelegentlich
 * (z. B. Mensa) oder mehrmals im Monat zahlt, ist kein Abo. Das Abo muss noch laufen: die letzte
 * Zahlung liegt höchstens einen Abstand (plus Spielraum) zurück.
 */
export function detectSubscriptions(txs: Transaction[], recurring: Recurring[], on: DateStr): SubscriptionHint[] {
  const known = new Set(recurring.map((r) => key(r.description)));
  const from = addDays(on, -400);
  const groups = new Map<string, Transaction[]>();
  for (const t of txs) {
    if (t.type !== 'Ausgabe' || t.id.startsWith('rec-') || t.potId || !t.description.trim() || known.has(key(t.description))) continue;
    if (t.date < from || t.date > on || !(t.amount > 0)) continue;
    groups.set(key(t.description), [...(groups.get(key(t.description)) ?? []), t]);
  }
  const out: SubscriptionHint[] = [];
  for (const all of groups.values()) {
    const list = [...all].sort((a, b) => a.date.localeCompare(b.date));
    if (list.length < 2) continue;
    // Mehrmals im selben Monat (z. B. Mensa, Bäcker) ist kein Abo
    if (new Set(list.map((t) => monthKey(t.date))).size < list.length) continue;
    const last = list[list.length - 1];
    // Von hinten: so lange der Abstand gleich bleibt und der Betrag ähnlich ist
    const every = rhythmOf(daysBetween(list[list.length - 2].date, last.date));
    if (!every) continue;
    let firstIdx = list.length - 2;
    while (firstIdx > 0 && rhythmOf(daysBetween(list[firstIdx - 1].date, list[firstIdx].date)) === every && similar(list[firstIdx - 1].amount, list[firstIdx].amount)) firstIdx--;
    const run = list.slice(firstIdx);
    if (!run.every((t, i) => i === 0 || similar(run[i - 1].amount, t.amount))) continue;
    const rhythm = RHYTHMS.find((r) => r.every === every)!;
    if (daysBetween(last.date, on) > rhythm.days + rhythm.slack) continue;
    const prev = run[run.length - 2];
    const changed = Math.abs(prev.amount - last.amount) >= 0.01;
    out.push({
      description: last.description,
      amount: last.amount,
      category: last.category,
      account: last.account,
      day: Number(last.date.slice(8)),
      months: run.length,
      every,
      first: monthKey(run[0].date),
      last: monthKey(last.date),
      ...(changed ? { priceChange: { from: prev.amount, to: last.amount } } : {}),
    });
  }
  return out.sort((a, b) => b.months - a.months || perMonth(b) - perMonth(a));
}

export interface PriceChange {
  recurringId: string;
  description: string;
  /** Betrag im Abo */
  from: number;
  /** Zuletzt wirklich gezahlt */
  to: number;
  date: DateStr;
}

/**
 * Preis geändert: Du hast für ein gespeichertes Abo in den letzten 60 Tagen selbst eine Zahlung
 * mit anderem Betrag eingetragen (z. B. vom Kontoauszug abgetippt). Daywerk schlägt vor, den
 * Betrag im Abo anzupassen.
 */
export function priceChanges(txs: Transaction[], recurring: Recurring[], on: DateStr): PriceChange[] {
  const from = addDays(on, -60);
  const out: PriceChange[] = [];
  for (const r of recurring) {
    if (r.type !== 'Ausgabe' || !isRunning(r, on)) continue;
    const hit = txs
      .filter((t) => t.type === 'Ausgabe' && !t.id.startsWith('rec-') && key(t.description) === key(r.description) && t.date >= from && t.date <= on)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (hit && Math.abs(hit.amount - r.amount) >= 0.01 && hit.amount / r.amount >= 0.5 && hit.amount / r.amount <= 2) {
      out.push({ recurringId: r.id, description: r.description, from: r.amount, to: cents(hit.amount), date: hit.date });
    }
  }
  return out;
}
