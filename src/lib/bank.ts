/**
 * Konto automatisch: Umsätze vom Bankkonto (Enable Banking, über die Supabase-Funktion „bank“)
 * in Buchungen verwandeln. Laden und Oberfläche in components/bank.tsx.
 */
import type { BankAccountLink, BankSettings, DateStr, Transaction, TxType } from '../types';
import { addDays } from './dates';

/** So kommt ein Umsatz von der Funktion (Auszug aus der Enable-Banking-Antwort) */
export interface RawBankTx {
  entry_reference?: string | null;
  transaction_id?: string | null;
  transaction_amount?: { amount?: string | number; currency?: string } | null;
  credit_debit_indicator?: string | null;
  status?: string | null;
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
  creditor?: { name?: string | null } | null;
  debtor?: { name?: string | null } | null;
  remittance_information?: string[] | null;
}

export interface BankTx {
  /** Eindeutig pro Konto, auch über mehrere Abrufe gleich */
  ref: string;
  date: DateStr;
  type: TxType;
  /** Betrag in Euro, positiv */
  amount: number;
  /** Gegenüber (Empfänger bei Ausgaben, Absender bei Einnahmen) */
  name: string;
  /** Verwendungszweck */
  text: string;
  booked: boolean;
}

/** Kurzer, stabiler Fingerabdruck (FNV-1a) für Umsätze ohne Kennung der Bank */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const isDate = (v: unknown): v is DateStr => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** Liest einen Umsatz; null, wenn Betrag oder Datum fehlen */
export function normalizeBankTx(raw: RawBankTx, accountUid: string): BankTx | null {
  const value = Number(String(raw.transaction_amount?.amount ?? '').replace(',', '.'));
  const date = [raw.booking_date, raw.value_date, raw.transaction_date].find(isDate);
  if (!Number.isFinite(value) || value === 0 || !date) return null;
  const debit = raw.credit_debit_indicator ? raw.credit_debit_indicator === 'DBIT' : value < 0;
  const name = clean(debit ? raw.creditor?.name : raw.debtor?.name);
  const text = (raw.remittance_information ?? []).map(clean).filter(Boolean).join(' ');
  const amount = Math.round(Math.abs(value) * 100) / 100;
  const own = clean(raw.entry_reference) || clean(raw.transaction_id);
  const ref = `${accountUid}:${own || fingerprint([date, debit ? '-' : '+', amount.toFixed(2), name, text].join('|'))}`;
  return { ref, date, type: debit ? 'Ausgabe' : 'Einnahme', amount, name, text, booked: !raw.status || raw.status === 'BOOK' };
}

