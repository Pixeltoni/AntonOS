import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { Cloud, CloudAlert, CloudOff, RefreshCw, type LucideIcon } from 'lucide-react';
import { emptyData, normalize, useStore } from '../store';
import type { Data } from '../types';
import { decide, loadMeta, saveMeta, supabase, type SyncMeta } from '../lib/cloud';
import { isNewerSchema, SCHEMA_VERSION } from '../lib/version';
import { mergeData, type MergeStats } from '../lib/merge';
import type { Line } from '../lib/headline';
import { loadBase, saveBase } from '../lib/vault';
import { askConfirm } from './dialog';
import { Field, Row } from './ui';

export type SyncStatus = 'aus' | 'verbinde' | 'synchron' | 'speichert' | 'offline' | 'konflikt' | 'fehler' | 'veraltet';

interface Conflict {
  remote: Data;
  at: string;
}

/** Zuletzt automatisch zusammengeführt (Sync 2.0) */
export interface MergeInfo extends MergeStats {
  /** Zeitpunkt (ms) */
  at: number;
}

interface SyncCtx {
  user: User | null;
  status: SyncStatus;
  error: string;
  lastSynced: string | null;
  conflict: Conflict | null;
  merged: MergeInfo | null;
  recovery: boolean;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<string>;
  resetPassword(email: string): Promise<void>;
  setNewPassword(password: string): Promise<void>;
  signOut(clearLocal: boolean): Promise<void>;
  resolve(keep: 'cloud' | 'geraet' | 'beides'): Promise<void>;
  syncNow(): void;
}

const Ctx = createContext<SyncCtx | null>(null);

export function useSync(): SyncCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSync außerhalb von SyncProvider');
  return c;
}

const PUSH_DELAY = 1500;
const PULL_INTERVAL = 60_000;

const redirectTo = () => location.origin + location.pathname;

function message(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/Invalid login credentials/i.test(text)) return 'E-Mail oder Passwort ist falsch.';
  if (/Email not confirmed/i.test(text)) return 'Bitte bestätige zuerst deine E-Mail-Adresse (Link in der Bestätigungsmail).';
  if (/already registered/i.test(text)) return 'Für diese E-Mail gibt es schon ein Konto. Melde dich an.';
  if (/Password should be/i.test(text)) return 'Das Passwort ist zu kurz (mindestens 8 Zeichen).';
  if (/Signups not allowed/i.test(text)) return 'Neue Konten sind deaktiviert.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(text)) return 'Keine Verbindung zum Server.';
  return text;
}

const isNetworkError = (e: unknown) => /Failed to fetch|NetworkError|Load failed|fetch/i.test(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));

