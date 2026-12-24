import type { NavItem } from '../types';

/**
 * Bereiche als iPhone-Homescreen: eine frei belegbare Seite mit Widgets, App-Symbolen
 * und Ordnern. Alles, was nicht darauf liegt, findet sich in der Bereiche-Mediathek
 * (die Sidebar-Gruppen) – vom Homescreen entfernen heißt also nie löschen.
 */

export type HomeWidgetKind = 'jetzt' | 'ringe' | 'budget' | 'termin';
export type HomeWidgetSize = 's' | 'm';

export type HomeItem =
  | { id: string; kind: 'app'; path: string }
  | { id: string; kind: 'folder'; name: string; items: string[] }
  | { id: string; kind: 'widget'; widget: HomeWidgetKind; size: HomeWidgetSize };

export interface HomeLayout {
  items: HomeItem[];
}

/** Widgets zum Hinzufügen: Name und erlaubte Größen (klein = 2×2, mittel = 4×2) */
export const HOME_WIDGETS: Record<HomeWidgetKind, { label: string; sizes: HomeWidgetSize[] }> = {
  jetzt: { label: 'Jetzt dran', sizes: ['m', 's'] },
  ringe: { label: 'Ringe', sizes: ['s', 'm'] },
  budget: { label: 'Budget', sizes: ['s'] },
  termin: { label: 'Nächster Termin', sizes: ['s', 'm'] },
};

/** Höchstens so viele Seiten in einem Ordner (wie bei iOS: 3 × 3 je Ordnerseite, hier eine Seite mehr) */
export const FOLDER_MAX = 18;

/** Seiten, die nie aufs Raster kommen: die Bereiche selbst und „Heute“ (Tab) */
const NEVER = new Set(['bereiche']);

/** Erst-Belegung: Widgets oben, die meistgenutzten Seiten als Symbole, die übrigen Gruppen als Ordner */
const DEFAULT_APPS = ['finanzen', 'einkauf', 'training', 'lernen', 'notizen', 'fokus', 'wecker', 'essen', 'tagebuch', 'gewohnheiten', 'menschen', 'musik'];

let seq = 0;
/** Kurze Kennung, eindeutig genug innerhalb eines Layouts */
export function homeId(prefix: string): string {
  seq = (seq + 1) % 1e6;
  return `${prefix}-${Date.now().toString(36)}${seq.toString(36)}`;
}

export function defaultHome(nav: Pick<NavItem, 'path' | 'group' | 'hidden'>[]): HomeLayout {
  const known = new Set(nav.filter((n) => !n.hidden).map((n) => n.path));
  const items: HomeItem[] = [
    { id: 'w-jetzt', kind: 'widget', widget: 'jetzt', size: 'm' },
    { id: 'w-ringe', kind: 'widget', widget: 'ringe', size: 's' },
  ];
  const placed = new Set<string>(['heute', 'dashboard', 'einstellungen', 'kalender', 'aufgaben']);
  for (const path of DEFAULT_APPS) {
    if (!known.has(path)) continue;
    items.push({ id: `a-${path}`, kind: 'app', path });
    placed.add(path);
  }
  // Je Gruppe ein Ordner mit dem, was noch nicht als Symbol liegt
  const groups: string[] = [];
  for (const n of nav) if (n.group && !groups.includes(n.group)) groups.push(n.group);
  for (const g of groups) {
    const rest = nav.filter((n) => n.group === g && !n.hidden && !placed.has(n.path) && !NEVER.has(n.path)).map((n) => n.path);
    if (rest.length >= 2) items.push({ id: `f-${g.toLowerCase()}`, kind: 'folder', name: g, items: rest.slice(0, FOLDER_MAX) });
    else if (rest.length === 1) items.push({ id: `a-${rest[0]}`, kind: 'app', path: rest[0] });
    rest.forEach((p) => placed.add(p));
  }
  return { items };
}

const isWidget = (k: unknown): k is HomeWidgetKind => typeof k === 'string' && k in HOME_WIDGETS;

/**
 * Gespeichertes Layout prüfen: unbekannte und ausgeblendete Seiten raus, jede Seite
 * nur einmal, Ordner mit einer Seite werden zum Symbol, leere Ordner verschwinden.
 * Ohne gültiges Layout gilt die Erst-Belegung.
 */
