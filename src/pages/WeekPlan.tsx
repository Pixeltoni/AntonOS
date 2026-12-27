import { useEffect, useMemo, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { Check, Dumbbell, Sparkles, X } from 'lucide-react';
import { newId, useStore } from '../store';
import type { DateStr, ID, Task, WeekFocus, WeekPlan } from '../types';
import { addDays, longDate, parseDate, today } from '../lib/dates';
import { isMultiDay, onDay, sortEntries, type CalendarEntry } from '../lib/calendar';
import { minutesLabel, taskMinutes } from '../lib/dayplan';
import { amount, listing, stripEmoji, word, type Line } from '../lib/headline';
import { formatMoney } from '../lib/life';
import { listTasks } from '../lib/tasks';
import { mealTitle } from '../lib/recipes';
import { success, tap } from '../lib/haptics';
import {
  aheadTasks, autoPlan, budgetPlan, clashes, daysOf, focusState, focusSuggestions, isAppointment, isPressing, LOAD_LABELS, MAX_FOCUS, planFor,
  planningWeek, rotationFor, spentBetween, taskDay, trainingTarget, unplannedTasks, weekLoads, weekNumber, weekRange, type DayLoad, type FocusSuggestion,
} from '../lib/weekplan';
import { useCalendarEntries } from '../components/calendar';
import { useToast } from '../components/toast';
import { useUndoable } from '../components/undo';
import { AddRow, CheckMark, Empty, PageHeader, Pair, Panel, Stat, Stepper, Toggle } from '../components/ui';
import { readLocal, useWide, writeLocal } from '../components/nav';
import { MealWeek } from './Meals';

const STEPS = [
  { id: 'termine', label: 'Termine' },
  { id: 'ziele', label: 'Ziele' },
  { id: 'aufgaben', label: 'Aufgaben' },
  { id: 'koerper', label: 'Körper' },
  { id: 'budget', label: 'Budget' },
] as const;
type StepId = (typeof STEPS)[number]['id'];

const wdShort = (d: DateStr) => parseDate(d).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2);
const wdLong = (d: DateStr) => parseDate(d).toLocaleDateString('de-DE', { weekday: 'long' });
const euros = (n: number) => formatMoney(n).replace(/,00(?=\s*€)/, '');
const numeric = (value: string) => Number(value.replace(',', '.')) || 0;

/** Was gerade gezogen wird (HTML-Drag-and-Drop gibt die Daten erst beim Loslassen heraus) */
type Dragged = { kind: 'task' | 'workout' | 'meal'; id: ID };
let dragged: Dragged | null = null;

/** Ziehen und Ablegen auf einen Tag, für Aufgaben, Trainings und Essen gleich */
function useDropOnDay() {
  const { data, update } = useStore();
  const [over, setOver] = useState<DateStr | 'pool' | null>(null);
  const drop = (target: DateStr | 'pool') => {
    const item = dragged;
    dragged = null;
    setOver(null);
    if (!item) return;
    if (item.kind === 'task') {
      update('tasks', item.id, target === 'pool' ? { plannedFor: null, plannedTime: undefined } : { plannedFor: target, plannedTime: undefined, someday: false, evening: false });
    } else if (target !== 'pool' && item.kind === 'workout') {
      const w = data.workouts.find((x) => x.id === item.id);
      if (w && !w.done) update('workouts', item.id, { date: target });
    } else if (target !== 'pool' && item.kind === 'meal') {
      update('meals', item.id, { date: target });
    }
    tap();
  };
  const zone = (target: DateStr | 'pool') => ({
    onDragOver: (e: DragEvent) => {
      if (!dragged || (target === 'pool' && dragged.kind !== 'task')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (over !== target) setOver(target);
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver((o) => (o === target ? null : o));
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      drop(target);
    },
  });
  return { over, zone };
}
type Drop = ReturnType<typeof useDropOnDay>;

const dragProps = (item: Dragged) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    dragged = item;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `${item.kind}:${item.id}`);
  },
  onDragEnd: () => {
    dragged = null;
  },
});

