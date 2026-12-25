import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useStore } from '../store';
import { today } from '../lib/dates';
import { tap } from '../lib/haptics';
import { AlarmClock, Dumbbell, Moon, Sun, Timer } from 'lucide-react';
import { habitAmount, habitSteps, isHabitDone } from '../lib/life';
import { onDay } from '../lib/calendar';
import { useAddAmount, useToggleHabit } from '../pages/Habits';
import { Icon, stripEmoji } from './icons';
import { CheckCircle } from './ui';
import {
  buildDayPlan, findSlot, minutesLabel, planStatus, snapTo, suggestFocus, toHHMM, type DayPlan, type Gap, type PlanBlock, type PlanItem,
} from '../lib/dayplan';
import { useCalendarEntries } from './calendar';
import { Sheet } from './sheet';
import { useToast } from './toast';
import { useEntryMenu, useTaskMenu } from './entrymenu';
import { usePressMenu } from './pressmenu';

/** Pixel pro Minute in der Zeitleiste */
const PX = 0.85;
/** So viel Platz (Minuten) braucht die Beschriftung unter der Jetzt-Linie */
const NOW_LABEL_MINUTES = 25;

/** Minuten seit Mitternacht, alle 30 Sekunden neu */
function useMinuteOfDay(): number {
  const read = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** Nächster scrollbarer Vorfahre (für das Mitscrollen beim Ziehen) */
function scrollParent(el: HTMLElement | null): HTMLElement {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight) return n;
  }
  return (document.scrollingElement as HTMLElement) ?? document.documentElement;
}

type Drag = { item: PlanItem; x: number; y: number; at: number | null; moved: boolean };

/** Aufgabe bzw. Training in der Zeitleiste: Uhrzeit, Dauer, erledigt, herausnehmen */
function BlockSheet({ block, onClose }: { block: PlanBlock; onClose: () => void }) {
  const { data, update } = useStore();
  const task = block.taskId ? data.tasks.find((x) => x.id === block.taskId) : undefined;
  const workout = block.workoutId ? data.workouts.find((x) => x.id === block.workoutId) : undefined;
  const [time, setTime] = useState(toHHMM(block.start));
  const [minutes, setMinutes] = useState(String(block.end - block.start));
  const save = () => {
    const m = Math.max(5, Math.round(Number(minutes) || 0));
    if (task) update('tasks', task.id, { plannedTime: time, estimate: m });
    else if (workout) update('workouts', workout.id, { time, minutes: m });
    onClose();
  };
  return (
    <Sheet title={block.title} submitLabel="Sichern" onClose={onClose} onSubmit={save}>
      <div className="modal-grid">
        <label>Beginn<input type="time" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} /></label>
        <label>{task ? 'Geschätzt (Min.)' : 'Dauer (Min.)'}<input type="number" min={5} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
      </div>
      {task && (
        <button type="button" className={task.status === 'erledigt' ? '' : 'primary'} onClick={() => { update('tasks', task.id, { status: task.status === 'erledigt' ? 'offen' : 'erledigt' }); onClose(); }}>
          {task.status === 'erledigt' ? 'Wieder öffnen' : '✓ Erledigt'}
        </button>
      )}
      {workout && <a className="button" href="#/training" onClick={onClose}>Zum Training</a>}
      <button type="button" onClick={() => {
        if (task) update('tasks', task.id, { plannedTime: undefined });
        else if (workout) update('workouts', workout.id, { time: undefined });
        onClose();
      }}>Aus dem Plan nehmen</button>
    </Sheet>
  );
}

