import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ArrowUpFromLine, LayoutGrid, List, Maximize2, Pencil, Pin, Plus, SlidersHorizontal, Trash2, Zap } from 'lucide-react';
import { useStore } from '../store';
import type { NavItem } from '../types';
import { longDate, today } from '../lib/dates';
import { areaBadges, areaHints, areaNow, areaPeek, groupHint, quickActions, shortLabel, TAB_COUNT, todayProgress, todayTiles, type PeekRow, type QuickAction } from '../lib/areas';
import { addHomeApp, addHomeWidget, HOME_WIDGETS, moveOutOfFolder, normalizeHome, pathsOnHome, removeHomeItem, removePath, renameFolder, resizeWidget, type HomeItem, type HomeLayout, type HomeWidgetKind, type HomeWidgetSize } from '../lib/homescreen';
import { formatMoney } from '../lib/life';
import { groupNav } from '../lib/layout';
import { petMood } from '../lib/pet';
import { onDay } from '../lib/calendar';
import { NavIcon } from '../components/icons';
import { readLocal, useNavItems, useTabs, writeLocal } from '../components/nav';
import { NavEditor } from '../components/navedit';
import { openAssistant } from '../components/assistant';
import { useCalendarEntries } from '../components/calendar';
import { useFocus } from '../components/focus';
import { usePetPeek } from '../components/pet';
import { ContextMenu, usePressMenu, type MenuEntry, type PressMenu } from '../components/pressmenu';
import { Sheet } from '../components/sheet';
import { HomeScreen, type HomeTarget, type WidgetData } from '../components/springboard';
import { useToast } from '../components/toast';
import { PageHeader, Panel, Topbar } from '../components/ui';

/** Gewählte Ansicht und offene Gruppe – nur auf diesem Gerät */
const VIEW_KEY = 'antonos:bereiche-ansicht';
const OPEN_KEY = 'antonos:bereiche-offen';

/**
 * Bereiche: die Gruppen als große Wörter, Antippen klappt ihre Seiten auf. Zweite Ansicht ist der eigene Homescreen
 * mit Symbolen, Ordnern und Widgets (components/springboard.tsx).
 */
