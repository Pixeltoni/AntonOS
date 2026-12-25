import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowUpFromLine, GripVertical, LayoutGrid, Maximize2, Pencil, Pin, Plus, Search, SlidersHorizontal, Trash2, X, Zap } from 'lucide-react';
import { useStore } from '../store';
import type { NavItem } from '../types';
import { today } from '../lib/dates';
import { bump } from '../lib/haptics';
import { areaBadges, areaColor, areaHints, areaNow, areaPeek, moveNavItem, pushRecent, quickActions, searchAreas, shortLabel, TAB_COUNT, todayProgress, todayTiles, type QuickAction } from '../lib/areas';
import { addHomeApp, addHomeWidget, HOME_WIDGETS, homeSuggestions, mergeHomeItems, moveHomeItem, moveOutOfFolder, normalizeHome, pathsOnHome, removeHomeItem, removePath, renameFolder, resizeWidget, type HomeItem, type HomeLayout, type HomeWidgetKind, type HomeWidgetSize } from '../lib/homescreen';
import { formatMoney } from '../lib/life';
import { groupNav } from '../lib/layout';
import { petMood } from '../lib/pet';
import { onDay } from '../lib/calendar';
import { NavIcon } from '../components/icons';
import { useNavItems, useTabs } from '../components/shell';
import { SidebarEditor } from '../components/navedit';
import { openAssistant } from '../components/assistant';
import { useCalendarEntries } from '../components/calendar';
import { useFocus } from '../components/focus';
import { usePetPeek } from '../components/pet';
import { useToast } from '../components/toast';
import { PageHeader } from '../components/ui';
import { Badge, ContextMenu, FolderGlyph, FolderView, Glyph, HomeWidget, type MenuEntry, type WidgetData } from '../components/springboard';

/** Zuletzt geöffnete Seiten – nur auf diesem Gerät */
const RECENT_KEY = 'antonos:zuletzt';

function readRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Von der Shell bei jedem Seitenwechsel aufgerufen */
export function rememberPage(path: string) {
  try {
    const before = readRecent();
    const next = pushRecent(before, path);
    if (next !== before) localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* privat/voll – egal */
  }
}

const tileStyle = (color: string) => ({ ['--tile' as string]: color }) as CSSProperties;

/** Was gerade gedrückt gehalten wird: Eintrag auf dem Homescreen, in einem Ordner oder in der Mediathek */
type MenuTarget = { rect: DOMRect; item?: HomeItem; path?: string; folderId?: string };

/** Ziehen im Bearbeiten-Modus */
type Drag = { id: string; x: number; y: number; dx: number; dy: number; over: string | null; mode: 'before' | 'after' | 'merge' | null };

/** Gedrückt halten (Menü) bzw. im Bearbeiten-Modus ziehen */
const HOLD_MS = 450;
/** Im Bearbeiten-Modus geht die Kachel erst nach kurzem Halten mit dem Finger mit – vorher scrollt die Seite */
const DRAG_HOLD_MS = 160;

/**
 * Bereiche als iPhone-Homescreen: Seite 1 frei belegbar (Widgets, Symbole, Ordner),
 * Seite 2 die Bereiche-Mediathek mit allen Seiten nach Gruppen. Am PC nebeneinander.
 */
