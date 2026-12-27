import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pause, Play, SkipForward, X, Zap } from 'lucide-react';
import { newId, useStore } from '../store';
import type { Data, FocusSession } from '../types';
import { toDateStr, today } from '../lib/dates';
import {
  defaultFocusConfig, focusMode, idleTimer, mmss, pause as pauseTimer, phaseMinutes, remainingMs, skip as skipTimer,
  start as startTimer, stop as stopTimer, tick, type FocusConfig, type FocusTimer,
} from '../lib/focus';
import { duration, word } from '../lib/headline';
import { notify } from '../lib/notify';
import { Float } from './float';
import { ClockRing, Full, FullDone, Key } from './full';
import { useToast } from './toast';
import { useUndoable } from './undo';

const KEY = 'antonos:focus';

interface FocusCtx {
  timer: FocusTimer;
  /** Restzeit der laufenden Phase in ms */
  left: number;
  /** Anteil der Phase, der schon vorbei ist (0–1) */
  progress: number;
  /** Uhr im Vollbild; zu heißt: Kapsel über der Leiste unten */
  open: boolean;
  setOpen(open: boolean): void;
  /** Alle Runden sind durch */
  finished: { rounds: number; minutes: number } | null;
  closeFinished(): void;
  /** Starten öffnet das Vollbild, Fortsetzen lässt alles, wie es ist */
  start(): void;
  /** Loslegen bzw. die laufende Uhr zeigen, von überall her */
  enter(): void;
  pause(): void;
  /** Beenden; die schon gearbeitete Zeit bleibt erhalten und lässt sich im Hinweis widerrufen */
  stop(): void;
  skip(): void;
  distract(): void;
  configure(patch: Partial<FocusConfig>): void;
}

const Ctx = createContext<FocusCtx | null>(null);

export function useFocus(): FocusCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useFocus außerhalb des FocusProvider');
  return ctx;
}

function load(): FocusTimer {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<FocusTimer> | null;
    if (raw && typeof raw === 'object' && raw.config) {
      const config = { ...defaultFocusConfig(), ...raw.config };
      return { ...idleTimer(config), ...raw, config };
    }
  } catch {
    // kaputter Eintrag: frisch anfangen
  }
  return idleTimer();
}

export function chime() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    [0, 0.18].forEach((delay, i) => {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.frequency.value = i === 0 ? 880 : 1175;
      gain.gain.setValueAtTime(0.0001, ac.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.2, ac.currentTime + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + delay + 0.5);
      osc.connect(gain).connect(ac.destination);
      osc.start(ac.currentTime + delay);
      osc.stop(ac.currentTime + delay + 0.55);
    });
    setTimeout(() => ac.close(), 1200);
  } catch {
    // ohne Ton
  }
}

const NEXT_TEXT = { fokus: 'Nächste Runde läuft', pause: 'Zeit für eine kurze Pause', 'lange-pause': 'Zeit für eine lange Pause', fertig: 'Alle Runden geschafft' };

type Session = Omit<FocusSession, 'id' | 'date'>;

/** Runde speichern und die gearbeitete Zeit auch an der Aufgabe merken */
const withSession = (d: Data, s: Session, date: string): Data => ({
  ...d,
  sessions: [...d.sessions, { ...s, id: newId(), date }],
  tasks: s.taskId ? d.tasks.map((t) => (t.id === s.taskId ? { ...t, spent: (t.spent ?? 0) + s.minutes } : t)) : d.tasks,
});

/**
 * Der Fokus-Timer läuft global weiter – auch beim Seitenwechsel und nach dem Neuladen
 * (der Zustand liegt im Browser dieses Geräts).
 */
