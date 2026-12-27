import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useStore } from '../store';
import { today } from '../lib/dates';
import { tap, tick } from '../lib/haptics';
import { AlarmClock, ChevronRight, Dumbbell, Moon, Sun, Timer } from 'lucide-react';
import { onDay } from '../lib/calendar';
import { arcPath } from '../lib/arc';
import { stripEmoji } from '../lib/headline';
import { Icon } from './icons';
import { Arc } from './line';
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

/** Der Tag von heute als Zeitleiste, dazu die Minute, auf der er gerade steht */
export function useDayPlan() {
  const { data } = useStore();
  const entries = useCalendarEntries();
  const day = today();
  const now = useMinuteOfDay();
  const plan = useMemo(() => buildDayPlan(data, entries, day), [data, entries, day]);
  return { plan, entries, day, now };
}

/** Aufgaben und Termine: Gedrückthalten öffnet dasselbe Menü wie in den Listen */
function useBlockMenu(entries: ReturnType<typeof useCalendarEntries>, day: string) {
  const { data } = useStore();
  const menu = usePressMenu();
  const taskMenu = useTaskMenu();
  const entryMenu = useEntryMenu();
  const press = (b: PlanBlock) => {
    const task = b.taskId ? data.tasks.find((x) => x.id === b.taskId) : undefined;
    if (task) return menu.press(() => taskMenu(task));
    const entry = entries.find((e) => e.key === b.key);
    return entry ? menu.press(() => entryMenu(entry, day)) : {};
  };
  return { press, element: menu.element };
}

const HOME_MS = 420;

/**
 * Der Tag als Bogen vom Wecker bis zur Schlafenszeit: grau, was war, schwarz, was kommt, und der Punkt ist jetzt.
 * Ziehen zeigt jede andere Stunde (`at`), `home` lässt den Punkt zurücklaufen.
 */
