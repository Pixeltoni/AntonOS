import { describe, expect, it } from 'vitest';
import { entryShareText, itemShareText, taskShareText } from './share';

describe('Teilen als Text', () => {
  it('schreibt Aufgaben mit Frist, Notiz und Schritten', () => {
    expect(taskShareText({ title: 'Blatt 4', due: '2026-11-02', dueTime: '10:00', note: ' Seite 12 ', subtasks: [{ id: 'a', title: 'Lesen', done: true }, { id: 'b', title: 'Rechnen', done: false }] }))
      .toBe('Blatt 4\nBis Mo., 2. November 2026, 10:00 Uhr\nSeite 12\n✓ Lesen\n○ Rechnen');
    expect(taskShareText({ title: 'Nur Titel', due: null, note: '', subtasks: [] })).toBe('Nur Titel');
  });
  it('nimmt bei Serien den angetippten Tag', () => {
    const e = { label: 'Chor', start: '2026-10-05', end: '2026-10-05', time: '19:00', endTime: '20:30', location: 'Aula', note: '' };
    expect(entryShareText(e, '2026-11-02')).toBe('Chor\nMo., 2. November 2026, 19:00 bis 20:30 Uhr\nOrt: Aula');
    expect(entryShareText({ ...e, end: '2026-10-07', time: '', endTime: '' })).toContain('5. Oktober 2026 bis Mi., 7. Oktober 2026');
  });
  it('nennt beim Einkauf die Menge', () => {
    expect(itemShareText({ name: 'Milch', amount: '2 l' })).toBe('2 l Milch');
    expect(itemShareText({ name: 'Brot', amount: '' })).toBe('Brot');
  });
});
