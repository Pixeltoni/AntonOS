/**
 * Der Satz oben auf jeder Seite: erst was ist, dann leiser, was es heißt.
 * Hier stehen die Bausteine und die Sätze, die etwas auszurechnen haben.
 */
import type { DateStr } from '../types';
import { daysBetween, parseDate, relativeLabel } from './dates';
import { planStatus, toHHMM, type PlanBlock } from './dayplan';

export type Line = [now: string, then?: string];

const WORDS = ['Null', 'Eins', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun', 'Zehn', 'Elf', 'Zwölf'];

/** Kleine Zahlen am Satzanfang als Wort: „Drei offen.“, darüber als Ziffern */
export const word = (n: number): string => WORDS[n] ?? String(n);

/** „einmal“, „dreimal“, „2,5-mal“, „30-mal“ */
export const times = (n: number): string => (n === 1 ? 'einmal' : WORDS[n] ? `${WORDS[n].toLowerCase()}mal` : `${n.toLocaleString('de-DE')}-mal`);

/** „Eine Notiz“, „Drei Notizen“, „Keine Notizen“ */
export function amount(n: number, one: string, many: string, gender: 'e' | '' = 'e'): string {
  if (n === 0) return `Keine ${many}`;
  if (n === 1) return `Ein${gender} ${one}`;
  return `${word(n)} ${many}`;
}

/** „A“, „A und B“, „A, B und 3 weitere“ */
export function listing(names: string[], max = 3): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length <= max) return `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;
  const rest = names.length - (max - 1);
  return `${names.slice(0, max - 1).join(', ')} und ${rest} weitere`;
}

/** Dauer in Worten: „35 Minuten“, „1:20 Stunden“, „2 Stunden“ */
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} ${m === 1 ? 'Minute' : 'Minuten'}`;
  if (m === 0) return `${h} ${h === 1 ? 'Stunde' : 'Stunden'}`;
  return `${h}:${String(m).padStart(2, '0')} Stunden`;
}

/** Grob, wie man es sagt: „35 Minuten“, „gut 6 Stunden“, „6½ Stunden“, „fast 7 Stunden“ */
export function roughly(minutes: number): string {
  if (minutes < 120) return duration(minutes);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (m < 6) return `${h} Stunden`;
  if (m < 23) return `gut ${h} Stunden`;
  if (m < 38) return `${h}½ Stunden`;
  return m < 55 ? `fast ${h + 1} Stunden` : `${h + 1} Stunden`;
}

/** Ein Tag im Satz: „heute“, „morgen“, „am Freitag“, „am 14. Januar“ */
export function onDate(date: DateStr, day: DateStr): string {
  const diff = daysBetween(day, date);
  if (Math.abs(diff) <= 1) return relativeLabel(date, day);
  return `am ${parseDate(date).toLocaleDateString('de-DE', diff > 0 && diff < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' })}`;
}

/** Entfernt ein führendes Emoji aus Titeln wie „✅ Aufgaben“ */
export const stripEmoji = (text: string) => text.replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+/u, '');

