import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Archive, CalendarClock, Check, CheckCheck, Columns3, Flag, FolderInput, History, Keyboard, List, ListChecks, Pencil, Sunrise, Trash2, X } from 'lucide-react';
import { useStore } from '../store';
import type { ID, Task } from '../types';
import { addDays, longDate, parseDate, today } from '../lib/dates';
import { TaskEmpty, TaskForm, TaskList } from '../components/TaskList';
import { useTaskActions, useTaskUI, visibleTaskIds } from '../components/taskui';
import { useCalendarEntries } from '../components/calendar';
import { DayStrip } from '../components/calviews';
import { PlanDay, StaleBox, TaskBoard } from '../components/taskboard';
import { inSomeday, inToday, logbook } from '../lib/things';
import { collectTags, listTasks, doneToday, freeMinutes, groupUpcoming, matchesQuery, sortTasks, upcomingDate } from '../lib/tasks';
import { amount, inline, onDate, stripEmoji, tasksLine, todayLine, type Line } from '../lib/headline';
import { isTimedOn, onDay, sortEntries, toMin } from '../lib/calendar';
import { DoneTower } from '../components/fun';
import { useDelete } from '../components/undo';
import { askText } from '../components/dialog';
import { Float } from '../components/float';
import { MoreButton, type MenuEntry } from '../components/pressmenu';
import { readLocal, useMedia, useWide, writeLocal } from '../components/nav';
import { Sheet } from '../components/sheet';
import { AddRow, Choice, PageHeader, Panel, Row } from '../components/ui';

const open = (t: Task) => t.status !== 'erledigt';

/** Eine Liste: Adresse (`#/aufgaben/<id>`), Name und was hineingehört */
interface ListInfo {
  id: string;
  label: string;
  filter: (t: Task) => boolean;
  /** Ablageziel beim Ziehen */
  drop?: string;
}

const TABS = [['heute', 'Heute'], ['bald', 'Bald'], ['alle', 'Alle'], ['listen', 'Listen']] as const;
type Tab = (typeof TABS)[number][0];

/** Zuletzt gewählter Tab, damit der Weg zurück aus einer Liste wieder dort landet */
let lastTab: Tab = 'heute';

/** Liste oder Board – gemerkt auf diesem Gerät */
const VIEW_KEY = 'antonos:aufgaben-ansicht';

const LIST_COLORS = ['#007AFF', '#34C759', '#FF9500', '#FF2D55', '#AF52DE', '#5856D6', '#30B0C7', '#A2845E'];

const dayLabel = (d: string, t: string) =>
  d === t ? 'Heute' : d === addDays(t, 1) ? 'Morgen' : parseDate(d).toLocaleDateString('de-DE', { weekday: 'long' });

function useLists() {
  const { data } = useStore();
  const smart: ListInfo[] = [
    { id: 'markiert', label: 'Markiert', filter: (t) => open(t) && !!t.flagged, drop: 'smart:markiert' },
    { id: 'irgendwann', label: 'Irgendwann', filter: inSomeday, drop: 'smart:irgendwann' },
    { id: 'erledigt', label: 'Logbuch', filter: (t) => !open(t) },
  ];
  const courses: ListInfo[] = data.courses.map((c) => ({ id: `kurs-${c.id}`, label: c.name, filter: (t) => open(t) && t.courseId === c.id, drop: `course:${c.id}` }));
  const own: ListInfo[] = data.taskLists.map((l) => ({ id: `liste-${l.id}`, label: l.name, filter: (t) => open(t) && t.listId === l.id, drop: `list:${l.id}` }));
  const loose: ListInfo = { id: 'ohne-liste', label: 'Ohne Liste', filter: (t) => open(t) && t.courseId === null && !t.listId, drop: 'course:' };
  return { smart, courses, own: [...own, loose], all: [...smart, ...courses, ...own, loose] };
}

