import { useState } from 'react';
import { SlidersHorizontal, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { ID } from '../types';
import { parseDate, today } from '../lib/dates';
import { FOCUS_MODES, focusMode, stackedWeek } from '../lib/focus';
import { duration, times, word, type Line } from '../lib/headline';
import { weekOf } from '../lib/rings';
import { formatMinutes } from '../lib/tasks';
import { useFocus } from '../components/focus';
import { FocusCandle } from '../components/fun';
import { usePressMenu } from '../components/pressmenu';
import { Sheet } from '../components/sheet';
import { Bars, CourseSelect, Meter, PageHeader, Panel, Regler, Stepper } from '../components/ui';
import { useDelete } from '../components/undo';

/** Fokus: Dauer wählen, starten. Die Uhr läuft dann im Vollbild (components/focus.tsx). */
export function Focus() {
  const { data } = useStore();
  const { timer, left, start, setOpen, configure } = useFocus();
  const [settings, setSettings] = useState(false);
  const { config } = timer;
  const task = data.tasks.find((t) => t.id === config.taskId);
  const course = data.courses.find((c) => c.id === config.courseId);
  const what = task?.title ?? course?.name;

  const rounds = config.rounds === 1 ? 'Eine Runde' : `${word(config.rounds)} Runden${config.short ? `, dazwischen ${duration(config.short)} Pause` : ''}`;
  const line: Line = timer.active
    ? [`Noch ${duration(Math.ceil(left / 60_000))}.`, `${timer.phase === 'fokus' ? what ?? focusMode(config.mode).label : 'Pause'}${timer.running ? '' : ', gerade angehalten'}.`]
    : [`${duration(config.work)} ${focusMode(config.mode).label}.`, `${what ? `Für ${what}. ` : ''}${rounds}.`];

  return (
    <>
      <PageHeader
        title="Fokus" headline={line}
        actions={<button type="button" className="round" onClick={() => setSettings(true)} aria-label="Pausen, Runden und Kurs"><SlidersHorizontal size={20} aria-hidden="true" /></button>}
      />
      {timer.active ? (
        <button type="button" className="primary wide" onClick={() => setOpen(true)}>Uhr öffnen</button>
      ) : (
        <>
          <div className="segmented" role="radiogroup" aria-label="Wofür">
            {FOCUS_MODES.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={config.mode === m.id} className={config.mode === m.id ? 'selected' : ''} onClick={() => configure({ mode: m.id })}>{m.label}</button>
            ))}
          </div>
          <Regler label="Dauer einer Runde" min={5} max={120} step={5} value={config.work} onChange={(work) => configure({ work })} aria-valuetext={duration(config.work)} />
          <button type="button" className="primary wide" onClick={start}>Starten</button>
          {task && (
            <p className="note">
              {(task.spent ?? 0) > 0 && `An „${task.title}“ hast du schon ${formatMinutes(task.spent!)} gearbeitet. `}
              <button type="button" className="link" onClick={() => configure({ taskId: null })}>Ohne Aufgabe starten</button>
            </p>
          )}
        </>
      )}
      <Week />
      <FocusCandle />
      <History />
      {settings && <FocusSheet onClose={() => setSettings(false)} />}
    </>
  );
}

