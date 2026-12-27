import { describe, expect, it } from 'vitest';
import { longDate, shortDay } from './dates';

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
