import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ARC_VIEW, arcPath, arcPoint, arcShare, curvePath } from '../lib/arc';

/** Waagrecht auf einer Linie ziehen. Senkrecht bleibt Scrollen, Antippen springt hin. */
export function useLineDrag(set: (share: number) => void, end?: () => void) {
  const [grabbed, setGrabbed] = useState(false);
  const drag = useRef<{ x: number; id: number; on: boolean } | null>(null);
  const at = (e: ReactPointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return arcShare(e.clientX - r.left, r.width);
  };
  const stop = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.on && e.type === 'pointerup') set(at(e));
    drag.current = null;
    setGrabbed(false);
    end?.();
  };
  return {
    grabbed,
    handlers: {
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        if (e.button === 0) drag.current = { x: e.clientX, id: e.pointerId, on: false };
      },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (!d) return;
        if (!d.on) {
          if (Math.abs(e.clientX - d.x) < 5) return;
          d.on = true;
          try {
            e.currentTarget.setPointerCapture(d.id);
          } catch {
            /* Finger schon weg */
          }
          setGrabbed(true);
        }
        set(at(e));
      },
      onPointerUp: stop,
      onPointerCancel: stop,
    },
  };
}

/** Der Bogen mit dem Punkt: Tagesverlauf auf „Heute“, Stimmung am Abend */
export function Arc({ share, bubble, label, min, max, value, valueText, step, onShare, onStep, onEnd, className = '', paths, children }: {
  /** Wo der Punkt steht (0 bis 1) */
  share: number;
  /** Text, der beim Ziehen über dem Punkt steht */
  bubble?: string;
  label: string;
  min: number;
  max: number;
  value: number;
  valueText: string;
  /** Schritt der Pfeiltasten */
  step: number;
  onShare: (share: number) => void;
  onStep: (delta: number) => void;
  onEnd?: () => void;
  className?: string;
  /** Kräftige Stücke auf der Linie */
  paths?: ReactNode;
  children?: ReactNode;
}) {
  const { grabbed, handlers } = useLineDrag(onShare, onEnd);
  const [x, y] = arcPoint(share);
  const onKeyDown = (e: KeyboardEvent) => {
    const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    onStep(dir * step);
  };
  return (
    <div
      className={`arc ${grabbed ? 'grabbed' : ''} ${className}`} role="slider" tabIndex={0} aria-label={label}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={Math.round(value)} aria-valuetext={valueText} onKeyDown={onKeyDown} {...handlers}
    >
      <svg viewBox={ARC_VIEW} preserveAspectRatio="none" aria-hidden="true"><path className="arc-line" d={arcPath(0, 1)} />{paths}</svg>
      {children}
      <i className="arc-dot" style={{ left: `${x}%`, top: y } as CSSProperties}>{bubble && <em>{bubble}</em>}</i>
    </div>
  );
}

/**
 * Verlauf als Linie mit dem Punkt darauf: Geld im Monat, Stimmung, Gewicht … Ziehen zeigt jeden früheren Stand,
 * loslassen kehrt zum letzten zurück. `ahead` ist der erwartete Stand am rechten Ende (gestrichelt).
 */
export function Curve({ values, count = values.length, min, max, at, onAt, label, text, bubble, ends, ahead, height = 140 }: {
  /** Stände von links nach rechts; null: dort gibt es keinen */
  values: (number | null)[];
  /** Stellen auf der ganzen Linie, wenn rechts noch etwas kommt (Monatsende) */
  count?: number;
  min?: number;
  max?: number;
  /** Gewählte Stelle; null ist die letzte */
  at: number | null;
  onAt: (at: number | null) => void;
  label: string;
  /** Was VoiceOver zur gewählten Stelle sagt */
  text: string;
  bubble?: string;
  ends?: [string, string];
  ahead?: number;
  height?: number;
}) {
  const known = values.flatMap((v, i) => (v === null ? [] : [{ i, v }]));
  const pick = (i: number) => known.reduce((best, k) => (Math.abs(k.i - i) < Math.abs(best.i - i) ? k : best), known[known.length - 1]);
  const { grabbed, handlers } = useLineDrag((f) => known.length && onAt(pick(Math.round(f * (count - 1))).i), () => onAt(null));
  if (!known.length) return null;
  const all = [...known.map((k) => k.v), ...(ahead === undefined ? [] : [ahead])];
  const lo = min ?? Math.min(...all);
  const hi = Math.max(max ?? Math.max(...all), lo + 1e-6);
  const point = (i: number, v: number): [number, number] => [2 + (96 * i) / Math.max(1, count - 1), 10 + (height - 20) * (1 - (v - lo) / (hi - lo))];
  const last = known[known.length - 1];
  const here = at === null ? last : pick(at);
  const [x, y] = point(here.i, here.v);
  const [ex, ey] = point(last.i, last.v);
  const onKeyDown = (e: KeyboardEvent) => {
    const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    const next = known[Math.max(0, Math.min(known.length - 1, known.indexOf(here) + dir))];
    onAt(next === last ? null : next.i);
  };
  return (
    <div
      className={`arc curve ${grabbed ? 'grabbed' : ''} ${ends ? 'with-ends' : ''}`} style={{ ['--h' as string]: `${height}px` } as CSSProperties} role="slider" tabIndex={0} aria-label={label}
      aria-valuemin={0} aria-valuemax={known.length - 1} aria-valuenow={known.indexOf(here)} aria-valuetext={text} onKeyDown={onKeyDown} {...handlers}
    >
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
        {ahead !== undefined && <path className="curve-ahead" d={`M${ex.toFixed(2)} ${ey.toFixed(1)}L${point(count - 1, ahead).map((n) => n.toFixed(1)).join(' ')}`} />}
        <path className="curve-line" d={curvePath(known.map((k) => point(k.i, k.v)))} />
      </svg>
      {ends && <span className="arc-ends"><b>{ends[0]}</b><b>{ends[1]}</b></span>}
      <i className="arc-dot" style={{ left: `${x}%`, top: y } as CSSProperties}>{bubble && <em>{bubble}</em>}</i>
    </div>
  );
}
