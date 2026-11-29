/**
 * Konto automatisch: Bank verbinden (Enable Banking), Umsätze abholen und als Buchungen übernehmen.
 * Logik ohne React in lib/bank.ts, Server in supabase/functions/bank.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { App as NativeApp } from '@capacitor/app';
import { Landmark, RefreshCw } from 'lucide-react';
import { SUPABASE_KEY, SUPABASE_URL, supabase } from '../lib/cloud';
import { formatDate, today } from '../lib/dates';
import { formatMoney } from '../lib/life';
import { isNativeApp } from '../lib/native';
import {
  accountKey, bankError, daysLeft, dueForSync, fetchFrom, importBankTxs, linkAccounts, maskIban, newState, normalizeBankTx, parseBankReturn, pruneSeen, sameAccount,
  type BankKonto, type BankTx, type BankVerbindung, type RawBankTx,
} from '../lib/bank';
import { useStore } from '../store';
import type { BankAccountLink, BankSettings, Data } from '../types';
import { Icon } from './icons';
import { useSync } from './sync';
import { useToast } from './toast';
import { Empty } from './ui';

/** Bei Enable Banking eingetragene Rücksprungadresse (leitet in die App bzw. Web-App weiter) */
export const BANK_REDIRECT = 'https://pixeltoni.github.io/AntonOS/bank.html';
const STATE_KEY = 'antonos:bank-state';

class BankCallError extends Error {
  constructor(public code: string | undefined, message: string) {
    super(message);
  }
}

async function callBank<T>(aktion: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data: auth } = await supabase.auth.getSession();
  const token = auth.session?.access_token;
  if (!token) throw new BankCallError('nicht_angemeldet', bankError('nicht_angemeldet'));
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/bank`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ aktion, ...body }),
    });
  } catch {
    throw new BankCallError(undefined, bankError(undefined));
  }
  const json = (await res.json().catch(() => null)) as (T & { fehler?: string }) | null;
  if (!res.ok || !json || json.fehler) throw new BankCallError(json?.fehler, bankError(json?.fehler, res.status));
  return json;
}

const emptyBank = (): BankSettings => ({ accounts: [], seen: {} });

/* ---------- Umsätze abholen ---------- */

interface SyncResult {
  added: number;
  linked: number;
  errors: string[];
}

/** Holt die Umsätze aller aktiven Konten (oder eines) und übernimmt sie */
async function syncBank(getData: () => Data, mutate: (fn: (d: Data) => Data) => void, opts: { present: boolean; only?: string }): Promise<SyncResult> {
  const result: SyncResult = { added: 0, linked: 0, errors: [] };
  const accounts = (getData().settings.bank?.accounts ?? []).filter((a) => a.enabled && (!opts.only || a.uid === opts.only));
  for (const acc of accounts) {
    try {
      const from = fetchFrom(acc, today());
      const r = await callBank<{ umsaetze: RawBankTx[]; saldo: { betrag: number; datum: string | null } | null; vollstaendig?: boolean }>('umsaetze', {
        verbindung: acc.connection,
        konto: acc.uid,
        ab: from,
        anwesend: opts.present,
      });
      const complete = r.vollstaendig !== false;
      const txs = r.umsaetze.map((raw) => normalizeBankTx(raw, accountKey(acc))).filter((t): t is BankTx => t !== null);
      const now = new Date().toISOString();
      const before = getData();
      const preview = importBankTxs(txs, before.transactions, { account: acc.account, since: acc.since, seen: before.settings.bank?.seen ?? {} });
      result.added += preview.add.length;
      result.linked += preview.link.length;
      mutate((d) => {
        const bank = d.settings.bank ?? emptyBank();
        const current = bank.accounts.find((a) => a.uid === acc.uid);
        if (!current) return d;
        const imp = importBankTxs(txs, d.transactions, { account: current.account, since: current.since, seen: bank.seen });
        const links = new Map(imp.link.map((l) => [l.id, l.bank]));
        const ids = new Set(d.transactions.map((t) => t.id));
        const transactions = [
          ...d.transactions.map((t) => (links.has(t.id) ? { ...t, bank: links.get(t.id) } : t)),
          ...imp.add.filter((t) => !ids.has(t.id)),
        ];
        const balance = r.saldo ? { amount: r.saldo.betrag, date: r.saldo.datum ?? today() } : current.balance;
        return {
          ...d,
          transactions,
          settings: {
            ...d.settings,
            bank: {
              accounts: bank.accounts.map((a) => {
                if (a.uid !== acc.uid) return a;
                // Unvollständig: beim nächsten Abruf wieder ab demselben Tag, damit nichts verloren geht
                const next: BankAccountLink = { ...a, lastSync: now, balance, resumeFrom: complete ? undefined : a.resumeFrom ?? from };
                if (!next.resumeFrom) delete next.resumeFrom;
                return next;
              }),
              seen: pruneSeen({ ...bank.seen, ...imp.seen }, today()),
            },
          },
        };
      });
      if (!complete) result.errors.push(`${acc.label}: ${bankError('unvollstaendig')}`);
    } catch (e) {
      result.errors.push(`${acc.label}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}

