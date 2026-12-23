/**
 * Geteilte Listen: Einkauf, Packliste oder allgemeine Liste gemeinsam mit anderen, live.
 * Die Daten liegen nicht im persönlichen Datenblock, sondern in eigenen Tabellen
 * (`shared_lists`, `shared_list_members`, `shared_items`, SQL in supabase/migrations/…_geteilte_listen.sql).
 * Hier nur reine Logik: Sortieren, Gruppieren, Einladungen, Live-Änderungen einspielen, Texte.
 */
import type { PackItem } from '../types';
import { AISLES, categorize, parseShopping } from './shopping';
import { SECTION_ORDER } from './trips';

/** „wg“: WG-Modus (lib/wg.ts) – Einträge wie beim Einkauf, dazu Putzplan und Kasse */
export type SharedKind = 'einkauf' | 'packliste' | 'liste' | 'wg';

/** Wie Einträge behandelt werden: eine WG-Liste ist beim Eintragen eine Einkaufsliste */
export const itemKind = (kind: SharedKind): Exclude<SharedKind, 'wg'> => (kind === 'wg' ? 'einkauf' : kind);

export interface SharedList {
  id: string;
  owner: string;
  title: string;
  kind: SharedKind;
  invite_code: string;
  created_at: string;
}

export interface SharedMember {
  list_id: string;
  user_id: string;
  name: string;
  joined_at: string;
}

export interface SharedItem {
  id: string;
  list_id: string;
  text: string;
  amount: string;
  section: string;
  done: boolean;
  done_by: string | null;
  done_at: string | null;
  added_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Was beim Anlegen mitgeschickt wird (Rest setzt die Datenbank) */
export type NewSharedItem = Pick<SharedItem, 'text' | 'amount' | 'section'>;

export const KIND_LABELS: Record<SharedKind, string> = { einkauf: 'Einkauf', packliste: 'Packliste', liste: 'Liste', wg: 'WG' };

export const KIND_PLACEHOLDER: Record<SharedKind, string> = {
  einkauf: 'Artikel, z. B. „Milch, 6 Eier, 500 g Hack“',
  packliste: 'Gegenstand, z. B. „Ladekabel, Sonnencreme“',
  liste: 'Eintrag hinzufügen, mehrere mit Komma',
  wg: 'Für die WG einkaufen, z. B. „Klopapier, Spüli“',
};

/* ---------- Einladungen ---------- */

const CODE_CHARS = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

/** Link zum Weitergeben: öffnet Daywerk im Browser (oder in der App) direkt auf der Einladung */
export function inviteLink(code: string, base = 'https://pixeltoni.github.io/AntonOS/'): string {
  return `${base.replace(/#.*$/, '')}#/geteilt/einladung/${code}`;
}

/** „ABCD-EFGH“ – leichter vorzulesen */
export const formatCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

/** Code aus einem Link oder einer Eingabe wie „abcd efgh“; `null`, wenn es keiner ist */
export function parseInvite(input: string): string | null {
  const text = input.trim();
  const fromLink = text.match(/einladung\/([A-Za-z0-9-]+)/);
  const code = (fromLink ? fromLink[1] : text).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return CODE_CHARS.test(code) ? code : null;
}

/* ---------- Einträge ---------- */

/** Eingabe in Einträge zerlegen; beim Einkauf mit Menge und Abteilung wie die eigene Einkaufsliste */
export function itemsFromInput(input: string, listKind: SharedKind, section = ''): NewSharedItem[] {
  const kind = itemKind(listKind);
  if (kind === 'einkauf') {
    return parseShopping(input).map(({ name, amount }) => ({ text: name.slice(0, 200), amount: amount.slice(0, 40), section: categorize(name) }));
  }
  return input
    .split(/[;\n]|,(?!\d)/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => ({ text: (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 200), amount: '', section: kind === 'packliste' ? section || 'Sonstiges' : '' }));
}

/** Packliste einer Reise als Startinhalt einer geteilten Packliste (nur noch nicht Gepacktes) */
export function itemsFromPacking(packing: PackItem[]): NewSharedItem[] {
  return packing.filter((p) => !p.done).map((p) => ({ text: p.title.slice(0, 200), amount: '', section: p.section || 'Sonstiges' }));
}

/** Abschnitte in sinnvoller Reihenfolge: Supermarkt-Rundgang, Packliste wie bei Reisen, sonst keine */
function sectionRank(kind: SharedKind, section: string): number {
  if (kind === 'einkauf') {
    const i = AISLES.findIndex((a) => a.id === section);
    return i < 0 ? AISLES.length - 1 : i;
  }
  if (kind === 'packliste') {
    const i = SECTION_ORDER.indexOf(section);
    return i < 0 ? SECTION_ORDER.length : i;
  }
  return 0;
}

/** Name eines Abschnitts zum Anzeigen */
export function sectionLabel(listKind: SharedKind, section: string): string {
  const kind = itemKind(listKind);
  if (kind === 'einkauf') return (AISLES.find((a) => a.id === section) ?? AISLES[AISLES.length - 1]).label;
  return section || 'Sonstiges';
}

const byCreated = (a: SharedItem, b: SharedItem) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

/** Offene Einträge nach Abschnitt gruppiert (allgemeine Listen: eine Gruppe ohne Namen) */
export function groupOpen(items: SharedItem[], listKind: SharedKind): { section: string; label: string; items: SharedItem[] }[] {
  const kind = itemKind(listKind);
  const open = items.filter((x) => !x.done).sort(byCreated);
  if (kind === 'liste') return open.length ? [{ section: '', label: '', items: open }] : [];
  const keys = [...new Set(open.map((x) => (kind === 'einkauf' ? sectionLabel(kind, x.section) : x.section || 'Sonstiges')))];
  const rankOf = (label: string) => {
    const first = open.find((x) => (kind === 'einkauf' ? sectionLabel(kind, x.section) : x.section || 'Sonstiges') === label)!;
    return sectionRank(kind, first.section || (kind === 'packliste' ? 'Sonstiges' : ''));
  };
  return keys
    .sort((a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b))
    .map((label) => ({
      section: label,
      label,
      items: open.filter((x) => (kind === 'einkauf' ? sectionLabel(kind, x.section) : x.section || 'Sonstiges') === label),
    }));
}

/** Erledigte, zuletzt abgehakte zuerst */
export const doneItems = (items: SharedItem[]) => items.filter((x) => x.done).sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''));

