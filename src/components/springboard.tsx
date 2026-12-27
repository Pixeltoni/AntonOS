import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Minus } from 'lucide-react';
import type { NavItem } from '../types';
import { bump } from '../lib/haptics';
import { shortLabel, type NowItem } from '../lib/areas';
import { HOME_WIDGETS, mergeHomeItems, moveHomeItem, type HomeItem, type HomeLayout, type HomeWidgetKind, type HomeWidgetSize } from '../lib/homescreen';
import { NavIcon } from './icons';
import { useLeave } from './leave';
import { useRingDay, useRingIcon } from './rings';
import { Ring } from './ui';

/**
 * Der eigene Homescreen auf „Bereiche“: Symbole, Ordner und Widgets, frei belegbar.
 * Halten öffnet das Menü, im Bearbeiten-Modus lassen sich Kacheln ziehen und zu Ordnern übereinanderlegen.
 */

type Page = Pick<NavItem, 'path' | 'icon'>;

/** Das Symbol selbst, ohne Namen */
export function Glyph({ item, size = 60 }: { item: Page; size?: number }) {
  return (
    <span className="sb-glyph" style={{ ['--s' as string]: `${size}px` } as CSSProperties} aria-hidden="true">
      <NavIcon item={item} size={Math.round(size * 0.44)} />
    </span>
  );
}

/** Ordner: bis zu neun kleine Symbole */
export function FolderGlyph({ items }: { items: Page[] }) {
  return (
    <span className="sb-glyph sb-folder" aria-hidden="true">
      {items.slice(0, 9).map((n) => <NavIcon key={n.path} item={n} size={13} />)}
    </span>
  );
}

const Count = ({ n }: { n: number }) => (n ? <span className="sb-badge" aria-hidden="true">{n > 99 ? '99+' : n}</span> : null);

/* ---------- Widgets ---------- */

export interface WidgetData {
  now: NowItem[];
  nav: (path: string) => NavItem | undefined;
  budget: { label: string; value: string; hint: string };
  nextEvent: { label: string; time: string; when: string } | null;
  progress: { done: number; total: number };
}

function RingsBody({ size }: { size: HomeWidgetSize }) {
  const day = useRingDay();
  const icon = useRingIcon();
  return (
    <div className="sbw-rings">
      {day.rings.slice(0, size === 's' ? 2 : 3).map((r) => (
        <span key={r.slot}><Ring share={r.share} icon={icon(r.source)} size={size === 's' ? 54 : 60} /><small>{r.label}</small></span>
      ))}
    </div>
  );
}

/** Inhalt eines Widgets und wohin es führt */
function widget(kind: HomeWidgetKind, size: HomeWidgetSize, data: WidgetData): { href: string; label: string; body: ReactNode } {
  if (kind === 'jetzt') {
    const rows = data.now.slice(0, 3);
    return {
      href: rows[0] ? `#/${rows[0].path}` : '#/heute',
      label: 'Jetzt dran',
      body: rows.length
        ? <ul className="sbw-now">{rows.map((r) => <li key={r.path}><b>{data.nav(r.path)?.label ?? r.path}</b>{size === 'm' && <small>{r.text}</small>}</li>)}</ul>
        : <p className="sbw-calm"><Check size={26} /><b>Nichts Dringendes</b></p>,
    };
  }
  if (kind === 'ringe') return { href: '#/gewohnheiten', label: 'Ringe', body: <RingsBody size={size} /> };
  if (kind === 'budget') return { href: '#/finanzen', label: 'Budget', body: <p className="sbw-value"><strong>{data.budget.value}</strong><small>{data.budget.label}, {data.budget.hint}</small></p> };
  const e = data.nextEvent;
  return {
    href: '#/kalender',
    label: 'Nächster Termin',
    body: <p className="sbw-value"><strong>{e ? e.time : 'Frei'}</strong><small>{e ? e.label : 'Heute steht nichts mehr an'}</small></p>,
  };
}

/* ---------- Raster ---------- */

/** Ziehen im Bearbeiten-Modus */
type Drag = { id: string; x: number; y: number; dx: number; dy: number; over: string | null; mode: 'before' | 'after' | 'merge' | null };

const HOLD_MS = 450;
/** Im Bearbeiten-Modus geht die Kachel erst nach kurzem Halten mit dem Finger mit – vorher scrollt die Seite */
const DRAG_HOLD_MS = 160;

export interface HomeTarget {
  rect: DOMRect;
  item?: HomeItem;
  path?: string;
  folderId?: string;
  /** Was sich beim Halten hebt */
  lifted?: ReactNode;
}

