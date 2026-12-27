import { useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { stepsLabel } from '../lib/health';
import { useStore } from '../store';
import type { DateStr, Habit, ID, RingGoals, RingSlot, RingSource, WidgetVariant } from '../types';
import { addDays, parseDate, today } from '../lib/dates';
import { completionRate, formatAmounts, habitAmount, habitSteps, isHabitDone, parseAmounts, streak } from '../lib/life';
import { awards, DEFAULT_SLOT_GOAL, defaultRingGoals, ringSlots, SOURCE_LABELS, sourceHasGoal } from '../lib/rings';
import { habitsLine } from '../lib/headline';
import { RingsRow, useRingDay, useRingIcon, WeekStrip } from '../components/rings';
import { Bars, Empty, More, PageHeader, Panel, Ring, Stepper } from '../components/ui';
import { useToast } from '../components/toast';
import { askNotifications } from '../lib/notify';
import { success, tap } from '../lib/haptics';
import { AddButton, Sheet } from '../components/sheet';
import { Sym } from '../components/icons';
import { IconPicker } from '../components/iconpicker';
import { HabitGarden, StepsFun } from '../components/fun';
import { useDelete } from '../components/undo';

/** Abhaken bzw. wieder öffnen. Mengen-Gewohnheiten werden beim Abhaken auf das Tagesziel gesetzt. */
export function useToggleHabit() {
  const { data, add, update, remove } = useStore();
  return (habitId: ID, date: DateStr) => {
    const habit = data.habits.find((h) => h.id === habitId);
    const log = data.habitLogs.find((l) => l.habitId === habitId && l.date === date);
    if (log && (!habit || isHabitDone(data.habitLogs, habit, date))) remove('habitLogs', log.id);
    else if (log) update('habitLogs', log.id, { amount: habit?.target });
    else add('habitLogs', habit?.target ? { habitId, date, amount: habit.target } : { habitId, date });
  };
}

/** „+ 0,2 l“ bei Mengen-Gewohnheiten */
export function useAddAmount() {
  const { data, add, update } = useStore();
  return (habit: Habit, date: DateStr, step: number) => {
    const log = data.habitLogs.find((l) => l.habitId === habit.id && l.date === date);
    const round = (n: number) => Math.round(n * 1000) / 1000;
    if (log) update('habitLogs', log.id, { amount: round((log.amount ?? 0) + step) });
    else add('habitLogs', { habitId: habit.id, date, amount: step });
  };
}

const num = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });

/** Antippen: abhaken, bei Mengen erst Portion für Portion */
function useTapHabit() {
  const { data } = useStore();
  const toggle = useToggleHabit();
  const addAmount = useAddAmount();
  return (habit: Habit, date: DateStr) => {
    const done = isHabitDone(data.habitLogs, habit, date);
    const step = habitSteps(habit)[0] ?? 1;
    const closes = !done && (!habit.target || habitAmount(data.habitLogs, habit.id, date) + step >= habit.target);
    if (closes) success();
    else tap();
    if (habit.target && !done) addAmount(habit, date, step);
    else toggle(habit.id, date);
  };
}

const habitShare = (habit: Habit, logs: Parameters<typeof habitAmount>[0], date: DateStr) =>
  isHabitDone(logs, habit, date) ? 1 : habit.target ? habitAmount(logs, habit.id, date) / habit.target : 0;

/** Alle Gewohnheiten als Ringe. Antippen hakt ab, bei Mengen kommt eine Portion dazu. `before` steht vorne in derselben Reihe. */
export function HabitRings({ size, before }: { size?: number; before?: ReactNode }) {
  const { data } = useStore();
  const tapHabit = useTapHabit();
  const t = today();
  return (
    <div className="rings">
      {before}
      {data.habits.map((h) => {
        const share = habitShare(h, data.habitLogs, t);
        return (
          <button key={h.id} type="button" onClick={() => tapHabit(h, t)} aria-pressed={share >= 1} aria-label={`${h.name}${share >= 1 ? ', geschafft' : h.target ? `, ${num(habitAmount(data.habitLogs, h.id, t))} von ${num(h.target)} ${h.unit ?? ''}` : ''}`}>
            <Ring share={share} icon={<Sym emoji={h.icon} size={23} />} size={size} />
            <b>{h.name}</b>
          </button>
        );
      })}
    </div>
  );
}

/** „Heute“: die Tagesziele (Lernen, Bewegung …) und alle Gewohnheiten in einer Reihe */
export function DayRings() {
  const day = useRingDay();
  const icon = useRingIcon();
  const links: Partial<Record<RingSource, string>> = { learn: '#/fokus', focus: '#/fokus', move: '#/training', tasks: '#/aufgaben' };
  return (
    <HabitRings
      before={day.rings.filter((r) => links[r.source]).map((r) => (
        <a key={r.slot} href={links[r.source]} aria-label={`${r.label}, ${r.text}`}>
          <Ring share={r.share} icon={icon(r.source)} />
          <b>{r.label}</b>
        </a>
      ))}
    />
  );
}

