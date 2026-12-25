import { CalendarArrowDown, CalendarClock, CalendarX2, Check, ExternalLink, Flag, Pencil, Play, RotateCcw, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { DateStr, Task } from '../types';
import { deleteEvent, feedIdFor } from '../lib/ioscal';
import { moveEvent, timeRange, type CalendarEntry } from '../lib/calendar';
import { parseDate, relativeLabel, today } from '../lib/dates';
import { entryShareText, taskShareText } from '../lib/share';
import { stripEmoji } from './icons';
import { askConfirm } from './dialog';
import type { PressMenu } from './pressmenu';
import { useShareEntry } from './pressmenu';
import type { MenuEntry } from './springboard';
import { useTaskActions, useTaskUI } from './taskui';
import { useDelete, useUndoable } from './undo';

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** Rückfrage, bevor ein Termin auch aus dem iPhone-Kalender verschwindet (lässt sich dort nicht widerrufen) */
export const askPhoneDelete = (cal?: { name: string; writable?: boolean }) =>
  cal?.writable === false
    ? askConfirm({ title: 'Termin ausblenden?', message: `„${cal.name}“ ist schreibgeschützt – Daywerk zeigt ihn dann nicht mehr.`, action: 'Ausblenden', danger: true })
    : askConfirm({ title: 'Termin löschen?', message: 'Er verschwindet auch aus deinem iPhone-Kalender.', action: 'Löschen', danger: true });

/** Menü einer Aufgabe */
export function useTaskMenu() {
  const actions = useTaskActions();
  const ui = useTaskUI();
  const share = useShareEntry();
  return (task: Task): PressMenu => {
    const done = task.status === 'erledigt';
    const entries: MenuEntry[] = done
      ? [{ label: 'Wieder öffnen', icon: <RotateCcw size={18} />, run: () => actions.reopen([task.id]) }]
      : [
          { label: 'Erledigt', icon: <Check size={18} />, run: () => actions.complete([task.id]) },
          { label: 'Auf morgen', icon: <CalendarArrowDown size={18} />, run: () => actions.tomorrow([task.id]) },
          { label: 'Verschieben …', icon: <CalendarClock size={18} />, run: () => ui.later([task.id]) },
          { label: 'Fokus starten', icon: <Play size={18} />, run: () => actions.startFocus(task) },
        ];
    entries.push(
      { label: 'Bearbeiten', icon: <Pencil size={18} />, section: true, run: () => ui.open(task.id) },
      { label: task.flagged ? 'Markierung entfernen' : 'Markieren', icon: <Flag size={18} />, run: () => actions.flag([task.id]) },
      share(taskShareText(task)),
      { label: 'Löschen', icon: <Trash2 size={18} />, danger: true, section: true, run: () => actions.remove([task.id]) },
    );
    return {
      title: task.title,
      hint: task.due ? `${cap(relativeLabel(task.due, today()))}${task.dueTime ? `, ${task.dueTime}` : ''}` : undefined,
      detail: task.note?.trim() || undefined,
      entries,
    };
  };
}

/** Menü eines Kalendereintrags. `edit` öffnet eigene Termine zum Bearbeiten, sonst führt „Öffnen“ zur Seite. */
export function useEntryMenu(edit?: (e: CalendarEntry, day: DateStr) => void) {
  const { data, mutate } = useStore();
  const undoable = useUndoable();
  const del = useDelete();
  const share = useShareEntry();
  const taskMenu = useTaskMenu();
  return (e: CalendarEntry, day: DateStr): PressMenu => {
    const task = e.kind === 'task' ? data.tasks.find((t) => `t-${t.id}` === e.key) : undefined;
    if (task) return taskMenu(task);
    const ev = e.eventId ? data.events.find((x) => x.id === e.eventId) : undefined;
    const cal = ev?.ext ? data.settings.iosCal?.calendars.find((c) => feedIdFor(c.id) === ev.feedId) : undefined;
    // Abonnierte Kalender kommen beim nächsten Abgleich ohnehin wieder
    const own = !!ev && (!ev.feedId || !!ev.ext);
    const entries: MenuEntry[] = [];
    if (ev && edit) entries.push({ label: 'Bearbeiten', icon: <Pencil size={18} />, run: () => edit(e, day) });
    else entries.push({ label: 'Öffnen', icon: <ExternalLink size={18} />, run: () => (location.hash = e.href ?? `#/kalender/${day}`) });
    if (ev && own && !ev.repeat && cal?.writable !== false) {
      const shift = (days: number) => undoable(`„${ev.title}“ verschoben`, (d) => ({ ...d, events: d.events.map((x) => (x.id === ev.id ? { ...x, ...moveEvent(x, days, 0) } : x)) }));
      entries.push(
        { label: 'Einen Tag später', icon: <CalendarArrowDown size={18} />, run: () => shift(1) },
        { label: 'Eine Woche später', icon: <CalendarClock size={18} />, run: () => shift(7) },
      );
    }
    entries.push(share(entryShareText(e, day)));
    if (ev && own) {
      if (ev.repeat) {
        const repeat = ev.repeat;
        entries.push({
          label: 'Nur diesen löschen', icon: <CalendarX2 size={18} />, danger: true, section: true,
          run: () => undoable(`„${ev.title}“ gelöscht`, (d) => ({ ...d, events: d.events.map((x) => (x.id === ev.id ? { ...x, repeat: { ...repeat, except: [...(repeat.except ?? []), day] } } : x)) })),
        });
      }
      entries.push({
        label: ev.repeat ? 'Serie löschen' : cal?.writable === false ? 'Ausblenden' : 'Löschen',
        icon: <Trash2 size={18} />,
        danger: true,
        section: !ev.repeat,
        run: () => {
          if (ev.ext) void askPhoneDelete(cal).then((ok) => { if (ok) mutate((d) => deleteEvent(d, ev.id)); });
          else del('events', ev.id, ev.repeat ? 'Serie' : `„${ev.title}“`);
        },
      });
    }
    return {
      title: stripEmoji(e.label),
      hint: `${parseDate(day).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' })} · ${timeRange(e)}`,
      detail: [e.location, e.note].filter(Boolean).join(' · ') || undefined,
      entries,
    };
  };
}
