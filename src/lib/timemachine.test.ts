import { describe, expect, it } from 'vitest';
import type { Data, Note } from '../types';
import { emptyData } from '../store';
import { compareStates, dayTitle, historySlot, itemTitle, restoreItems } from './timemachine';

const note = (id: string, title: string): Note => ({ id, title, content: '', courseId: null, updated: '2026-11-29' } as Note);

describe('Zeitmaschine', () => {
  it('zeigt, was damals da war und heute fehlt oder anders ist', () => {
    const then: Data = { ...emptyData(), notes: [note('a', 'Lernzettel VL 3'), note('b', 'Einkauf'), note('c', 'Alt')] };
    const now: Data = { ...emptyData(), notes: [note('b', 'Einkauf'), note('c', 'Neu'), note('d', 'Heute')] };
    const diff = compareStates(then, now);
    expect(diff).toHaveLength(1);
    expect(diff[0]).toMatchObject({ collection: 'notes', label: 'Notizen', added: 1 });
    expect(diff[0].removed.map((x) => x.title)).toEqual(['Lernzettel VL 3']);
    expect(diff[0].changed.map((x) => x.title)).toEqual(['Alt']);
    expect(compareStates(now, now)).toEqual([]);
  });

  it('holt einzelne Einträge zurück', () => {
    const now: Data = { ...emptyData(), notes: [note('b', 'B'), note('c', 'Neu')] };
    const back = restoreItems(now, 'notes', [note('a', 'A') as never, note('c', 'Alt') as never]);
    expect(back.notes.map((n) => [n.id, n.title])).toEqual([['b', 'B'], ['c', 'Alt'], ['a', 'A']]);
    expect(restoreItems(now, 'notes', [])).toBe(now);
  });

  it('benennt Einträge und Tage', () => {
    expect(itemTitle({ title: ' Linsencurry ' })).toBe('Linsencurry');
    expect(itemTitle({ front: 'Was ist ein Eigenwert?' })).toBe('Was ist ein Eigenwert?');
    expect(itemTitle({ date: '2026-11-01' })).toBe('2026-11-01');
    expect(dayTitle('2026-11-28', '2026-11-29', '2026-11-28')).toBe('Gestern');
    expect(dayTitle('2026-10-03', '2026-11-29', '2026-11-28')).toBe('Samstag, 3. Oktober');
  });

  it('rechnet den Platz im Ring-Speicher wie die Datenbank', () => {
    expect(historySlot('2000-01-01')).toBe(0);
    expect(historySlot('2000-03-01')).toBe(0);
    expect(historySlot('2026-11-29')).toBe(historySlot('2027-01-28'));
    expect(historySlot('2026-11-29')).not.toBe(historySlot('2026-11-30'));
  });
});
