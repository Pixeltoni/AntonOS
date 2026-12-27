import { useMemo, useState, type ReactNode } from 'react';
import { Settings, Star } from 'lucide-react';
import { useStore } from '../store';
import { longDate } from '../lib/dates';
import { onDay } from '../lib/calendar';
import { nextAlarm } from '../lib/alarm';
import { areaHints, dayPhase, todaySections, todayTiles, type TodaySection } from '../lib/areas';
import { defaultDayClose } from '../lib/dayclose';
import { dayLine, duration, roughly } from '../lib/headline';
import { entryOf, weatherOf } from '../lib/journal';
import { formatMoney } from '../lib/life';
import { staggerDelay } from '../lib/motion';
import { suggestedRoutine } from '../lib/routines';
import { inToday } from '../lib/things';
import { listTasks } from '../lib/tasks';
import { weekContributions } from '../lib/goals';
import { DayArc, DayList, DayPlanView, useDayArc, useDayPlan } from '../components/dayplan';
import { GoalsThisWeek } from '../components/goals';
import { Icon, PAGE_ICONS } from '../components/icons';
import { useNavItems } from '../components/nav';
import { RoutineToday, useRoutine } from '../components/routine';
import { StoryViewer, storyState } from '../components/story';
import { TaskList } from '../components/TaskList';
import { Headline, More, PageHeader, Panel, Row, Topbar } from '../components/ui';
import { hasWeekCard, WeekCard } from '../components/weekplan';
import { DayRings } from './Habits';
import { MealsWidget } from './Meals';

/** „Heute“: der Tag als Bogen, ein Satz dazu und was noch kommt. Darunter je nach Tageszeit Aufgaben, Gewohnheiten, Routine … */
export function Today({ param }: { param?: string | null }) {
  return param === 'planen' ? <PlanPage /> : <Now />;
}

/** `#/heute/planen`: Offenes auf freie Stellen des Tages legen */
function PlanPage() {
  const { plan } = useDayPlan();
  const free = plan.gaps.reduce((sum, g) => sum + g.end - g.start, 0);
  const open = plan.open.length;
  return (
    <>
      <PageHeader
        title="Tag planen"
        headline={[`${roughly(free).replace(/^./, (c) => c.toUpperCase())} frei.`, open ? `${open === 1 ? 'Eine Sache hat' : `${open} Sachen haben`} noch keine Uhrzeit. Antippen legt sie in die nächste Lücke, nach unten ziehen dorthin, wo du willst.` : 'Tipp auf eine freie Stelle, um etwas hineinzulegen.']}
      />
      <DayPlanView />
    </>
  );
}

