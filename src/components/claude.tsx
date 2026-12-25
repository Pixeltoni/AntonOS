import { useEffect, useState } from 'react';
import { Check, Copy, Plug } from 'lucide-react';
import { supabase, SUPABASE_URL } from '../lib/cloud';
import { CloudPanel, useSync } from './sync';
import { PageHeader, Panel } from './ui';
import { showNotice } from './dialog';

/** Adresse des MCP-Servers (supabase/functions/claude) – so in Claude als eigenen Connector eintragen */
export const CLAUDE_CONNECTOR_URL = `${SUPABASE_URL}/functions/v1/claude`;

/** Einstellungen: wie man Daywerk in Claude verbindet */
export function ClaudePanel() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CLAUDE_CONNECTOR_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      void showNotice('Adresse zum Kopieren', CLAUDE_CONNECTOR_URL);
    }
  };
  return (
    <div className="col">
      <p className="muted small">
        Dann trägt Claude Aufgaben, Termine, Einkäufe, Ausgaben, Notizen und Gewohnheiten direkt hier ein – auch per Sprache in der Claude-App.
      </p>
      <ol className="small claude-steps">
        <li>Auf claude.ai: Einstellungen › Connectors › „Eigenen Connector hinzufügen“.</li>
        <li>Name „Daywerk“, als Adresse diese hier:</li>
      </ol>
      <div className="row">
        <code className="claude-url">{CLAUDE_CONNECTOR_URL}</code>
        <button onClick={() => void copy()} aria-label="Adresse kopieren">
          {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Kopiert' : 'Kopieren'}
        </button>
      </div>
      <ol className="small claude-steps" start={3}>
        <li>„Verbinden“ tippen, mit deinem Daywerk-Konto anmelden und erlauben.</li>
      </ol>
    </div>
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

  return (
    <>
      <PageHeader title="Mit Claude verbinden" />
      <Panel icon={Plug} title="Zugriff auf Daywerk">
        {!id && <p className="danger">Diese Seite öffnet sich nur aus Claude heraus.</p>}
        {id && !user && (
          <>
            <p>Melde dich mit deinem Daywerk-Konto an, um Claude den Zugriff zu erlauben.</p>
            <CloudPanel />
          </>
        )}
        {id && user && !details && !error && <p className="muted">Lade die Anfrage …</p>}
        {details && (
          <div className="col">
            <p>
              <strong>{details.client.name || 'Eine App'}</strong> möchte auf dein Daywerk zugreifen ({user?.email}).
            </p>
            <p className="muted small">
              Erlaubt: deine Daten lesen und neue Einträge anlegen – Aufgaben, Termine, Einkäufe, Ausgaben, Notizen und Gewohnheiten. Zurück geht es
              danach zu <span className="nowrap">{hostOf(details.redirect)}</span>.
            </p>
            <div className="row wrap">
              <button className="primary" disabled={busy} onClick={() => void decide(true)}>Erlauben</button>
              <button disabled={busy} onClick={() => void decide(false)}>Ablehnen</button>
            </div>
          </div>
        )}
        {error && <p className="danger small">{error}</p>}
      </Panel>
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
