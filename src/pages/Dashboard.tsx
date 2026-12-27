import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, EyeOff, GripVertical, Pencil, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useStore } from '../store';
import type { WidgetConfig, WidgetId, WidgetSize, WidgetVariant } from '../types';
import { addDays, dayMonth, hours, relativeLabel, today } from '../lib/dates';
import { listTasks } from '../lib/tasks';
import { courseGrade, formatGrade, summary } from '../lib/grades';
import { formatMoney, isHabitDone, monthTotals, safeImageSrc } from '../lib/life';
import { DEFAULT_DASHBOARD, HEIGHTS, mergeWithDefaults, moveItem, moveTo, normalizeWidgets, SIZES, VARIANT_LABELS, WIDGET_LABELS } from '../lib/layout';
import { isDue } from '../lib/srs';
import { amount, listing, type Line } from '../lib/headline';
import { focusMode } from '../lib/focus';
import { staggerDelay } from '../lib/motion';
import { liveNotes, noteTitle } from '../lib/notes';
import { onDay } from '../lib/calendar';
import { TaskForm, TaskList } from '../components/TaskList';
import { Agenda, Clock, Cover, ImageInput, PeriodBars } from '../components/widgets';
import { CalendarCard } from '../components/calviews';
import { useCalendarEntries } from '../components/calendar';
import { MusicWidget } from '../components/spotify';
import { RingsWidget } from '../components/rings';
import { FocusWidget, useFocus } from '../components/focus';
import { CountdownWidget, SmartStack, TodayWidget, useDragReorder, WidgetGallery } from '../components/homescreen';
import { Choice, Empty, Field, Meter, PageHeader, Panel, Row, Stat } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { MoreButton } from '../components/pressmenu';
import { askConfirm } from '../components/dialog';
import { HabitsToday } from './Habits';
import { ProjectRow } from './Projects';
import { BudgetWidget, sortTx, TransactionList } from './Finance';
import { ShoppingWidget } from './Shopping';
import { MealsWidget } from './Meals';
import { BirthdaysWidget } from './People';
import { TripWidget } from './Trips';
import { ReviewWidget } from './Review';
import { MediaCard, READ_KINDS, WATCH_KINDS } from './Media';
import { WorkoutList } from './Training';
import { AlbumCard } from './Albums';
import { ToolLinks } from './Tools';
import { VisionBoard } from './Goals';

function greeting(): string {
  const h = new Date().getHours();
  return h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
}

const QUICK_ACTIONS: [string, string][] = [
  ['Notiz', 'notizen'], ['Aufgabe', 'aufgaben'], ['Ausgabe', 'finanzen'], ['Projekt', 'projekte'],
  ['Lernkarte', 'lernen'], ['Training', 'training'], ['Buch', 'lesen'], ['Album', 'alben'],
];

const TOP_NAV: [string, string][] = [
  ['Kalender', 'kalender'], ['Aufgaben', 'aufgaben'], ['Gewohnheiten', 'gewohnheiten'], ['Finanzen', 'finanzen'],
  ['Ziele', 'ziele'], ['Training', 'training'], ['Studium', 'kurse'], ['Musik', 'musik'],
];

/** Wie viele Einträge eine Liste je nach Ansicht zeigt. */
const pick = (v: WidgetVariant, kompakt: number, standard: number, detail: number) =>
  v === 'kompakt' ? kompakt : v === 'detail' ? detail : standard;

/** „Hallo, Anton. Heute stehen drei Termine und fünf Aufgaben an.“ */
function useOverviewLine(): Line {
  const { data } = useStore();
  const entries = useCalendarEntries();
  const t = today();
  const dates = entries.filter((e) => e.kind !== 'task' && onDay(e, t)).length;
  const tasks = listTasks(data.tasks).filter((x) => x.status !== 'erledigt' && x.due !== null && x.due <= t).length;
  const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  const parts = [dates > 0 && low(amount(dates, 'Termin', 'Termine', '')), tasks > 0 && low(amount(tasks, 'Aufgabe', 'Aufgaben'))].filter((x): x is string => !!x);
  const name = data.settings.name.trim();
  return [`${greeting()}${name ? `, ${name}` : ''}.`, parts.length ? `Heute ${dates + tasks === 1 ? 'steht' : 'stehen'} ${listing(parts)} an.` : 'Heute steht nichts an.'];
}

