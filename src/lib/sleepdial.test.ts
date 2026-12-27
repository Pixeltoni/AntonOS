import { describe, expect, it } from 'vitest';
import { dialArc, dialMinute, dialPoint, shiftTime } from './sleepdial';

describe('Schlafkreis', () => {
  it('liest die Zeit unter dem Finger, Mitternacht ist oben', () => {
    expect(dialMinute(0, -10)).toBe(0);
    expect(dialMinute(10, 0)).toBe(6 * 60);
    expect(dialMinute(0, 10)).toBe(12 * 60);
    expect(dialMinute(-10, 0)).toBe(18 * 60);
    expect(dialMinute(-0.01, -10)).toBe(0);
  });
  it('Punkt und Finger passen zusammen', () => {
    for (const m of [0, 5, 415, 700, 1435]) {
      const p = dialPoint(m);
      expect(dialMinute(p.x - 50, p.y - 50)).toBe(m);
    }
  });
  it('Bogen geht über Mitternacht und wird bei mehr als zwölf Stunden zum großen Bogen', () => {
    expect(dialArc(23 * 60, 7 * 60)).toContain('0 0 1');
    expect(dialArc(18 * 60, 7 * 60)).toContain('0 1 1');
  });
  it('verschiebt Uhrzeiten über Mitternacht', () => {
    expect(shiftTime('07:00', 5)).toBe('07:05');
    expect(shiftTime('00:02', -5)).toBe('23:57');
    expect(shiftTime('23:58', 5)).toBe('00:03');
  });
});
