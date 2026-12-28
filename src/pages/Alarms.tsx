import { useEffect, useState } from 'react';
import { Moon, Pencil, SkipForward, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { Alarm, ID } from '../types';
import {
  activeLabel, alarmLine, CHALLENGES, defaultAlarm, defaultSleep, hasTask, isPaused, isPunctual, isSkipping, nextAlarm, nextRing, quickAlarm, repeatLabel, skipNext,
  SLEEP_GOALS, untilLabel, wakeStats, type ActiveAlarm,
} from '../lib/alarm';
import { addDays, dayMonth, hhmm, longDate, today } from '../lib/dates';
import { times } from '../lib/headline';
import { formatMinutes } from '../lib/tasks';
import { isMobile } from '../lib/notify';
import { isNativeApp, nativeAlarmPermission, type AlarmPermission } from '../lib/native';
import { deleteSoundFile, endNativeAlarm, loadNativeActive, openAlarmTask, removeNativeClip, SYNC_EVENT, unlockAlarmAudio, useActiveAlarms } from '../components/alarm';
import { AlarmSheet } from '../components/alarmsheet';
import { SnoozeFun } from '../components/fun';
import { Full } from '../components/full';
import { MoreButton, usePressMenu, type MenuEntry } from '../components/pressmenu';
import { AddButton } from '../components/sheet';
import { useToast } from '../components/toast';
import { Field, PageHeader, Panel, Stat, Stepper, Toggle } from '../components/ui';

/** Uhr für den Nachttisch: groß, orange und gedimmt, damit sie nachts nicht blendet. Der Bildschirm bleibt an. */
function NightMode({ alarms, onClose }: { alarms: Alarm[]; onClose: () => void }) {
  const [now, setNow] = useState(() => new Date());
  const [awake, setAwake] = useState(true);
  const [dim, setDim] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    type Lock = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<Lock> } };
    let lock: Lock | null = null;
    const acquire = () => {
      if (!nav.wakeLock) return setAwake(false);
      nav.wakeLock.request('screen').then((l) => (lock = l)).catch(() => setAwake(false));
    };
    const onVisible = () => document.visibilityState === 'visible' && acquire();
    acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => undefined);
    };
  }, []);
  const next = nextAlarm(alarms, now);
  return (
    <Full label="Nachtmodus" className={`night dim-${dim}`} onClose={onClose}>
      <button type="button" className="night-face" onClick={() => setDim((d) => (d + 1) % 3)} aria-label="Uhr dimmen">
        <time>{hhmm(now)}</time>
        <span>{next ? `Wecker um ${next.alarm.time}, ${untilLabel(next.at, now)}` : 'Kein Wecker ist gestellt'}</span>
      </button>
      <p className="note">{awake ? 'Ein Tipp dimmt die Uhr. Lass das Handy am Kabel und Daywerk offen.' : 'Dieses Handy schaltet den Bildschirm ab. Stell die automatische Sperre auf „Nie“.'}</p>
    </Full>
  );
}

