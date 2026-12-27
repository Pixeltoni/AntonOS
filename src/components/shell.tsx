import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Brain, Calendar, Check, NotebookPen, Plus, Receipt, ShoppingCart, Timer, type LucideIcon } from 'lucide-react';
import { bump, tap } from '../lib/haptics';
import { isScrollLocked } from '../lib/mobile';
import { Icon, NavIcon, PAGE_ICONS } from './icons';
import { openSpotlight } from './spotlight';
import { openAssistant } from './assistant';
import { openBrainDump } from './braindump';
import { useFocus } from './focus';
import { useLeave } from './leave';
import { useNavItems, useTabs } from './nav';

const root = document.documentElement;

/**
 * Kopfzeile und Leiste unten folgen dem Scrollen: Der Titel wandert in die Kopfzeile, die Leiste macht sich klein.
 * Die Attribute stehen am html-Element (Styles unter `[data-scrolled]`, `[data-titled]`, `[data-slim]`).
 */
export function useScrollState(routeKey: string) {
  const last = useRef(0);
  useLayoutEffect(() => {
    last.current = 0;
    for (const name of ['data-scrolled', 'data-titled', 'data-slim']) root.removeAttribute(name);
  }, [routeKey]);
  useEffect(() => {
    const onScroll = () => {
      // Hinter einem offenen Blatt steht die Seite fest und meldet 0
      if (isScrollLocked()) return;
      const y = window.scrollY;
      const atEnd = y + window.innerHeight > root.scrollHeight - 6;
      root.toggleAttribute('data-scrolled', y > 4);
      root.toggleAttribute('data-titled', y > 40);
      if (y < 24) root.removeAttribute('data-slim');
      else if (!atEnd && Math.abs(y - last.current) > 5) root.toggleAttribute('data-slim', y > last.current);
      last.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
}

/**
 * Leiste am unteren Rand (nur am Handy): drei wählbare Tabs, Bereiche und Suche. Eine Linie mit dem Punkt, wie der
 * Tagesbogen: Er steht über dem offenen Tab und lässt sich mit dem Finger schieben. Der offene Tab steht als Wort da,
 * doppelt so breit wie die Symbole daneben.
 */
export function TabBar({ current }: { current: string }) {
  const items = useNavItems();
  const tabs = useTabs();
  const active = tabs.includes(current) ? tabs.indexOf(current) : tabs.length;
  const count = tabs.length + 2;
  /** Punkt unter dem Finger, als Anteil der Breite */
  const [pull, setPull] = useState<number | null>(null);
  const [over, setOver] = useState(0);
  const drag = useRef<{ x: number; id: number; at: number } | null>(null);
  const dragged = useRef(false);
  const shown = pull === null ? active : over;
  const dot = pull ?? (active + 1) / (count + 1);

  const go = (i: number) => {
    if (i === count - 1) openSpotlight();
    else location.hash = `#/${tabs[i] ?? 'bereiche'}`;
  };
  // Auf der eigenen Seite geht es nach oben
  const onTab = (e: MouseEvent, path: string) => {
    if (path !== current) return;
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const onDown = (e: ReactPointerEvent<HTMLElement>) => {
    dragged.current = false;
    drag.current = { x: e.clientX, id: e.pointerId, at: active };
  };
  const onMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || root.hasAttribute('data-slim')) return;
    if (!dragged.current) {
      if (Math.abs(e.clientX - d.x) < 9) return;
      dragged.current = true;
      e.currentTarget.setPointerCapture(d.id);
    }
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width));
    // Spalten zählen: Der Tab unter dem Finger ist zwei breit
    const col = Math.floor(x * (count + 1));
    const next = col > d.at ? col - 1 : col;
    if (next !== d.at) tap();
    d.at = next;
    setOver(next);
    setPull(x);
  };
  const onUp = (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!dragged.current || !d) return;
    setPull(null);
    if (e.type === 'pointerup' && d.at !== active) go(d.at);
  };

  const tab = (path: string, label: string, icon: string, i: number) => (
    <a key={path} href={`#/${path}`} draggable={false} className={shown === i ? 'on' : ''} aria-current={path === current ? 'page' : undefined} onClick={(e) => onTab(e, path)}>
      <NavIcon item={{ path, icon }} size={25} />
      <b style={{ ['--len' as string]: label.length }}>{label}</b>
    </a>
  );

  return (
    <nav
      className={`tabbar ${pull === null ? '' : 'dragging'}`} aria-label="Tabs" style={{ ['--at' as string]: dot, ['--tab-n' as string]: count }}
      onClickCapture={(e) => {
        // Der Klick nach dem Schieben gehört zu keinem Tab. Ist die Leiste klein, klappt Antippen sie erst auf.
        if (!dragged.current && !root.hasAttribute('data-slim')) return;
        dragged.current = false;
        root.removeAttribute('data-slim');
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        className="tabbar-row" style={{ gridTemplateColumns: Array.from({ length: count }, (_, i) => `minmax(0, ${i === shown ? 2 : 1}fr)`).join(' ') }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      >
        {tabs.map((path, i) => {
          const it = items.find((n) => n.path === path);
          return tab(path, it?.label ?? path, it?.icon ?? '', i);
        })}
        {tab('bereiche', 'Bereiche', '', tabs.length)}
        <button type="button" className={shown === count - 1 ? 'on' : ''} onClick={openSpotlight}>
          <Icon icon={PAGE_ICONS.suche} size={25} />
          <b style={{ ['--len' as string]: 5 }}>Suche</b>
        </button>
      </div>
      <i className="tabbar-dot" aria-hidden="true" />
    </nav>
  );
}

interface PlusAction {
  label: string;
  icon: LucideIcon;
  prefill?: string;
  run?: 'focus' | 'dump';
}

/** Von unten nach oben: was am nächsten am Daumen liegt, steht zuerst */
const PLUS_ACTIONS: PlusAction[] = [
  { label: 'Gedanken-Dump', icon: Brain, run: 'dump' },
  { label: 'Aufgabe', icon: Check, prefill: 'Aufgabe: ' },
  { label: 'Termin', icon: Calendar, prefill: 'Termin: ' },
  { label: 'Ausgabe', icon: Receipt, prefill: 'Ausgabe: ' },
  { label: 'Notiz', icon: NotebookPen, prefill: 'Notiz: ' },
  { label: 'Einkauf', icon: ShoppingCart, prefill: 'Kaufe ' },
  { label: 'Fokus starten', icon: Timer, run: 'focus' },
];

const HOLD_MS = 320;

/** Plus in der Leiste: tippen trägt ein, halten (oder Rechtsklick) öffnet das Menü darüber, dabei hochfahren wählt gleich aus. */
export function PlusButton() {
  const [menu, setMenu] = useState(false);
  const [at, setAt] = useState(-1);
  const hold = useRef<{ timer?: number; x: number; y: number; long: boolean; moved: boolean }>({ x: 0, y: 0, long: false, moved: false });
  const focus = useFocus();
  const close = () => {
    setMenu(false);
    setAt(-1);
  };

  const openMenu = () => {
    hold.current.long = true;
    bump();
    setMenu(true);
  };
  const run = (a: PlusAction) => {
    close();
    if (a.run === 'focus') focus.enter();
    else if (a.run === 'dump') openBrainDump();
    else openAssistant(a.prefill ?? '');
  };

  const onDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    window.clearTimeout(hold.current.timer);
    hold.current.long = false;
    if (menu) return;
    // So kommen die Bewegungen auch noch an, wenn der Finger über dem Menü ist
    e.currentTarget.setPointerCapture(e.pointerId);
    hold.current = { x: e.clientX, y: e.clientY, long: false, moved: false, timer: window.setTimeout(openMenu, HOLD_MS) };
  };
  const onMove = (e: ReactPointerEvent) => {
    const h = hold.current;
    if (!h.moved && Math.hypot(e.clientX - h.x, e.clientY - h.y) < 14) return;
    h.moved = true;
    if (!h.long) return window.clearTimeout(h.timer);
    const hit = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el instanceof HTMLElement && el.dataset.plus) as HTMLElement | undefined;
    const next = hit ? Number(hit.dataset.plus) : -1;
    if (next !== at) {
      if (next >= 0) tap();
      setAt(next);
    }
  };
  const onUp = (e: ReactPointerEvent) => {
    window.clearTimeout(hold.current.timer);
    if (e.type === 'pointerup' && hold.current.long && hold.current.moved && at >= 0) run(PLUS_ACTIONS[at]);
  };

  return (
    <>
      {menu && <PlusMenu at={at} onPick={run} onClose={close} />}
      <button
        type="button"
        className={`plus-fab ${menu ? 'open' : ''}`}
        aria-label="Neu eintragen (gedrückt halten für mehr)"
        aria-expanded={menu}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onContextMenu={(e) => {
          e.preventDefault();
          window.clearTimeout(hold.current.timer);
          if (!menu) openMenu();
        }}
        onClick={() => {
          // Der Klick nach dem Halten lässt das Menü offen
          if (hold.current.long) hold.current.long = false;
          else if (menu) close();
          else openAssistant();
        }}
      >
        <Plus size={30} aria-hidden="true" />
      </button>
    </>
  );
}