/** Aufgaben: Heute, Bald, Alle und die eigenen Listen (`param`, eigene Unterseiten) */
export function Tasks({ param }: { param: string | null }) {
  const { data, update } = useStore();
  const del = useDelete();
  const ui = useTaskUI();
  const actions = useTaskActions();
  const entries = useCalendarEntries();
  const lists = useLists();
  const [tab, setTabState] = useState<Tab>(lastTab);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [moving, setMoving] = useState(false);
  const [board, setBoard] = useState(() => readLocal(VIEW_KEY) === 'board');
  const wide = useWide();
  const mouse = useMedia('(hover: hover)');
  const t = today();
  const list = param ? lists.all.find((l) => l.id === param) : undefined;
  // Am großen Bildschirm stehen die Listen immer daneben
  const at: Tab | 'liste' = list ? 'liste' : wide && tab === 'listen' ? 'alle' : tab;
  const setTab = (next: Tab) => {
    lastTab = next;
    setTabState(next);
    setQuery('');
    setTag(null);
    ui.setSelectMode(false);
  };

  const pool = listTasks(data.tasks);
  const inList = list?.filter ?? (at === 'heute' ? (x: Task) => inToday(x, t) : at === 'bald' ? (x: Task) => upcomingDate(x, t) !== null : (x: Task) => open(x) && !x.someday);
  const base = pool.filter(inList);
  const tags = collectTags(base);
  const matches = (x: Task) => matchesQuery(x, query) && (!tag || (x.tags ?? []).includes(tag));
  const tasks = base.filter(matches);
  const filtered = !!query || !!tag;
  const canBoard = at === 'heute' || at === 'alle' || (!!list && list.id !== 'erledigt');
  const showBoard = canBoard && board;
  const courseId = list?.id.startsWith('kurs-') ? list.id.slice(5) : null;
  const ownList = data.taskLists.find((l) => `liste-${l.id}` === list?.id);

  // Tastatur: Pfeile, Leertaste, N, T, E, M, F, Entf, ?
  const keyState = useRef({ ui, actions });
  keyState.current = { ui, actions };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]');
      if (typing || document.querySelector('.modal-backdrop, .full, .press, .spotlight')) return;
      const { ui: u, actions: act } = keyState.current;
      const ids = visibleTaskIds();
      const targets = u.selected.size ? [...u.selected] : u.cursor && ids.includes(u.cursor) ? [u.cursor] : [];
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        u.setSelected(ids);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const go = (dir: 1 | -1) => {
        if (!ids.length) return;
        const i = u.cursor ? ids.indexOf(u.cursor) : -1;
        const next = ids[Math.max(0, Math.min(ids.length - 1, i < 0 ? 0 : i + dir))];
        if (e.shiftKey) u.select(next, 'toggle');
        else {
          u.setSelected([next]);
          u.setCursor(next);
        }
        document.querySelector(`[data-task-id="${next}"]`)?.scrollIntoView({ block: 'nearest' });
      };
      const handled = () => e.preventDefault();
      switch (e.key) {
        case 'ArrowDown': handled(); go(1); break;
        case 'ArrowUp': handled(); go(-1); break;
        case ' ': if (targets.length) { handled(); act.complete(targets); } break;
        case 'Enter': if (targets.length === 1) { handled(); u.open(targets[0]); } break;
        case 'n': case 'N': handled(); document.querySelector<HTMLInputElement>('main .add-row input')?.focus(); break;
        case 't': case 'T': if (targets.length) { handled(); act.when(targets, 'heute'); } break;
        case 'e': case 'E': if (targets.length) { handled(); act.when(targets, 'abends'); } break;
        case 'm': case 'M': if (targets.length) { handled(); act.tomorrow(targets); } break;
        case 'i': case 'I': if (targets.length) { handled(); act.when(targets, 'irgendwann'); } break;
        case 'f': case 'F': if (targets.length) { handled(); act.flag(targets); } break;
        case 'Backspace': case 'Delete': if (targets.length) { handled(); act.remove(targets); u.clearSelection(); } break;
        case 'Escape': if (u.selected.size || u.selectMode) { u.setSelectMode(false); u.clearSelection(); } break;
        case '?': handled(); setHelp((h) => !h); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const count = (fn: (task: Task) => boolean) => pool.filter(fn).length;
  const names = (all: Task[]) => sortTasks(all).map((x) => x.title);
  const line = (): Line => {
    if (at === 'heute') return todayHead(base, pool, entries, t);
    if (at === 'bald') {
      const next = groupUpcoming(base, t).find((g) => g.date && g.date >= t && g.tasks.length);
      return base.length ? [`${amount(base.length, 'Aufgabe', 'Aufgaben')} mit Termin.`, next && `Als Nächstes ${onDate(next.date!, t)}: ${inline(next.tasks[0].title)}.`] : ['Nichts geplant.', 'Aufgaben mit Frist oder Tag stehen hier.'];
    }
    if (list?.id === 'erledigt') return base.length ? [`${base.length} erledigt.`, 'Alles, was schon hinter dir liegt.'] : ['Noch nichts erledigt.', 'Hier sammelt sich, was du abhakst.'];
    if (list) return base.length ? [`${amount(base.length, 'offene Aufgabe', 'offene Aufgaben')}.`, `Oben steht: ${inline(names(base)[0])}.`] : [`Nichts in „${list.label}“.`, list.id === 'markiert' ? 'Halt eine Aufgabe gedrückt, um sie zu markieren.' : undefined];
    return tasksLine(count((x) => open(x) && !x.someday), names(pool.filter((x) => inToday(x, t))));
  };

  const rename = async () => {
    const name = await askText({ title: 'Liste umbenennen', label: 'Name', value: ownList!.name, submit: 'Sichern' });
    if (name?.trim()) update('taskLists', ownList!.id, { name: name.trim() });
  };
  const menu: MenuEntry[] = [
    ...(at === 'heute' ? [{ label: 'Tag planen', icon: <Sunrise size={22} />, run: () => setPlanning(true) }] : []),
    ...(at !== 'listen' ? [{ label: ui.selectMode ? 'Auswahl beenden' : 'Auswählen', icon: <ListChecks size={22} />, run: () => ui.setSelectMode(!ui.selectMode) }] : []),
    ...(canBoard ? [{ label: board ? 'Als Liste zeigen' : 'Als Board zeigen', icon: board ? <List size={22} /> : <Columns3 size={22} />, run: () => { setBoard(!board); writeLocal(VIEW_KEY, board ? 'liste' : 'board'); } }] : []),
    ...(ownList ? [
      { label: 'Umbenennen', icon: <Pencil size={22} />, section: true, run: () => void rename() },
      { label: 'Liste löschen', icon: <Trash2 size={22} />, danger: true, run: () => { location.hash = '#/aufgaben'; del('taskLists', ownList.id, `Liste „${ownList.name}“`); } },
    ] : []),
    ...(mouse ? [{ label: 'Tastenkürzel', icon: <Keyboard size={22} />, section: true, run: () => setHelp(true) }] : []),
  ];

  const selected = [...ui.selected].filter((id) => data.tasks.some((x) => x.id === id));
  const doneHere = showBoard ? pool.filter((x) => x.status === 'erledigt' && x.completedAt === t && inList({ ...x, status: 'offen' }) && matches(x)) : [];

  return (
    <div className={wide ? 'with-aside' : 'stack'}>
      <div className="stack">
        <PageHeader
          title={list?.label ?? 'Aufgaben'} quiet={list ? list.label : longDate(t)} headline={line()} actions={menu.length > 0 && <MoreButton label="Mehr" entries={menu} />}
          tools={!list && <Choice label="Welche Aufgaben" value={at as Tab} options={wide ? TABS.slice(0, 3) : TABS} onChange={setTab} />}
        />
        {at === 'listen' ? <ListsNav /> : (
          <>
            {(at === 'alle' || list?.id === 'erledigt') && (
              <label className="search-field"><input type="search" placeholder="Suchen" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Aufgaben durchsuchen" /></label>
            )}
            {tags.length > 0 && at !== 'heute' && (
              <div className="chips" role="group" aria-label="Nach Tag filtern">
                {tags.map((x) => <button key={x} type="button" className={tag === x ? 'selected' : ''} onClick={() => setTag(tag === x ? null : x)} aria-pressed={tag === x}>@{x}</button>)}
              </div>
            )}
            {at === 'heute' && !filtered && <StaleBox />}
            {list?.id !== 'erledigt' && (
              <TaskForm
                courseId={courseId}
                defaults={{ flagged: list?.id === 'markiert', plannedFor: at === 'heute' ? t : undefined, someday: list?.id === 'irgendwann', listId: ownList?.id }}
              />
            )}
            {showBoard ? (
              <TaskBoard tasks={tasks} done={doneHere} />
            ) : at === 'heute' ? (
              <TodayView tasks={tasks} />
            ) : at === 'bald' ? (
              <UpcomingView tasks={tasks} entries={entries} />
            ) : list?.id === 'erledigt' ? (
              <>
                {!filtered && <DoneTower />}
                {logbook(tasks, t).map((g) => <Panel key={g.date || 'frueher'} title={g.label}><TaskList tasks={g.tasks} sortable={false} /></Panel>)}
              </>
            ) : (
              <TaskList tasks={tasks} showCourse={!courseId && !ownList} hide={list?.id === 'irgendwann' ? 'irgendwann' : undefined} emptyText={filtered ? 'Nichts gefunden.' : 'Tipp oben, was zu tun ist.'} />
            )}
          </>
        )}
      </div>
      {wide && <aside><ListsNav current={list?.id} /></aside>}

      {(selected.length > 0 || ui.selectMode) && (
        <Float label="Ausgewählte Aufgaben">
          <strong className="grow">{selected.length || 'Keine'} gewählt</strong>
          <button type="button" className="icon" disabled={!selected.length} onClick={() => { actions.complete(selected); ui.clearSelection(); }} aria-label="Erledigt" title="Erledigt"><Check size={21} /></button>
          <button type="button" className="icon" disabled={!selected.length} onClick={() => ui.later(selected)} aria-label="Wann" title="Wann"><CalendarClock size={20} /></button>
          <button type="button" className="icon" disabled={!selected.length} onClick={() => setMoving(true)} aria-label="In eine Liste" title="In eine Liste"><FolderInput size={20} /></button>
          <button type="button" className="icon" disabled={!selected.length} onClick={() => actions.flag(selected)} aria-label="Markieren" title="Markieren"><Flag size={19} /></button>
          <button type="button" className="icon" disabled={!selected.length} onClick={() => { actions.remove(selected); ui.clearSelection(); }} aria-label="Löschen" title="Löschen"><Trash2 size={20} /></button>
          <button type="button" className="icon" onClick={() => { ui.setSelectMode(false); ui.clearSelection(); }} aria-label="Auswahl beenden" title="Auswahl beenden"><X size={21} /></button>
        </Float>
      )}
      {moving && <MoveSheet ids={selected} onClose={() => setMoving(false)} />}
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
      {planning && <PlanDay onClose={() => setPlanning(false)} />}
    </div>
  );
}

