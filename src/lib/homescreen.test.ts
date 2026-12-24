import { describe, expect, it } from 'vitest';
import { DEFAULT_SIDEBAR } from './layout';
import { addHomeApp, addHomeWidget, defaultHome, FOLDER_MAX, homeSuggestions, mergeHomeItems, moveHomeItem, moveOutOfFolder, normalizeHome, pathsOnHome, removePath, renameFolder, resizeWidget, type HomeLayout } from './homescreen';

const nav = DEFAULT_SIDEBAR;
const groupOf = (p: string) => nav.find((n) => n.path === p)?.group ?? '';
const app = (id: string, path: string) => ({ id, kind: 'app' as const, path });

describe('Homescreen-Belegung', () => {
  it('Erst-Belegung: Widgets oben, jede Seite höchstens einmal, Ordner je Gruppe', () => {
    const h = defaultHome(nav);
    expect(h.items[0]).toMatchObject({ kind: 'widget', widget: 'jetzt', size: 'm' });
    const all: string[] = [];
    for (const i of h.items) if (i.kind === 'app') all.push(i.path); else if (i.kind === 'folder') all.push(...i.items);
    expect(new Set(all).size).toBe(all.length);
    expect(h.items.some((i) => i.kind === 'folder' && i.name === 'Studium')).toBe(true);
    expect(all).not.toContain('bereiche');
  });
  it('ohne gespeichertes Layout gilt die Erst-Belegung', () => {
    expect(normalizeHome(undefined, nav)).toEqual(defaultHome(nav));
  });
  it('räumt auf: Unbekanntes, Doppeltes, Ausgeblendetes; Ordner mit einer Seite wird Symbol', () => {
    const hidden = nav.map((n) => (n.path === 'musik' ? { ...n, hidden: true } : n));
    const h = normalizeHome({ items: [
      app('a', 'finanzen'), app('a', 'finanzen'), app('b', 'gibtsnicht'), app('c', 'musik'),
      { id: 'f', kind: 'folder', name: '', items: ['noten', 'musik', 'finanzen'] },
      { id: 'w', kind: 'widget', widget: 'budget', size: 'm' }, { id: 'x', kind: 'widget', widget: 'quatsch', size: 's' },
    ] }, hidden);
    expect(h.items.map((i) => i.kind)).toEqual(['app', 'app', 'widget']);
    expect(h.items[1]).toMatchObject({ kind: 'app', path: 'noten' });
    expect(h.items[2]).toMatchObject({ widget: 'budget', size: 's' });
  });
});

describe('Homescreen bearbeiten', () => {
  const base: HomeLayout = { items: [app('a', 'kurse'), app('b', 'noten'), app('c', 'musik'), { id: 'f', kind: 'folder', name: 'Geld', items: ['finanzen', 'abos'] }] };
  it('Symbol auf Symbol: Ordner mit Gruppennamen, sonst „Ordner“', () => {
    const m = mergeHomeItems(base, 'b', 'a', groupOf);
    expect(m.items).toHaveLength(3);
    expect(m.items[0]).toMatchObject({ kind: 'folder', name: 'Studium', items: ['kurse', 'noten'] });
    expect(mergeHomeItems(base, 'c', 'a', groupOf).items[0]).toMatchObject({ name: 'Ordner' });
  });
  it('Symbol in vorhandenen Ordner, aber nicht über das Maximum', () => {
    expect(mergeHomeItems(base, 'c', 'f', groupOf).items.at(-1)).toMatchObject({ items: ['finanzen', 'abos', 'musik'] });
    const full: HomeLayout = { items: [app('a', 'kurse'), { id: 'f', kind: 'folder', name: 'X', items: Array.from({ length: FOLDER_MAX }, (_, i) => `p${i}`) }] };
    expect(mergeHomeItems(full, 'a', 'f', groupOf)).toBe(full);
  });
  it('verschieben, entfernen, aus dem Ordner holen', () => {
    expect(moveHomeItem(base, 'c', 'a', 'before').items.map((i) => i.id)).toEqual(['c', 'a', 'b', 'f']);
    expect(moveHomeItem(base, 'a', 'c', 'after').items.map((i) => i.id)).toEqual(['b', 'c', 'a', 'f']);
    const r = removePath(base, 'abos');
    expect(r.items.at(-1)).toMatchObject({ kind: 'app', path: 'finanzen' });
    const o = moveOutOfFolder(base, 'f', 'abos');
    expect(o.items.slice(-2)).toMatchObject([{ kind: 'app', path: 'finanzen' }, { kind: 'app', path: 'abos' }]);
  });
  it('hinzufügen, umbenennen, Größe wechseln', () => {
    expect(addHomeApp(base, 'abos')).toBe(base);
    expect(pathsOnHome(addHomeApp(base, 'lesen')).has('lesen')).toBe(true);
    const w = addHomeWidget(base, 'ringe', 's');
    expect(w.items[0]).toMatchObject({ kind: 'widget', widget: 'ringe' });
    expect(resizeWidget(w, w.items[0].id).items[0]).toMatchObject({ size: 'm' });
    expect(renameFolder(base, 'f', '  ').items[3]).toMatchObject({ name: 'Ordner' });
  });
});

describe('Vorschläge', () => {
  it('erst offene Zähler, dann Tageszeit, ohne Doppelte', () => {
    expect(homeSuggestions(8, ['lernen'], ['musik'], () => true)).toEqual(['lernen', 'routinen', 'wecker', 'kalender']);
    expect(homeSuggestions(22, [], ['musik'], (p) => p !== 'abend', 6)).toEqual(['tagebuch', 'schauen', 'lesen', 'wecker', 'essen', 'musik']);
  });
});
