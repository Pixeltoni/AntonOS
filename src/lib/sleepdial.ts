/** Schlafkreis im Wecker: ein Tag auf einem Kreis, Mitternacht oben, 100 × 100 groß */

const DAY = 1440;
/** Der Ring liegt auf diesem Radius (Kreis von 100) */
export const DIAL_R = 42;

/** Minute des Tages unter dem Finger, `x`/`y` von der Mitte aus, auf fünf Minuten gerundet */
export function dialMinute(x: number, y: number): number {
  const turn = Math.atan2(y, x) / (2 * Math.PI);
  return (Math.round((((turn + 1.25) % 1) * DAY) / 5) * 5) % DAY;
}

/** Punkt für eine Minute des Tages */
export function dialPoint(minute: number, r = DIAL_R): { x: number; y: number } {
  const a = (minute / DAY) * 2 * Math.PI - Math.PI / 2;
  return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) };
}

/** Bogen vom Einschlafen bis zum Wecken, über Mitternacht hinweg */
export function dialArc(from: number, to: number): string {
  const a = dialPoint(from);
  const b = dialPoint(to);
  const span = (to - from + DAY) % DAY;
  const n = (v: number) => v.toFixed(2);
  return `M${n(a.x)} ${n(a.y)}A${DIAL_R} ${DIAL_R} 0 ${span > DAY / 2 ? 1 : 0} 1 ${n(b.x)} ${n(b.y)}`;
}

/** „07:00“ um Minuten verschoben, über Mitternacht hinweg */
export function shiftTime(time: string, by: number): string {
  const m = (toMinute(time) + by + DAY) % DAY;
  return fromMinute(m);
}

export const toMinute = (time: string) => (Number(time.slice(0, 2)) || 0) * 60 + (Number(time.slice(3, 5)) || 0);
export const fromMinute = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
