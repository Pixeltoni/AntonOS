import { describe, expect, it } from 'vitest';
import type { NavItem, WidgetConfig } from '../types';
import { DEFAULT_DASHBOARD, DEFAULT_SIDEBAR, groupNav, mergeWithDefaults, migrateSidebar, moveItem, splitLeben, moveTo, normalizeWidgets, stackOrder } from './layout';
import { base64url, codeChallenge, parseBody, randomString } from './spotify';

describe('Dashboard-Layout', () => {
  it('nutzt ohne Anpassung den Standard', () => {
    expect(mergeWithDefaults(normalizeWidgets([]), DEFAULT_DASHBOARD, 'id')).toBe(DEFAULT_DASHBOARD);
  });

  it('behält die eigene Reihenfolge, entfernt Unbekanntes und ergänzt neue Widgets', () => {
    const stored = normalizeWidgets([
      { id: 'vision', size: 's', height: 'm', variant: 'kompakt', hidden: false },
      { id: 'gibtsnicht', size: 'm' },
      { id: 'clock', size: 'full', hidden: true },
      { id: 'clock', size: 's' },
    ]);
    const merged = mergeWithDefaults(stored, DEFAULT_DASHBOARD, 'id');
    const own = merged.filter((w) => w.id === 'vision' || w.id === 'clock');
    expect(own).toEqual([
      { id: 'vision', size: 's', height: 'm', variant: 'kompakt', hidden: false },
      { id: 'clock', size: 'full', height: 'auto', variant: 'standard', hidden: true },
    ]);
    // Neue Widgets stehen hinter ihrem Vorgänger aus dem Standard (Smart Stack hinter der Uhr)
    expect(merged[merged.findIndex((w) => w.id === 'clock') + 1].id).toBe('stack');
    expect(merged).toHaveLength(DEFAULT_DASHBOARD.length);
  });

  it('übernimmt Anpassungen aus dem alten Spalten-Format', () => {
    const old = [
      { id: 'tasks', area: 'mitte', hidden: false },
      { id: 'clock', area: 'links', hidden: true },
      { id: 'stats', area: 'oben', hidden: false },
    ] as unknown as WidgetConfig[];
    expect(normalizeWidgets(old)).toEqual([
      { id: 'stats', size: 'full', height: 'auto', variant: 'standard', hidden: false },
      { id: 'clock', size: 's', height: 'auto', variant: 'standard', hidden: true },
      { id: 'tasks', size: 'l', height: 'auto', variant: 'standard', hidden: false },
    ]);
  });
});

