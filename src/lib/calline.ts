/**
 * Der Kalender in Worten und Strichen: wie voll ein Tag ist (der Strich unter der Zahl)
 * und der Satz über Monat, Woche und Tag.
 */
import type { DateStr } from '../types';
import { daysBetween, isoWeek, parseDate, relativeLabel } from './dates';
import { fromMin, isMultiDay, isTimedOn, layoutTimed, onDay, sortEntries, toMin, weekDays, type CalendarEntry } from './calendar';
import { weekLoad } from './fun';
import { amount, listing, type Line } from './headline';
import { monthKey } from './life';

const long = (d: DateStr) => parseDate(d).toLocaleDateString('de-DE', { weekday: 'long' });
const theDay = (d: DateStr) => `${long(d)}, der ${Number(d.slice(8))}.`;
const small = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Belegte Minuten je Tag: Termine nach Dauer, Fristen und Geburtstage als kleiner Strich */
export function busyMinutes(entries: CalendarEntry[], days: DateStr[]): number[] {
  const load = weekLoad(entries, days);
  const notes = entries.filter((e) => !e.done && (e.kind === 'task' || e.kind === 'birthday'));
  return days.map((d, i) => load[i].minutes + 30 * notes.filter((e) => onDay(e, d)).length);
}

/** Länge des Strichs (0 bis 1): ab sechs Stunden ist der Tag voll, auch ein kurzer Eintrag bleibt sichtbar */
export const dayStroke = (minutes: number) => (minutes <= 0 ? 0 : Math.min(1, 0.22 + minutes / 460));

