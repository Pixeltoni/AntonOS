import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sheet } from './sheet';

/**
 * Rückfragen im iOS-Stil statt `confirm`, `prompt` und `alert` des Browsers.
 * Von überall aufrufbar; gezeichnet wird in `DialogHost` (einmal in main.tsx).
 * Für einfaches Löschen gibt es keine Rückfrage, sondern „Widerrufen“ (components/undo.tsx).
 */
interface ConfirmOptions {
  /** Frage, z. B. „Wecker löschen?“ */
  title: string;
  /** Was dabei passiert (optional) */
  message?: string;
  /** Beschriftung des Knopfs, z. B. „Löschen“ */
  action: string;
  /** Roter Knopf */
  danger?: boolean;
}

interface TextOptions {
  title: string;
  label: string;
  value?: string;
  placeholder?: string;
  submit?: string;
}

type Request =
  | ({ kind: 'confirm'; done: (ok: boolean) => void } & ConfirmOptions)
  | ({ kind: 'text'; done: (text: string | null) => void } & TextOptions)
  | { kind: 'notice'; title: string; message?: string; done: () => void };

let open: ((r: Request) => void) | null = null;

/** Aktionsblatt von unten; `true`, wenn der Knopf gedrückt wurde */
export const askConfirm = (o: ConfirmOptions): Promise<boolean> =>
  new Promise((done) => (open ? open({ kind: 'confirm', ...o, done }) : done(false)));

/** Kleines Blatt mit einem Textfeld; `null` bei Abbruch oder leerem Text */
export const askText = (o: TextOptions): Promise<string | null> =>
  new Promise((done) => (open ? open({ kind: 'text', ...o, done }) : done(null)));

/** Hinweis mit „OK“ */
export const showNotice = (title: string, message?: string): Promise<void> =>
  new Promise((done) => (open ? open({ kind: 'notice', title, message, done }) : done()));

export function DialogHost() {
  const [queue, setQueue] = useState<Request[]>([]);
  useEffect(() => {
    open = (r) => setQueue((q) => [...q, r]);
    return () => {
      open = null;
    };
  }, []);
  const current = queue[0];
  if (!current) return null;
  const next = () => setQueue((q) => q.slice(1));
  if (current.kind === 'text') {
    return <TextSheet request={current} onDone={(text) => { next(); current.done(text); }} />;
  }
  return (
    <ActionSheet
      request={current}
      onDone={(ok) => {
        next();
        if (current.kind === 'confirm') current.done(ok);
        else current.done();
      }}
    />
  );
}

function ActionSheet({ request, onDone }: { request: Extract<Request, { kind: 'confirm' | 'notice' }>; onDone: (ok: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('.ask-cancel')?.focus({ preventScroll: true });
    // Vor den Fenstern dahinter abfangen, sonst schließt Escape beide
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        done.current(false);
      } else if (e.key === 'Tab') {
        const buttons = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        const i = buttons.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div className="ask-backdrop" onClick={(e) => e.target === e.currentTarget && onDone(false)}>
      <div ref={box} className="ask" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby={request.message ? 'ask-text' : undefined}>
        <div className="ask-card">
          <div className="ask-head">
            <strong id="ask-title">{request.title}</strong>
            {request.message && <p id="ask-text">{request.message}</p>}
          </div>
          {request.kind === 'confirm' && (
            <button type="button" className={`ask-action ${request.danger ? 'danger' : ''}`} onClick={() => onDone(true)}>{request.action}</button>
          )}
        </div>
        <button type="button" className="ask-cancel" onClick={() => onDone(false)}>{request.kind === 'confirm' ? 'Abbrechen' : 'OK'}</button>
      </div>
    </div>,
    document.body,
  );
}

function TextSheet({ request, onDone }: { request: Extract<Request, { kind: 'text' }>; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(request.value ?? '');
  return (
    <Sheet title={request.title} submitLabel={request.submit ?? 'Sichern'} submitDisabled={!text.trim()} onClose={() => onDone(null)} onSubmit={() => text.trim() && onDone(text.trim())}>
      <label>
        {request.label}
        <input autoFocus value={text} placeholder={request.placeholder} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} enterKeyHint="done" />
      </label>
    </Sheet>
  );
}
