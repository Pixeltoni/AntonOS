import { describe, expect, it } from 'vitest';
import type { Habit } from '../types';
import { emptyData } from '../store';
import type { CalendarEntry } from './calendar';
import { defaultLock } from './lock';
import { habitYears, learnedDays, widgetBands, widgetJournal, widgetWater } from './widgetday';
import { resolveWidgetActions, widgetSnapshot, type WidgetAction } from './widgets';

const DAY = '2027-01-14'; // Donnerstag
const entry = (label: string, day: string, time: string, endTime: string): CalendarEntry => ({ key: label + day, start: day, end: day, time, endTime, label, kind: 'event' });
const lesen: Habit = { id: 'l', name: 'Lesen', icon: '' };

describe('Tagesband', () => {
  it('heute und morgen mit Blöcken und Fokus-Vorschlag', () => {
    const d = emptyData();
    d.tasks = [{ id: 't', title: 'Übungsblatt', courseId: null, kind: 'Aufgabe', status: 'offen', priority: 'mittel', due: DAY, estimate: 60 }];
    const [heute, morgen] = widgetBands(d, [entry('Mensa', DAY, '12:30', '13:15'), entry('Labor', '2027-01-15', '09:00', '11:00')], DAY, 11 * 60 + 40);
    expect(heute.blocks).toEqual([{ title: 'Mensa', start: 750, end: 795, kind: 'event' }]);
    // Bis 12:30 passt keine Stunde mehr
    expect(heute.focus).toEqual({ title: 'Übungsblatt', start: 795, end: 855 });
    expect(morgen.blocks.map((b) => b.title)).toEqual(['Labor']);
  });
});

describe('Jahr in Punkten', () => {
  it('365 Tage, heute zuletzt, vor dem ersten Eintrag leer', () => {
    const d = emptyData();
    d.habits = [lesen];
    d.habitLogs = [{ id: '1', habitId: 'l', date: '2027-01-11' }, { id: '2', habitId: 'l', date: DAY }];
    const [y] = habitYears(d, DAY);
    expect(y.days.length).toBe(365);
    expect(y.days.slice(-5)).toBe('-1001');
  });
});

describe('Wasser', () => {
  it('nimmt Ziel und Schritt der Wasser-Gewohnheit', () => {
    const d = emptyData();
    expect(widgetWater(d, DAY)).toMatchObject({ habitId: '', ml: 0, goal: 2000, step: 250 });
    d.habits = [{ id: 'w', name: 'Wasser', icon: '', target: 2.5, unit: 'l', steps: [0.2, 0.5] }];
    d.water = [{ id: 'x', date: DAY, ml: 1500 }];
    expect(widgetWater(d, DAY)).toEqual({ habitId: 'w', perUnit: 1000, ml: 1500, goal: 2500, step: 200 });
  });

  it('übernimmt Tipps ohne Gewohnheit: die letzte Menge zählt', () => {
    const tap = (amount: number, at: number): WidgetAction => ({ kind: 'water', id: 'wasser', done: false, day: DAY, amount, at });
    const d = emptyData();
    expect(resolveWidgetActions(d, [tap(500, 2), tap(250, 1)])).toEqual([{ op: 'add', collection: 'water', item: { date: DAY, ml: 500 } }]);
    d.water = [{ id: 'x', date: DAY, ml: 500 }];
    expect(resolveWidgetActions(d, [tap(500, 2)])).toEqual([]);
    expect(resolveWidgetActions(d, [tap(750, 3)])).toEqual([{ op: 'update', collection: 'water', id: 'x', patch: { ml: 750 } }]);
  });
});

describe('Tagebuch', () => {
  it('Satz von gestern und vor einem Jahr mit Wetter', () => {
    const d = emptyData();
    d.journal = [
      { id: 'a', date: '2027-01-13', text: 'Langer Lerntag.', photos: [], weather: { code: 73, max: 3, min: -1 }, starred: true },
      { id: 'b', date: '2026-01-14', text: 'Erster Schnee.', photos: [] },
    ];
    const j = widgetJournal(d, DAY);
    expect(j.days).toEqual([
      { date: '2027-01-13', text: 'Langer Lerntag.', facts: '3° Schnee', starred: true },
      { date: '2026-01-14', text: 'Erster Schnee.', facts: '', starred: false },
    ]);
  });

  it('gesperrt mit Face ID: keine Texte', () => {
    const d = emptyData();
    d.journal = [{ id: 'a', date: '2027-01-13', text: 'Geheim', photos: [] }];
    d.settings.lock = { ...defaultLock(), enabled: true };
    expect(widgetJournal(d, DAY)).toEqual({ locked: true, days: [] });
    const snap = widgetSnapshot(d, [], new Date(2027, 0, 14, 9));
    expect(snap.moneyLocked).toBe(true);
    expect(JSON.stringify(snap)).not.toContain('Geheim');
  });
});

describe('Countdown-Kette', () => {
  it('zählt Lerntage des Kurses, ohne Kurs alle Lerntage', () => {
    const s = (date: string, courseId: string | null) => ({ id: date + courseId, date, minutes: 30, courseId, distractions: 0 });
    const sessions = [s('2027-01-13', 'la'), s('2027-01-13', 'la'), s('2027-01-12', 'ana'), s('2026-10-01', 'la')];
    expect(learnedDays({ sessions }, 'la', DAY)).toEqual(['2027-01-13']);
    expect(learnedDays({ sessions }, null, DAY)).toEqual(['2027-01-12', '2027-01-13']);
  });
});
