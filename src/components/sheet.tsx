import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import { useLeave } from './leave';

const TOP = '.modal-backdrop:not(.leaving)';

/** Alles, was als Fenster über der Seite liegt: daneben tippen, Escape und Herunterwischen (useSheetSwipe) schließen. */
export function Backdrop({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useLeave<HTMLDivElement>(320);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Liegen mehrere Fenster übereinander, schließt sich nur das oberste
      const all = document.querySelectorAll(TOP);
      if (all[all.length - 1] === ref.current) close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ref]);
  return createPortal(
    <div ref={ref} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>{children}</div>,
    document.body,
  );
}

/**
 * Das Blatt für alles, was man anlegt oder ändert: Titel, Inhalt und unten ein schwarzer Knopf.
 * Am Handy kommt es von unten, am PC erscheint es in der Mitte. `foot` ersetzt den Knopf durch eigene.
 */
export function Sheet({
  title,
  onClose,
  onSubmit,
  submitLabel = 'Hinzufügen',
  submitDisabled,
  foot,
  head,
  className = '',
  children,
}: {
  title: string;
  /** Steht statt des Titels oben, z. B. der Name zum Bearbeiten */
  head?: ReactNode;
  onClose: () => void;
  onSubmit?: () => void;
  submitLabel?: string;
  submitDisabled?: boolean;
  foot?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Blatt über einem Blatt: Das Ereignis liefe durch das Portal auch ins untere und würde dort sichern
    e.stopPropagation();
    if (!submitDisabled) onSubmit?.();
  };
  return (
    <Backdrop onClose={onClose}>
      <form className={`modal sheet ${className}`} role="dialog" aria-modal="true" aria-label={title} onSubmit={submit}>
        <div className="sheet-head">
          {head ?? <h2>{title}</h2>}
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Schließen"><X size={20} aria-hidden="true" /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {(foot || onSubmit) && (
          <div className="sheet-foot">
            {foot ?? <button type="submit" className="primary" disabled={submitDisabled}>{submitLabel}</button>}
          </div>
        )}
      </form>
    </Backdrop>
  );
}

/** Plus in der Kopfzeile: der eine Weg, auf einer Seite etwas anzulegen */
export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="round" onClick={onClick} aria-label={label} title={label}>
      <Plus size={22} aria-hidden="true" />
    </button>
  );
}
