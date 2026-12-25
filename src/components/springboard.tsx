import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import type { NavItem } from '../types';
import { areaColor, type NowItem, type PeekRow } from '../lib/areas';
import type { HomeWidgetKind, HomeWidgetSize } from '../lib/homescreen';
import { NavIcon } from './icons';
import { Rings, useRingDay } from './rings';

/**
 * Bausteine des Bereiche-Homescreens im Stil von iOS: App-Symbole, Ordner,
 * Widgets, Ordner-Ansicht und das Menü beim Gedrückthalten.
 */

/** Ein paar Seiten bekommen eigene Farben wie Apples System-Apps */
const SPECIAL: Record<string, string> = { einstellungen: '#8E8E93', notizen: '#FFCC00', wecker: '#1C1C1E', fokus: '#5856D6', musik: '#FF2D55', tools: '#8E8E93' };

export function iconColor(item: Pick<NavItem, 'path' | 'group'>): string {
  return SPECIAL[item.path] ?? areaColor(item.group);
}

const WEEKDAYS = ['SO', 'MO', 'DI', 'MI', 'DO', 'FR', 'SA'];

/** Das Symbol selbst (ohne Namen); Kalender zeigt wie bei Apple Wochentag und Datum */
export function Glyph({ item, size = 60 }: { item: Pick<NavItem, 'path' | 'group' | 'icon'>; size?: number }) {
  const style = { ['--s' as string]: `${size}px`, ['--c' as string]: iconColor(item) } as CSSProperties;
  if (item.path === 'kalender' && !item.icon.trim()) {
    const d = new Date();
    return (
      <span className="sb-glyph sb-cal" data-morph style={style} aria-hidden="true">
        <b>{WEEKDAYS[d.getDay()]}</b>
        <i>{d.getDate()}</i>
      </span>
    );
  }
  return (
    <span className={`sb-glyph${item.path === 'notizen' ? ' light' : ''}`} data-morph style={style} aria-hidden="true">
      <NavIcon item={item} size={Math.round(size * 0.48)} />
    </span>
  );
}

export function Badge({ count }: { count: number }) {
  if (!count) return null;
  return <span className="sb-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>;
}

/** Kleines Symbol-Raster auf dem Ordner (bis zu 9 Seiten) */
export function FolderGlyph({ items, size = 60 }: { items: Pick<NavItem, 'path' | 'group' | 'icon'>[]; size?: number }) {
  const mini = Math.round(size * 0.22);
  return (
    <span className="sb-folder" style={{ ['--s' as string]: `${size}px`, ['--m' as string]: `${mini}px` } as CSSProperties} aria-hidden="true">
      {items.slice(0, 9).map((n) => <Glyph key={n.path} item={n} size={mini} />)}
    </span>
  );
}

/* ---------- Widgets ---------- */

export interface WidgetData {
  now: NowItem[];
  nav: (path: string) => NavItem | undefined;
  budget: { label: string; value: string; hint: string };
  nextEvent: { label: string; time: string; when: string } | null;
  progress: { done: number; total: number };
}

function RingsWidgetBody({ size, progress }: { size: HomeWidgetSize; progress: WidgetData['progress'] }) {
  const day = useRingDay();
  const closed = day.rings.filter((r) => r.share >= 1).length;
  return (
    <div className={`sbw-rings ${size}`}>
      <Rings rings={day.rings} size={size === 's' ? 92 : 112} />
      <div className="sbw-rings-text">
        {size === 'm' && day.rings.map((r) => <span key={r.label}><i style={{ background: r.color }} />{r.label}<b>{Math.round(r.share * 100)} %</b></span>)}
        <strong>{progress.done} von {progress.total}</strong>
        <small>{size === 's' ? 'erledigt' : `erledigt · ${closed}/${day.rings.length} Ringe zu`}</small>
      </div>
    </div>
  );
}

