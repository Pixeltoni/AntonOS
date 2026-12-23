import { describe, expect, it } from 'vitest';
import { dumpRequest, mergeHabitIntents, parseDump } from './braindump';

const ctx = {
  habits: [{ id: 'h1', name: 'Wasser trinken', target: 2, unit: 'l' }, { id: 'h2', name: 'Meditieren' }],
  courses: [{ id: 'c1', name: 'Analysis II', code: 'ANA2' }],
};
const base = { titel: '', datum: '', uhrzeit: '', ende: '', ort: '', betrag: 0, kategorie: '', artikel: [], kurs: '', gewohnheit: '', menge: 0, wichtig: false, abends: false, text: '' };

describe('Gedanken-Dump', () => {
  it('baut die Anfrage mit Datum und Wochentag', () => {
    const r = dumpRequest('  Milch kaufen ', new Date(2026, 11, 23, 20, 5), ctx);
    expect(r).toMatchObject({ text: 'Milch kaufen', heute: '2026-12-23', wochentag: 'Mittwoch', uhrzeit: '20:05', kurse: ['Analysis II'], gewohnheiten: ['Wasser trinken', 'Meditieren'] });
  });

  it('übersetzt alle Arten in Einträge der Assistentin', () => {
    const intents = parseDump({
      eintraege: [
        { ...base, art: 'aufgabe', titel: 'Mathe-Blatt abgeben', datum: '2026-12-24', kurs: 'analysis', wichtig: true },
        { ...base, art: 'erinnerung', titel: 'Oma anrufen', datum: '2026-12-24', uhrzeit: '18:00' },
        { ...base, art: 'termin', titel: 'Kino mit Lea', datum: '2026-12-26', uhrzeit: '20:00', ende: '19:00', ort: 'Cinemaxx' },
        { ...base, art: 'einkauf', artikel: [{ name: 'Milch', menge: '' }, { name: 'Eier', menge: '6' }] },
        { ...base, art: 'ausgabe', titel: 'Mensa', betrag: 12, kategorie: 'essen', datum: '2026-12-22' },
        { ...base, art: 'gewohnheit', gewohnheit: 'Wasser', menge: 0.5 },
        { ...base, art: 'notiz', text: 'Idee: Hausarbeit über Reihen' },
      ],
    }, ctx, '2026-12-23');
    expect(intents).toEqual([
      { kind: 'task', title: 'Mathe-Blatt abgeben', due: '2026-12-24', dueTime: '', priority: 'hoch', courseId: 'c1', evening: false, someday: false, remind: false },
      { kind: 'task', title: 'Oma anrufen', due: '2026-12-24', dueTime: '18:00', priority: null, courseId: null, evening: false, someday: false, remind: true },
      { kind: 'event', event: { title: 'Kino mit Lea', start: '2026-12-26', end: null, startTime: '20:00', endTime: '', priority: null, repeat: null, location: 'Cinemaxx' } },
      { kind: 'shopping', items: [{ name: 'Milch', amount: '' }, { name: 'Eier', amount: '6' }] },
      { kind: 'expense', type: 'Ausgabe', amount: 12, description: 'Mensa', category: 'Essen', date: '2026-12-22' },
      { kind: 'habit', habitId: 'h1', amount: 0.5, date: '2026-12-23' },
      { kind: 'note', title: 'Idee: Hausarbeit über Reihen', content: 'Idee: Hausarbeit über Reihen' },
    ]);
  });

  it('verwirft Unbrauchbares und rettet Termine ohne Tag als Aufgabe', () => {
    const intents = parseDump({
      eintraege: [
        { ...base, art: 'quatsch', titel: 'x' },
        { ...base, art: 'ausgabe', titel: 'Nichts', betrag: 0 },
        { ...base, art: 'gewohnheit', gewohnheit: 'Joggen' },
        { ...base, art: 'termin', titel: 'Zahnarzt', datum: 'irgendwann' },
        { ...base, art: 'ausgabe', titel: 'Pizza', betrag: 9.5, datum: '2027-01-10' },
      ],
    }, ctx, '2026-12-23');
    expect(intents).toEqual([
      { kind: 'task', title: 'Zahnarzt', due: null, dueTime: '', priority: null, courseId: null, evening: false, someday: false, remind: false },
      { kind: 'expense', type: 'Ausgabe', amount: 9.5, description: 'Pizza', category: 'Sonstiges', date: '2026-12-23' },
    ]);
    expect(parseDump(null, ctx, '2026-12-23')).toEqual([]);
  });
});

describe('Gewohnheiten zusammenfassen', () => {
  it('addiert Mengen für dieselbe Gewohnheit am selben Tag', () => {
    const out = mergeHabitIntents([
      { kind: 'habit', habitId: 'w', amount: 0.5, date: '2026-12-23' },
      { kind: 'note', title: 'x', content: 'x' } as never,
      { kind: 'habit', habitId: 'w', amount: 0.25, date: '2026-12-23' },
      { kind: 'habit', habitId: 'w', amount: 1, date: '2026-12-22' },
      { kind: 'habit', habitId: 'm', amount: null, date: '2026-12-23' },
      { kind: 'habit', habitId: 'm', amount: null, date: '2026-12-23' },
    ]);
    expect(out).toHaveLength(4);
    expect(out[0]).toMatchObject({ habitId: 'w', amount: 0.75 });
    expect(out[3]).toMatchObject({ habitId: 'm', amount: null });
  });
});
