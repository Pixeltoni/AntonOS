import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Archive, CalendarDays, CalendarRange, Moon, Sofa, Star, Sun, X } from 'lucide-react';
import { newId, useStore } from '../store';
import type { ID, Priority, Subtask, Task, TaskKind, TaskRepeat, TaskStatus } from '../types';
import { addDays, formatDate, parseDate, today } from '../lib/dates';
import { describeTaskRepeat, dropPatch, formatMinutes, laterDate, parseTags, postponePatch, taskHint, WEEKDAY_SHORT } from '../lib/tasks';
import { liveNotes, noteTitle } from '../lib/notes';
import { Sheet } from './sheet';
import { AddRow, CheckCircle, Choice, Field, Toggle } from './ui';
import { setWhen, whenOf, type When } from '../lib/things';
import { useFocus } from './focus';
import { useToast } from './toast';

export const KINDS: TaskKind[] = ['Aufgabe', 'Lektüre', 'Projekt', 'Bewerbung'];
export const STATUSES: TaskStatus[] = ['offen', 'in Arbeit', 'erledigt'];
const PRIORITIES: { id: Priority; label: string }[] = [
  { id: 'niedrig', label: 'Niedrig' },
  { id: 'mittel', label: 'Normal' },
  { id: 'hoch', label: 'Hoch' },
];
const ESTIMATES = [15, 30, 45, 60, 90, 120, 180];

/* ---------- Gemeinsamer Zustand: Detailpanel und Auswahl ---------- */

interface TaskUI {
  openId: ID | null;
  open(id: ID): void;
  close(): void;
  selected: Set<ID>;
  /** Am Handy: „Auswählen“ ist an, Tippen wählt statt zu öffnen */
  selectMode: boolean;
  setSelectMode(on: boolean): void;
  /** Aufgabe, auf der die Tastatur gerade steht */
  cursor: ID | null;
  setCursor(id: ID | null): void;
  select(id: ID, how: 'only' | 'toggle' | 'range'): void;
  setSelected(ids: ID[]): void;
  clearSelection(): void;
  /** „Später“-Menü für diese Aufgaben öffnen */
  later(ids: ID[]): void;
}

const Ctx = createContext<TaskUI | null>(null);

/** Sichtbare Aufgaben in Bildschirm-Reihenfolge */
export const visibleTaskIds = (): ID[] =>
  [...document.querySelectorAll<HTMLElement>('[data-task-id]')].map((el) => el.dataset.taskId!).filter((id, i, all) => all.indexOf(id) === i);

export function TaskUIProvider({ children }: { children: ReactNode }) {
  const { data } = useStore();
  const [openId, setOpenId] = useState<ID | null>(null);
  const [selected, setSel] = useState<Set<ID>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [cursor, setCursor] = useState<ID | null>(null);
  const [laterIds, setLaterIds] = useState<ID[] | null>(null);

  const select = useCallback((id: ID, how: 'only' | 'toggle' | 'range') => {
    setSel((prev) => {
      if (how === 'only') return new Set([id]);
      if (how === 'toggle') {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }
      const ids = visibleTaskIds();
      const anchor = [...prev].pop() ?? id;
      const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
      return new Set([...prev, ...(a >= 0 ? ids.slice(a, b + 1) : [id])]);
    });
    setCursor(id);
  }, []);

  const value = useMemo<TaskUI>(() => ({
    openId,
    open: (id) => {
      setOpenId(id);
      setCursor(id);
    },
    close: () => setOpenId(null),
    selected,
    selectMode,
    setSelectMode: (on) => {
      setSelectMode(on);
      if (!on) setSel(new Set());
    },
    cursor,
    setCursor,
    select,
    setSelected: (ids) => setSel(new Set(ids)),
    clearSelection: () => setSel(new Set()),
    later: (ids) => setLaterIds(ids.length ? ids : null),
  }), [openId, selected, selectMode, cursor, select]);

  // Seitenwechsel: Panel und Auswahl zurücksetzen
  useEffect(() => {
    const reset = () => {
      setOpenId(null);
      setSel(new Set());
      setSelectMode(false);
    };
    window.addEventListener('hashchange', reset);
    return () => window.removeEventListener('hashchange', reset);
  }, []);

  const task = data.tasks.find((t) => t.id === openId);
  // Gelöschte Aufgabe: Panel schließen
  useEffect(() => {
    if (openId && !task) setOpenId(null);
  }, [openId, task]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {task && <TaskInspector key={task.id} task={task} onClose={() => setOpenId(null)} />}
      {laterIds && <LaterSheet ids={laterIds} onClose={() => setLaterIds(null)} />}
    </Ctx.Provider>
  );
}