/** Ein Wecker in der Liste: antippen bearbeitet, halten öffnet das Menü */
function AlarmRow({ alarm, now, active, onEdit, menu }: { alarm: Alarm; now: Date; active?: ActiveAlarm; onEdit: () => void; menu: object }) {
  const { update } = useStore();
  const next = nextRing(alarm, now);
  const skipping = isSkipping(alarm, now);
  const paused = isPaused(alarm, now);
  const on = alarm.enabled || !!active;
  // Schlummert, klingelt oder wartet auf die Aufgabe: bleibt sichtbar und zeigt das statt der nächsten Weckzeit
  const status = active ? activeLabel(active, now.getTime())
    : !alarm.enabled ? '' : paused ? `Pause bis ${dayMonth(alarm.pausedUntil!, today())}` : skipping ? `Setzt am ${dayMonth(alarm.skip!, today())} aus` : next ? `Klingelt ${untilLabel(next, now)}` : '';
  const about = [alarm.label, repeatLabel(alarm), hasTask(alarm) && CHALLENGES.find((c) => c.id === alarm.challenge)?.label].filter(Boolean).join(', ');
  return (
    <li className={`alarm ${on ? '' : 'off'}`} {...menu}>
      <button type="button" className="grow" onClick={onEdit}>
        <time>{alarm.time}</time>
        <span>{about}</span>
        {status && <small>{(active || paused || skipping) && <i className="dot" aria-hidden="true" />}{status}</small>}
      </button>
      <input
        type="checkbox"
        className="switch"
        checked={on}
        onChange={(e) => {
          if (e.target.checked) unlockAlarmAudio();
          update('alarms', alarm.id, { enabled: e.target.checked, armedAt: Date.now() });
          // Aus heißt aus, auch wenn er am iPhone gerade klingelt oder schlummert
          if (!e.target.checked) void endNativeAlarm(alarm.id);
        }}
        aria-label={`Wecker ${alarm.time} ${alarm.enabled ? 'ausschalten' : 'einschalten'}`}
      />
    </li>
  );
}

