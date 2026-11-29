// Supabase-Funktion „bank“: Konto automatisch über Enable Banking (PSD2, nur lesend).
// Braucht die Secrets ENABLE_BANKING_APP_ID (Kennung der Anwendung) und ENABLE_BANKING_KEY
// (ganzer Inhalt der .pem-Datei) unter Supabase → Edge Functions → Secrets.
// Zugangsdaten zur Bank (session_id) liegen nur in der Tabelle bank_verbindungen und verlassen
// den Server nie; die App bekommt nur Konten und Umsätze (SQL in supabase/migrations/…_bankabgleich.sql).
// Neu veröffentlichen: `supabase functions deploy bank --no-verify-jwt` (prüft die Anmeldung selbst).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.119.2';

const API = 'https://api.enablebanking.com';
const PUBLISHABLE_KEY = 'sb_publishable_l3rkg588KOfoGH_SQMSwfA_waP0u23E';
const ORIGINS = [/^https:\/\/pixeltoni\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, /^capacitor:\/\/localhost$/];
/** Nur diese Rücksprungadresse ist bei Enable Banking eingetragen */
const REDIRECTS = ['https://pixeltoni.github.io/AntonOS/bank.html'];
const COUNTRY = 'DE';
const MAX_DAYS = 180;
const MAX_PAGES = 25;

