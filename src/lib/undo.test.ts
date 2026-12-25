import { describe, expect, it } from 'vitest';
import type { Data } from '../types';
import { emptyData } from '../store';
import { undoChange, without, withoutCourse } from './undo';

const data = (patch: Record<string, unknown>): Data => ({ ...emptyData(), ...patch }) as Data;

describe('Löschen mit Widerrufen', () => {
  it('holt den Eintrag an seine alte Stelle zurück und behält Neues', () => {
    const before = data({ tools: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
    const after = without(before, 'tools', 'b');
    expect(after.tools.map((x) => x.id)).toEqual(['a', 'c']);
    const now = { ...after, tools: [...after.tools, { id: 'neu' }] } as Data;
    expect(undoChange(before, after, now).tools.map((x) => x.id)).toEqual(['a', 'b', 'c', 'neu']);
  });

  it('bringt den Verlauf einer Gewohnheit mit zurück', () => {
    const before = data({ habits: [{ id: 'h' }], habitLogs: [{ id: 'l1', habitId: 'h', date: '2026-01-01' }, { id: 'l2', habitId: 'x', date: '2026-01-01' }] });
    const after = without(before, 'habits', 'h');
    expect(after.habitLogs.map((l) => l.id)).toEqual(['l2']);
    expect(undoChange(before, after, after).habitLogs.map((l) => l.id)).toEqual(['l1', 'l2']);
  });

  it('stellt gelöste Verknüpfungen wieder her, ohne spätere Änderungen zu verlieren', () => {
    const before = data({ projects: [{ id: 'p' }], tasks: [{ id: 't', title: 'Alt', projectId: 'p' }] });
    const after = without(before, 'projects', 'p');
    expect(after.tasks[0].projectId).toBeNull();
    const now = { ...after, tasks: [{ ...after.tasks[0], title: 'Neu' }] };
    expect(undoChange(before, after, now).tasks[0]).toMatchObject({ title: 'Neu', projectId: 'p' });
  });

  it('holt einen Kurs mit allem zurück', () => {
    const before = data({ courses: [{ id: 'k' }], cards: [{ id: 'c', courseId: 'k' }], sessions: [{ id: 's', courseId: 'k' }] });
    const after = withoutCourse(before, 'k');
    expect(after.cards).toEqual([]);
    const back = undoChange(before, after, after);
    expect([back.courses, back.cards, back.sessions]).toEqual([before.courses, before.cards, before.sessions]);
  });

  it('stellt Einstellungen einzeln wieder her', () => {
    const before = data({});
    before.settings = { ...before.settings, customWidgets: [{ id: 'w' }] as never };
    const after = { ...before, settings: { ...before.settings, customWidgets: [] } };
    const now = { ...after, settings: { ...after.settings, name: 'Neu' } };
    const back = undoChange(before, after, now).settings;
    expect(back.customWidgets).toEqual([{ id: 'w' }]);
    expect(back.name).toBe('Neu');
  });
});