/** „REWE SAGT DANKE“ → „Rewe Sagt Danke“; gemischte Schreibweise bleibt */
function tidy(text: string): string {
  if (text !== text.toUpperCase() || !/[A-ZÄÖÜ]{3}/.test(text)) return text;
  return text.toLowerCase().replace(/(^|[\s/&-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

/** Beschreibung der Buchung: Händler bzw. Gegenüber, sonst der Verwendungszweck */
export function describe(tx: Pick<BankTx, 'name' | 'text'>): string {
  // PayPal & Co.: der eigentliche Händler steht im Verwendungszweck („… Ihr Einkauf bei Spotify“)
  if (/paypal|klarna/i.test(tx.name)) {
    const m = /(?:Ihr Einkauf bei|Einkauf bei|Purchase at)\s+([^,.;/]+)/i.exec(tx.text);
    if (m) return tidy(m[1].trim()).slice(0, 60);
  }
  const base = tx.name || tx.text || 'Bankbuchung';
  return tidy(base.replace(/\s+(GmbH|AG|SE|KG|e\.?K\.?|UG|S\.?a\.?r\.?l\.?).*$/i, '')).slice(0, 60);
}

const KEYWORDS: [RegExp, string][] = [
  [/bafög|bafoeg|bundesverwaltungsamt/i, 'BAföG'],
  [/\b(lohn|gehalt|bezüge|verdienst)\b/i, 'Gehalt'],
  [/\bmiete\b|wohnheim|vonovia|wohnungsbau|hausverwaltung/i, 'Miete'],
  [/rewe|edeka|aldi|lidl|netto|penny|kaufland|tegut|alnatura|denns|mensa|bäckerei|baeckerei|lieferando|wolt/i, 'Lebensmittel'],
  [/spotify|netflix|disney|apple\.com\/bill|itunes|prime video|amazon prime|youtube|audible|icloud|chatgpt|dazn/i, 'Abos'],
  [/deutsche bahn|db vertrieb|\bbvg\b|\bmvg\b|\bhvv\b|\bvbb\b|\bkvb\b|flixbus|aral|shell|\besso\b|\btotal\b|jet tankstelle|\btier\b|\blime\b|\buber\b|\bbolt\b|miles mobility|share now/i, 'Mobilität'],
  [/apotheke|rossmann|\bdm\b|dm-drogerie|müller drogerie|arzt|praxis|\baok\b|techniker krankenkasse|\btk\b|barmer/i, 'Gesundheit'],
  [/zalando|h&m|\bzara\b|primark|about you|uniqlo|c&a|snipes/i, 'Kleidung'],
  [/universität|hochschule|semesterbeitrag|studierendenwerk|studentenwerk|thalia|hugendubel/i, 'Studium'],
  [/sparplan|trade republic|scalable|depot|tagesgeld/i, 'Sparen'],
  [/kino|cinema|steam|playstation|nintendo|xbox|eventim|ticketmaster|restaurant|bar\b|club/i, 'Freizeit'],
];

/** Kategorie raten: zuerst wie zuletzt beim selben Händler, sonst nach Stichwort */
export function guessCategory(tx: Pick<BankTx, 'name' | 'text' | 'type'>, history: Pick<Transaction, 'description' | 'category' | 'type'>[]): string {
  const description = describe(tx).toLowerCase();
  const same = [...history].reverse().find((h) => h.type === tx.type && h.description.trim().toLowerCase() === description && h.category);
  if (same) return same.category;
  const hay = `${tx.name} ${tx.text}`;
  for (const [re, category] of KEYWORDS) {
    if (category === 'Gehalt' || category === 'BAföG' ? tx.type === 'Einnahme' : tx.type === 'Ausgabe') {
      if (re.test(hay)) return category;
    }
  }
  return 'Sonstiges';
}

export const bankTxId = (ref: string) => `bank-${fingerprint(ref)}-${ref.length.toString(36)}`;

/** Tage zwischen zwei Daten (ohne Vorzeichen) */
function dayGap(a: DateStr, b: DateStr): number {
  return Math.abs(Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10)) - Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10))) / 86_400_000;
}

export interface BankImport {
  /** Neue Buchungen */
  add: Transaction[];
  /** Schon von Hand (oder als Dauerauftrag) eingetragene Buchungen, jetzt mit der Bank verknüpft */
  link: { id: string; bank: string }[];
  /** Verarbeitete Umsätze für `BankSettings.seen` */
  seen: Record<string, DateStr>;
}

/**
 * Übernimmt Umsätze eines Kontos. Gebuchte Umsätze werden zu Buchungen, außer
 * - sie wurden schon verarbeitet (auch wenn die Buchung später gelöscht wurde) oder
 * - es gibt schon eine passende Buchung von Hand (gleiche Art, gleicher Betrag, höchstens 4 Tage Abstand).
 */
export function importBankTxs(
  txs: BankTx[],
  existing: Transaction[],
  opts: { account: string; since: DateStr; seen: Record<string, DateStr> },
): BankImport {
  const add: Transaction[] = [];
  const link: BankImport['link'] = [];
  const seen: Record<string, DateStr> = {};
  const linked = new Set(existing.filter((t) => t.bank).map((t) => t.bank));
  const claimed = new Set<string>();
  const history = existing.slice();
  for (const tx of [...txs].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!tx.booked || tx.date < opts.since || opts.seen[tx.ref] || seen[tx.ref] || linked.has(tx.ref)) continue;
    seen[tx.ref] = tx.date;
    const match = existing.find(
      (t) => !t.bank && !claimed.has(t.id) && !t.id.startsWith('bank-') && t.type === tx.type && Math.abs(t.amount - tx.amount) < 0.005 && dayGap(t.date, tx.date) <= 4,
    );
    if (match) {
      claimed.add(match.id);
      link.push({ id: match.id, bank: tx.ref });
      continue;
    }
    const t: Transaction = {
      id: bankTxId(tx.ref),
      type: tx.type,
      description: describe(tx),
      amount: tx.amount,
      category: guessCategory(tx, history),
      account: opts.account,
      date: tx.date,
      bank: tx.ref,
    };
    add.push(t);
    history.push(t);
  }
  return { add, link, seen };
}

