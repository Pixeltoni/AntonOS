/** Einträge als Text teilen: Systemblatt (iPhone, Handy-Browser), sonst in die Zwischenablage. */
import type { CalendarEntry } from './calendar';
import type { ShoppingItem, Task } from '../types';
import { parseDate } from './dates';

const day = (d: string) => parseDate(d).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });

export function taskShareText(task: Pick<Task, 'title' | 'due' | 'dueTime' | 'note' | 'subtasks'>): string {
  return [
    task.title,
    task.due ? `Bis ${day(task.due)}${task.dueTime ? `, ${task.dueTime} Uhr` : ''}` : '',
    task.note?.trim() ?? '',
    ...(task.subtasks ?? []).map((s) => `${s.done ? '✓' : '○'} ${s.title}`),
  ].filter(Boolean).join('\n');
}

/** `on` = gemeinter Tag (bei Serien das angetippte Vorkommen) */
export function entryShareText(e: Pick<CalendarEntry, 'label' | 'start' | 'end' | 'time' | 'endTime' | 'location' | 'note'>, on: string = e.start): string {
  const when = e.end > e.start ? `${day(e.start)} bis ${day(e.end)}` : day(on);
  return [
    e.label,
    `${when}${e.time ? `, ${e.time}${e.endTime ? ` bis ${e.endTime}` : ''} Uhr` : ''}`,
    e.location ? `Ort: ${e.location}` : '',
    e.note?.trim() ?? '',
  ].filter(Boolean).join('\n');
}

export const itemShareText = (item: Pick<ShoppingItem, 'name' | 'amount'>) => (item.amount ? `${item.amount} ${item.name}` : item.name);

/** Gibt zurück, was passiert ist */
export async function shareText(text: string): Promise<'geteilt' | 'kopiert' | 'abgebrochen' | 'fehler'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text });
      return 'geteilt';
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'abgebrochen';
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'kopiert';
  } catch {
    return 'fehler';
  }
}
