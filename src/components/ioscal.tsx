import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { newId, useStore } from '../store';
import type { Data, EventColor, IosCalendarSettings, IosMirrorKind } from '../types';
import { AntonExtras, isNativeApp } from '../lib/native';
import {
  applySync, calendarOf, defaultIosCal, DEFAULT_MIRROR_KINDS, feedIdFor, isIosEvent, mergeCalendars, MIRROR_KINDS, MIRROR_TITLE, mirrorItems, planSync, windows,
  type NativeEvent, type OpResult,
} from '../lib/ioscal';
import { EVENT_COLORS } from '../lib/calendar';
import { baseEntries, ColorDots } from './calendar';
import { askConfirm } from './dialog';
import { Sheet } from './sheet';
import { useToast } from './toast';
import { Field, Toggle } from './ui';

/**
 * iPhone-Kalender: gleicht in der App regelmäßig mit EventKit ab (Logik in lib/ioscal.ts).
 * Stand des letzten Abgleichs bleibt auf dem Gerät (localStorage), damit er nicht bei jedem Abgleich synchronisiert wird.
 */

const STATE_KEY = 'antonos:iphone-kalender';
const EVENT = 'antonos:iphone-kalender';
const NOW = 'antonos:iphone-kalender-jetzt';

/** Laufender Abgleich (es läuft immer nur einer) */
let current: Promise<void> | null = null;
/** Während eines Abgleichs kam ein neuer Anlass: danach gleich noch einmal */
let again = false;
/** Eigene Änderungen lösen ebenfalls „Kalender geändert“ aus – die zählen nicht */
let quietUntil = 0;

export interface IosCalState {
  /** Letzter erfolgreicher Abgleich (ms) */
  at: number;
  imported: number;
  mirrored: number;
  error: string;
  busy: boolean;
}

const EMPTY: IosCalState = { at: 0, imported: 0, mirrored: 0, error: '', busy: false };

function readState(): IosCalState {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(STATE_KEY) || 'null') as Partial<IosCalState> | null), busy: !!current };
  } catch {
    return { ...EMPTY, busy: !!current };
  }
}

function writeState(patch: Partial<IosCalState>) {
  try {
    const next: Partial<IosCalState> = { ...readState(), ...patch };
    delete next.busy;
    localStorage.setItem(STATE_KEY, JSON.stringify(next));
  } catch {
    // dann eben ohne Merken
  }
  window.dispatchEvent(new Event(EVENT));
}

function message(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/not implemented|UNIMPLEMENTED/i.test(text)) return 'Diese App-Version kann das noch nicht. Aktualisiere Daywerk über TestFlight.';
  return text || 'Der Abgleich mit dem iPhone-Kalender ist fehlgeschlagen.';
}

const DENIED = 'Kein Zugriff auf deine iPhone-Kalender. Erlaube ihn in den iPhone-Einstellungen unter „Apps“, „Daywerk“ und „Kalender“ mit „Voller Zugriff“.';

type Store = { get: () => Data; mutate: (fn: (d: Data) => Data) => void };

/** Abgleich anstoßen; läuft schon einer, folgt danach noch einer. `disconnect` wartet und räumt auf. */
function syncOnce(store: Store, disconnect = false): Promise<void> {
  if (current) {
    if (!disconnect) {
      again = true;
      return current;
    }
    return current.then(() => syncOnce(store, true));
  }
  current = runSync(store, disconnect).finally(() => {
    current = null;
    writeState({});
    if (again && !disconnect) {
      again = false;
      void syncOnce(store);
    }
  });
  writeState({});
  return current;
}

