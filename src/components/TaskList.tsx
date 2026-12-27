import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { bump, tap } from '../lib/haptics';
import { CalendarArrowDown, CalendarClock, ChevronRight, Clock, Flag, GripVertical, Play, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { DateStr, ID, Task } from '../types';
import { relativeLabel, today } from '../lib/dates';
import { parseQuickAdd } from '../lib/quickadd';
import { describeTaskRepeat, dropPatch, formatMinutes, moveId, sortTasks, taskHint, taskWhen } from '../lib/tasks';
import { useTaskActions, useTaskUI } from './taskui';
import { useTaskMenu } from './entrymenu';
import { usePressMenu } from './pressmenu';
import { AddRow, CheckCircle, Empty } from './ui';

export { KINDS, STATUSES } from './taskui';
export { sortTasks } from '../lib/tasks';

/** Erledigt markieren – mit „Widerrufen“ statt Nachfrage. */
export function useCompleteTask() {
  const actions = useTaskActions();
  return (task: Task) => actions.complete([task.id]);
}

/**
 * Schnelleingabe in natürlicher Sprache: „Übungsblatt morgen 10 Uhr !!! #analysis“.
 * Was Daywerk darin erkennt, steht als leiser Satz darunter, bevor die Aufgabe angelegt wird.
 */
export function TaskForm({
  courseId = null,
  projectId = null,
  defaults = {},
  placeholder = 'Neue Aufgabe',
}: {
  courseId?: ID | null;
  projectId?: ID | null;
  defaults?: Partial<Pick<Task, 'flagged' | 'due' | 'plannedFor' | 'evening' | 'someday' | 'section' | 'listId'>>;
  placeholder?: string;
}) {
  const { data, add } = useStore();
  const [text, setText] = useState('');
  const t = today();
  const parsed = parseQuickAdd(text, t, data.courses, data.taskLists);
  const course = data.courses.find((c) => c.id === (parsed.courseId ?? courseId));
  const list = data.taskLists.find((l) => l.id === parsed.listId);

  const submit = () => {
    if (!parsed.title) return;
    const listId = parsed.listId ?? (parsed.courseId ? null : defaults.listId ?? null);
    add('tasks', {
      title: parsed.title,
      courseId: parsed.listId ? null : parsed.courseId ?? courseId,
      projectId,
      listId,
      due: parsed.due ?? defaults.due ?? null,
      dueTime: parsed.dueTime,
      kind: 'Aufgabe',
      priority: parsed.priority ?? 'mittel',
      status: 'offen',
      note: '',
      flagged: defaults.flagged ?? false,
      subtasks: [],
      // „heute abend“ / „irgendwann“ aus dem Text haben Vorrang vor der Liste
      plannedFor: parsed.evening ? t : parsed.someday ? null : parsed.repeatStart ?? defaults.plannedFor ?? null,
      evening: parsed.evening || (!parsed.someday && !!defaults.evening),
      someday: parsed.someday || (!parsed.evening && !!defaults.someday),
      ...(defaults.section ? { section: defaults.section } : {}),
      ...(parsed.repeat ? { repeat: parsed.repeat } : {}),
      ...(parsed.tags.length ? { tags: parsed.tags } : {}),
      ...(parsed.estimate ? { estimate: parsed.estimate } : {}),
    });
    setText('');
  };

  const found = [
    parsed.due && `${relativeLabel(parsed.due, t)}${parsed.dueTime ? ` um ${parsed.dueTime}` : ''}`,
    parsed.evening && 'heute Abend',
    parsed.someday && 'irgendwann',
    parsed.repeat && describeTaskRepeat(parsed.repeat, parsed.due ?? parsed.repeatStart).replace(/^./, (c) => c.toLowerCase()),
    parsed.priority && (parsed.priority === 'hoch' ? 'wichtig' : `Priorität ${parsed.priority}`),
    parsed.courseId && course?.name,
    list?.name,
    parsed.estimate && formatMinutes(parsed.estimate),
    ...parsed.tags.map((tag) => `@${tag}`),
  ].filter(Boolean).join(', ');

  return <AddRow value={text} onChange={setText} onAdd={submit} placeholder={placeholder} label="Aufgabe hinzufügen" disabled={!parsed.title} hint={found && `„${parsed.title}“, ${found}`} />;
}

/** Leere Liste */
export function TaskEmpty({ text = 'Keine Aufgaben. Genieß die freie Zeit.' }: { text?: string }) {
  return <Empty>{text}</Empty>;
}

interface Gesture {
  id: ID;
  index: number;
  pointerId: number;
  pointerType: string;
  x0: number;
  y0: number;
  mode: 'pending' | 'swipe' | 'drag';
  timer?: number;
  /** Beim Halten ohne Bewegung öffnet sich danach das Menü */
  menuTimer?: number;
  moved?: boolean;
  row: HTMLElement;
  mids: number[];
  dx: number;
  over: number;
  drop: HTMLElement | null;
}

/** Ab dieser Strecke (px) löst Wischen aus */
const SWIPE_DONE = 84;
const SWIPE_OPEN = 70;
const ACTIONS_WIDTH = 214;
/** So lange läuft die Abhak-Animation, bevor die Aufgabe als erledigt gilt */
const CHECK_MS = 820;
/** So lange halten: Zeile anheben, und wer sie dann nicht bewegt, bekommt das Menü */
const LIFT_MS = 380;
const MENU_MS = 320;
const MOVE_PX = 6;
const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Aufgabenliste: Haken, Titel, leise Zeile, rechts die Zeit. Abhaken zieht eine Linie durch den Titel, dann gleitet
 * die Zeile weg („Widerrufen“ holt sie zurück). Antippen öffnet die Einzelheiten.
 * Am Handy: nach rechts wischen = erledigt, nach links = Morgen, Wann, Löschen; halten = Menü, dabei bewegen = verschieben.
 * Am Computer: Rechtsklick = Menü, am Griff ziehen – auch auf eine Liste daneben.
 */
export function TaskList({ tasks, showCourse = true, compact = false, sortable = true, emptyText, day, hide }: {
  tasks: Task[];
  /** Kurs, Liste oder Projekt in der leisen Zeile nennen */
  showCourse?: boolean;
  /** Ohne Wischen, Notiz und Werkzeuge, z. B. auf „Heute“ */
  compact?: boolean;
  /** Eigene Reihenfolge per Ziehen erlauben */
  sortable?: boolean;
  emptyText?: string;
  /** Tag, unter dem die Liste steht: rechts erscheint dann nur noch die Uhrzeit */
  day?: DateStr;
  /** Angabe, die sich in dieser Liste von selbst versteht, z. B. „abends“ */
  hide?: string;
}) {
  const { data, update, mutate } = useStore();
  const ui = useTaskUI();
  const actions = useTaskActions();
  const t = today();
  const [expanded, setExpanded] = useState<Set<ID>>(new Set());
  const [renaming, setRenaming] = useState<ID | null>(null);
  const [drag, setDrag] = useState<{ id: ID; dy: number; over: number; dropping: boolean } | null>(null);
  const [swipe, setSwipe] = useState<{ id: ID; dx: number } | null>(null);
  const [swipeOpen, setSwipeOpen] = useState<ID | null>(null);
  // Gerade abgehakt: Linie durch den Titel, Zeile gleitet weg, dann erst erledigt
  const [checking, setChecking] = useState<Set<ID>>(new Set());
  const checkTimers = useRef<number[]>([]);
  useEffect(() => () => checkTimers.current.forEach((x) => clearTimeout(x)), []);
  const check = (id: ID) => {
    if (reducedMotion()) return actions.complete([id]);
    if (checking.has(id)) return;
    bump();
    setChecking((s) => new Set(s).add(id));
    checkTimers.current.push(window.setTimeout(() => {
      latest.current.actions.complete([id]);
      setChecking((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }, CHECK_MS));
  };
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const listRef = useRef<HTMLUListElement>(null);
  const sorted = sortTasks(tasks);
  const sortedIds = sorted.map((x) => x.id);
  const idsRef = useRef(sortedIds);
  idsRef.current = sortedIds;
  const menu = usePressMenu();
  const taskMenu = useTaskMenu();
  const openMenu = (row: HTMLElement, id: ID) => {
    const task = tasks.find((x) => x.id === id);
    if (task) menu.open(row, taskMenu(task));
  };
  const latest = useRef({ actions, mutate, openMenu, check });
  latest.current = { actions, mutate, openMenu, check };

  // Bewegungen laufen über das ganze Fenster, damit nichts verloren geht
  useEffect(() => {
    const clearDrop = (g: Gesture) => {
      g.drop?.classList.remove('drop-over');
      g.drop = null;
    };
    const end = (e: PointerEvent, cancelled: boolean) => {
      const g = gesture.current;
      if (!g || e.pointerId !== g.pointerId) return;
      clearTimeout(g.timer);
      clearTimeout(g.menuTimer);
      gesture.current = null;
      const { actions: act, mutate: mut } = latest.current;
      if (g.mode === 'drag') {
        suppressClick.current = true;
        const target = g.drop?.dataset.drop;
        clearDrop(g);
        if (!cancelled && !g.moved && g.menuTimer) latest.current.openMenu(g.row, g.id);
        else if (!cancelled && target) act.move([g.id], target);
        else if (!cancelled && sortable && g.over !== g.index) {
          const order = moveId(idsRef.current, g.id, g.over);
          mut((d) => ({ ...d, tasks: d.tasks.map((x) => (order.includes(x.id) ? { ...x, order: order.indexOf(x.id) } : x)) }));
        }
        setDrag(null);
        document.body.classList.remove('task-dragging');
      } else if (g.mode === 'swipe') {
        suppressClick.current = true;
        if (!cancelled && g.dx > SWIPE_DONE) latest.current.check(g.id);
        else if (!cancelled && g.dx < -SWIPE_OPEN) setSwipeOpen(g.id);
        setSwipe(null);
      }
    };
    const move = (e: PointerEvent) => {
      const g = gesture.current;
      if (!g || e.pointerId !== g.pointerId) return;
      const dx = e.clientX - g.x0;
      const dy = e.clientY - g.y0;
      if (g.mode === 'pending') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        clearTimeout(g.timer);
        // Waagerecht mit dem Finger: wischen; sonst scrollt die Seite ganz normal
        if (g.pointerType !== 'mouse' && !compact && Math.abs(dx) > Math.abs(dy)) g.mode = 'swipe';
        else {
          gesture.current = null;
          return;
        }
      }
      if (g.mode === 'swipe') {
        if ((g.dx > SWIPE_DONE) !== (dx > SWIPE_DONE)) tap();
        g.dx = dx;
        setSwipe({ id: g.id, dx: Math.max(-ACTIONS_WIDTH - 20, Math.min(160, dx)) });
        return;
      }
      if (!g.moved && g.menuTimer && Math.hypot(dx, dy) < MOVE_PX) return;
      g.moved = true;
      clearTimeout(g.menuTimer);
      // Ziehen: Ablageziel (Liste daneben, Tag) oder neue Position
      const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]') ?? null;
      if (under !== g.drop) {
        g.drop?.classList.remove('drop-over');
        under?.classList.add('drop-over');
        g.drop = under;
      }
      const mids = g.mids.filter((_, i) => i !== g.index);
      g.over = mids.filter((m) => m < e.clientY).length;
      setDrag({ id: g.id, dy, over: g.over, dropping: !!under });
    };
    const up = (e: PointerEvent) => end(e, false);
    const cancel = (e: PointerEvent) => end(e, true);
    // Beim Ziehen mit dem Finger nicht gleichzeitig scrollen
    const touchMove = (e: TouchEvent) => {
      if (gesture.current?.mode === 'drag' || gesture.current?.mode === 'swipe') e.preventDefault();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('touchmove', touchMove, { passive: false });
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('touchmove', touchMove);
    };
  }, [compact, sortable]);

  // Offene Wisch-Aktionen schließen, sobald woanders getippt wird
  useEffect(() => {
    if (!swipeOpen) return;
    const close = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest('.task-back')) return;
      if (!listRef.current?.contains(e.target as Node)) setSwipeOpen(null);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [swipeOpen]);

  if (tasks.length === 0) return <TaskEmpty text={emptyText ?? (compact ? 'Alles erledigt.' : undefined)} />;

  const startDrag = (g: Gesture) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>(':scope > .task') ?? [])];
    g.mids = rows.map((r) => {
      const b = r.getBoundingClientRect();
      return b.top + b.height / 2;
    });
    g.mode = 'drag';
    g.over = g.index;
    setSwipeOpen(null);
    setDrag({ id: g.id, dy: 0, over: g.index, dropping: false });
    document.body.classList.add('task-dragging');
    bump();
  };

  /** Geste beenden, ohne etwas zu verschieben; der Klick beim Loslassen zählt nicht mehr */
  const dropGesture = () => {
    gesture.current = null;
    suppressClick.current = true;
    setDrag(null);
    document.body.classList.remove('task-dragging');
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLLIElement>, task: Task, index: number) => {
    const target = e.target as HTMLElement;
    suppressClick.current = false;
    if (swipeOpen && !target.closest('.task-back')) {
      setSwipeOpen(null);
      suppressClick.current = true;
      return;
    }
    if (e.button !== 0 || renaming === task.id) return;
    const handle = target.closest('.grip');
    if (!handle && (e.pointerType === 'mouse' || target.closest('.check-circle, .task-tools, .task-back, .task-subs, input'))) return;
    const g: Gesture = { id: task.id, index, pointerId: e.pointerId, pointerType: e.pointerType, x0: e.clientX, y0: e.clientY, mode: 'pending', row: e.currentTarget, mids: [], dx: 0, over: index, drop: null };
    gesture.current = g;
    if (handle) {
      e.preventDefault();
      startDrag(g);
    } else if (!compact) {
      g.timer = window.setTimeout(() => {
        if (gesture.current !== g || g.mode !== 'pending') return;
        startDrag(g);
        g.menuTimer = window.setTimeout(() => {
          if (gesture.current !== g || g.moved) return;
          dropGesture();
          latest.current.openMenu(g.row, g.id);
        }, MENU_MS);
      }, LIFT_MS);
    } else {
      g.timer = window.setTimeout(() => {
        if (gesture.current !== g || g.mode !== 'pending') return;
        dropGesture();
        latest.current.openMenu(g.row, g.id);
      }, LIFT_MS);
    }
  };

  const onRowClick = (e: React.MouseEvent, task: Task) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (ui.selectMode || e.metaKey || e.ctrlKey) ui.select(task.id, 'toggle');
    else if (e.shiftKey) ui.select(task.id, 'range');
    else {
      ui.clearSelection();
      ui.open(task.id);
    }
  };

  const others = drag ? sortedIds.filter((id) => id !== drag.id) : [];
  const dropBefore = drag && !drag.dropping && sortable ? others[drag.over] : undefined;
  const dropAfter = drag && !drag.dropping && sortable && drag.over >= others.length ? others[others.length - 1] : undefined;
  const place = (task: Task) =>
    data.courses.find((c) => c.id === task.courseId)?.name ?? data.taskLists.find((l) => l.id === task.listId)?.name ?? data.projects.find((p) => p.id === task.projectId)?.title;

  return (
    <>
      <ul ref={listRef} className={`tasks ${compact ? 'compact' : ''}`}>
        {sorted.map((task, index) => {
          const done = task.status === 'erledigt';
          const subs = task.subtasks ?? [];
          const isOpen = expanded.has(task.id);
          const dx = swipe?.id === task.id ? swipe.dx : swipeOpen === task.id ? -ACTIONS_WIDTH : 0;
          const lifted = drag?.id === task.id;
          const isChecking = checking.has(task.id);
          const armed = dx > SWIPE_DONE;
          const hint = taskHint(compact ? { ...task, tags: [], repeat: null } : task, showCourse ? place(task) : undefined);
          const when = day && (task.due ?? task.plannedFor) === day ? { text: task.dueTime ?? '', late: false } : taskWhen(task, t);
          const cls = [
            'task',
            done && 'done',
            isChecking && 'checking',
            ui.selected.has(task.id) && 'chosen',
            ui.cursor === task.id && 'cursor',
            lifted && 'lifted-row',
            dropBefore === task.id && 'drop-before',
            dropAfter === task.id && 'drop-after',
            swipe?.id === task.id && 'swiping',
          ].filter(Boolean).join(' ');
          return (
            <li
              key={task.id}
              data-task-id={task.id}
              className={cls}
              style={{ ['--x']: `${dx}px`, ['--pull']: Math.min(1, Math.max(0, -dx / ACTIONS_WIDTH)), ...(lifted ? { transform: `translateY(${drag!.dy}px)` } : {}) } as CSSProperties}
              onPointerDown={(e) => onPointerDown(e, task, index)}
              onContextMenu={(e) => {
                if ((e.target as HTMLElement).closest('input')) return;
                e.preventDefault();
                // Beim Finger entscheidet die Geste oben
                if (!gesture.current && !suppressClick.current) menu.show(e.currentTarget.getBoundingClientRect(), taskMenu(task));
              }}
            >
              {dx < 0 && (
                <div className="task-back">
                  <button type="button" onClick={() => { setSwipeOpen(null); actions.tomorrow([task.id]); }}><i><CalendarArrowDown size={20} aria-hidden="true" /></i>Morgen</button>
                  <button type="button" onClick={() => { setSwipeOpen(null); ui.later([task.id]); }}><i><CalendarClock size={20} aria-hidden="true" /></i>Wann</button>
                  <button type="button" onClick={() => { setSwipeOpen(null); actions.remove([task.id]); }}><i><Trash2 size={20} aria-hidden="true" /></i>Löschen</button>
                </div>
              )}
              <div className="task-front">
                <CheckCircle
                  on={done || isChecking || armed}
                  onClick={() => (done ? actions.reopen([task.id]) : check(task.id))}
                  label={done ? `${task.title} wieder öffnen` : `${task.title} erledigen`}
                />
                {renaming === task.id ? (
                  <input
                    className="grow plain"
                    autoFocus
                    defaultValue={task.title}
                    aria-label="Titel"
                    onBlur={(e) => {
                      if (e.target.value.trim()) update('tasks', task.id, { title: e.target.value.trim() });
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                ) : (
                  <button type="button" className="task-main" onClick={(e) => onRowClick(e, task)} onDoubleClick={() => !compact && setRenaming(task.id)}>
                    <strong><u>{task.title}</u></strong>
                    {hint && <small>{hint}</small>}
                    {task.note && !compact && <small className="task-note">{task.note}</small>}
                  </button>
                )}
                {task.flagged && !done && <Flag size={16} fill="currentColor" className="task-flag" aria-label="markiert" />}
                {(when.text && when.text !== hide) && <time className={when.late ? 'late' : ''}>{when.text}</time>}
                {subs.length > 0 && !compact && (
                  <button
                    type="button"
                    className="icon task-more"
                    onClick={() => setExpanded((s) => { const n = new Set(s); if (n.has(task.id)) n.delete(task.id); else n.add(task.id); return n; })}
                    aria-expanded={isOpen}
                    aria-label={isOpen ? 'Unteraufgaben zuklappen' : 'Unteraufgaben zeigen'}
                  >
                    <ChevronRight size={18} />
                  </button>
                )}
                {!compact && (
                  <span className="task-tools">
                    {!done && <button type="button" className="icon" onClick={() => ui.later([task.id])} aria-label="Auf später verschieben" title="Wann"><Clock size={17} /></button>}
                    {!done && <button type="button" className="icon" onClick={() => actions.startFocus(task)} aria-label="Fokus starten" title="Fokus starten"><Play size={16} /></button>}
                    <button type="button" className="icon" onClick={() => update('tasks', task.id, { flagged: !task.flagged })} aria-label={task.flagged ? 'Markierung entfernen' : 'Markieren'} aria-pressed={!!task.flagged} title={task.flagged ? 'Markierung entfernen' : 'Markieren'}><Flag size={16} fill={task.flagged ? 'currentColor' : 'none'} /></button>
                    {sortable && <span className="icon grip" title="Ziehen zum Verschieben" aria-hidden="true"><GripVertical size={17} /></span>}
                  </span>
                )}
              </div>
              {isOpen && subs.length > 0 && (
                <ul className="task-subs">
                  {subs.map((s) => (
                    <li key={s.id} className={s.done ? 'done' : ''}>
                      <CheckCircle on={s.done} label={`${s.title} ${s.done ? 'wieder öffnen' : 'erledigen'}`} onClick={() => update('tasks', task.id, { subtasks: subs.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) })} />
                      <u>{s.title}</u>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {menu.element}
    </>
  );
}

/** Ein Ziel für gezogene Aufgaben: `target` wie in `dropPatch` */
export const dropTarget = (target: string) => (dropPatch(target, today()) ? { 'data-drop': target } : {});
