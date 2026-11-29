import { describe, expect, it } from 'vitest';
import type { CustomWidget, Data, WidgetBlock } from '../types';
import { emptyData } from '../store';
import { widgetSnapshot } from './widgets';
import { countdownText, layoutRows, listLines, newWidget, resolveBlock, sourcesFor } from './baukasten';

let n = 0;
const newId = () => `b${++n}`;
const block = (patch: Partial<WidgetBlock>): WidgetBlock => ({ id: newId(), kind: 'zahl', source: 'aufgaben', label: '', ...patch });
const now = new Date(2026, 10, 29, 9, 0);

function dataWith(widget: Partial<CustomWidget>, patch: Partial<Data> = {}): Data {
  const d = { ...emptyData(), ...patch };
  return { ...d, settings: { ...d.settings, customWidgets: [{ ...newWidget(newId), ...widget }] } };
}

describe('Widget-Baukasten: Anordnung', () => {
  it('setzt zwei halbe Bausteine nebeneinander und breite allein', () => {
    const half = (id: string) => ({ id, wide: false });
    const wide = (id: string) => ({ id, wide: true });
    const { rows, hidden } = layoutRows([half('a'), half('b'), wide('c'), half('d')], 'gross');
    expect(rows.map((r) => r.map((b) => b.id))).toEqual([['a', 'b'], ['c'], ['d']]);
    expect(hidden).toBe(0);
    const small = layoutRows([wide('a'), half('b'), half('c'), half('d')], 'klein');
    expect(small.rows.map((r) => r.map((b) => b.id))).toEqual([['a'], ['b', 'c']]);
    expect(small.hidden).toBe(1);
  });

  it('kennt die Zahl der Listenzeilen', () => {
    expect(listLines('mittel', 1)).toBe(6);
    expect(listLines('mittel', 2)).toBe(2);
    expect(listLines('gross', 1)).toBe(8);
    expect(listLines('gross', 4)).toBe(3);
  });

  it('bietet je Baustein passende Quellen', () => {
    expect(sourcesFor('ring').some((s) => s.id === 'kcal')).toBe(true);
    expect(sourcesFor('knopf').some((s) => s.id === 'seite:essen')).toBe(true);
    expect(sourcesFor('text')).toEqual([]);
  });
});

describe('Widget-Baukasten: Werte', () => {
  it('rechnet Kennzahlen, Listen, Countdowns und Knöpfe aus', () => {
    const data = dataWith({}, {
      tasks: [
        { id: 't1', title: 'Blatt 3 abgeben', courseId: null, kind: 'Aufgabe', status: 'offen', priority: 'hoch', due: '2026-11-29' },
        { id: 't2', title: 'Mails', courseId: null, kind: 'Aufgabe', status: 'erledigt', priority: 'mittel', due: '2026-11-29', completedAt: '2026-11-29' },
      ] as Data['tasks'],
      foodLog: [{ id: 'f', date: '2026-11-29', slot: 'mittag', name: 'Pasta', amount: 1, unit: 'Portion', kcal: 640, protein: 22, carbs: 90, fat: 18 }],
      exams: [{ id: 'e', title: 'Analysis', courseId: null, date: '2026-12-11', time: '10:00', room: '', notes: '' } as unknown as Data['exams'][number]],
    });
    const base = widgetSnapshot(data, [], now);
    const tasks = resolveBlock(block({ kind: 'zahl', source: 'aufgaben' }), data, base, now);
    expect(tasks).toMatchObject({ text: '1', sub: 'offen', share: 0.5, url: 'antonos://open/aufgaben' });
    const kcal = resolveBlock(block({ kind: 'ring', source: 'kcal', label: 'Essen' }), data, base, now);
    expect(kcal).toMatchObject({ label: 'Essen', text: '640', sub: 'von 2.200 kcal' });
    expect(kcal.share).toBeCloseTo(640 / 2200, 2);
    const list = resolveBlock(block({ kind: 'liste', source: 'aufgaben' }), data, base, now);
    expect(list.items.map((i) => [i.text, i.done])).toEqual([['Blatt 3 abgeben', false], ['Mails', true]]);
    const exam = resolveBlock(block({ kind: 'countdown', source: 'pruefung' }), data, base, now);
    expect(exam).toMatchObject({ label: 'Analysis', text: '12 Tage', url: 'antonos://open/pruefungen' });
    expect(new Date(exam.at).getDate()).toBe(11);
    const none = resolveBlock(block({ kind: 'countdown', source: 'reise' }), data, base, now);
    expect(none).toMatchObject({ text: 'Nichts geplant', at: 0 });
    expect(resolveBlock(block({ kind: 'knopf', source: 'fokus' }), data, base, now)).toMatchObject({ text: 'Fokus starten', url: 'antonos://fokus-start', icon: 'timer' });
    expect(resolveBlock(block({ kind: 'knopf', source: 'seite:essen', label: 'Essen eintragen' }), data, base, now)).toMatchObject({ text: 'Essen eintragen', url: 'antonos://open/essen' });
    expect(resolveBlock(block({ kind: 'text', source: '', label: 'Dranbleiben.' }), data, base, now).text).toBe('Dranbleiben.');
  });

  it('legt die eigenen Widgets fertig angeordnet in den Stand', () => {
    const data = dataWith({ name: '  ', size: 'klein', blocks: [block({ kind: 'ring', source: 'ring1' }), block({ kind: 'zahl' }), block({ kind: 'liste', source: 'einkauf', wide: true }), block({ kind: 'text', label: 'weg', wide: true })] });
    const snap = widgetSnapshot(data, [], now);
    expect(snap.custom).toHaveLength(1);
    expect(snap.custom[0]).toMatchObject({ name: 'Mein Widget', size: 'klein', lines: 2 });
    expect(snap.custom[0].rows.map((r) => r.map((b) => b.kind))).toEqual([['ring', 'zahl'], ['liste']]);
    expect(widgetSnapshot(emptyData(), [], now).custom).toEqual([]);
  });

  it('zählt Countdowns lesbar', () => {
    const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).getTime();
    expect(countdownText(at(29, 9, 45), now)).toBe('45 Min.');
    expect(countdownText(at(29, 12, 30), now)).toBe('3 Std. 30 Min.');
    expect(countdownText(at(30, 22), now)).toBe('morgen');
    expect(countdownText(at(30, 7), now)).toBe('morgen');
    expect(countdownText(at(3 + 30, 0), now)).toBe('4 Tage');
    expect(countdownText(at(28, 9), now)).toBe('jetzt');
  });
});