export function useDayArc(now: number) {
  const [at, setAt] = useState<number | null>(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const move = useCallback((min: number) => {
    cancelAnimationFrame(frame.current);
    setAt((old) => {
      if (old !== min) tick();
      return min;
    });
  }, []);
  const home = () => {
    if (at === null || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setAt(null);
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / HOME_MS);
      setAt(p < 1 ? Math.round(at + (now - at) * (1 - (1 - p) ** 3)) : null);
      if (p < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  return { at, move, home };
}

export function DayArc({ plan, now, at, onMove, note }: { plan: DayPlan; now: number; at: number | null; onMove: (min: number) => void; note?: string }) {
  const min = Math.max(plan.wake, Math.min(plan.sleep, at ?? now));
  const share = (m: number) => Math.max(0, Math.min(1, (m - plan.wake) / (plan.sleep - plan.wake)));
  const was = plan.blocks.filter((b) => b.done || b.start < min).map((b) => arcPath(share(b.start), share(b.done ? b.end : Math.min(min, b.end)))).join('');
  const will = plan.blocks.filter((b) => !b.done && b.end > min).map((b) => arcPath(share(Math.max(min, b.start)), share(b.end))).join('');
  const clock = (m: number) => `${Math.floor(m / 60) % 24}${m % 60 ? `:${String(m % 60).padStart(2, '0')}` : ''} Uhr`;
  const set = (m: number) => onMove(Math.max(plan.wake, Math.min(plan.sleep, Math.round(m / 5) * 5)));
  return (
    <Arc
      className="day" share={share(min)} bubble={toHHMM(min)} label="Durch den Tag ziehen" min={plan.wake} max={plan.sleep} value={min} valueText={toHHMM(min)} step={15}
      onShare={(f) => set(plan.wake + f * (plan.sleep - plan.wake))} onStep={(d) => set(min + d)}
      paths={<><path className="arc-was" d={was} /><path className="arc-will" d={will} /></>}
    >
      <span className="arc-ends"><b>{clock(plan.wake)}</b>{note && <span>{note}</span>}<b>{clock(plan.sleep)}</b></span>
    </Arc>
  );
}

/** Was ab `at` noch kommt. Was im Satz schon steht, fehlt hier. */
export function DayList({ plan, entries, day, at }: { plan: DayPlan; entries: ReturnType<typeof useCalendarEntries>; day: string; at: number }) {
  const { press, element } = useBlockMenu(entries, day);
  const [block, setBlock] = useState<PlanBlock | null>(null);
  const { current } = planStatus(plan.blocks, at);
  const later = plan.blocks.filter((b) => !b.done && b.start > at).sort((a, b) => a.start - b.start).slice(current ? 0 : 1);
  const allDay = entries.filter((e) => !e.time && !e.done && e.kind !== 'task' && onDay(e, day));
  const open = plan.open.length;
  return (
    <>
      <ul className="list day-list">
        {allDay.map((e) => (
          <li key={e.key}><a className="grow" href={e.href ?? '#/kalender'}><time>Heute</time><span className="grow"><strong>{stripEmoji(e.label)}</strong>{e.location && <small>{e.location}</small>}</span></a></li>
        ))}
        {later.map((b) => {
          const body = (
            <>
              <time>{toHHMM(b.start)}</time>
              <span className="grow"><strong>{stripEmoji(b.title)}</strong>{b.detail && <small>{b.detail}</small>}</span>
            </>
          );
          return (
            <li key={b.key} {...press(b)}>
              {b.taskId || b.workoutId ? <button type="button" className="grow" onClick={() => setBlock(b)}>{body}</button> : <a className="grow" href={b.href}>{body}</a>}
            </li>
          );
        })}
        <li><a className="grow" href="#/heute/planen"><time aria-hidden="true"><Icon icon={Timer} size={20} /></time><span className="grow"><strong>Tag planen</strong>{open > 0 && <small>{open === 1 ? 'Eine Sache hat' : `${open} Sachen haben`} noch keine Uhrzeit</small>}</span><ChevronRight size={17} className="chevron" aria-hidden="true" /></a></li>
      </ul>
      {element}
      {block && <BlockSheet block={block} onClose={() => setBlock(null)} />}
    </>
  );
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
        <label>Dauer in Minuten<input type="number" min={5} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
      </div>
      {task && (
        <button type="button" className="row-button ruled" onClick={() => { update('tasks', task.id, { status: task.status === 'erledigt' ? 'offen' : 'erledigt' }); onClose(); }}>
          {task.status === 'erledigt' ? 'Wieder öffnen' : 'Erledigt'}
        </button>
      )}
      {workout && <a className="row-button ruled" href="#/training" onClick={onClose}>Zum Training</a>}
      <button type="button" className="row-button ruled" onClick={() => {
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
      <p className="muted">{plan.open.length === 0 ? 'Für heute ist alles eingeplant.' : `${minutesLabel(length)} bis ${toHHMM(gap.end)}. Was soll hier hinein?`}</p>
      <ul className="list">
        {[...fits, ...rest].map((o) => (
          <li key={`${o.kind}-${o.id}`}>
            <button type="button" className="row-button" onClick={() => { onPick(o, start); onClose(); }}>
              <span className="grow">{o.title}</span>
              <span className="value">{o.minutes > length ? 'zu lang, ' : ''}{o.estimated ? '' : 'etwa '}{minutesLabel(o.minutes)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/**
 * „Tag planen“: senkrechte Linie vom Wecker bis zur Schlafenszeit mit allen Blöcken, einem Vorschlag
 * für Fokuszeit und dem Punkt auf jetzt. Aufgaben ohne Uhrzeit liegen oben: antippen legt sie in die
 * nächste passende Lücke, nach unten ziehen an eine bestimmte Stelle. Freie Stellen antippen legt dort etwas hinein.
 */
export function DayPlanView() {
  const { update } = useStore();
  const { show } = useToast();
  const { plan, entries, day: t, now: nowMin } = useDayPlan();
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
  const { press, element: menu } = useBlockMenu(entries, t);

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
  });

  return (
    <div className="dp">
      {menu}
      {(allDay.length > 0 || plan.open.length > 0) && (
        <div className="dp-open" aria-label="Ohne Uhrzeit">
          {allDay.map((e) => <a key={e.key} href={e.href ?? '#/kalender'}><strong>{stripEmoji(e.label)}</strong><small>ganztägig</small></a>)}
          {plan.open.map((o) => (
            <span key={`${o.kind}-${o.id}`} className={drag?.item.id === o.id ? 'dragging' : ''}>
              {o.kind === 'task' ? <CheckCircle on={false} label={`${o.title} erledigt`} onClick={() => complete(o)} /> : <Icon icon={Dumbbell} size={22} />}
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
                <small>{o.estimated ? '' : 'etwa '}{minutesLabel(o.minutes)}</small>
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="dp-day">
        <div className="dp-edge"><Icon icon={plan.wakeFromAlarm ? AlarmClock : Sun} size={18} />{toHHMM(plan.wake)} {plan.wakeFromAlarm ? 'Wecker' : 'Tagesbeginn'}</div>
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
              const cls = `dp-block ${b.done ? 'done' : ''} ${b === status.current ? 'current' : b.end <= nowMin ? 'past' : ''} ${b.end - b.start < 50 ? 'short' : ''}`;
              const range = b === status.current ? `noch ${minutesLabel(status.minutes ?? 0)}` : `${toHHMM(b.start)} bis ${toHHMM(b.end)}`;
              const inner = (
                <>
                  <strong>{stripEmoji(b.title)}</strong>
                  <small>{b.end - b.start < 50 ? (b === status.current ? range : toHHMM(b.start)) : `${range}${b.detail ? `, ${b.detail}` : ''}`}</small>
                </>
              );
              return movable ? (
                <button key={b.key} type="button" className={cls} style={blockStyle(b)} {...press(b)} onClick={() => setBlock(b)}>{inner}</button>
              ) : (
                <a key={b.key} className={cls} style={blockStyle(b)} {...press(b)} href={b.href}>{inner}</a>
              );
            })}
            {focus && !drag?.moved && (
              <button type="button" className="dp-focus" style={{ top: top(focus.start), height: Math.max(24, (focus.end - focus.start) * PX - 2) }} onClick={() => place(focus.item, focus.start)} aria-label={`Fokuszeit für ${focus.item.title} um ${toHHMM(focus.start)} einplanen`}>
                <strong>{focus.item.title}</strong><small>Vorschlag für Fokuszeit</small>
              </button>
            )}
            {drag?.moved && drag.at !== null && (
              <div className="dp-block preview" style={{ top: top(drag.at), height: Math.max(24, drag.item.minutes * PX - 2), left: 2, right: 2 }}>
                <strong>{drag.item.title}</strong>
                <small>{toHHMM(drag.at)} bis {toHHMM(drag.at + drag.item.minutes)}</small>
              </div>
            )}
          </div>
          {nowVisible && <div className={`dp-now ${nowBelow ? 'below' : ''}`} ref={nowRef} style={{ top: top(nowMin) }}><span>{toHHMM(nowMin)}{nowBelow ? `, ${nowText}` : ''}</span></div>}
        </div>
        <div className="dp-edge"><Icon icon={Moon} size={18} />{toHHMM(plan.sleep)} {plan.sleepFromAlarm ? 'Schlafenszeit' : 'Tagesende'}</div>
      </div>
      {drag?.moved && (
        <div className="dp-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden>
          {drag.item.title}{drag.at !== null ? `, ${toHHMM(drag.at)}` : ''}
        </div>
      )}
      {block && <BlockSheet block={block} onClose={() => setBlock(null)} />}
      {gap && <GapSheet gap={gap} plan={plan} from={nowMin} onPick={place} onClose={() => setGap(null)} />}
    </div>
  );
}
