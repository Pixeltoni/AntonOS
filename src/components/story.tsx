import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from '../store';
import { addDays, isoWeek, parseDate, today } from '../lib/dates';
import { storyWeek } from '../lib/areas';
import { duration, inline, word, type Line } from '../lib/headline';
import { formatMoney } from '../lib/life';
import { formatMinutes } from '../lib/tasks';
import { change, moodOf, weekLine, weekReview, type WeekReview } from '../lib/review';
import { focusState, mondayOf, planFor, planningWeek } from '../lib/weekplan';
import { Full, Segments } from './full';
import { MoodCurve } from './mood';
import { readLocal, writeLocal } from './nav';
import { WeekStrip } from './rings';
import { Headline, Meter, Stat } from './ui';

export interface StoryCard {
  key: string;
  text: Line;
  body?: ReactNode;
}

const delta = (now: number, before: number): string => {
  const c = change(now, before);
  return c === null ? '' : c === 0 ? 'Genauso viel wie in der Woche davor.' : `${Math.abs(c)} % ${c > 0 ? 'mehr' : 'weniger'} als in der Woche davor.`;
};
const both = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ') || undefined;

/** Die Woche in Sätzen, für den Rückblick und die Story auf „Heute“ */
export function useStoryCards(week: WeekReview, prev: WeekReview, title: Line): StoryCard[] {
  const { data } = useStore();
  const course = (id: string | null) => data.courses.find((c) => c.id === id)?.name ?? 'Ohne Kurs';
  const maxCourse = Math.max(1, ...week.courses.map((c) => c.minutes));
  const plan = week.days[0] ? planFor(data.weekPlans, mondayOf(week.days[0])) : undefined;
  const goalsDone = plan ? plan.focus.filter((f) => focusState(f, data, plan.week).done).length : 0;
  const bestNote = week.bestDay ? data.moods.find((m) => m.date === week.bestDay)?.note : '';
  const last = week.days[week.days.length - 1];
  return [
    {
      key: 'start',
      text: title,
      body: (
        <div className="stats">
          <Stat label="Gelernt" value={formatMinutes(week.learnMinutes)} />
          <Stat label="Erledigt" value={week.tasksDone} hint={week.estimate.tasks > 0 ? `geschätzt ${formatMinutes(week.estimate.planned)}, gearbeitet ${formatMinutes(week.estimate.worked)}` : undefined} />
          <Stat label="Alle Ringe zu" value={`${week.ringsClosed} von ${week.days.length}`} />
          {plan && plan.focus.length > 0 ? <Stat label="Wochenziele" value={`${goalsDone} von ${plan.focus.length}`} /> : <Stat label="Ausgegeben" value={formatMoney(week.spent)} />}
        </div>
      ),
    },
    week.learnMinutes
      ? {
        key: 'lernen',
        text: [`${duration(week.learnMinutes)} gelernt.`, delta(week.learnMinutes, prev.learnMinutes)],
        body: <ul className="meters">{week.courses.slice(0, 4).map((c) => <Meter key={String(c.courseId)} name={course(c.courseId)} text={formatMinutes(c.minutes)} share={c.minutes / maxCourse} />)}</ul>,
      }
      : { key: 'lernen', text: ['Keine Lernzeit.', 'Mit dem Fokus-Timer zählt Daywerk mit.'] },
    {
      key: 'ringe',
      text: [
        week.ringsClosed === 0 ? 'Kein Tag mit allen Ringen.' : `${week.ringsClosed === 1 ? 'Ein Tag' : `${word(week.ringsClosed)} Tage`} alle Ringe zu.`,
        both(week.bestStreak && week.bestStreak.days > 1 && `${inline(week.bestStreak.name)} läuft seit ${week.bestStreak.days} Tagen am Stück.`),
      ],
      body: (
        <>
          <WeekStrip date={last} />
          <div className="stats">
            <Stat label="Gewohnheiten" value={week.habitChecks} hint="mal abgehakt" />
            <Stat label="Trainings" value={week.workouts} hint={week.moveMinutes ? `${formatMinutes(week.moveMinutes)} Bewegung` : undefined} />
          </div>
        </>
      ),
    },
    {
      key: 'geld',
      text: [`${formatMoney(week.spent)} ausgegeben.`, both(delta(week.spent, prev.spent), week.topCategory && `Am meisten für ${week.topCategory.category}, ${formatMoney(week.topCategory.amount)}.`)],
      body: week.income > 0 ? <p className="muted">Eingenommen hast du {formatMoney(week.income)}.</p> : undefined,
    },
    {
      key: 'stimmung',
      text: week.moodAvg === null
        ? ['Keine Stimmung eingetragen.', 'Beim Tagesabschluss geht das in einer Sekunde.']
        : [`Im Schnitt ${moodOf(week.moodAvg).label.toLowerCase()}.`, both(week.bestDay && `Der beste Tag war ${parseDate(week.bestDay).toLocaleDateString('de-DE', { weekday: 'long' })}.`, bestNote && `„${bestNote}“`)],
      body: last ? <MoodCurve until={last} days={week.days.length} /> : undefined,
    },
  ];
}

