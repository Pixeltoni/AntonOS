import type { BalanceCorrection, Data, DateStr, FinanceSettings, Recurring, Transaction, TxType } from '../types';
import type { Line } from './headline';
import { euro, monthTotals, shiftMonth } from './life';
import { addDays, daysBetween, parseDate } from './dates';

/** Kategorien, die immer zur Wahl stehen, mit ihrem Symbol */
const CATEGORY_ICONS: Record<string, string> = {
  Lebensmittel: '🛒', Miete: '🏠', Mobilität: '🚌', Freizeit: '🎬', Studium: '📚', Abos: '🔁', Kleidung: '👕', Gesundheit: '💊', Sport: '🏋️',
  Versicherung: '🧾', 'Handy & Internet': '📱', Sparen: '🐷', Gehalt: '💼', BAföG: '🎓', Sonstiges: '💳',
};
export const CATEGORIES = Object.keys(CATEGORY_ICONS);
export const categoryIcon = (category: string): string => CATEGORY_ICONS[category] ?? (category === 'Essen' ? '🍝' : '💳');

/** „12,50“, „12.50“ und „1.200,00“ verstehen */
export function parseAmount(raw: string): number {
  const s = raw.trim().replace(/\s|€/g, '');
  const thousands = s.includes(',') || /^-?\d{1,3}(\.\d{3})+$/.test(s);
  const v = Number(thousands ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

/** Betrag für ein Eingabefeld: „12,5“, leer bei 0 */
export const amountInput = (v: number): string => (v ? String(v).replace('.', ',') : '');

/** Letzter Tag eines Monats (YYYY-MM) */
const daysInMonth = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};

/** Buchungsdatum einer wiederkehrenden Zahlung im Monat `key` (31 → Monatsletzter). */
export function bookingDate(r: Pick<Recurring, 'day'>, key: string): DateStr {
  const day = Math.min(Math.max(1, Math.round(r.day)), daysInMonth(key));
  return `${key}-${String(day).padStart(2, '0')}`;
}

/** Feste ID, damit dieselbe Buchung auf zwei Geräten nicht doppelt entsteht. */
export const recurringTxId = (r: Pick<Recurring, 'id'>, key: string) => `rec-${r.id}-${key}`;

/** Monate von `from` bis `to` (beide YYYY-MM) */
export function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

/** Wird die Zahlung im Monat `key` gebucht? (bei „alle 3/6/12 Monate“ nicht jeden Monat) */
export function booksIn(r: Pick<Recurring, 'start' | 'every'>, key: string): boolean {
  const every = Math.max(1, Math.round(r.every ?? 1));
  const diff = monthsBetween(r.start, key);
  return diff >= 0 && diff % every === 0;
}

/**
 * Welche Buchungen aus wiederkehrenden Zahlungen fällig sind: jeder Monat ab dem Start
 * (bzw. nach dem zuletzt gebuchten), dessen Buchungstag erreicht ist – bei längerem
 * Abstand nur jeder 3./6./12. Monat und nach „gekündigt zum“ gar nicht mehr.
 */
export function dueRecurring(
  recurring: Recurring[],
  transactions: (Pick<Transaction, 'id'> & Partial<Pick<Transaction, 'type' | 'amount' | 'date' | 'bank'>>)[],
  on: DateStr,
): { transactions: Transaction[]; booked: { id: string; lastBooked: string }[] } {
  const existing = new Set(transactions.map((t) => t.id));
  // Schon vom Bankkonto übernommen (Konto automatisch)? Dann nicht noch einmal als Dauerauftrag buchen
  const fromBank = transactions.filter((t) => t.id.startsWith('bank-') && t.date && t.amount !== undefined);
  const claimed = new Set<string>();
  const bankTwin = (type: TxType, amount: number, date: DateStr) => {
    const hit = fromBank.find(
      (t) => !claimed.has(t.id) && t.type === type && Math.abs(t.amount! - amount) < 0.005 && Math.abs(Date.parse(t.date!) - Date.parse(date)) <= 5 * 86_400_000,
    );
    if (hit) claimed.add(hit.id);
    return !!hit;
  };
  const current = on.slice(0, 7);
  const out: Transaction[] = [];
  const booked: { id: string; lastBooked: string }[] = [];
  for (const r of recurring) {
    if (r.paused || !(r.amount > 0) || !/^\d{4}-\d{2}$/.test(r.start)) continue;
    let key = r.lastBooked && r.lastBooked >= r.start ? shiftMonth(r.lastBooked, 1) : r.start;
    let last: string | null = null;
    // Sicherheitsgrenze: höchstens 24 Monate nachholen
    for (let i = 0; i < 24 && key <= current; i++, key = shiftMonth(key, 1)) {
      const date = bookingDate(r, key);
      if (date > on || (r.endsOn && date > r.endsOn)) break;
      const id = recurringTxId(r, key);
      if (booksIn(r, key) && !existing.has(id) && !bankTwin(r.type, r.amount, date)) {
        out.push({ id, type: r.type, description: r.description, amount: r.amount, category: r.category, account: r.account, date });
      }
      last = key;
    }
    if (last) booked.push({ id: r.id, lastBooked: last });
  }
  return { transactions: out, booked };
}

/** Nächster Buchungstermin einer wiederkehrenden Zahlung (null, wenn sie vorher endet) */
export function nextBooking(r: Recurring, on: DateStr): DateStr | null {
  let key = r.lastBooked && r.lastBooked >= r.start ? shiftMonth(r.lastBooked, 1) : r.start;
  if (key < on.slice(0, 7)) key = on.slice(0, 7);
  for (let i = 0; i < 12 && !booksIn(r, key); i++) key = shiftMonth(key, 1);
  const date = bookingDate(r, key);
  return r.endsOn && date > r.endsOn ? null : date;
}

/** Betrag mit Vorzeichen: Einnahmen positiv, Ausgaben negativ */
export const signedAmount = (t: Pick<Transaction, 'type' | 'amount'>) => (t.type === 'Einnahme' ? t.amount : -t.amount);

const cents = (v: number) => Math.round(v * 100) / 100;

/** Kontostand nach allen Buchungen und Korrekturen bis einschließlich `until` */
export function balanceUntil(txs: Transaction[], corrections: BalanceCorrection[], until: DateStr): number {
  let sum = 0;
  for (const t of txs) if (t.date <= until) sum += signedAmount(t);
  for (const c of corrections) if (c.date <= until) sum += c.amount;
  return cents(sum);
}

export interface AccountBalance {
  /** Übertrag aus dem Vormonat (Kontostand am letzten Tag davor) */
  start: number;
  /** Kontostand am Monatsende (bzw. jetzt im laufenden Monat) */
  end: number;
  /** Summe der Korrekturen in diesem Monat */
  corrected: number;
}

/** Kontostand im Monat `key`: Übertrag vom Vormonat + Einnahmen − Ausgaben + Korrekturen */
export function accountBalance(txs: Transaction[], corrections: BalanceCorrection[], key: string): AccountBalance {
  const start = balanceUntil(txs, corrections, `${shiftMonth(key, -1)}-31`);
  const end = balanceUntil(txs, corrections, `${key}-31`);
  const corrected = cents(corrections.filter((c) => c.date.slice(0, 7) === key).reduce((s, c) => s + c.amount, 0));
  return { start, end, corrected };
}

/**
 * Korrektur, damit der Kontostand im Monat `key` danach `target` beträgt.
 * Im laufenden Monat mit heutigem Datum, sonst am Monatsletzten. null, wenn nichts zu ändern ist.
 */
export function balanceCorrection(txs: Transaction[], corrections: BalanceCorrection[], key: string, target: number, on: DateStr): Omit<BalanceCorrection, 'id'> | null {
  const delta = cents(target - accountBalance(txs, corrections, key).end);
  if (delta === 0) return null;
  const date = key === on.slice(0, 7) ? on : `${key}-${String(daysInMonth(key)).padStart(2, '0')}`;
  return { date, amount: delta };
}

export interface BudgetStatus {
  budget: number;
  spent: number;
  income: number;
  /** Budget minus Ausgaben (ohne Budget: Einnahmen minus Ausgaben) */
  available: number;
  categories: { category: string; spent: number; budget: number; share: number; warn: boolean }[];
  daysLeft: number;
  /** Kontostand mit Übertrag aus dem Vormonat */
  balance: AccountBalance;
}

/** Stand des Monats `key` gegenüber dem Budget. Warnung ab 90 % eines Kategorie-Budgets. */
export function budgetStatus(txs: Transaction[], settings: FinanceSettings, key: string, on: DateStr): BudgetStatus {
  const totals = monthTotals(txs, key);
  const budgets = new Map(settings.categoryBudgets.filter((b) => b.amount > 0).map((b) => [b.category, b.amount]));
  const names = new Set([...totals.byCategory.map((c) => c.category), ...budgets.keys()]);
  const categories = [...names].map((category) => {
    const spent = totals.byCategory.find((c) => c.category === category)?.amount ?? 0;
    const budget = budgets.get(category) ?? 0;
    const share = budget > 0 ? spent / budget : 0;
    return { category, spent, budget, share, warn: budget > 0 && share >= 0.9 };
  }).sort((a, b) => b.spent - a.spent || a.category.localeCompare(b.category));
  const daysLeft = key === on.slice(0, 7) ? daysInMonth(key) - parseDate(on).getDate() : 0;
  return {
    budget: settings.budget,
    spent: totals.expenses,
    income: totals.income,
    available: settings.budget > 0 ? settings.budget - totals.expenses : totals.balance,
    categories,
    daysLeft,
    balance: accountBalance(txs, settings.balanceCorrections ?? [], key),
  };
}

/** Text-Zelle: Formel-Zeichen am Anfang entschärfen, Sonderzeichen in Anführungszeichen */
const textCell = (raw: string) => {
  const v = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

/**
 * CSV für Excel (deutsches Format: Semikolon, Dezimalkomma, Datum TT.MM.JJJJ).
 * Formel-Zeichen am Anfang werden entschärft, damit Excel nichts ausführt.
 */
export function toCsv(txs: Transaction[]): string {
  const rows = ['Datum;Art;Beschreibung;Kategorie;Konto;Betrag'];
  for (const t of [...txs].sort((a, b) => a.date.localeCompare(b.date))) {
    const [y, m, d] = t.date.split('-');
    const signed = t.type === 'Ausgabe' ? -t.amount : t.amount;
    rows.push([`${d}.${m}.${y}`, t.type, textCell(t.description), textCell(t.category), textCell(t.account), signed.toFixed(2).replace('.', ',')].join(';'));
  }
  return '﻿' + rows.join('\r\n') + '\r\n';
}

/** Trägt fällige wiederkehrende Zahlungen ein; gibt `data` unverändert zurück, wenn nichts fällig ist. */
export function applyRecurring(data: Data, on: DateStr): Data {
  const due = dueRecurring(data.recurring, data.transactions, on);
  const changed = due.booked.filter((b) => data.recurring.find((r) => r.id === b.id)?.lastBooked !== b.lastBooked);
  if (due.transactions.length === 0 && changed.length === 0) return data;
  const last = new Map(due.booked.map((b) => [b.id, b.lastBooked]));
  return {
    ...data,
    transactions: [...data.transactions, ...due.transactions],
    recurring: data.recurring.map((r) => (last.has(r.id) ? { ...r, lastBooked: last.get(r.id)! } : r)),
  };
}

export interface MonthForecast {
  /** Erwarteter Kontostand am Monatsletzten */
  end: number;
  /** Kontostand heute (mit allem, was in diesem Monat schon gebucht ist) */
  now: number;
  /** Daueraufträge, die in diesem Monat noch kommen */
  upcoming: { id: string; description: string; type: TxType; amount: number; date: DateStr }[];
  /** Geschätzte übrige Ausgaben (Schnitt pro Tag × Resttage), 0 ohne genug Verlauf */
  variable: number;
  /** Ausgaben pro Tag im Schnitt der letzten 90 Tage (ohne Daueraufträge und Spartöpfe) */
  perDay: number;
  daysLeft: number;
  /** Mit Budget: was am Monatsende vom Budget übrig bleibt */
  budgetLeft: number | null;
}

/**
 * Monatsprognose wie bei Copilot Money: heutiger Kontostand plus Daueraufträge, die diesen
 * Monat noch kommen, minus deine üblichen Alltagsausgaben bis zum Monatsende. Der Schnitt
 * kommt aus den letzten 90 Tagen; mit weniger als 30 Tagen Verlauf schätzt Daywerk nichts.
 */
export function monthForecast(txs: Transaction[], recurring: Recurring[], settings: FinanceSettings, on: DateStr): MonthForecast {
  const key = on.slice(0, 7);
  const last = `${key}-${String(daysInMonth(key)).padStart(2, '0')}`;
  const daysLeft = daysBetween(on, last);
  const corrections = settings.balanceCorrections ?? [];
  // Stand heute; schon eingetragene spätere Buchungen des Monats zählen unten als „kommt noch“
  const now = balanceUntil(txs, corrections, on);
  const ids = new Set(txs.map((t) => t.id));
  const planned = txs
    .filter((t) => t.date > on && t.date <= last)
    .map((t) => ({ id: t.id, description: t.description, type: t.type, amount: t.amount, date: t.date }));
  const upcoming = recurring
    .filter((r) => !r.paused && r.amount > 0 && booksIn(r, key) && !(r.endsOn && bookingDate(r, key) > r.endsOn))
    .map((r) => ({ id: r.id, description: r.description, type: r.type, amount: r.amount, date: bookingDate(r, key) }))
    .filter((u) => u.date > on && !ids.has(recurringTxId({ id: u.id }, key)))
    .concat(planned)
    .sort((a, b) => a.date.localeCompare(b.date));
  // Alltag: alles außer Daueraufträgen und Spartöpfen, in den 90 Tagen vor heute
  const from = addDays(on, -90);
  const daily = txs.filter((t) => t.type === 'Ausgabe' && !t.id.startsWith('rec-') && !t.potId && t.date > from && t.date <= on);
  const oldest = txs.reduce<DateStr | null>((m, t) => (!m || t.date < m ? t.date : m), null);
  const history = oldest ? Math.min(90, daysBetween(oldest, on)) : 0;
  const perDay = history >= 30 ? cents(daily.reduce((s, t) => s + t.amount, 0) / history) : 0;
  const variable = cents(perDay * daysLeft);
  const upcomingSum = upcoming.reduce((s, u) => s + signedAmount(u), 0);
  const laterCorrections = corrections.filter((c) => c.date > on && c.date <= last).reduce((sum, c) => sum + c.amount, 0);
  const end = cents(now + upcomingSum + laterCorrections - variable);
  let budgetLeft: number | null = null;
  if (settings.budget > 0) {
    // Schon eingetragene spätere Buchungen stecken in `upcoming`
    const spent = monthTotals(txs.filter((t) => t.date <= on), key).expenses;
    const upcomingOut = upcoming.filter((u) => u.type === 'Ausgabe').reduce((s, u) => s + u.amount, 0);
    budgetLeft = cents(settings.budget - spent - upcomingOut - variable);
  }
  return { end, now, upcoming, variable, perDay, daysLeft, budgetLeft };
}

/** Der Satz über dem Monat: was übrig ist und was das am Tag heißt */
export function moneyLine(s: BudgetStatus, key: string, on: DateStr, forecast?: MonthForecast): Line {
  const now = on.slice(0, 7);
  const name = parseDate(`${key}-01`).toLocaleDateString('de-DE', { month: 'long' });
  if (key !== now && !s.spent && !s.income) return key > now ? [`${name}.`, 'Da ist noch nichts gebucht.'] : ['Keine Buchungen.', `Im ${name} steht nichts in Daywerk.`];
  const spent = s.budget > 0 ? `Im ${name} hast du ${euro(s.spent)} von ${euro(s.budget)} ausgegeben.` : `Im ${name} hast du ${key === now ? 'bisher ' : ''}${euro(s.spent)} ausgegeben.`;
  if (!(s.budget > 0)) {
    if (key === now) return [`${euro(s.balance.end)} auf dem Konto.`, s.spent > 0 ? spent : `Im ${name} hast du noch nichts ausgegeben.`];
    return [`${euro(s.spent)} ausgegeben.`, s.income > 0 ? `Dazu kamen im ${name} ${euro(s.income)} herein.` : `Im ${name} kam nichts herein.`];
  }
  const left = cents(s.available);
  const last = daysInMonth(key);
  if (key !== now) return [left < 0 ? `${euro(-left)} über dem Budget.` : `${euro(left)} ${key > now ? 'übrig' : 'blieben übrig'}.`, spent];
  if (left <= 0) return [left < 0 ? `${euro(-left)} über dem Budget.` : 'Budget aufgebraucht.', s.daysLeft === 0 ? 'Morgen beginnt ein neuer Monat.' : `Bis zum ${last}. ${s.daysLeft === 1 ? 'ist es noch ein Tag' : `sind es noch ${s.daysLeft} Tage`}.`];
  // Was die Daueraufträge bis zum Monatsende noch brauchen, ist nicht mehr frei
  const free = forecast?.budgetLeft != null ? cents(forecast.budgetLeft + forecast.variable) : left;
  if (s.daysLeft === 0) return [`${euro(left)} übrig.`, 'Morgen beginnt ein neuer Monat.'];
  const perDay = Math.floor(free / (s.daysLeft + 1));
  if (free <= 0) return [`${euro(left)} übrig.`, `Bis zum ${last}. gehen aber noch ${euro(cents(left - free))} für Festes ab.`];
  const each = perDay < 1 ? 'weniger als 1 €' : euro(perDay);
  return [`${euro(left)} übrig.`, free < left ? `Nach den festen Ausgaben sind das ${each} am Tag bis zum ${last}.` : `Das ${perDay < 1 ? 'ist' : 'sind'} ${each} am Tag bis zum ${last}.`];
}

export interface MoneyCurve {
  /** Stelle 0 ist der Stand vor dem 1., danach das Ende jedes Tages; im laufenden Monat bis heute */
  values: number[];
  /** Alle Stellen bis zum Monatsende */
  count: number;
}

/** Verlauf des Monats: was vom Budget übrig ist, ohne Budget der Kontostand */
export function moneyCurve(txs: Transaction[], settings: FinanceSettings, key: string, on: DateStr): MoneyCurve {
  const days = daysInMonth(key);
  const until = key < on.slice(0, 7) ? days : key === on.slice(0, 7) ? parseDate(on).getDate() : 0;
  const corrections = settings.balanceCorrections ?? [];
  const budget = settings.budget > 0;
  const change = new Array<number>(days + 1).fill(0);
  for (const t of txs) if (t.date.startsWith(`${key}-`)) change[Number(t.date.slice(8))] += budget ? Math.min(0, signedAmount(t)) : signedAmount(t);
  if (!budget) for (const c of corrections) if (c.date.startsWith(`${key}-`)) change[Number(c.date.slice(8))] += c.amount;
  let sum = budget ? settings.budget : balanceUntil(txs, corrections, `${shiftMonth(key, -1)}-31`);
  const values = [sum];
  for (let day = 1; day <= until; day++) values.push((sum = cents(sum + change[day])));
  return { values, count: days + 1 };
}