export const openCount = (items: SharedItem[]) => items.filter((x) => !x.done).length;

/* ---------- Live-Änderungen ---------- */

export interface ItemChange {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: Partial<SharedItem>;
  old: Partial<SharedItem>;
}

/**
 * Eine Änderung aus Supabase Realtime einspielen. Ältere Stände (nach `updated_at`) werden
 * ignoriert, damit eine verspätete Meldung die eigene, neuere Änderung nicht überschreibt.
 * Löschungen kommen für alle Listen (nicht filterbar) – nur die eigene `id` zählt.
 */
export function applyChange(items: SharedItem[], change: ItemChange, listId: string): SharedItem[] {
  if (change.eventType === 'DELETE') {
    const id = change.old?.id;
    return id && items.some((x) => x.id === id) ? items.filter((x) => x.id !== id) : items;
  }
  const row = change.new as SharedItem;
  if (!row?.id || row.list_id !== listId) return items;
  const i = items.findIndex((x) => x.id === row.id);
  if (i < 0) return [...items, row];
  if (items[i].updated_at > row.updated_at) return items;
  return items.map((x, j) => (j === i ? row : x));
}

/* ---------- Mitglieder ---------- */

/** Anzeigename: „Du“ für sich selbst, sonst der eingetragene Name */
export function memberName(members: SharedMember[], userId: string | null, me: string | null): string {
  if (!userId) return 'Jemand';
  if (userId === me) return 'Du';
  const name = members.find((m) => m.user_id === userId)?.name.trim();
  return name || 'Jemand';
}

/** Ein oder zwei Buchstaben für den kleinen Kreis */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].charAt(0).toUpperCase();
  return (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
}

const MEMBER_COLORS = ['#1f8a4c', '#2f6fd6', '#c2410c', '#8b3fd1', '#0f766e', '#b4235a'];

/** Feste Farbe je Person (aus der Kennung), damit alle denselben Kreis sehen */
export function memberColor(userId: string): string {
  let h = 0;
  for (const ch of userId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MEMBER_COLORS[h % MEMBER_COLORS.length];
}

/** „gerade eben“, „vor 5 Min.“, „vor 2 Std.“, „gestern“, „am 3.11.“ */
export function relativeTime(iso: string, now: Date): string {
  const t = new Date(iso);
  const min = Math.floor((now.getTime() - t.getTime()) / 60_000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const sameDay = t.toDateString() === now.toDateString();
  if (sameDay) return `vor ${Math.floor(min / 60)} Std.`;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (t.toDateString() === y.toDateString()) return 'gestern';
  return `am ${t.getDate()}.${t.getMonth() + 1}.`;
}

/** Letzte Aktivität einer anderen Person: „Sam hat „6 Eier“ abgehakt · gerade eben“ */
export function lastActivity(items: SharedItem[], members: SharedMember[], me: string | null, now: Date): string | null {
  type Act = { at: string; text: string };
  const acts: Act[] = [];
  for (const x of items) {
    if (x.done && x.done_at && x.done_by && x.done_by !== me) acts.push({ at: x.done_at, text: `${memberName(members, x.done_by, me)} hat „${x.text}“ abgehakt` });
    if (x.added_by && x.added_by !== me) acts.push({ at: x.created_at, text: `${memberName(members, x.added_by, me)} hat „${x.text}“ dazugeschrieben` });
  }
  for (const m of members) if (m.user_id !== me) acts.push({ at: m.joined_at, text: `${m.name.trim() || 'Jemand'} ist dabei` });
  const latest = acts.sort((a, b) => b.at.localeCompare(a.at))[0];
  return latest ? `${latest.text} · ${relativeTime(latest.at, now)}` : null;
}

/** Fehlertexte der Datenbank für Menschen */
export function sharedError(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/Einladung ungültig/i.test(text)) return 'Diese Einladung gibt es nicht (mehr). Frag nach einem neuen Link.';
  if (/nicht angemeldet|JWT/i.test(text)) return 'Bitte melde dich zuerst an.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(text)) return 'Keine Verbindung. Versuch es gleich noch einmal.';
  return 'Das hat nicht geklappt. Versuch es gleich noch einmal.';
}
