import { describe, expect, it } from 'vitest';
import { cardKey, checkMaterial, examScore, formatGrade, freshCards, grade, parseCards, parseExam, slideError, summaryNote } from './slidecards';

const file = (name: string, type: string, size = 1000) => ({ name, type, size });

describe('checkMaterial', () => {
  it('nimmt ein PDF oder Fotos', () => {
    expect(checkMaterial([file('VL7.pdf', 'application/pdf')]).pdf?.name).toBe('VL7.pdf');
    const photos = checkMaterial([file('a.jpg', 'image/jpeg'), file('b.png', 'image/png')]);
    expect(photos.images).toHaveLength(2);
    expect(photos.error).toBeUndefined();
  });

  it('lehnt zu viel oder Falsches ab', () => {
    expect(checkMaterial([]).error).toMatch(/Wähle/);
    expect(checkMaterial([file('a.pdf', 'application/pdf'), file('b.pdf', '')]).error).toMatch(/nur ein PDF/);
    expect(checkMaterial([file('dick.pdf', 'application/pdf', 25 * 1024 * 1024)]).error).toMatch(/20 MB/);
    expect(checkMaterial(Array.from({ length: 21 }, (_, i) => file(`${i}.jpg`, 'image/jpeg'))).error).toMatch(/20 Fotos/);
    expect(checkMaterial([file('notizen.docx', 'application/msword')]).error).toMatch(/weder/);
  });

  it('lässt Unpassendes weg und sagt es', () => {
    const r = checkMaterial([file('a.pdf', 'application/pdf'), file('x.zip', 'application/zip')]);
    expect(r.pdf?.name).toBe('a.pdf');
    expect(r.error).toMatch(/1 Datei passt nicht/);
  });
});

describe('Antwort lesen', () => {
  it('räumt Karten und Zusammenfassung auf', () => {
    const r = parseCards({ titel: ' VL 7 ', zusammenfassung: ['a', '', 3], karten: [{ frage: 'Was ist f?', antwort: 'Eine Abbildung' }, { frage: '', antwort: 'x' }, null] });
    expect(r).toEqual({ titel: 'VL 7', zusammenfassung: ['a'], karten: [{ frage: 'Was ist f?', antwort: 'Eine Abbildung' }] });
    expect(parseCards({ fehler: 'zeit' })).toBeNull();
  });

  it('begrenzt Zeit und Punkte der Klausur', () => {
    const e = parseExam({ minuten: 5000, aufgaben: [{ aufgabe: 'Zeige …', loesung: 'Weil …', punkte: 0 }, { aufgabe: '', loesung: 'x', punkte: 3 }] });
    expect(e).toEqual({ minuten: 240, aufgaben: [{ aufgabe: 'Zeige …', loesung: 'Weil …', punkte: 1 }] });
    expect(parseExam({ aufgaben: [] })?.minuten).toBe(60);
  });
});

describe('freshCards', () => {
  it('überspringt Karten, die es schon gibt, auch mit anderer Schreibweise', () => {
    expect(cardKey('Was ist  ein Körper?')).toBe(cardKey('was ist ein korper'));
    const cards = [
      { frage: 'Was ist ein Körper?', antwort: '…' },
      { frage: 'Was ist ein Ring?', antwort: '…' },
      { frage: 'Was ist ein Ring', antwort: 'doppelt' },
    ];
    expect(freshCards(cards, ['was ist ein korper']).map((c) => c.frage)).toEqual(['Was ist ein Ring?']);
  });
});

describe('Probeklausur', () => {
  const exam = { minuten: 60, aufgaben: [{ aufgabe: 'A', loesung: 'a', punkte: 10 }, { aufgabe: 'B', loesung: 'b', punkte: 6 }, { aufgabe: 'C', loesung: 'c', punkte: 4 }] };

  it('zählt Punkte nach eigener Bewertung', () => {
    expect(examScore(exam, ['richtig', 'halb', undefined])).toEqual({ points: 13, max: 20, share: 0.65 });
  });

  it('rechnet die Note nach Uni-Skala', () => {
    expect(grade(0.49)).toBe(5);
    expect(grade(0.5)).toBe(4);
    expect(grade(0.6)).toBe(3.3);
    expect(grade(0.65)).toBe(3);
    expect(grade(0.94)).toBe(1.3);
    expect(grade(1)).toBe(1);
    expect(formatGrade(grade(0.72))).toBe('2,7');
    expect(formatGrade(grade(0.75))).toBe('2,3');
  });

  it('legt Zusammenfassung und Klausur als Notiz an', () => {
    const note = summaryNote({ titel: 'VL 7', zusammenfassung: ['Stetig heißt …'], karten: [] }, exam, 'Folien');
    expect(note.title).toBe('VL 7');
    expect(note.content).toContain('## Zusammenfassung\n- Stetig heißt …');
    expect(note.content).toContain('## Probeklausur · 60 Min. · 20 Punkte\n1. A (10 P.)');
    expect(note.content).toContain('## Musterlösungen\n1. a');
    expect(summaryNote(null, null, 'Folien').title).toBe('Folien');
  });
});

it('übersetzt Fehler der Funktion', () => {
  expect(slideError('schluessel_fehlt')).toMatch(/ANTHROPIC_API_KEY/);
  expect(slideError(undefined, 404)).toMatch(/noch nicht veröffentlicht/);
  expect(slideError(undefined, 504)).toMatch(/zu lange/);
});