/** Ein Abgleich; `disconnect` löscht dabei die Kopien im Kalender „Daywerk“ und gibt alle Kalender frei */
async function runSync(store: Store, disconnect: boolean): Promise<void> {
  const ios = store.get().settings.iosCal;
  if (!isNativeApp() || !ios?.enabled) return;
  try {
    const { state } = await AntonExtras.calendarStatus({ ask: false });
    if (state !== 'granted') throw new Error(DENIED);
    const mirrorId = ios.mirror && !disconnect ? (await AntonExtras.calendarEnsure({ title: MIRROR_TITLE, id: ios.mirrorId })).id : ios.mirrorId;
    const { calendars: live } = await AntonExtras.calendarList();
    const calendars = mergeCalendars(ios.calendars, live, mirrorId);
    if (!disconnect && (calendars !== ios.calendars || mirrorId !== ios.mirrorId)) {
      store.mutate((d) => (d.settings.iosCal ? { ...d, settings: { ...d.settings, iosCal: { ...d.settings.iosCal, calendars: mergeCalendars(d.settings.iosCal.calendars, live, mirrorId), mirrorId } } } : d));
    }
    const settings: IosCalendarSettings = disconnect
      ? { ...ios, calendars: calendars.map((c) => ({ ...c, on: false })), mirror: false, mirrorId }
      : { ...ios, calendars, mirrorId };

    const w = windows(new Date());
    const present = new Set(live.map((c) => c.id));
    const ids = settings.calendars.filter((c) => c.on && c.id !== mirrorId && present.has(c.id)).map((c) => c.id);
    const imported: NativeEvent[] = ids.length ? (await AntonExtras.calendarEvents({ from: `${w.importFrom}T00:00`, to: `${w.importTo}T23:59`, calendars: ids })).events : [];
    const mirrored: NativeEvent[] = mirrorId && present.has(mirrorId)
      ? (await AntonExtras.calendarEvents({ from: `${w.mirrorFrom}T00:00`, to: `${w.mirrorTo}T23:59`, calendars: [mirrorId] })).events
      : [];

    const d = store.get();
    const own = new Set(d.events.filter((e) => !e.feedId && !e.ext).map((e) => e.id));
    const wanted = settings.mirror ? mirrorItems(baseEntries(d), settings.mirrorKinds ?? DEFAULT_MIRROR_KINDS, own, w.mirrorFrom, w.mirrorTo) : [];
    const plan = planSync({ events: d.events, settings, imported, mirrored, mirror: wanted, newId });
    let results: OpResult[] = [];
    if (plan.ops.length) {
      quietUntil = Date.now() + 5000;
      results = (await AntonExtras.calendarApply({ ops: plan.ops })).results;
      quietUntil = Date.now() + 5000;
    }
    store.mutate((cur) => applySync(cur, plan, results));
    const failed = results.filter((r) => !r.ok && !r.missing);
    writeState({
      at: Date.now(),
      imported: imported.filter((n) => !n.url.startsWith('antonos://')).length,
      mirrored: wanted.length,
      error: failed.length ? `${failed.length} ${failed.length === 1 ? 'Änderung ließ' : 'Änderungen ließen'} sich nicht ins iPhone übernehmen (${failed[0].error ?? 'unbekannt'}).` : '',
    });
  } catch (e) {
    writeState({ error: message(e) });
  }
}

/** Abgleich beim Start, alle 15 Minuten, beim Zurückkehren in die App, nach Änderungen in Daywerk und im iPhone-Kalender */
export function useIosCalendar() {
  const { data, mutate } = useStore();
  const ref = useRef(data);
  ref.current = data;
  const enabled = isNativeApp() && !!data.settings.iosCal?.enabled;

  useEffect(() => {
    if (!enabled) return;
    const store: Store = { get: () => ref.current, mutate };
    const run = () => void syncOnce(store);
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const soon = (ms: number) => {
      clearTimeout(debounce);
      debounce = setTimeout(run, ms);
    };
    const first = setTimeout(run, 4000);
    const timer = setInterval(run, 15 * 60_000);
    const visible = () => document.visibilityState === 'visible' && soon(1500);
    const now = () => soon(0);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener(NOW, now);
    let handle: { remove: () => Promise<void> } | undefined;
    let gone = false;
    void AntonExtras.addListener('calendarChanged', () => {
      if (Date.now() > quietUntil) soon(2000);
    }).then((h) => {
      if (gone) void h.remove();
      else handle = h;
    }).catch(() => undefined);
    return () => {
      gone = true;
      clearTimeout(first);
      clearTimeout(debounce);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener(NOW, now);
      void handle?.remove();
    };
  }, [enabled, mutate]);

  // Änderungen in Daywerk (Termine, Stundenplan, Prüfungen, Reisen, Einstellungen) nach kurzer Pause übernehmen
  const { events, courses, exams, trips, settings } = data;
  const ios = settings.iosCal;
  const semester = settings.semester;
  const first = useRef(true);
  useEffect(() => {
    if (!enabled) return;
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => window.dispatchEvent(new Event(NOW)), 3000);
    return () => clearTimeout(t);
  }, [enabled, events, courses, exams, trips, ios, semester]);
}

