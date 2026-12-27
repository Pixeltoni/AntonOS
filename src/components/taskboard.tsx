import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Archive, ArrowLeft, ArrowRight, Check, Clock, RotateCcw, Sun, X } from 'lucide-react';
import { useStore } from '../store';
import type { ID, Task, TaskStatus } from '../types';
import { relativeLabel, today } from '../lib/dates';
import { isStale, listTasks, planCandidates, sortTasks, taskHint, taskWhen, tidyPatch } from '../lib/tasks';
import { setWhen } from '../lib/things';
import { amount, onDate, word } from '../lib/headline';
import { tap } from '../lib/haptics';
import { Full, FullDone, Key, Segments } from './full';
import { useTaskActions, useTaskUI } from './taskui';
import { Sheet } from './sheet';

/** Name der Liste oder des Kurses einer Aufgabe */
function useListOf() {
  const { data } = useStore();
  return (task: Task) => data.courses.find((c) => c.id === task.courseId)?.name ?? data.taskLists.find((l) => l.id === task.listId)?.name;
}

/* ---------- Board ---------- */

const COLUMNS: { status: TaskStatus; label: string }[] = [
  { status: 'offen', label: 'Offen' },
  { status: 'in Arbeit', label: 'In Arbeit' },
  { status: 'erledigt', label: 'Erledigt' },
];

/**
 * Board-Ansicht: Spalten Offen, In Arbeit, Erledigt (heute).
 * Am Computer per Ziehen, sonst mit den Pfeilen auf der Karte weiterschieben.
 */
