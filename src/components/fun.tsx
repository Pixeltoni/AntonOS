import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Beer, Car, Coffee, Fish, Music, Piano, Pizza, Popcorn, Refrigerator, Sandwich, TramFront, type LucideIcon } from 'lucide-react';
import { useStore } from '../store';
import { addDays, parseDate, today } from '../lib/dates';
import { formatMoney, monthKey, streak } from '../lib/life';
import { times } from '../lib/headline';
import { weekDays } from '../lib/calendar';
import {
  busyLine, candleBurn, DISTANCES, doneCount, filmLine, freeLine, gardenLine, HEIGHTS, insteadOf, liftedBetween, liftLine, measure, monthMoney,
  howOften, pigLine, plantStage, REPS_PER_FLOOR, SHEEP_PER_HOUR, sheepLine, sleeperMood, snoozeBank, snoozeLine, timesLabel, towerLine, walked, walkLine,
  WALK_HOURS, weekLoad, weekVerdict, WEIGHT_PLURAL, WEIGHTS, BLOCK_M, type PigMood, type PlantStage, type SleeperMood,
} from '../lib/fun';
import { CountUp, Panel, Progress } from './ui';
import { useFocus } from './focus';
import { useCalendarEntries } from './calendar';

const num = (v: number, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d });
const kg = (v: number) => (v >= 10000 ? `${num(v / 1000, 1)} t` : `${num(Math.round(v), 0)} kg`);

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'selected' : ''} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

/* ---------- 1 Training: Was du gestemmt hast ---------- */

const WEIGHT_ICONS: Record<string, LucideIcon> = { kuehlschrank: Refrigerator, fluegel: Piano, auto: Car, tram: TramFront, wal: Fish };

function WeightIcon({ k }: { k: string }) {
  const Icon = WEIGHT_ICONS[k];
  if (Icon) return <Icon size={44} strokeWidth={1.4} />;
  // Elefant
  return (
    <svg viewBox="0 0 64 56" width="50" height="44" className="sketch thin">
      <path d="M8 48V28c0-10 8-17 19-17h8c3-5 8-8 13-7 6 1 9 6 9 12v14c0 6-3 11-6 14M46 30v18h-7v-9c-6 2-14 2-20 0v9H8M42 12c-4 2-6 7-5 11 1 3 4 5 8 4" />
      <circle className="dot" cx="51" cy="18" r="2.4" />
    </svg>
  );
}

export function LiftFun() {
  const { data } = useStore();
  const [range, setRange] = useState<'woche' | 'monat' | 'gesamt'>('woche');
  const t = today();
  const from = range === 'woche' ? addDays(t, -6) : range === 'monat' ? `${t.slice(0, 7)}-01` : '0000-01-01';
  const l = liftedBetween(data.workouts, from, t);
  if (!data.workouts.some((w) => w.exercises?.length)) return null;
  const m = measure(l.kg, WEIGHTS);
  const shown = m.passed ? Math.min(5, Math.max(1, Math.floor(m.times))) : 0;
  return (
    <Panel title="Gestemmt">
      <Seg value={range} onChange={setRange} label="Zeitraum" options={[['woche', 'Woche'], ['monat', 'Monat'], ['gesamt', 'Gesamt']]} />
      <div className="lifted" aria-hidden="true">
        {m.passed ? Array.from({ length: shown }, (_, i) => <span key={`${range}-${i}`} className="rise-in" style={{ ['--delay' as string]: `${i * 60}ms` }}><WeightIcon k={m.passed!.key} /></span>) : <span className="muted"><WeightIcon k={WEIGHTS[0].key} /></span>}
        {m.passed && m.times > 5 && <b>× {timesLabel(m.times)}</b>}
      </div>
      <p className="lead">
        <CountUp value={l.kg} format={kg} />.{' '}
        <span>{m.passed ? `Das sind ${m.times >= 2 ? `${timesLabel(m.times)} ${WEIGHT_PLURAL[m.passed.key]}` : `mehr als ein ${m.passed.label}`}. ` : ''}{liftLine(m)}</span>
      </p>
      {m.next && (
        <>
          <Progress value={Math.max(3, m.share * 100)} />
          <p className="note">Nächstes Ziel: {m.next.label}, {kg(m.next.value)}</p>
        </>
      )}
      {l.bodyReps > 0 && <p className="note">Dazu {num(l.bodyReps, 0)} Wiederholungen ohne Gewicht, das sind etwa {num(Math.max(1, Math.round(l.bodyReps / REPS_PER_FLOOR)), 0)} Stockwerke Treppe.</p>}
    </Panel>
  );
}