/** Titel für den Satz: ohne Emoji und Satzzeichen am Ende, sehr lange am Wort gekürzt */
export function inline(title: string, max = 44): string {
  const text = stripEmoji(title).replace(/[\s.!,;:]+$/, '');
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).replace(/[\s.!,;:]+$/, '')} …`;
}

/** „beginnt Analysis I, H 1“, „gibt es Ofengemüse“, „ist Wäsche dran“ */
function comes(b: PlanBlock): string {
  const title = inline(b.title);
  if (b.kind === 'meal') return `gibt es ${title}`;
  if (b.kind === 'task') return `ist ${title} dran`;
  if (b.kind === 'exam') return `beginnt die Prüfung ${title}`;
  const place = (b.kind === 'event' || b.kind === 'lecture') && b.detail && b.detail.length <= 24 && !b.title.includes(b.detail) ? `, ${b.detail}` : '';
  return `beginnt ${title}${place}`;
}

export interface DayMoment {
  /** Minute des Tages, auf der der Punkt steht */
  at: number;
  wake: number;
  sleep: number;
  blocks: PlanBlock[];
  /** Minuten von `at` bis zum nächsten Wecker (null: keiner gestellt) */
  alarmIn: number | null;
  /** Offene Aufgaben für heute */
  open: number;
  /** Titel der ganztägigen Termine von heute (haben keinen Block) */
  whole: string[];
  /** Tag schon abgeschlossen */
  closed: boolean;
}

/** Der Satz auf „Heute“: was gerade ist und was als Nächstes kommt */
export function dayLine({ at, wake, sleep, blocks, alarmIn, open, whole, closed }: DayMoment): Line {
  const alarm = alarmIn === null ? null : `Dein Wecker klingelt in ${roughly(alarmIn)}.`;
  if (at < 4 * 60 || at >= sleep) return ['Gute Nacht.', alarm ?? 'Für morgen ist kein Wecker gestellt.'];
  const { current, next, minutes } = planStatus(blocks, at);
  if (current) return [`${inline(current.title)}.`, `Noch ${roughly(minutes ?? 0)}, ${next ? `danach ${inline(next.title)}` : 'danach ist frei'}.`];
  if (at < wake && alarmIn !== null && alarmIn < 5 * 60) return ['Guten Morgen.', alarm!];
  if (next) return [`Noch ${roughly(next.start - at)}.`, `Um ${toHHMM(next.start)} ${comes(next)}.`];
  if (closed) return ['Der Tag ist abgeschlossen.', alarm ?? 'Morgen geht es weiter.'];
  if (at >= 18 * 60) return ['Geschafft.', 'Schließ den Tag noch kurz ab.'];
  if (whole.length) return [blocks.length ? 'Keine festen Zeiten mehr.' : 'Keine festen Zeiten.', `Ganztägig ${whole.length === 1 ? 'steht' : 'stehen'} ${listing(whole.map((s) => inline(s)))} an.`];
  const rest = open ? `${amount(open, 'Aufgabe wartet', 'Aufgaben warten')} noch.` : 'Heute steht nichts mehr an.';
  return [blocks.length ? 'Ab jetzt ist frei.' : 'Der Tag ist frei.', rest];
}

/** „Zwei von vier. Als Nächstes: Lesen.“ */
export function habitsLine(done: number, total: number, next?: string): Line {
  if (total === 0) return ['Noch keine Gewohnheit.', 'Leg eine an. Klein anfangen reicht.'];
  if (done >= total) return [total === 1 ? 'Geschafft.' : `Alle ${word(total).toLowerCase()} geschafft.`, 'Morgen geht es weiter.'];
  return [`${done === 0 ? 'Keine' : done === 1 ? 'Eine' : word(done)} von ${word(total).toLowerCase()}.`, next ? `Als Nächstes: ${inline(next)}.` : undefined];
}

/** Über der Liste „Heute“: „Drei offen. Zusammen 2 Stunden, frei sind gut 5 Stunden.“ `planned` und `free` in Minuten */
export function todayLine({ open, done, planned, free }: { open: number; done: number; planned: number; free: number }): Line {
  if (open === 0) return done ? ['Alles geschafft.', `${amount(done, 'Aufgabe', 'Aufgaben')} erledigt.`] : ['Nichts für heute.', 'Genieß die freie Zeit.'];
  const lead = `${open === 1 ? 'Eine' : word(open)} offen.`;
  if (planned > 0 && free > 0) return [lead, `${open === 1 ? 'Dauert' : 'Zusammen'} ${roughly(planned)}, frei ${planned > free ? 'sind aber nur' : 'sind'} ${roughly(free)}.`];
  return [lead, done ? `${done === 1 ? 'Eine ist' : `${word(done)} sind`} schon geschafft.` : undefined];
}

/** „Vier offen. Heute dran: Übungsblatt und Wäsche.“ */
export function tasksLine(open: number, dueToday: string[]): Line {
  if (open === 0) return ['Alles erledigt.', 'Mehr steht nicht an.'];
  const lead = `${open === 1 ? 'Eine' : word(open)} offen.`;
  return [lead, dueToday.length ? `Heute dran: ${listing(dueToday.map((x) => inline(x, 32)), 3)}.` : 'Für heute ist alles erledigt.'];
}
