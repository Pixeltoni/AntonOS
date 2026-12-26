// Supabase-Funktion „erinnerungen“: schickt fällige Erinnerungen (Aufgaben, einmalige Termine) per
// Push über Apple (APNs) – auch wenn Daywerk auf dem iPhone seit Tagen nicht offen war. Was ein Gerät
// schon selbst beim System geplant hat (`push_geraete.geplant`), kommt nicht noch einmal.
// Angestoßen jede Minute von pg_cron (`erinnerungen_tick`, SQL in supabase/migrations/20261226_push_erinnerungen.sql)
// mit dem Geheimnis aus dem Vault im Kopf `x-takt` (geprüft per RPC `erinnerungen_takt_pruefen`). Logik in src/lib/pushreminders.ts.
// Secrets: APNS_TEAM_ID, APNS_KEY_P8 (Inhalt der .p8-Datei), optional APNS_KEY_ID.
// Neu veröffentlichen: `supabase functions deploy erinnerungen --no-verify-jwt` (src/lib/pushreminders.ts mitschicken).
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { apnsPayload, dueReminders, reminderKey, type PushReminder } from '../../../src/lib/pushreminders.ts';

const TOPIC = 'io.github.pixeltoni.antonos';
/** Kennung des APNs-Schlüssels „Daywerk Push“ (nicht geheim; Secret APNS_KEY_ID geht vor) */
const KEY_ID = 'J8K3KBU7JK';
/** So weit zurück wird noch nachgeschickt (falls ein Takt ausfiel) */
const WINDOW_MS = 15 * 60_000;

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

const b64url = (bytes: Uint8Array | string) =>
  btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let cached: { iat: number; jwt: string } | null = null;

/** Anmelde-Token für APNs (ES256). Apple mag höchstens alle 20 Min. ein neues – darum auf 30 Min. gerundet. */
async function apnsToken(): Promise<string> {
  const iat = Math.floor(Date.now() / 1_800_000) * 1800;
  if (cached?.iat === iat) return cached.jwt;
  const keyId = Deno.env.get('APNS_KEY_ID') || KEY_ID;
  const team = Deno.env.get('APNS_TEAM_ID');
  const p8 = Deno.env.get('APNS_KEY_P8');
  if (!team || !p8) throw new Error('APNs-Schlüssel fehlt (APNS_TEAM_ID, APNS_KEY_P8)');
  const der = Uint8Array.from(atob(p8.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = `${b64url(JSON.stringify({ alg: 'ES256', kid: keyId.trim() }))}.${b64url(JSON.stringify({ iss: team.trim(), iat }))}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head)));
  cached = { iat, jwt: `${head}.${b64url(sig)}` };
  return cached.jwt;
}

/** Schickt eine Nachricht; TestFlight/App Store laufen über „production“, Entwicklungs-Builds über „sandbox“ */
async function send(token: string, r: PushReminder): Promise<{ ok: boolean; gone: boolean; reason?: string }> {
  const jwt = await apnsToken();
  for (const host of ['api.push.apple.com', 'api.sandbox.push.apple.com']) {
    const res = await fetch(`https://${host}/3/device/${token}`, {
      method: 'POST',
      headers: {
        authorization: `bearer ${jwt}`,
        'apns-topic': TOPIC,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'apns-collapse-id': r.tag.slice(0, 64),
        'apns-expiration': String(Math.floor(r.at / 1000) + 6 * 3600),
        'content-type': 'application/json',
      },
      body: JSON.stringify(apnsPayload(r)),
    });
    if (res.ok) return { ok: true, gone: false };
    const reason = ((await res.json().catch(() => ({}))) as { reason?: string }).reason;
    if (reason === 'BadDeviceToken') continue; // vielleicht ein Entwicklungs-Build
    return { ok: false, gone: res.status === 410 || reason === 'Unregistered', reason };
  }
  return { ok: false, gone: true, reason: 'BadDeviceToken' };
}

/** Sind die Secrets da, lässt sich der Schlüssel lesen und nimmt Apple die Anmeldung an? Gibt keine Werte aus. */
async function check(): Promise<Response> {
  const out: Record<string, unknown> = { p8: !!Deno.env.get('APNS_KEY_P8'), team: !!Deno.env.get('APNS_TEAM_ID'), teamLaenge: (Deno.env.get('APNS_TEAM_ID') ?? '').trim().length };
  try {
    cached = null;
    const jwt = await apnsToken();
    out.schluessel = 'lesbar';
    const res = await fetch(`https://api.push.apple.com/3/device/${'0'.repeat(64)}`, {
      method: 'POST',
      headers: { authorization: `bearer ${jwt}`, 'apns-topic': TOPIC, 'apns-push-type': 'alert', 'content-type': 'application/json' },
      body: JSON.stringify({ aps: { alert: 'Test' } }),
    });
    out.apple = { status: res.status, reason: ((await res.json().catch(() => ({}))) as { reason?: string }).reason };
  } catch (e) {
    out.fehler = e instanceof Error ? e.message : String(e);
  }
  return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json' } });
}

type Device = { token: string; user_id: string; zeitzone: string; geplant: string[] };

export async function handler(req: Request): Promise<Response> {
  const takt = req.headers.get('x-takt');
  if (!takt) return new Response('nicht erlaubt', { status: 401 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, secretKey()!, { auth: { persistSession: false } });
  const { data: allowed } = await db.rpc('erinnerungen_takt_pruefen', { p_takt: takt });
  if (allowed !== true) return new Response('nicht erlaubt', { status: 401 });
  const now = Date.now();
  // Selbsttest ohne Gerät: Liest Apple unsere Anmeldung? (falsche Kennung → „BadDeviceToken“ heißt: Anmeldung gut)
  if ((await req.json().catch(() => ({})) as { pruefen?: boolean }).pruefen) return check();

  const { data: devices, error } = await db.from('push_geraete').select('token, user_id, zeitzone, geplant');
  if (error) return new Response(error.message, { status: 500 });
  const byUser = new Map<string, Device[]>();
  for (const d of (devices ?? []) as Device[]) byUser.set(d.user_id, [...(byUser.get(d.user_id) ?? []), d]);

  const log: string[] = [];
  for (const [userId, list] of byUser) {
    const { data: row } = await db.from('user_data').select('data').eq('user_id', userId).maybeSingle();
    if (!row) continue;
    const planned = new Set(list.flatMap((d) => d.geplant ?? []));
    const due = dueReminders(row.data ?? {}, now, list[0].zeitzone || 'Europe/Berlin', WINDOW_MS).filter((r) => !planned.has(reminderKey(r.tag, r.at)));
    for (const r of due) {
      // erst festhalten, dann schicken – so kommt nichts doppelt, auch wenn zwei Takte gleichzeitig laufen
      const { data: claimed } = await db
        .from('push_gesendet')
        .upsert({ user_id: userId, schluessel: reminderKey(r.tag, r.at) }, { onConflict: 'user_id,schluessel', ignoreDuplicates: true })
        .select('schluessel');
      if (!claimed?.length) continue;
      for (const d of list) {
        try {
          const res = await send(d.token, r);
          log.push(`${r.tag}: ${res.ok ? 'gesendet' : res.reason ?? 'Fehler'}`);
          if (res.gone) await db.from('push_geraete').delete().eq('token', d.token);
        } catch (e) {
          log.push(`${r.tag}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
  }
  // Altes wegräumen
  await db.from('push_gesendet').delete().lt('gesendet_am', new Date(now - 3 * 86_400_000).toISOString());
  if (log.length) console.log(log.join('\n'));
  return new Response(JSON.stringify({ ok: true, log }), { headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(handler);
