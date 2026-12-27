import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLeave } from './leave';
import { Sheet } from './sheet';
import { HoldButton } from './ui';

/**
 * Rückfragen statt `confirm`, `prompt` und `alert` des Browsers.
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
  /** Endgültig: roter Knopf, der gehalten werden will */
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

/** Rückfrage von unten; `true`, wenn der Knopf gedrückt bzw. zu Ende gehalten wurde */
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
  const count = useRef(0);
  useEffect(() => {
    open = (r) => setQueue((q) => [...q, r]);
    return () => {
      open = null;
    };
  }, []);
  const current = queue[0];
  if (!current) return null;
  const next = () => {
    count.current += 1;
    setQueue((q) => q.slice(1));
  };
  if (current.kind === 'text') {
    return <TextSheet key={count.current} request={current} onDone={(text) => { next(); current.done(text); }} />;
  }
  return (
    <Ask
      key={count.current}
      request={current}
      onDone={(ok) => {
        next();
        if (current.kind === 'confirm') current.done(ok);
        else current.done();
      }}
    />
  );
}

function Ask({ request, onDone }: { request: Extract<Request, { kind: 'confirm' | 'notice' }>; onDone: (ok: boolean) => void }) {
  const box = useLeave<HTMLDivElement>(320);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const buttons = () => [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
    // Der harmlose Knopf steht unten und bekommt den Fokus
    buttons().at(-1)?.focus({ preventScroll: true });
    // Vor den Fenstern dahinter abfangen, sonst schließt Escape beide
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        done.current(false);
      } else if (e.key === 'Tab') {
        const all = buttons();
        const i = all.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, [box]);
  return createPortal(
    <div ref={box} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onDone(false)}>
      <div className="modal ask" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby={request.message ? 'ask-text' : undefined}>
        <h2 id="ask-title">{request.title}</h2>
        {request.message && <p id="ask-text" className="ask-text">{request.message}</p>}
        <div className="ask-actions">
          {request.kind === 'confirm' && (request.danger
            ? <HoldButton onDone={() => onDone(true)}>{request.action}</HoldButton>
            : <button type="button" className="primary" onClick={() => onDone(true)}>{request.action}</button>)}
          <button type="button" className={request.kind === 'notice' ? 'primary' : ''} onClick={() => onDone(false)}>{request.kind === 'confirm' ? 'Abbrechen' : 'OK'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function TextSheet({ request, onDone }: { request: Extract<Request, { kind: 'text' }>; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(request.value ?? '');
  return (
    <Sheet title={request.title} submitLabel={request.submit ?? 'Sichern'} submitDisabled={!text.trim()} onClose={() => onDone(null)} onSubmit={() => onDone(text.trim())}>
      <label className="name-field">
        <span>{request.label}</span>
        <input autoFocus value={text} placeholder={request.placeholder ?? request.label} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} enterKeyHint="done" />
      </label>
    </Sheet>
  );
}
