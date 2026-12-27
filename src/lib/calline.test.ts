import { describe, expect, it } from 'vitest';
import type { CalendarEntry } from './calendar';
import { agendaLine, busyMinutes, dayStroke, monthDays, monthLine, shownHours, untilLabel, weekLine } from './calline';

const entry = (start: string, patch: Partial<CalendarEntry> = {}): CalendarEntry => ({ key: `${start}-${patch.time ?? ''}-${patch.label ?? ''}`, start, end: start, time: '', endTime: '', label: 'Termin', kind: 'event', ...patch });
const T = '2027-01-14'; // Donnerstag

describe('Striche im Kalender', () => {
  it('zählt Termine nach Dauer und Fristen als kleinen Strich', () => {
    const list = [entry(T, { time: '10:15', endTime: '11:45' }), entry(T, { kind: 'task' }), entry(T, { kind: 'task', done: true })];
    expect(busyMinutes(list, [T, '2027-01-15'])).toEqual([120, 0]);
  });
  it('lässt auch einen kurzen Eintrag sehen und hört bei einem vollen Tag auf', () => {
    expect(dayStroke(0)).toBe(0);
    expect(dayStroke(15)).toBeGreaterThan(0.2);
    expect(dayStroke(900)).toBe(1);
  });
  it('kennt alle Tage eines Monats', () => {
    expect(monthDays('2028-02-10')).toHaveLength(29);
    expect(monthDays(T)[0]).toBe('2027-01-01');
  });
});

describe('Satz über dem Monat', () => {
  const list = [entry('2027-01-05', { time: '08:00', endTime: '18:00' }), entry('2027-01-19', { time: '09:00', endTime: '13:00' }), entry('2027-01-20', { time: '09:00', endTime: '10:00' })];
  it('nennt den vollsten Tag, der noch kommt', () => {
    expect(monthLine(list, T, T)).toEqual(['Januar.', 'Am vollsten wird Dienstag, der 19.']);
  });
  it('blickt bei vergangenen Monaten zurück', () => {
    expect(monthLine(list, T, '2027-02-03')).toEqual(['Januar.', 'Am vollsten war Dienstag, der 5.']);
    expect(monthLine([], T, '2027-02-03')).toEqual(['Januar.', 'Hier war nichts eingetragen.']);
  });
  it('sagt, wenn nichts mehr kommt oder noch nichts eingetragen ist', () => {
    expect(monthLine(list.slice(0, 1), T, T)[1]).toBe('Nach heute ist nichts mehr eingetragen.');
    expect(monthLine(list, '2027-02-01', T)[1]).toBe('Hier ist noch nichts eingetragen.');
  });
});

describe('Satz über der Woche', () => {
  const day = (d: string, hours: number) => entry(d, { time: '08:00', endTime: `${String(8 + hours).padStart(2, '0')}:00` });
  it('nennt den vollsten Tag und was frei ist', () => {
    expect(weekLine([day('2027-01-18', 2), day('2027-01-19', 5), day('2027-01-20', 1), day('2027-01-21', 1), day('2027-01-22', 1)], '2027-01-20', T)).toEqual(['Nächste Woche.', 'Am vollsten wird Dienstag, frei sind Samstag und Sonntag.']);
  });
  it('schaut in dieser Woche nur nach vorne', () => {
    expect(weekLine([day('2027-01-12', 8), day('2027-01-16', 1)], T, T)).toEqual(['Diese Woche.', 'Nur am Samstag ist etwas eingetragen.']);
    expect(weekLine([day('2027-01-12', 8)], T, T)).toEqual(['Diese Woche.', 'Ab heute ist nichts mehr eingetragen.']);
  });
  it('nennt fernere Wochen bei der Nummer', () => {
    expect(weekLine([], '2027-02-10', T)).toEqual(['Woche 6.', 'Hier ist noch nichts eingetragen.']);
  });
});

describe('Satz über dem Tag', () => {
  it('zählt, was heute noch kommt', () => {
    const list = [entry(T, { time: '08:15' }), entry(T, { time: '14:00' }), entry(T, { time: '18:00' })];
    expect(agendaLine(list, T, T, 12 * 60)).toEqual(['Heute.', 'Noch zwei Termine, der nächste um 14:00.']);
    expect(agendaLine(list, T, T, 7 * 60)).toEqual(['Heute.', 'Drei Termine, der nächste um 08:15.']);
    expect(agendaLine(list, T, T, 20 * 60)).toEqual(['Heute.', 'Keine Termine mehr.']);
  });
  it('vergisst abends weder ganztägige Termine noch Fristen', () => {
    const past = entry(T, { time: '08:15' });
    expect(agendaLine([past, entry(T)], T, T, 20 * 60)[1]).toBe('Nur noch ein ganztägiger Termin.');
    expect(agendaLine([past, entry(T), entry(T, { kind: 'task' })], T, T, 20 * 60)[1]).toBe('Nur noch ein ganztägiger Termin und eine Frist.');
    expect(agendaLine([past, entry(T, { kind: 'task' })], T, T, 20 * 60)[1]).toBe('Keine Termine mehr, eine Frist.');
  });
  it('fasst andere Tage zusammen', () => {
    const day = '2027-01-16';
    expect(agendaLine([], day, T, 0)).toEqual(['Samstag, der 16.', 'Noch ist nichts eingetragen.']);
    expect(agendaLine([entry(day, { time: '10:15' })], day, T, 0)[1]).toBe('Ein Termin um 10:15.');
    expect(agendaLine([entry(day, { time: '10:15' }), entry(day, { kind: 'task' }), entry(day, { kind: 'birthday' })], day, T, 0)[1]).toBe('Ein Termin, eine Frist und ein Geburtstag.');
  });
});

describe('Zeitraster', () => {
  it('zeigt den wachen Teil des Tages und mehr, wenn dort etwas liegt', () => {
    expect(shownHours([], [T])).toEqual([7, 22]);
    expect(shownHours([entry(T, { time: '05:30', endTime: '06:00' }), entry(T, { time: '22:30', endTime: '23:15' })], [T])).toEqual([5, 24]);
    expect(shownHours([], [T], 4 * 60 + 20)).toEqual([4, 22]);
  });
  it('schreibt rechts, bis wann es geht', () => {
    expect(untilLabel(entry(T, { time: '10:15', endTime: '11:45' }), T)).toBe('bis 11:45');
    expect(untilLabel(entry(T, { end: '2027-01-16' }), T)).toBe('bis 16. Jan');
    expect(untilLabel(entry(T), T)).toBe('');
  });
});
