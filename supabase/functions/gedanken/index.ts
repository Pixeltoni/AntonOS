// Supabase-Funktion „gedanken“: Gedanken-Dump – zerlegt frei Gesprochenes oder Getipptes
// („morgen Mathe-Blatt abgeben, Freitag Kino mit Lea, Milch und Eier …“) mit Claude in einzelne
// Einträge für Daywerk. Angelegt wird erst in der App, was man abhakt (src/lib/braindump.ts).
// Braucht das Secret ANTHROPIC_API_KEY. Nur für angemeldete Konten, Tageskontingent über die
// RPC ki_kontingent (zusammen mit „lernkarten“).
// Neu veröffentlichen: `supabase functions deploy gedanken --no-verify-jwt` (prüft die Anmeldung selbst).
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const MODEL = 'claude-opus-5-5';
const PUBLISHABLE_KEY = 'sb_publishable_l3rkg588KOfoGH_SQMSwfA_waP0u23E';
const ORIGINS = [/^https:\/\/pixeltoni\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, /^capacitor:\/\/localhost$/];
/** Anfragen pro Konto und Tag – zählt zusammen mit den Lernkarten (Tabelle ki_nutzung) */
const DAILY_LIMIT = 30;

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

/** So viel Text wird angenommen – gleich halten mit MAX_DUMP_CHARS in src/lib/braindump.ts */
const MAX_TEXT = 6000;

/** Was zurückkommt – gleich halten mit `DumpEntry` in src/lib/braindump.ts */
const ENTRY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['art', 'titel', 'datum', 'uhrzeit', 'ende', 'ort', 'betrag', 'kategorie', 'artikel', 'kurs', 'gewohnheit', 'menge', 'wichtig', 'abends', 'text'],
  properties: {
    art: { type: 'string', enum: ['aufgabe', 'erinnerung', 'termin', 'einkauf', 'ausgabe', 'einnahme', 'gewohnheit', 'notiz'] },
    titel: { type: 'string', description: 'Kurz und klar, wie man es in eine Liste schreibt, z. B. „Mathe-Blatt abgeben“, „Kino mit Lea“, „Mensa“' },
    datum: { type: 'string', description: 'YYYY-MM-DD, aus „morgen“, „Freitag“ usw. ausgerechnet; leer, wenn kein Tag genannt' },
    uhrzeit: { type: 'string', description: 'HH:MM im 24-Stunden-Format; leer, wenn keine Uhrzeit genannt' },
    ende: { type: 'string', description: 'Endzeit HH:MM bei Terminen, sonst leer' },
    ort: { type: 'string', description: 'Ort bei Terminen, sonst leer' },
    betrag: { type: 'number', description: 'Euro bei Ausgaben und Einnahmen, sonst 0' },
    kategorie: { type: 'string', description: 'Bei Geld genau eine der mitgeschickten Kategorien, sonst leer' },
    artikel: {
      type: 'array',
      description: 'Bei Einkauf: jeder Artikel einzeln, sonst leer',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'menge'],
        properties: { name: { type: 'string' }, menge: { type: 'string', description: 'z. B. „6“, „500 g“; leer, wenn keine Menge' } },
      },
    },
    kurs: { type: 'string', description: 'Passender Kurs aus der Liste, sonst leer' },
    gewohnheit: { type: 'string', description: 'Bei art „gewohnheit“: genau der Name aus der Liste' },
    menge: { type: 'number', description: 'Menge bei Gewohnheiten (z. B. 0.5 für einen halben Liter), sonst 0' },
    wichtig: { type: 'boolean' },
    abends: { type: 'boolean', description: 'Aufgabe für heute Abend' },
    text: { type: 'string', description: 'Bei Notizen der ganze Gedanke, sonst leer' },
  },
};

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['eintraege'],
  properties: { eintraege: { type: 'array', items: ENTRY_SCHEMA } },
};

const SYSTEM = `Du sortierst für die Organizer-App Daywerk, was jemand frei heraus gesagt oder getippt hat (oft per Spracheingabe, mit Füllwörtern und Versprechern).
Zerlege den Text in einzelne Einträge. Ein Gedanke = ein Eintrag; mehrere Einkaufsartikel gehören in EINEN Eintrag „einkauf“.
- aufgabe: etwas, das zu erledigen ist. erinnerung: eine Aufgabe, an die zu einer bestimmten Uhrzeit erinnert werden soll („erinnere mich“, „denk dran um …“).
- termin: etwas mit festem Tag (und meist Uhrzeit), bei dem man irgendwo ist oder mit jemandem verabredet ist.
- einkauf: Dinge, die man kaufen will. ausgabe/einnahme: Geld, das schon geflossen ist („gestern 12 Euro Mensa“).
- gewohnheit: nur wenn etwas klar zu einer der mitgeschickten Gewohnheiten passt und schon erledigt ist.
- notiz: Ideen und Gedanken, die man festhalten will, aber nicht erledigen muss.
Rechne Tage relativ zum mitgeschickten Datum aus („morgen“, „Freitag“ = der nächste Freitag, „nächste Woche“ = Montag nächster Woche). Erfinde nichts dazu, lass Felder ohne Angabe leer bzw. 0. Titel auf Deutsch, kurz, ohne „ich muss“. Ist nichts Brauchbares dabei, gib eine leere Liste zurück.`;

