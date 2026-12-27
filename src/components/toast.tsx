import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { undo } from '../lib/haptics';
import { useLeave } from './leave';

interface Toast {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  ms: number;
}

interface ToastCtx {
  show(message: string, action?: { label: string; run: () => void }, durationMs?: number): void;
}

const Ctx = createContext<ToastCtx>({ show: () => undefined });

export const useToast = () => useContext(Ctx);

/** Kleine Hinweise unten in der Mitte. Der Ring läuft so lange ab, wie „Widerrufen“ noch geht. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const counter = useRef(0);

  const show = useCallback<ToastCtx['show']>((message, action, durationMs = 5000) => {
    clearTimeout(timer.current);
    setToast({ id: ++counter.current, message, actionLabel: action?.label, onAction: action?.run, ms: durationMs });
    timer.current = setTimeout(() => setToast(null), durationMs);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      {toast && <ToastView key={toast.id} toast={toast} onClose={() => setToast(null)} />}
    </Ctx.Provider>
  );
}

function ToastView({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const ref = useLeave<HTMLDivElement>(280);
  return createPortal(
    <div ref={ref} className="toast" role="status">
      {toast.actionLabel && (
        <svg viewBox="0 0 24 24" aria-hidden="true" style={{ ['--ms' as string]: `${toast.ms}ms` }}>
          <circle cx="12" cy="12" r="9" />
          <circle className="toast-left" pathLength={100} cx="12" cy="12" r="9" />
        </svg>
      )}
      <span>{toast.message}</span>
      {toast.actionLabel && (
        <button
          type="button"
          onClick={() => {
            if (toast.actionLabel === 'Widerrufen') undo();
            toast.onAction?.();
            onClose();
          }}
        >
          {toast.actionLabel}
        </button>
      )}
    </div>,
    document.body,
  );
}