export function useTaskUI(): TaskUI {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTaskUI außerhalb des TaskUIProvider');
  return ctx;
}

/* ---------- Aktionen für eine oder mehrere Aufgaben (mit Widerrufen) ---------- */

export function useTaskActions() {
  const { data, update, mutate } = useStore();
  const toast = useToast();
  const focus = useFocus();
  const t = today();
  const find = (ids: ID[]) => data.tasks.filter((x) => ids.includes(x.id));
  const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

  /** Änderungen mit „Widerrufen“: alte Werte werden zurückgeschrieben */
  const patchAll = (ids: ID[], patch: (task: Task) => Partial<Task>, message: string) => {
    const tasks = find(ids);
    if (!tasks.length) return;
    const before = tasks.map((task) => {
      const p = patch(task);
      const old = Object.fromEntries(Object.keys(p).map((k) => [k, task[k as keyof Task]])) as Partial<Task>;
      update('tasks', task.id, p);
      return { id: task.id, old };
    });
    toast.show(message, { label: 'Widerrufen', run: () => before.forEach((b) => update('tasks', b.id, b.old)) });
  };

  return {
    complete: (ids: ID[]) => {
      const open = find(ids).filter((x) => x.status !== 'erledigt');
      patchAll(open.map((x) => x.id), () => ({ status: 'erledigt' }), open.length === 1 ? `„${open[0].title}“ erledigt` : `${open.length} Aufgaben erledigt`);
    },
    reopen: (ids: ID[]) => ids.forEach((id) => update('tasks', id, { status: 'offen' })),
    when: (ids: ID[], when: When, date?: string) =>
      patchAll(ids, () => setWhen(when, t, date), count(ids.length, 'Verschoben', 'Aufgaben verschoben')),
    /** Auf morgen: überfällige Fristen wandern mit, sonst wird für morgen eingeplant */
    tomorrow: (ids: ID[]) =>
      patchAll(ids, (task) => postponePatch(task, addDays(t, 1), t), count(ids.length, 'Auf morgen verschoben', 'Aufgaben auf morgen verschoben')),
    /** Auf einen späteren Tag schieben (zählt für „Aufräumen“ mit) */
    postpone: (ids: ID[], date: string, label: string) =>
      patchAll(ids, (task) => postponePatch(task, date, t), `${ids.length === 1 ? 'Verschoben' : `${ids.length} Aufgaben verschoben`}: ${label}`),
    due: (ids: ID[], date: string | null) => patchAll(ids, () => ({ due: date }), date ? `Frist: ${formatDate(date)}` : 'Frist entfernt'),
    move: (ids: ID[], target: string) => {
      const p = dropPatch(target, t);
      if (p) patchAll(ids, () => p, count(ids.length, 'Verschoben', 'Aufgaben verschoben'));
    },
    flag: (ids: ID[]) => {
      const tasks = find(ids);
      const on = tasks.some((x) => !x.flagged);
      patchAll(ids, () => ({ flagged: on }), on ? 'Markiert' : 'Markierung entfernt');
    },
    remove: (ids: ID[]) => {
      const tasks = find(ids);
      if (!tasks.length) return;
      mutate((d) => ({ ...d, tasks: d.tasks.filter((x) => !ids.includes(x.id)) }));
      toast.show(tasks.length === 1 ? `„${tasks[0].title}“ gelöscht` : `${tasks.length} Aufgaben gelöscht`, {
        label: 'Widerrufen',
        run: () => mutate((d) => ({ ...d, tasks: [...d.tasks, ...tasks.filter((x) => !d.tasks.some((y) => y.id === x.id))] })),
      });
    },
    startFocus: (task: Task) => {
      if (focus.timer.active) {
        toast.show('Es läuft schon ein Fokus-Timer', { label: 'Ansehen', run: () => focus.setOpen(true) });
        return;
      }
      focus.configure({ taskId: task.id, courseId: task.courseId });
      focus.start();
    },
  };
}