export function Areas() {
  const { data, updateSettings } = useStore();
  const items = useNavItems();
  const tabs = useTabs();
  const entries = useCalendarEntries();
  const pet = usePetPeek();
  const focus = useFocus();
  const toast = useToast();
  const pressMenu = usePressMenu();
  const [view, setView] = useState(() => (readLocal(VIEW_KEY) === 'homescreen' ? 'homescreen' : 'woerter'));
  const [open, setOpen] = useState(() => readLocal(OPEN_KEY));
  const [customizing, setCustomizing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<HomeTarget | null>(null);
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pinning, setPinning] = useState<string | null>(null);
  const t = today();
  const now = useMemo(() => new Date(), [data, t]);
  const mood = pet ? petMood(pet, now) : null;
  const hints = useMemo(() => areaHints(data, t, now, { entries, pet: mood }), [data, t, now, entries, mood]);
  const badges = useMemo(() => areaBadges(data, t), [data, t]);
  const settings = data.settings.areas ?? {};
  const home = useMemo(() => normalizeHome(settings.home, items), [settings.home, items]);
  const onHome = useMemo(() => pathsOnHome(home), [home]);
  const byPath = useCallback((path: string) => items.find((i) => i.path === path), [items]);
  const label = (path: string) => byPath(path)?.label ?? path;
  const hintOf = (path: string) => (badges[path] ? `${badges[path].count} ${badges[path].text}` : hints[path]);
  const saveHome = (next: HomeLayout) => updateSettings({ areas: { ...settings, home: next } });

  const widgetData: WidgetData = useMemo(() => {
    const budget = todayTiles(data, t).find((x) => x.key === 'budget')!;
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const next = entries
      .filter((e) => (e.kind === 'event' || e.kind === 'lecture' || e.kind === 'exam') && onDay(e, t) && (!e.time || e.time >= time))
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''))[0];
    return {
      now: areaNow(data, t, hints, badges, mood),
      nav: byPath,
      budget: { label: budget.label, value: formatMoney(budget.value), hint: budget.hint },
      nextEvent: next ? { label: next.label, time: next.time || 'ganztägig', when: 'heute' } : null,
      progress: todayProgress(data, t),
    };
  }, [data, t, now, entries, hints, badges, mood, byPath]);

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

  /* ---- Menüs ---- */

  const removeFromHome = (item: HomeItem) => {
    const before = home;
    saveHome(removeHomeItem(home, item.id));
    const what = item.kind === 'app' ? label(item.path) : item.kind === 'folder' ? `Ordner „${item.name}“` : `Widget „${HOME_WIDGETS[item.widget].label}“`;
    toast.show(`${what} vom Homescreen entfernt`, { label: 'Widerrufen', run: () => saveHome(before) });
  };
  const edit: MenuEntry = { label: 'Homescreen bearbeiten', icon: <LayoutGrid size={22} />, run: () => setEditing(true), section: true };

  const pageMenu = (path: string, from?: HomeTarget): PressMenu & { peek: PeekRow[] } => {
    const onScreen = from?.item?.kind === 'app' || !!from?.folderId;
    const list: MenuEntry[] = quickActions(path, data).map((a) => ({ label: a.label, icon: <Zap size={22} />, run: () => runAction(a) }));
    if (!tabs.includes(path) && path !== 'einstellungen') list.push({ label: 'An die Leiste heften', icon: <Pin size={22} />, run: () => setPinning(path), section: list.length > 0 });
    if (from?.folderId) list.push({ label: 'Aus dem Ordner nehmen', icon: <ArrowUpFromLine size={22} />, run: () => saveHome(moveOutOfFolder(home, from.folderId!, path)) });
    if (!onHome.has(path)) list.push({ label: 'Auf den Homescreen', icon: <Plus size={22} />, run: () => { saveHome(addHomeApp(home, path)); toast.show(`${label(path)} liegt jetzt auf dem Homescreen`); } });
    if (view === 'homescreen') list.push(edit);
    if (onScreen) list.push({ label: 'Vom Homescreen entfernen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => { const before = home; saveHome(removePath(home, path)); toast.show(`${label(path)} vom Homescreen entfernt`, { label: 'Widerrufen', run: () => saveHome(before) }); } });
    return { title: label(path), hint: hintOf(path), peek: areaPeek(path, data, t, entries), entries: list };
  };

  const menuFor = (m: HomeTarget): PressMenu & { lifted?: ReactNode; peek?: PeekRow[] } => {
    if (m.item?.kind === 'widget') {
      const w = m.item;
      const info = HOME_WIDGETS[w.widget];
      const list: MenuEntry[] = [];
      if (info.sizes.length > 1) list.push({ label: w.size === 's' ? 'Größer machen' : 'Kleiner machen', icon: <Maximize2 size={22} />, run: () => saveHome(resizeWidget(home, w.id)) });
      list.push({ ...edit, section: false }, { label: 'Widget entfernen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => removeFromHome(w) });
      return { title: info.label, entries: list };
    }
    if (m.item?.kind === 'folder') {
      const f = m.item;
      return {
        title: f.name,
        lifted: m.lifted,
        entries: [
          { label: 'Umbenennen', icon: <Pencil size={22} />, run: () => { setEditing(true); setOpenFolder(f.id); } },
          { ...edit, section: false },
          { label: 'Ordner entfernen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => removeFromHome(f) },
        ],
      };
    }
    return { ...pageMenu(m.item?.kind === 'app' ? m.item.path : m.path!, m), lifted: m.lifted };
  };

  if (customizing) {
    return <EditAreas items={items} tabs={tabs} setTab={setTab} onDone={() => setCustomizing(false)} />;
  }

  const library = items.filter((i) => !i.hidden && i.path !== 'bereiche');
  const words = view === 'woerter';
  const show = (next: string) => {
    setEditing(false);
    setView(next);
    writeLocal(VIEW_KEY, next);
  };
  const toggle = (group: string) => {
    const next = open === group ? null : group;
    setOpen(next);
    writeLocal(OPEN_KEY, next ?? '');
  };

  return (
    <>
      <Topbar
        title="Bereiche"
        quiet={longDate(t)}
        actions={editing ? (
          <>
            <button type="button" className="round" onClick={() => setAdding(true)} aria-label="Widget oder Seite hinzufügen"><Plus size={22} /></button>
            <button type="button" className="primary" onClick={() => setEditing(false)}>Fertig</button>
          </>
        ) : (
          <>
            <button type="button" className="round" onClick={() => setCustomizing(true)} aria-label="Bereiche anpassen"><SlidersHorizontal size={20} /></button>
            <button type="button" className="round" onClick={() => show(words ? 'homescreen' : 'woerter')} aria-label={words ? 'Als Homescreen zeigen' : 'Als Wörter zeigen'}>{words ? <LayoutGrid size={20} /> : <List size={20} />}</button>
          </>
        )}
      />
      <h1 className="sr-only">Bereiche</h1>
      {words ? (
        <ul className={`areas ${open ? 'has-open' : ''}`}>
          {groupNav(library).map(({ group, items: pages }, i) => {
            const name = group || 'Mehr';
            return (
              <li key={`${name}-${i}`} className={open === name ? 'open' : ''}>
                <button type="button" className="area-name" aria-expanded={open === name} onClick={() => toggle(name)}>
                  <strong>{name}</strong>
                  <span>{groupHint(pages.map((p) => p.path), hints, badges)}</span>
                </button>
                <div className="area-pages">
                  <div>
                    {pages.map((n, j) => (
                      <a key={n.path} href={`#/${n.path}`} style={{ ['--j' as string]: j }} {...pressMenu.press(() => pageMenu(n.path))}>
                        <NavIcon item={n} size={22} />
                        <b>{shortLabel(n.label)}</b>
                        {hintOf(n.path) && <span>{hintOf(n.path)}</span>}
                      </a>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          <HomeScreen
            home={home} byPath={byPath} count={(p) => badges[p]?.count ?? 0} hintOf={hintOf} data={widgetData}
            editing={editing} onEdit={setEditing} onSave={saveHome} onMenu={setMenu} onRemove={removeFromHome}
            openFolder={openFolder} onFolder={setOpenFolder}
            onRename={(id, name) => saveHome(renameFolder(home, id, name))} onTakeOut={(id, path) => saveHome(moveOutOfFolder(home, id, path))}
          />
          {!editing && <p className="muted small">{home.items.length ? 'Halten öffnet das Menü. Vom Homescreen entfernen löscht nichts.' : 'Noch leer. Leg dir die Seiten und Widgets hierher, die du oft brauchst.'}</p>}
          {!editing && <button type="button" onClick={() => setEditing(true)}>Homescreen bearbeiten</button>}
        </>
      )}
      {pressMenu.element}
      {menu && <ContextMenu rect={menu.rect} {...menuFor(menu)} onClose={() => setMenu(null)} />}
      {pinning && (
        <Sheet title={`${label(pinning)} an die Leiste heften`} onClose={() => setPinning(null)}>
          <p className="muted">Welche Seite soll dafür weichen?</p>
          <ul className="list">
            {tabs.map((p, i) => (
              <li key={p}><button type="button" className="row-button" onClick={() => { setTab(i, pinning); setPinning(null); }}><NavIcon item={byPath(p) ?? { path: p, icon: '' }} size={22} /><span>{label(p)}</span></button></li>
            ))}
          </ul>
        </Sheet>
      )}
      {adding && (
        <AddSheet
          missing={library.filter((n) => !onHome.has(n.path) && n.path !== 'heute')}
          onWidget={(kind, size) => { saveHome(addHomeWidget(home, kind, size)); setAdding(false); }}
          onApp={(path) => { saveHome(addHomeApp(home, path)); toast.show(`${label(path)} hinzugefügt`); }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}

const WIDGET_TEXT: Record<HomeWidgetKind, string> = {
  jetzt: 'Was gerade ansteht',
  ringe: 'Deine Ringe von heute',
  budget: 'Was diesen Monat noch frei ist',
  termin: 'Der nächste Termin heute',
};

/** Blatt „Hinzufügen“: Widgets in ihren Größen und Seiten, die noch nicht auf dem Homescreen liegen */
function AddSheet({ missing, onWidget, onApp, onClose }: {
  missing: NavItem[];
  onWidget: (kind: HomeWidgetKind, size: HomeWidgetSize) => void;
  onApp: (path: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Auf den Homescreen" onClose={onClose}>
      {(Object.keys(HOME_WIDGETS) as HomeWidgetKind[]).map((k) => (
        <div key={k} className="field">
          <div><strong>{HOME_WIDGETS[k].label}</strong><span>{WIDGET_TEXT[k]}</span></div>
          <div className="row">
            {HOME_WIDGETS[k].sizes.map((s) => <button key={s} type="button" onClick={() => onWidget(k, s)}>{s === 's' ? 'Klein' : 'Breit'}</button>)}
          </div>
        </div>
      ))}
      {missing.map((n) => (
        <button key={n.path} type="button" className="row-button ruled" onClick={() => onApp(n.path)}>
          <NavIcon item={n} size={22} /><span className="grow">{n.label}</span><Plus size={20} className="chevron" />
        </button>
      ))}
    </Sheet>
  );
}

/** Anpassen: Tabs wählen, Seiten sortieren, umbenennen und ausblenden */
function EditAreas({ items, tabs, setTab, onDone }: { items: NavItem[]; tabs: string[]; setTab: (slot: number, path: string) => void; onDone: () => void }) {
  const { updateSettings } = useStore();
  return (
    <>
      <PageHeader title="Anpassen" subtitle="Was unten steht und wo deine Seiten liegen." actions={<button type="button" className="primary" onClick={onDone}>Fertig</button>} />
      <Panel title="Leiste unten">
        <div className="fields">
          {Array.from({ length: TAB_COUNT }, (_, i) => (
            <label key={i}>
              {`${i + 1}. Tab`}
              <select value={tabs[i]} onChange={(e) => setTab(i, e.target.value)}>
                {items.filter((x) => x.path !== 'einstellungen').map((x) => <option key={x.path} value={x.path}>{x.label}</option>)}
              </select>
            </label>
          ))}
        </div>
        <p className="muted small">Danach folgen immer Bereiche und Suche.</p>
      </Panel>
      <Panel title="Seiten">
        <NavEditor items={items} onChange={(sidebar) => updateSettings({ sidebar })} />
      </Panel>
    </>
  );
}
