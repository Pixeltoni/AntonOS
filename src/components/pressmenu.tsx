import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Ellipsis, Share } from 'lucide-react';
import type { PeekRow } from '../lib/areas';
import { bump, tap } from '../lib/haptics';
import { shareText } from '../lib/share';
import { useLeave } from './leave';
import { useToast } from './toast';

export interface MenuEntry {
  label: string;
  icon: ReactNode;
  run: () => void;
  danger?: boolean;
  /** Trennlinie davor */
  section?: boolean;
  /** Steht als Symbol in der oberen Reihe – für die drei Dinge, die man am häufigsten will */
  quick?: boolean;
}

/** Gedrückthalten auf einem Eintrag: Vorschau und Aktionen – überall dasselbe Menü */
export interface PressMenu {
  title: string;
  /** Zeile unter dem Titel, z. B. „Morgen, 10:00“ */
  hint?: string;
  /** Mehr Einzelheiten in der Vorschau, z. B. die Notiz */
  detail?: ReactNode;
  entries: MenuEntry[];
}

const MENU_WIDTH = 278;
const EDGE = 8;
const safeTop = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0;

/**
 * Der Eintrag hebt sich an seiner Stelle, der Rest wird milchig, darunter wächst das Menü. Ist unten kein Platz,
 * klappt es nach oben auf. Wer den Finger liegen lässt, fährt auf eine Aktion und lässt dort los.
 * `lifted` zeigt etwas anderes als die Zeile, z. B. ein Symbol vom Homescreen.
 */