function useSyncRunner() {
  const { data, mutate } = useStore();
  const ref = useRef(data);
  ref.current = data;
  const running = useRef(false);
  return useCallback(
    async (opts: { present: boolean; only?: string }): Promise<SyncResult | null> => {
      if (running.current) return null;
      running.current = true;
      try {
        return await syncBank(() => ref.current, mutate, opts);
      } finally {
        running.current = false;
      }
    },
    [mutate],
  );
}

const summary = (r: SyncResult) =>
  r.added || r.linked
    ? [r.added ? `${r.added} ${r.added === 1 ? 'Buchung' : 'Buchungen'} vom Konto übernommen` : '', r.linked ? `${r.linked} verknüpft` : ''].filter(Boolean).join(', ')
    : '';

/** In der Shell: holt beim Öffnen höchstens alle 6 Stunden neue Umsätze */
export function useBankAutoSync() {
  const { data } = useStore();
  const { user } = useSync();
  const { show } = useToast();
  const run = useSyncRunner();
  const bank = data.settings.bank;
  const bankRef = useRef(bank);
  bankRef.current = bank;
  useEffect(() => {
    if (!user) return;
    const check = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine || !dueForSync(bankRef.current, Date.now())) return;
      void run({ present: false }).then((r) => {
        const text = r ? summary(r) : '';
        if (text) show(text, { label: 'Ansehen', run: () => { location.hash = '#/finanzen'; } });
      });
    };
    const first = setTimeout(check, 4000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(first);
      document.removeEventListener('visibilitychange', check);
    };
  }, [user, run, show]);
}

/* ---------- Rückkehr von der Bank ---------- */

function readState(): string | null {
  try {
    return localStorage.getItem(STATE_KEY);
  } catch {
    return null;
  }
}

/** In der Shell: nimmt den Rücksprung von der Bank an (Web: ?bank_code=…, App: antonos://bank?code=…) */
export function useBankReturn() {
  const { data, updateSettings } = useStore();
  const { user } = useSync();
  const { show } = useToast();
  const bankRef = useRef(data.settings.bank);
  bankRef.current = data.settings.bank;
  const done = useRef(new Set<string>());

  const finish = useCallback(
    async (url: string) => {
      const back = parseBankReturn(url);
      if (!back) return false;
      location.hash = '#/finanzen';
      const expected = readState();
      if (back.error) {
        show(bankError('abgebrochen'));
        return true;
      }
      if (!back.code || done.current.has(back.code)) return true;
      if (!expected || back.state !== expected) {
        show('Die Rückmeldung der Bank passt nicht zu deiner Anfrage. Verbinde bitte noch einmal.');
        return true;
      }
      done.current.add(back.code);
      try {
        const r = await callBank<{ verbindung: BankVerbindung }>('abschluss', { code: back.code });
        updateSettings({ bank: linkAccounts(bankRef.current, r.verbindung, today()) });
        try {
          localStorage.removeItem(STATE_KEY);
        } catch {
          // egal
        }
        const n = r.verbindung.konten.length;
        show(`${r.verbindung.bank} verbunden · ${n} ${n === 1 ? 'Konto' : 'Konten'}`);
        window.dispatchEvent(new Event('antonos:bank'));
      } catch (e) {
        show(e instanceof Error ? e.message : 'Verbinden hat nicht geklappt.');
      }
      return true;
    },
    [updateSettings, show],
  );

  // Web: Rücksprung steht in der Adresse
  useEffect(() => {
    if (!user || !location.search.includes('bank_')) return;
    const url = location.href;
    history.replaceState(null, '', `${location.pathname}${location.hash || '#/finanzen'}`);
    void finish(url);
  }, [user, finish]);

  // App: das System reicht antonos://bank?… hierher
  useEffect(() => {
    if (!isNativeApp()) return;
    const handle = NativeApp.addListener('appUrlOpen', ({ url }) => {
      if (!url.startsWith('antonos://bank')) return;
      void import('@capacitor/browser').then(({ Browser }) => Browser.close()).catch(() => undefined);
      void finish(url);
    });
    return () => void handle.then((h) => h.remove());
  }, [finish]);
}