/** Alle Listen mit der Zahl offener Aufgaben. Am Computer stehen sie immer daneben und nehmen gezogene Aufgaben an. */
function ListsNav({ current }: { current?: string }) {
  const { data, add } = useStore();
  const lists = useLists();
  const [name, setName] = useState('');
  const pool = listTasks(data.tasks);
  const icons = { markiert: <Flag size={21} />, irgendwann: <Archive size={21} />, erledigt: <History size={21} /> } as Record<string, React.ReactNode>;
  const row = (l: ListInfo) => (
    <Row
      key={l.id} href={`#/aufgaben/${l.id}`} title={stripEmoji(l.label)} icon={icons[l.id]} aria-current={l.id === current ? 'page' : undefined} data-drop={l.drop}
      value={l.id === 'erledigt' ? undefined : pool.filter(l.filter).length || undefined}
    />
  );
  return (
    <div className="stack">
      <ul className="list" style={{ ['--inset']: '38px' } as CSSProperties}>{lists.smart.map(row)}</ul>
      {lists.courses.length > 0 && <Panel title="Studium"><ul className="list">{lists.courses.map(row)}</ul></Panel>}
      <Panel title="Meine Listen">
        <ul className="list">{lists.own.map(row)}</ul>
        <AddRow
          value={name} onChange={setName} placeholder="Neue Liste" label="Liste anlegen"
          onAdd={() => {
            const id = add('taskLists', { name: name.trim(), color: LIST_COLORS[data.taskLists.length % LIST_COLORS.length] });
            setName('');
            location.hash = `#/aufgaben/liste-${id}`;
          }}
        />
      </Panel>
    </div>
  );
}