function PlusMenu({ at, onPick, onClose }: { at: number; onPick: (a: PlusAction) => void; onClose: () => void }) {
  const ref = useLeave<HTMLDivElement>(280);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <div ref={ref} className="plus-layer">
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="plus-menu" role="menu" aria-label="Schnell eintragen">
        {PLUS_ACTIONS.map((a, i) => (
          <button key={a.label} type="button" role="menuitem" data-plus={i} className={at === i ? 'at' : ''} style={{ ['--i' as string]: i }} onClick={() => onPick(a)}>
            <a.icon size={22} aria-hidden="true" />
            {a.label}
          </button>
        )).reverse()}
      </div>
    </div>
  );
}

/** Liegt `target` (innerhalb von `sheet`) in einem Bereich, der nach unten gescrollt ist? */
function scrolledInside(target: HTMLElement, sheet: HTMLElement): boolean {
  for (let node: HTMLElement | null = target; node && node !== sheet; node = node.parentElement) {
    if (node.scrollTop > 0) return true;
  }
  return false;
}

/**
 * Fenster erscheinen am Handy als Blatt von unten (CSS). Hier: nach unten wischen schließt das Blatt – wie in Karten
 * oder Wallet, der Schleier dahinter wird dabei heller. Das Schließen läuft über den vorhandenen Klick auf den
 * Hintergrund, damit jedes Fenster es ohne Änderung kann.
 */
