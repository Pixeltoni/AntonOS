// Supabase-Funktion „claude“: MCP-Server (Model Context Protocol, Streamable HTTP), über den Claude
// Einträge in Daywerk anlegt – als eigener Connector in Antons Claude-Konto, auch in der Claude-App.
// Anmeldung per OAuth 2.1 über Supabase Auth (Authentication > OAuth Server, Freigabe-Seite
// public/oauth/consent → #/claude-freigabe). Geschrieben wird mit dem Token des Nutzers (RLS) in
// den Datenblock user_data; die Geräte holen die Änderung beim nächsten Abgleich (Sync 2.0).
// Werkzeuge und Logik in src/lib/claudetools.ts.
// Neu veröffentlichen: `supabase functions deploy claude --no-verify-jwt` (prüft die Anmeldung selbst).
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { INSTRUCTIONS, runTool, ToolInputError, TOOLS, type ToolData } from '../../../src/lib/claudetools.ts';

const PUBLISHABLE_KEY = 'sb_publishable_l3rkg588KOfoGH_SQMSwfA_waP0u23E';
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
/** So oft wird bei gleichzeitigem Speichern eines Geräts neu gelesen */
const RETRIES = 3;

const base = () => (Deno.env.get('SUPABASE_URL') ?? 'https://nvbavfkkzipphcxoujhz.supabase.co').replace(/\/$/, '');
const resource = () => `${base()}/functions/v1/claude`;
const metadataUrl = () => `${resource()}/.well-known/oauth-protected-resource`;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, ...extra, 'Content-Type': 'application/json; charset=utf-8' } });
}

function unauthorized(reason: string): Response {
  return json({ error: 'invalid_token', error_description: reason }, 401, {
    'WWW-Authenticate': `Bearer error="invalid_token", error_description="${reason}", resource_metadata="${metadataUrl()}"`,
  });
}

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const reply = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
const failure = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

type Db = ReturnType<typeof createClient>;

/** Werkzeug ausführen: lesen, ändern, nur speichern, wenn kein Gerät dazwischen gespeichert hat */
async function callTool(db: Db, userId: string, name: string, args: unknown) {
  for (let attempt = 0; attempt < RETRIES; attempt++) {
    const { data: row, error } = await db.from('user_data').select('data, updated_at').eq('user_id', userId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return { isError: true, text: 'Daywerk hat noch keine Daten in der Cloud. Bitte einmal in der App mit dem Konto anmelden.' };
    let result;
    try {
      result = runTool(name, args, row.data as ToolData, new Date(), () => crypto.randomUUID());
    } catch (e) {
      if (e instanceof ToolInputError) return { isError: true, text: e.message };
      throw e;
    }
    if (!result.data) return { isError: false, text: result.text };
    const { data: saved, error: err } = await db
      .from('user_data')
      .update({ data: result.data })
      .eq('user_id', userId)
      .eq('updated_at', row.updated_at)
      .select('updated_at');
    if (err) throw new Error(err.message);
    if (saved && saved.length) return { isError: false, text: result.text };
  }
  return { isError: true, text: 'Daywerk speichert gerade auf einem anderen Gerät – bitte gleich noch einmal versuchen.' };
}

async function handle(msg: Rpc, db: Db, userId: string): Promise<unknown | null> {
  const id = msg.id;
  // Mitteilungen (ohne id) brauchen keine Antwort
  if (id === undefined) return null;
  switch (msg.method) {
    case 'initialize': {
      const wanted = String(msg.params?.protocolVersion ?? '');
      return reply(id, {
        protocolVersion: VERSIONS.includes(wanted) ? wanted : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'daywerk', title: 'Daywerk', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return reply(id, {});
    case 'tools/list':
      return reply(id, { tools: TOOLS });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      if (!TOOLS.some((t) => t.name === name)) return failure(id, -32602, `Unbekanntes Werkzeug: ${name}`);
      const out = await callTool(db, userId, name, msg.params?.arguments ?? {});
      return reply(id, { content: [{ type: 'text', text: out.text }], isError: out.isError });
    }
    case 'resources/list':
      return reply(id, { resources: [] });
    case 'prompts/list':
      return reply(id, { prompts: [] });
    default:
      return failure(id, -32601, `Unbekannte Methode: ${msg.method}`);
  }
}

Deno.serve(async (req) => {
  const path = new URL(req.url).pathname;
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  // Wo Claude die Anmeldung findet (RFC 9728)
  if (path.endsWith('/.well-known/oauth-protected-resource')) {
    return json({
      resource: resource(),
      authorization_servers: [`${base()}/auth/v1`],
      bearer_methods_supported: ['header'],
      resource_name: 'Daywerk',
    });
  }

  if (req.method !== 'POST') return json({ error: 'Nur POST (MCP Streamable HTTP, ohne SSE).' }, 405, { Allow: 'POST, OPTIONS' });

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return unauthorized('Anmeldung fehlt');
  const db = createClient(base(), Deno.env.get('SUPABASE_ANON_KEY') ?? PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: who, error: authError } = await db.auth.getUser(token);
  if (authError || !who?.user) return unauthorized('Anmeldung abgelaufen');

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(failure(null, -32700, 'Kein gültiges JSON'), 400);
  }

  try {
    if (Array.isArray(body)) {
      // Nacheinander, damit sich Schreibzugriffe nicht gegenseitig verdrängen
      const out: unknown[] = [];
      for (const m of body) {
        const r = await handle(m as Rpc, db, who.user.id);
        if (r !== null) out.push(r);
      }
      return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
    }
    const out = await handle(body as Rpc, db, who.user.id);
    return out === null ? new Response(null, { status: 202, headers: CORS }) : json(out);
  } catch (e) {
    console.error(e);
    return json(failure((body as Rpc)?.id, -32603, 'Daywerk ist gerade nicht erreichbar.'), 500);
  }
});