type Entries = ReturnType<typeof useCalendarEntries>;

function todayHead(tasks: Task[], pool: Task[], entries: Entries, t: string): Line {
  const now = new Date();
  const busy = entries
    .filter((e) => e.kind !== 'task' && e.kind !== 'project' && isTimedOn(e, t))
    .map((e) => [toMin(e.time), e.endTime ? toMin(e.endTime) : toMin(e.time) + 60] as [number, number]);
  return todayLine({
    open: tasks.length,
    done: doneToday(pool, t).length,
    planned: tasks.reduce((s, x) => s + (x.estimate ?? 0), 0),
    free: freeMinutes(busy, Math.max(now.getHours() * 60 + now.getMinutes(), 8 * 60), 22 * 60),
  });
}

/** „Heute“: Überfälliges, der Tag, der Abend und zuletzt, was schon erledigt ist */
function TodayView({ tasks }: { tasks: Task[] }) {
  const { data } = useStore();
  const actions = useTaskActions();
  const t = today();
  const overdue = tasks.filter((x) => x.due !== null && x.due < t);
  const rest = tasks.filter((x) => !overdue.includes(x));
  const day = rest.filter((x) => !x.evening);
  const evening = rest.filter((x) => x.evening);
  const done = doneToday(listTasks(data.tasks), t);
  return (
    <>
      {day.length > 0 && <TaskList tasks={day} day={t} />}
      {evening.length > 0 && <Panel title="Heute Abend"><TaskList tasks={evening} day={t} hide="abends" /></Panel>}
      {overdue.length > 0 && (
        <Panel title="Überfällig" actions={<button type="button" className="more" onClick={() => actions.due(overdue.map((x) => x.id), t)}>alles auf heute</button>}>
          <TaskList tasks={overdue} />
        </Panel>
      )}
      {done.length > 0 && (
        <details className="panel">
          <summary><CheckCheck size={20} aria-hidden="true" />Erledigt<span className="value">{done.length}</span></summary>
          <TaskList tasks={done} sortable={false} day={t} />
        </details>
      )}
    </>
  );
}