/** Übersicht: alle Gewohnheiten von heute, ausführlich mit den letzten sieben Tagen */
export function HabitsToday({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const { data } = useStore();
  if (data.habits.length === 0) return <Empty>Noch keine Gewohnheiten. <a className="link" href="#/gewohnheiten">Anlegen</a></Empty>;
  if (variant === 'detail') return <ul className="habits">{data.habits.map((h) => <HabitRow key={h.id} habit={h} />)}</ul>;
  return <HabitRings size={variant === 'kompakt' ? 52 : undefined} />;
}

/** Eine Gewohnheit mit den letzten sieben Tagen. Jeder Tag lässt sich nachtragen. */
function HabitRow({ habit, onEdit }: { habit: Habit; onEdit?: () => void }) {
  const { data } = useStore();
  const toggle = useToggleHabit();
  const tapHabit = useTapHabit();
  const addAmount = useAddAmount();
  const t = today();
  const amount = habitAmount(data.habitLogs, habit.id, t);
  const done = isHabitDone(data.habitLogs, habit, t);
  const run = streak(data.habitLogs, habit, t);
  const steps = habitSteps(habit);
  const state = habit.target && !done ? `${num(amount)} von ${num(habit.target)} ${habit.unit ?? ''}`.trim() : run > 1 ? `${run} Tage in Folge` : done ? 'heute geschafft' : 'heute offen';
  const head = <><strong>{habit.name}</strong><span>{state}</span></>;
  return (
    <li>
      {onEdit ? <button type="button" className="habit-head" onClick={onEdit} aria-label={`${habit.name} bearbeiten, ${state}`}>{head}</button> : <div className="habit-head">{head}</div>}
      <div className="habit-week">
        {Array.from({ length: 7 }, (_, i) => addDays(t, i - 6)).map((d) => {
          const share = habitShare(habit, data.habitLogs, d);
          const name = parseDate(d).toLocaleDateString('de-DE', { weekday: 'long' });
          return (
            <button key={d} type="button" className={`${share >= 1 ? 'on' : ''} ${d === t ? 'now' : ''}`} style={{ ['--p' as string]: share }} onClick={() => (d === t ? tapHabit(habit, d) : toggle(habit.id, d))} aria-pressed={share >= 1} aria-label={`${habit.name}, ${d === t ? 'heute' : name}`}>
              <i />{name.slice(0, 2)}
            </button>
          );
        })}
      </div>
      {habit.target && (amount > 0 || steps.length > 1) && !done && (
        <div className="habit-amount">
          {steps.map((step) => <button key={step} type="button" onClick={() => addAmount(habit, t, step)}>+ {num(step)} {habit.unit}</button>)}
          {amount > 0 && <button type="button" onClick={() => addAmount(habit, t, -Math.min(steps[0], amount))}>− {num(Math.min(steps[0], amount))} {habit.unit}</button>}
        </div>
      )}
    </li>
  );
}

const RING_NAMES = ['Erster Ring', 'Zweiter Ring', 'Dritter Ring'];

/** Woraus sich die drei Ringe füllen, ihre Tagesziele und die Erinnerung am Abend */
function RingGoalsSheet({ onClose }: { onClose: () => void }) {
  const { data, updateSettings } = useStore();
  const { show } = useToast();
  const goals: RingGoals = data.settings.rings ?? defaultRingGoals();
  const set = (patch: Partial<RingGoals>) => updateSettings({ rings: { ...goals, ...patch } });
  const slots = ringSlots(goals);
  const setSlot = (i: number, slot: RingSlot) => {
    const next = slots.map((s, j) => (j === i ? slot : s));
    // Die alten Felder mitführen, damit ältere Versionen (z. B. auf einem anderen Gerät) sinnvolle Ziele sehen
    const learn = next.find((s) => s.source === 'learn');
    const move = next.find((s) => s.source === 'move');
    set({ slots: next, ...(learn ? { learnMinutes: learn.goal } : {}), ...(move ? { moveMinutes: move.goal } : {}) });
  };
  const setSource = (i: number, source: RingSource) =>
    setSlot(i, { source, goal: sourceHasGoal(source) ? (slots[i].source === source ? slots[i].goal : DEFAULT_SLOT_GOAL[source]) : 0 });
  const toggleReminder = async (on: boolean) => {
    set({ reminder: on });
    if (on) {
      const result = await askNotifications();
      if (result !== 'granted') show('Ohne Mitteilungen erinnert dich Daywerk mit einem Hinweis in der App.');
    }
  };
  return (
    <Sheet title="Ringe" onClose={onClose}>
      {slots.map((slot, i) => {
        const step = slot.source === 'tasks' ? 1 : slot.goal >= 60 ? 15 : 5;
        return (
          <div key={i} className="fields">
            <label>
              {RING_NAMES[i]}
              <select value={slot.source} onChange={(e) => setSource(i, e.target.value as RingSource)}>
                {(['learn', 'focus', 'move', 'habits', 'tasks'] as const).map((src) => <option key={src} value={src}>{SOURCE_LABELS[src]}</option>)}
                {data.habits.length > 0 && (
                  <optgroup label="Eine Gewohnheit">
                    {data.habits.map((h) => <option key={h.id} value={`habit:${h.id}`}>{h.name}</option>)}
                  </optgroup>
                )}
                {slot.source.startsWith('habit:') && !data.habits.some((h) => `habit:${h.id}` === slot.source) && <option value={slot.source}>Gelöschte Gewohnheit</option>}
                {i > 0 && <option value="off">Aus</option>}
              </select>
            </label>
            {sourceHasGoal(slot.source) && (
              <div className="field">
                <div><strong>Ziel am Tag</strong><span>{slot.source === 'tasks' ? 'Aufgaben' : 'Minuten'}</span></div>
                <Stepper label={`Ziel ${RING_NAMES[i]}`} value={slot.goal} canDown={slot.goal > step} onStep={(dir) => setSlot(i, { ...slot, goal: Math.max(1, slot.goal + dir * step) })} />
              </div>
            )}
          </div>
        );
      })}
      <div className="field">
        <div><strong>Abends erinnern</strong><span>wenn noch ein Ring offen ist</span></div>
        <input type="checkbox" className="switch" checked={goals.reminder} onChange={(e) => void toggleReminder(e.target.checked)} aria-label="Abends erinnern" />
      </div>
      {goals.reminder && <label>Uhrzeit<input type="time" value={goals.reminderTime} onChange={(e) => e.target.value && set({ reminderTime: e.target.value })} /></label>}
      <p className="note">Lernen und Fokuszeit kommen aus dem Fokus-Timer, Bewegung aus erledigten Trainings (ohne Dauer zählen 30 Minuten). Eine einzelne Gewohnheit nutzt ihr eigenes Tagesziel.</p>
    </Sheet>
  );
}

/** Auszeichnungen als Ringe: der Bogen zeigt, wie nah die nächste ist */
function Awards() {
  const { data } = useStore();
  return (
    <div className="rings">
      {awards(data, data.settings.rings ?? defaultRingGoals(), today()).map((a) => (
        <div key={a.id} title={a.description}>
          <Ring share={a.earned ? 1 : Math.min(0.97, a.progress)} icon={<Sym emoji={a.icon} size={23} />} />
          <b>{a.label}</b>
          <small>{a.earned ? 'erreicht' : `${Math.round(a.progress * 100)} %`}</small>
        </div>
      ))}
    </div>
  );
}

const HABIT_ICONS = ['✨', '🧘', '📖', '💧', '🏃', '🥗', '😴', '📝', '🎸', '🧹', '💊', '🚭', '🏋️', '🧠', '🪥', '☀️'];

/** Neue Gewohnheit anlegen oder eine bestehende bearbeiten */
function HabitSheet({ habit, onClose }: { habit?: Habit; onClose: () => void }) {
  const { data, add, update } = useStore();
  const del = useDelete();
  const [name, setName] = useState(habit?.name ?? '');
  const [icon, setIcon] = useState(habit?.icon ?? '✨');
  const [target, setTarget] = useState(habit?.target ? num(habit.target) : '');
  const [unit, setUnit] = useState(habit?.unit ?? '');
  // Ein Feld pro Menge – am Handy hat die Zahlentastatur kein Semikolon
  const [amounts, setAmounts] = useState<string[]>(habit?.target ? habitSteps(habit).map((n) => formatAmounts([n])) : ['']);
  const setAmount = (i: number, value: string) => setAmounts((list) => list.map((a, j) => (j === i ? value : a)));
  const goal = Number(target.replace(',', '.'));

  const save = () => {
    const steps = parseAmounts(amounts.join(';'));
    const fields: Partial<Habit> = {
      name: name.trim(),
      icon: icon.trim() || '✨',
      ...(goal > 0
        ? { target: goal, unit: unit.trim(), step: steps[0] ?? (goal >= 20 ? 5 : goal >= 4 ? 1 : goal / 4), steps: steps.length ? steps : undefined }
        : { target: undefined, unit: undefined, step: undefined, steps: undefined }),
    };
    if (habit) update('habits', habit.id, fields);
    else add('habits', fields as Omit<Habit, 'id'>);
    onClose();
  };

  const t = today();
  const run = habit ? streak(data.habitLogs, habit, t) : 0;
  const text = `${goal > 0 ? `${num(goal)} ${unit.trim() || 'Einheiten'}` : 'Einmal'} am Tag${habit ? `. In den letzten 30 Tagen zu ${Math.round(completionRate(data.habitLogs, habit, t))} % geschafft${run > 1 ? `, gerade ${run} Tage in Folge` : ''}` : ''}.`;

  return (
    <Sheet title={habit ? 'Gewohnheit' : 'Neue Gewohnheit'} onClose={onClose} submitLabel={habit ? 'Sichern' : 'Hinzufügen'} submitDisabled={!name.trim()} onSubmit={save}>
      <label className="name-field"><span>Name</span><input autoFocus={!habit} placeholder="Was willst du jeden Tag tun?" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <p className="muted">{text}</p>
      <IconPicker value={icon} options={HABIT_ICONS} onChange={setIcon} />
      <label>Menge am Tag<input inputMode="decimal" placeholder="ohne" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
      {goal > 0 && (
        <>
          <label>Einheit<input placeholder="z. B. Liter oder Seiten" value={unit} onChange={(e) => setUnit(e.target.value)} /></label>
          {amounts.map((a, i) => (
            <label key={i}>
              {i === 0 ? 'Eine Portion' : 'Noch eine Portion'}
              <input inputMode="decimal" placeholder={i === 0 ? 'passend zur Menge' : 'z. B. 0,5'} value={a} onChange={(e) => setAmount(i, e.target.value)} />
              {i > 0 && <button type="button" className="icon" onClick={() => setAmounts((list) => list.filter((_, j) => j !== i))} aria-label="Portion entfernen"><X size={18} /></button>}
            </label>
          ))}
          <button type="button" className="row-button ruled" onClick={() => setAmounts((list) => [...list, ''])}>Weitere Portion</button>
        </>
      )}
      {habit && <button type="button" className="row-button ruled danger" onClick={() => { del('habits', habit.id, `„${habit.name}“ mit Verlauf`); onClose(); }}>Gewohnheit löschen</button>}
    </Sheet>
  );
}

/** Schritte und Schlaf aus Apple Health, die letzten sieben Tage */
function HealthDays() {
  const { data } = useStore();
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const values = days.map((d) => data.healthDays.find((h) => h.date === d));
  const max = Math.max(1, ...values.map((v) => v?.steps ?? 0));
  const now = values[6];
  return (
    <Panel title={`${stepsLabel(now?.steps ?? 0)} Schritte`}>
      {now?.sleepMinutes ? <p className="muted">{Math.floor(now.sleepMinutes / 60)}:{String(now.sleepMinutes % 60).padStart(2, '0')} Stunden geschlafen</p> : null}
      <Bars
        label={`Schritte der letzten ${days.length} Tage`} max={max}
        bars={values.map((v, i) => ({ key: days[i], value: v?.steps ?? 0, now: days[i] === t, text: parseDate(days[i]).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2) }))}
      />
    </Panel>
  );
}