/* ---------- 2 Gewohnheiten: Garten ---------- */

/** Alle Pflanzen sind Linien auf einem gemeinsamen Boden. Der Punkt ist die Blüte, heute gegossen fällt er als Tropfen. */
const PLANTS: Record<PlantStage, ReactNode> = {
  samen: <path d="M26 108q4-5 8 0" />,
  keim: <path d="M30 108V88M30 94c-8 0-12-5-12-12 8 0 12 4 12 12M30 90c0-7 4-11 11-11 0 7-4 11-11 11" />,
  busch: <path d="M30 108V66M30 92c-9 0-14-5-14-13 9 0 14 5 14 13M30 82c0-9 5-14 14-14 0 9-5 14-14 14M30 72c-7 0-11-5-11-12 7 0 11 5 11 12M30 66c0-7 3-11 9-12 1 7-3 12-9 12" />,
  blume: <><path d="M30 108V42M30 88c-10 0-16-5-17-13 10 0 16 5 17 13M30 72c0-8 6-13 16-13-1 8-6 13-16 13" /><path d="M30 19c5-8 14-4 12 4 8-1 10 9 2 12 5 6-3 13-9 8-2 8-12 8-13 0-7 4-13-4-8-9-8-3-5-13 3-11-1-8 9-11 13-4z" /></>,
  baum: <path d="M30 108V58M30 80l-10-10M30 70l9-9M30 58c-13 3-23-5-21-16 1-7 6-11 11-11 0-9 6-15 13-15 8 0 13 6 13 13 6 1 10 6 9 13-1 11-12 19-25 16z" />,
  welk: <path d="M30 108V80c0-9-6-13-13-10M17 70c-5 0-8 4-8 9 5 1 9-3 8-9" />,
};
const BLOOM: Partial<Record<PlantStage, [number, number]>> = { samen: [30, 101], blume: [29, 31], baum: [38, 36], busch: [39, 50] };

function Plant({ stage, watered }: { stage: PlantStage; watered: boolean }) {
  const bloom = BLOOM[stage];
  return (
    <svg viewBox="0 0 60 109" className={`sketch plant ${stage}`} aria-hidden="true">
      <g>{PLANTS[stage]}{bloom && <circle className="dot" cx={bloom[0]} cy={bloom[1]} r={stage === 'samen' ? 3.4 : 4.6} />}</g>
      {watered && <circle className="dot drop" cx="48" cy="8" r="3.2" />}
    </svg>
  );
}

export function HabitGarden() {
  const { data } = useStore();
  const t = today();
  if (data.habits.length === 0) return null;
  const plants = data.habits.slice(0, 8).map((h) => {
    const s = streak(data.habitLogs, h, t);
    const had = data.habitLogs.some((l) => l.habitId === h.id && l.date < t);
    const doneToday = data.habitLogs.some((l) => l.habitId === h.id && l.date === t);
    return { habit: h, streak: s, stage: plantStage(s, had), doneToday };
  });
  return (
    <Panel title="Dein Garten">
      <div className="garden">
        {plants.map((p) => (
          <div key={p.habit.id}>
            <Plant key={`${p.habit.id}-${p.doneToday}`} stage={p.stage} watered={p.doneToday} />
            <b>{p.habit.name}</b>
            <small>{p.streak} {p.streak === 1 ? 'Tag' : 'Tage'}</small>
          </div>
        ))}
      </div>
      <p className="note">{gardenLine(plants.map((p) => ({ name: p.habit.name, stage: p.stage })))}</p>
    </Panel>
  );
}

/* ---------- 3 Finanzen: Sparschwein und Döner-Kurs ---------- */

const THING_ICONS: Record<string, LucideIcon> = { doener: Sandwich, pizza: Pizza, kino: Popcorn, kaffee: Coffee, musik: Music, bier: Beer };
const PIG_SCALE: Record<PigMood, number> = { leer: 0.84, traurig: 0.92, ok: 1, dick: 1.12 };