function FocusSheet({ onClose }: { onClose: () => void }) {
  const { timer, configure } = useFocus();
  const { config } = timer;
  const step = (key: 'short' | 'long' | 'rounds' | 'work', by: number, min: number, max: number) => configure({ [key]: Math.min(max, Math.max(min, config[key] + by)) });
  return (
    <Sheet title="Fokus" onClose={onClose}>
      <label>Kurs<CourseSelect value={config.courseId} onChange={(courseId) => configure({ courseId })} /></label>
      <div className="field">
        <div><strong>Runde</strong><span>Minuten am Stück</span></div>
        <Stepper label="Minuten je Runde" value={config.work} onStep={(d) => step('work', d, 1, 240)} canDown={!timer.active && config.work > 1} canUp={!timer.active && config.work < 240} />
      </div>
      <div className="field"><div><strong>Runden</strong></div><Stepper label="Runden" value={config.rounds} onStep={(d) => step('rounds', d, 1, 12)} canDown={config.rounds > 1} canUp={config.rounds < 12} /></div>
      <div className="field"><div><strong>Kurze Pause</strong><span>Minuten nach jeder Runde</span></div><Stepper label="Kurze Pause" value={config.short} onStep={(d) => step('short', d, 0, 60)} canDown={config.short > 0} canUp={config.short < 60} /></div>
      <div className="field"><div><strong>Lange Pause</strong><span>Minuten nach der letzten Runde</span></div><Stepper label="Lange Pause" value={config.long} onStep={(d) => step('long', d * 5, 0, 90)} canDown={config.long > 0} canUp={config.long < 90} /></div>
      <div className="field">
        <div><strong>Von selbst weiter</strong><span>Pausen und Runden starten ohne Antippen</span></div>
        <input type="checkbox" className="switch" checked={config.autoStart} onChange={(e) => configure({ autoStart: e.target.checked })} aria-label="Pausen und Runden starten von selbst" />
      </div>
      <div className="field">
        <div><strong>Ruhige Übersicht</strong><span>zeigt solange nur Passendes</span></div>
        <input type="checkbox" className="switch" checked={config.filterDashboard} onChange={(e) => configure({ filterDashboard: e.target.checked })} aria-label="Übersicht zeigt im Fokus nur Passendes" />
      </div>
    </Sheet>
  );
}

function Week() {
  const { data } = useStore();
  const t = today();
  const days = weekOf(t);
  const week = stackedWeek(data.sessions, days);
  const total = week.reduce((s, d) => s + d.total, 0);
  if (!total) return null;
  const distractions = data.sessions.filter((s) => s.date >= days[0] && s.date <= t).reduce((s, x) => s + x.distractions, 0);
  const average = Math.round(total / Math.max(1, days.filter((d) => d <= t).length));
  const perCourse = new Map<ID | null, number>();
  for (const d of week) for (const p of d.parts) perCourse.set(p.courseId, (perCourse.get(p.courseId) ?? 0) + p.minutes);
  const name = (id: ID | null) => data.courses.find((c) => c.id === id)?.name ?? 'Ohne Kurs';
  return (
    <Panel title="Diese Woche">
      <p className="lead">{duration(total)}. <span>Im Schnitt {duration(average)} am Tag{distractions ? `, ${times(distractions)} abgelenkt` : ''}.</span></p>
      <Bars
        label={`Fokuszeit je Tag, zusammen ${duration(total)}`} max={60}
        bars={week.map((d) => ({ key: d.date, value: d.total, now: d.date === t, text: parseDate(d.date).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2) }))}
      />
      <ul className="meters">
        {[...perCourse].sort((a, b) => b[1] - a[1]).map(([id, min]) => <Meter key={String(id)} name={name(id)} text={duration(min)} share={min / total} href={id ? `#/kurse/${id}` : undefined} />)}
      </ul>
    </Panel>
  );
}

function History() {
  const { data } = useStore();
  const del = useDelete();
  const menu = usePressMenu();
  if (!data.sessions.length) return null;
  const list = [...data.sessions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20);
  const dayName = (day: string) => parseDate(day).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <Panel title="Verlauf">
      <ul className="list">
        {list.map((s) => {
          const mode = focusMode(s.mode).label;
          const course = data.courses.find((c) => c.id === s.courseId)?.name;
          return (
            <li key={s.id} {...menu.press(() => ({ title: course ?? mode, hint: `${dayName(s.date)}, ${duration(s.minutes)}`, entries: [{ label: 'Löschen', icon: <Trash2 size={20} />, danger: true, run: () => del('sessions', s.id, 'Runde') }] }))}>
              <span className="grow"><strong>{course ?? mode}</strong><small>{dayName(s.date)}{s.distractions ? `, ${times(s.distractions)} abgelenkt` : ''}</small></span>
              <span className="value">{duration(s.minutes)}</span>
            </li>
          );
        })}
      </ul>
      {menu.element}
    </Panel>
  );
}