interface WidgetDef {
  title: string | null;
  link?: string;
  /** Welche Ansichten sinnvoll sind (Standard: alle drei) */
  variants?: WidgetVariant[];
  render: (v: WidgetVariant) => ReactNode;
}

/** Inhalt aller Kästen. Titel `null` = ohne Überschrift. */
function useWidgets(): Record<WidgetId, WidgetDef> {
  const { data } = useStore();
  const t = today();
  const weekEnd = addDays(t, 7);

  const open = listTasks(data.tasks).filter((x) => x.status !== 'erledigt');
  const thisWeek = open.filter((x) => x.due !== null && x.due <= weekEnd);
  // Ohne Datum notierte Aufgaben (z. B. aus der Schnellnotiz) sollen nicht aus dem Blick geraten
  const upNext = open.filter((x) => x.due === null || x.due <= weekEnd);
  const dueCards = data.cards.filter((c) => isDue(c, t)).length;
  const exams = [...data.exams].filter((e) => e.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  const grades = summary(data.courses, data.grades);
  const weekStart = addDays(t, -6);
  const focusMinutes = data.sessions.filter((s) => s.date >= weekStart && s.date <= t).reduce((s, x) => s + x.minutes, 0);
  const activeProjects = data.projects.filter((p) => p.status === 'aktiv');
  const watching = data.media.filter((m) => WATCH_KINDS.includes(m.kind) && m.status === 'läuft');
  const reading = data.media.filter((m) => READ_KINDS.includes(m.kind) && m.status === 'läuft');
  const notes = liveNotes(data.notes).sort((a, b) => b.updated.localeCompare(a.updated));
  const workouts = [...data.workouts].sort((a, b) => b.date.localeCompare(a.date));
  const albums = [...data.albums].sort((a, b) => b.date.localeCompare(a.date));
  const month = monthTotals(data.transactions, t.slice(0, 7));
  const habitsDone = data.habits.filter((h) => isHabitDone(data.habitLogs, h, t)).length;
  const workouts30 = data.workouts.filter((w) => w.done && w.date >= addDays(t, -29)).length;

  const media = (items: typeof watching, empty: string) => (v: WidgetVariant) =>
    items.length === 0 ? <Empty>{empty}</Empty> : v === 'kompakt' ? (
      <ul className="list">{items.map((m) => <li key={m.id}><span className="grow">{m.title}</span><span className="value">{m.progress}</span></li>)}</ul>
    ) : <div className="gallery posters">{items.map((m) => <MediaCard key={m.id} item={m} />)}</div>;

  return {
    topnav: {
      title: null,
      variants: ['standard'],
      render: () => <nav className="chips" aria-label="Bereiche">{TOP_NAV.map(([label, path]) => <a key={path} href={`#/${path}`}>{label}</a>)}</nav>,
    },
    stats: {
      title: null,
      render: (v) => (
        <div className="stats">
          <Stat label="Offene Aufgaben" value={open.length} hint={v === 'kompakt' ? undefined : `${thisWeek.length} diese Woche`} href="#/aufgaben" />
          <Stat label="Karten fällig" value={dueCards} hint={v === 'kompakt' ? undefined : 'heute wiederholen'} href="#/lernen" />
          <Stat label="Nächste Prüfung" value={exams[0] ? relativeLabel(exams[0].date, t) : 'keine'} hint={v === 'kompakt' ? undefined : exams[0]?.title} href="#/pruefungen" />
          {v !== 'kompakt' && (
            <>
              <Stat label="Notenschnitt" value={formatGrade(grades.truncated, 1)} hint={`${hours(focusMinutes)} Std. Fokus in 7 Tagen`} href="#/noten" />
              <Stat label="Ausgaben im Monat" value={formatMoney(month.expenses)} href="#/finanzen" />
            </>
          )}
          {v === 'detail' && (
            <>
              <Stat label="Gewohnheiten heute" value={`${habitsDone} von ${data.habits.length}`} href="#/gewohnheiten" />
              <Stat label="Übrig im Monat" value={formatMoney(month.balance)} href="#/finanzen" />
              <Stat label="ECTS" value={grades.earnedEcts} hint={`von ${grades.plannedEcts}`} href="#/noten" />
            </>
          )}
        </div>
      ),
    },
    clock: { title: '', render: (v) => <Clock variant={v} /> },
    quick: {
      title: 'Neu anlegen',
      variants: ['standard'],
      render: () => <div className="chips">{QUICK_ACTIONS.map(([label, path]) => <a key={label} href={`#/${path}`}><Plus size={16} aria-hidden />{label}</a>)}</div>,
    },
    notes: {
      title: 'Notizen',
      link: '#/notizen',
      render: (v) => notes.length === 0 ? <Empty>Noch keine Notiz.</Empty> : (
        <ul className="list">{notes.slice(0, pick(v, 3, 6, 8)).map((n) => <Row key={n.id} href={`#/notizen/${n.id}`} title={noteTitle(n)} sub={v === 'detail' ? dayMonth(n.updated.slice(0, 10), t) : undefined} />)}</ul>
      ),
    },
    music: { title: 'Musik', link: '#/musik', render: (v) => <MusicWidget variant={v} /> },
    tools: { title: 'Links', link: '#/tools', render: (v) => <ToolLinks tools={v === 'detail' ? data.tools : data.tools.slice(0, pick(v, 4, 8, 8))} /> },
    tasks: {
      title: 'Aufgaben',
      link: '#/aufgaben',
      render: (v) => v === 'kompakt' ? <TaskList tasks={upNext.slice(0, 6)} compact /> : (
        <>
          <TaskForm />
          <TaskList tasks={v === 'detail' ? open : upNext} />
        </>
      ),
    },
    projects: {
      title: 'Projekte',
      link: '#/projekte',
      render: () => activeProjects.length === 0 ? <Empty>Gerade läuft kein Projekt.</Empty> : <ul className="meters">{activeProjects.map((p) => <ProjectRow key={p.id} project={p} />)}</ul>,
    },
    transactions: {
      title: 'Buchungen',
      link: '#/finanzen',
      render: (v) => (
        <>
          {v === 'detail' && (
            <div className="stats three">
              <Stat label="Einnahmen" value={formatMoney(month.income)} />
              <Stat label="Ausgaben" value={formatMoney(month.expenses)} />
              <Stat label="Übrig" value={formatMoney(month.balance)} />
            </div>
          )}
          <TransactionList txs={sortTx(data.transactions).slice(0, pick(v, 3, 5, 10))} />
        </>
      ),
    },
    watching: { title: 'Gerade am Schauen', link: '#/schauen', render: media(watching, 'Gerade läuft nichts.') },
    reading: { title: 'Gerade am Lesen', link: '#/lesen', render: media(reading, 'Gerade ist kein Buch offen.') },
    habits: { title: 'Gewohnheiten', link: '#/gewohnheiten', render: (v) => <HabitsToday variant={v} /> },
    review: { title: 'Wie geht’s dir?', link: '#/rueckblick', render: (v) => <ReviewWidget variant={v} /> },
    shopping: { title: 'Einkauf', link: '#/einkauf', render: (v) => <ShoppingWidget variant={v} /> },
    meals: { title: 'Essen', link: '#/essen', render: (v) => <MealsWidget variant={v} /> },
    birthdays: { title: 'Geburtstage', link: '#/menschen', render: (v) => <BirthdaysWidget variant={v} /> },
    trip: { title: 'Nächste Reise', link: '#/reisen', variants: ['standard'], render: () => <TripWidget /> },
    stack: { title: null, variants: ['standard'], render: () => <SmartStack /> },
    today: { title: null, variants: ['standard'], render: () => <TodayWidget /> },
    countdown: { title: null, variants: ['standard'], render: () => <CountdownWidget /> },
    budget: { title: 'Budget', link: '#/finanzen', render: (v) => <BudgetWidget variant={v} /> },
    focus: { title: 'Fokus', link: '#/fokus', render: () => <FocusWidget /> },
    rings: { title: 'Aktivitätsringe', link: '#/gewohnheiten', render: (v) => <RingsWidget variant={v} /> },
    period: { title: 'So weit ist es', render: (v) => <PeriodBars variant={v} /> },
    exams: {
      title: 'Prüfungen',
      link: '#/pruefungen',
      render: (v) => exams.length === 0 ? <Empty>Gerade steht keine Prüfung an.</Empty> : (
        <ul className="list">
          {exams.slice(0, pick(v, 1, 3, 20)).map((e) => (
            <Row key={e.id} href="#/pruefungen" title={e.title} sub={v === 'detail' ? [dayMonth(e.date, t), e.time, e.location].filter(Boolean).join(', ') : data.courses.find((c) => c.id === e.courseId)?.name} value={relativeLabel(e.date, t)} />
          ))}
        </ul>
      ),
    },
    trainings: {
      title: 'Training',
      link: '#/training',
      render: (v) => (
        <>
          {v === 'detail' && <p className="lead">{amount(workouts30, 'Training', 'Trainings', '')} in den letzten 30 Tagen.</p>}
          <WorkoutList workouts={workouts.slice(0, pick(v, 3, 5, 10))} />
        </>
      ),
    },
    calendar: {
      title: 'Kalender',
      link: '#/kalender',
      render: (v) => v === 'kompakt' ? <Agenda days={7} /> : (
        <>
          <CalendarCard />
          {v === 'detail' && <Agenda days={14} />}
        </>
      ),
    },
    courses: {
      title: 'Kurse',
      link: '#/kurse',
      render: (v) => data.courses.length === 0 ? <Empty>Leg deinen ersten Kurs an.</Empty> : v === 'kompakt' ? (
        <div className="chips">{data.courses.map((c) => <a key={c.id} href={`#/kurse/${c.id}`}>{c.name}</a>)}</div>
      ) : (
        <ul className="meters columns">
          {data.courses.map((c) => {
            const tasks = data.tasks.filter((x) => x.courseId === c.id);
            const done = tasks.filter((x) => x.status === 'erledigt').length;
            const nextExam = exams.find((e) => e.courseId === c.id);
            return (
              <Meter key={c.id} href={`#/kurse/${c.id}`} name={c.name} share={tasks.length ? done / tasks.length : 0} text={tasks.length ? `${done} von ${tasks.length}` : 'keine Aufgaben'}>
                {v === 'detail' && <small>{[`Note ${formatGrade(courseGrade(data.grades, c.id), 1)}`, nextExam && `Prüfung ${relativeLabel(nextExam.date, t)}`].filter(Boolean).join(', ')}</small>}
              </Meter>
            );
          })}
        </ul>
      ),
    },
    albums: {
      title: 'Alben',
      link: '#/alben',
      render: (v) => albums.length === 0 ? <Empty>Noch kein Album.</Empty> : <div className="gallery">{albums.slice(0, pick(v, 2, 4, 12)).map((a) => <AlbumCard key={a.id} album={a} />)}</div>,
    },
    vision: { title: 'Visionen', link: '#/ziele', render: (v) => <VisionBoard variant={v} /> },
  };
}

/**
 * Lückenloses Raster: Jeder Kasten belegt so viele 4-px-Zeilen, wie er hoch ist.
 * Mit `grid-auto-flow: dense` rutschen kleinere Kästen in frei gebliebene Lücken.
 */
function useMasonry(ref: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const ROW = 4;
    const GAP = 28;
    const layout = () => {
      for (const item of Array.from(grid.children) as HTMLElement[]) {
        const inner = item.firstElementChild as HTMLElement | null;
        if (!inner) continue;
        item.style.gridRowEnd = `span ${Math.max(1, Math.ceil((inner.getBoundingClientRect().height + GAP) / ROW))}`;
      }
    };
    const ro = new ResizeObserver(layout);
    ro.observe(grid);
    for (const item of Array.from(grid.children)) if (item.firstElementChild) ro.observe(item.firstElementChild);
    layout();
    return () => ro.disconnect();
  });
}