export function normalizeHome(stored: unknown, nav: Pick<NavItem, 'path' | 'group' | 'hidden'>[]): HomeLayout {
  const raw = stored && typeof stored === 'object' && Array.isArray((stored as HomeLayout).items) ? (stored as HomeLayout).items : null;
  if (!raw) return defaultHome(nav);
  const known = new Set(nav.filter((n) => !n.hidden && !NEVER.has(n.path)).map((n) => n.path));
  const seen = new Set<string>();
  const ids = new Set<string>();
  const take = (p: unknown): p is string => typeof p === 'string' && known.has(p) && !seen.has(p) && (seen.add(p), true);
  const items: HomeItem[] = [];
  const unique = (id: unknown, prefix: string) => {
    let v = typeof id === 'string' && id ? id : homeId(prefix);
    while (ids.has(v)) v = homeId(prefix);
    ids.add(v);
    return v;
  };
  for (const it of raw as Partial<HomeItem & { items: unknown; name: unknown }>[]) {
    if (!it || typeof it !== 'object') continue;
    if (it.kind === 'app' && take((it as { path?: unknown }).path)) items.push({ id: unique(it.id, 'a'), kind: 'app', path: (it as { path: string }).path });
    else if (it.kind === 'widget' && isWidget((it as { widget?: unknown }).widget)) {
      const widget = (it as { widget: HomeWidgetKind }).widget;
      const size = HOME_WIDGETS[widget].sizes.includes((it as { size?: HomeWidgetSize }).size as HomeWidgetSize) ? (it as { size: HomeWidgetSize }).size : HOME_WIDGETS[widget].sizes[0];
      items.push({ id: unique(it.id, 'w'), kind: 'widget', widget, size });
    } else if (it.kind === 'folder' && Array.isArray(it.items)) {
      const inside = (it.items as unknown[]).filter(take).slice(0, FOLDER_MAX);
      if (inside.length >= 2) items.push({ id: unique(it.id, 'f'), kind: 'folder', name: typeof it.name === 'string' && it.name.trim() ? it.name.trim() : 'Ordner', items: inside });
      else if (inside.length === 1) items.push({ id: unique(undefined, 'a'), kind: 'app', path: inside[0] });
    }
  }
  return { items };
}

/** Alle Seiten, die auf dem Homescreen liegen (auch in Ordnern) */
export function pathsOnHome(layout: HomeLayout): Set<string> {
  const set = new Set<string>();
  for (const it of layout.items) {
    if (it.kind === 'app') set.add(it.path);
    if (it.kind === 'folder') it.items.forEach((p) => set.add(p));
  }
  return set;
}

/** Ordner mit nur noch einer Seite wird wieder zum Symbol, leerer Ordner verschwindet */
function tidy(items: HomeItem[]): HomeItem[] {
  return items.flatMap((it): HomeItem[] => {
    if (it.kind !== 'folder') return [it];
    if (it.items.length === 0) return [];
    if (it.items.length === 1) return [{ id: homeId('a'), kind: 'app', path: it.items[0] }];
    return [it];
  });
}

export function removeHomeItem(layout: HomeLayout, id: string): HomeLayout {
  return { items: layout.items.filter((i) => i.id !== id) };
}

/** Seite vom Homescreen nehmen – auch aus einem Ordner heraus */
export function removePath(layout: HomeLayout, path: string): HomeLayout {
  const items = layout.items
    .filter((i) => !(i.kind === 'app' && i.path === path))
    .map((i) => (i.kind === 'folder' && i.items.includes(path) ? { ...i, items: i.items.filter((p) => p !== path) } : i));
  return { items: tidy(items) };
}

/** Eintrag `id` vor oder hinter `target` schieben */
export function moveHomeItem(layout: HomeLayout, id: string, target: string, where: 'before' | 'after'): HomeLayout {
  if (id === target) return layout;
  const item = layout.items.find((i) => i.id === id);
  if (!item || !layout.items.some((i) => i.id === target)) return layout;
  const rest = layout.items.filter((i) => i.id !== id);
  const at = rest.findIndex((i) => i.id === target) + (where === 'after' ? 1 : 0);
  return { items: [...rest.slice(0, at), item, ...rest.slice(at)] };
}

/**
 * Symbol auf Symbol ziehen: legt einen Ordner an (Name = gemeinsame Gruppe, sonst „Ordner“)
 * oder legt es in den Ziel-Ordner. Widgets und Ordner lassen sich nicht hineinlegen.
 */