function cors(origin: string | null): Record<string, string> {
  const allowed = origin !== null && ORIGINS.some((o) => o.test(origin)) ? origin : 'https://pixeltoni.github.io';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'apikey, content-type, x-client-info, authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

/** Geheimer Server-Schlüssel: neue Form (SUPABASE_SECRET_KEYS), sonst der alte service_role-Schlüssel */
function secretKey(): string | undefined {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    if (keys.default) return keys.default;
  } catch {
    // nicht gesetzt oder kein JSON
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
}

/* ---------- Anmeldung bei Enable Banking (JWT mit RS256) ---------- */

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function derLength(n: number): number[] {
  if (n < 0x80) return [n];
  if (n < 0x100) return [0x81, n];
  return [0x82, n >> 8, n & 0xff];
}

/** PKCS#1 („BEGIN RSA PRIVATE KEY“) in PKCS#8 verpacken, das WebCrypto versteht */
function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array {
  const algorithm = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octet = [0x04, ...derLength(pkcs1.length)];
  const body = [0x02, 0x01, 0x00, ...algorithm, ...octet];
  const total = body.length + pkcs1.length;
  const out = new Uint8Array([0x30, ...derLength(total), ...body, ...pkcs1]);
  return out;
}

let cachedKey: { pem: string; key: CryptoKey } | null = null;

async function privateKey(pem: string): Promise<CryptoKey> {
  if (cachedKey?.pem === pem) return cachedKey.key;
  const text = pem.replace(/\\n/g, '\n');
  const pkcs1 = /BEGIN RSA PRIVATE KEY/.test(text);
  const b64 = text.replace(/-----(BEGIN|END)[^-]*-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const bytes = new Uint8Array(pkcs1 ? pkcs1ToPkcs8(der) : der);
  const key = await crypto.subtle.importKey('pkcs8', bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  cachedKey = { pem, key };
  return key;
}

async function bankJwt(appId: string, pem: string): Promise<string> {
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const now = Math.floor(Date.now() / 1000);
  const data = `${enc({ typ: 'JWT', alg: 'RS256', kid: appId })}.${enc({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 })}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await privateKey(pem), new TextEncoder().encode(data));
  return `${data}.${b64url(new Uint8Array(sig))}`;
}

class BankError extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

async function bankApi<T>(jwt: string, path: string, init: { method?: string; body?: unknown; psu?: Record<string, string> } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', Accept: 'application/json', ...(init.psu ?? {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const body = await res.json().catch(() => null);
  if (res.ok) return body as T;
  const text = JSON.stringify(body ?? '').toLowerCase();
  if (res.status === 401 && /jwt|signature|kid|application/.test(text)) throw new BankError('schluessel_falsch', 503);
  if (path.startsWith('/accounts/') && (res.status === 401 || res.status === 403 || /expired|revoked|closed_session/.test(text))) throw new BankError('abgelaufen', 410);
  if (res.status === 429 || /rate_limit|ratelimit/.test(text)) throw new BankError('zu_oft', 429);
  if (res.status >= 400 && res.status < 500) throw new BankError('ungueltig', 400);
  throw new BankError('dienst', 502);
}

/* ---------- Typen der Antworten (Auszug) ---------- */

interface Aspsp {
  name: string;
  country: string;
  logo?: string;
  maximum_consent_validity?: number;
  psu_types?: string[];
}

interface SessionAccount {
  uid: string;
  account_id?: { iban?: string };
  name?: string;
  product?: string;
  details?: string;
  currency?: string;
  /** Gleich über alle Verbindungen zum selben Konto (die uid wechselt beim Neu-Verbinden) */
  identification_hash?: string;
}

/** Gleich halten mit BankKonto in src/lib/bank.ts */
interface Konto {
  uid: string;
  iban: string;
  name: string;
  waehrung: string;
  hash?: string;
}

const kontoAus = (a: SessionAccount): Konto => ({
  uid: a.uid,
  iban: a.account_id?.iban ?? '',
  name: a.name || a.product || a.details || 'Konto',
  waehrung: a.currency ?? 'EUR',
  ...(a.identification_hash ? { hash: a.identification_hash } : {}),
});

/** Nur die Felder, die die App braucht (gleich halten mit RawBankTx in src/lib/bank.ts) */
function umsatzAus(t: Record<string, unknown>) {
  const pick = (o: unknown) => (o && typeof o === 'object' ? { name: (o as { name?: unknown }).name ?? null } : null);
  return {
    entry_reference: t.entry_reference ?? null,
    transaction_id: t.transaction_id ?? null,
    transaction_amount: t.transaction_amount ?? null,
    credit_debit_indicator: t.credit_debit_indicator ?? null,
    status: t.status ?? null,
    booking_date: t.booking_date ?? null,
    value_date: t.value_date ?? null,
    transaction_date: t.transaction_date ?? null,
    creditor: pick(t.creditor),
    debtor: pick(t.debtor),
    remittance_information: Array.isArray(t.remittance_information) ? t.remittance_information : [],
  };
}

const BALANCE_ORDER = ['CLBD', 'ITBD', 'CLAV', 'ITAV', 'XPCD', 'OPBD'];

/* ---------- Aktionen ---------- */

type Ctx = { jwt: string; user: string; admin: SupabaseClient; psu: Record<string, string> };

async function verbindung(ctx: Ctx, id: unknown) {
  if (typeof id !== 'string') throw new BankError('unbekannt', 404);
  const { data } = await ctx.admin.from('bank_verbindungen').select('*').eq('id', id).eq('user_id', ctx.user).maybeSingle();
  if (!data) throw new BankError('unbekannt', 404);
  return data as { id: string; session_id: string; bank: string; gueltig_bis: string | null; konten: Konto[] };
}

const ohneGeheimnis = (v: { id: string; bank: string; gueltig_bis: string | null; konten: Konto[]; created_at?: string }) => ({
  id: v.id,
  bank: v.bank,
  gueltig_bis: v.gueltig_bis,
  konten: v.konten,
  erstellt: v.created_at ?? null,
});

async function handle(ctx: Ctx, body: Record<string, unknown>): Promise<unknown> {
  switch (body.aktion) {
    case 'banken': {
      const r = await bankApi<{ aspsps: Aspsp[] }>(ctx.jwt, `/aspsps?country=${COUNTRY}`);
      return {
        banken: (r.aspsps ?? [])
          .filter((a) => !a.psu_types || a.psu_types.includes('personal'))
          .map((a) => ({ name: a.name, logo: a.logo ?? null })),
      };
    }
    case 'start': {
      const bank = typeof body.bank === 'string' ? body.bank : '';
      const state = typeof body.state === 'string' ? body.state.slice(0, 80) : '';
      const redirect = typeof body.zurueck === 'string' ? body.zurueck : '';
      if (!bank || !state || !REDIRECTS.includes(redirect)) throw new BankError('ungueltig', 400);
      const list = await bankApi<{ aspsps: Aspsp[] }>(ctx.jwt, `/aspsps?country=${COUNTRY}`);
      const aspsp = list.aspsps?.find((a) => a.name === bank);
      if (!aspsp) throw new BankError('ungueltig', 400);
      const days = Math.min(MAX_DAYS, Math.floor((aspsp.maximum_consent_validity ?? 90 * 86400) / 86400));
      const validUntil = new Date(Date.now() + days * 86_400_000).toISOString();
      const r = await bankApi<{ url: string }>(ctx.jwt, '/auth', {
        method: 'POST',
        body: { access: { valid_until: validUntil }, aspsp: { name: aspsp.name, country: aspsp.country }, state, redirect_url: redirect, psu_type: 'personal' },
        psu: ctx.psu,
      });
      return { url: r.url };
    }
    case 'abschluss': {
      const code = typeof body.code === 'string' ? body.code : '';
      if (!code) throw new BankError('ungueltig', 400);
      const s = await bankApi<{ session_id: string; accounts?: SessionAccount[]; aspsp?: { name?: string }; access?: { valid_until?: string } }>(ctx.jwt, '/sessions', {
        method: 'POST',
        body: { code },
        psu: ctx.psu,
      });
      const row = {
        user_id: ctx.user,
        bank: s.aspsp?.name ?? 'Bank',
        session_id: s.session_id,
        gueltig_bis: s.access?.valid_until ?? null,
        konten: (s.accounts ?? []).filter((a) => a.uid).map(kontoAus),
      };
      const { data, error } = await ctx.admin.from('bank_verbindungen').insert(row).select('*').single();
      if (error || !data) throw new BankError('dienst', 500);
      return { verbindung: ohneGeheimnis(data) };
    }
    case 'liste': {
      const { data } = await ctx.admin.from('bank_verbindungen').select('id, bank, gueltig_bis, konten, created_at').eq('user_id', ctx.user).order('created_at');
      return { verbindungen: (data ?? []).map(ohneGeheimnis) };
    }
    case 'umsaetze': {
      const v = await verbindung(ctx, body.verbindung);
      const uid = typeof body.konto === 'string' ? body.konto : '';
      if (!v.konten.some((k) => k.uid === uid)) throw new BankError('unbekannt', 404);
      const from = typeof body.ab === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.ab) ? body.ab : new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
      const psu = body.anwesend === true ? ctx.psu : {};
      const umsaetze: unknown[] = [];
      let key: string | undefined;
      // Höchstens MAX_PAGES Seiten und 100 s, damit die Antwort unter dem 150-s-Limit bleibt
      const until = Date.now() + 100_000;
      for (let page = 0; page < MAX_PAGES && (page === 0 || Date.now() < until); page++) {
        const q = new URLSearchParams({ date_from: from });
        if (key) q.set('continuation_key', key);
        const r = await bankApi<{ transactions?: Record<string, unknown>[]; continuation_key?: string }>(ctx.jwt, `/accounts/${encodeURIComponent(uid)}/transactions?${q}`, { psu });
        umsaetze.push(...(r.transactions ?? []).map(umsatzAus));
        key = r.continuation_key || undefined;
        if (!key) break;
      }
      // Noch ein Schlüssel nach der letzten Seite: nicht alles da, die App holt dann wieder ab demselben Tag
      const vollstaendig = !key;
      let saldo: { betrag: number; datum: string | null } | null = null;
      try {
        const b = await bankApi<{ balances?: { balance_amount?: { amount?: string }; balance_type?: string; reference_date?: string }[] }>(ctx.jwt, `/accounts/${encodeURIComponent(uid)}/balances`, { psu });
        const list = b.balances ?? [];
        const rank = (t?: string) => {
          const i = BALANCE_ORDER.indexOf(t ?? '');
          return i < 0 ? 99 : i;
        };
        const best = [...list].sort((x, y) => rank(x.balance_type) - rank(y.balance_type))[0];
        const amount = Number(best?.balance_amount?.amount);
        if (best && Number.isFinite(amount)) saldo = { betrag: amount, datum: best.reference_date ?? null };
      } catch {
        // Kontostand ist nett, aber nicht nötig
      }
      return { umsaetze, saldo, vollstaendig };
    }
    case 'trennen': {
      const v = await verbindung(ctx, body.verbindung);
      try {
        await bankApi(ctx.jwt, `/sessions/${encodeURIComponent(v.session_id)}`, { method: 'DELETE' });
      } catch {
        // Bei der Bank schon abgelaufen: trotzdem hier löschen
      }
      await ctx.admin.from('bank_verbindungen').delete().eq('id', v.id).eq('user_id', ctx.user);
      return { ok: true };
    }
    default:
      throw new BankError('ungueltig', 400);
  }
}

Deno.serve(async (req: Request) => {
  const headers = cors(req.headers.get('Origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return json({ fehler: 'ungueltig' }, 405, headers);

  const appId = Deno.env.get('ENABLE_BANKING_APP_ID')?.trim();
  const pem = Deno.env.get('ENABLE_BANKING_KEY');
  const url = Deno.env.get('SUPABASE_URL');
  const service = secretKey();
  if (!appId || !pem || !url || !service) return json({ fehler: 'schluessel_fehlt' }, 503, headers);

  // Anmeldung prüfen
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ fehler: 'nicht_angemeldet' }, 401, headers);
  const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: who, error: authError } = await client.auth.getUser(token);
  if (authError || !who?.user) return json({ fehler: 'nicht_angemeldet' }, 401, headers);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ fehler: 'ungueltig' }, 400, headers);
  }

  // Wenn du selbst gerade abrufst, zählt das bei der Bank nicht gegen die 4 Hintergrund-Abrufe am Tag
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  const psu: Record<string, string> = {};
  if (ip) psu['Psu-Ip-Address'] = ip;
  const ua = req.headers.get('user-agent');
  if (ua) psu['Psu-User-Agent'] = ua.slice(0, 200);

  try {
    const jwt = await bankJwt(appId, pem);
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    return json(await handle({ jwt, user: who.user.id, admin, psu }, body), 200, headers);
  } catch (e) {
    if (e instanceof BankError) return json({ fehler: e.code }, e.status, headers);
    if (e instanceof DOMException || (e instanceof Error && /key|atob|decode/i.test(e.message))) return json({ fehler: 'schluessel_falsch' }, 503, headers);
    return json({ fehler: 'dienst' }, 502, headers);
  }
});