describe('Sidebar', () => {
  it('gruppiert aufeinanderfolgende Einträge', () => {
    const items: NavItem[] = [
      { path: 'a', label: 'A', icon: '', group: '', hidden: false },
      { path: 'b', label: 'B', icon: '', group: 'X', hidden: false },
      { path: 'c', label: 'C', icon: '', group: 'X', hidden: false },
      { path: 'd', label: 'D', icon: '', group: '', hidden: false },
    ];
    expect(groupNav(items).map((s) => [s.group, s.items.length])).toEqual([['', 1], ['X', 2], ['', 1]]);
  });

  it('verschiebt Einträge und bleibt an den Rändern stehen', () => {
    expect(moveItem([1, 2, 3], 2, -1)).toEqual([1, 3, 2]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });

  it('ergänzt neue Seiten bei alten Anpassungen', () => {
    const stored = DEFAULT_SIDEBAR.filter((i) => i.path !== 'musik').map((i) => ({ ...i, label: i.label.toUpperCase() }));
    const merged = mergeWithDefaults(stored, DEFAULT_SIDEBAR, 'path');
    expect(merged[0].label).toBe('HEUTE');
    expect(merged[1].label).toBe('ÜBERSICHT');
    // „Musik“ steht im Standard hinter „Fokus“ und kommt wieder dorthin
    const paths = merged.map((m) => m.path);
    expect(paths.indexOf('musik')).toBe(paths.indexOf('fokus') + 1);
  });

  it('fügt neue Seiten hinter ihrem Vorgänger ein, auch bei eigener Reihenfolge', () => {
    const own = ['einstellungen', 'finanzen', 'dashboard'].map((p) => DEFAULT_SIDEBAR.find((d) => d.path === p)!);
    const merged = mergeWithDefaults(own, DEFAULT_SIDEBAR, 'path').map((m) => m.path);
    expect(merged.indexOf('einkauf')).toBe(merged.indexOf('finanzen') + 1);
    // „Heute“ hat keinen Vorgänger und kommt ganz nach vorn
    expect(merged.slice(0, 4)).toEqual(['heute', 'einstellungen', 'finanzen', 'einkauf']);
    expect(merged).toHaveLength(DEFAULT_SIDEBAR.length);
  });

  it('hält Gruppen zusammen', () => {
    const own = ['dashboard', 'kalender', 'aufgaben', 'kurse', 'gewohnheiten', 'finanzen', 'einstellungen'].map((p) => DEFAULT_SIDEBAR.find((d) => d.path === p)!);
    const merged = mergeWithDefaults(own, DEFAULT_SIDEBAR, 'path', 'group');
    const groups = groupNav(merged).map((g) => g.group);
    // Jede Gruppe kommt genau einmal vor (leere Gruppe oben und unten ist erlaubt)
    const named = groups.filter(Boolean);
    expect(new Set(named).size).toBe(named.length);
    const paths = merged.map((m) => m.path);
    // Neue Einträge der Gruppe „Leben“ landen bei „Gewohnheiten“, nicht bei „Kurse“
    expect(paths.indexOf('projekte')).toBeGreaterThan(paths.indexOf('gewohnheiten'));
    expect(paths.indexOf('lernen')).toBe(paths.indexOf('kurse') + 1);
  });
});

describe('Spotify PKCE', () => {
  it('akzeptiert Text-Antworten auf Steuerbefehle ohne Fehler', () => {
    expect(parseBody('akDfO7_-Z1xyz')).toBeNull();
    expect(parseBody('')).toBeNull();
    expect(parseBody<{ a: number }>('{"a":1}')).toEqual({ a: 1 });
  });
  it('berechnet die Code-Challenge nach RFC 7636', async () => {
    expect(await codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
  it('kodiert URL-sicher ohne Füllzeichen', () => {
    expect(base64url(new Uint8Array([251, 255, 191]))).toBe('-_-_');
  });
  it('erzeugt zufällige Zeichenketten aus erlaubten Zeichen', () => {
    const s = randomString(64);
    expect(s).toMatch(/^[A-Za-z0-9\-._~]{64}$/);
    expect(randomString(64)).not.toBe(s);
  });
});

describe('Homescreen', () => {
  it('verschiebt per Ziehen', () => {
    expect(moveTo(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveTo(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    const same = ['a'];
    expect(moveTo(same, 0, 5)).toBe(same);
  });
  it('ordnet den Smart Stack nach Tageszeit', () => {
    expect(stackOrder(8)[0]).toBe('heute');
    expect(stackOrder(14)[0]).toBe('aufgaben');
    expect(stackOrder(20)[0]).toBe('ringe');
    expect(stackOrder(2)).toHaveLength(6);
  });
});

describe('Sidebar Life-Organizer', () => {
  it('stellt alte Anpassungen auf die neue Ordnung um', () => {
    const old = [
      { path: 'dashboard', label: 'Dashboard', icon: '🏠', group: '', hidden: false },
      { path: 'kurse', label: 'Meine Kurse', icon: '📚', group: 'Studium', hidden: false },
      { path: 'alben', label: 'Alben', icon: '🌈', group: 'Sammlungen', hidden: true },
      { path: 'musik', label: 'Musik', icon: '🎵', group: '', hidden: false },
    ];
    const m = migrateSidebar(old);
    expect(m.map((x) => x.path)).toEqual(DEFAULT_SIDEBAR.map((x) => x.path));
    const by = (p: string) => m.find((x) => x.path === p)!;
    expect(by('dashboard')).toMatchObject({ label: 'Übersicht', icon: '', group: 'Start' });
    expect(by('kurse')).toMatchObject({ label: 'Meine Kurse', icon: '', group: 'Studium' });
    expect(by('alben')).toMatchObject({ icon: '🌈', hidden: true, group: 'Freizeit' });
    expect(new Set(groupNav(m).map((g) => g.group)).size).toBe(groupNav(m).length);
  });

  it('teilt „Leben“ in Alltag, Gesundheit und Leben, selbst Verschobenes bleibt', () => {
    const n = (path: string, group: string): NavItem => ({ path, label: path, icon: '', group, hidden: false });
    const old = [n('heute', 'Start'), n('gewohnheiten', 'Leben'), n('ziele', 'Leben'), n('training', 'Leben'), n('wecker', 'Leben'), n('essen', 'Start'), n('finanzen', 'Geld')];
    const m = splitLeben(old);
    expect(m.map((x) => `${x.group}:${x.path}`)).toEqual(['Start:heute', 'Start:essen', 'Alltag:gewohnheiten', 'Alltag:wecker', 'Gesundheit:training', 'Leben:ziele', 'Geld:finanzen']);
    expect(new Set(groupNav(m).map((g) => g.group)).size).toBe(groupNav(m).length);
  });
});