/** Lücke antippen: passende Aufgabe hineinlegen */
function GapSheet({ gap, plan, from, onPick, onClose }: { gap: Gap; plan: DayPlan; from: number; onPick: (item: PlanItem, start: number) => void; onClose: () => void }) {
  const start = Math.max(gap.start, Math.ceil(from / 5) * 5);
  const length = gap.end - start;
  const fits = plan.open.filter((o) => o.minutes <= length);
  const rest = plan.open.filter((o) => o.minutes > length);
  return (
    <Sheet title={`Frei ab ${toHHMM(start)}`} onClose={onClose}>
      <p className="muted small">{minutesLabel(length)} bis {toHHMM(gap.end)}. Was soll hier hinein?</p>
      {plan.open.length === 0 && <p className="muted">Für heute ist alles eingeplant.</p>}
      <ul className="ios-list dp-pick">
        {[...fits, ...rest].map((o) => (
          <li key={`${o.kind}-${o.id}`}>
            <button type="button" className="grow row-button" onClick={() => { onPick(o, start); onClose(); }}>
              <span className="task-title">{o.title}</span>
              <span className={`small ${o.minutes > length ? 'danger' : 'muted'}`}>{o.estimated ? '' : '≈ '}{minutesLabel(o.minutes)}{o.minutes > length ? ' · länger als die Lücke' : ''}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** Gewohnheiten von heute am Fuß des Zeitstrahls: antippen hakt ab, bei Mengen kommt eine Portion dazu */
function HabitChips({ day }: { day: string }) {
  const { data } = useStore();
  const toggle = useToggleHabit();
  const addAmount = useAddAmount();
  if (!data.habits.length) return null;
  const rows = data.habits.map((h) => ({ h, done: isHabitDone(data.habitLogs, h, day) }));
  return (
    <div className="dp-habits" aria-label="Gewohnheiten heute">
      {[...rows.filter((r) => !r.done), ...rows.filter((r) => r.done)].map(({ h, done }) => {
        const amount = habitAmount(data.habitLogs, h.id, day);
        return (
          <button key={h.id} type="button" className={done ? 'done' : ''} aria-pressed={done} onClick={() => (h.target && !done ? addAmount(h, day, habitSteps(h)[0]) : toggle(h.id, day))}>
            {done ? '✓ ' : ''}{stripEmoji(h.name)}
            {!!h.target && !done && <small>{amount.toLocaleString('de-DE', { maximumFractionDigits: 2 })}/{h.target.toLocaleString('de-DE')} {h.unit}</small>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * „Zeitstrahl“ auf Heute: senkrechte Linie vom Wecker bis zur Schlafenszeit mit allen Blöcken,
 * einem Vorschlag für Fokuszeit und der Jetzt-Linie. Aufgaben ohne Uhrzeit liegen oben als Chips:
 * antippen legt sie in die nächste passende Lücke, nach unten ziehen an eine bestimmte Stelle.
 * Freie Stellen antippen legt dort etwas hinein.
 */
export function DayPlanView() {
  const { data, update } = useStore();
  const entries = useCalendarEntries();
  const { show } = useToast();
  const t = today();
  const nowMin = useMinuteOfDay();
  const plan = useMemo(() => buildDayPlan(data, entries, t), [data, entries, t]);
  const status = planStatus(plan.blocks, nowMin);
  const focus = suggestFocus(plan, Math.max(plan.wake, nowMin));
  const allDay = entries.filter((e) => !e.time && !e.done && e.kind !== 'task' && onDay(e, t));
  const lineRef = useRef<HTMLDivElement>(null);
  const nowRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const startPoint = useRef<{ x: number; y: number; item: PlanItem; id: number } | null>(null);
  const [block, setBlock] = useState<PlanBlock | null>(null);
  const [gap, setGap] = useState<Gap | null>(null);
  const menu = usePressMenu();
  const taskMenu = useTaskMenu();
  const entryMenu = useEntryMenu();
  /** Aufgaben und Termine: Gedrückthalten öffnet dasselbe Menü wie in den Listen */
  const pressBlock = (b: PlanBlock) => {
    const task = b.taskId ? data.tasks.find((x) => x.id === b.taskId) : undefined;
    if (task) return menu.press(() => taskMenu(task));
    const entry = entries.find((e) => e.key === b.key);
    return entry ? menu.press(() => entryMenu(entry, t)) : {};
  };

  const top = (min: number) => (min - plan.wake) * PX;
  const height = (plan.sleep - plan.wake) * PX;
  const hours: number[] = [];
  for (let h = Math.ceil(plan.wake / 60); h * 60 <= plan.sleep; h++) hours.push(h);

  const unplace = (item: PlanItem) => (item.kind === 'task' ? update('tasks', item.id, { plannedTime: undefined }) : update('workouts', item.id, { time: undefined }));
  const place = (item: PlanItem, start: number) => {
    const time = toHHMM(start);
    if (item.kind === 'task') update('tasks', item.id, { plannedFor: t, plannedTime: time });
    else update('workouts', item.id, { time });
    tap();
    show(`„${item.title}“ um ${time} eingeplant`, { label: 'Widerrufen', run: () => unplace(item) });
  };
  const autoPlace = (item: PlanItem) => {
    const slot = findSlot(plan, item.minutes, Math.max(plan.wake, nowMin));
    if (slot === null) show(`Heute ist keine Lücke mehr für ${minutesLabel(item.minutes)} frei.`);
    else place(item, slot);
  };

  const complete = (item: PlanItem) => {
    update('tasks', item.id, { status: 'erledigt' });
    show(`„${item.title}“ erledigt`, { label: 'Widerrufen', run: () => update('tasks', item.id, { status: 'offen' }) });
  };

  /** Minute unter dem Finger, wenn er über der Zeitleiste ist */
  const minuteAt = (y: number): number | null => {
    const rect = lineRef.current?.getBoundingClientRect();
    if (!rect || y < rect.top || y > rect.bottom) return null;
    return Math.min(plan.sleep - 15, Math.max(plan.wake, snapTo(plan.wake + (y - rect.top) / PX, 15)));
  };

  // Beim Ziehen am Rand mitscrollen
  useEffect(() => {
    if (!drag?.moved) return;
    const scroller = scrollParent(lineRef.current);
    let raf = 0;
    const loop = () => {
      const d = dragRef.current;
      if (d) {
        const edge = 90;
        const bottomEdge = window.innerHeight - 200;
        if (d.y < edge) scroller.scrollBy(0, -Math.ceil((edge - d.y) / 6));
        else if (d.y > bottomEdge) scroller.scrollBy(0, Math.ceil((d.y - bottomEdge) / 6));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [drag?.moved]);

  // Abends liegt die Jetzt-Linie unter dem Bildschirmrand: beim Öffnen dorthin scrollen
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const y = nowRef.current?.getBoundingClientRect().top;
      if (y !== undefined && y > window.innerHeight - 180) scrollParent(lineRef.current).scrollBy(0, y - window.innerHeight * 0.45);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const onChipDown = (e: ReactPointerEvent<HTMLButtonElement>, item: PlanItem) => {
    startPoint.current = { x: e.clientX, y: e.clientY, item, id: e.pointerId };
    // Maus: Bewegungen auch außerhalb des Kärtchens bekommen und keinen Text markieren (Finger haben das von selbst)
    if (e.pointerType === 'mouse') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };
  const onChipMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const s = startPoint.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!dragRef.current) {
      // Waagerecht = Leiste scrollen, senkrecht = ziehen
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
        startPoint.current = null;
        return;
      }
      if (Math.abs(dy) < 10) return;
    }
    setDrag({ item: s.item, x: e.clientX, y: e.clientY, at: minuteAt(e.clientY), moved: true });
  };
  const onChipUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const s = startPoint.current;
    startPoint.current = null;
    const d = dragRef.current;
    setDrag(null);
    if (!s || s.id !== e.pointerId) return;
    if (d?.moved) {
      if (d.at !== null) place(d.item, d.at);
      return;
    }
    autoPlace(s.item);
  };
  const onChipCancel = () => {
    startPoint.current = null;
    setDrag(null);
  };

  const nowVisible = nowMin >= plan.wake && nowMin <= plan.sleep;
  const nowText = status.minutes !== null ? `noch ${minutesLabel(status.minutes)} frei` : 'nichts mehr geplant';
  // Beschriftung unter der Linie nur, wenn dort nichts liegt – sonst steht die Uhrzeit links am Rand
  const nowBelow = !status.current && (status.minutes ?? 999) >= NOW_LABEL_MINUTES && !(focus && focus.start < nowMin + NOW_LABEL_MINUTES);
  const blockStyle = (b: PlanBlock): CSSProperties => ({
    top: top(b.start),
    height: Math.max(24, (b.end - b.start) * PX - 3),
    left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`,
    width: `calc(${100 / b.lanes}% - 4px)`,
    ['--c' as string]: b.color,
  });

  return (
    <div className="dp">
      {menu.element}
      {(allDay.length > 0 || plan.open.length > 0) && (
        <div className="dp-chips" aria-label="Ohne Uhrzeit">
          {allDay.map((e) => (
            <a key={e.key} className="dp-allday" href={e.href ?? '#/kalender'} style={{ ['--c' as string]: e.color ?? 'var(--accent)' }}><i aria-hidden />{stripEmoji(e.label)}</a>
          ))}
          {plan.open.map((o) => (
            <span key={`${o.kind}-${o.id}`} className={`dp-chip ${drag?.item.id === o.id ? 'dragging' : ''}`}>
              {o.kind === 'task'
                ? <CheckCircle on={false} label={`${o.title} erledigt`} onClick={() => complete(o)} />
                : <Icon icon={Dumbbell} size={15} />}
              <button
                type="button"
                aria-label={`${o.title} einplanen`}
                onPointerDown={(e) => onChipDown(e, o)}
                onPointerMove={onChipMove}
                onPointerUp={onChipUp}
                onPointerCancel={onChipCancel}
                onClick={(e) => e.detail === 0 && autoPlace(o)}
              >
                <strong>{o.title}</strong>
                <small>{o.estimated ? '' : '≈ '}{minutesLabel(o.minutes)}</small>
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="dp-card">
        <div className="dp-edge"><Icon icon={plan.wakeFromAlarm ? AlarmClock : Sun} size={13} />{toHHMM(plan.wake)} {plan.wakeFromAlarm ? 'Wecker' : 'Tagesbeginn'}</div>
        <div className="dp-line" ref={lineRef} style={{ height }}>
          {hours.map((h) => (
            <div key={h} className="dp-hour" style={{ top: top(h * 60) }}><span>{toHHMM(h * 60)}</span></div>
          ))}
          <div className="dp-area">
            {plan.gaps.map((g) => (
              <button key={`gap-${g.start}`} type="button" className="dp-gap" style={{ top: top(g.start) + 1, height: (g.end - g.start) * PX - 2 }} disabled={g.end <= nowMin} onClick={() => setGap(g)} aria-label={`Frei ${toHHMM(g.start)} bis ${toHHMM(g.end)}, etwas einplanen`} />
            ))}
            {plan.blocks.map((b) => {
              const movable = !!(b.taskId || b.workoutId);
              const cls = `dp-block ${b.kind} ${b.done ? 'done' : ''} ${b.end <= nowMin ? 'past' : ''} ${b.end - b.start < 50 ? 'short' : ''}`;
              const range = b === status.current ? `noch ${minutesLabel(status.minutes ?? 0)}` : `${toHHMM(b.start)} – ${toHHMM(b.end)}`;
              const inner = (
                <>
                  <strong>{b.done ? '✓ ' : ''}{stripEmoji(b.title)}</strong>
                  <small>{b.end - b.start < 50 ? (b === status.current ? range : toHHMM(b.start)) : `${range}${b.detail ? ` · ${b.detail}` : ''}`}</small>
                </>
              );
              return movable ? (
                <button key={b.key} type="button" className={cls} style={blockStyle(b)} {...pressBlock(b)} onClick={() => setBlock(b)}>{inner}</button>
              ) : (
                <a key={b.key} className={cls} style={blockStyle(b)} {...pressBlock(b)} href={b.href}>{inner}</a>
              );
            })}
            {focus && !drag?.moved && (
              <button type="button" className="dp-focus" style={{ top: top(focus.start), height: Math.max(24, (focus.end - focus.start) * PX - 2) }} onClick={() => place(focus.item, focus.start)} aria-label={`Fokuszeit für ${focus.item.title} um ${toHHMM(focus.start)} einplanen`}>
                <Icon icon={Timer} size={15} /><strong>Fokus: {focus.item.title}</strong><small>Vorschlag</small>
              </button>
            )}
            {drag?.moved && drag.at !== null && (
              <div className="dp-block preview" style={{ top: top(drag.at), height: Math.max(24, drag.item.minutes * PX - 2), left: 2, right: 2 }}>
                <strong>{drag.item.title}</strong>
                <small>{toHHMM(drag.at)} – {toHHMM(drag.at + drag.item.minutes)}</small>
              </div>
            )}
          </div>
          {nowVisible && <div className={`dp-now ${nowBelow ? 'below' : ''}`} ref={nowRef} style={{ top: top(nowMin) }}><span>{toHHMM(nowMin)}{nowBelow ? ` · ${nowText}` : ''}</span></div>}
        </div>
        <div className="dp-edge"><Icon icon={Moon} size={13} />{toHHMM(plan.sleep)} {plan.sleepFromAlarm ? 'Schlafenszeit' : 'Tagesende'}</div>
        <HabitChips day={t} />
      </div>
      {drag?.moved && (
        <div className="dp-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden>
          {drag.item.title}{drag.at !== null ? ` · ${toHHMM(drag.at)}` : ''}
        </div>
      )}
      {block && <BlockSheet block={block} onClose={() => setBlock(null)} />}
      {gap && <GapSheet gap={gap} plan={plan} from={nowMin} onPick={place} onClose={() => setGap(null)} />}
    </div>
  );
}
