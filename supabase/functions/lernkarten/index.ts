// Supabase-Funktion „lernkarten“: macht aus Vorlesungsfolien (PDF) oder Fotos vom Skript
// Lernkarten, eine kurze Zusammenfassung und eine Probeklausur – mit Claude.
// Braucht das Secret ANTHROPIC_API_KEY (Supabase → Edge Functions → Secrets).
// Nur für angemeldete Konten, mit Tageskontingent (RPC ki_kontingent, SQL in supabase/migrations/…_ki_kontingent.sql).
// Neu veröffentlichen: `supabase functions deploy lernkarten --no-verify-jwt` (prüft die Anmeldung selbst).
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const MODEL = 'claude-opus-5-5';
const PUBLISHABLE_KEY = 'sb_publishable_l3rkg588KOfoGH_SQMSwfA_waP0u23E';
const ORIGINS = [/^https:\/\/pixeltoni\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, /^capacitor:\/\/localhost$/];
/** Anfragen pro Konto und Tag (ein Durchgang sind zwei: Karten und Klausur) */
const DAILY_LIMIT = 30;
/** Base64-Zeichen insgesamt (≈ 21 MB Datei); die API nimmt bis 32 MB je Anfrage */
const MAX_BASE64 = 28_000_000;
const MAX_IMAGES = 20;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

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

/** Was zurückkommt – gleich halten mit `CardsPart`/`ExamPart` in src/lib/slidecards.ts */
const CARDS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['titel', 'zusammenfassung', 'karten'],
  properties: {
    titel: { type: 'string', description: 'Kurzer Titel der Einheit, z. B. „VL 7 Stetigkeit“' },
    zusammenfassung: {
      type: 'array',
      description: 'Die wichtigsten Aussagen als kurze Stichpunkte (8 bis 15)',
      items: { type: 'string' },
    },
    karten: {
      type: 'array',
      description: 'Lernkarten: eine Frage oder ein Begriff vorne, eine knappe, vollständige Antwort hinten',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['frage', 'antwort'],
        properties: { frage: { type: 'string' }, antwort: { type: 'string' } },
      },
    },
  },
};

const EXAM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['minuten', 'aufgaben'],
  properties: {
    minuten: { type: 'integer', description: 'Bearbeitungszeit in Minuten' },
    aufgaben: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['aufgabe', 'loesung', 'punkte'],
        properties: {
          aufgabe: { type: 'string' },
          loesung: { type: 'string', description: 'Musterlösung mit den Punkten, die es dafür gibt' },
          punkte: { type: 'integer' },
        },
      },
    },
  },
};

const BASE = `Du hilfst einer Studentin bzw. einem Studenten, aus Vorlesungsfolien oder Fotos vom Skript zu lernen.
Lies das ganze Material. Schreib in der Sprache des Materials (meist Deutsch). Formeln als gut lesbarer Text mit Unicode (z. B. f(x) = x², ∀ε > 0, ∫ f dx), kein LaTeX.`;

/** Zwei Teile, die die App gleichzeitig anfragt: so bleibt jede Antwort unter dem Zeitlimit der Funktion */
const PARTS = {
  karten: {
    schema: CARDS_SCHEMA,
    system: `${BASE}
Erstelle daraus:
- Lernkarten (je nach Umfang etwa 15 bis 40): Jede Karte prüft genau eine Sache – Definition, Satz, Zusammenhang, Rechenweg oder typischer Fehler. Vorne eine klare Frage, hinten eine knappe, vollständige Antwort, die man ohne die Folien versteht. Keine Karten zu Organisatorischem (Termine, Literaturlisten, Folientitel).
- Eine Zusammenfassung in 8 bis 15 Stichpunkten.
Ist das Material unleserlich oder kein Lernstoff, gib leere Listen zurück und schreib das in den Titel.`,
    task: 'Erstelle Lernkarten und Zusammenfassung zu diesem Material.',
  },
  klausur: {
    schema: EXAM_SCHEMA,
    system: `${BASE}
Erstelle daraus eine Probeklausur im Stil einer Uni-Klausur: 6 bis 12 Aufgaben (Verständnis, Rechnen, Begründen, Anwenden – keine reinen Abfragen von Folientiteln), jede mit Punkten und knapper Musterlösung, die zeigt, wofür es die Punkte gibt. Bearbeitungszeit passend zum Umfang, meist 30 bis 90 Minuten.
Ist das Material unleserlich oder kein Lernstoff, gib eine leere Aufgabenliste zurück.`,
    task: 'Erstelle eine Probeklausur zu diesem Material.',
  },
} as const;