export function HomeScreen({ home, byPath, count, hintOf, data, editing, onEdit, onSave, onMenu, onRemove, openFolder, onFolder, onRename, onTakeOut }: {
  home: HomeLayout;
  byPath: (path: string) => NavItem | undefined;
  count: (path: string) => number;
  hintOf: (path: string) => string | undefined;
  data: WidgetData;
  editing: boolean;
  onEdit: (on: boolean) => void;
  onSave: (next: HomeLayout) => void;
  onMenu: (target: HomeTarget) => void;
  onRemove: (item: HomeItem) => void;
  openFolder: string | null;
  onFolder: (id: string | null) => void;
  onRename: (id: string, name: string) => void;
  onTakeOut: (id: string, path: string) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const hold = useRef<{ timer?: number; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false });
  const homeRef = useRef(home);
  homeRef.current = home;
  /** Eine Kachel hängt gerade am Finger */
  const lifted = useRef(false);
  const onBackground = useRef(false);

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !openFolder && !document.querySelector('.modal-backdrop:not(.leaving)') && onEdit(false);
    // Solange eine Kachel mitgeht, darf die Seite nicht scrollen. Schon vorher angemeldet, sonst ignoriert iOS es.
    const block = (e: TouchEvent) => {
      if (lifted.current && e.cancelable) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('touchmove', block, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('touchmove', block);
    };
  }, [editing, openFolder, onEdit]);

  const cancelHold = () => window.clearTimeout(hold.current.timer);
  const pressProps = (target: () => Omit<HomeTarget, 'rect'>, dragId?: string) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const el = e.currentTarget;
      hold.current = { x: e.clientX, y: e.clientY, fired: false };
      cancelHold();
      if (editing && dragId) return startDrag(dragId, e, el);
      hold.current.timer = window.setTimeout(() => {
        hold.current.fired = true;
        bump();
        onMenu({ ...target(), rect: el.getBoundingClientRect() });
      }, HOLD_MS);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 8) cancelHold();
    },
    onPointerUp: cancelHold,
    onPointerLeave: cancelHold,
    onPointerCancel: cancelHold,
    // Sonst zieht der Browser den Link selbst (und bricht das Ziehen per Zeiger ab)
    draggable: false,
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
    onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
      e.preventDefault();
      cancelHold();
      if (!editing) onMenu({ ...target(), rect: e.currentTarget.getBoundingClientRect() });
    },
    onClickCapture: (e: ReactMouseEvent) => {
      // „−“ sitzt auf der Kachel und muss seinen Klick selbst bekommen
      if (editing && (e.target as HTMLElement).closest('.sb-minus')) return;
      // Nach dem Gedrückthalten oder im Bearbeiten-Modus nicht öffnen
      if (hold.current.fired || editing) {
        e.preventDefault();
        e.stopPropagation();
        hold.current.fired = false;
      }
    },
  });

  function startDrag(id: string, e: ReactPointerEvent, el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    // Die Maus zieht sofort, der Finger erst nach kurzem Halten
    lifted.current = e.pointerType === 'mouse';
    const lift = window.setTimeout(() => {
      if (lifted.current) return;
      lifted.current = true;
      bump();
      setDrag(state);
    }, DRAG_HOLD_MS);
    let state: Drag = { id, x: rect.left, y: rect.top, dx: start.x - rect.left, dy: start.y - rect.top, over: null, mode: null };
    let edge = 0;
    const scroller = window.setInterval(() => edge && window.scrollBy(0, edge), 16);
    const move = (ev: PointerEvent) => {
      const way = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
      if (!lifted.current) {
        // Vor dem Anheben bewegt: das ist Scrollen
        if (way > 8) stop();
        return;
      }
      if (!moved && way < 6) return;
      moved = true;
      ev.preventDefault();
      edge = ev.clientY < 80 ? -9 : ev.clientY > window.innerHeight - 150 ? 9 : 0;
      const under = document.elementsFromPoint(ev.clientX, ev.clientY).find((n) => (n as HTMLElement).dataset?.hid && (n as HTMLElement).dataset.hid !== id) as HTMLElement | undefined;
      let over: string | null = null;
      let mode: Drag['mode'] = null;
      if (under) {
        over = under.dataset.hid!;
        const r = under.getBoundingClientRect();
        const kind = under.dataset.kind;
        const self = homeRef.current.items.find((i) => i.id === id);
        const inner = Math.abs(ev.clientX - (r.left + r.width / 2)) < r.width * 0.28 && Math.abs(ev.clientY - (r.top + r.width / 2)) < r.width * 0.32;
        mode = inner && self?.kind === 'app' && (kind === 'app' || kind === 'folder') ? 'merge' : ev.clientX < r.left + r.width / 2 ? 'before' : 'after';
      }
      state = { ...state, x: ev.clientX - state.dx, y: ev.clientY - state.dy, over, mode };
      setDrag(state);
    };
    const stop = () => {
      window.clearTimeout(lift);
      window.clearInterval(scroller);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', stop);
      lifted.current = false;
      setDrag(null);
    };
    const end = () => {
      stop();
      if (!moved) {
        // Antippen im Bearbeiten-Modus: Ordner öffnen
        if (homeRef.current.items.some((i) => i.id === id && i.kind === 'folder')) onFolder(id);
        return;
      }
      if (!state.over || !state.mode) return;
      const next = state.mode === 'merge'
        ? mergeHomeItems(homeRef.current, id, state.over, (path) => byPath(path)?.group ?? '')
        : moveHomeItem(homeRef.current, id, state.over, state.mode);
      if (next !== homeRef.current) onSave(next);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', stop);
  }

  const pages = (paths: string[]) => paths.map(byPath).filter((n): n is NavItem => !!n);
  const minus = (label: string, run: () => void) => editing && (
    <button type="button" className="sb-minus" aria-label={label} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.preventDefault(); e.stopPropagation(); run(); }}><Minus size={14} strokeWidth={3} /></button>
  );

  const app = (path: string, item?: HomeItem, folderId?: string) => {
    const n = byPath(path);
    if (!n) return null;
    const hint = hintOf(path);
    const icon = <span className="sb-icon"><Glyph item={n} /><Count n={count(path)} /></span>;
    return (
      <a href={`#/${path}`} className="sb-app" data-hid={item?.id} data-kind="app" aria-label={hint ? `${n.label}, ${hint}` : n.label} {...pressProps(() => ({ item, path, folderId, lifted: icon }), item?.id)}>
        {icon}
        <span className="sb-label">{shortLabel(n.label)}</span>
      </a>
    );
  };

  const tile = (it: HomeItem, i: number) => {
    const over = drag?.over === it.id ? `drop-${drag.mode}` : '';
    const cell = (kind: string, node: ReactNode, label: string) => (
      <div key={it.id} className={`sb-cell ${kind} ${drag?.id === it.id ? 'dragging' : ''} ${over}`} style={{ ['--d' as string]: i % 3 } as CSSProperties}>
        {node}
        {minus(`${label} vom Homescreen entfernen`, () => onRemove(it))}
      </div>
    );
    if (it.kind === 'app') return cell('app', app(it.path, it), byPath(it.path)?.label ?? it.path);
    if (it.kind === 'folder') {
      const icon = <span className="sb-icon"><FolderGlyph items={pages(it.items)} /><Count n={it.items.reduce((s, p) => s + count(p), 0)} /></span>;
      return cell('app', (
        <button type="button" className="sb-app" data-hid={it.id} data-kind="folder" aria-label={`Ordner ${it.name}`} onClick={() => !editing && onFolder(it.id)} {...pressProps(() => ({ item: it, lifted: icon }), it.id)}>
          {icon}
          <span className="sb-label">{it.name}</span>
        </button>
      ), `Ordner ${it.name}`);
    }
    const w = widget(it.widget, it.size, data);
    return cell(`widget ${it.size}`, (
      <a href={w.href} className="sb-widget" data-hid={it.id} data-kind="widget" aria-label={`Widget ${w.label}`} {...pressProps(() => ({ item: it }), it.id)}>{w.body}</a>
    ), `Widget ${w.label}`);
  };

  const folder = openFolder ? home.items.find((i): i is Extract<HomeItem, { kind: 'folder' }> => i.id === openFolder && i.kind === 'folder') : undefined;
  const ghost = drag ? home.items.find((i) => i.id === drag.id) : undefined;

  return (
    <div
      className={`sb ${editing ? 'editing' : ''} ${drag ? 'dragging' : ''}`}
      // Wie auf dem iPhone: Tippen auf die freie Fläche beendet das Bearbeiten (nicht das Loslassen nach dem Ziehen)
      onPointerDown={(e) => { onBackground.current = editing && !(e.target as HTMLElement).closest('.sb-cell'); }}
      onClick={(e) => { if (editing && onBackground.current && !(e.target as HTMLElement).closest('.sb-cell')) onEdit(false); }}
    >
      <div className="sb-grid">{home.items.map(tile)}</div>
      {drag && ghost && (
        <div className="sb-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {ghost.kind === 'app' && byPath(ghost.path) && <Glyph item={byPath(ghost.path)!} />}
          {ghost.kind === 'folder' && <FolderGlyph items={pages(ghost.items)} />}
          {ghost.kind === 'widget' && <b>{HOME_WIDGETS[ghost.widget].label}</b>}
        </div>
      )}
      {folder && (
        <FolderView name={folder.name} editing={editing} onRename={(name) => onRename(folder.id, name)} onClose={() => onFolder(null)}>
          {folder.items.map((p) => (
            <div key={p} className="sb-cell app">
              {app(p, undefined, folder.id)}
              {minus(`${byPath(p)?.label ?? p} aus dem Ordner nehmen`, () => onTakeOut(folder.id, p))}
            </div>
          ))}
        </FolderView>
      )}
    </div>
  );
}

/** Geöffneter Ordner: Der Rest wird milchig, die Symbole wachsen aus der Mitte */
function FolderView({ name, editing, onRename, onClose, children }: {
  name: string;
  editing: boolean;
  onRename: (name: string) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useLeave<HTMLDivElement>(240);
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div ref={ref} className="press sb-open" role="dialog" aria-modal="true" aria-label={name} onClick={(e) => !(e.target as HTMLElement).closest('.sb-cell, input') && onClose()}>
      <div className="press-milk" aria-hidden="true" />
      <div className={`sb-open-box ${editing ? 'editing' : ''}`}>
        {editing
          ? <input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => onRename(draft)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="Name des Ordners" />
          : <h2>{name}</h2>}
        <div className="sb-open-grid">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
