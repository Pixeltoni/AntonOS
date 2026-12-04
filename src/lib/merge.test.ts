import { describe, expect, it } from 'vitest';
import type { Data, Note } from '../types';
import { emptyData } from '../store';
import { combineDailyLogs, mergeData, same } from './merge';

const note = (id: string, title: string, extra: Partial<Note> = {}): Note => ({ id, title, content: '', courseId: null, updated: '2026-11-29', ...extra } as Note);
const withNotes = (notes: Note[], patch: Partial<Data> = {}): Data => ({ ...emptyData(), notes, ...patch });

describe('Sync 2.0: Zusammenführen', () => {
  it('vergleicht Inhalte unabhängig von der Reihenfolge der Schlüssel', () => {
    expect(same({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(same({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(same([1, 2], [2, 1])).toBe(false);
  });

  it('übernimmt Änderungen beider Geräte an verschiedenen Einträgen', () => {
    const base = withNotes([note('a', 'Alt A'), note('b', 'Alt B')]);
    const local = withNotes([note('a', 'Neu A (iPhone)'), note('b', 'Alt B')]);
    const remote = withNotes([note('a', 'Alt A'), note('b', 'Neu B (PC)')]);
    const { data, stats } = mergeData(base, local, remote);
    expect(data.notes.map((n) => n.title)).toEqual(['Neu A (iPhone)', 'Neu B (PC)']);
    expect(stats).toEqual({ fromRemote: 1, conflicts: 0 });
  });

  it('führt denselben Eintrag Feld für Feld zusammen; beim gleichen Feld gewinnt dieses Gerät', () => {
    const base = withNotes([note('a', 'Titel', { content: 'Text', color: '' })]);
    const local = withNotes([note('a', 'Titel neu', { content: 'Text', color: '' })]);
    const remote = withNotes([note('a', 'Titel', { content: 'Text', color: 'blau' })]);
    const merged = mergeData(base, local, remote);
    expect(merged.data.notes[0]).toMatchObject({ title: 'Titel neu', color: 'blau' });
    expect(merged.stats.conflicts).toBe(0);
    const both = mergeData(base, local, withNotes([note('a', 'Titel PC')]));
    expect(both.data.notes[0].title).toBe('Titel neu');
    expect(both.stats.conflicts).toBe(1);
  });

  it('löscht nur Unverändertes und nimmt neue Einträge beider Seiten mit', () => {
    const base = withNotes([note('a', 'A'), note('b', 'B'), note('c', 'C')]);
    // iPhone: a gelöscht, c geändert, x neu (hinter b)
    const local = withNotes([note('b', 'B'), note('x', 'X'), note('c', 'C2')]);
    // PC: b gelöscht, c gelöscht, y neu
    const remote = withNotes([note('a', 'A'), note('y', 'Y')]);
    const { data } = mergeData(base, local, remote);
    // a: hier gelöscht, in der Cloud unverändert → weg; b: in der Cloud gelöscht, hier unverändert → weg;
    // c: in der Cloud gelöscht, hier bearbeitet → bleibt; x und y neu
    expect(data.notes.map((n) => n.id).sort()).toEqual(['c', 'x', 'y']);
  });

  it('sortiert Neues an seiner Stelle ein', () => {
    const base = withNotes([note('a', 'A'), note('b', 'B')]);
    const local = withNotes([note('a', 'A'), note('n', 'Neu'), note('b', 'B')]);
    const remote = withNotes([note('a', 'A'), note('b', 'B'), note('r', 'R')]);
    expect(mergeData(base, local, remote).data.notes.map((n) => n.id)).toEqual(['a', 'n', 'b', 'r']);
  });

  it('behandelt Einstellungen pro Schlüssel', () => {
    const b = emptyData();
    const local = { ...b, settings: { ...b.settings, name: 'Anton' } };
    const remote = { ...b, settings: { ...b.settings, spotifyUrl: 'x', places: [{ id: 'p', name: 'Uni', lat: 1, lon: 2, radius: 100, kind: 'ort' as const }] } };
    const { data } = mergeData(b, local, remote);
    expect(data.settings.name).toBe('Anton');
    expect(data.settings.spotifyUrl).toBe('x');
    expect(data.settings.places).toHaveLength(1);
  });

  it('vereinigt ohne gemeinsamen Stand, ohne etwas zu verlieren', () => {
    const local = withNotes([note('a', 'A hier'), note('l', 'Nur hier')]);
    const remote = withNotes([note('a', 'A dort'), note('r', 'Nur dort')]);
    const { data, stats } = mergeData(null, local, remote);
    expect(data.notes.map((n) => [n.id, n.title])).toEqual([['a', 'A hier'], ['l', 'Nur hier'], ['r', 'Nur dort']]);
    expect(stats.conflicts).toBe(1);
  });

  it('nimmt die höhere Datenformat-Version', () => {
    const { data } = mergeData(null, { ...emptyData(), schemaVersion: 16 }, { ...emptyData(), schemaVersion: 17 });
    expect(data.schemaVersion).toBe(17);
  });
});

describe('combineDailyLogs', () => {
  it('legt doppelte Gewohnheits-Einträge eines Tages zusammen und addiert Mengen', () => {
    const data = {
      habitLogs: [
        { id: 'a', habitId: 'w', date: '2026-12-04', amount: 0.5 },
        { id: 'x', habitId: 'm', date: '2026-12-04' },
        { id: 'b', habitId: 'w', date: '2026-12-04', amount: 0.25 },
        { id: 'y', habitId: 'm', date: '2026-12-04' },
        { id: 'c', habitId: 'w', date: '2026-12-05', amount: 1 },
      ],
      water: [
        { id: 'w1', date: '2026-12-04', ml: 250 },
        { id: 'w2', date: '2026-12-04', ml: 500 },
      ],
    };
    const out = combineDailyLogs(data);
    expect(out.habitLogs).toEqual([
      { id: 'a', habitId: 'w', date: '2026-12-04', amount: 0.75 },
      { id: 'x', habitId: 'm', date: '2026-12-04' },
      { id: 'c', habitId: 'w', date: '2026-12-05', amount: 1 },
    ]);
    expect(out.water).toEqual([{ id: 'w1', date: '2026-12-04', ml: 750 }]);
  });

  it('lässt saubere Daten unverändert (gleiches Objekt)', () => {
    const data = { habitLogs: [{ id: 'a', habitId: 'w', date: '2026-12-04' }], water: [] };
    expect(combineDailyLogs(data)).toBe(data);
  });

  it('nach dem Zusammenführen zweier Geräte bleibt pro Tag ein Eintrag', () => {
    const base = { ...emptyForMerge(), habitLogs: [] };
    const local = { ...base, habitLogs: [{ id: 'a', habitId: 'w', date: '2026-12-04', amount: 0.5 }] };
    const remote = { ...base, habitLogs: [{ id: 'b', habitId: 'w', date: '2026-12-04', amount: 0.5 }] };
    const merged = combineDailyLogs(mergeData(base as never, local as never, remote as never).data);
    expect(merged.habitLogs).toHaveLength(1);
    expect(merged.habitLogs[0].amount).toBe(1);
  });
});

function emptyForMerge() {
  return { settings: {} };
}