/** Inhalt eines Widgets; Link je nach Art */
export function HomeWidget({ kind, size, data }: { kind: HomeWidgetKind; size: HomeWidgetSize; data: WidgetData }): { href: string; dark: boolean; body: ReactNode; label: string } {
  if (kind === 'jetzt') {
    const rows = data.now.slice(0, size === 'm' ? 3 : 2);
    return {
      href: rows[0] ? `#/${rows[0].path}` : '#/heute',
      dark: true,
      label: 'Jetzt dran',
      body: (
        <>
          <div className="sbw-head"><span>JETZT DRAN</span>{data.now.length > 0 && <b className="sbw-count">{data.now.length}</b>}</div>
          {rows.length ? rows.map((r) => {
            const n = data.nav(r.path);
            return (
              <div key={r.path} className="sbw-row" style={{ ['--c' as string]: n ? iconColor(n) : '#888' } as CSSProperties}>
                <span className="sbw-row-icon">{n && <NavIcon item={n} size={14} />}</span>
                <b>{n?.label ?? r.path}</b>
                {size === 'm' && <small>{r.text}</small>}
              </div>
            );
          }) : (
            <div className="sbw-calm"><span><Check size={16} strokeWidth={3} /></span>Nichts Dringendes</div>
          )}
        </>
      ),
    };
  }
  if (kind === 'ringe') {
    return { href: '#/gewohnheiten', dark: true, label: 'Ringe', body: <><div className="sbw-head green"><span>HEUTE</span></div><RingsWidgetBody size={size} progress={data.progress} /></> };
  }
  if (kind === 'budget') {
    return {
      href: '#/finanzen',
      dark: false,
      label: 'Budget',
      body: (
        <>
          <div className="sbw-head green"><span>{data.budget.label.toUpperCase()}</span></div>
          <strong className="sbw-big">{data.budget.value}</strong>
          <small className="sbw-sub">{data.budget.hint}</small>
        </>
      ),
    };
  }
  const e = data.nextEvent;
  return {
    href: '#/kalender',
    dark: false,
    label: 'Nächster Termin',
    body: (
      <>
        <div className="sbw-head red"><span>{new Date().toLocaleDateString('de-DE', { weekday: 'long' }).toUpperCase()}</span><b className="sbw-date">{new Date().getDate()}</b></div>
        {e ? (
          <div className="sbw-event">
            <i />
            <div><strong>{e.label}</strong><small>{e.when} {e.time}</small></div>
          </div>
        ) : <small className="sbw-sub">Keine Termine mehr heute</small>}
      </>
    ),
  };
}

/* ---------- Menü beim Gedrückthalten ---------- */

export interface MenuEntry {
  label: string;
  icon: ReactNode;
  run: () => void;
  danger?: boolean;
  /** Trennlinie davor */
  section?: boolean;
}

/**
 * Wie bei iOS: Hintergrund verschwimmt, das Symbol hebt sich an seiner Stelle,
 * darüber eine Vorschau, darunter die Aktionen.
 */
export function ContextMenu({ rect, lifted, title, hint, peek, entries, onClose }: {
  rect: DOMRect;
  lifted: ReactNode;
  title: string;
  hint?: string;
  peek: PeekRow[];
  entries: MenuEntry[];
  onClose: () => void;
}) {
  const stack = useRef<HTMLDivElement>(null);
  const outside = useRef(false);
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Stapel so legen, dass das Symbol möglichst an seiner Stelle bleibt und alles sichtbar ist
  useLayoutEffect(() => {
    const el = stack.current;
    if (!el) return;
    const iconEl = el.querySelector<HTMLElement>('.sb-lift');
    const offset = iconEl ? iconEl.offsetTop : 0;
    const h = el.offsetHeight;
    const want = rect.top - offset;
    setTop(Math.max(16, Math.min(want, window.innerHeight - h - 24)));
  }, [rect]);
  const width = 272;
  const left = Math.max(12, Math.min(rect.left - 4, window.innerWidth - width - 12));
  return createPortal(
    <div
      className="sb-ctx"
      // Erst beim Loslassen schließen, sonst trifft der Klick den Eintrag dahinter
      onPointerDown={(e) => { outside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (outside.current && e.target === e.currentTarget) onClose(); }}
      role="dialog" aria-modal="true" aria-label={`Aktionen für ${title}`}>
      <div ref={stack} className="sb-ctx-stack" style={{ left, top: top ?? rect.top, width, visibility: top === null ? 'hidden' : 'visible' }}>
        {(peek.length > 0 || hint) && (
          <div className="sb-peek">
            <div className="sb-peek-head"><b>{title}</b>{hint && <small>{hint}</small>}</div>
            {peek.map((r, i) => <div key={i} className="sb-peek-row"><i />{r.title}<small>{r.detail}</small></div>)}
          </div>
        )}
        <div className="sb-lift">{lifted}</div>
        <div className="sb-menu">
          {entries.map((e) => (
            <button key={e.label} type="button" className={`${e.danger ? 'danger' : ''}${e.section ? ' section' : ''}`} onClick={() => { onClose(); e.run(); }}>
              <span>{e.label}</span>{e.icon}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ---------- Ordner geöffnet ---------- */

export function FolderView({ name, editing, onRename, onClose, children }: {
  name: string;
  editing: boolean;
  onRename?: (name: string) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="sb-folder-open" onPointerDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={name}>
      <div className="sb-folder-title">
        {editing && onRename ? (
          <label className="sb-folder-name">
            <input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => onRename(draft)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="Name des Ordners" />
            {draft && <button type="button" onClick={() => setDraft('')} aria-label="Namen löschen"><X size={14} /></button>}
          </label>
        ) : <h2>{name}</h2>}
      </div>
      <div className="sb-folder-panel">{children}</div>
    </div>,
    document.body,
  );
}
