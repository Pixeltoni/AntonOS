import { describe, expect, it } from 'vitest';
import type { Card, Course, CourseSlot, Exam } from '../types';
import { cardsLine, cardStage, courseLine, coursesLine, examMarks, examsLine, intervalLabel, nextSlot, weekLines } from './studium';

const slot = (p: Partial<CourseSlot>): CourseSlot => ({ id: Math.random().toString(), day: 1, start: '10:15', end: '11:45', room: 'H 1', kind: 'Vorlesung', every: 1, ...p });
const course = (p: Partial<Course>): Course => ({ id: 'a', name: 'Analysis I', code: '', semester: '', lecturer: '', room: '', ects: 9, color: '#000', ...p });
const exam = (p: Partial<Exam>): Exam => ({ id: Math.random().toString(), title: 'Klausur Analysis I', courseId: 'a', date: '2026-10-20', time: '10:00', location: '', ...p });
const card = (p: Partial<Card>): Card => ({ id: Math.random().toString(), courseId: 'a', front: '', back: '', interval: 3, ease: 2.5, reps: 1, lapses: 0, due: '2026-10-07', ...p });
const semester = { start: '2026-10-01', end: '2027-02-05' };
// Mittwoch
const day = '2026-10-07';

describe('Kurse', () => {
  const ana = course({ slots: [slot({ day: 3 }), slot({ day: 1, start: '08:15', end: '09:45', kind: 'Übung', room: '' })] });

  it('findet die nächste Kurszeit, auch wenn die von heute schon vorbei ist', () => {
    expect(nextSlot([ana], semester, day, '09:00')).toMatchObject({ day, slot: { start: '10:15' } });
    expect(nextSlot([ana], semester, day, '11:00')).toMatchObject({ day });
    expect(nextSlot([ana], semester, day, '11:45')).toMatchObject({ day: '2026-10-12', slot: { start: '08:15' } });
    expect(nextSlot([course({})], semester, day, '09:00')).toBeNull();
    expect(nextSlot([ana], semester, '2027-02-06', '09:00')).toBeNull();
  });
  it('sagt, was als Nächstes kommt', () => {
    expect(coursesLine([ana, course({ id: 'b' })], nextSlot([ana], semester, day, '09:00'), day)).toEqual(['Zwei Kurse.', 'Als Nächstes Analysis I, heute um 10:15, H 1.']);
    expect(coursesLine([ana], null, day)).toEqual(['Ein Kurs.', 'Zusammen sind das 9 ECTS.']);
    expect(courseLine(ana, [], nextSlot([ana], semester, day, '12:00'), day)).toEqual(['Analysis I.', 'Am Montag um 08:15 ist Übung.']);
    expect(courseLine(ana, [exam({})], null, day)).toEqual(['Analysis I.', 'Klausur Analysis I ist in 13 Tagen um 10:00.']);
    expect(courseLine(course({ lecturer: 'Prof. Weber' }), [], null, day)).toEqual(['Analysis I.', 'Bei Prof. Weber.']);
  });
  it('legt den Stundenplan auf Linien', () => {
    const w = weekLines([ana, course({ id: 'b', slots: [slot({ day: 3, start: '11:00', end: '12:00' }), slot({ day: 3, start: '14:00', end: '16:00' })] })])!;
    expect([w.from, w.to, w.days.length]).toEqual([8, 16, 5]);
    expect(w.days[2].map((s) => s.lane)).toEqual([0, 1, 0]);
    expect(w.days[2][2]).toMatchObject({ left: 75, width: 25, room: 25 });
    expect(w.days[2][0].left + w.days[2][0].room).toBe(75);
    expect(weekLines([course({})])).toBeNull();
    expect(weekLines([course({ slots: [slot({ day: 6 })] })])!.days.length).toBe(7);
  });
});

describe('Prüfungen', () => {
  it('zählt die Tage bis zur nächsten', () => {
    expect(examsLine([exam({}), exam({ date: '2026-10-01' })], day)).toEqual(['Noch 13 Tage.', 'Dann ist Klausur Analysis I, am 20. Oktober um 10:00.']);
    expect(examsLine([exam({ date: '2026-10-09', time: '' })], day)).toEqual(['Noch zwei Tage.', 'Dann ist Klausur Analysis I, am Freitag.']);
    expect(examsLine([exam({ date: '2026-10-08', location: 'H 1' })], day)).toEqual(['Morgen ist Klausur Analysis I.', 'Um 10:00 in H 1.']);
    expect(examsLine([exam({ date: day, location: 'Im Audimax', time: '' })], day)).toEqual(['Heute ist Klausur Analysis I.', 'Im Audimax.']);
    expect(examsLine([], day)[0]).toBe('Keine Prüfung in Sicht.');
  });
  it('verteilt sie auf der Linie und beschriftet nur mit Abstand', () => {
    const marks = examMarks([exam({ date: '2026-10-27' }), exam({ date: '2026-10-17' }), exam({ date: '2026-10-18' }), exam({ date: '2026-10-01' })], day);
    expect(marks.map((m) => [m.at, m.label])).toEqual([[50, '17. Okt'], [55.00000000000001, ''], [100, '27. Okt']]);
  });
});

describe('Lernkarten', () => {
  it('sagt, was fällig ist', () => {
    expect(cardsLine([], day)[0]).toBe('Noch keine Karten.');
    expect(cardsLine([card({})], day)).toEqual(['Eine Karte ist fällig.', 'Das dauert etwa eine Minute.']);
    expect(cardsLine(Array.from({ length: 12 }, () => card({})), day, 'Analysis I')).toEqual(['Analysis I.', 'Zwölf Karten sind fällig, das dauert etwa 4 Minuten.']);
    expect(cardsLine([card({ due: '2026-10-08' }), card({ due: '2026-10-08' }), card({ due: '2026-10-20' })], day)).toEqual(['Alles wiederholt.', 'Morgen kommen zwei wieder dran.']);
  });
  it('kennt Stufen und Abstände', () => {
    expect([card({ reps: 0 }), card({}), card({ interval: 21 })].map(cardStage)).toEqual(['neu', 'lernen', 'sitzt']);
    expect([0, 1, 4, 21, 90, 800].map(intervalLabel)).toEqual(['heute', '1 Tag', '4 Tage', '3 Wochen', '3 Monate', '2 Jahre']);
  });
});
