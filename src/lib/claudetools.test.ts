import { describe, expect, it } from 'vitest';
import { localNow, plusDays, runTool, ToolInputError, TOOLS, type ToolData } from './claudetools';

// 24.12.2026, 23:30 Uhr in Berlin (UTC+1) = 22:30 UTC
const NOW = new Date('2026-12-24T22:30:00Z');
let n = 0;
const id = () => `id${++n}`;

const base = (): ToolData => ({
  tasks: [{ id: 't1', title: 'Mathe-Blatt abgeben', courseId: null, kind: 'Aufgabe', status: 'offen', priority: 'mittel', due: '2026-12-27' }],
  habits: [
    { id: 'h1', name: 'Lesen', icon: 'x' },
    { id: 'h2', name: 'Wasser', icon: 'x', target: 2, unit: 'l', steps: [0.25, 0.5] },
  ],
  habitLogs: [],
  shopping: [{ id: 's1', name: 'Milch', amount: '', aisle: 'kuehl', done: false, added: '2026-12-20' }],
  courses: [{ id: 'c1', name: 'Analysis I', code: 'MA1', semester: '', lecturer: '', room: '', ects: 9, color: '' }],
  settings: { keep: true },
});

describe('Datum', () => {
  it('rechnet in Berliner Zeit', () => {
    expect(localNow(NOW)).toEqual({ day: '2026-12-24', time: '23:30' });
    expect(localNow(new Date('2026-12-24T23:30:00Z')).day).toBe('2026-12-25');
    expect(plusDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('runTool', () => {
  it('legt Aufgaben an und lässt den Rest stehen', () => {
    const r = runTool('aufgabe_anlegen', { titel: 'Übung rechnen', datum: '2026-12-25', uhrzeit: '9:05', erinnern: true, kurs: 'analysis' }, base(), NOW, id);
    const task = r.data!.tasks!.at(-1)!;
    expect(task).toMatchObject({ title: 'Übung rechnen', due: '2026-12-25', dueTime: '09:05', remind: true, courseId: 'c1', status: 'offen' });
    expect(r.data!.settings).toEqual({ keep: true });
    expect(r.text).toContain('morgen um 09:05');
  });

  it('prüft Eingaben', () => {
    expect(() => runTool('aufgabe_anlegen', {}, base(), NOW, id)).toThrow(ToolInputError);
    expect(() => runTool('termin_anlegen', { titel: 'X', datum: '2026-02-30' }, base(), NOW, id)).toThrow(/Datum/);
    expect(() => runTool('termin_anlegen', { titel: 'X', datum: '2026-12-30', beginn: '25:00' }, base(), NOW, id)).toThrow(/Uhrzeit/);
    expect(() => runTool('gibtsnicht', {}, base(), NOW, id)).toThrow(/Unbekannt/);
  });

  it('trägt Termine mit Standard-Ende ein', () => {
    const r = runTool('termin_anlegen', { titel: 'Zahnarzt', datum: '2026-12-28', beginn: '10:00', ort: 'Praxis' }, base(), NOW, id);
    expect(r.data!.events![0]).toMatchObject({ title: 'Zahnarzt', start: '2026-12-28', startTime: '10:00', endTime: '11:00', end: null, location: 'Praxis', repeat: null });
    const allDay = runTool('termin_anlegen', { titel: 'Urlaub', datum: '2026-12-28', bis_datum: '2026-12-30', ende: '12:00' }, base(), NOW, id);
    expect(allDay.data!.events![0]).toMatchObject({ startTime: '', endTime: '', end: '2026-12-30' });
  });

  it('setzt Artikel ohne Doppelte auf die Einkaufsliste', () => {
    const r = runTool('einkauf_hinzufuegen', { artikel: [{ name: 'Eier', menge: '6' }, { name: 'milch' }, { name: 'Eier' }] }, base(), NOW, id);
    expect(r.data!.shopping!.map((s) => s.name)).toEqual(['Milch', 'Eier']);
    expect(r.data!.shopping![1]).toMatchObject({ amount: '6', aisle: 'kuehl', added: '2026-12-24' });
    expect(r.text).toContain('Stand schon drauf: milch');
  });

  it('bucht Geld mit gültiger Kategorie', () => {
    const r = runTool('geld_eintragen', { art: 'ausgabe', betrag: '12,5', beschreibung: 'Mensa', kategorie: 'essen' }, base(), NOW, id);
    expect(r.data!.transactions![0]).toMatchObject({ type: 'Ausgabe', amount: 12.5, category: 'Essen', date: '2026-12-24', account: 'Girokonto' });
    const other = runTool('geld_eintragen', { art: 'einnahme', betrag: 50, beschreibung: 'Oma', kategorie: 'Geschenk' }, base(), NOW, id);
    expect(other.data!.transactions![0].category).toBe('Sonstiges');
  });

  it('hakt Gewohnheiten ab und zählt Mengen zusammen', () => {
    const once = runTool('gewohnheit_eintragen', { gewohnheit: 'lesen' }, base(), NOW, id);
    expect(once.data!.habitLogs).toEqual([{ id: expect.any(String), habitId: 'h1', date: '2026-12-24' }]);
    expect(runTool('gewohnheit_eintragen', { gewohnheit: 'Lesen' }, once.data!, NOW, id).data).toBeNull();
    const w1 = runTool('gewohnheit_eintragen', { gewohnheit: 'Wasser' }, base(), NOW, id);
    const w2 = runTool('gewohnheit_eintragen', { gewohnheit: 'Wasser', menge: 0.5 }, w1.data!, NOW, id);
    expect(w2.data!.habitLogs).toHaveLength(1);
    expect(w2.data!.habitLogs![0].amount).toBe(0.75);
    expect(() => runTool('gewohnheit_eintragen', { gewohnheit: 'Joggen' }, base(), NOW, id)).toThrow(/Vorhanden: Lesen, Wasser/);
  });

  it('hakt Aufgaben über den Titel ab', () => {
    const r = runTool('aufgabe_erledigen', { titel: 'mathe-blatt' }, base(), NOW, id);
    expect(r.data!.tasks![0]).toMatchObject({ status: 'erledigt', completedAt: '2026-12-24' });
    expect(() => runTool('aufgabe_erledigen', { titel: 'Physik' }, base(), NOW, id)).toThrow(ToolInputError);
  });

  it('liefert einen Überblick ohne zu schreiben', () => {
    const r = runTool('daywerk_ueberblick', {}, base(), NOW, id);
    expect(r.data).toBeNull();
    expect(r.text).toContain('Donnerstag, 2026-12-24');
    expect(r.text).toContain('Wasser (Ziel 2 l)');
    expect(r.text).toContain('Mathe-Blatt abgeben (Sonntag, 2026-12-27)');
  });

  it('beschreibt jedes Werkzeug mit Schema', () => {
    for (const t of TOOLS) expect(t.inputSchema.type).toBe('object');
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
  });
});