export function FocusProvider({ children }: { children: ReactNode }) {
  const { mutate } = useStore();
  const { show } = useToast();
  const undoable = useUndoable();
  const [timer, setTimer] = useState<FocusTimer>(load);
  const [open, setOpen] = useState(false);
  const [finished, setFinished] = useState<FocusCtx['finished']>(null);
  const [now, setNow] = useState(() => Date.now());
  const timerRef = useRef(timer);
  timerRef.current = timer;

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(timer));
    } catch {
      // Speicher voll o. Ä.
    }
  }, [timer]);

  const save = useCallback((s: Session, date: string) => mutate((d) => withSession(d, s, date)), [mutate]);

  // Takt: Restzeit aktualisieren und Phasenwechsel erkennen
  useEffect(() => {
    if (!timer.running) return;
    const step = () => {
      const t = Date.now();
      setNow(t);
      const r = tick(timerRef.current, t);
      if (r.finished.length === 0) return;
      timerRef.current = r.timer;
      // Runde am Tag ihres Endes zählen (nicht am Tag, an dem die App wieder geöffnet wird)
      r.finished.forEach((f) => f.session && save(f.session, toDateStr(new Date(f.endedAt))));
      setTimer(r.timer);
      const last = r.finished[r.finished.length - 1];
      chime();
      if (last.next === 'fertig') {
        setOpen(false);
        setFinished({ rounds: r.timer.config.rounds, minutes: r.timer.config.rounds * r.timer.config.work });
      } else show(NEXT_TEXT[last.next], undefined, 6000);
      if (document.hidden) void notify('Daywerk Fokus', NEXT_TEXT[last.next], 'fokus');
    };
    step();
    const id = setInterval(step, 500);
    return () => clearInterval(id);
  }, [timer.running, timer.endAt, save, show]);

  const left = remainingMs(timer, now);
  const total = phaseMinutes(timer.config, timer.phase) * 60_000;
  const progress = timer.active && total > 0 ? 1 - left / total : 0;

  // Restzeit im Tab-Titel
  useEffect(() => {
    document.title = timer.active ? `${mmss(left)} ${timer.phase === 'fokus' ? focusMode(timer.config.mode).label : 'Pause'}` : 'Daywerk';
  }, [timer.active, timer.phase, timer.config.mode, left]);

  const start = () => {
    const t = Date.now();
    setNow(t);
    if (!timerRef.current.active) setOpen(true);
    setTimer((x) => startTimer(x, t));
  };

  const value: FocusCtx = {
    timer,
    left,
    progress,
    open,
    setOpen,
    finished,
    closeFinished: () => setFinished(null),
    start,
    enter: () => {
      if (!timerRef.current.running) start();
      setOpen(true);
    },
    pause: () => setTimer((x) => pauseTimer(x, Date.now())),
    stop: () => {
      const r = stopTimer(timerRef.current, Date.now(), true);
      setOpen(false);
      setTimer(r.timer);
      if (r.session) undoable(`${duration(r.session.minutes)} gespeichert`, (d) => withSession(d, r.session!, today()));
    },
    skip: () => setTimer((x) => skipTimer(x, Date.now())),
    distract: () => setTimer((x) => ({ ...x, distractions: x.distractions + 1 })),
    configure: (patch) =>
      setTimer((x) => {
        const config = { ...x.config, ...patch };
        // Läuft nichts, passt sich die angezeigte Zeit sofort an
        return x.active ? { ...x, config } : idleTimer(config);
      }),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Woran gerade gearbeitet wird, und wo man in den Runden steht */
function useFocusText(): [what: string, where: string] {
  const { timer } = useFocus();
  const { data } = useStore();
  const { config, phase, round } = timer;
  const rounds = config.rounds > 1 ? `Runde ${round} von ${config.rounds}` : '';
  if (phase !== 'fokus') return [phase === 'pause' ? 'Kurze Pause' : 'Lange Pause', rounds];
  const task = data.tasks.find((t) => t.id === config.taskId);
  const course = data.courses.find((c) => c.id === config.courseId);
  const what = task?.title ?? course?.name ?? focusMode(config.mode).label;
  return [what, [task && course?.name, rounds].filter(Boolean).join(', ')];
}

/** Läuft der Timer, füllt er den Bildschirm: wofür, die Uhr und drei Tasten */
function FocusFull() {
  const { timer, left, progress, start, pause, stop, skip, distract, setOpen } = useFocus();
  const [what, where] = useFocusText();
  const working = timer.phase === 'fokus';
  return (
    <Full label="Fokus" className="timer" onShrink={() => setOpen(false)}>
      <p className="timer-what" key={what}><strong>{what}</strong><span>{where}</span></p>
      <ClockRing share={progress} paused={!timer.running}><strong role="timer">{mmss(left)}</strong></ClockRing>
      <div className="keys">
        <Key icon={<X size={24} />} onClick={stop}>Beenden</Key>
        <Key main icon={timer.running ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" />} onClick={timer.running ? pause : start}>{timer.running ? 'Pause' : 'Weiter'}</Key>
        {working
          ? <Key icon={timer.distractions || <Zap size={24} />} onClick={distract}>Abgelenkt</Key>
          : <Key icon={<SkipForward size={24} />} onClick={skip}>Auslassen</Key>}
      </div>
    </Full>
  );
}

/** Die Uhr im Vollbild bzw. als Kapsel über der Leiste unten, solange ein Timer aktiv ist */
export function FocusOverlay() {
  const { timer, left, open, setOpen, start, pause, finished, closeFinished } = useFocus();
  const [what, where] = useFocusText();
  if (finished) {
    const { rounds, minutes } = finished;
    return <FullDone label="Fokus geschafft" text={['Geschafft.', `${rounds === 1 ? 'Eine Runde' : `${word(rounds)} Runden`}, ${duration(minutes)}.`]} onClose={closeFinished} />;
  }
  if (!timer.active) return null;
  if (open) return <FocusFull />;
  return (
    <Float label="Fokus">
      <button type="button" className="float-main" onClick={() => setOpen(true)} aria-label={`${what}, Uhr öffnen`}>
        <span><b>{what}</b><small>{where || 'Fokus'}</small></span>
        <strong>{mmss(left)}</strong>
      </button>
      <button type="button" className="icon" onClick={timer.running ? pause : start} aria-label={timer.running ? 'Pausieren' : 'Fortsetzen'}>
        {timer.running ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
      </button>
    </Float>
  );
}

/** Kleine Uhr für die Übersicht */
export function FocusWidget() {
  const { timer, left, progress, start, pause, setOpen } = useFocus();
  const [what, where] = useFocusText();
  return (
    <div className="focus-widget">
      <ClockRing size={132} share={progress} paused={timer.active && !timer.running}><strong>{mmss(left)}</strong></ClockRing>
      <span className="grow"><strong>{what}</strong><small>{timer.active ? where : duration(timer.config.work)}</small></span>
      <button type="button" className={timer.running ? '' : 'primary'} onClick={timer.running ? pause : start}>{timer.running ? 'Pause' : timer.active ? 'Weiter' : 'Starten'}</button>
      {timer.active && <button type="button" onClick={() => setOpen(true)}>Öffnen</button>}
    </div>
  );
}
