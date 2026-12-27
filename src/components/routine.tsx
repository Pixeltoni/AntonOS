import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Pause, Play, SkipForward } from 'lucide-react';
import { newId, useStore } from '../store';
import type { ID, Routine, RoutineRun, RoutineStep } from '../types';
import { today } from '../lib/dates';
import { mmss } from '../lib/focus';
import { bump, success, tap } from '../lib/haptics';
import { cancelRoutineNotices, isNativeApp, planRoutineNotices } from '../lib/native';
import { notify } from '../lib/notify';
import {
  currentStep, extendStep, habitCheck, isFinished, MAX_RUNS, nextStep, pauseRun, resumeRun, routineMinutes, routineStreak, runSummary, startRun, stepDuration, stepEnd,
  stepLeft, stepShare, syncRun, upcoming, type RoutineRunState,
} from '../lib/routines';
import { duration } from '../lib/headline';
import { chime } from './focus';
import { Float } from './float';
import { ClockRing, Full, FullDone, Key, Segments } from './full';
import { Sym } from './icons';
import { useNow } from './rest';
import { Ring } from './ui';

const KEY = 'antonos:routine';

interface Finished {
  routine: Routine;
  summary: RoutineRun;
  streak: number;
}

interface RoutineCtx {
  run: RoutineRunState | null;
  routine: Routine | null;
  /** Vollbild mit dem großen Ring offen */
  open: boolean;
  setOpen(open: boolean): void;
  start(id: ID): void;
  /** Schritt erledigt */
  done(): void;
  skip(): void;
  /** Mehr Zeit für den Schritt (Standard 1 Min.) */
  extend(seconds?: number): void;
  /** Pause bzw. weiter */
  toggle(): void;
  stop(): void;
  finished: Finished | null;
  closeFinished(): void;
}

const Ctx = createContext<RoutineCtx | null>(null);

export function useRoutine(): RoutineCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useRoutine außerhalb des RoutineProvider');
  return ctx;
}

function load(): RoutineRunState | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    // Länger als zwölf Stunden alte Durchläufe sind vergessen
    if (raw && typeof raw.routineId === 'string' && typeof raw.stepStart === 'number' && raw.startedAt > Date.now() - 12 * 3_600_000) return raw;
  } catch {
    // kaputter Eintrag
  }
  return null;
}

/**
 * Geführte Routine: läuft global (auch nach dem Neuladen), geht Schritt für Schritt weiter,
 * meldet jeden Wechsel mit Ton und Vibration (gesperrt per System-Mitteilung) und hakt Gewohnheiten ab.
 */