/** „Bald“: die nächsten sieben Tage als Leiste, darunter Termine und Aufgaben nach Tagen */
function UpcomingView({ tasks, entries }: { tasks: Task[]; entries: Entries }) {
  const t = today();
  const week = Array.from({ length: 7 }, (_, i) => addDays(t, i));
  const eventsOn = (d: string) => sortEntries(entries.filter((e) => e.kind !== 'task' && e.kind !== 'project' && onDay(e, d)));
  const groups = groupUpcoming(tasks, t, week.filter((d) => eventsOn(d).length > 0));
  // Eine Aufgabe zählt für den Strich wie eine Stunde
  const load = week.map((d) => 60 * (tasks.filter((x) => upcomingDate(x, t) === d).length + eventsOn(d).length));
  return (
    <>
      <DayStrip days={week} load={load} onPick={(d) => document.getElementById(`tag-${d}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} drop={(d) => `day:${d}`} />
      {groups.length === 0 && <TaskEmpty text="Nichts geplant." />}
      {groups.map((g) => (
        <section key={g.key} id={g.date ? `tag-${g.date}` : undefined} className="panel day-group">
          <div className="panel-head">
            <h2>{g.date ? dayLabel(g.date, t) : 'Überfällig'}</h2>
            {g.date && <span className="value">{parseDate(g.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}</span>}
          </div>
          {g.date && eventsOn(g.date).length > 0 && (
            <ul className="list day-list">
              {eventsOn(g.date).map((e) => <li key={e.key}><a className="grow" href={e.href ?? '#/kalender'}><time>{e.time || 'Tag'}</time><span className="grow"><strong>{stripEmoji(e.label)}</strong>{e.location && <small>{e.location}</small>}</span></a></li>)}
            </ul>
          )}
          {g.tasks.length > 0 && <TaskList tasks={g.tasks} day={g.date ?? undefined} />}
        </section>
      ))}
    </>
  );
}

/** Mehrere Aufgaben auf einmal in eine Liste, einen Kurs oder ein Projekt */
function MoveSheet({ ids, onClose }: { ids: ID[]; onClose: () => void }) {
  const { data } = useStore();
  const actions = useTaskActions();
  const lists = useLists();
  const go = (target: string) => {
    actions.move(ids, target);
    onClose();
  };
  const projects = data.projects.filter((p) => p.status !== 'abgeschlossen');
  return (
    <Sheet title="In welche Liste?" onClose={onClose}>
      <ul className="list">
        {[...lists.own, ...lists.courses].map((l) => <Row key={l.id} title={stripEmoji(l.label)} onClick={() => go(l.drop!)} />)}
        {projects.map((p) => <Row key={p.id} title={stripEmoji(p.title)} value="Projekt" onClick={() => go(`project:${p.id}`)} />)}
      </ul>
    </Sheet>
  );
}

const KEYS: [string, string][] = [
  ['Neue Aufgabe', 'N'], ['Aufgabe wählen', '↑ ↓'], ['Mehrere wählen', 'Shift + ↑ ↓'], ['Abhaken', 'Leertaste'], ['Öffnen', 'Enter'], ['Auf heute', 'T'], ['Heute Abend', 'E'],
  ['Auf morgen', 'M'], ['Irgendwann', 'I'], ['Markieren', 'F'], ['Löschen', 'Entf'], ['Alle auswählen', 'Strg + A'], ['Auswahl aufheben', 'Esc'],
];

/** Übersicht der Tastenkürzel (Taste ?) */
function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Tastenkürzel" onClose={onClose}>
      <ul className="list">{KEYS.map(([label, key]) => <li key={key}><span className="grow">{label}</span><kbd className="value">{key}</kbd></li>)}</ul>
    </Sheet>
  );
}
