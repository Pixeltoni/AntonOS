import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, X } from 'lucide-react';
import type { Line } from '../lib/headline';
import { useLeave } from './leave';
import { Headline, Ring } from './ui';

/**
 * Vollbild über allem: Fokus, Routine, Tagesabschluss, Rückblick … `onClose` zeigt das Kreuz oben rechts.
 * Was im Hintergrund weiterlaufen kann, wird mit `onShrink` zur Kapsel (float.tsx). Escape verkleinert, sonst schließt es.
 */
export function Full({ label, className = '', onClose, onShrink, corner, children }: {
  label: string; className?: string; onClose?: () => void; onShrink?: () => void;
  /** Weiteres oben links */
  corner?: ReactNode; children: ReactNode;
}) {
  const ref = useLeave<HTMLDivElement>(420);
  const close = useRef(onShrink ?? onClose);
  close.current = onShrink ?? onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Liegt noch ein Blatt darüber, gilt Escape nur dem Blatt
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop:not(.leaving)')) close.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return createPortal(
    <div ref={ref} className={`full ${className}`} role="dialog" aria-modal="true" aria-label={label}>
      {(onClose || onShrink || corner) && (
        <div className="full-bar">
          {onShrink && <button type="button" className="round" onClick={onShrink} aria-label="Verkleinern"><ChevronDown size={22} aria-hidden="true" /></button>}
          {corner}
          {onClose && <button type="button" className="round" onClick={onClose} aria-label="Schließen"><X size={21} aria-hidden="true" /></button>}
        </div>
      )}
      {children}
    </div>,
    document.body,
  );
}

/** Uhr als Ring: der Punkt läuft einmal herum, bis die Zeit um ist */
export function ClockRing({ share, paused, size, children }: { share: number; paused?: boolean; size?: number; children: ReactNode }) {
  return (
    <div className={`clock ${paused ? 'paused' : ''}`} style={{ ['--p' as string]: Math.min(1, Math.max(0, share)), ['--s' as string]: size ? `${size}px` : undefined } as CSSProperties}>
      <svg viewBox="0 0 300 300" aria-hidden="true">
        <circle cx="150" cy="150" r="142" />
        <circle className="clock-rest" pathLength={100} cx="150" cy="150" r="142" />
      </svg>
      <i className="clock-arm"><b /></i>
      <div className="clock-face">{children}</div>
    </div>
  );
}

/** Runde Taste mit einem Wort darunter; `main` ist die schwarze */
export function Key({ icon, children, main, onClick, disabled }: { icon: ReactNode; children: ReactNode; main?: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={main ? 'main' : ''} onClick={onClick} disabled={disabled}>
      <i>{icon}</i>{children}
    </button>
  );
}

/** Schritte als kurze Striche: vorbei schwarz, der laufende füllt sich */
export function Segments({ count, at, share = 1, ms }: { count: number; at: number; share?: number; ms?: number }) {
  return (
    <div className="segments" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={i < at ? 'done' : i === at ? (ms === undefined ? 'at' : 'at run') : ''} style={i === at ? ({ ['--p' as string]: share, ['--ms' as string]: `${ms ?? 0}ms` } as CSSProperties) : undefined}><i /></span>
      ))}
    </div>
  );
}

/** Etwas ist geschafft (Fokus, Routine): voller Ring, ein Satz, ein Knopf */
export function FullDone({ label, text, onClose }: { label: string; text: Line; onClose: () => void }) {
  return (
    <Full label={label} className="done" onClose={onClose}>
      <div className="full-page">
        <Ring share={1} size={132} />
        <Headline as="h2" className="slow" text={text} />
        <div className="full-foot"><button type="button" className="primary" onClick={onClose}>Fertig</button></div>
      </div>
    </Full>
  );
}
