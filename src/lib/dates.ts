import type { DateStr } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateStr(d: Date): DateStr {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function today(): DateStr {
  return toDateStr(new Date());
}

export function parseDate(s: DateStr): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: DateStr, days: number): DateStr {
  const d = parseDate(s);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

/** Ganze Tage von `from` bis `to` (negativ, wenn `to` in der Vergangenheit liegt). */
export function daysBetween(from: DateStr, to: DateStr): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
}

export function relativeLabel(s: DateStr, ref: DateStr = today()): string {
  const diff = daysBetween(ref, s);
  if (diff === 0) return 'heute';
  if (diff === 1) return 'morgen';
  if (diff === -1) return 'gestern';
  if (diff < 0) return `vor ${-diff} Tagen`;
  return `in ${diff} Tagen`;
}

/** So kurz, wie man es sagt: „gestern“, „heute“, „morgen“, „Sa“, „23. Jan“ */
export function shortDay(s: DateStr, ref: DateStr = today()): string {
  const diff = daysBetween(ref, s);
  if (Math.abs(diff) <= 1) return relativeLabel(s, ref);
  const d = parseDate(s);
  if (diff > 0 && diff < 7) return d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '');
  const other = d.getFullYear() !== parseDate(ref).getFullYear();
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', ...(other ? { year: 'numeric' } : {}) }).replace(/\.(?=( \d+)?$)/, '');
}

/** „Donnerstag, 14. Januar“ */
export const longDate = (s: DateStr): string => parseDate(s).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

/** Uhrzeit als „08:05“ */
export const hhmm = (d: Date): string => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** „14. Januar“, in einem anderen Jahr als `ref` mit Jahreszahl */
export const dayMonth = (s: DateStr, ref: DateStr = s): string =>
  parseDate(s).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', ...(s.slice(0, 4) === ref.slice(0, 4) ? {} : { year: 'numeric' }) });

export function formatDate(s: DateStr): string {
  return parseDate(s).toLocaleDateString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/** Minuten als Stunden mit deutscher Dezimalschreibweise, z. B. 0,8 */
export function hours(minutes: number): string {
  return (minutes / 60).toLocaleString('de-DE', { maximumFractionDigits: 1 });
}

/** Kalenderwoche nach ISO 8601. */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

/** Gleicher Tag `months` Monate später; gibt es den Tag dort nicht (31.), dann der Monatsletzte. */
export function addMonths(s: DateStr, months: number): DateStr {
  const [y, m, d] = s.split('-').map(Number);
  const last = new Date(y, m - 1 + months + 1, 0).getDate();
  return toDateStr(new Date(y, m - 1 + months, Math.min(d, last)));
}

/** Tage auf einer Linie von `day` bis zum letzten: Lage in Prozent, Beschriftung nur mit genug Abstand */
export function aheadMarks<T extends { date: DateStr }>(items: T[], day: DateStr): (T & { at: number; label: string })[] {
  const list = items.filter((e) => e.date >= day).sort((a, b) => a.date.localeCompare(b.date));
  if (list.length === 0) return [];
  const span = Math.max(1, daysBetween(day, list[list.length - 1].date));
  let last = -100;
  return list.map((item, i) => {
    const at = (daysBetween(day, item.date) / span) * 100;
    const free = at - last >= 17 && (i === list.length - 1 || at >= 8);
    if (free) last = at;
    return { ...item, at, label: free ? parseDate(item.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }).replace(/\.$/, '') : '' };
  });
}