/** Das Sparschwein aus einer Linie, die Münze ist der Punkt */
function Pig({ mood, coinKey }: { mood: PigMood; coinKey: number }) {
  const sad = mood === 'leer' || mood === 'traurig';
  return (
    <svg viewBox="0 0 150 116" className="sketch pig" aria-hidden="true">
      <circle key={coinKey} className="dot coin" cx="72" cy="10" r="7" />
      <g style={{ transform: `scaleX(${PIG_SCALE[mood]})`, transformOrigin: '75px 60px' }}>
        <path d="M34 94v14h12V98c14 4 34 4 48 0v10h12V92c5-4 9-9 11-15h12V58h-9c-2-6-5-11-10-15l3-14c-9 0-15 4-19 8-7-2-14-3-21-3-28 0-48 14-48 34 0 11 4 19 9 26z" />
        <path d="M60 44c8-2 16-2 24 0M25 66c-8 1-12-3-11-9 1-5 7-5 8-1" />
        <path d={sad ? 'M92 78c4-4 9-4 13 0' : 'M92 74c4 4 9 4 13 0'} />
        <circle className="ink" cx="97" cy="58" r="2.6" />
      </g>
    </svg>
  );
}

export function PigFun({ month }: { month: string }) {
  const { data } = useStore();
  const m = monthMoney(data.transactions, month);
  const incomes = data.transactions.filter((x) => x.type === 'Einnahme' && monthKey(x.date) === month).length;
  const things = m.top ? insteadOf(m.top.amount) : [];
  return (
    <Panel title="Sparschwein">
      <Pig mood={m.mood} coinKey={incomes} />
      <p className="lead">
        <CountUp value={m.net} format={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatMoney(Math.abs(v))}`} />.{' '}
        <span>{m.net >= 0 ? 'Diesen Monat übrig.' : 'Diesen Monat im Minus.'} {pigLine(m)}</span>
      </p>
      {m.top && things.length > 0 && (
        <>
          <p className="note">{m.top.category} hat {formatMoney(m.top.amount)} gekostet. Dafür gäbe es auch:</p>
          <div className="rings">
            {things.slice(0, 6).map(({ thing, count }) => {
              const Icon = THING_ICONS[thing.key];
              return <div key={`${month}-${thing.key}`}><Icon size={30} strokeWidth={1.5} aria-hidden="true" /><b><CountUp value={count} /> {thing.label}</b></div>;
            })}
          </div>
        </>
      )}
    </Panel>
  );
}

/* ---------- 4 Fokus: Kerze ---------- */

export function FocusCandle() {
  const { data } = useStore();
  const { timer, progress, left } = useFocus();
  const t = today();
  const minutes = data.sessions.filter((s) => s.date === t).reduce((s, x) => s + x.minutes, 0);
  const burning = timer.active && timer.phase === 'fokus';
  const burn = burning ? candleBurn(progress) : 0;
  const lit = burning && timer.running;
  // Kerze geht aus, wenn der Timer endet oder abgebrochen wird: kurzes Rauchwölkchen
  const [puff, setPuff] = useState(0);
  const wasActive = useRef(timer.active);
  useEffect(() => {
    if (wasActive.current && !timer.active) setPuff((p) => p + 1);
    wasActive.current = timer.active;
  }, [timer.active]);
  const height = 64 * (1 - burn * 0.85);
  const top = 128 - height;
  return (
    <Panel title={burning ? (lit ? 'Die Kerze brennt' : 'Pause') : 'Heute fokussiert'}>
      <svg viewBox="0 0 120 146" className="sketch candle" aria-hidden="true">
        {burning && <path className={`dot flame ${lit ? '' : 'paused'}`} style={{ transformOrigin: `60px ${top - 6}px` }} d={`M60 ${top - 32}c10 12 10 24 0 26-10-2-10-14 0-26z`} />}
        {puff > 0 && !burning && <g key={puff} className="puff"><circle cx="60" cy={top - 12} r="4" /><circle cx="64" cy={top - 25} r="6" /><circle cx="57" cy={top - 41} r="8" /></g>}
        <path d={`M60 ${top - 5}v5M44 128V${top + 5}q0-5 5-5h22q5 0 5 5V128M44 ${top + 9}q6 7 11 0 5 9 9 0`} />
        <path d="M30 128h60M36 128q2 10 12 10h24q10 0 12-10" />
      </svg>
      <p className="lead">
        <CountUp value={minutes} format={(v) => (v >= 60 ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')} Stunden` : `${Math.round(v)} Minuten`)} />.{' '}
        <span>{filmLine(minutes)}</span>
      </p>
      <p className="note">{burning ? `Diese Kerze brennt noch ${Math.ceil(left / 60_000)} Minuten.` : 'Starte den Timer, dann brennt die Kerze. Abbrechen bläst sie aus.'}</p>
    </Panel>
  );
}

