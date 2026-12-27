import { describe, expect, it } from 'vitest';
import { aheadMarks, longDate, shortDay } from './dates';

// 2026-10-28 ist ein Mittwoch
const T = '2026-10-28';

describe('Tage beim Namen nennen', () => {
  it('kurz, wie man es sagt', () => {
    expect(['2026-10-27', T, '2026-10-29'].map((d) => shortDay(d, T))).toEqual(['gestern', 'heute', 'morgen']);
    expect(shortDay('2026-10-31', T)).toBe('Sa');
    expect(shortDay('2026-11-04', T)).toBe('4. Nov');
    expect(shortDay('2026-10-21', T)).toBe('21. Okt');
    expect(shortDay('2027-01-14', T)).toBe('14. Jan 2027');
  });
  it('ausgeschrieben', () => {
    expect(longDate('2027-01-14')).toBe('Donnerstag, 14. Januar');
  });
});

it('verteilt kommende Termine auf einer Linie und beschriftet nur, was Platz hat', () => {
  const marks = aheadMarks([{ date: '2026-11-07' }, { date: '2026-10-29' }, { date: '2026-11-08' }, { date: '2026-10-01' }, { date: '2026-11-17' }], T);
  expect(marks.map((m) => m.date)).toEqual(['2026-10-29', '2026-11-07', '2026-11-08', '2026-11-17']);
  expect(marks[3]).toMatchObject({ at: 100, label: '17. Nov' });
  expect(marks.map((m) => !!m.label)).toEqual([false, true, false, true]);
  expect(aheadMarks([], T)).toEqual([]);
});