/** Einstellungen eines Kastens: Breite, Höhe, Ansicht und Platz */
function TileSheet({ widget, def, layout, onChange, onClose }: { widget: WidgetConfig; def: WidgetDef; layout: WidgetConfig[]; onChange: (l: WidgetConfig[]) => void; onClose: () => void }) {
  const set = (patch: Partial<WidgetConfig>) => onChange(layout.map((w) => (w.id === widget.id ? { ...w, ...patch } : w)));
  const variants = def.variants ?? (['kompakt', 'standard', 'detail'] as WidgetVariant[]);
  const index = layout.findIndex((w) => w.id === widget.id);
  return (
    <Sheet title={WIDGET_LABELS[widget.id]} submitLabel="Fertig" onSubmit={onClose} onClose={onClose}>
      <Field title="Breite" wrap><Choice label="Breite" value={widget.size} onChange={(size) => set({ size })} options={SIZES.map((s) => [s.size, s.label] as const)} /></Field>
      <Field title="Höhe" wrap><Choice label="Höhe" value={widget.height} onChange={(height) => set({ height })} options={HEIGHTS.map((h) => [h.height, h.label] as const)} /></Field>
      {variants.length > 1 && <Field title="Ansicht" wrap><Choice label="Ansicht" value={variants.includes(widget.variant) ? widget.variant : 'standard'} onChange={(variant) => set({ variant })} options={variants.map((v) => [v, VARIANT_LABELS[v]] as const)} /></Field>}
      <div className="grid-2 fixed">
        <button type="button" className="with-icon" onClick={() => onChange(moveItem(layout, index, -1))}><ArrowLeft size={18} aria-hidden />Nach vorn</button>
        <button type="button" className="with-icon" onClick={() => onChange(moveItem(layout, index, 1))}>Nach hinten<ArrowRight size={18} aria-hidden /></button>
      </div>
      <button type="button" className="row-button ruled danger" onClick={() => { set({ hidden: true }); onClose(); }}>Ausblenden</button>
    </Sheet>
  );
}