/** Etwas unter dem Zeitlimit der Funktion (150 s), damit noch eine saubere Antwort rausgeht */
const TIMEOUT_MS = 140_000;

type Body = {
  teil?: unknown;
  kurs?: unknown;
  hinweis?: unknown;
  pdf?: unknown;
  bilder?: unknown;
};

Deno.serve(async (req: Request) => {
  const headers = cors(req.headers.get('Origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return json({ fehler: 'Nur POST' }, 405, headers);

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ fehler: 'schluessel_fehlt' }, 503, headers);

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
  // Kontingent zählt nur der Server (service_role), Konten können die RPC nicht selbst aufrufen
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: ok, error: quotaError } = await admin.rpc('ki_kontingent', { nutzer: who.user.id, grenze: DAILY_LIMIT });
  if (quotaError) return json({ fehler: 'kontingent_unbekannt' }, 500, headers);
  if (!ok) return json({ fehler: 'kontingent_aufgebraucht' }, 429, headers);

  // Material prüfen
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ fehler: 'ungueltig' }, 400, headers);
  }
  const part = body.teil === 'klausur' ? PARTS.klausur : PARTS.karten;
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  let size = 0;
  if (typeof body.pdf === 'string' && body.pdf) {
    size += body.pdf.length;
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: body.pdf } });
  }
  if (Array.isArray(body.bilder)) {
    for (const b of body.bilder.slice(0, MAX_IMAGES)) {
      const img = b as { media_type?: unknown; data?: unknown };
      if (typeof img?.data !== 'string' || typeof img.media_type !== 'string' || !IMAGE_TYPES.has(img.media_type)) continue;
      size += img.data.length;
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: img.media_type as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif', data: img.data },
      });
    }
  }
  if (!content.length) return json({ fehler: 'kein_material' }, 400, headers);
  if (size > MAX_BASE64) return json({ fehler: 'zu_gross' }, 413, headers);

  const kurs = typeof body.kurs === 'string' ? body.kurs.slice(0, 120) : '';
  const hinweis = typeof body.hinweis === 'string' ? body.hinweis.slice(0, 500) : '';
  content.push({
    type: 'text',
    text: [
      kurs ? `Kurs: ${kurs}` : '',
      hinweis ? `Wunsch der Studentin bzw. des Studenten: ${hinweis}` : '',
      part.task,
    ].filter(Boolean).join('\n'),
  });

  const client = new Anthropic({ apiKey });
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const message = await client.beta.messages
      .stream(
        {
          model: MODEL,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: part.system,
          output_config: { effort: 'medium', format: { type: 'json_schema', schema: part.schema } },
          messages: [{ role: 'user', content }],
        },
        { signal: abort.signal },
      )
      .finalMessage();

    if (message.stop_reason === 'refusal') return json({ fehler: 'abgelehnt' }, 422, headers);
    if (message.stop_reason === 'max_tokens') return json({ fehler: 'zu_lang' }, 502, headers);
    const text = message.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') return json({ fehler: 'keine_antwort' }, 502, headers);
    return json(JSON.parse(text.text), 200, headers);
  } catch (e) {
    if (abort.signal.aborted || e instanceof Anthropic.APIUserAbortError) return json({ fehler: 'zeit' }, 504, headers);
    if (e instanceof Anthropic.AuthenticationError) return json({ fehler: 'schluessel_falsch' }, 503, headers);
    if (e instanceof Anthropic.RateLimitError) return json({ fehler: 'ueberlastet' }, 429, headers);
    if (e instanceof Anthropic.BadRequestError) return json({ fehler: 'ungueltig', detail: e.message.slice(0, 300) }, 400, headers);
    if (e instanceof Anthropic.APIError) return json({ fehler: 'dienst', detail: String(e.status) }, 502, headers);
    return json({ fehler: 'dienst' }, 502, headers);
  } finally {
    clearTimeout(timer);
  }
});