export function TaskBoard({ tasks, done }: { tasks: Task[]; done: Task[] }) {
  const { update } = useStore();
  const ui = useTaskUI();
  const actions = useTaskActions();
  const listOf = useListOf();
  const t = today();
  const [over, setOver] = useState<TaskStatus | null>(null);
  const items = (status: TaskStatus) => (status === 'erledigt' ? done : sortTasks(tasks.filter((x) => x.status === status)));
  const move = (id: ID, status: TaskStatus) => {
    const task = [...tasks, ...done].find((x) => x.id === id);
    if (!task || task.status === status) return;
    if (status === 'erledigt') actions.complete([id]);
    else update('tasks', id, { status });
  };

  return (
    <div className="board">
      {COLUMNS.map((col, ci) => {
        const list = items(col.status);
        const prev = COLUMNS[ci - 1];
        const next = COLUMNS[ci + 1];
        return (
          <section
            key={col.status}
            className={over === col.status ? 'drop-over' : ''}
            aria-label={col.label}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(col.status);
            }}
            onDragLeave={() => setOver((o) => (o === col.status ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const id = e.dataTransfer.getData('text/plain');
              if (id) move(id, col.status);
            }}
          >
            <h3>{col.label}<span className="muted">{list.length}</span></h3>
            {list.length === 0 && <p className="note">{col.status === 'erledigt' ? 'Heute noch nichts erledigt.' : 'Leer.'}</p>}
            {list.map((task) => {
              const hint = [taskWhen(task, t).text, taskHint({ ...task, status: 'offen' }, listOf(task))].filter(Boolean).join(', ');
              return (
                <article
                  key={task.id}
                  className={`board-card ${col.status === 'erledigt' ? 'done' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', task.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                >
                  <button type="button" onClick={() => ui.open(task.id)}><strong>{task.title}</strong>{hint && <small>{hint}</small>}</button>
                  <span className="board-moves">
                    {prev && (
                      <button type="button" className="icon" onClick={() => (col.status === 'erledigt' ? actions.reopen([task.id]) : move(task.id, prev.status))} aria-label={`Zurück nach „${prev.label}“`} title={`Nach „${prev.label}“`}>
                        {col.status === 'erledigt' ? <RotateCcw size={16} /> : <ArrowLeft size={17} />}
                      </button>
                    )}
                    {next && (
                      <button type="button" className="icon" onClick={() => move(task.id, next.status)} aria-label={`Weiter nach „${next.label}“`} title={`Nach „${next.label}“`}>
                        {next.status === 'erledigt' ? <Check size={17} /> : <ArrowRight size={17} />}
                      </button>
                    )}
                  </span>
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

/* ---------- Tag planen ---------- */

type Choice = 'heute' | 'spaeter' | 'irgendwann';

/** Ab dieser Strecke (px) entscheidet Wischen */
const DECIDE = 90;

/**
 * Morgens durch die Aufgaben gehen, die noch nicht für heute dran sind, eine nach der anderen:
 * nach rechts (oder „Heute“) einplanen, nach links „Später“, oder „Irgendwann“.
 */
export function PlanDay({ onClose }: { onClose: () => void }) {
  const { data, update } = useStore();
  const listOf = useListOf();
  const t = today();
  const [queue] = useState(() => planCandidates(listTasks(data.tasks), t).map((x) => x.id));
  const [index, setIndex] = useState(0);
  const [stats, setStats] = useState<Record<Choice, number>>({ heute: 0, spaeter: 0, irgendwann: 0 });
  const [leaving, setLeaving] = useState<Choice | null>(null);
  const [dx, setDx] = useState(0);
  const drag = useRef<{ x0: number; id: number } | null>(null);
  const task = data.tasks.find((x) => x.id === queue[index]);

  const choose = (choice: Choice) => {
    if (!task || leaving) return;
    tap();
    setLeaving(choice);
    setDx(0);
    window.setTimeout(() => {
      if (choice === 'heute') update('tasks', task.id, setWhen('heute', t));
      if (choice === 'irgendwann') update('tasks', task.id, setWhen('irgendwann', t));
      setStats((s) => ({ ...s, [choice]: s[choice] + 1 }));
      setIndex((i) => i + 1);
      setLeaving(null);
    }, 260);
  };
  const latest = useRef(choose);
  latest.current = choose;

  useEffect(() => {
    const keys: Record<string, Choice> = { ArrowRight: 'heute', ArrowLeft: 'spaeter', ArrowDown: 'irgendwann' };
    const onKey = (e: KeyboardEvent) => {
      if (!keys[e.key]) return;
      e.preventDefault();
      latest.current(keys[e.key]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!task) {
    const rest = [stats.spaeter && `${stats.spaeter} auf später`, stats.irgendwann && `${stats.irgendwann} auf irgendwann`].filter(Boolean).join(', ');
    return (
      <FullDone
        label="Tag planen" onClose={onClose}
        text={queue.length ? ['Dein Tag steht.', `${amount(stats.heute, 'Aufgabe', 'Aufgaben')} neu für heute${rest ? `, ${rest}` : ''}.`] : ['Nichts zu planen.', 'Alle offenen Aufgaben haben schon ihren Tag.']}
      />
    );
  }

  const note = task.noteId ? data.notes.find((n) => n.id === task.noteId && !n.deletedAt) : undefined;
  const state = task.someday ? 'liegt in „Irgendwann“' : task.due ? `Frist ${onDate(task.due, t)}${task.dueTime ? ` um ${task.dueTime}` : ''}` : task.plannedFor ? `eingeplant ${onDate(task.plannedFor, t)}` : 'noch ohne Tag';
  const hint = taskHint(task, listOf(task));

  return (
    <Full label="Tag planen" onClose={onClose} corner={<Segments count={queue.length} at={index} />}>
      <div className="full-page">
        <p className="note">Kommt das heute dran?</p>
        <div
          key={task.id}
          className={`decide ${leaving ? `to-${leaving}` : ''} ${dx ? 'grabbed' : ''}`}
          style={{ ['--x' as string]: `${dx}px` }}
          onPointerDown={(e: ReactPointerEvent<HTMLElement>) => {
            drag.current = { x0: e.clientX, id: e.pointerId };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => drag.current?.id === e.pointerId && setDx(e.clientX - drag.current.x0)}
          onPointerUp={(e) => {
            if (drag.current?.id !== e.pointerId) return;
            drag.current = null;
            if (dx > DECIDE) choose('heute');
            else if (dx < -DECIDE) choose('spaeter');
            else setDx(0);
          }}
          onPointerCancel={() => { drag.current = null; setDx(0); }}
        >
          <h2 className="headline">{task.title.replace(/[.!?]$/, '')}. <span className="quiet">{state.replace(/^./, (c) => c.toUpperCase())}.</span></h2>
          {hint && <p className="note">{hint}</p>}
          {(task.note || note) && <p className="note">{task.note || note!.title}</p>}
          <span className="decide-mark" aria-hidden="true">{dx > 40 ? 'Heute' : dx < -40 ? 'Später' : ''}</span>
        </div>
        <div className="keys" role="group" aria-label="Entscheiden">
          <Key icon={<Clock size={24} />} onClick={() => choose('spaeter')}>Später</Key>
          <Key icon={<Sun size={25} />} main onClick={() => choose('heute')}>Heute</Key>
          <Key icon={<Archive size={24} />} onClick={() => choose('irgendwann')}>Irgendwann</Key>
        </div>
      </div>
    </Full>
  );
}

/* ---------- Aufräumen ---------- */

const HIDE_KEY = 'antonos:aufraeumen-aus';

/** Hinweis auf Aufgaben, die man ewig vor sich herschiebt – mit „Aufräumen“ */
export function StaleBox() {
  const { data } = useStore();
  const t = today();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === t;
    } catch {
      return false;
    }
  });
  const stale = listTasks(data.tasks).filter((x) => isStale(x, t));
  if (!open && (!stale.length || hidden)) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(HIDE_KEY, t);
    } catch {
      // egal
    }
  };
  return (
    <>
      <div className="alert" role="status">
        <span className="grow">{stale.length === 1 ? 'Eine Aufgabe schiebst' : `${word(stale.length)} Aufgaben schiebst`} du schon länger vor dir her.</span>
        <button type="button" className="small-pill" onClick={() => setOpen(true)}>Aufräumen</button>
        <button type="button" className="icon" onClick={hide} aria-label="Für heute ausblenden" title="Für heute ausblenden"><X size={18} /></button>
      </div>
      {open && <TidySheet onClose={() => setOpen(false)} />}
    </>
  );
}

function TidySheet({ onClose }: { onClose: () => void }) {
  const { data, update } = useStore();
  const actions = useTaskActions();
  const listOf = useListOf();
  const t = today();
  const stale = listTasks(data.tasks).filter((x) => isStale(x, t));
  return (
    <Sheet title="Aufräumen" onClose={onClose}>
      <p className="note">{stale.length ? 'Sei ehrlich: heute machen, ohne Tag parken oder loslassen.' : 'Alles aufgeräumt.'}</p>
      <ul className="list">
        {stale.map((x) => {
          const why = (x.postponed ?? 0) >= 3 ? `${x.postponed}-mal verschoben` : x.due ? `seit ${relativeLabel(x.due, t).replace('vor ', '')} überfällig` : '';
          return (
            <li key={x.id} className="col">
              <span className="grow"><strong>{x.title}</strong><small>{[listOf(x), why].filter(Boolean).join(', ')}</small></span>
              <span className="row fill">
                <button type="button" onClick={() => update('tasks', x.id, tidyPatch(x, 'heute', t))}>Heute</button>
                <button type="button" onClick={() => update('tasks', x.id, tidyPatch(x, 'irgendwann', t))}>Parken</button>
                <button type="button" className="danger" onClick={() => actions.remove([x.id])}>Löschen</button>
              </span>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