function Now() {
  const { data } = useStore();
  const { plan, entries, day: t, now } = useDayPlan();
  const { at, move, home } = useDayArc(now);
  const { routine: running } = useRoutine();
  const [story, setStory] = useState(false);
  const items = useNavItems();

  const dayClose = { ...defaultDayClose(), ...(data.settings.dayClose ?? {}) };
  const closed = dayClose.last === t;
  const clock = new Date();
  const phase = dayPhase(clock, dayClose.time);
  const weather = entryOf(data, t)?.weather;
  const tasks = listTasks(data.tasks).filter((x) => x.status !== 'erledigt' && (inToday(x, t) || (x.due !== null && x.due <= t)));

  // Alles im Satz gilt für die Minute, auf der der Punkt steht
  const min = at ?? now;
  const moment = new Date(clock);
  moment.setHours(0, min, 0, 0);
  const ring = nextAlarm(data.alarms, moment);
  const alarmIn = ring ? Math.round((ring.at.getTime() - moment.getTime()) / 60_000) : null;
  const whole = entries.filter((e) => e.kind === 'event' && !e.time && !e.done && onDay(e, t)).map((e) => e.label);
  const line = dayLine({ at: min, wake: plan.wake, sleep: plan.sleep, blocks: plan.blocks, alarmIn, open: tasks.length, whole, closed });

  const routine = running ?? suggestedRoutine(data.routines, phase, t);
  const label = (path: string) => items.find((i) => i.path === path)?.label ?? path;

  const render = (s: TodaySection): ReactNode => {
    switch (s) {
      case 'abschluss':
        return closed
          ? <a className="button wide" href="#/tagebuch">Ins Tagebuch schauen</a>
          : <a className="button primary wide" href="#/abend">Tag abschließen</a>;
      case 'aufgaben':
        return <Panel title="Aufgaben" actions={<More href="#/aufgaben">alle</More>}><TaskList tasks={tasks} compact sortable={false} emptyText="Für heute ist alles erledigt." /></Panel>;
      case 'gewohnheiten':
        return <Panel title="Gewohnheiten" actions={<More href="#/gewohnheiten">Woche</More>}><DayRings /></Panel>;
      case 'routine':
        return routine ? <RoutineToday routine={routine} /> : null;
      case 'essen':
        return data.meals.some((m) => m.date === t) || (data.foodLog ?? []).some((l) => l.date === t)
          ? <Panel title="Essen" actions={<More href="#/essen">Plan</More>}><MealsWidget variant="kompakt" /></Panel>
          : null;
      case 'woche':
        return hasWeekCard(data.weekPlans, t) ? <Panel title="Diese Woche" actions={<More href="#/wochenplan">Plan</More>}><WeekCard /></Panel> : null;
      case 'ziele':
        return weekContributions(data.goals, data, t).length ? <Panel title="Für deine Ziele" actions={<More href="#/ziele">alle</More>}><GoalsThisWeek /></Panel> : null;
    }
  };

  return (
    <>
      <Topbar
        title="Heute"
        quiet={longDate(t)}
        actions={
          <>
            {at !== null && <button type="button" className="to-now" onClick={home}>Jetzt</button>}
            <a className="round" href="#/einstellungen" aria-label="Einstellungen"><Settings size={21} strokeWidth={1.8} aria-hidden="true" /></a>
          </>
        }
      />
      <div className="today-top">
        <DayArc plan={plan} now={now} at={at} onMove={move} note={weather ? `${weather.max}°, ${weatherOf(weather.code).label}` : undefined} />
        <Headline text={line} />
        <DayList plan={plan} entries={entries} day={t} at={min} />
      </div>
      {todaySections(phase).map((s, i) => {
        const node = render(s);
        return node ? <div key={s} className="rise-in" style={{ ['--delay' as string]: `${staggerDelay(i, 60)}ms` }}>{node}</div> : null;
      })}
      <Ahead label={label} onStory={() => setStory(true)} />
      {phase !== 'abend' && !closed && <a className="button wide" href="#/abend">Tag abschließen</a>}
      {story && <StoryViewer onClose={() => setStory(false)} />}
    </>
  );
}

/** „Im Blick“: Wecker, Geld und was in den nächsten Tagen ansteht, eine Zeile je Bereich */
function Ahead({ label, onStory }: { label: (path: string) => string; onStory: () => void }) {
  const { data } = useStore();
  const { day: t } = useDayPlan();
  const hints = useMemo(() => areaHints(data, t, new Date()), [data, t]);
  const tiles = useMemo(() => todayTiles(data, t), [data, t]);
  const tile = (key: string) => tiles.find((x) => x.key === key)!;
  const story = storyState();
  const budget = tile('budget');
  const focus = tile('fokus').value;
  const rows: [path: string, value: string | undefined][] = [
    ['wecker', hints.wecker ?? 'keiner gestellt'],
    ['lernen', hints.lernen],
    ['pruefungen', hints.pruefungen],
    ['menschen', hints.menschen],
    ['reisen', hints.reisen],
    ['finanzen', `${formatMoney(budget.value)} ${budget.label === 'Budget frei' ? 'übrig' : 'im Monat'}`],
    ['fokus', focus ? `${duration(focus)} in 7 Tagen` : undefined],
  ];
  return (
    <Panel title="Im Blick">
      <ul className="list">
        {rows.filter(([, value]) => value).map(([path, value]) => (
          <Row key={path} icon={<Icon icon={PAGE_ICONS[path]} size={22} />} title={label(path)} value={value} href={`#/${path}`} />
        ))}
        <Row icon={<Star size={22} strokeWidth={1.7} />} title={label('rueckblick')} value={story.current ? 'diese Woche' : story.label} dot={!story.seen} onClick={onStory} />
      </ul>
    </Panel>
  );
}