/* ---------- 5 Wecker: Schlummer-Konto ---------- */

/** Wer lange schlummert, sinkt tiefer in die Decke */
function Sleeper({ mood }: { mood: SleeperMood }) {
  const awake = mood === 'wach';
  const y = awake ? -9 : mood === 'tief' ? 7 : 0;
  return (
    <svg viewBox="0 0 160 104" className={`sketch sleeper ${mood}`} aria-hidden="true">
      <g transform={`translate(0 ${y})`}>
        <circle cx="48" cy="56" r="15" />
        <path d={awake ? 'M42 54v2M53 54v2M43 62c3 3 7 3 10 0' : 'M39 55c2 2 5 2 7 0M51 55c2 2 5 2 7 0'} />
      </g>
      <path d={mood === 'tief' ? 'M22 70c18-10 84-12 122 0v16H22z' : 'M66 74c22-10 52-9 78 0v12H50c2-6 8-10 16-12z'} />
      <path d="M14 96V44M14 86h132v10M30 72c-4-1-7 1-7 5v9" />
      {!awake && <><circle className="dot z1" cx="72" cy="38" r="3" /><circle className="dot z2" cx="84" cy="26" r="4" />{mood === 'tief' && <circle className="dot z3" cx="99" cy="13" r="5" />}</>}
    </svg>
  );
}

export function SnoozeFun() {
  const { data } = useStore();
  if (data.wakeLogs.length === 0) return null;
  const t = today();
  const b = snoozeBank(data.wakeLogs, `${t.slice(0, 7)}-01`);
  const h = Math.floor(b.minutes / 60);
  const monthName = parseDate(t).toLocaleDateString('de-DE', { month: 'long' });
  return (
    <Panel title="Schlummern">
      <Sleeper mood={sleeperMood(b)} />
      <p className="lead">
        {h > 0 ? `${h}:${String(b.minutes % 60).padStart(2, '0')} Stunden` : `${b.minutes} Minuten`}.{' '}
        <span>So lange lagst du im {monthName} nach dem Klingeln noch. Geschlummert hast du {times(b.presses)}. {snoozeLine(b)}</span>
      </p>
      <p className="note">{b.current > 0 ? `Gerade ${times(b.current)} in Folge sofort raus` : 'Heute geschlummert, morgen neue Runde'}{b.best > 0 ? `. Rekord: ${b.best} Morgen ohne Schlummern` : ''}.</p>
    </Panel>
  );
}

/* ---------- 6 Kalender: Wochen-Tetris ---------- */

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

export function WeekTetris() {
  const entries = useCalendarEntries();
  const t = today();
  const days = weekDays(t);
  const load = weekLoad(entries, days);
  const v = weekVerdict(load);
  const max = Math.max(240, ...load.map((d) => d.minutes));
  const name = (d: string) => parseDate(d).toLocaleDateString('de-DE', { weekday: 'long' });
  return (
    <Panel title="Wie voll die Woche ist">
      <div className="tetris" aria-hidden="true">
        {load.map((d, i) => (
          <div key={d.date} className={`${d.date === v.busiest?.date ? 'busiest' : ''} ${d.date === t ? 'now' : ''}`}>
            <span>{d.blocks.slice(0, 10).map((b, k) => <i key={b.key + k} style={{ height: `${Math.max(6, (b.minutes / max) * 100)}%`, ['--k' as string]: k + i }} />)}</span>
            {WEEKDAYS[i]}
          </div>
        ))}
      </div>
      <p className="lead">
        {v.busiest ? `${name(v.busiest.date)}.` : 'Noch leer.'}{' '}
        <span>{v.busiest ? `Da ist ${busyLine(v.busiest)}` : 'Diese Woche ist noch kein Termin drin.'}{v.freest ? ` ${name(v.freest.date)} dagegen: ${freeLine(v.freest)}` : ''}</span>
      </p>
      <p className="note">Noch {v.freeHours} freie Stunden diese Woche, genug für {Math.floor(v.freeHours / WALK_HOURS)} lange Spaziergänge.</p>
    </Panel>
  );
}

/* ---------- 7 Aufgaben: Erledigt-Turm ---------- */

