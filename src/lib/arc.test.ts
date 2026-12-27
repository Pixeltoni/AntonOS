import { describe, expect, it } from 'vitest';
import { arcPath, arcPoint, arcShare, curvePath, moodShape } from './arc';

describe('Bogen', () => {
  it('beginnt und endet unten und ist in der Mitte am höchsten', () => {
    expect(arcPoint(0)).toEqual([2, 70]);
    expect(arcPoint(0.5)).toEqual([50, 14]);
    expect(arcPoint(1)).toEqual([98, 70]);
  });

  it('ein Teilstück liegt genau auf dem ganzen Bogen', () => {
    const [x0, y0, cx, cy, x1, y1] = arcPath(0.2, 0.6).match(/-?\d+(\.\d+)?/g)!.map(Number);
    // Mitte der quadratischen Kurve
    const mid = [(x0 + 2 * cx + x1) / 4, (y0 + 2 * cy + y1) / 4];
    const [x, y] = arcPoint(0.4);
    expect(mid[0]).toBeCloseTo(x, 1);
    expect(mid[1]).toBeCloseTo(y, 1);
  });

  it('rechnet die Stelle unter dem Finger zurück', () => {
    expect(arcShare(200, 400)).toBeCloseTo(0.5);
    expect(arcShare(-10, 400)).toBe(0);
    expect(arcShare(500, 400)).toBe(1);
  });

  it('richtig gut ist ein Kreis', () => {
    const points = moodShape(4).slice(1, -1).split('L').map((p) => p.split(' ').map(Number));
    for (const [x, y] of points) expect(Math.hypot(x - 100, y - 100)).toBeCloseTo(74, 0);
    expect(moodShape(0)).not.toBe(moodShape(4));
  });
});

describe('Kurve', () => {
  it('geht durch jeden Punkt und ist dort waagrecht', () => {
    expect(curvePath([[0, 10], [50, 40], [100, 20]])).toBe('M0.00 10.0C25.00 10.0 25.00 40.0 50.00 40.0C75.00 40.0 75.00 20.0 100.00 20.0');
    expect(curvePath([])).toBe('');
  });
});
