import { useCallback, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Share } from 'lucide-react';
import { bump } from '../lib/haptics';
import { shareText } from '../lib/share';
import { ContextMenu, type MenuEntry } from './springboard';
import { useToast } from './toast';

/** Gedrückthalten auf einem Eintrag: Vorschau und Aktionen – überall dasselbe Menü wie bei den Bereichen */
export interface PressMenu {
  title: string;
  /** Zeile unter dem Titel, z. B. „Morgen, 10:00“ */
  hint?: string;
  /** Mehr Einzelheiten in der Vorschau, z. B. die Notiz */
  detail?: ReactNode;
  entries: MenuEntry[];
}

const HOLD_MS = 450;
const MOVE_PX = 8;

/**
 * `press(build)` gibt die Ereignisse für die Zeile zurück: Finger gedrückt halten oder Rechtsklick öffnet das Menü.
 * `open(el, menu)` öffnet es selbst (Listen, in denen Halten auch verschiebt). `element` einmal zeichnen.
 */
export function usePressMenu() {
  const [menu, setMenu] = useState<(PressMenu & { rect: DOMRect }) | null>(null);
  const hold = useRef<{ timer?: number; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false });
  const close = useCallback(() => setMenu(null), []);
  const show = useCallback((rect: DOMRect, m: PressMenu) => setMenu({ ...m, rect }), []);
  const open = useCallback((el: HTMLElement, m: PressMenu) => {
    bump();
    show(el.getBoundingClientRect(), m);
  }, [show]);

  const press = (build: () => PressMenu) => {
    const cancel = () => window.clearTimeout(hold.current.timer);
    return {
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        cancel();
        hold.current = { x: e.clientX, y: e.clientY, fired: false };
        // Mit der Maus öffnet die rechte Taste, die linke zieht und markiert
        if (e.pointerType === 'mouse') return;
        const el = e.currentTarget;
        hold.current.timer = window.setTimeout(() => {
          hold.current.fired = true;
          open(el, build());
        }, HOLD_MS);
      },
      onPointerMove: (e: ReactPointerEvent) => {
        if (Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > MOVE_PX) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
        if ((e.target as HTMLElement).closest('input, textarea, select')) return;
        e.preventDefault();
        cancel();
        if (hold.current.fired) return;
        show(e.currentTarget.getBoundingClientRect(), build());
      },
      // Der Klick nach dem Loslassen soll nicht zusätzlich öffnen
      onClickCapture: (e: ReactMouseEvent) => {
        if (!hold.current.fired) return;
        hold.current.fired = false;
        e.preventDefault();
        e.stopPropagation();
      },
    };
  };

  const element = menu && (
    <ContextMenu
      rect={menu.rect}
      title={menu.title}
      peek={[]}
      entries={menu.entries}
      onClose={close}
      lifted={(
        <div className="press-card">
          <strong>{menu.title}</strong>
          {menu.hint && <small>{menu.hint}</small>}
          {menu.detail && <div className="press-detail">{menu.detail}</div>}
        </div>
      )}
    />
  );
  return { press, open, show, element };
}

/** Menüpunkt „Teilen“ */
export function useShareEntry() {
  const { show } = useToast();
  return (text: string): MenuEntry => ({
    label: 'Teilen',
    icon: <Share size={18} />,
    section: true,
    run: () => void shareText(text).then((r) => {
      if (r === 'kopiert') show('In die Zwischenablage kopiert');
      else if (r === 'fehler') show('Teilen hat nicht geklappt');
    }),
  });
}