/* ---------- „Später“-Menü ---------- */

const dayHint = (d: string) => parseDate(d).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, (dot, i: number, all: string) => (/\d/.test(all[i - 1]) ? dot : ''));

/** Wie in Things: Heute, Heute Abend, Morgen, Wochenende, nächste Woche, Irgendwann oder ein Tag */
function LaterSheet({ ids, onClose }: { ids: ID[]; onClose: () => void }) {
  const { data } = useStore();
  const actions = useTaskActions();
  const t = today();
  const tasks = data.tasks.filter((x) => ids.includes(x.id));
  if (!tasks.length) return null;
  const run = (fn: () => void) => {
    fn();
    onClose();
  };
  const morgen = laterDate('morgen', t);
  const wochenende = laterDate('wochenende', t);
  const woche = laterDate('naechste-woche', t);
  const options: { icon: ReactNode; label: string; hint?: string; act: () => void }[] = [
    { icon: <Star size={22} />, label: 'Heute', act: () => actions.when(ids, 'heute') },
    { icon: <Moon size={22} />, label: 'Heute Abend', act: () => actions.when(ids, 'abends') },
    { icon: <Sun size={22} />, label: 'Morgen', hint: dayHint(morgen), act: () => actions.postpone(ids, morgen, 'morgen') },
    { icon: <Sofa size={22} />, label: 'Am Wochenende', hint: dayHint(wochenende), act: () => actions.postpone(ids, wochenende, 'Wochenende') },
    { icon: <CalendarRange size={22} />, label: 'Nächste Woche', hint: dayHint(woche), act: () => actions.postpone(ids, woche, 'nächste Woche') },
    { icon: <Archive size={22} />, label: 'Irgendwann', hint: 'ohne Datum', act: () => actions.when(ids, 'irgendwann') },
  ];
  return (
    <Sheet title={tasks.length === 1 ? 'Wann?' : `${tasks.length} Aufgaben. Wann?`} onClose={onClose}>
      {tasks.length === 1 && <p className="note">{tasks[0].title}</p>}
      <ul className="list" style={{ ['--inset']: '38px' } as CSSProperties}>
        {options.map((o) => (
          <li key={o.label}><button type="button" className="row-button" onClick={() => run(o.act)}><span className="row-icon">{o.icon}</span><span className="grow">{o.label}</span>{o.hint && <span className="value">{o.hint}</span>}</button></li>
        ))}
        <li>
          <label className="row-button">
            <span className="row-icon"><CalendarDays size={22} aria-hidden="true" /></span>
            <span className="grow">Anderer Tag</span>
            <input type="date" className="value plain" min={addDays(t, 1)} onChange={(e) => e.target.value && run(() => actions.postpone(ids, e.target.value, formatDate(e.target.value)))} aria-label="Tag wählen" />
          </label>
        </li>
      </ul>
    </Sheet>
  );
}

/* ---------- Einzelheiten einer Aufgabe ---------- */