export function RoutineProvider({ children }: { children: ReactNode }) {
  const { data, mutate } = useStore();
  const [run, setRun] = useState<RoutineRunState | null>(load);
  const [open, setOpen] = useState(false);
  const [finished, setFinished] = useState<Finished | null>(null);
  const routine = run ? data.routines.find((r) => r.id === run.routineId) ?? null : null;
  const ref = useRef({ run, routine });
  ref.current = { run, routine };

  useEffect(() => {
    try {
      if (run) localStorage.setItem(KEY, JSON.stringify(run));
      else localStorage.removeItem(KEY);
    } catch {
      // Speicher voll o. Ä.
    }
  }, [run]);

  // Gelöschte Routine: Durchlauf beenden
  useEffect(() => {
    if (run && !routine) setRun(null);
  }, [run, routine]);

  /** Passende Gewohnheiten der erledigten Schritte abhaken */
  const checkHabits = useCallback((steps: RoutineStep[]) => {
    const ids = steps.map((s) => s.habitId).filter((x): x is ID => !!x);
    if (!ids.length) return;
    const day = today();
    mutate((d) => {
      let logs = d.habitLogs;
      for (const id of ids) {
        const habit = d.habits.find((h) => h.id === id);
        const change = habit ? habitCheck(habit, logs, day) : null;
        if (change?.add) logs = [...logs, { ...change.add, id: newId() }];
        else if (change?.update) logs = logs.map((l) => (l.id === change.update!.id ? { ...l, amount: change.update!.amount } : l));
      }
      return logs === d.habitLogs ? d : { ...d, habitLogs: logs };
    });
  }, [mutate]);

  /** Durchlauf speichern und feiern */
  const finish = useCallback((r: RoutineRunState, rt: Routine, at: number) => {
    const summary = runSummary(r, at);
    const withRun = (runs: RoutineRun[] = []) => [...runs.filter((x) => x.date !== summary.date), summary].slice(-MAX_RUNS);
    const runs = withRun(rt.runs);
    mutate((d) => ({ ...d, routines: d.routines.map((x) => (x.id === rt.id ? { ...x, runs: withRun(x.runs) } : x)) }));
    setRun(null);
    setFinished({ routine: rt, summary, streak: routineStreak({ runs }, summary.date) });
    setOpen(false);
    success();
  }, [mutate]);

  // Weiterzählen: abgelaufene Schritte gelten als erledigt, Wechsel mit Ton und Vibration
  const ticking = !!run && !run.pausedAt;
  useEffect(() => {
    if (!ticking) return;
    let quietFor = -1;
    const tick = () => {
      const { run: r, routine: rt } = ref.current;
      if (!r || !rt) return;
      const now = Date.now();
      const end = stepEnd(r, rt);
      // App ist offen: die Mitteilung zum nächsten Wechsel zurückziehen, hier gibt es Ton und Vibration
      if (end !== null && end - now < 1500 && end - now > 0 && !document.hidden && quietFor !== end) {
        quietFor = end;
        void cancelRoutineNotices(true);
      }
      const { run: next, advanced } = syncRun(r, rt, now);
      if (!advanced.length) return;
      checkHabits(advanced);
      const lastEnd = next.stepStart;
      if (now - lastEnd < 3000) {
        if (!document.hidden) {
          chime();
          bump();
        } else if (!isNativeApp()) {
          // Browser im Hintergrund: Mitteilung statt Ton (in der iPhone-App sind sie schon beim System geplant)
          const step = currentStep(next, rt);
          void notify(step ? `Weiter: ${step.title}` : `${rt.name} geschafft`, rt.name, 'routine');
        }
      }
      if (isFinished(next, rt)) finish(next, rt, Math.min(now, lastEnd));
      else setRun(next);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [ticking, checkHabits, finish]);

  // iPhone: alle kommenden Wechsel beim System anmelden (neu bei jeder Änderung)
  const planKey = run && routine ? [run.routineId, run.index, run.stepStart, run.extra, run.pausedAt ?? '', routine.steps.length].join('|') : '';
  useEffect(() => {
    if (!isNativeApp()) return;
    const { run: r, routine: rt } = ref.current;
    if (!r || !rt || r.pausedAt) {
      void cancelRoutineNotices();
      return;
    }
    const n = rt.steps.length;
    void planRoutineNotices(
      upcoming(r, rt, Date.now()).map((x) => {
        const k = x.step ? rt.steps.indexOf(x.step) + 1 : n;
        return x.step
          ? { at: x.at, title: `Weiter: ${x.step.title}`, body: `${rt.name}, Schritt ${k} von ${n}, ${x.step.minutes > 0 ? `${x.step.minutes} Min.` : 'zum Abhaken'}` }
          : { at: x.at, title: `${rt.name} geschafft`, body: 'Alle Schritte sind erledigt.' };
      }),
    );
  }, [planKey]);

  const start = useCallback((id: ID) => {
    setFinished(null);
    setRun((cur) => (cur && cur.routineId === id ? cur : startRun({ id }, Date.now())));
    setOpen(true);
    tap();
  }, []);

  const advance = useCallback((how: 'done' | 'skip') => {
    const { run: stale, routine: rt } = ref.current;
    if (!stale || !rt) return;
    const now = Date.now();
    // Ist die Zeit des Schritts schon um (z. B. Tipp in der Live-Aktivität nach dem Sperren), ging es von selbst weiter –
    // dann zählt der Tipp nicht noch für den nächsten Schritt
    const synced = syncRun(stale, rt, now);
    if (synced.advanced.length) {
      checkHabits(synced.advanced);
      if (isFinished(synced.run, rt)) finish(synced.run, rt, synced.run.stepStart);
      else setRun(synced.run);
      return;
    }
    const r = stale;
    const step = currentStep(r, rt);
    if (how === 'done' && step) checkHabits([step]);
    const next = nextStep(r, rt, how, now);
    if (!next || isFinished(next, rt)) {
      if (next) finish(next, rt, now);
      return;
    }
    setRun(next);
    bump();
  }, [checkHabits, finish]);

  const value = useMemo<RoutineCtx>(() => ({
    run,
    routine,
    open: open && !!run,
    setOpen,
    start,
    done: () => advance('done'),
    skip: () => advance('skip'),
    extend: (seconds = 60) => {
      const { routine: rt } = ref.current;
      if (rt) setRun((r) => (r ? extendStep(r, rt, seconds, Date.now()) : r));
      tap();
    },
    toggle: () => {
      setRun((r) => (r ? (r.pausedAt ? resumeRun(r, Date.now()) : pauseRun(r, Date.now())) : r));
      tap();
    },
    stop: () => {
      setRun(null);
      setOpen(false);
      void cancelRoutineNotices();
    },
    finished,
    closeFinished: () => setFinished(null),
  }), [run, routine, open, start, advance, finished]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <RoutineOverlay />
    </Ctx.Provider>
  );
}

/** Läuft die Routine, füllt sie den Bildschirm: der Schritt, die Uhr und drei Tasten */
function Runner() {
  const ctx = useRoutine();
  const { run, routine } = ctx;
  const now = useNow(!!run && !run.pausedAt, 250);
  const { data } = useStore();
  if (!run || !routine) return null;
  const step = currentStep(run, routine);
  if (!step) return null;
  const timed = stepDuration(run, routine) > 0;
  const next = routine.steps[run.index + 1];
  const habit = step.habitId ? data.habits.find((h) => h.id === step.habitId) : undefined;
  const paused = !!run.pausedAt;
  return (
    <Full
      label={routine.name} className="timer" onClose={() => ctx.stop()} onShrink={() => ctx.setOpen(false)}
      corner={<Segments count={routine.steps.length} at={run.index} share={timed ? stepShare(run, routine, now) : 0} />}
    >
      <p className="timer-what" key={step.id}><strong>{step.title}</strong><span>{habit ? `hakt ${habit.name} ab` : `${routine.name}, Schritt ${run.index + 1} von ${routine.steps.length}`}</span></p>
      <ClockRing share={timed ? stepShare(run, routine, now) : 0} paused={paused}>
        {timed ? <strong role="timer">{mmss(stepLeft(run, routine, now))}</strong> : <Sym emoji={step.icon} size={92} />}
        {timed && <button type="button" onClick={() => ctx.extend(60)}>eine Minute mehr</button>}
      </ClockRing>
      <p className="muted">{next ? `Danach: ${next.title}${next.minutes > 0 ? `, ${next.minutes} ${next.minutes === 1 ? 'Minute' : 'Minuten'}` : ''}` : 'Das ist der letzte Schritt.'}</p>
      <div className="keys">
        <Key icon={paused ? <Play size={26} fill="currentColor" /> : <Pause size={26} fill="currentColor" />} onClick={ctx.toggle} disabled={!timed}>{paused ? 'Weiter' : 'Pause'}</Key>
        <Key main icon={<Check size={30} strokeWidth={2.4} />} onClick={ctx.done}>Erledigt</Key>
        <Key icon={<SkipForward size={24} />} onClick={ctx.skip}>Auslassen</Key>
      </div>
    </Full>
  );
}

function FinishedCard() {
  const { finished, closeFinished } = useRoutine();
  if (!finished) return null;
  const { routine, summary, streak } = finished;
  const total = summary.done + summary.skipped;
  return (
    <FullDone
      label={`${routine.name} geschafft`} onClose={closeFinished}
      text={['Geschafft.', `${routine.name} in ${duration(summary.minutes)}, ${summary.skipped ? `${summary.done} von ${total} Schritten` : 'jeder Schritt'}.${streak > 1 ? ` Das ist der ${streak}. Tag in Folge.` : ''}`]}
    />
  );
}

/** Kapsel über der Leiste, solange die Routine im Hintergrund läuft */
function Pill() {
  const { run, routine, open, setOpen } = useRoutine();
  const now = useNow(!!run && !open, 1000);
  if (!run || !routine || open) return null;
  const step = currentStep(run, routine);
  if (!step) return null;
  const timed = stepDuration(run, routine) > 0;
  return (
    <Float label={routine.name}>
      <button type="button" className="float-main" onClick={() => setOpen(true)} aria-label={`${routine.name} öffnen`}>
        <Sym emoji={step.icon} size={22} />
        <span><b>{step.title}</b><small>{routine.name}</small></span>
        <strong>{run.pausedAt ? 'Pause' : timed ? mmss(stepLeft(run, routine, now)) : ''}</strong>
      </button>
    </Float>
  );
}

function RoutineOverlay() {
  const { open, finished } = useRoutine();
  return (
    <>
      {open && <Runner />}
      {finished && <FinishedCard />}
      <Pill />
    </>
  );
}

/** „Heute“: die Routine zur Tageszeit – bzw. die gerade laufende mit Schritt und Restzeit */
export function RoutineToday({ routine }: { routine: Routine }) {
  const { run, start } = useRoutine();
  const here = run?.routineId === routine.id ? run : null;
  const now = useNow(!!here && !here.pausedAt, 1000);
  const t = today();
  const streak = routineStreak(routine, t);
  const step = here ? currentStep(here, routine) : null;
  const timed = here ? stepDuration(here, routine) > 0 : false;
  const share = here ? (here.index + (timed ? stepShare(here, routine, now) : 0)) / routine.steps.length : 0;
  const minutes = Math.round(routineMinutes(routine));
  const text = here && step
    ? `Schritt ${here.index + 1} von ${routine.steps.length}: ${step.title}`
    : `${routine.steps.length} Schritte${minutes ? `, ${minutes} Minuten` : ''}${streak > 1 ? `, ${streak} Tage in Folge` : ''}`;
  return (
    <button type="button" className="routine-card" onClick={() => start(routine.id)}>
      <Ring share={share} icon={<Sym emoji={routine.icon} size={22} />} size={56} />
      <span className="grow"><strong>{routine.name}</strong><small>{text}</small></span>
      <b className="small-pill">{here ? (here.pausedAt ? 'Pause' : timed ? mmss(stepLeft(here, routine, now)) : 'Weiter') : 'Los'}</b>
    </button>
  );
}
