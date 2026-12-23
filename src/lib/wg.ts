/**
 * WG-Modus für geteilte Listen (Art „wg“): Putzplan reihum mit Punkten und gemeinsame Kasse
 * mit „Wer schuldet wem“. Tabellen `shared_chores`, `shared_chore_done`, `shared_expenses`
 * (SQL in supabase/migrations/20261223_wg.sql), Laden in components/wg.tsx.
 * Beträge in Cent, damit sich beim Aufteilen nichts verrundet.
 */
import type { DateStr } from '../types';
import { addDays, daysBetween } from './dates';
import type { SharedMember } from './sharedlists';

export interface WgChore {
  id: string;
  list_id: string;
  title: string;
  /** Alle wie viele Tage */
  every_days: number;
  points: number;
  last_done: DateStr | null;
  last_by: string | null;
  created_at: string;
}

export interface WgChoreDone {
  id: string;
  chore_id: string;
  list_id: string;
  user_id: string;
  done_on: DateStr;
  points: number;
  created_at: string;
}

export interface WgExpense {
  id: string;
  list_id: string;
  title: string;
  amount_cents: number;
  paid_by: string;
  /** Wer mitbezahlt (gleich aufgeteilt) */
  split: string[];
  spent_on: DateStr;
  /** Ausgleichszahlung statt Einkauf */
  settle: boolean;
  added_by: string | null;
  created_at: string;
}

export const CHORE_RHYTHMS: { days: number; label: string }[] = [
  { days: 1, label: 'täglich' },
  { days: 2, label: 'alle 2 Tage' },
  { days: 3, label: 'alle 3 Tage' },
  { days: 7, label: 'wöchentlich' },
  { days: 14, label: 'alle 2 Wochen' },
  { days: 30, label: 'monatlich' },
];

export const rhythmLabel = (days: number) => CHORE_RHYTHMS.find((r) => r.days === days)?.label ?? `alle ${days} Tage`;

/** Vorschläge für einen neuen Putzplan */
export const CHORE_PRESETS: { title: string; every_days: number; points: number }[] = [
  { title: 'Bad putzen', every_days: 7, points: 3 },
  { title: 'Küche wischen', every_days: 7, points: 2 },
  { title: 'Müll rausbringen', every_days: 3, points: 1 },
  { title: 'Staubsaugen', every_days: 7, points: 2 },
  { title: 'Altglas wegbringen', every_days: 14, points: 1 },
];

const ordered = (members: SharedMember[]) => [...members].sort((a, b) => a.joined_at.localeCompare(b.joined_at) || a.user_id.localeCompare(b.user_id));

/** Wer als Nächstes dran ist: reihum nach Beitritt, nach der Person, die es zuletzt gemacht hat */
export function nextUp(chore: Pick<WgChore, 'last_by'>, members: SharedMember[]): string | null {
  const list = ordered(members);
  if (!list.length) return null;
  const i = list.findIndex((m) => m.user_id === chore.last_by);
  return list[(i + 1) % list.length].user_id;
}

export interface ChoreStatus {
  due: DateStr;
  /** Tage bis fällig (negativ = überfällig) */
  inDays: number;
  label: string;
}

/** Wann die Aufgabe wieder dran ist; nie gemacht = ab dem Anlegen fällig */
export function choreStatus(chore: Pick<WgChore, 'every_days' | 'last_done' | 'created_at'>, today: DateStr): ChoreStatus {
  const due = chore.last_done ? addDays(chore.last_done, chore.every_days) : chore.created_at.slice(0, 10);
  const inDays = daysBetween(today, due);
  const label = inDays < -1 ? `seit ${-inDays} Tagen fällig` : inDays === -1 ? 'seit gestern fällig' : inDays === 0 ? 'heute' : inDays === 1 ? 'morgen' : `in ${inDays} Tagen`;
  return { due, inDays, label };
}

/** Fällige zuerst, dann nach Datum */
export function sortChores<T extends WgChore>(chores: T[], today: DateStr): T[] {
  return [...chores].sort((a, b) => choreStatus(a, today).due.localeCompare(choreStatus(b, today).due) || a.title.localeCompare(b.title));
}

/** Punkte je Person seit `since` (inklusive), alle Mitglieder mit 0 dabei, meiste zuerst */
export function pointsTable(done: WgChoreDone[], members: SharedMember[], since: DateStr): { user_id: string; points: number; count: number }[] {
  const rows = new Map(ordered(members).map((m) => [m.user_id, { user_id: m.user_id, points: 0, count: 0 }]));
  for (const d of done) {
    if (d.done_on < since) continue;
    const row = rows.get(d.user_id);
    if (!row) continue;
    row.points += d.points;
    row.count += 1;
  }
  return [...rows.values()].sort((a, b) => b.points - a.points);
}

/** Anteile in Cent: gleich aufgeteilt, übrige Cent an die ersten (nach Kennung, damit alle Geräte gleich rechnen) */
export function shares(amountCents: number, split: string[]): Map<string, number> {
  const people = [...new Set(split)].sort();
  const out = new Map<string, number>();
  if (!people.length) return out;
  const base = Math.floor(amountCents / people.length);
  let rest = amountCents - base * people.length;
  for (const p of people) {
    out.set(p, base + (rest > 0 ? 1 : 0));
    if (rest > 0) rest -= 1;
  }
  return out;
}

/** Saldo je Person in Cent: positiv = bekommt Geld, negativ = schuldet. Nur Mitglieder zählen. */
export function balances(expenses: WgExpense[], members: SharedMember[]): Map<string, number> {
  const ids = new Set(members.map((m) => m.user_id));
  const out = new Map(ordered(members).map((m) => [m.user_id, 0]));
  for (const e of expenses) {
    const split = e.split.filter((p) => ids.has(p));
    if (!ids.has(e.paid_by) || !split.length || e.amount_cents <= 0) continue;
    out.set(e.paid_by, (out.get(e.paid_by) ?? 0) + e.amount_cents);
    for (const [p, c] of shares(e.amount_cents, split)) out.set(p, (out.get(p) ?? 0) - c);
  }
  return out;
}

export interface Transfer {
  from: string;
  to: string;
  cents: number;
}

/** Wenige Überweisungen, die alle Salden auf null bringen (größte Schuld an größtes Guthaben) */
export function settleUp(bal: Map<string, number>): Transfer[] {
  const debtors = [...bal].filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v }));
  const creditors = [...bal].filter(([, v]) => v > 0).map(([id, v]) => ({ id, v }));
  const byAmount = (a: { id: string; v: number }, b: { id: string; v: number }) => b.v - a.v || a.id.localeCompare(b.id);
  const out: Transfer[] = [];
  debtors.sort(byAmount);
  creditors.sort(byAmount);
  while (debtors.length && creditors.length) {
    const d = debtors[0];
    const c = creditors[0];
    const cents = Math.min(d.v, c.v);
    out.push({ from: d.id, to: c.id, cents });
    d.v -= cents;
    c.v -= cents;
    if (!d.v) debtors.shift();
    if (!c.v) creditors.shift();
    debtors.sort(byAmount);
    creditors.sort(byAmount);
  }
  return out;
}

/** „12,50“ oder „12.5“ → 1250; ungültig → null */
export function parseCents(input: string): number | null {
  const t = input.trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents > 0 && cents <= 10_000_000 ? cents : null;
}

export const formatCents = (cents: number) => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