export function useSheetSwipe() {
  useEffect(() => {
    let sheet: HTMLElement | null = null;
    let backdrop: HTMLElement | null = null;
    let startY = 0;
    let startedAt = 0;
    let dy = 0;

    const onStart = (e: TouchEvent) => {
      if (!window.matchMedia('(max-width: 800px)').matches) return;
      const target = e.target as HTMLElement;
      const el = target.closest<HTMLElement>('.modal');
      if (!el?.parentElement?.matches('.modal-backdrop')) return;
      // Nur ziehen, wenn das Blatt ganz oben ist und nicht in einem Eingabefeld gewischt wird
      if (el.scrollTop > 0 || target.closest('input, textarea, select, [contenteditable="true"], .no-swipe')) return;
      // Auch nicht, solange ein Scroll-Bereich im Blatt (Inhalt des Blatts, Listen …) nicht ganz oben ist –
      // dort scrollt man zurück; sonst zog das Blatt mit und schloss sich. Der Schlafkreis im Wecker ist `.no-swipe`.
      if (scrolledInside(target, el)) return;
      sheet = el;
      backdrop = el.parentElement;
      startY = e.touches[0].clientY;
      startedAt = e.timeStamp;
      dy = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!sheet || !backdrop) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      if (sheet.scrollTop > 0) dy = 0;
      sheet.style.transition = dy ? 'none' : '';
      sheet.style.transform = dy ? `translateY(${dy}px)` : '';
      backdrop.style.setProperty('--pull', String(Math.min(1, dy / sheet.offsetHeight)));
    };
    const onEnd = (e: TouchEvent) => {
      if (!sheet || !backdrop) return;
      const el = sheet;
      const behind = backdrop;
      const fast = dy > 30 && dy / Math.max(1, e.timeStamp - startedAt) > 0.6;
      sheet = null;
      const settle = () => {
        el.style.transition = '';
        el.style.transform = '';
        behind.style.removeProperty('--pull');
      };
      if (e.type !== 'touchend' || (dy <= 110 && !fast)) return settle();
      behind.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      // Bleibt das Fenster doch offen (Rückfrage), gleitet es zurück
      window.setTimeout(() => el.isConnected && settle(), 60);
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onEnd);
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
  }, []);
}