function useIosCalState() {
  const [state, setState] = useState(readState);
  useEffect(() => {
    const on = () => setState(readState());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return state;
}

const ago = (ms: number) => {
  const min = Math.round((Date.now() - ms) / 60_000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  return h < 24 ? `vor ${h} Std.` : `vor ${Math.round(h / 24)} Tagen`;
};

/** Verbinden, Kalender wählen, Spiegeln, Trennen */
export function IosCalendarPanel() {
  const { data, mutate } = useStore();
  const { show } = useToast();
  const state = useIosCalState();
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const ios = data.settings.iosCal;
  const native = isNativeApp();

  const set = (patch: Partial<IosCalendarSettings>) =>
    mutate((d) => ({ ...d, settings: { ...d.settings, iosCal: { ...(d.settings.iosCal ?? defaultIosCal()), ...patch } } }));

  if (!native) {
    const count = ios?.enabled ? ios.calendars.filter((c) => c.on).length : 0;
    return (
      <p className="empty">
        {ios?.enabled
          ? `In der iPhone-App verbunden. Termine aus ${count === 1 ? 'einem iPhone-Kalender' : `${count} iPhone-Kalendern`} erscheinen hier mit.`
          : 'In der iPhone-App kannst du deine iPhone-Kalender (iCloud, Google, Exchange, Uni) verbinden. Termine laufen dann in beide Richtungen.'}
      </p>
    );
  }

  const connect = async () => {
    setAsking(true);
    try {
      const { state: s } = await AntonExtras.calendarStatus({ ask: true });
      if (s !== 'granted') return show(DENIED, undefined, 9000);
      set({ enabled: true });
      setTimeout(() => window.dispatchEvent(new Event(NOW)), 300);
    } catch (e) {
      show(message(e), undefined, 8000);
    } finally {
      setAsking(false);
    }
  };

  if (!ios?.enabled) {
    return (
      <>
        <p className="empty">Hol dir deine Kalender aus iCloud, Google, Exchange oder der Uni nach Daywerk. Deine Termine stehen dafür auch im iPhone-Kalender, auf der Watch und in Siri.</p>
        <button type="button" onClick={() => void connect()} disabled={asking}>{asking ? 'Fragt …' : 'iPhone-Kalender verbinden'}</button>
      </>
    );
  }

  const kinds = ios.mirrorKinds ?? DEFAULT_MIRROR_KINDS;
  const toggleKind = (k: IosMirrorKind) => set({ mirrorKinds: kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k] });
  const calendars = [...ios.calendars].sort((a, b) => a.source.localeCompare(b.source, 'de') || a.name.localeCompare(b.name, 'de'));
  const counts = new Map<string, number>();
  for (const e of data.events) {
    const c = calendarOf(e);
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }

  const setColor = (id: string, color: EventColor) =>
    mutate((d) => ({
      ...d,
      events: d.events.map((e) => (e.feedId === feedIdFor(id) ? { ...e, color } : e)),
      settings: { ...d.settings, iosCal: d.settings.iosCal && { ...d.settings.iosCal, calendars: d.settings.iosCal.calendars.map((c) => (c.id === id ? { ...c, color } : c)) } },
    }));

  const disconnect = async () => {
    if (!(await askConfirm({ title: 'iPhone-Kalender trennen?', message: 'Die übernommenen Termine verschwinden aus Daywerk, die Kopien im iPhone-Kalender „Daywerk“ werden gelöscht. Deine Termine auf dem iPhone bleiben, wie sie sind.', action: 'Trennen', danger: true }))) return;
    await syncOnce({ get: () => data, mutate }, true);
    mutate((d) => ({ ...d, events: d.events.filter((e) => !isIosEvent(e)), settings: { ...d.settings, iosCal: d.settings.iosCal && { ...d.settings.iosCal, enabled: false, deleted: [] } } }));
    show('iPhone-Kalender getrennt');
  };

  const picked = calendars.find((c) => c.id === open);
  return (
    <>
      <div className="row between">
        <p className={`note ${state.error ? 'late' : ''}`} role={state.error ? 'alert' : undefined}>
          {state.error || (state.at ? `${ago(state.at)} abgeglichen, ${state.imported} ${state.imported === 1 ? 'Termin' : 'Termine'} vom iPhone${ios.mirror ? ` und ${state.mirrored} im Kalender „${MIRROR_TITLE}“` : ''}.`.replace(/^./, (c) => c.toUpperCase()) : 'Wird gleich abgeglichen …')}
        </p>
        <button type="button" className="icon" onClick={() => window.dispatchEvent(new Event(NOW))} disabled={state.busy} aria-label="Jetzt abgleichen" title="Jetzt abgleichen">
          <RefreshCw size={20} className={state.busy ? 'spin' : undefined} />
        </button>
      </div>

      {calendars.length > 0 && (
        <ul className="list">
          {calendars.map((c) => (
            <li key={c.id}>
              {/* Der Punkt ist zugleich die Farbauswahl */}
              <button type="button" className="icon" onClick={() => setOpen(c.id)} aria-label={`Farbe für ${c.name}`}><i className="dot" style={{ ['--c' as string]: EVENT_COLORS[c.color]?.hex }} /></button>
              <span className="grow">
                <strong>{c.name}</strong>
                <small>{[c.source || 'iPhone', !c.writable && 'nur lesen', c.on && counts.get(c.id) && `${counts.get(c.id)} ${counts.get(c.id) === 1 ? 'Termin' : 'Termine'}`].filter(Boolean).join(', ')}</small>
              </span>
              <input
                type="checkbox" className="switch" checked={c.on} aria-label={`${c.name} übernehmen`}
                onChange={(e) => set({ calendars: ios.calendars.map((x) => (x.id === c.id ? { ...x, on: e.target.checked } : x)) })}
              />
            </li>
          ))}
        </ul>
      )}
      {picked && (
        <Sheet title={picked.name} onClose={() => setOpen(null)}>
          <Field title="Farbe" text="Als kleiner Punkt im Kalender" wrap><ColorDots value={picked.color} onChange={(color) => color && setColor(picked.id, color)} none={false} /></Field>
        </Sheet>
      )}

      <Toggle
        title="Daywerk-Termine aufs iPhone" on={ios.mirror} onChange={(mirror) => set({ mirror })}
        text={`Sie stehen dann im iPhone-Kalender „${MIRROR_TITLE}“, auf der Watch, im Sperrbildschirm und in Siri. Neue Termine dort landen in Daywerk.`}
      />
      {ios.mirror && (
        <div className="chips" role="group" aria-label="Was aufs iPhone kommt">
          {MIRROR_KINDS.map((k) => <button key={k.id} type="button" className={kinds.includes(k.id) ? 'selected' : ''} aria-pressed={kinds.includes(k.id)} onClick={() => toggleKind(k.id)}>{k.label}</button>)}
        </div>
      )}
      <p className="note">Änderungen an übernommenen Terminen landen auch auf dem iPhone, gelöschte verschwinden dort ebenfalls. Aus schreibgeschützten Kalendern blendet Daywerk gelöschte Termine nur aus.</p>
      <button type="button" className="row-button ruled danger" onClick={() => void disconnect()}>Trennen</button>
    </>
  );
}