export function DoneTower() {
  const { data } = useStore();
  const count = doneCount(data.tasks);
  const prev = useRef(count);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (count > prev.current) setFresh(true);
    prev.current = count;
  }, [count]);
  const m = measure(count * BLOCK_M, HEIGHTS);
  const shown = Math.min(12, count);
  if (!count) return null;
  return (
    <Panel title="Erledigt">
      <div className="tower" aria-hidden="true">
        {Array.from({ length: shown }, (_, i) => {
          const n = count - shown + i;
          return <i key={n} className={i === shown - 1 && fresh ? 'new' : ''} style={{ transform: `rotate(${((n * 37) % 5) - 2}deg)`, width: `${74 + ((n * 13) % 24)}%` }} />;
        })}
      </div>
      <p className="lead"><CountUp value={count} />. <span>{count === 1 ? 'Eine Aufgabe' : 'Aufgaben'}, übereinandergelegt {num(count * BLOCK_M * 100, 0)} cm hoch. {towerLine(count)}</span></p>
      {m.next && <Progress value={Math.max(3, m.share * 100)} />}
    </Panel>
  );
}

/* ---------- 8 Schritte und Schlaf ---------- */

/** Ein Schaf, das über den Zaun springt */
function Sheep({ i }: { i: number }) {
  return (
    <svg viewBox="0 0 44 36" className="sketch thin" style={{ ['--i' as string]: i }} aria-hidden="true">
      <path d="M9 24c-6-1-7-9-1-10 0-6 8-8 11-4 4-4 11-1 11 4 6 0 7 9 1 10-3 4-19 4-22 0zM14 27v6M26 27v6M31 14c2-4 10-4 10 2 0 4-5 6-9 4" />
    </svg>
  );
}

export function StepsFun() {
  const { data } = useStore();
  const t = today();
  if (!data.healthDays.length) return null;
  const w = walked(data.healthDays, t);
  const m = measure(w.weekKm, DISTANCES);
  const year = measure(w.yearKm, DISTANCES);
  const avgSleep = w.sleepNights ? w.weekSleepMin / w.sleepNights : 0;
  const sheep = Math.round((w.weekSleepMin / 60) * SHEEP_PER_HOUR);
  const share = m.next ? m.share : 1;
  return (
    <Panel title="Zu Fuß unterwegs">
      <Walk share={share} goal={m.next ? m.next.label.replace(/^(einen|den) /, '') : 'Ziel'} />
      <p className="lead"><CountUp value={w.weekKm} format={(v) => `${num(v)} km`} />. <span>In den letzten 7 Tagen. {walkLine(w.weekKm)}</span></p>
      {w.yearKm > 0 && <p className="note">Seit Jahresbeginn {num(w.yearKm, 0)} km{year.passed ? `, das ist ${year.times >= 2 ? `${howOften(year.times)} ` : ''}${year.passed.label}` : ''}.</p>}
      {w.sleepNights > 0 && (
        <>
          <div className={`sheep ${avgSleep > 0 && avgSleep < 360 ? 'tired' : ''}`} aria-hidden="true">{[0, 1, 2].map((i) => <Sheep key={i} i={i} />)}</div>
          <p className="lead">{num(sheep, 0)} Schäfchen. <span>{num(avgSleep / 60)} Stunden Schlaf pro Nacht. {sheepLine(avgSleep)}</span></p>
        </>
      )}
    </Panel>
  );
}

/** Der Weg als Linie, der Punkt ist, wo du gerade bist */
function Walk({ share, goal }: { share: number; goal: string }) {
  const path = useRef<SVGPathElement>(null);
  const [at, setAt] = useState<[number, number]>([14, 62]);
  useEffect(() => {
    const p = path.current?.getPointAtLength(path.current.getTotalLength() * Math.min(1, share));
    if (p) setAt([p.x, p.y]);
  }, [share]);
  const d = 'M14 62C70 6 120 86 170 36S260 26 286 18';
  return (
    <svg viewBox="0 0 300 84" className="walk" role="img" aria-label={`${Math.round(share * 100)} % bis ${goal}`}>
      <path ref={path} d={d} className="arc-line" />
      <path d={d} pathLength={100} className="arc-will" style={{ strokeDasharray: `${share * 100} 100` }} />
      <circle cx={at[0]} cy={at[1]} r="9" />
      <text x="292" y="42" textAnchor="end">{goal}</text>
    </svg>
  );
}
