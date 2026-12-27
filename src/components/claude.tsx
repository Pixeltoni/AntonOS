import { useEffect, useState } from 'react';
import { supabase, SUPABASE_URL } from '../lib/cloud';
import { CloudPanel, useSync } from './sync';
import { CopyLine } from './copyline';
import { PageHeader } from './ui';
import type { Line } from '../lib/headline';

/** Adresse des MCP-Servers (supabase/functions/claude) – so in Claude als eigenen Connector eintragen */
export const CLAUDE_CONNECTOR_URL = `${SUPABASE_URL}/functions/v1/claude`;

/** Einstellungen: wie man Daywerk in Claude verbindet */
export function ClaudePanel({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} headline={['Claude trägt für dich ein.', 'Aufgaben, Termine, Einkäufe, Ausgaben und mehr, auch per Sprache.']} />
      <ol className="steps">
        <li>Öffne auf claude.ai die Einstellungen, dann „Connectors“ und „Eigenen Connector hinzufügen“.</li>
        <li>Nenn ihn „Daywerk“ und füg diese Adresse ein.<CopyLine text={CLAUDE_CONNECTOR_URL} /></li>
        <li>Tipp auf „Verbinden“, melde dich mit deinem Daywerk-Konto an und erlaube den Zugriff.</li>
      </ol>
    </>
  );
}

type Details = { client: { name: string; uri?: string }; scope: string; redirect: string };

/**
 * Freigabe-Seite für Claude (OAuth 2.1 über Supabase Auth): Supabase schickt hierher
 * (public/oauth/consent → #/claude-freigabe/<authorization_id>), wir zeigen, wer Zugriff möchte.
 */
export function ClaudeConsent({ id }: { id: string | null }) {
  const { user } = useSync();
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user || !id) return;
    let off = false;
    void supabase.auth.oauth.getAuthorizationDetails(id).then(({ data, error: err }) => {
      if (off) return;
      if (err || !data) return setError(err?.message ?? 'Die Anfrage ist abgelaufen. Bitte in Claude noch einmal verbinden.');
      // Schon einmal erlaubt: direkt zurück zu Claude
      if (!('authorization_id' in data)) return location.assign(data.redirect_url);
      setDetails({ client: { name: data.client.name, uri: data.client.uri }, scope: data.scope, redirect: data.redirect_uri });
    });
    return () => {
      off = true;
    };
  }, [user, id]);

  const decide = async (allow: boolean) => {
    if (!id) return;
    setBusy(true);
    setError('');
    const { data, error: err } = allow ? await supabase.auth.oauth.approveAuthorization(id) : await supabase.auth.oauth.denyAuthorization(id);
    if (err || !data) {
      setBusy(false);
      return setError(err?.message ?? 'Hat nicht geklappt.');
    }
    location.assign(data.redirect_url);
  };

  const name = details?.client.name || 'Eine App';
  const line: Line = !id
    ? ['Hier fehlt etwas.', 'Diese Seite öffnet sich nur aus Claude heraus.']
    : !user
      ? ['Erst anmelden.', 'Dann kannst du Claude den Zugriff erlauben.']
      : details
        ? [`${name} möchte in dein Daywerk.`, 'Lesen und Neues eintragen, mehr nicht.']
        : ['Gleich geht es los.', error ? undefined : 'Die Anfrage wird geladen.'];

  return (
    <>
      <PageHeader title="Mit Claude verbinden" headline={line} />
      {id && !user && <CloudPanel />}
      {id && user && !details && !error && <div className="loading" role="status" aria-label="Die Anfrage wird geladen" />}
      {error && <p className="alert" role="alert">{error}</p>}
      {details && (
        <div className="stack">
          <ul className="list">
            <li className="said"><strong>Dein Konto</strong><small>{user?.email}</small></li>
            <li className="said"><strong>Was erlaubt ist</strong><small>Aufgaben, Termine, Einkäufe, Ausgaben, Notizen und Gewohnheiten lesen und neue anlegen</small></li>
            <li className="said"><strong>Danach geht es zurück zu</strong><small>{hostOf(details.redirect)}</small></li>
          </ul>
          <div className="row fill">
            <button type="button" disabled={busy} onClick={() => void decide(false)}>Ablehnen</button>
            <button type="button" className="primary" disabled={busy} onClick={() => void decide(true)}>Erlauben</button>
          </div>
        </div>
      )}
    </>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