/** Verarbeitete Umsätze nur 120 Tage merken (so weit holt Daywerk nie zurück) */
export function pruneSeen(seen: Record<string, DateStr>, on: DateStr): Record<string, DateStr> {
  const limit = addDays(on, -120);
  return Object.fromEntries(Object.entries(seen).filter(([, d]) => d >= limit));
}

/**
 * Ab wann abholen: einige Tage vor dem letzten Abruf (Banken buchen nach), nie vor dem Start.
 * War der letzte Abruf unvollständig, wieder ab dessen Beginn, damit nichts verloren geht.
 */
export function fetchFrom(acc: { since: DateStr; lastSync?: string; resumeFrom?: DateStr }, on: DateStr): DateStr {
  const last = acc.lastSync ? acc.lastSync.slice(0, 10) : null;
  const from = acc.resumeFrom ?? (last ? addDays(last, -7) : acc.since);
  const floor = addDays(on, -90);
  const start = from < acc.since ? acc.since : from;
  return start < floor ? floor : start;
}

/** Automatisch höchstens alle 6 Stunden – Banken erlauben ohne dich nur 4 Abrufe am Tag */
export const AUTO_SYNC_MS = 6 * 60 * 60 * 1000;

export function dueForSync(bank: BankSettings | undefined, now: number): boolean {
  const active = bank?.accounts.filter((a) => a.enabled) ?? [];
  return active.some((a) => !a.lastSync || now - Date.parse(a.lastSync) >= AUTO_SYNC_MS);
}

/* ---------- Konten verbinden ---------- */

/** Ein Konto, wie die Funktion es nach dem Verbinden meldet */
export interface BankKonto {
  uid: string;
  iban: string;
  name: string;
  waehrung: string;
  /** identification_hash: gleich über alle Verbindungen zum selben Konto */
  hash?: string;
}

export interface BankVerbindung {
  id: string;
  bank: string;
  gueltig_bis: string | null;
  konten: BankKonto[];
}

const ibanKey = (iban: string) => iban.replace(/\s+/g, '').toUpperCase();

/** Dasselbe Konto? Beim Neu-Verbinden vergibt die Bank eine neue uid, Hash und IBAN bleiben. */
export function sameAccount(a: Pick<BankAccountLink, 'uid' | 'iban' | 'hash'>, k: BankKonto): boolean {
  if (a.uid === k.uid) return true;
  if (a.hash && k.hash) return a.hash === k.hash;
  return !!k.iban && ibanKey(a.iban) === ibanKey(k.iban);
}

/**
 * Konten einer Verbindung übernehmen: Bekannte Konten (auch aus einer älteren Verbindung)
 * ziehen um und behalten Einstellungen und feste Kennung, neue kommen aktiv ab Monatsanfang dazu.
 */
export function linkAccounts(bank: BankSettings | undefined, v: Pick<BankVerbindung, 'id' | 'konten'>, on: DateStr): BankSettings {
  const base = bank ?? { accounts: [], seen: {} };
  const taken = new Set<BankKonto>();
  const accounts = base.accounts.map((a) => {
    const k = v.konten.find((x) => !taken.has(x) && sameAccount(a, x));
    if (!k) return a;
    taken.add(k);
    const moved: BankAccountLink = { ...a, uid: k.uid, connection: v.id, key: a.key ?? a.uid, iban: k.iban || a.iban };
    if (k.hash) moved.hash = k.hash;
    if (moved.key === moved.uid) delete moved.key;
    return moved;
  });
  const since = `${on.slice(0, 7)}-01`;
  const fresh = v.konten
    .filter((k) => !taken.has(k))
    .map((k): BankAccountLink => ({
      uid: k.uid, connection: v.id, label: k.name, iban: k.iban, account: 'Girokonto', enabled: true, since, ...(k.hash ? { hash: k.hash } : {}),
    }));
  return { ...base, accounts: [...accounts, ...fresh] };
}