export function SyncProvider({ children }: { children: ReactNode }) {
  const { data, replaceAll, mutate } = useStore();
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<SyncStatus>('aus');
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [merged, setMerged] = useState<MergeInfo | null>(null);
  const [recovery, setRecovery] = useState(false);
  const [lastSynced, setLastSynced] = useState<string | null>(() => loadMeta().lastSynced);

  const meta = useRef<SyncMeta>(loadMeta());
  const dataRef = useRef(data);
  dataRef.current = data;
  const userRef = useRef<User | null>(null);
  /** Stand, der zuletzt aus der Cloud übernommen wurde – keine lokale Änderung */
  const applied = useRef<Data | null>(data);
  /** Zählt lokale Änderungen, um Änderungen während des Hochladens zu erkennen */
  const version = useRef(0);
  const pushTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** Die Cloud wurde von einer neueren Daywerk-Version gespeichert: nichts mehr hochladen */
  const outdated = useRef(false);

  const setMeta = useCallback((patch: Partial<SyncMeta>) => {
    meta.current = { ...meta.current, ...patch };
    saveMeta(meta.current);
    if ('lastSynced' in patch) setLastSynced(meta.current.lastSynced);
  }, []);

  const fail = useCallback((e: unknown) => {
    if (isNetworkError(e)) {
      setStatus('offline');
      return;
    }
    setError(message(e));
    setStatus('fehler');
  }, []);

  /** Führt Abgleich-Schritte nacheinander aus, damit sie sich nicht überholen. */
  const enqueue = useCallback((job: () => Promise<void>) => {
    queue.current = queue.current.then(job).catch(fail);
    return queue.current;
  }, [fail]);

  const applyRemote = useCallback(
    (remote: unknown, at: string, uid: string) => {
      const next = normalize(remote);
      applied.current = next;
      replaceAll(next);
      void saveBase(uid, next);
      setMeta({ userId: uid, lastSynced: at, dirty: false });
      setConflict(null);
      setStatus('synchron');
    },
    [replaceAll, setMeta],
  );

  /**
   * Stand dieses Geräts mit der Cloud zusammenführen. Danach gilt der Cloud-Stand als abgeglichen
   * (Grundlage), das Ergebnis als lokale Änderung – es wird gleich hochgeladen.
   */
  const mergeInto = useCallback(
    (base: Data | null, remote: Data, at: string, uid: string) => {
      const local = dataRef.current;
      const { data: result, stats } = mergeData(base, local, remote);
      const next = normalize(result);
      // Hat sich hier inzwischen noch etwas geändert, auch das noch dazunehmen
      mutate((cur) => (cur === local ? next : normalize(mergeData(local, cur, next).data)));
      void saveBase(uid, remote);
      setMeta({ userId: uid, lastSynced: at, dirty: true });
      setConflict(null);
      setMerged({ ...stats, at: Date.now() });
      setStatus('speichert');
      schedulePush();
    },
    [mutate, setMeta],
  );
  const mergeRef = useRef(mergeInto);
  mergeRef.current = mergeInto;

  const push = useCallback(
    async (force = false) => {
      const u = userRef.current;
      // Eine veraltete App-Version darf den neueren Cloud-Stand nicht überschreiben
      if (!u || outdated.current) return;
      setStatus('speichert');
      const startVersion = version.current;
      const payload = { ...dataRef.current, schemaVersion: SCHEMA_VERSION };
      const m = meta.current;
      let at: string | null = null;

      if (!force && m.userId === u.id && m.lastSynced) {
        // Nur überschreiben, wenn die Cloud seit dem letzten Abgleich unverändert ist
        const { data: rows, error: err } = await supabase
          .from('user_data')
          .update({ data: payload })
          .eq('user_id', u.id)
          .eq('updated_at', m.lastSynced)
          .select('updated_at');
        if (err) throw err;
        if (!rows || rows.length === 0) {
          // Inzwischen hat ein anderes Gerät gespeichert – neu abgleichen
          await pullRef.current();
          return;
        }
        at = rows[0].updated_at as string;
      } else {
        const { data: row, error: err } = await supabase
          .from('user_data')
          .upsert({ user_id: u.id, data: payload })
          .select('updated_at')
          .single();
        if (err) throw err;
        at = row.updated_at as string;
      }

      const stillDirty = version.current !== startVersion;
      // Was jetzt in der Cloud liegt, ist die Grundlage fürs nächste Zusammenführen
      void saveBase(u.id, payload);
      setMeta({ userId: u.id, lastSynced: at, dirty: stillDirty });
      setError('');
      setStatus('synchron');
      if (stillDirty) schedulePush();
    },
    // pull und schedulePush sind über Refs stabil
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setMeta],
  );

  const pull = useCallback(async () => {
    const u = userRef.current;
    if (!u) return;
    const { data: head, error: err } = await supabase
      .from('user_data')
      .select('updated_at, schemaVersion:data->schemaVersion')
      .eq('user_id', u.id)
      .maybeSingle();
    if (err) throw err;
    if (isNewerSchema(head)) {
      outdated.current = true;
      setStatus('veraltet');
      return;
    }
    const remoteAt = (head?.updated_at as string | undefined) ?? null;
    const decision = decide(remoteAt, meta.current, u.id);
    /** Stand beim Entscheiden – ohne offene Änderungen ist das genau der zuletzt abgeglichene */
    const before = dataRef.current;
    if (decision === 'nichts') {
      setStatus('synchron');
      setError('');
      return;
    }
    if (decision === 'hochladen') {
      await push(remoteAt === null);
      return;
    }
    const { data: row, error: err2 } = await supabase.from('user_data').select('data, updated_at').eq('user_id', u.id).single();
    if (err2) throw err2;
    if (decision === 'herunterladen') {
      if (dataRef.current === before) applyRemote(row.data, row.updated_at as string, u.id);
      // Während des Ladens wurde hier etwas eingetragen (z. B. +1 gleich nach dem Öffnen):
      // nicht überschreiben, sondern mit dem alten Stand als Grundlage zusammenführen
      else mergeRef.current(before, normalize(row.data), row.updated_at as string, u.id);
      return;
    }
    // Beide Seiten haben sich geändert: pro Eintrag zusammenführen (Sync 2.0)
    const remote = normalize(row.data);
    const base = meta.current.userId === u.id ? await loadBase(u.id) : null;
    if (!base) {
      // Ohne gemeinsamen Stand lieber fragen (Zusammenführen ist dort die Empfehlung)
      setConflict({ remote, at: row.updated_at as string });
      setStatus('konflikt');
      return;
    }
    mergeRef.current(base, remote, row.updated_at as string, u.id);
  }, [applyRemote, push]);

  const pushRef = useRef(push);
  pushRef.current = push;
  const pullRef = useRef(pull);
  pullRef.current = pull;

  function schedulePush() {
    clearTimeout(pushTimer.current);
    pushTimer.current = setTimeout(() => {
      if (userRef.current && !conflictRef.current) void enqueue(() => pushRef.current());
    }, PUSH_DELAY);
  }
  const conflictRef = useRef(conflict);
  conflictRef.current = conflict;

  // Lokale Änderungen merken und hochladen
  useEffect(() => {
    if (data === applied.current) return;
    version.current++;
    setMeta({ dirty: true });
    if (userRef.current) {
      setStatus((s) => (s === 'konflikt' || s === 'veraltet' ? s : 'speichert'));
      schedulePush();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Anmeldung beobachten
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const u = session?.user ?? null;
      const changed = userRef.current?.id !== u?.id;
      userRef.current = u;
      setUser(u);
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      // Nach dem Login per E-Mail-Link den Code aus der Adresse entfernen
      if (u && /[?&]code=/.test(location.search) && !/[?&]state=/.test(location.search)) {
        history.replaceState(null, '', location.pathname + location.hash);
      }
      if (!u) {
        setStatus('aus');
        return;
      }
      if (changed) {
        setStatus('verbinde');
        // Nicht direkt im Callback auf Supabase warten (sonst blockiert die Sitzung)
        setTimeout(() => void enqueue(() => pullRef.current()), 0);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [enqueue]);

  // Nach dem Update auf Sync 2.0: Wer abgeglichen und ohne offene Änderungen startet, hat genau den
  // Cloud-Stand – der wird zur Grundlage fürs Zusammenführen
  useEffect(() => {
    const m = meta.current;
    if (!m.userId || !m.lastSynced || m.dirty) return;
    const uid = m.userId;
    void loadBase(uid).then((b) => {
      if (!b && !meta.current.dirty) void saveBase(uid, dataRef.current);
    });
  }, []);

  // Regelmäßig und beim Zurückkehren zur App nach Änderungen anderer Geräte schauen
  useEffect(() => {
    const check = () => {
      if (!userRef.current || document.visibilityState !== 'visible') return;
      void enqueue(() => (meta.current.dirty ? pushRef.current() : pullRef.current()));
    };
    const timer = setInterval(check, PULL_INTERVAL);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
    };
  }, [enqueue]);

  // Beim Schließen noch ausstehende Änderungen nicht verlieren: sie bleiben lokal als "dirty" markiert
  // und werden beim nächsten Start hochgeladen.

  const value: SyncCtx = {
    user,
    status,
    error,
    lastSynced,
    conflict,
    merged,
    recovery,
    async signIn(email, password) {
      setError('');
      const { error: err } = await supabase.auth.signInWithPassword({ email, password });
      if (err) throw new Error(message(err));
    },
    async signUp(email, password) {
      setError('');
      const { data: res, error: err } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } });
      if (err) throw new Error(message(err));
      return res.session ? '' : 'Fast geschafft: Wir haben dir eine E-Mail geschickt. Klicke auf den Link darin und melde dich dann hier an.';
    },
    async resetPassword(email) {
      const { error: err } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
      if (err) throw new Error(message(err));
    },
    async setNewPassword(password) {
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) throw new Error(message(err));
      setRecovery(false);
    },
    async signOut(clearLocal) {
      clearTimeout(pushTimer.current);
      // Ausstehende Änderungen vorher noch hochladen
      if (meta.current.dirty && userRef.current && !conflictRef.current) await enqueue(() => pushRef.current());
      await supabase.auth.signOut({ scope: 'local' });
      setConflict(null);
      if (clearLocal) {
        const empty = emptyData();
        applied.current = empty;
        replaceAll(empty);
      }
      setMeta({ userId: null, lastSynced: null, dirty: false });
    },
    async resolve(keep) {
      const c = conflictRef.current;
      const u = userRef.current;
      if (!c || !u) return;
      if (keep === 'cloud') applyRemote(c.remote, c.at, u.id);
      else if (keep === 'beides') mergeRef.current(null, c.remote, c.at, u.id);
      else {
        setConflict(null);
        await enqueue(() => pushRef.current(true));
      }
    },
    syncNow() {
      void enqueue(() => (meta.current.dirty ? pushRef.current() : pullRef.current()));
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* ---------- Oberfläche ---------- */

const STATUS_TEXT: Record<SyncStatus, [LucideIcon, string]> = {
  aus: [CloudOff, 'Nur auf diesem Gerät'],
  verbinde: [RefreshCw, 'Verbinde …'],
  synchron: [Cloud, 'Alles synchron'],
  speichert: [RefreshCw, 'Speichert …'],
  offline: [CloudOff, 'Offline, wird später abgeglichen'],
  konflikt: [CloudAlert, 'Bitte Version wählen'],
  fehler: [CloudAlert, 'Abgleich hakt gerade'],
  veraltet: [CloudAlert, 'Bitte neu laden'],
};

/** Kurzer Stand für die Zeile in den Einstellungen */
export const SYNC_LABEL: Record<SyncStatus, string> = {
  aus: 'Aus', verbinde: 'Verbinde …', synchron: 'An', speichert: 'Speichert …', offline: 'Offline', konflikt: 'Bitte wählen', fehler: 'Fehler', veraltet: 'Update nötig',
};

/** Der Satz über den Einstellungen */
export const syncLine = (status: SyncStatus, last: string | null | undefined): Line => {
  switch (status) {
    case 'aus':
      return ['Nur auf diesem Gerät.', 'Mit einem Konto ist überall alles gleich.'];
    case 'verbinde':
    case 'speichert':
      return ['Wird abgeglichen.', 'Du kannst einfach weitermachen.'];
    case 'offline':
      return ['Du bist offline.', 'Abgeglichen wird, sobald du wieder Netz hast.'];
    case 'konflikt':
      return ['Zwei Stände.', 'Wähl aus, welcher gelten soll.'];
    case 'fehler':
      return ['Der Abgleich hakt.', 'Daywerk versucht es gleich noch einmal.'];
    case 'veraltet':
      return ['Bitte neu laden.', 'Ein anderes Gerät hat schon eine neuere Version.'];
    default:
      return ['Alles ist synchron.', last ? `Zuletzt ${last}.` : undefined];
  }
};

/** „Zuletzt zwei Änderungen vom anderen Gerät übernommen.“ */
export function mergeText(m: MergeStats): string {
  const n = m.fromRemote;
  const changes = n === 0 ? 'Vom anderen Gerät kam nichts Neues' : `${n} ${n === 1 ? 'Änderung' : 'Änderungen'} vom anderen Gerät übernommen`;
  return `${changes}.${m.conflicts ? ` ${m.conflicts === 1 ? 'Ein Eintrag war' : `${m.conflicts} Einträge waren`} auf beiden geändert, dort gilt dieses Gerät.` : ''}`;
}

export function SyncBadge() {
  const { status } = useSync();
  const [StatusIcon, text] = STATUS_TEXT[status];
  return (
    <a className="nav-link" href="#/einstellungen/sync">
      <StatusIcon size={20} strokeWidth={1.9} aria-hidden="true" />
      <span>{text}</span>
    </a>
  );
}

export function ConflictBanner() {
  const { conflict, resolve } = useSync();
  if (!conflict) return null;
  const at = new Date(conflict.at).toLocaleString('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return (
    <section className="conflict" role="alert">
      <p className="alert"><strong>Zwei verschiedene Stände.</strong> Auf einem anderen Gerät hat sich etwas geändert, und hier gibt es Änderungen, die noch nicht in der Cloud sind.</p>
      <button type="button" className="primary wide" onClick={() => void resolve('beides')}>Beides zusammenführen</button>
      <ul className="list">
        <Row title="Stand aus der Cloud nehmen" sub={`Vom ${at}`} onClick={() => void resolve('cloud')} />
        <Row
          title="Stand dieses Geräts behalten"
          onClick={() => void askConfirm({ title: 'Stand dieses Geräts behalten?', message: 'Der Stand in der Cloud wird dadurch ersetzt.', action: 'Cloud ersetzen', danger: true }).then((ok) => { if (ok) void resolve('geraet'); })}
        />
      </ul>
    </section>
  );
}

/** Konto und Abgleich: Stand und Aktionen, ohne Anmeldung das Formular */
export function CloudPanel() {
  const s = useSync();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [info, setInfo] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<string | void>) => {
    setBusy(true);
    setErr('');
    setInfo('');
    try {
      const msg = await action();
      if (msg) setInfo(msg);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const result = <>{info && <p className="note" role="status">{info}</p>}{err && <p className="alert" role="alert">{err}</p>}</>;

  if (s.recovery) {
    return (
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await s.setNewPassword(password);
            return 'Neues Passwort gespeichert.';
          });
        }}
      >
        <div className="fields"><label>Neues Passwort<input type="password" autoComplete="new-password" minLength={8} placeholder="mindestens 8 Zeichen" value={password} onChange={(e) => setPassword(e.target.value)} required /></label></div>
        {result}
        <button type="submit" className="primary wide" disabled={busy}>Passwort sichern</button>
      </form>
    );
  }

  if (s.user) {
    const text = STATUS_TEXT[s.status][1];
    const last = s.lastSynced && s.status === 'synchron' ? new Date(s.lastSynced).toLocaleString('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
    return (
      <div className="stack">
        <div className="fields">
          <Field title="Abgleich" text={last ? `Zuletzt am ${last}` : text}><button type="button" className="small-pill" onClick={s.syncNow}>Abgleichen</button></Field>
          <Field title="Konto" text={s.user.email} />
        </div>
        {s.error && <p className="alert">{s.error}</p>}
        {s.merged && <p className="note">Um {new Date(s.merged.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} zusammengeführt. {mergeText(s.merged)}</p>}
        <p className="note">Daywerk speichert von selbst und gleicht alle Geräte ab, auf denen du angemeldet bist. Ändern iPhone und PC gleichzeitig etwas, führt es beides Eintrag für Eintrag zusammen. Ohne Internet arbeitest du normal weiter.</p>
        <div>
          <button type="button" className="row-button ruled" onClick={() => void s.signOut(false)}>Abmelden</button>
          <button type="button" className="row-button ruled danger" onClick={() => void askConfirm({ title: 'Abmelden und Gerät leeren?', message: 'Alle Daten verschwinden von diesem Gerät. In der Cloud bleiben sie erhalten.', action: 'Abmelden und leeren', danger: true }).then((ok) => { if (ok) void s.signOut(true); })}>Abmelden und Gerät leeren</button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => s.signIn(email, password));
      }}
    >
      <div className="fields">
        <label>E-Mail<input type="email" autoComplete="email" placeholder="name@beispiel.de" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Passwort<input type="password" autoComplete="current-password" placeholder="mindestens 8 Zeichen" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
      </div>
      {result}
      <div className="row fill">
        <button type="button" disabled={busy || !email || password.length < 8} onClick={() => void run(() => s.signUp(email, password))}>Konto erstellen</button>
        <button type="submit" className="primary" disabled={busy}>Anmelden</button>
      </div>
      <button
        type="button" className="more" disabled={busy || !email}
        onClick={() => void run(async () => {
          await s.resetPassword(email);
          return 'Falls es ein Konto gibt, ist eine E-Mail zum Zurücksetzen unterwegs.';
        })}
      >Passwort vergessen</button>
      <p className="note">Mit einem Konto sind deine Daten auf allen Geräten gleich. Nur du kannst sie sehen.</p>
    </form>
  );
}
