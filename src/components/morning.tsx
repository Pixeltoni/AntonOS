import { useStore } from '../store';
import type { Alarm } from '../types';
import { today, hhmm } from '../lib/dates';
import { onDay, sortEntries } from '../lib/calendar';
import { inToday } from '../lib/things';
import { listTasks } from '../lib/tasks';
import { wakeStats } from '../lib/alarm';
import { greeting } from '../lib/areas';
import { inline, times } from '../lib/headline';
import { success } from '../lib/haptics';
import { DayRings } from '../pages/Habits';
import { useCalendarEntries } from './calendar';
import { Full } from './full';
import { CheckCircle, Headline } from './ui';

/** Nach dem Ausschalten: Termine, Aufgaben und Gewohnheiten von heute */
export function MorningBrief({ alarm, snoozes, offAt, onClose }: { alarm: Alarm; snoozes: number; offAt: number; onClose: () => void }) {
  const { data, update } = useStore();
  const entries = useCalendarEntries();
  const t = today();
  const off = new Date(offAt);
  const events = sortEntries(entries.filter((e) => onDay(e, t) && e.kind !== 'task' && !e.done)).slice(0, 5);
  const first = events.find((e) => e.time);
  const tasks = listTasks(data.tasks).filter((x) => inToday(x, t) || (x.status === 'erledigt' && x.completedAt === t && x.due !== null && x.due <= t)).slice(0, 5);
  const stats = wakeStats(data.wakeLogs, off);

  return (
    <Full label="Guten Morgen" className="morning" onClose={onClose}>
      <div className="full-page">
        <Headline
          as="h2"
          text={[`${greeting(off)}.`, first ? `Um ${first.time} beginnt ${inline(first.label)}${first.location ? `, ${first.location}` : ''}.` : events.length ? `Heute ist ${inline(events[0].label)}.` : 'Der Tag gehört dir.']}
        />
        <div className="full-scroll">
          <p className="note">
            {alarm.label ? `${alarm.label}: ` : ''}Aus um {hhmm(off)}, {snoozes > 0 ? `${times(snoozes)} geschlummert` : 'ohne Schlummern'}.
            {stats.recent.length > 0 && ` Pünktlich seit ${stats.streak} ${stats.streak === 1 ? 'Tag' : 'Tagen'}${stats.avgWake ? `, im Schnitt um ${stats.avgWake}` : ''}.`}
          </p>
          {events.length > 0 && (
            <ul className="list day-list">
              {events.map((e) => <li key={e.key}><div className="grow"><time>{e.time || 'Tag'}</time><span className="grow"><strong>{inline(e.label)}</strong>{e.location && <small>{e.location}</small>}</span></div></li>)}
            </ul>
          )}
          {tasks.length > 0 && (
            <>
              <h3>Aufgaben</h3>
              <ul className="list" style={{ ['--inset' as string]: '42px' }}>
                {tasks.map((x) => {
                  const done = x.status === 'erledigt';
                  return (
                    <li key={x.id} className={done ? 'done' : ''}>
                      <CheckCircle on={done} label={`${x.title} ${done ? 'wieder öffnen' : 'erledigen'}`} onClick={() => { if (!done) success(); update('tasks', x.id, { status: done ? 'offen' : 'erledigt' }); }} />
                      <span className="grow task-title">{x.title}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {data.habits.length > 0 && <><h3>Gewohnheiten</h3><DayRings /></>}
        </div>
        <div className="full-foot"><button type="button" className="primary" onClick={onClose}>Los geht es</button></div>
      </div>
    </Full>
  );
}