/* ---------- Seite Finanzen: Panel ---------- */

export function useBankConnections(enabled: boolean) {
  const [list, setList] = useState<BankVerbindung[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const r = await callBank<{ verbindungen: BankVerbindung[] }>('liste');
      setList(r.verbindungen);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setList((cur) => cur ?? []);
    }
  }, [enabled]);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener('antonos:bank', again);
    return () => window.removeEventListener('antonos:bank', again);
  }, [load]);
  return { list, error, reload: load };
}

const ACCOUNT_NAMES = ['Girokonto', 'Kreditkarte', 'Sparkonto', 'Bar'];

function sinceLabel(iso?: string): string {
  if (!iso) return 'noch nie abgerufen';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 2) return 'gerade abgerufen';
  if (mins < 60) return `vor ${mins} Min. abgerufen`;
  const h = Math.round(mins / 60);
  if (h < 24) return `vor ${h} Std. abgerufen`;
  return `zuletzt am ${formatDate(iso.slice(0, 10))}`;
}

function BankPicker({ onClose }: { onClose: () => void }) {
  const [banks, setBanks] = useState<{ name: string; logo: string | null }[] | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    callBank<{ banken: { name: string; logo: string | null }[] }>('banken')
      .then((r) => setBanks(r.banken))
      .catch((e: Error) => {
        setError(e.message);
        setBanks([]);
      });
  }, []);
  const q = query.trim().toLowerCase();
  const shown = (banks ?? []).filter((b) => !q || b.name.toLowerCase().includes(q)).slice(0, 40);

  const connect = async (name: string) => {
    setBusy(name);
    setError('');
    try {
      const state = newState(isNativeApp());
      try {
        localStorage.setItem(STATE_KEY, state);
      } catch {
        // ohne Speicher klappt die Prüfung nicht – dann eben Fehler beim Rücksprung
      }
      const r = await callBank<{ url: string }>('start', { bank: name, state, zurueck: BANK_REDIRECT });
      if (isNativeApp()) {
        const { Browser } = await import('@capacitor/browser');
        await Browser.open({ url: r.url, presentationStyle: 'popover' });
        setBusy('');
      } else {
        location.href = r.url;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy('');
    }
  };

  return (
    <div className="bank-picker">
      <div className="row">
        <input className="grow" type="search" placeholder="Bank suchen, z. B. Sparkasse" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Bank suchen" autoFocus />
        <button type="button" onClick={onClose}>Abbrechen</button>
      </div>
      {error && <p className="slide-error">{error}</p>}
      {banks === null ? <p className="muted small">Banken werden geladen …</p> : (
        <ul className="bank-list">
          {shown.map((b) => (
            <li key={b.name}>
              <button type="button" onClick={() => void connect(b.name)} disabled={!!busy}>
                {b.logo ? <img src={b.logo} alt="" loading="lazy" /> : <span className="bank-logo" aria-hidden><Icon icon={Landmark} size={16} /></span>}
                <span className="grow">{b.name}</span>
                {busy === b.name && <span className="muted small">öffnet …</span>}
              </button>
            </li>
          ))}
          {banks.length > 0 && shown.length === 0 && <li className="muted small">Keine Bank gefunden.</li>}
        </ul>
      )}
    </div>
  );
}