/** Vorsilbe der Umsatz-Kennungen eines Kontos (bleibt beim Neu-Verbinden gleich) */
export const accountKey = (a: Pick<BankAccountLink, 'uid' | 'key'>) => a.key ?? a.uid;

/** „DE12 3456 … 7890“ */
export function maskIban(iban: string): string {
  const s = iban.replace(/\s+/g, '');
  if (s.length < 8) return s;
  return `${s.slice(0, 4)} ${s.slice(4, 8)} … ${s.slice(-4)}`;
}

/** Tage bis der Zugriff abläuft (gerundet nach unten), null ohne Datum */
export function daysLeft(validUntil: string | null | undefined, now: number): number | null {
  if (!validUntil) return null;
  const t = Date.parse(validUntil);
  return Number.isFinite(t) ? Math.floor((t - now) / 86_400_000) : null;
}

/* ---------- Rückkehr von der Bank ---------- */

/** state: „app.<zufall>“ (iPhone-App, zurück über antonos://bank) oder „web.<zufall>“ */
export function newState(native: boolean): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `${native ? 'app' : 'web'}.${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export interface BankReturn {
  code?: string;
  state?: string;
  error?: string;
}

/** Liest code/state bzw. Fehler aus „?bank_code=…“ (Web) oder „antonos://bank?code=…“ (App) */
export function parseBankReturn(url: string): BankReturn | null {
  const q = url.indexOf('?');
  if (q < 0) return null;
  const p = new URLSearchParams(url.slice(q + 1).split('#')[0]);
  const code = p.get('bank_code') ?? (url.startsWith('antonos://bank') ? p.get('code') : null);
  const state = p.get('bank_state') ?? (url.startsWith('antonos://bank') ? p.get('state') : null);
  const error = p.get('bank_error') ?? (url.startsWith('antonos://bank') ? p.get('error') : null);
  if (!code && !error) return null;
  return { code: code ?? undefined, state: state ?? undefined, error: error ?? undefined };
}

const ERRORS: Record<string, string> = {
  schluessel_fehlt: 'Der Bank-Zugang ist noch nicht eingerichtet: In Supabase fehlen ENABLE_BANKING_APP_ID und ENABLE_BANKING_KEY.',
  schluessel_falsch: 'Der Schlüssel für Enable Banking passt nicht. Prüf ENABLE_BANKING_KEY und ENABLE_BANKING_APP_ID in Supabase.',
  nicht_angemeldet: 'Melde dich zuerst unter Einstellungen → Cloud an.',
  unbekannt: 'Dieses Konto gehört zu keiner deiner Verbindungen.',
  abgelaufen: 'Der Zugriff auf dein Konto ist abgelaufen. Verbinde die Bank neu.',
  zu_oft: 'Die Bank lässt gerade keine weiteren Abrufe zu. Später klappt es wieder.',
  abgebrochen: 'Die Verbindung wurde bei der Bank abgebrochen.',
  unvollstaendig: 'Die Bank hat nicht alle Umsätze auf einmal geliefert. Setz „Ab“ näher an heute und ruf noch mal ab.',
  ungueltig: 'Die Bank hat die Anfrage abgelehnt.',
  dienst: 'Enable Banking ist gerade nicht erreichbar. Versuch es später noch mal.',
};

export function bankError(code: string | undefined, status?: number): string {
  if (code && ERRORS[code]) return ERRORS[code];
  if (status === 404) return 'Die Funktion „bank“ ist in Supabase noch nicht veröffentlicht.';
  return 'Das hat nicht geklappt. Bist du online?';
}