export function Dashboard({ editing }: { editing: boolean }) {
  const { data, updateSettings } = useStore();
  const widgets = useWidgets();
  const line = useOverviewLine();
  const layout = mergeWithDefaults(normalizeWidgets(data.settings.dashboard), DEFAULT_DASHBOARD, 'id');
  const save = (l: WidgetConfig[]) => updateSettings({ dashboard: l });
  const grid = useRef<HTMLDivElement>(null);
  useMasonry(grid);
  const { timer } = useFocus();
  const [showAll, setShowAll] = useState(false);
  const [tile, setTile] = useState<WidgetId | null>(null);
  const [gallery, setGallery] = useState(false);
  const mode = focusMode(timer.config.mode);
  const focusing = !editing && !showAll && timer.active && timer.phase === 'fokus' && timer.config.filterDashboard;
  const visible = (id: WidgetId) => !focusing || mode.widgets.includes(id);
  const filtered = focusing ? layout.filter((w) => !w.hidden && !visible(w.id)).length : 0;
  const cover = safeImageSrc(data.settings.cover);
  const { drag, start } = useDragReorder((from, to) =>
    save(moveTo(layout, layout.findIndex((w) => w.id === from), layout.findIndex((w) => w.id === to))),
  );
  const renderWidget = (id: WidgetId, v: WidgetVariant, link = false) => {
    const def = widgets[id];
    const body = def.render(def.variants && !def.variants.includes(v) ? 'standard' : v);
    if (def.title === null) return body;
    return <Panel title={def.title || undefined} actions={link && def.link ? <a className="link" href={def.link}>Alle</a> : undefined}>{body}</Panel>;
  };
  const addWidget = (id: WidgetId, size: WidgetSize) => {
    const rest = layout.filter((w) => w.id !== id);
    // Nach den ganz breiten Leisten oben einfügen, damit es gleich sichtbar ist
    let at = 0;
    while (at < rest.length && (rest[at].size === 'full' || rest[at].hidden)) at++;
    const item = { ...layout.find((w) => w.id === id)!, hidden: false, size };
    save([...rest.slice(0, at), item, ...rest.slice(at)]);
    setGallery(false);
  };
  const open = layout.find((w) => w.id === tile);

  return (
    <>
      {editing ? (
        <PageHeader
          title="Übersicht bearbeiten"
          headline={['Deine Übersicht.', 'Zieh die Kästen am Griff an ihren Platz.']}
          actions={
            <>
              <AddButton label="Kasten hinzufügen" onClick={() => setGallery(true)} />
              <MoreButton
                label="Mehr"
                entries={[{ label: 'Alles auf Anfang', icon: <RotateCcw size={22} />, danger: true, run: () => void askConfirm({ title: 'Kästen auf den Standard zurücksetzen?', action: 'Zurücksetzen', danger: true }).then((ok) => { if (ok) save([]); }) }]}
              />
              <a className="button round primary" href="#/dashboard" aria-label="Fertig"><Check size={21} /></a>
            </>
          }
        />
      ) : (
        <PageHeader title="Übersicht" headline={line} actions={<a className="button round" href="#/dashboard/bearbeiten" aria-label="Übersicht bearbeiten"><Pencil size={20} /></a>} />
      )}
      {cover && !editing && <Cover src={data.settings.cover} emoji="" className="banner" />}
      {editing && (
        <div className="fields">
          <label>Dein Name<input value={data.settings.name} onChange={(e) => updateSettings({ name: e.target.value })} /></label>
          <Field title="Titelbild" wrap><ImageInput value={data.settings.cover} onChange={(c) => updateSettings({ cover: c })} label="Titelbild" /></Field>
        </div>
      )}
      {focusing && filtered > 0 && (
        <p className="note with-icon" role="status"><EyeOff size={18} aria-hidden /> <span>Im Fokus sind {filtered} Kästen ausgeblendet. <button type="button" className="link" onClick={() => setShowAll(true)}>Alle zeigen</button></span></p>
      )}

      <div ref={grid} className={`tiles ${editing ? 'editing' : ''}`}>
        {layout.map((w, index) => {
          if (w.hidden || !visible(w.id)) return null;
          return (
            <div
              key={w.id} data-widget={w.id}
              className={`tile rise-in span-${w.size} ${drag?.id === w.id ? 'dragging' : ''} ${drag && drag.over === w.id && drag.id !== w.id ? 'target' : ''}`}
              style={{ ['--delay' as string]: `${staggerDelay(index)}ms` }}
            >
              <div className={`tile-inner high-${w.height}`}>
                {editing && (
                  <div className="tile-head">
                    <button type="button" className="tile-grip" onPointerDown={start(w.id)} aria-label={`${WIDGET_LABELS[w.id]} verschieben`}><GripVertical size={20} aria-hidden /></button>
                    <strong className="grow one-line">{WIDGET_LABELS[w.id]}</strong>
                    <button type="button" className="icon" onClick={() => setTile(w.id)} aria-label={`${WIDGET_LABELS[w.id]} anpassen`}><SlidersHorizontal size={19} aria-hidden /></button>
                  </div>
                )}
                <div className="tile-body" inert={editing}>{renderWidget(w.id, w.variant, !editing)}</div>
              </div>
            </div>
          );
        })}
      </div>
      {open && <TileSheet widget={open} def={widgets[open.id]} layout={layout} onChange={save} onClose={() => setTile(null)} />}
      {gallery && <WidgetGallery layout={layout} render={(id, v) => renderWidget(id, v)} onAdd={addWidget} onClose={() => setGallery(false)} />}
    </>
  );
}
