import { describe, expect, it } from 'vitest';
import { amount, dayLine, duration, habitsLine, inline, listing, tasksLine, word, type DayMoment } from './headline';
import type { PlanBlock } from './dayplan';

const block = (title: string, start: number, end: number, rest: Partial<PlanBlock> = {}): PlanBlock => ({
  key: title, kind: 'event', title, start, end, color: '#000', lane: 0, lanes: 1, ...rest,
});
const moment = (patch: Partial<DayMoment>): DayMoment => ({ at: 700, wake: 420, sleep: 1380, blocks: [], alarmIn: null, open: 0, closed: false, ...patch });

describe('Bausteine', () => {
  it('schreibt kleine Zahlen aus', () => {
    expect(word(3)).toBe('Drei');
    expect(word(24)).toBe('24');
    expect(amount(0, 'Notiz', 'Notizen')).toBe('Keine Notizen');
    expect(amount(1, 'Notiz', 'Notizen')).toBe('Eine Notiz');
    expect(amount(1, 'Kurs', 'Kurse', '')).toBe('Ein Kurs');
    expect(amount(5, 'Notiz', 'Notizen')).toBe('Fünf Notizen');
  });
  it('zählt Namen auf', () => {
    expect(listing([])).toBe('');
    expect(listing(['A'])).toBe('A');
    expect(listing(['A', 'B', 'C'])).toBe('A, B und C');
    expect(listing(['A', 'B', 'C', 'D', 'E'])).toBe('A, B und 3 weitere');
  });
  it('sagt Dauern in Worten', () => {
    expect(duration(1)).toBe('1 Minute');
    expect(duration(35)).toBe('35 Minuten');
    expect(duration(60)).toBe('1 Stunde');
    expect(duration(80)).toBe('1:20 Stunden');
  });
  it('macht Titel satztauglich', () => {
    expect(inline('✅ Wäsche waschen!')).toBe('Wäsche waschen');
    expect(inline('Ein sehr langer Titel, der im Satz viel zu viel Platz braucht', 30)).toBe('Ein sehr langer Titel, der im …');
  });
});

describe('Satz auf Heute', () => {
  const blocks = [block('Analysis I', 495, 585, { kind: 'lecture', detail: 'H 1' }), block('Übung Analysis I', 735, 825, { kind: 'lecture', detail: 'S 3' }), block('Ofengemüse', 1110, 1155, { kind: 'meal' })];
  it('nennt, was als Nächstes kommt', () => {
    expect(dayLine(moment({ blocks }))).toEqual(['Noch 35 Minuten.', 'Um 12:15 beginnt Übung Analysis I, S 3.']);
    expect(dayLine(moment({ blocks, at: 900 }))).toEqual(['Noch 3:30 Stunden.', 'Um 18:30 gibt es Ofengemüse.']);
  });
  it('nennt, was gerade läuft', () => {
    expect(dayLine(moment({ blocks, at: 500 }))).toEqual(['Analysis I.', 'Noch 1:25 Stunden, danach Übung Analysis I.']);
    expect(dayLine(moment({ blocks, at: 1120 }))).toEqual(['Ofengemüse.', 'Noch 35 Minuten, danach ist frei.']);
  });
  it('morgens, abends und nachts', () => {
    expect(dayLine(moment({ at: 380, blocks, alarmIn: 40 }))).toEqual(['Guten Morgen.', 'Dein Wecker klingelt in 40 Minuten.']);
    expect(dayLine(moment({ at: 1200, blocks }))).toEqual(['Geschafft.', 'Schließ den Tag noch kurz ab.']);
    expect(dayLine(moment({ at: 1200, blocks, closed: true, alarmIn: 660 }))).toEqual(['Der Tag ist abgeschlossen.', 'Dein Wecker klingelt in 11 Stunden.']);
    expect(dayLine(moment({ at: 1400, alarmIn: 460 }))).toEqual(['Gute Nacht.', 'Dein Wecker klingelt in 7:40 Stunden.']);
    expect(dayLine(moment({ at: 60 }))).toEqual(['Gute Nacht.', 'Für morgen ist kein Wecker gestellt.']);
  });
  it('ein leerer Tag', () => {
    expect(dayLine(moment({}))).toEqual(['Der Tag ist frei.', 'Heute steht nichts mehr an.']);
    expect(dayLine(moment({ open: 2 }))).toEqual(['Der Tag ist frei.', 'Zwei Aufgaben warten noch.']);
    expect(dayLine(moment({ at: 850, blocks: [block('Zahnarzt', 600, 660)], open: 1 }))).toEqual(['Ab jetzt ist frei.', 'Eine Aufgabe wartet noch.']);
  });
});

describe('Weitere Sätze', () => {
  it('Gewohnheiten', () => {
    expect(habitsLine(2, 4, 'Lesen')).toEqual(['Zwei von vier.', 'Als Nächstes: Lesen.']);
    expect(habitsLine(4, 4)).toEqual(['Alle vier geschafft.', 'Morgen geht es weiter.']);
    expect(habitsLine(0, 0)[0]).toBe('Noch keine Gewohnheit.');
  });
  it('Aufgaben', () => {
    expect(tasksLine(0, [])[0]).toBe('Alles erledigt.');
    expect(tasksLine(1, ['Wäsche'])).toEqual(['Eine offen.', 'Heute dran: Wäsche.']);
    expect(tasksLine(4, [])).toEqual(['Vier offen.', 'Für heute ist alles erledigt.']);
  });
});