/** Wie voll ein Tag ist: schwarz, was feststeht, grau, was geplant ist */
function LoadBar({ load }: { load: DayLoad }) {
  const fixed = Math.min(1, load.fixed / load.awake);
  const planned = Math.min(1 - fixed, load.planned / load.awake);
  return (
    <span className="load" title={`${minutesLabel(load.fixed)} fest, ${minutesLabel(load.planned)} geplant`} aria-label={`Auslastung: ${LOAD_LABELS[load.level]}`} role="img">
      <i style={{ width: `${fixed * 100}%` }} /><i className="planned" style={{ width: `${planned * 100}%` }} />
    </span>
  );
}

const appointmentsOn = (entries: CalendarEntry[], day: DateStr) => sortEntries(entries.filter((e) => isAppointment(e) && onDay(e, day)));
/** Termine je Tag; mehrtägige zählen nur einmal */
const appointments = (entries: CalendarEntry[], days: DateStr[]) => days.map((d) => appointmentsOn(entries, d).filter((e) => !isMultiDay(e) || e.start === d || d === days[0]));
const entryText = (e: CalendarEntry) => `${e.time ? `${e.time} ` : ''}${stripEmoji(e.label)}`;

/** Eine Zeile je Tag: Kürzel, wie voll er ist und darunter, was ansteht */
function DayRows({ days, loads, t, children, onPick, open }: { days: DateStr[]; loads: DayLoad[]; t: DateStr; children: (d: DateStr, i: number) => ReactNode; onPick?: (d: DateStr) => void; open?: DateStr | null }) {
  return (
    <ul className="list day-rows">
      {days.map((d, i) => {
        const head = <><b>{wdShort(d)}<small>{Number(d.slice(8))}</small></b><LoadBar load={loads[i]} /></>;
        return (
          <li key={d} className={d === t ? 'now' : d < t ? 'past' : ''}>
            {onPick ? <button type="button" className="day-row" onClick={() => onPick(d)} aria-expanded={open === d}>{head}</button> : <div className="day-row">{head}</div>}
            {children(d, i)}
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- Schritt 1: Termine ---------- */

function eventsLine(entries: CalendarEntry[], days: DateStr[], loads: DayLoad[]): Line {
  const n = appointments(entries, days).flat().length;
  const heavy = loads.filter((l) => l.level === 'voll' || l.level === 'zuviel').map((l) => wdLong(l.day));
  const calm = loads.filter((l) => (l.level === 'frei' || l.level === 'locker') && parseDate(l.day).getDay() % 6 !== 0).map((l) => wdLong(l.day));
  const lead = n ? `${amount(n, 'Termin', 'Termine', '')}.` : 'Noch kein Termin.';
  if (heavy.length) return [lead, `${heavy.length > 3 ? 'Die Tage sind voll' : `${listing(heavy)} ${heavy.length === 1 ? 'ist' : 'sind'} schon voll`}, plan dort wenig dazu.`];
  if (!n) return [lead, 'Das wird eine ruhige Woche.'];
  if (calm.length > 3) return [lead, 'Unter der Woche ist überall Luft.'];
  return [lead, calm.length ? `Viel Luft ist am ${listing(calm)}.` : undefined];
}

function StepEvents({ days, entries, loads, t, wide }: { days: DateStr[]; entries: CalendarEntry[]; loads: DayLoad[]; t: DateStr; wide: boolean }) {
  const perDay = appointments(entries, days);
  return (
    <>
      {clashes(entries, days).map((c) => <p key={`${c.day}-${c.a}-${c.b}`} className="late">{wdLong(c.day)} überschneiden sich „{stripEmoji(c.a)}“ und „{stripEmoji(c.b)}“.</p>)}
      {!wide && <DayRows days={days} loads={loads} t={t}>{(_, i) => <p>{perDay[i].length ? perDay[i].map(entryText).join(', ') : 'Noch frei'}</p>}</DayRows>}
      <div className="row"><a className="button" href="#/kalender">Im Kalender ergänzen</a></div>
    </>
  );
}

/* ---------- Schritt 2: Wochenziele ---------- */

function StepFocus({ week, plan, save }: { week: DateStr; plan?: WeekPlan; save: (fn: (p: WeekPlan) => Partial<WeekPlan>) => void }) {
  const { data } = useStore();
  const [text, setText] = useState('');
  const focus = plan?.focus ?? [];
  const suggestions = focusSuggestions(data, week).filter((s) => !focus.some((f) => f.text.toLowerCase() === s.text.toLowerCase()));
  const full = focus.length >= MAX_FOCUS;
  const add = (s: Omit<WeekFocus, 'id' | 'done'> | FocusSuggestion) => {
    if (full) return;
    save((p) => ({ focus: [...p.focus, { id: newId(), text: s.text, done: false, icon: s.icon, measure: s.measure, goalId: s.goalId }].slice(0, MAX_FOCUS) }));
    tap();
  };
  return (
    <>
      <ol className="list week-goals">
        {Array.from({ length: MAX_FOCUS }, (_, i) => {
          const f = focus[i];
          return (
            <li key={f?.id ?? i} className={f ? '' : 'empty-row'}>
              <b className="row-icon">{i + 1}</b>
              <span className="grow"><strong>{f?.text ?? 'Noch frei'}</strong>{f?.measure && <small>Hakt sich von selbst ab</small>}</span>
              {f && <button type="button" className="icon" aria-label={`„${f.text}“ entfernen`} onClick={() => save((p) => ({ focus: p.focus.filter((x) => x.id !== f.id) }))}><X size={18} /></button>}
            </li>
          );
        })}
      </ol>
      {!full && <AddRow value={text} onChange={setText} onAdd={() => { add({ text: text.trim() }); setText(''); }} placeholder="Eigenes Ziel, z. B. Bewerbung abschicken" label="Wochenziel hinzufügen" />}
      {!full && suggestions.length > 0 && (
        <Panel title="Vorschläge">
          <ul className="list" style={{ ['--inset']: '42px' } as CSSProperties}>
            {suggestions.map((s) => (
              <li key={s.key}>
                <button type="button" className="row-button" onClick={() => add(s)}>
                  <CheckMark plus />
                  <span className="grow"><strong>{s.text}</strong><small>{s.hint}{s.measure ? ', hakt sich selbst ab' : ''}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {full && <p className="note">Drei reichen. Entferne eins, um ein anderes zu wählen.</p>}
    </>
  );
}

/* ---------- Schritt 3: Aufgaben ---------- */

const KEEP_KEY = 'antonos:woche-wochenende-frei';

function taskMeta(x: Task, days: DateStr[]): ReactNode {
  const due = x.due && (x.due < days[0] ? 'überfällig' : x.due <= days[6] ? `Frist ${wdLong(x.due)}` : `Frist ${parseDate(x.due).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}`);
  return [due, x.priority === 'hoch' && 'wichtig', x.estimate ? minutesLabel(x.estimate) : `etwa ${minutesLabel(taskMinutes(x))}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
}

function StepTasks({ days, loads, t, wide, drop }: { days: DateStr[]; loads: DayLoad[]; t: DateStr; wide: boolean; drop: Drop }) {
  const { data, update } = useStore();
  const { show } = useToast();
  const undoable = useUndoable();
  const [keepWeekend, setKeep] = useState(() => readLocal(KEEP_KEY) !== '0');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<DateStr | null>(null);
  const pool = unplannedTasks(data.tasks, days);
  const pressing = pool.filter((x) => isPressing(x, days));
  const rest = pool.filter((x) => !isPressing(x, days));
  const shown = [...pressing, ...(all ? rest : rest.slice(0, Math.max(0, 6 - pressing.length)))];
  const hidden = rest.length - (shown.length - pressing.length);
  const from = t > days[0] ? t : days[0];
  const planned = listTasks(data.tasks).filter((x) => taskDay(x, days));
  const count = pressing.length + aheadTasks(data.tasks, days, from).length;

  const assign = (x: Task, day: DateStr | null) => {
    update('tasks', x.id, day ? { plannedFor: day, plannedTime: undefined, someday: false, evening: false } : { plannedFor: null, plannedTime: undefined });
    tap();
  };
  const auto = () => {
    const { placed, left } = autoPlan(data.tasks, loads, days, { from, keepWeekend });
    if (!placed.length) return show('Diese Woche ist schon voll. Nimm lieber etwas raus.');
    const at = new Map(placed.map((p) => [p.taskId, p.day]));
    undoable(`${amount(placed.length, 'Aufgabe', 'Aufgaben')} verteilt${left.length ? `, ${left.length} ${left.length === 1 ? 'passt' : 'passen'} nicht mehr rein` : ''}`, (d) => ({
      ...d, tasks: d.tasks.map((x) => (at.has(x.id) ? { ...x, plannedFor: at.get(x.id)!, plannedTime: undefined, someday: false, evening: false } : x)),
    }));
    success();
  };

  return (
    <>
      {count > 0 && (
        <div>
          <button type="button" className="with-icon wide" onClick={auto}><Sparkles size={20} strokeWidth={1.8} aria-hidden="true" />{count === 1 ? 'Eine Aufgabe einplanen' : `${word(count)} Aufgaben verteilen`}</button>
          <Toggle title="Wochenende frei halten" text="Dringendes landet nach freier Zeit auf den Tagen, möglichst einen Tag vor der Frist." on={keepWeekend} onChange={(v) => { setKeep(v); writeLocal(KEEP_KEY, v ? '1' : '0'); }} />
        </div>
      )}
      {pool.length > 0 && (
        <ul className={`list task-pool ${wide ? 'cards' : ''} ${drop.over === 'pool' ? 'over' : ''}`} {...drop.zone('pool')} aria-label="Noch ohne Tag">
          {shown.map((x) => (
            <li key={x.id} {...(wide ? dragProps({ kind: 'task', id: x.id }) : {})}>
              <span className="grow"><strong>{x.title}</strong><small className={isPressing(x, days) ? 'late' : ''}>{taskMeta(x, days)}</small></span>
              {!wide && (
                <span className="days" role="group" aria-label={`„${x.title}“ einplanen`}>
                  {days.map((d) => <button key={d} type="button" disabled={d < t} onClick={() => assign(x, d)} aria-label={longDate(d)}>{wdShort(d)}</button>)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {!all && hidden > 0 && <button type="button" className="wide" onClick={() => setAll(true)}>{hidden === 1 ? 'Eine weitere' : `${hidden} weitere`} zeigen</button>}
      {!wide && (
        <Panel title="So sieht deine Woche aus">
          <DayRows days={days} loads={loads} t={t} open={open} onPick={(d) => setOpen(open === d ? null : d)}>
            {(d) => {
              const list = planned.filter((x) => taskDay(x, days) === d);
              if (open !== d || !list.length) return <p>{list.length ? list.map((x) => x.title).join(', ') : 'Keine Aufgaben'}</p>;
              return (
                <ul className="list">
                  {list.map((x) => (
                    <li key={x.id}>
                      <span className="grow">{x.title}{x.due === d && !x.plannedFor && <small>Frist</small>}</span>
                      {x.plannedFor === d && <button type="button" className="icon" aria-label={`„${x.title}“ wieder ohne Tag`} onClick={() => assign(x, null)}><X size={18} /></button>}
                    </li>
                  ))}
                </ul>
              );
            }}
          </DayRows>
        </Panel>
      )}
    </>
  );
}

/* ---------- Schritt 4: Training und Essen ---------- */

function StepBody({ days, t }: { days: DateStr[]; t: DateStr }) {
  const { data, add, remove } = useStore();
  const inWeek = data.workouts.filter((w) => days.includes(w.date));
  const lastType = [...data.workouts].sort((a, b) => b.date.localeCompare(a.date)).find((w) => w.type)?.type ?? 'Krafttraining';
  const nextFor = (d: DateStr) => rotationFor(data.trainingPlan, [...data.workouts.filter((w) => w.done), ...inWeek.filter((w) => !w.done && w.date < d).map((w) => ({ ...w, done: true }))], [d])[0];
  const toggle = (d: DateStr) => {
    const here = inWeek.filter((w) => w.date === d);
    if (here.length) here.filter((w) => !w.done).forEach((w) => remove('workouts', w.id));
    else {
      const day = nextFor(d);
      add('workouts', { title: day?.name ?? lastType, type: day ? 'Krafttraining' : lastType, date: d, done: false, notes: '', planDayId: day?.id });
    }
    tap();
  };
  return (
    <>
      <div className="train-days" role="group" aria-label="Trainingstage">
        {days.map((d) => {
          const here = inWeek.find((w) => w.date === d);
          const done = inWeek.some((w) => w.date === d && w.done);
          return (
            <button key={d} type="button" className={here ? 'selected' : ''} disabled={d < t && !here} aria-pressed={!!here} onClick={() => toggle(d)} aria-label={`${longDate(d)}: ${here ? `${here.title}${done ? ', schon trainiert' : ', entfernen'}` : `${nextFor(d)?.name ?? lastType} eintragen`}`}>
              <small>{wdShort(d)}</small>
              <i>{done ? <Check size={20} strokeWidth={2.4} /> : here ? <Dumbbell size={20} strokeWidth={1.9} /> : null}</i>
              <span>{here?.title}</span>
            </button>
          );
        })}
      </div>
      <Panel title="Essen"><MealWeek anchor={days[0]} /></Panel>
    </>
  );
}

/* ---------- Schritt 5: Budget ---------- */

function StepBudget({ week, t, entries, value, setValue }: { week: DateStr; t: DateStr; entries: CalendarEntry[]; value: string; setValue: (v: string) => void }) {
  const { data } = useStore();
  const b = budgetPlan(data, week, t);
  const birthdays = daysOf(week).flatMap((d) => entries.filter((e) => e.kind === 'birthday' && onDay(e, d)).map((e) => ({ d, label: e.label })));
  const sum = numeric(value);
  const step = (dir: -1 | 1) => setValue(String(Math.max(0, Math.round((sum + dir * 5) / 5) * 5)));
  const lastWeek = spentBetween(data.transactions, addDays(week, -7), addDays(week, -1));
  const line = (name: string, text: string) => <li key={name}><span className="grow">{name}</span><span className="value">{text}</span></li>;
  return (
    <>
      <div className="budget-field">
        <Stepper
          big label="Wochenbudget" onStep={step} canDown={sum > 0}
          value={<label className="big-number" style={{ ['--ch']: Math.max(1, value.length) } as CSSProperties}><input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d,.]/g, ''))} placeholder="0" aria-label="Wochenbudget in Euro" /><span>€</span></label>}
        />
        {b.suggestion > 0 && sum !== b.suggestion && <button type="button" className="small-pill" onClick={() => setValue(String(b.suggestion))}>Vorschlag: {euros(b.suggestion)}</button>}
      </div>
      {b.basis === 'monat' && (
        <ul className="list">
          {line('Monatsbudget', euros(b.monthBudget))}
          {b.monthSpent > 0 && line('Schon ausgegeben', `−${euros(b.monthSpent)}`)}
          {b.fixedLeft > 0 && line('Feste Zahlungen bis Monatsende', `−${euros(b.fixedLeft)}`)}
          {line(`Übrig für ${b.daysLeft === 1 ? 'einen Tag' : `${b.daysLeft} Tage`}`, euros(Math.max(0, b.monthBudget - b.monthSpent - b.fixedLeft)))}
        </ul>
      )}
      {(b.fixedWeek.length > 0 || birthdays.length > 0) && (
        <Panel title="In dieser Woche">
          <ul className="list day-list">
            {b.fixedWeek.map((f) => <li key={f.id}><div className="grow"><time>{wdShort(f.date)}</time><span className="grow"><strong>{f.description}</strong><small>wird abgebucht</small></span><span className="value">{euros(f.amount)}</span></div></li>)}
            {birthdays.map((x) => <li key={`${x.d}-${x.label}`}><div className="grow"><time>{wdShort(x.d)}</time><span className="grow"><strong>{x.label}</strong><small>Geburtstag, Geschenk einplanen?</small></span></div></li>)}
          </ul>
        </Panel>
      )}
      <p className="note">
        {b.basis === 'schnitt' && 'Der Vorschlag ist dein Schnitt der letzten vier Wochen. Mit einem Monatsbudget unter Finanzen wird er genauer. '}
        {b.basis === 'keins' && 'Noch gibt es keine Ausgaben zum Rechnen, setz einfach einen Betrag. „Heute“ zeigt dann, wie viel noch übrig ist. '}
        {lastWeek > 0 && `Letzte Woche waren es ${euros(lastWeek)}.`}
      </p>
    </>
  );
}

/* ---------- Fertig ---------- */

/** Zahlen der geplanten Woche: Termine, Aufgaben mit Tag, Trainings, Essen, Budget */
function WeekStats({ week, entries, budget }: { week: DateStr; entries: CalendarEntry[]; budget: number }) {
  const { data } = useStore();
  const days = daysOf(week);
  return (
    <div className="stats">
      <Stat label="Termine" value={appointments(entries, days).flat().length} />
      <Stat label="Aufgaben" value={listTasks(data.tasks).filter((x) => taskDay(x, days)).length} />
      <Stat label="Trainings" value={data.workouts.filter((w) => days.includes(w.date)).length} />
      <Stat label="Gerichte" value={data.meals.filter((m) => days.includes(m.date)).length} />
      {budget > 0 && <Stat label="Budget" value={euros(budget)} />}
    </div>
  );
}

function Goals({ week, plan }: { week: DateStr; plan?: WeekPlan }) {
  const { data } = useStore();
  if (!plan?.focus.length) return <Empty>Noch keine Wochenziele.</Empty>;
  return (
    <ol className="list week-goals">
      {plan.focus.map((f, i) => {
        const s = focusState(f, data, week);
        return <li key={f.id} className={s.done ? 'done' : ''}><b className="row-icon">{i + 1}</b><span className="grow"><strong className="task-title">{f.text}</strong>{s.text && <small>{s.text}</small>}</span></li>;
      })}
    </ol>
  );
}

/* ---------- Woche nebeneinander (PC) ---------- */

function WeekBoard({ days, entries, loads, t, layer, drop }: { days: DateStr[]; entries: CalendarEntry[]; loads: DayLoad[]; t: DateStr; layer: StepId; drop: Drop }) {
  const { data } = useStore();
  const tasks = listTasks(data.tasks);
  const card = (key: string, title: string, sub: string | undefined, item?: Dragged, done = false) => (
    <li key={key} className={`${item ? 'mine' : ''} ${done ? 'done' : ''}`} {...(item ? { ...dragProps(item), title: 'Auf einen anderen Tag ziehen' } : { title })}><span>{title}</span>{sub && <small>{sub}</small>}</li>
  );
  return (
    <div className={`week-board show-${layer}`}>
      {days.map((d, i) => (
        <section key={d} className={`${d === t ? 'now' : d < t ? 'past' : ''} ${drop.over === d ? 'over' : ''}`} {...drop.zone(d)} aria-label={longDate(d)}>
          <header><b>{wdShort(d)} {Number(d.slice(8))}</b><small>{LOAD_LABELS[loads[i].level]}</small><LoadBar load={loads[i]} /></header>
          <ul className="termine">{appointmentsOn(entries, d).map((e) => card(`${e.key}-${d}`, stripEmoji(e.label), e.time))}</ul>
          <ul className="koerper">
            {data.workouts.filter((w) => w.date === d).map((w) => card(w.id, w.title || w.type, w.time || 'Training', w.done ? undefined : { kind: 'workout', id: w.id }, w.done))}
            {data.meals.filter((m) => m.date === d).sort((a, b) => b.slot.localeCompare(a.slot)).map((m) => card(m.id, mealTitle(m, data.recipes), m.slot === 'mittag' ? 'Mittag' : 'Abend', { kind: 'meal', id: m.id }))}
          </ul>
          <ul className="aufgaben">
            {tasks.filter((x) => taskDay(x, days) === d).sort((a, b) => (a.plannedTime ?? '99').localeCompare(b.plannedTime ?? '99'))
              .map((x) => card(x.id, x.title, [x.plannedTime, minutesLabel(taskMinutes(x)), x.due === d && 'Frist'].filter(Boolean).join(', '), { kind: 'task', id: x.id }))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ---------- Seite ---------- */

export function WeekPlanner({ param }: { param?: string | null }) {
  const { data, mutate } = useStore();
  const entries = useCalendarEntries();
  const wide = useWide();
  const drop = useDropOnDay();
  const t = today();
  const [week, setWeek] = useState<DateStr>(() => (param && /^\d{4}-\d{2}-\d{2}$/.test(param) ? daysOf(param)[0] : planningWeek(t)));
  const days = daysOf(week);
  const plan = planFor(data.weekPlans, week);
  const [step, setStep] = useState<number>(() => (plan?.doneAt ? STEPS.length : 0));
  const loads = useMemo(() => weekLoads(data, entries, days), [data, entries, week]); // eslint-disable-line react-hooks/exhaustive-deps
  const [budget, setBudget] = useState('');

  // Neue Woche: Budget-Vorschlag und Startschritt neu setzen
  useEffect(() => {
    const p = planFor(data.weekPlans, week);
    setStep(p?.doneAt ? STEPS.length : 0);
    const b = p?.budget ?? budgetPlan(data, week, t).suggestion;
    setBudget(b ? String(b) : '');
  }, [week]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (fn: (p: WeekPlan) => Partial<WeekPlan>) =>
    mutate((d) => {
      const list = d.weekPlans ?? [];
      const existing = list.find((p) => p.week === week) ?? { id: newId(), week, focus: [] };
      const next = { ...existing, ...fn(existing) };
      return { ...d, weekPlans: list.some((p) => p.id === existing.id) ? list.map((p) => (p.id === existing.id ? next : p)) : [...list, next] };
    });
  const go = (i: number) => {
    setStep(i);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const finish = () => {
    save(() => ({ doneAt: t, budget: numeric(budget) > 0 ? Math.round(numeric(budget) * 100) / 100 : null }));
    success();
    go(STEPS.length);
  };

  const finished = step >= STEPS.length && !!plan;
  const current = STEPS[Math.min(step, STEPS.length - 1)].id;
  const trainings = data.workouts.filter((w) => days.includes(w.date)).length;
  const target = trainingTarget(data.goals);
  const open = unplannedTasks(data.tasks, days).length;
  const focus = plan?.focus.length ?? 0;
  const lines: Record<StepId, Line> = {
    termine: eventsLine(entries, days, loads),
    ziele: focus ? [`${focus === 1 ? 'Ein Ziel' : `${word(focus)} Ziele`} für die Woche.`, 'Was sich messen lässt, hakt sich selbst ab.'] : ['Was zählt diese Woche?', 'Such dir bis zu drei Dinge aus.'],
    aufgaben: open ? [`${amount(open, 'Aufgabe', 'Aufgaben')} ohne Tag.`, wide ? 'Zieh sie auf einen Tag oder lass Daywerk das Dringende verteilen.' : 'Tipp auf einen Tag oder lass Daywerk das Dringende verteilen.'] : ['Alles hat einen Tag.', 'Mehr ist nicht offen.'],
    koerper: [`${trainings ? word(trainings) : 'Noch kein'} von ${word(target).toLowerCase()} Trainings.`, 'Tipp auf die Tage, an denen du trainierst.'],
    budget: ['Was darf die Woche kosten?', 'Für den Alltag, ohne Miete, Abos und Sparen.'],
  };

  return (
    <>
      <PageHeader
        title="Woche planen"
        quiet={`Woche ${weekNumber(week)}`}
        headline={finished ? ['Deine Woche steht.', `${weekRange(week)}.`] : lines[current]}
        actions={<Pair prev="Vorige Woche" next="Nächste Woche" onPrev={() => setWeek(addDays(week, -7))} onNext={() => setWeek(addDays(week, 7))} />}
        tools={!finished && (
          <nav className="week-steps" aria-label="Schritte">
            {STEPS.map((s, i) => <button key={s.id} type="button" className={i === step ? 'now' : i < step ? 'done' : ''} onClick={() => go(i)} aria-current={i === step ? 'step' : undefined}>{s.label}</button>)}
          </nav>
        )}
      />
      {finished ? (
        <>
          <Goals week={week} plan={plan} />
          <WeekStats week={week} entries={entries} budget={plan!.budget ?? 0} />
          <div className="row fill"><button type="button" onClick={() => go(0)}>Anpassen</button><a className="button primary" href="#/heute">Los geht’s</a></div>
        </>
      ) : (
        <>
          <div className={`stack ${wide ? 'with-aside' : ''}`}>
            <div className="stack" key={current}>
              {current === 'termine' && <StepEvents days={days} entries={entries} loads={loads} t={t} wide={wide} />}
              {current === 'ziele' && <StepFocus week={week} plan={plan} save={save} />}
              {current === 'aufgaben' && <StepTasks days={days} loads={loads} t={t} wide={wide} drop={drop} />}
              {current === 'koerper' && <StepBody days={days} t={t} />}
              {current === 'budget' && <StepBudget week={week} t={t} entries={entries} value={budget} setValue={setBudget} />}
              <div className="row fill">
                {step > 0 && <button type="button" onClick={() => go(step - 1)}>Zurück</button>}
                {step < STEPS.length - 1 ? <button type="button" className="primary" onClick={() => go(step + 1)}>Weiter</button> : <button type="button" className="primary" onClick={finish}>Woche starten</button>}
              </div>
            </div>
            {wide && <aside className="stack" aria-label="Deine Woche bisher"><Goals week={week} plan={plan} /><WeekStats week={week} entries={entries} budget={numeric(budget)} /></aside>}
          </div>
          {wide && <WeekBoard days={days} entries={entries} loads={loads} t={t} layer={current} drop={drop} />}
        </>
      )}
    </>
  );
}