export function Areas() {
  const { data, updateSettings } = useStore();
  const items = useNavItems();
  const tabs = useTabs();
  const entries = useCalendarEntries();
  const pet = usePetPeek();
  const focus = useFocus();
  const toast = useToast();
  const [customizing, setCustomizing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pinning, setPinning] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [recent] = useState(readRecent);
  const pager = useRef<HTMLDivElement>(null);
  const hold = useRef<{ timer?: number; x: number; y: number; fired: boolean; moved: boolean }>({ x: 0, y: 0, fired: false, moved: false });
  const t = today();
  const now = useMemo(() => new Date(), [data, t]);
  const mood = pet ? petMood(pet, now) : null;
  const hints = useMemo(() => areaHints(data, t, now, { entries, pet: mood }), [data, t, now, entries, mood]);
  const badges = useMemo(() => areaBadges(data, t), [data, t]);
  const due = useMemo(() => areaNow(data, t, hints, badges, mood), [data, t, hints, badges, mood]);
  const settings = data.settings.areas ?? {};
  const home = useMemo(() => normalizeHome(settings.home, items), [settings.home, items]);
  const onHome = useMemo(() => pathsOnHome(home), [home]);
  const byPath = useCallback((path: string) => items.find((i) => i.path === path), [items]);
  const count = (path: string) => badges[path]?.count ?? 0;
  const hintOf = (path: string) => (badges[path] ? `${badges[path].count} ${badges[path].text}` : hints[path]);
  const saveHome = (next: HomeLayout) => updateSettings({ areas: { ...settings, home: next } });
  const groupOf = (path: string) => byPath(path)?.group ?? '';

  const widgetData: WidgetData = useMemo(() => {
    const budget = todayTiles(data, t).find((x) => x.key === 'budget')!;
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const next = entries
      .filter((e) => (e.kind === 'event' || e.kind === 'lecture' || e.kind === 'exam') && onDay(e, t) && (!e.time || e.time >= time))
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''))[0];
    return {
      now: due,
      nav: byPath,
      budget: { label: budget.label, value: formatMoney(budget.value), hint: budget.hint },
      nextEvent: next ? { label: next.label, time: next.time || 'ganztägig', when: 'heute' } : null,
      progress: todayProgress(data, t),
    };
  }, [data, t, now, entries, due, byPath]);

  // Bearbeiten beenden, wenn die Seite verlassen wird oder Escape kommt
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !openFolder && !adding && setEditing(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, openFolder, adding]);

  const setTab = (slot: number, path: string) => {
    const next = [...tabs];
    const other = next.indexOf(path);
    if (other >= 0) next[other] = next[slot];
    next[slot] = path;
    updateSettings({ tabs: next });
  };

  const runAction = (a: QuickAction) => {
    if ('prefill' in a) openAssistant(a.prefill);
    else if ('href' in a) location.hash = a.href;
    else {
      if (!focus.timer.running) focus.start();
      location.hash = '#/fokus';
    }
  };

  /* ---- Gedrückt halten und Ziehen ---- */

  const cancelHold = () => window.clearTimeout(hold.current.timer);

  const pressProps = (target: () => Omit<MenuTarget, 'rect'>, opts: { dragId?: string } = {}) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const el = e.currentTarget;
      hold.current = { x: e.clientX, y: e.clientY, fired: false, moved: false };
      cancelHold();
      if (editing && opts.dragId) {
        startDrag(opts.dragId, e, el);
        return;
      }
      hold.current.timer = window.setTimeout(() => {
        hold.current.fired = true;
        navigator.vibrate?.(10);
        setMenu({ ...target(), rect: el.getBoundingClientRect() });
      }, HOLD_MS);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 8) {
        hold.current.moved = true;
        cancelHold();
      }
    },
    onPointerUp: cancelHold,
    onPointerLeave: cancelHold,
    // Sonst zieht der Browser den Link selbst (und bricht das Ziehen per Zeiger ab)
    draggable: false,
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
    onPointerCancel: cancelHold,
    onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault();
      cancelHold();
      if (!editing) setMenu({ ...target(), rect: e.currentTarget.getBoundingClientRect() });
    },
    onClickCapture: (e: React.MouseEvent) => {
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

  /** Eine Kachel hängt gerade am Finger */
  const lifted = useRef(false);
  // Solange eine Kachel mitgeht, darf die Seite nicht scrollen. Schon vorher angemeldet, sonst ignoriert iOS es.
  useEffect(() => {
    if (!editing) return;
    const block = (e: TouchEvent) => {
      if (lifted.current && e.cancelable) e.preventDefault();
    };
    window.addEventListener('touchmove', block, { passive: false });
    return () => window.removeEventListener('touchmove', block);
  }, [editing]);

  // Wie auf dem iPhone: Tippen auf die freie Fläche beendet das Bearbeiten (nicht das Loslassen nach dem Ziehen)
  const onBackground = useRef(false);
  const isBackground = (e: { target: EventTarget }) => !(e.target as HTMLElement).closest('.sb-cell');

  const homeRef = useRef(home);
  homeRef.current = home;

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
        const it = homeRef.current.items.find((i) => i.id === id);
        if (it?.kind === 'folder') setOpenFolder(it.id);
        return;
      }
      if (!state.over || !state.mode) return;
      const next = state.mode === 'merge'
        ? mergeHomeItems(homeRef.current, id, state.over, groupOf)
        : moveHomeItem(homeRef.current, id, state.over, state.mode);
      if (next !== homeRef.current) saveHome(next);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', stop);
  }

  /* ---- Menüs ---- */

  const removeFromHome = (item: HomeItem) => {
    const before = home;
    saveHome(removeHomeItem(home, item.id));
    const what = item.kind === 'app' ? byPath(item.path)?.label ?? 'Seite' : item.kind === 'folder' ? `Ordner „${item.name}“` : `Widget „${HOME_WIDGETS[item.widget].label}“`;
    toast.show(`${what} vom Homescreen entfernt`, { label: 'Widerrufen', run: () => saveHome(before) });
  };

  const menuFor = (m: MenuTarget): { title: string; hint?: string; lifted: React.ReactNode; peek: ReturnType<typeof areaPeek>; entries: MenuEntry[] } => {
    const edit: MenuEntry = { label: 'Homescreen bearbeiten', icon: <LayoutGrid size={18} />, run: () => { setPage(0); setEditing(true); }, section: true };
    if (m.item?.kind === 'widget') {
      const w = m.item;
      const info = HOME_WIDGETS[w.widget];
      const list: MenuEntry[] = [];
      if (info.sizes.length > 1) list.push({ label: w.size === 's' ? 'Größer machen' : 'Kleiner machen', icon: <Maximize2 size={18} />, run: () => saveHome(resizeWidget(home, w.id)) });
      list.push({ ...edit, section: list.length > 0 }, { label: 'Widget entfernen', icon: <Trash2 size={18} />, danger: true, section: true, run: () => removeFromHome(w) });
      return { title: info.label, lifted: <div className="sb-lift-widget">{info.label}</div>, peek: [], entries: list };
    }
    if (m.item?.kind === 'folder') {
      const f = m.item;
      return {
        title: f.name,
        lifted: <FolderGlyph items={f.items.map(byPath).filter((n): n is NavItem => !!n)} />,
        peek: [],
        entries: [
          { label: 'Umbenennen', icon: <Pencil size={18} />, run: () => { setEditing(true); setOpenFolder(f.id); } },
          edit,
          { label: 'Ordner entfernen', icon: <Trash2 size={18} />, danger: true, section: true, run: () => removeFromHome(f) },
        ],
      };
    }
    const path = m.item?.kind === 'app' ? m.item.path : m.path!;
    const n = byPath(path);
    const list: MenuEntry[] = quickActions(path, data).map((a) => ({ label: a.label, icon: <Zap size={18} />, run: () => runAction(a) }));
    if (!tabs.includes(path) && path !== 'einstellungen') list.push({ label: 'An die Tab-Leiste heften', icon: <Pin size={18} />, run: () => setPinning(path), section: list.length > 0 });
    if (m.folderId) list.push({ label: 'Aus dem Ordner nehmen', icon: <ArrowUpFromLine size={18} />, run: () => saveHome(moveOutOfFolder(home, m.folderId!, path)), section: !list.length });
    if (!onHome.has(path)) list.push({ label: 'Zum Homescreen', icon: <Plus size={18} />, run: () => { saveHome(addHomeApp(home, path)); toast.show(`${n?.label ?? 'Seite'} liegt jetzt auf dem Homescreen`); } });
    list.push(edit);
    if (m.item?.kind === 'app' || m.folderId) list.push({ label: 'Vom Homescreen entfernen', icon: <Trash2 size={18} />, danger: true, section: true, run: () => { const before = home; saveHome(removePath(home, path)); toast.show(`${n?.label ?? 'Seite'} vom Homescreen entfernt – bleibt in der Mediathek`, { label: 'Widerrufen', run: () => saveHome(before) }); } });
    return {
      title: n?.label ?? path,
      hint: hintOf(path),
      lifted: n ? <span className="sb-lift-app"><Glyph item={n} /><Badge count={count(path)} /></span> : null,
      peek: areaPeek(path, data, t, entries),
      entries: list,
    };
  };

  if (customizing) return <EditAreas items={items} visible={items.filter((i) => !i.hidden && i.path !== 'heute')} tabs={tabs} setTab={setTab} onDone={() => setCustomizing(false)} />;

  /* ---- Darstellung ---- */

  const appTile = (path: string, opts: { id?: string; folderId?: string; size?: number } = {}) => {
    const n = byPath(path);
    if (!n) return null;
    const hint = hintOf(path);
    return (
      <a
        key={opts.id ?? path}
        href={`#/${path}`}
        className="sb-app"
        data-hid={opts.id}
        data-kind="app"
        aria-label={hint ? `${n.label}, ${hint}` : n.label}
        {...pressProps(() => ({ item: opts.id ? home.items.find((i) => i.id === opts.id) : undefined, path, folderId: opts.folderId }), { dragId: opts.id })}
      >
        <span className="sb-icon-wrap">
          <Glyph item={n} size={opts.size} />
          <Badge count={count(path)} />
          {editing && opts.id && <button type="button" className="sb-minus" aria-label={`${n.label} vom Homescreen entfernen`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeFromHome(home.items.find((i) => i.id === opts.id)!); }}>−</button>}
        </span>
        <span className="sb-label">{shortLabel(n.label)}</span>
      </a>
    );
  };

  const homeTile = (it: HomeItem, i: number) => {
    const dragging = drag?.id === it.id;
    const over = drag?.over === it.id ? ` drop-${drag.mode}` : '';
    const wrap = (node: React.ReactNode, cls: string) => (
      <div key={it.id} className={`sb-cell ${cls}${dragging ? ' dragging' : ''}${over}`} style={{ ['--d' as string]: i % 3 } as CSSProperties}>{node}</div>
    );
    if (it.kind === 'app') return wrap(appTile(it.path, { id: it.id }), 'app');
    if (it.kind === 'folder') {
      const inside = it.items.map(byPath).filter((n): n is NavItem => !!n);
      const total = it.items.reduce((s, p) => s + count(p), 0);
      return wrap(
        <button type="button" className="sb-app" data-hid={it.id} data-kind="folder" aria-label={`Ordner ${it.name}`} onClick={() => !editing && setOpenFolder(it.id)} {...pressProps(() => ({ item: it }), { dragId: it.id })}>
          <span className="sb-icon-wrap">
            <FolderGlyph items={inside} />
            <Badge count={total} />
            {editing && <span className="sb-minus" role="button" aria-label={`Ordner ${it.name} entfernen`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); removeFromHome(it); }}>−</span>}
          </span>
          <span className="sb-label">{it.name}</span>
        </button>,
        'app',
      );
    }
    const w = HomeWidget({ kind: it.widget, size: it.size, data: widgetData });
    return wrap(
      <a href={w.href} className={`sb-widget ${it.size}${w.dark ? ' dark' : ''}`} data-hid={it.id} data-kind="widget" aria-label={`Widget ${w.label}`} {...pressProps(() => ({ item: it }), { dragId: it.id })}>
        {w.body}
        {editing && <span className="sb-minus" role="button" aria-label={`Widget ${w.label} entfernen`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeFromHome(it); }}>−</span>}
      </a>,
      `widget ${it.size}`,
    );
  };

  // Mediathek
  const library = items.filter((i) => !i.hidden && i.path !== 'bereiche');
  const allowed = (p: string) => library.some((i) => i.path === p);
  const badged = Object.keys(badges).filter(allowed);
  const suggestions = homeSuggestions(now.getHours(), badged, recent, allowed);
  const recentList = recent.filter((p) => allowed(p) && !suggestions.includes(p)).slice(0, 7);
  const groups = groupNav(library);
  const found = searchAreas(query, library, hints, data);

  const libBox = (key: string, title: string, paths: string[], onMore: () => void) => {
    if (!paths.length) return null;
    const big = paths.length <= 4 ? paths : paths.slice(0, 3);
    const rest = paths.length <= 4 ? [] : paths.slice(3);
    return (
      <div key={key} className="sb-lib">
        <div className="sb-lib-box">
          {big.map((p) => {
            const n = byPath(p);
            return n && (
              <a key={p} href={`#/${p}`} className="sb-lib-app" aria-label={n.label} {...pressProps(() => ({ path: p }))}>
                <Glyph item={n} size={56} />
                <Badge count={count(p)} />
              </a>
            );
          })}
          {rest.length > 0 && (
            <button type="button" className="sb-lib-more" onClick={onMore} aria-label={`${title}: alle ${paths.length} zeigen`}>
              {rest.slice(0, 4).map((p) => { const n = byPath(p); return n && <Glyph key={p} item={n} size={25} />; })}
            </button>
          )}
        </div>
        <span className="sb-lib-name">{title}</span>
      </div>
    );
  };

  const goto = (i: number) => {
    setPage(i);
    const el = pager.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };

  const folder = openFolder ? home.items.find((i) => i.id === openFolder && i.kind === 'folder') as Extract<HomeItem, { kind: 'folder' }> | undefined : undefined;
  const group = openGroup ? groups.find((g) => (g.group || 'Mehr') === openGroup) : undefined;
  const menuData = menu ? menuFor(menu) : null;
  const dragItem = drag ? home.items.find((i) => i.id === drag.id) : undefined;
  const label = (path: string) => byPath(path)?.label ?? path;

  return (
    <div className={`sb${editing ? ' sb-editing' : ''}${drag ? ' sb-dragging' : ''}`}>
      <div className="sb-wall" aria-hidden="true" />
      <h1 className="sr-only">Bereiche</h1>
      {editing && (
        <div className="sb-editbar">
          <button type="button" className="sb-pill round" onClick={() => setAdding(true)} aria-label="Widget oder Seite hinzufügen"><Plus size={18} strokeWidth={2.6} /></button>
          <button type="button" className="sb-pill" onClick={() => { setEditing(false); setCustomizing(true); }}><SlidersHorizontal size={15} />Anpassen</button>
          <button type="button" className="sb-pill done" onClick={() => setEditing(false)}>Fertig</button>
        </div>
      )}
      {pinning && (
        <div className="pin-bar sb-pin" role="dialog" aria-label="An die Tab-Leiste heften">
          <span><strong>{label(pinning)}</strong> an die Tab-Leiste heften – statt:</span>
          <div className="row wrap">
            {tabs.map((p, i) => <button key={p} onClick={() => { setTab(i, pinning); setPinning(null); }}>{label(p)}</button>)}
            <button className="link-button" onClick={() => setPinning(null)}>Abbrechen</button>
          </div>
        </div>
      )}
      <div
        ref={pager}
        className={`sb-pager${editing ? ' locked' : ''}`}
        onScroll={(e) => {
          const el = e.currentTarget;
          const p = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
          if (p !== page) setPage(p);
        }}
      >
        <section
          className="sb-page"
          aria-label="Homescreen"
          onPointerDown={(e) => { onBackground.current = editing && isBackground(e); }}
          onClick={(e) => { if (editing && onBackground.current && isBackground(e)) setEditing(false); }}
        >
          <div className="sb-grid">{home.items.map(homeTile)}</div>
          {!editing && home.items.length === 0 && <p className="sb-empty">Halte den Hintergrund gedrückt oder tippe auf „Bearbeiten“, um Seiten und Widgets hinzuzufügen.</p>}
          {!editing && (
            <button type="button" className="sb-edit-hint" onClick={() => setEditing(true)}>Bearbeiten</button>
          )}
        </section>
        <section className="sb-page" aria-label="Bereiche-Mediathek">
          <label className="sb-search">
            <Search size={17} />
            <input
              type="search"
              placeholder="Bereiche-Mediathek"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (found.pages[0]) location.hash = `#/${found.pages[0]}`;
                  else if (found.actions[0]) runAction(found.actions[0].action);
                }
                if (e.key === 'Escape') setQuery('');
              }}
              aria-label="Bereiche durchsuchen"
              enterKeyHint="go"
            />
            {query && <button type="button" onClick={() => setQuery('')} aria-label="Suche leeren"><X size={15} /></button>}
          </label>
          {query.trim() ? (
            <div className="sb-results">
              {found.pages.map((p) => {
                const n = byPath(p);
                return n && (
                  <a key={p} href={`#/${p}`} className="sb-result" {...pressProps(() => ({ path: p }))}>
                    <Glyph item={n} size={36} />
                    <span>{n.label}</span>
                    {hintOf(p) && <small>{hintOf(p)}</small>}
                  </a>
                );
              })}
              {found.actions.map(({ path, action }) => {
                const n = byPath(path);
                return n && (
                  <button key={`${path}-${action.label}`} type="button" className="sb-result" onClick={() => runAction(action)}>
                    <span className="sb-result-zap" style={tileStyle('#30B566')}><Zap size={17} /></span>
                    <span>{action.label}</span>
                    <small>{n.label}</small>
                  </button>
                );
              })}
              {!found.pages.length && !found.actions.length && <p className="sb-empty">Nichts passt zu „{query.trim()}“.</p>}
            </div>
          ) : (
            <div className="sb-lib-grid">
              {libBox('vorschlaege', 'Vorschläge', suggestions, () => undefined)}
              {libBox('zuletzt', 'Zuletzt benutzt', recentList, () => setOpenGroup('__zuletzt'))}
              {groups.map((g) => libBox(g.group || 'Mehr', g.group || 'Mehr', g.items.map((n) => n.path), () => setOpenGroup(g.group || 'Mehr')))}
            </div>
          )}
        </section>
      </div>
      <div className="sb-dots" role="tablist" aria-label="Seiten">
        {['Homescreen', 'Mediathek'].map((name, i) => (
          <button key={name} type="button" role="tab" aria-selected={page === i} aria-label={name} className={page === i ? 'on' : ''} onClick={() => goto(i)} />
        ))}
      </div>

      {drag && dragItem && (
        <div className="sb-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {dragItem.kind === 'app' && byPath(dragItem.path) && <Glyph item={byPath(dragItem.path)!} />}
          {dragItem.kind === 'folder' && <FolderGlyph items={dragItem.items.map(byPath).filter((n): n is NavItem => !!n)} />}
          {dragItem.kind === 'widget' && <div className={`sb-ghost-widget ${dragItem.size}`}>{HOME_WIDGETS[dragItem.widget].label}</div>}
        </div>
      )}

      {folder && (
        <FolderView name={folder.name} editing={editing} onRename={(name) => saveHome(renameFolder(home, folder.id, name))} onClose={() => setOpenFolder(null)}>
          {folder.items.map((p) => (
            <div key={p} className="sb-folder-cell">
              {appTile(p, { folderId: folder.id })}
              {editing && <button type="button" className="sb-minus" aria-label={`${label(p)} aus dem Ordner nehmen`} onClick={() => saveHome(moveOutOfFolder(home, folder.id, p))}>−</button>}
            </div>
          ))}
        </FolderView>
      )}
      {openGroup && (
        <FolderView name={openGroup === '__zuletzt' ? 'Zuletzt benutzt' : openGroup} editing={false} onClose={() => setOpenGroup(null)}>
          {(openGroup === '__zuletzt' ? recentList : group?.items.map((n) => n.path) ?? []).map((p) => <div key={p} className="sb-folder-cell">{appTile(p)}</div>)}
        </FolderView>
      )}
      {menu && menuData && (
        <ContextMenu rect={menu.rect} lifted={menuData.lifted} title={menuData.title} hint={menuData.hint} peek={menuData.peek} entries={menuData.entries} onClose={() => setMenu(null)} />
      )}
      {adding && (
        <AddSheet
          missing={library.filter((n) => !onHome.has(n.path) && n.path !== 'heute')}
          onWidget={(kind, size) => { saveHome(addHomeWidget(home, kind, size)); setAdding(false); }}
          onApp={(path) => { saveHome(addHomeApp(home, path)); toast.show(`${label(path)} hinzugefügt`); }}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

/** Blatt „Hinzufügen“: Widgets in ihren Größen und Seiten, die noch nicht auf dem Homescreen liegen */
function AddSheet({ missing, onWidget, onApp, onClose }: {
  missing: NavItem[];
  onWidget: (kind: HomeWidgetKind, size: HomeWidgetSize) => void;
  onApp: (path: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const kinds = Object.keys(HOME_WIDGETS) as HomeWidgetKind[];
  return (
    <div className="modal-backdrop sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal sheet sb-add" role="dialog" aria-modal="true" aria-label="Hinzufügen">
        <div className="sb-add-head"><h2>Hinzufügen</h2><button type="button" className="icon" onClick={onClose} aria-label="Schließen"><X size={18} /></button></div>
        <h3>Widgets</h3>
        <div className="sb-add-widgets">
          {kinds.flatMap((k) => HOME_WIDGETS[k].sizes.map((s) => (
            <button key={`${k}-${s}`} type="button" className={`sb-add-widget ${s}${k === 'jetzt' ? ' dark' : ''}`} onClick={() => onWidget(k, s)}>
              <b>{HOME_WIDGETS[k].label}</b>
              <small>{s === 's' ? 'Klein' : 'Mittel'}</small>
            </button>
          )))}
        </div>
        <h3>Seiten</h3>
        {missing.length ? (
          <div className="sb-add-apps">
            {missing.map((n) => (
              <button key={n.path} type="button" onClick={() => onApp(n.path)}>
                <Glyph item={n} size={34} />
                <span>{n.label}</span>
                <Plus size={18} />
              </button>
            ))}
          </div>
        ) : <p className="muted small">Alle Seiten liegen schon auf dem Homescreen.</p>}
      </div>
    </div>
  );
}

/** Bearbeiten: Tabs wählen, Kacheln per Ziehen sortieren, darunter Namen, Symbole und Ausblenden */
function EditAreas({ items, visible, tabs, setTab, onDone }: {
  items: NavItem[];
  visible: NavItem[];
  tabs: string[];
  setTab: (slot: number, path: string) => void;
  onDone: () => void;
}) {
  const { updateSettings } = useStore();
  const [draft, setDraft] = useState<NavItem[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const list = draft ?? items;
  const shown = new Set(visible.map((v) => v.path));
  const groups = groupNav(list.filter((i) => shown.has(i.path)));
  // Alle Gruppen anbieten, auch wenn gerade keine Kachel drin ist
  const allGroups = [...new Set(list.map((i) => i.group))];
  for (const g of allGroups) if (!groups.some((x) => x.group === g)) groups.push({ group: g, items: [] });

  const draftRef = useRef(list);
  draftRef.current = list;

  const startDrag = (path: string) => (e: ReactPointerEvent) => {
    e.preventDefault();
    navigator.vibrate?.(8);
    setDragging(path);
    setDraft(items);
    draftRef.current = items;
    // Am Rand mitscrollen, solange gezogen wird
    let edge = 0;
    const scroller = window.setInterval(() => edge && window.scrollBy(0, edge), 16);
    const move = (ev: PointerEvent) => {
      edge = ev.clientY < 90 ? -10 : ev.clientY > window.innerHeight - 140 ? 10 : 0;
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const current = draftRef.current;
      const target = el?.closest<HTMLElement>('[data-tile]');
      if (target) {
        const over = target.dataset.tile!;
        if (over === path) return;
        const group = current.find((i) => i.path === over)?.group ?? '';
        const from = current.findIndex((i) => i.path === path);
        const to = current.findIndex((i) => i.path === over);
        const next = moveNavItem(current, path, from < to ? { after: over, group } : { before: over, group });
        draftRef.current = next;
        setDraft(next);
        return;
      }
      const zone = el?.closest<HTMLElement>('[data-drop]');
      if (zone) {
        const group = zone.dataset.drop ?? '';
        if (current.find((i) => i.path === path)?.group === group) return;
        const next = moveNavItem(current, path, { group });
        draftRef.current = next;
        setDraft(next);
      }
    };
    const end = () => {
      window.clearInterval(scroller);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      updateSettings({ sidebar: draftRef.current });
      setDragging(null);
      setDraft(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  return (
    <>
      <PageHeader title="Bereiche bearbeiten" actions={<button className="primary" onClick={onDone}>Fertig</button>} />
      <section className="panel">
        <h2>Tab-Leiste</h2>
        <p className="muted small">Diese drei Seiten stehen am iPhone unten, danach folgen immer „Bereiche“ und „Suche“.</p>
        {Array.from({ length: TAB_COUNT }, (_, i) => (
          <label key={i} className="row">
            <span className="grow">Tab {i + 1}</span>
            <select value={tabs[i]} onChange={(e) => setTab(i, e.target.value)} aria-label={`Tab ${i + 1}`}>
              {items.filter((x) => x.path !== 'einstellungen').map((x) => <option key={x.path} value={x.path}>{x.label}</option>)}
            </select>
          </label>
        ))}
      </section>
      <div className={`areas areas-editing${dragging ? ' is-dragging' : ''}`}>
        <p className="muted small">Kacheln am Griff ziehen, um sie umzusortieren oder in eine andere Gruppe zu legen.</p>
        {groups.map((g) => (
          <section key={g.group || 'mehr'} className="area-group">
            <h2 className="area-label">{g.group || 'Mehr'}</h2>
            <div className="area-tiles" data-drop={g.group}>
              {g.items.map((n) => (
                <div key={n.path} data-tile={n.path} className={`area-tile${dragging === n.path ? ' dragging' : ''}`} style={tileStyle(areaColor(n.group))}>
                  <span className="area-tile-icon"><NavIcon item={n} size={20} /></span>
                  <button type="button" className="area-grip" onPointerDown={startDrag(n.path)} aria-label={`${n.label} verschieben`}><GripVertical size={18} /></button>
                  <strong>{n.label}</strong>
                </div>
              ))}
              {g.items.length === 0 && <p className="muted small area-drop-hint">Hierher ziehen</p>}
            </div>
          </section>
        ))}
      </div>
      <section className="panel">
        <h2>Namen, Symbole und Gruppen</h2>
        <SidebarEditor items={items} onChange={(sidebar) => updateSettings({ sidebar })} onDone={onDone} />
      </section>
    </>
  );
}