/** Etwas unter dem Zeitlimit der Funktion (150 s) */
const TIMEOUT_MS = 90_000;

const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 80)).slice(0, 40) : []);

Deno.serve(async (req: Request) => {
  const headers = cors(req.headers.get('Origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return json({ fehler: 'Nur POST' }, 405, headers);

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ fehler: 'schluessel_fehlt' }, 503, headers);

  // Erst den Text prüfen, damit leere Anfragen kein Kontingent kosten
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ fehler: 'ungueltig' }, 400, headers);
  }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return json({ fehler: 'kein_text' }, 400, headers);
  if (text.length > MAX_TEXT) return json({ fehler: 'zu_lang' }, 413, headers);
  const heute = typeof body.heute === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.heute) ? body.heute : new Date().toISOString().slice(0, 10);
  const wochentag = typeof body.wochentag === 'string' ? body.wochentag.slice(0, 12) : '';
  const uhrzeit = typeof body.uhrzeit === 'string' && /^\d{2}:\d{2}$/.test(body.uhrzeit) ? body.uhrzeit : '';

  // Anmeldung prüfen und Tageskontingent zählen
  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  const url = Deno.env.get('SUPABASE_URL');
  if (!token || !url) return json({ fehler: 'nicht_angemeldet' }, 401, headers);
  const service = secretKey();
  if (!service) return json({ fehler: 'kontingent_unbekannt' }, 500, headers);
  const supabase = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: who, error: authError } = await supabase.auth.getUser(token);
  if (authError || !who?.user) return json({ fehler: 'nicht_angemeldet' }, 401, headers);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: ok, error: quotaError } = await admin.rpc('ki_kontingent', { nutzer: who.user.id, grenze: DAILY_LIMIT });
  if (quotaError) return json({ fehler: 'kontingent_unbekannt' }, 500, headers);
  if (!ok) return json({ fehler: 'kontingent_aufgebraucht' }, 429, headers);

  const context = [
    `Heute ist ${wochentag ? `${wochentag}, ` : ''}${heute}${uhrzeit ? `, ${uhrzeit} Uhr` : ''}.`,
    `Kurse: ${strList(body.kurse).join(', ') || 'keine'}`,
    `Gewohnheiten: ${strList(body.gewohnheiten).join(', ') || 'keine'}`,
    `Kategorien für Geld: ${strList(body.kategorien).join(', ') || 'Sonstiges'}`,
  ].join('\n');

  const client = new Anthropic({ apiKey });
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const message = await client.beta.messages
      .stream(
        {
          model: MODEL,
          max_tokens: 8000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: SYSTEM,
          output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
          messages: [{ role: 'user', content: `${context}\n\nDas wurde gesagt:\n<gesagt>\n${text}\n</gesagt>` }],
        },
        { signal: abort.signal },
      )
      .finalMessage();

    if (message.stop_reason === 'refusal') return json({ fehler: 'abgelehnt' }, 422, headers);
    if (message.stop_reason === 'max_tokens') return json({ fehler: 'zu_lang' }, 502, headers);
    const out = message.content.find((b) => b.type === 'text');
    if (!out || out.type !== 'text') return json({ fehler: 'keine_antwort' }, 502, headers);
    return json(JSON.parse(out.text), 200, headers);
  } catch (e) {
    if (abort.signal.aborted || e instanceof Anthropic.APIUserAbortError) return json({ fehler: 'zeit' }, 504, headers);
    if (e instanceof Anthropic.AuthenticationError) return json({ fehler: 'schluessel_falsch' }, 503, headers);
    if (e instanceof Anthropic.RateLimitError) return json({ fehler: 'ueberlastet' }, 429, headers);
    if (e instanceof Anthropic.APIError) return json({ fehler: 'dienst', detail: String(e.status) }, 502, headers);
    return json({ fehler: 'dienst' }, 502, headers);
  } finally {
    clearTimeout(timer);
  }
});
