import { describe, expect, it } from 'vitest';
import { emptyData } from '../store';
import { searchHash, searchItems } from './systemsearch';

describe('iPhone-Suche', () => {
  it('nimmt Offenes und Kommendes, lässt Erledigtes und Vergangenes weg', () => {
    const d = emptyData();
    d.tasks = [
      { id: 't1', title: 'Hausarbeit abgeben', status: 'offen', due: '2026-12-28' } as never,
      { id: 't2', title: 'Alt', status: 'erledigt' } as never,
    ];
    d.exams = [
      { id: 'e1', title: 'Statistik', date: '2027-02-01', courseId: null } as never,
      { id: 'e2', title: 'Vorbei', date: '2026-01-01', courseId: null } as never,
    ];
    d.notes = [{ id: 'n/1', title: '', content: '# Einkauf\n- Milch **bio**', updated: '2026-12-01', courseId: null } as never];
    const items = searchItems(d, '2026-12-23');
    expect(items.map((i) => i.id)).toEqual(['aufgabe:t1', 'pruefung:e1', 'notiz:n/1']);
    const note = items[2];
    expect(note.title).toBe('Einkauf Milch bio');
    expect(note.link).toBe('#/notizen/n1');
    expect(items[0].detail).toContain('fällig');
  });

  it('Fingerabdruck ändert sich nur bei Änderungen', () => {
    const d = emptyData();
    d.tasks = [{ id: 't1', title: 'A', status: 'offen' } as never];
    const a = searchHash(searchItems(d, '2026-12-23'));
    expect(searchHash(searchItems(d, '2026-12-23'))).toBe(a);
    d.tasks[0].title = 'B';
    expect(searchHash(searchItems(d, '2026-12-23'))).not.toBe(a);
  });
});
