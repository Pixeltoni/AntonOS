/**
 * Die Linie, auf der der Punkt läuft: ein flacher Bogen für alles mit Anfang und Ende (Tag, Stimmung).
 * Gleiche Zeit ist überall gleich breit. x in Prozent der Breite, y in Pixeln.
 */
export const ARC_VIEW = '0 0 100 84';

export function arcPoint(share: number): [x: number, y: number] {
  return [2 + 96 * share, 14 + 56 * (2 * share - 1) ** 2];
}

/** Stück des Bogens zwischen zwei Anteilen (0 bis 1) als SVG-Pfad */
export function arcPath(a: number, b: number): string {
  const [x0, y0] = arcPoint(a);
  const [x1, y1] = arcPoint(b);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}Q${((x0 + x1) / 2).toFixed(2)} ${(y0 + 112 * (b - a) * (2 * a - 1)).toFixed(2)} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/** Anteil auf der Linie, wenn der Finger `x` Pixel vom linken Rand entfernt ist */
export const arcShare = (x: number, width: number): number => Math.max(0, Math.min(1, (x / width - 0.02) / 0.96));

/** Die Form auf „Tag abschließen“: je schwerer der Tag, desto unruhiger. Richtig gut (4) ist ein Kreis. */
export function moodShape(level: number): string {
  const t = level / 4;
  let d = '';
  for (let i = 0; i < 132; i++) {
    const w = (i / 132) * 2 * Math.PI;
    const r = 74 * (1 + 0.15 * (1 - t) ** 1.7 * Math.sin(11 * w) + 0.24 * t * (1 - t) * Math.sin(5 * w));
    d += `${i ? 'L' : 'M'}${(100 + r * Math.cos(w)).toFixed(1)} ${(100 + r * Math.sin(w)).toFixed(1)}`;
  }
  return `${d}Z`;
}

/** Weiche Linie durch Punkte (x in Prozent, y in Pixeln), an jedem Punkt waagrecht: Geld im Monat, Stimmung, Gewicht … */
export function curvePath(points: [x: number, y: number][]): string {
  return points
    .map(([x, y], i) => {
      if (!i) return `M${x.toFixed(2)} ${y.toFixed(1)}`;
      const [x0, y0] = points[i - 1];
      const m = ((x0 + x) / 2).toFixed(2);
      return `C${m} ${y0.toFixed(1)} ${m} ${y.toFixed(1)} ${x.toFixed(2)} ${y.toFixed(1)}`;
    })
    .join('');
}