export function ContextMenu({ rect, lifted, title, hint, detail, peek = [], entries, onClose }: PressMenu & {
  rect: DOMRect;
  lifted?: ReactNode;
  peek?: PeekRow[];
  onClose: () => void;
}) {
  const layer = useLeave<HTMLDivElement>(240);
  const stack = useRef<HTMLDivElement>(null);
  const outside = useRef(false);
  const [place, setPlace] = useState<{ top: number; from: number; up: boolean } | null>(null);
  const [at, setAt] = useState(-1);
  const pick = (e: MenuEntry) => {
    onClose();
    e.run();
  };
  const latest = useRef({ at, pick, entries });
  latest.current = { at, pick, entries };

  useLayoutEffect(() => {
    const el = stack.current;
    if (!el) return;
    const all = el.offsetHeight;
    const own = (el.firstElementChild as HTMLElement).offsetHeight;
    const min = safeTop() + EDGE;
    const max = window.innerHeight - 14;
    const up = rect.top + all > max && rect.top + own - all >= min;
    const top = up ? rect.top + own - all : Math.max(min, Math.min(rect.top, max - all));
    setPlace({ top, up, from: rect.top - (up ? rect.top : top) });
    el.focus({ preventScroll: true });
  }, [rect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const buttons = [...(stack.current?.querySelectorAll<HTMLElement>('[data-entry]') ?? [])];
      const i = buttons.indexOf(document.activeElement as HTMLElement);
      buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Der Finger, der das Menü geöffnet hat, liegt meist noch auf: auf eine Aktion fahren und loslassen wählt sie
  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    let moved = false;
    const stay = (e: TouchEvent) => e.cancelable && e.preventDefault();
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      start ??= { x: e.clientX, y: e.clientY };
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 14) return;
      moved = true;
      const hit = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x instanceof HTMLElement && x.dataset.entry) as HTMLElement | undefined;
      const next = hit ? Number(hit.dataset.entry) : -1;
      if (next === latest.current.at) return;
      if (next >= 0) tap();
      setAt(next);
    };
    const onUp = (e: PointerEvent) => {
      off();
      const i = latest.current.at;
      if (e.type === 'pointerup' && moved && i >= 0) latest.current.pick(latest.current.entries[i]);
      else setAt(-1);
    };
    const off = () => {
      document.removeEventListener('touchmove', stay);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    document.addEventListener('touchmove', stay, { passive: false });
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return off;
  }, []);

  const screen = window.innerWidth;
  const right = !!lifted && rect.left + MENU_WIDTH > screen - EDGE;
  // Bei kleinen Dingen (ein Tag im Kalender) ist die Karte breiter als das Gehaltene und rückt vom Rand weg
  const width = Math.min(Math.max(rect.width + 36, MENU_WIDTH), 480, screen - 2 * EDGE);
  const side: CSSProperties = lifted
    ? right ? { right: screen - rect.right } : { left: rect.left }
    : { left: Math.max(EDGE, Math.min(rect.left - 18, screen - EDGE - width)), width };
  const card = (!lifted || hint || peek.length > 0) && (
    <div className="press-card">
      <strong>{title}</strong>
      {hint && <small>{hint}</small>}
      {detail && <div className="press-detail">{detail}</div>}
      {peek.length > 0 && <div className="press-peek">{peek.map((r, i) => <div key={i}><span>{r.title}</span><small>{r.detail}</small></div>)}</div>}
    </div>
  );
  const quick = entries.filter((e) => e.quick).length === 3;

  return createPortal(
    <div
      ref={layer} className="press"
      // Erst beim Loslassen schließen, sonst trifft der Klick den Eintrag dahinter
      onPointerDown={(e) => { outside.current = !(e.target as HTMLElement).closest('.press-menu, .press-card'); }}
      onClick={(e) => { if (outside.current && !(e.target as HTMLElement).closest('.press-menu')) onClose(); }}
    >
      <div className="press-milk" aria-hidden="true" />
      <div
        ref={stack} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Aktionen für ${title}`}
        className={`press-stack ${place?.up ? 'up' : ''} ${right ? 'right' : ''}`}
        style={{ ...side, top: place?.top ?? rect.top, visibility: place ? undefined : 'hidden', ['--from' as string]: `${place?.from ?? 0}px` }}
      >
        {lifted && <div className="press-lift">{lifted}</div>}
        {card}
        <div className="press-menu">
          {entries.map((e, i) => (
            <MenuItem key={e.label} entry={e} index={i} tile={quick && !!e.quick} on={at === i} onPick={() => pick(e)} />
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function MenuItem({ entry, index, tile, on, onPick }: { entry: MenuEntry; index: number; tile: boolean; on: boolean; onPick: () => void }) {
  return (
    <>
      {entry.section && index > 0 && <hr />}
      <button type="button" data-entry={index} className={`${tile ? 'tile' : ''} ${on ? 'at' : ''} ${entry.danger ? 'danger' : ''}`} onClick={onPick}>
        {entry.icon}<span>{entry.label}</span>
      </button>
    </>
  );
}

/** Runder Knopf mit drei Punkten in der Kopfzeile: was man selten braucht, im selben Menü wie beim Gedrückthalten */
export function MoreButton({ label, entries }: { label: string; entries: MenuEntry[] }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const icon = <Ellipsis size={22} aria-hidden="true" />;
  return (
    <>
      <button type="button" className="round" aria-label={label} title={label} aria-haspopup="menu" onClick={(e) => setRect(e.currentTarget.getBoundingClientRect())}>{icon}</button>
      {rect && <ContextMenu rect={rect} lifted={<span className="round">{icon}</span>} title={label} entries={entries} onClose={() => setRect(null)} />}
    </>
  );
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

  return { press, open, show, element: menu && <ContextMenu {...menu} onClose={close} /> };
}

/** Menüpunkt „Teilen“ */
export function useShareEntry() {
  const { show } = useToast();
  return (text: string): MenuEntry => ({
    label: 'Teilen',
    icon: <Share size={22} />,
    run: () => void shareText(text).then((r) => {
      if (r === 'kopiert') show('In die Zwischenablage kopiert');
      else if (r === 'fehler') show('Teilen hat nicht geklappt');
    }),
  });
}