export function mergeHomeItems(layout: HomeLayout, dragId: string, targetId: string, groupOf: (path: string) => string): HomeLayout {
  const drag = layout.items.find((i) => i.id === dragId);
  const target = layout.items.find((i) => i.id === targetId);
  if (!drag || !target || drag.id === target.id || drag.kind !== 'app') return layout;
  if (target.kind === 'folder') {
    if (target.items.length >= FOLDER_MAX) return layout;
    return { items: layout.items.filter((i) => i.id !== dragId).map((i) => (i.id === targetId ? { ...target, items: [...target.items, drag.path] } : i)) };
  }
  if (target.kind !== 'app') return layout;
  const g1 = groupOf(target.path);
  const name = g1 && g1 === groupOf(drag.path) ? g1 : 'Ordner';
  const folder: HomeItem = { id: homeId('f'), kind: 'folder', name, items: [target.path, drag.path] };
  return { items: layout.items.filter((i) => i.id !== dragId).map((i) => (i.id === targetId ? folder : i)) };
}

/** Seite als Symbol ans Ende legen (liegt sie schon in einem Ordner, bleibt alles, wie es ist) */
export function addHomeApp(layout: HomeLayout, path: string): HomeLayout {
  if (pathsOnHome(layout).has(path)) return layout;
  return { items: [...layout.items, { id: homeId('a'), kind: 'app', path }] };
}

/** Widget nach oben legen, wie bei iOS */
export function addHomeWidget(layout: HomeLayout, widget: HomeWidgetKind, size: HomeWidgetSize): HomeLayout {
  return { items: [{ id: homeId('w'), kind: 'widget', widget, size }, ...layout.items] };
}

export function renameFolder(layout: HomeLayout, id: string, name: string): HomeLayout {
  const clean = name.trim() || 'Ordner';
  return { items: layout.items.map((i) => (i.id === id && i.kind === 'folder' ? { ...i, name: clean } : i)) };
}

/** Seite aus dem Ordner heraus aufs Raster legen (hinter den Ordner) */
export function moveOutOfFolder(layout: HomeLayout, folderId: string, path: string): HomeLayout {
  const at = layout.items.findIndex((i) => i.id === folderId);
  if (at < 0) return layout;
  const items = layout.items.map((i) => (i.id === folderId && i.kind === 'folder' ? { ...i, items: i.items.filter((p) => p !== path) } : i));
  items.splice(at + 1, 0, { id: homeId('a'), kind: 'app', path });
  return { items: tidy(items) };
}

/** Größe eines Widgets wechseln (klein ↔ mittel), sofern es beide kann */
export function resizeWidget(layout: HomeLayout, id: string): HomeLayout {
  return {
    items: layout.items.map((i) => {
      if (i.id !== id || i.kind !== 'widget') return i;
      const sizes = HOME_WIDGETS[i.widget].sizes;
      return sizes.length > 1 ? { ...i, size: sizes[(sizes.indexOf(i.size) + 1) % sizes.length] } : i;
    }),
  };
}

/** Seiten, die je nach Tageszeit vorgeschlagen werden */
const BY_TIME: { until: number; paths: string[] }[] = [
  { until: 11, paths: ['routinen', 'wecker', 'kalender', 'aufgaben', 'essen', 'training'] },
  { until: 14, paths: ['kurse', 'lernen', 'fokus', 'essen', 'aufgaben', 'einkauf'] },
  { until: 18, paths: ['lernen', 'fokus', 'training', 'einkauf', 'aufgaben', 'finanzen'] },
  { until: 24, paths: ['abend', 'tagebuch', 'schauen', 'lesen', 'wecker', 'essen'] },
];

/**
 * „Vorschläge“ in der Mediathek wie die Siri-Vorschläge: erst Seiten mit offenem Zähler,
 * dann was zur Tageszeit passt, dann zuletzt benutzte – höchstens `max`, ohne Doppelte.
 */
export function homeSuggestions(hour: number, badged: string[], recent: string[], allowed: (path: string) => boolean, max = 4): string[] {
  const out: string[] = [];
  const time = BY_TIME.find((b) => hour < b.until)?.paths ?? [];
  for (const p of [...badged, ...time, ...recent]) {
    if (out.length >= max) break;
    if (allowed(p) && !out.includes(p)) out.push(p);
  }
  return out;
}