/** Alle Tage des Monats, in dem `day` liegt */
export function monthDays(day: DateStr): DateStr[] {
  const d = parseDate(day);
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${monthKey(day)}-${String(i + 1).padStart(2, '0')}`);
}

/** Der vollste Tag, bei Gleichstand der frühere (null: nichts eingetragen) */
function fullest(days: DateStr[], load: number[]): DateStr | null {
  const max = Math.max(0, ...load);
  return max > 0 ? days[load.indexOf(max)] : null;
}

/** „Januar. Am vollsten wird Dienstag, der 19.“ */
export function monthLine(entries: CalendarEntry[], anchor: DateStr, t: DateStr): Line {
  const name = `${parseDate(anchor).toLocaleDateString('de-DE', { month: 'long' })}.`;
  const days = monthDays(anchor);
  const load = busyMinutes(entries, days);
  const past = days[days.length - 1] < t;
  if (load.every((m) => m === 0)) return [name, past ? 'Hier war nichts eingetragen.' : 'Hier ist noch nichts eingetragen.'];
  if (past) return [name, `Am vollsten war ${theDay(fullest(days, load)!)}`];
  const from = days.filter((d) => d <= t).length;
  const next = fullest(days.slice(from), load.slice(from));
  return [name, next ? `Am vollsten wird ${theDay(next)}` : 'Nach heute ist nichts mehr eingetragen.'];
}

/** „Diese Woche. Am vollsten wird Mittwoch, frei sind Samstag und Sonntag.“ */
export function weekLine(entries: CalendarEntry[], anchor: DateStr, t: DateStr): Line {
  const week = weekDays(anchor);
  const off = Math.round(daysBetween(weekDays(t)[0], week[0]) / 7);
  const name = off === 0 ? 'Diese Woche.' : off === 1 ? 'Nächste Woche.' : off === -1 ? 'Letzte Woche.' : `Woche ${isoWeek(parseDate(week[0]))}.`;
  const past = week[6] < t;
  const days = past ? week : week.filter((d) => d >= t);
  const load = busyMinutes(entries, days);
  const top = fullest(days, load);
  if (!top) return [name, past ? 'Da war nichts eingetragen.' : off === 0 ? 'Ab heute ist nichts mehr eingetragen.' : 'Hier ist noch nichts eingetragen.'];
  const free = days.filter((_, i) => load[i] === 0).map(long);
  const busy = days.length - free.length;
  if (busy === 1) return [name, `Nur am ${long(top)} ${past ? 'war' : 'ist'} etwas eingetragen.`];
  const most = `Am vollsten ${past ? 'war' : 'wird'} ${long(top)}`;
  return [name, free.length && free.length <= 3 ? `${most}, frei ${past ? 'waren' : free.length === 1 ? 'ist' : 'sind'} ${listing(free)}.` : `${most}.`];
}

/** „Samstag, der 16. Zwei Termine und eine Frist.“ `at` = Minute des Tages, nur für heute */
export function agendaLine(entries: CalendarEntry[], day: DateStr, t: DateStr, at: number): Line {
  const diff = daysBetween(t, day);
  const name = Math.abs(diff) <= 1 ? `${relativeLabel(day, t).replace(/^./, (c) => c.toUpperCase())}.` : theDay(day);
  const items = sortEntries(entries.filter((e) => onDay(e, day) && !e.done));
  const dates = items.filter((e) => e.kind !== 'task' && e.kind !== 'project' && e.kind !== 'birthday' && e.kind !== 'trip');
  const due = items.filter((e) => e.kind === 'task' || e.kind === 'project').length;
  if (diff === 0) {
    const next = dates.filter((e) => isTimedOn(e, day) && toMin(e.time) > at);
    if (next.length) {
      const count = amount(next.length, 'Termin', 'Termine', '');
      const lead = next.length === dates.length ? count : `Noch ${small(count)}`;
      return [name, `${lead}${next.length === 1 ? '' : ', der nächste'} um ${next[0].time}.`];
    }
    if (dates.some((e) => isTimedOn(e, day))) {
      const whole = dates.filter((e) => !isTimedOn(e, day)).length;
      const left = [whole ? small(amount(whole, 'ganztägiger Termin', 'ganztägige Termine', '')) : '', due ? small(amount(due, 'Frist', 'Fristen')) : ''].filter(Boolean);
      return [name, whole ? `Nur noch ${listing(left)}.` : `${['Keine Termine mehr', ...left].join(', ')}.`];
    }
  }
  if (items.length === 0) return [name, 'Noch ist nichts eingetragen.'];
  const parts = [
    dates.length ? amount(dates.length, 'Termin', 'Termine', '') : '',
    due ? amount(due, 'Frist', 'Fristen') : '',
    items.some((e) => e.kind === 'birthday') ? amount(items.filter((e) => e.kind === 'birthday').length, 'Geburtstag', 'Geburtstage', '') : '',
    items.some((e) => e.kind === 'trip') ? 'Eine Reise' : '',
  ].filter(Boolean);
  const timed = dates.filter((e) => isTimedOn(e, day));
  const all = listing([parts[0], ...parts.slice(1).map(small)]);
  const when = parts.length === 1 && timed.length ? `${dates.length === 1 ? '' : ', der erste'} um ${timed[0].time}` : '';
  return [name, `${all}${when}.`];
}

/** Welche Stunden das Zeitraster zeigt: von 7 bis 22 Uhr, mit frühen und späten Terminen (und `now`) entsprechend mehr */
export function shownHours(entries: CalendarEntry[], days: DateStr[], now?: number): [from: number, to: number] {
  const blocks = days.flatMap((d) => layoutTimed(entries, d));
  const from = Math.min(7 * 60, now ?? 7 * 60, ...blocks.map((b) => b.start));
  const to = Math.max(22 * 60, now === undefined ? 0 : now + 1, ...blocks.map((b) => b.end));
  return [Math.floor(from / 60), Math.min(24, Math.ceil(to / 60))];
}

/** Rechts in der Zeile: bis wann es geht */
export function untilLabel(e: CalendarEntry, day: DateStr): string {
  if (isMultiDay(e)) return e.end > day ? `bis ${parseDate(e.end).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }).replace(/\.$/, '')}` : '';
  return e.time && e.endTime ? `bis ${e.endTime}` : '';
}

/** Neue Uhrzeit beim Ziehen: „14:15 bis 15:45“ */
export const spanLabel = (start: number, end: number) => `${fromMin(Math.max(0, start))} bis ${fromMin(Math.min(end, 24 * 60 - 1))}`;