export function Habits() {
  const { data } = useStore();
  const day = useRingDay();
  const [adding, setAdding] = useState(false);
  const [rings, setRings] = useState(false);
  const [editingId, setEditingId] = useState<ID | null>(null);
  const editing = data.habits.find((h) => h.id === editingId);
  const t = today();
  const open = data.habits.filter((h) => !isHabitDone(data.habitLogs, h, t));

  return (
    <>
      <PageHeader
        title="Gewohnheiten"
        headline={habitsLine(data.habits.length - open.length, data.habits.length, open[0]?.name)}
        actions={<AddButton label="Neue Gewohnheit" onClick={() => setAdding(true)} />}
      />
      {data.habits.length > 0 && <ul className="habits">{data.habits.map((h) => <HabitRow key={h.id} habit={h} onEdit={() => setEditingId(h.id)} />)}</ul>}
      <Panel title="Ringe" actions={<More onClick={() => setRings(true)}>{day.closed ? 'alle geschlossen' : 'Ziele'}</More>}>
        <RingsRow day={day} />
        <WeekStrip />
      </Panel>
      <HabitGarden />
      {data.settings.health?.enabled && <><HealthDays /><StepsFun /></>}
      <Panel title="Auszeichnungen"><Awards /></Panel>
      {adding && <HabitSheet onClose={() => setAdding(false)} />}
      {editing && <HabitSheet habit={editing} onClose={() => setEditingId(null)} />}
      {rings && <RingGoalsSheet onClose={() => setRings(false)} />}
    </>
  );
}
