import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../store';
import type { WidgetConfig, WidgetId, WidgetSize, WidgetVariant } from '../types';
import { addDays, daysBetween, hhmm, parseDate, relativeLabel, today } from '../lib/dates';
import { listTasks } from '../lib/tasks';
import { onDay, sortEntries } from '../lib/calendar';
import { inline } from '../lib/headline';
import { stackOrder, WIDGET_LABELS, type StackPage } from '../lib/layout';
import { useCalendarEntries } from './calendar';
import { RingsWidget } from './rings';
import { FocusWidget } from './focus';
import { Sheet } from './sheet';
import { Choice } from './ui';
import { BudgetWidget } from '../pages/Finance';

/** Wochentag, große Tageszahl und die nächsten Termine */
export function TodayWidget() {
  const entries = useCalendarEntries();
  const t = today();
  const clock = hhmm(new Date());
  const todays = sortEntries(entries.filter((e) => onDay(e, t) && !e.done)).filter((e) => !e.time || (e.endTime || e.time) >= clock);
  const tomorrow = sortEntries(entries.filter((e) => onDay(e, addDays(t, 1)) && !e.done))[0];
  const d = parseDate(t);
  return (
    <a className="glance" href="#/kalender">
      <span className="muted">{d.toLocaleDateString('de-DE', { weekday: 'long' })}</span>
      <span className="glance-num">{d.getDate()}</span>
      {todays.slice(0, 2).map((e) => <span key={e.key} className="glance-line"><b>{e.label}</b>{e.time || 'den ganzen Tag'}</span>)}
      {todays.length === 0 && <span className="muted">{tomorrow ? `Morgen ${tomorrow.time ? `${tomorrow.time} ` : ''}${inline(tomorrow.label)}` : 'Heute kommt nichts mehr.'}</span>}
    </a>
  );
}

/** Tage bis zur nächsten Prüfung */
export function CountdownWidget() {
  const { data } = useStore();
  const t = today();
  const next = [...data.exams].filter((e) => e.date >= t).sort((a, b) => a.date.localeCompare(b.date))[0];
  const days = next ? daysBetween(t, next.date) : 0;
  return (
    <a className="glance" href="#/pruefungen">
      <span className="muted">Nächste Prüfung</span>
      <span className="glance-num">{!next ? 'Keine' : days === 0 ? 'Heute' : <>{days}<small>{days === 1 ? 'Tag' : 'Tage'}</small></>}</span>
      <span>{next?.title ?? 'Gerade steht nichts an.'}</span>
    </a>
  );
}

function StackTasks() {
  const { data } = useStore();
  const t = today();
  const open = listTasks(data.tasks)
    .filter((x) => x.status !== 'erledigt')
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
  return (
    <a className="glance" href="#/aufgaben">
      <span className="muted">Offene Aufgaben</span>
      <span className="glance-num">{open.length}</span>
      {open.slice(0, 2).map((x) => <span key={x.id} className="glance-line"><b>{x.title}</b>{x.due && relativeLabel(x.due, t)}</span>)}
      {open.length === 0 && <span className="muted">Alles erledigt.</span>}
    </a>
  );
}

const STACK_PAGES: Record<StackPage, { label: string; render: () => ReactNode }> = {
  heute: { label: 'Kalender', render: () => <TodayWidget /> },
  aufgaben: { label: 'Aufgaben', render: () => <StackTasks /> },
  ringe: { label: 'Ringe', render: () => <RingsWidget variant="standard" /> },
  budget: { label: 'Budget', render: () => <a href="#/finanzen"><BudgetWidget variant="kompakt" /></a> },
  fokus: { label: 'Fokus', render: () => <FocusWidget /> },
  pruefung: { label: 'Prüfung', render: () => <CountdownWidget /> },
};

/**
 * Mehrere Kästen übereinander zum Durchwischen. Beim Öffnen steht oben,
 * was zur Tageszeit passt (morgens Kalender, tagsüber Aufgaben, abends Ringe).
 */
export function SmartStack() {
  const [order] = useState(() => stackOrder(new Date().getHours()));
  const [index, setIndex] = useState(0);
  const track = useRef<HTMLDivElement>(null);

  const go = (i: number) => {
    const el = track.current;
    el?.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const onScroll = () => setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="pager" aria-roledescription="Stapel" aria-label={`Stapel: ${STACK_PAGES[order[index]]?.label ?? ''}`}>
      <div
        className="pager-track" ref={track} tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') go(Math.min(order.length - 1, index + 1));
          if (e.key === 'ArrowLeft') go(Math.max(0, index - 1));
        }}
      >
        {order.map((p, i) => <div key={p} aria-hidden={i !== index}>{STACK_PAGES[p].render()}</div>)}
      </div>
      <div className="pager-dots" role="tablist">
        {order.map((p, i) => <button key={p} type="button" role="tab" aria-selected={i === index} aria-label={STACK_PAGES[p].label} onClick={() => go(i)} />)}
      </div>
    </div>
  );
}

const ADD_SIZES: [WidgetSize, string][] = [['s', 'Klein'], ['m', 'Mittel'], ['l', 'Groß']];

/** Ausgeblendete Kästen mit Vorschau zurückholen */
export function WidgetGallery({ layout, render, onAdd, onClose }: { layout: WidgetConfig[]; render: (id: WidgetId, variant: WidgetVariant) => ReactNode; onAdd: (id: WidgetId, size: WidgetSize) => void; onClose: () => void }) {
  const hidden = layout.filter((w) => w.hidden);
  const [selected, setSelected] = useState<WidgetId | null>(hidden[0]?.id ?? null);
  const [size, setSize] = useState<WidgetSize>('s');
  if (!hidden.length || !selected) {
    return <Sheet title="Kasten hinzufügen" onClose={onClose}><p className="lead">Alle Kästen stehen schon in deiner Übersicht. Blende einen aus, dann findest du ihn hier wieder.</p></Sheet>;
  }
  return (
    <Sheet title="Kasten hinzufügen" submitLabel="Hinzufügen" onSubmit={() => onAdd(selected, size)} onClose={onClose}>
      <label>Kasten<select value={selected} onChange={(e) => setSelected(e.target.value as WidgetId)}>{hidden.map((w) => <option key={w.id} value={w.id}>{WIDGET_LABELS[w.id]}</option>)}</select></label>
      <Choice label="Größe" value={size} onChange={setSize} options={ADD_SIZES} />
      <div className="tile-preview" inert>{render(selected, size === 's' ? 'kompakt' : 'standard')}</div>
    </Sheet>
  );
}

/**
 * Anordnen per Ziehen: Griff gedrückt halten und auf ein anderes Widget ziehen.
 * Funktioniert mit Maus, Stift und Finger (Pointer Events).
 */
export function useDragReorder(onDrop: (fromId: WidgetId, toId: WidgetId) => void) {
  const [drag, setDrag] = useState<{ id: WidgetId; over: WidgetId | null } | null>(null);
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;

  const start = (id: WidgetId) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    let over: WidgetId | null = null;
    setDrag({ id, over });
    const move = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-widget]');
      const next = (el?.dataset.widget as WidgetId | undefined) ?? null;
      if (next !== over) {
        over = next;
        setDrag({ id, over });
      }
      // Am Rand automatisch weiterscrollen
      if (ev.clientY < 70) window.scrollBy(0, -14);
      else if (ev.clientY > window.innerHeight - 70) window.scrollBy(0, 14);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (over && over !== id) dropRef.current(id, over);
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return { drag, start };
}