function WakeStatsPanel() {
  const { data } = useStore();
  if (data.wakeLogs.length === 0) return null;
  const s = wakeStats(data.wakeLogs, new Date());
  return (
    <Panel title="Aufstehen">
      <div className="stats three">
        <Stat label="Im Schnitt auf" value={s.avgWake ?? 'offen'} />
        <Stat label="Je Morgen geschlummert" value={s.avgSnoozes.toLocaleString('de-DE')} />
        <Stat label="Pünktlich am Stück" value={s.streak} />
      </div>
      <ul className="list day-list">
        {s.recent.slice(0, 7).map((l) => {
          const late = Math.max(0, Math.round((l.offAt - l.ringAt) / 60_000));
          return (
            <li key={l.id}>
              <div className="grow">
                <time>{hhmm(new Date(l.offAt))}</time>
                <span className="grow"><strong>{longDate(l.date).split(',')[0]}{!isPunctual(l) && <i className="dot" aria-label="spät" />}</strong></span>
                <span className="value">{l.snoozes > 0 ? `${times(l.snoozes)} geschlummert` : late > 0 ? `nach ${late} Min.` : 'sofort'}</span>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="note">Pünktlich heißt ohne Schlummern und spätestens zehn Minuten nach dem Klingeln. Gezählt wird, was du in Daywerk ausschaltest.</p>
    </Panel>
  );
}

export function Alarms() {
  const { data, add, update, remove, updateSettings, mutate } = useStore();
  const { show } = useToast();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<ID | null>(null);
  const [night, setNight] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  // In der App fragen, welche Wecker am iPhone gerade schlummern – auch wenn das am Sperrbildschirm passiert ist
  const running = useActiveAlarms();
  useEffect(() => {
    if (!isNativeApp()) return;
    void loadNativeActive();
    const id = setInterval(() => void loadNativeActive(), 15_000);
    return () => clearInterval(id);
  }, []);
  const snoozing = data.alarms
    .map((a) => ({ alarm: a, run: running.get(a.id) }))
    .find((x) => x.run?.state === 'schlummert' && !!x.run.until && x.run.until > now.getTime());
  const open = isNativeApp() ? data.alarms.filter((a) => running.has(a.id)) : [];
  const editing = data.alarms.find((a) => a.id === editingId);
  const alarms = [...data.alarms].sort((x, y) => x.time.localeCompare(y.time));
  const mobile = isMobile();
  const [real, setReal] = useState<AlarmPermission | null>(() => (isNativeApp() ? null : 'unavailable'));
  useEffect(() => {
    void nativeAlarmPermission(false).then(setReal);
  }, [data.alarms]);
  const native = real === 'granted';
  const [failed, setFailed] = useState(0);
  useEffect(() => {
    const onSync = (e: Event) => setFailed((e as CustomEvent<number>).detail);
    window.addEventListener(SYNC_EVENT, onSync);
    return () => window.removeEventListener(SYNC_EVENT, onSync);
  }, []);

  const sleep = data.settings.sleep ?? defaultSleep();
  const setSleep = (patch: Partial<typeof sleep>) => updateSettings({ sleep: { ...sleep, ...patch } });
  const next = nextAlarm(data.alarms, now);
  const pausedUntil = data.alarms.map((a) => (isPaused(a, now) ? a.pausedUntil! : '')).sort().at(-1) ?? '';
  const pauseAll = (until: string) => mutate((d) => ({ ...d, alarms: d.alarms.map((a) => ({ ...a, pausedUntil: until || undefined })) }));
  const { press, element } = usePressMenu();
  const drop = (alarm: Alarm) => {
    remove('alarms', alarm.id);
    void deleteSoundFile(alarm.id);
    void removeNativeClip(alarm.id);
    show('Wecker gelöscht', { label: 'Widerrufen', run: () => add('alarms', { ...alarm, ...(alarm.sound === 'datei' ? { sound: 'ton' as const, soundName: undefined } : {}) }) });
  };
  const entries = (alarm: Alarm): MenuEntry[] => {
    const skipping = isSkipping(alarm, now);
    return [
      { label: 'Bearbeiten', icon: <Pencil size={20} />, run: () => setEditingId(alarm.id) },
      ...(alarm.days.length > 0 && alarm.enabled ? [{ label: skipping ? 'Doch klingeln' : 'Einmal auslassen', icon: <SkipForward size={20} />, run: () => update('alarms', alarm.id, skipping ? { skip: undefined } : skipNext(alarm, now)) }] : []),
      { label: 'Löschen', icon: <Trash2 size={20} />, danger: true, run: () => drop(alarm) },
    ];
  };
  const sleepNow = () => { unlockAlarmAudio(); setNight(true); };

  return (
    <>
      <PageHeader
        title="Wecker"
        headline={alarmLine({ next: next?.at ?? null, now, goal: sleep.goal, snoozed: snoozing && { time: snoozing.alarm.time, until: new Date(snoozing.run!.until!) }, pausedUntil })}
        actions={<><MoreButton label="Mehr zum Wecker" entries={[{ label: 'Nachtmodus', icon: <Moon size={20} />, run: sleepNow }]} /><AddButton label="Neuer Wecker" onClick={() => setAdding(true)} /></>}
      />
      {(open.length > 0 || pausedUntil || !mobile || (native && failed > 0)) && (
        <div className="notices">
          {open.map((a) => (
            <div key={a.id} className="alert" role="status">
              <strong>{a.label.trim() || `Wecker ${a.time}`}</strong>
              <p>{activeLabel(running.get(a.id)!, now.getTime())}.{hasTask(a) ? ' Lös die Aufgabe, dann ist er aus.' : ''}</p>
              <button type="button" className="primary wide" onClick={() => { unlockAlarmAudio(); openAlarmTask(a.id); }}>{hasTask(a) ? 'Aufgabe lösen' : 'Jetzt ausschalten'}</button>
            </div>
          ))}
          {native && failed > 0 && <p className="alert" role="alert">{failed === 1 ? 'Ein Wecker ließ' : `${failed} Wecker ließen`} sich am iPhone nicht stellen. Schalt {failed === 1 ? 'ihn' : 'sie'} aus und wieder ein.</p>}
          {pausedUntil && <div className="alert" role="status"><strong>Pause bis {dayMonth(pausedUntil, today())}</strong><div className="row"><button type="button" className="small-pill" onClick={() => pauseAll('')}>Weiter klingeln</button></div></div>}
          {!mobile && <p className="note">Geklingelt wird nur am Handy. Hier stellst du die Wecker und probierst sie aus.</p>}
        </div>
      )}
      <ul className="list alarms">
        {alarms.map((a) => <AlarmRow key={a.id} alarm={a} now={now} active={running.get(a.id)} onEdit={() => setEditingId(a.id)} menu={press(() => ({ title: a.time, hint: a.label || repeatLabel(a), entries: entries(a) }))} />)}
      </ul>
      {element}

      <Panel title="Kurz schlafen">
        <div className="chips even">
          {[20, 30, 60, 90].map((m) => (
            <button key={m} type="button" onClick={() => { unlockAlarmAudio(); add('alarms', quickAlarm(m, new Date())); show(`Klingelt in ${formatMinutes(m)}`); }}>{formatMinutes(m)}</button>
          ))}
        </div>
      </Panel>

      <Panel title="Schlaf">
        <div className="fields">
          <Field title="So lange will ich schlafen">
            <Stepper
              label="Schlafziel"
              value={`${(sleep.goal / 60).toLocaleString('de-DE')} Std.`}
              canDown={SLEEP_GOALS.some((g) => g < sleep.goal)}
              canUp={SLEEP_GOALS.some((g) => g > sleep.goal)}
              onStep={(dir) => {
                const list = dir === 1 ? SLEEP_GOALS.filter((g) => g > sleep.goal) : SLEEP_GOALS.filter((g) => g < sleep.goal).reverse();
                if (list[0] !== undefined) setSleep({ goal: list[0] });
              }}
            />
          </Field>
          <Toggle title="An die Schlafenszeit erinnern" on={sleep.remind} onChange={(remind) => setSleep({ remind })} />
          <label>Alle pausieren bis<input type="date" value={pausedUntil} min={today()} max={addDays(today(), 365)} onChange={(e) => pauseAll(e.target.value)} /></label>
        </div>
      </Panel>

      <SnoozeFun />
      <WakeStatsPanel />

      {isNativeApp() && real !== null && real !== 'unavailable' && (
        <Panel title="Echter iPhone-Wecker">
          {native ? (
            <p className="note">
              Deine Wecker klingeln laut, auch wenn das iPhone gesperrt oder lautlos ist oder „Nicht stören“ läuft. Nach „Stopp“ öffnet eine Mitteilung die Aufgabe.
              Löst du sie nicht innerhalb einer Minute, klingelt er wieder. Ausgelassene und pausierte Wecker kennt das iPhone zwei Wochen im Voraus, öffne Daywerk also ab und zu.
            </p>
          ) : real === 'denied' ? (
            <p className="note">Daywerk darf keine Wecker stellen. Erlaub es in den iPhone-Einstellungen unter „Apps“, „Daywerk“ und „Wecker“, dann klingeln sie auch bei gesperrtem iPhone.</p>
          ) : (
            <>
              <p className="note">Erlaub Daywerk, echte Wecker zu stellen. Dann klingeln sie auch, wenn das iPhone gesperrt oder lautlos ist.</p>
              <button type="button" className="primary wide" onClick={() => void nativeAlarmPermission(true).then(setReal)}>Wecker erlauben</button>
            </>
          )}
        </Panel>
      )}
      {mobile && !native && !isNativeApp() && (
        <Panel title="Damit er klingelt">
          <p className="note">Im Browser schläft Daywerk ein, sobald der Bildschirm ausgeht. Starte darum vor dem Schlafen den Nachtmodus, lass das Handy am Kabel und dreh die Lautstärke auf.</p>
          <button type="button" className="wide" onClick={sleepNow}>Nachtmodus starten</button>
        </Panel>
      )}
      {adding && <AlarmSheet initial={defaultAlarm()} native={native} onClose={() => setAdding(false)} />}
      {editing && <AlarmSheet key={editing.id} id={editing.id} initial={editing} native={native} onClose={() => setEditingId(null)} />}
      {night && <NightMode alarms={data.alarms} onClose={() => setNight(false)} />}
    </>
  );
}