export function BankPanel() {
  const { data, updateSettings } = useStore();
  const { user } = useSync();
  const { show } = useToast();
  const run = useSyncRunner();
  const { list, error, reload } = useBankConnections(!!user);
  const [picking, setPicking] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const bank = data.settings.bank ?? emptyBank();
  const now = Date.now();
  const accountNames = [...new Set([...ACCOUNT_NAMES, ...data.transactions.map((t) => t.account).filter(Boolean)])];

  if (!user) {
    return <p className="muted small">Mit einem Konto (Einstellungen → Cloud) holt Daywerk die Umsätze deines Bankkontos automatisch und bucht sie mit Händler und Kategorie.</p>;
  }

  const setAccount = (uid: string, patch: Partial<BankAccountLink>) =>
    updateSettings({ bank: { ...bank, accounts: bank.accounts.map((a) => (a.uid === uid ? { ...a, ...patch } : a)) } });

  const syncNow = async (only?: string) => {
    setSyncing(true);
    const r = await run({ present: true, only });
    setSyncing(false);
    if (!r) return;
    if (r.errors.length) show(r.errors[0]);
    else show(summary(r) || 'Nichts Neues auf dem Konto.');
  };

  const disconnect = async (v: BankVerbindung) => {
    if (!confirm(`Verbindung zu ${v.bank} trennen? Schon übernommene Buchungen bleiben.`)) return;
    try {
      await callBank('trennen', { verbindung: v.id });
      updateSettings({ bank: { ...bank, accounts: bank.accounts.filter((a) => a.connection !== v.id) } });
      void reload();
    } catch (e) {
      show(e instanceof Error ? e.message : String(e));
    }
  };

  const enabledCount = bank.accounts.filter((a) => a.enabled).length;

  return (
    <div className="bank">
      {error && <p className="slide-error">{error}</p>}
      {list === null && !error && <p className="muted small">Verbindungen werden geladen …</p>}
      {list?.length === 0 && !picking && (
        <Empty>Verbinde dein Bankkonto: Daywerk holt dann die Umsätze ab und bucht sie mit Händler und Kategorie. Schon eingetragene Buchungen werden verknüpft statt doppelt gebucht.</Empty>
      )}
      {list?.map((v) => {
        const left = daysLeft(v.gueltig_bis, now);
        // Schon über eine neuere Verbindung zur selben Bank verbunden
        const movedOn = (k: BankKonto) => !bank.accounts.some((a) => a.uid === k.uid) && bank.accounts.some((a) => a.connection !== v.id && sameAccount(a, k));
        const replaced = v.konten.length > 0 && v.konten.every(movedOn);
        return (
          <section key={v.id} className="bank-conn">
            <div className="bank-conn-head">
              <strong className="grow">{v.bank}</strong>
              <button type="button" className="link" onClick={() => void disconnect(v)}>Trennen</button>
            </div>
            {replaced ? (
              <p className="small muted">Ersetzt durch die neue Verbindung – diese kannst du trennen.</p>
            ) : left !== null && (
              <p className={`small ${left < 14 ? 'bank-warn' : 'muted'}`}>
                {left < 0 ? 'Zugriff abgelaufen – bitte neu verbinden.' : left < 14 ? `Zugriff endet in ${left} ${left === 1 ? 'Tag' : 'Tagen'} – dann neu verbinden.` : `Zugriff bis ${formatDate(v.gueltig_bis!.slice(0, 10))}`}
              </p>
            )}
            <ul className="bank-accounts">
              {v.konten.map((k) => {
                const acc = bank.accounts.find((a) => a.uid === k.uid);
                const elsewhere = movedOn(k);
                return (
                  <li key={k.uid}>
                    <div className="bank-acc-head">
                      <span className="grow">
                        <span className="task-title">{acc?.label || k.name}</span>
                        <span className="muted small">{maskIban(k.iban)}</span>
                      </span>
                      {elsewhere ? (
                        <span className="muted small">Läuft über die neue Verbindung</span>
                      ) : (
                        <input
                          type="checkbox"
                          className="switch"
                          checked={!!acc?.enabled}
                          aria-label={`Umsätze von ${k.name} abholen`}
                          onChange={(e) =>
                            acc
                              ? setAccount(k.uid, { enabled: e.target.checked })
                              : updateSettings({ bank: linkAccounts(bank, { ...v, konten: [k] }, today()) })
                          }
                        />
                      )}
                    </div>
                    {acc?.enabled && (
                      <div className="bank-acc-meta">
                        <label>
                          Buchen als
                          <select value={acc.account} onChange={(e) => setAccount(k.uid, { account: e.target.value })}>
                            {accountNames.map((n) => <option key={n}>{n}</option>)}
                          </select>
                        </label>
                        <label>
                          Ab
                          <input type="date" value={acc.since} max={today()} onChange={(e) => e.target.value && setAccount(k.uid, { since: e.target.value })} />
                        </label>
                        <span className="muted small">
                          {sinceLabel(acc.lastSync)}
                          {acc.balance ? ` · Kontostand ${formatMoney(acc.balance.amount)}` : ''}
                        </span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {picking ? <BankPicker onClose={() => setPicking(false)} /> : (
        <div className="row bank-actions">
          {enabledCount > 0 && (
            <button type="button" className="slide-open" onClick={() => void syncNow()} disabled={syncing}>
              <Icon icon={RefreshCw} size={15} /> {syncing ? 'Wird abgerufen …' : 'Jetzt abrufen'}
            </button>
          )}
          <button type="button" className={list?.length ? '' : 'primary'} onClick={() => setPicking(true)}>{list?.length ? 'Weitere Bank' : 'Bank verbinden'}</button>
        </div>
      )}
      <p className="muted small">Nur lesend über Enable Banking (PSD2). Daywerk ruft beim Öffnen höchstens alle 6 Stunden ab, „Jetzt abrufen“ jederzeit. Banken verlangen alle paar Monate eine neue Freigabe.</p>
    </div>
  );
}