const REPEAT_OPTIONS: { id: TaskRepeat['freq'] | ''; label: string }[] = [
  { id: '', label: 'Nie' },
  { id: 'taeglich', label: 'Alle paar Tage' },
  { id: 'werktags', label: 'Werktags' },
  { id: 'woechentlich', label: 'Wöchentlich' },
  { id: 'zweiwoechentlich', label: 'Alle zwei Wochen' },
  { id: 'monatlich', label: 'Monatlich' },
  { id: 'jaehrlich', label: 'Jährlich' },
];

const WHEN_OPTIONS: { id: When; label: string }[] = [
  { id: '', label: 'Offen' },
  { id: 'heute', label: 'Heute' },
  { id: 'abends', label: 'Heute Abend' },
  { id: 'morgen', label: 'Morgen' },
  { id: 'datum', label: 'An einem Tag' },
  { id: 'irgendwann', label: 'Irgendwann' },
];

/** Blatt mit allem zu einer Aufgabe. Jede Änderung wird sofort gespeichert, einen Knopf dafür gibt es nicht. */
function TaskInspector({ task, onClose }: { task: Task; onClose: () => void }) {
  const { data, update } = useStore();
  const actions = useTaskActions();
  const t = today();
  const [title, setTitle] = useState(task.title);
  const [newSub, setNewSub] = useState('');
  const [newTag, setNewTag] = useState('');
  const set = (patch: Partial<Task>) => update('tasks', task.id, patch);
  const done = task.status === 'erledigt';
  const subs = task.subtasks ?? [];
  const setSubs = (next: Subtask[]) => set({ subtasks: next });
  const when = whenOf(task, t);
  const project = data.projects.find((p) => p.id === task.projectId);
  const place = data.courses.find((c) => c.id === task.courseId)?.name ?? data.taskLists.find((l) => l.id === task.listId)?.name ?? project?.title;
  const listValue = task.listId ? `list:${task.listId}` : task.courseId ? `course:${task.courseId}` : 'course:';
  const places = (data.settings.places ?? []).filter((p) => p.kind === 'ort');
  const summary = [taskHint(task, place), task.spent ? `${formatMinutes(task.spent)} daran gearbeitet` : ''].filter(Boolean).join(', ');

  const addSub = () => {
    if (newSub.trim()) setSubs([...subs, { id: newId(), title: newSub.trim(), done: false }]);
    setNewSub('');
  };
  const addTags = () => {
    const tags = parseTags(newTag);
    if (tags.length) set({ tags: [...new Set([...(task.tags ?? []), ...tags])] });
    setNewTag('');
  };
  const setRepeat = (patch: Partial<TaskRepeat> | null) => set({ repeat: patch === null ? null : { ...(task.repeat ?? { freq: 'woechentlich' }), ...patch } });

  return (
    <Sheet
      title="Aufgabe"
      onClose={onClose}
      onSubmit={onClose}
      foot={done ? undefined : (
        <div className="row fill">
          <button type="button" onClick={() => { onClose(); actions.startFocus(task); }}>Fokus starten</button>
          <button type="button" className="primary" onClick={() => { onClose(); actions.complete([task.id]); }}>Erledigt</button>
        </div>
      )}
      head={(
        <textarea
          className="sheet-name"
          rows={1}
          value={title}
          onChange={(e) => {
            const next = e.target.value.replace(/\n/g, ' ');
            setTitle(next);
            if (next.trim()) set({ title: next });
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
          onBlur={() => !title.trim() && setTitle(task.title)}
          aria-label="Titel"
        />
      )}
    >
      {summary && <p className="note">{summary}</p>}
      <textarea className="sheet-note" rows={1} value={task.note ?? ''} onChange={(e) => set({ note: e.target.value })} placeholder="Notiz" aria-label="Notiz" />

      <ul className="list" style={{ ['--inset']: '42px' } as CSSProperties}>
        {subs.map((s) => (
          <li key={s.id} className={s.done ? 'done' : ''}>
            <CheckCircle on={s.done} onClick={() => setSubs(subs.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))} label={`${s.title} ${s.done ? 'wieder öffnen' : 'erledigen'}`} />
            <input className="grow plain" value={s.title} onChange={(e) => setSubs(subs.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)))} aria-label="Unteraufgabe" />
            <button type="button" className="icon" onClick={() => setSubs(subs.filter((x) => x.id !== s.id))} aria-label="Unteraufgabe entfernen"><X size={17} /></button>
          </li>
        ))}
      </ul>
      <AddRow value={newSub} onChange={setNewSub} onAdd={addSub} placeholder="Unteraufgabe" label="Unteraufgabe hinzufügen" />

      <label>Wann
        <select value={when} onChange={(e) => set(setWhen(e.target.value as When, t, task.plannedFor ?? undefined))}>
          {WHEN_OPTIONS.map((w) => <option key={w.id || 'ohne'} value={w.id}>{w.label}</option>)}
        </select>
      </label>
      {(when === 'datum' || when === 'morgen') && (
        <label>Eingeplant für<input type="date" min={addDays(t, 1)} value={task.plannedFor ?? ''} onChange={(e) => e.target.value && set(setWhen('datum', t, e.target.value))} /></label>
      )}
      <label>Frist<input type="date" value={task.due ?? ''} onChange={(e) => set({ due: e.target.value || null, ...(e.target.value ? {} : { dueTime: '', remind: false }) })} /></label>
      {task.due && <label>Uhrzeit<input type="time" value={task.dueTime ?? ''} onChange={(e) => set({ dueTime: e.target.value })} /></label>}
      {task.due && task.dueTime && <Toggle title="Zur Uhrzeit erinnern" on={!!task.remind} onChange={(remind) => set({ remind })} />}
      <label>Wiederholen
        <select value={task.repeat?.freq ?? ''} onChange={(e) => setRepeat(e.target.value ? { freq: e.target.value as TaskRepeat['freq'] } : null)}>
          {REPEAT_OPTIONS.map((r) => <option key={r.id || 'nie'} value={r.id}>{r.label}</option>)}
        </select>
      </label>
      {task.repeat?.freq === 'taeglich' && (
        <label>Abstand in Tagen<input type="number" min={1} max={365} value={task.repeat.interval ?? 1} onChange={(e) => setRepeat({ interval: Math.max(1, Number(e.target.value) || 1) })} /></label>
      )}
      {task.repeat?.freq === 'woechentlich' && (
        <div className="days" role="group" aria-label="Wochentage">
          {WEEKDAY_SHORT.map((d, i) => {
            const on = task.repeat!.days?.includes(i + 1) ?? false;
            return (
              <button
                key={d} type="button" className={on ? 'selected' : ''} aria-pressed={on}
                onClick={() => {
                  const days = task.repeat!.days ?? [];
                  setRepeat({ days: on ? days.filter((x) => x !== i + 1) : [...days, i + 1].sort() });
                }}
              >
                {d}
              </button>
            );
          })}
        </div>
      )}
      {task.repeat && (
        <Toggle
          title="Ab dem Abhaken zählen" on={!!task.repeat.afterDone} onChange={(afterDone) => setRepeat({ afterDone })}
          text={`${describeTaskRepeat(task.repeat, task.due ?? task.plannedFor ?? null)}. Nach dem Abhaken erscheint die nächste.`}
        />
      )}
      <label>Liste
        <select value={listValue} onChange={(e) => set(dropPatch(e.target.value, t) ?? {})}>
          <option value="course:">Ohne Liste</option>
          {data.courses.length > 0 && <optgroup label="Studium">{data.courses.map((c) => <option key={c.id} value={`course:${c.id}`}>{c.name}</option>)}</optgroup>}
          {data.taskLists.length > 0 && <optgroup label="Meine Listen">{data.taskLists.map((l) => <option key={l.id} value={`list:${l.id}`}>{l.name}</option>)}</optgroup>}
        </select>
      </label>
      {data.projects.length > 0 && (
        <label>Projekt
          <select value={task.projectId ?? ''} onChange={(e) => set({ projectId: e.target.value || null, section: undefined })}>
            <option value="">Keins</option>
            {data.projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </label>
      )}
      {(project?.sections?.length ?? 0) > 0 && (
        <label>Abschnitt
          <select value={task.section ?? ''} onChange={(e) => set({ section: e.target.value || undefined })}>
            <option value="">Ohne Abschnitt</option>
            {project!.sections!.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
      )}
      <Field title="Wichtigkeit" wrap>
        <div className="grow"><Choice label="Wichtigkeit" value={task.priority} options={PRIORITIES.map((p) => [p.id, p.label] as const)} onChange={(priority) => set({ priority })} /></div>
      </Field>
      <Field title="Aufwand" wrap>
        <div className="chips" role="group" aria-label="Aufwand">
          {ESTIMATES.map((m) => <button key={m} type="button" className={task.estimate === m ? 'selected' : ''} aria-pressed={task.estimate === m} onClick={() => set({ estimate: task.estimate === m ? undefined : m })}>{formatMinutes(m)}</button>)}
        </div>
      </Field>
      <Toggle title="Markiert" on={!!task.flagged} onChange={(flagged) => set({ flagged })} />
      <Field title="Tags" wrap>
        <div className="chips">
          {(task.tags ?? []).map((tag) => (
            <button key={tag} type="button" className="with-icon" onClick={() => set({ tags: task.tags!.filter((x) => x !== tag) })} aria-label={`Tag ${tag} entfernen`}>@{tag}<X size={15} aria-hidden="true" /></button>
          ))}
          <input className="chip-input" placeholder="Neuer Tag" value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ',') && (e.preventDefault(), addTags())} onBlur={addTags} aria-label="Neuer Tag" />
        </div>
      </Field>
      <NoteLink task={task} />
      {places.length > 0 && (
        <label>Am Ort erinnern
          <select value={task.placeId ?? ''} onChange={(e) => set({ placeId: e.target.value || null })}>
            <option value="">Nein</option>
            {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <label>Art<select value={task.kind} onChange={(e) => set({ kind: e.target.value as TaskKind })}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
      <label>Stand<select value={task.status} onChange={(e) => set({ status: e.target.value as TaskStatus })}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
      <button type="button" className="row-button ruled danger" onClick={() => actions.remove([task.id])}>Aufgabe löschen</button>
    </Sheet>
  );
}

/** Verknüpfte Notiz einer Aufgabe: öffnen, lösen, eine wählen oder neu anlegen */
function NoteLink({ task }: { task: Task }) {
  const { data, add, update } = useStore();
  const notes = liveNotes(data.notes).sort((a, b) => b.updated.localeCompare(a.updated));
  const note = notes.find((n) => n.id === task.noteId);
  const set = (noteId: ID | null) => update('tasks', task.id, { noteId, noteLine: undefined });
  const create = () => {
    const id = add('notes', { title: task.title, courseId: task.courseId, content: '', updated: new Date().toISOString() });
    set(id);
    location.hash = `#/notizen/${id}`;
  };
  if (note) {
    return (
      <Field title="Notiz" text={noteTitle(note)}>
        <span className="row">
          <a className="small-pill" href={`#/notizen/${note.id}`}>Öffnen</a>
          <button type="button" className="icon" onClick={() => set(null)} aria-label="Notiz lösen" title="Notiz lösen"><X size={18} /></button>
        </span>
      </Field>
    );
  }
  return (
    <label>Notiz verknüpfen
      <select value="" onChange={(e) => (e.target.value === '+' ? create() : e.target.value && set(e.target.value))}>
        <option value="">Keine</option>
        <option value="+">Neue Notiz anlegen</option>
        {notes.slice(0, 60).map((n) => <option key={n.id} value={n.id}>{noteTitle(n)}</option>)}
      </select>
    </label>
  );
}