const SEEN_KEY = 'antonos:story-gesehen';
const STEP_MS = 7000;

/** Woche, die die Story gerade zeigt, und ob sie schon angesehen wurde */
export function storyState(): { label: string; current: boolean; seen: boolean } {
  const range = storyWeek(today());
  const label = `KW ${isoWeek(parseDate(range.day))}`;
  return { label, current: range.current, seen: readLocal(SEEN_KEY) === label };
}

/** Der Rückblick im Vollbild: rechts tippen blättert weiter, links zurück, halten hält an */
export function StoryViewer({ onClose }: { onClose: () => void }) {
  const { data } = useStore();
  const t = today();
  const range = storyWeek(t);
  const week = weekReview(data, range.day, range.until);
  const prevWeeks = [1, 2, 3, 4].map((i) => weekReview(data, addDays(range.day, -7 * i), addDays(range.day, -7 * i + 6)));
  const { label } = storyState();
  const story = useStoryCards(week, prevWeeks[0], weekLine(week, prevWeeks));
  const nextWeek = planningWeek(t);
  const cards: StoryCard[] = planFor(data.weekPlans, nextWeek)?.doneAt ? story : [...story, {
    key: 'planen',
    text: [nextWeek === mondayOf(t) ? 'Und diese Woche?' : 'Und nächste Woche?', 'Termine ansehen, drei Ziele wählen, Aufgaben verteilen. Das dauert fünf Minuten.'],
    body: <a className="button primary" href="#/wochenplan" onClick={(e) => { e.stopPropagation(); onClose(); }}>Woche planen</a>,
  }];
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const runs = !still && cards[index].key !== 'planen';

  useEffect(() => writeLocal(SEEN_KEY, label), [label]);

  const next = () => (index >= cards.length - 1 ? onClose() : setIndex(index + 1));
  const prev = () => setIndex(Math.max(0, index - 1));
  useEffect(() => {
    if (paused || !runs) return;
    const id = setTimeout(next, STEP_MS);
    return () => clearTimeout(id);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const card = cards[index];
  return (
    <Full label="Wochenrückblick" className={`story ${paused ? 'paused' : ''}`} onClose={onClose} corner={<Segments count={cards.length} at={index} ms={runs ? STEP_MS : undefined} />}>
      <section
        key={card.key}
        className="story-card"
        onPointerDown={() => setPaused(true)}
        onPointerUp={() => setPaused(false)}
        onPointerCancel={() => setPaused(false)}
        onClick={(e) => (e.clientX - e.currentTarget.getBoundingClientRect().left < e.currentTarget.clientWidth / 3 ? prev() : next())}
      >
        <p className="muted">{range.current ? 'Diese Woche' : label}</p>
        <Headline as="h2" text={card.text} />
        {card.body && <div className="stack rise-in" style={{ ['--delay' as string]: '500ms' }}>{card.body}</div>}
      </section>
      <a className="button full-foot" href="#/rueckblick" onClick={onClose}>Ganzer Rückblick</a>
    </Full>
  );
}
