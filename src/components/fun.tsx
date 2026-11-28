import { useEffect, useRef, useState } from 'react';
import { Beer, Car, Coffee, Fish, Music, Piano, Pizza, Popcorn, Refrigerator, Sandwich, TramFront, type LucideIcon } from 'lucide-react';
import { useStore } from '../store';
import { addDays, parseDate, today } from '../lib/dates';
import { formatMoney, monthKey, streak } from '../lib/life';
import { weekDays } from '../lib/calendar';
import {
  busyLine, candleBurn, DISTANCES, doneCount, filmLine, freeLine, gardenLine, HEIGHTS, insteadOf, liftedBetween, liftLine, measure, monthMoney,
  pigLine, plantStage, REPS_PER_FLOOR, SHEEP_PER_HOUR, sheepLine, sleeperMood, snoozeBank, snoozeLine, timesLabel, towerLine, walked, walkLine,
  WALK_HOURS, weekLoad, weekVerdict, WEIGHT_PLURAL, WEIGHTS, BLOCK_M, type PigMood, type PlantStage, type SleeperMood,
} from '../lib/fun';
import { CountUp, Panel } from './ui';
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

function Elephant() {
  return (
    <svg viewBox="0 0 64 52" width="54" height="44" aria-hidden="true">
      <g fill="currentColor">
        <ellipse cx="28" cy="26" rx="20" ry="14" />
        <circle cx="47" cy="19" r="10" />
        <path d="M53 23 q8 5 3 18 q-1 3 -3 1 q2 -9 -3 -14z" />
        <rect x="12" y="32" width="7" height="15" rx="3" /><rect x="22" y="34" width="7" height="13" rx="3" />
        <rect x="31" y="34" width="7" height="13" rx="3" /><rect x="39" y="30" width="7" height="17" rx="3" />
      </g>
      <ellipse cx="41" cy="18" rx="5" ry="7" fill="currentColor" opacity="0.7" />
      <circle cx="49" cy="17" r="1.4" fill="var(--hero-dark)" />
    </svg>
  );
}

const WEIGHT_ICONS: Record<string, LucideIcon> = { kuehlschrank: Refrigerator, fluegel: Piano, auto: Car, tram: TramFront, wal: Fish };

function WeightIcon({ k }: { k: string }) {
  if (k === 'elefant') return <Elephant />;
  const Icon = WEIGHT_ICONS[k] ?? Refrigerator;
  return <Icon size={40} strokeWidth={1.6} />;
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
  const when = range === 'woche' ? 'in den letzten 7 Tagen' : range === 'monat' ? 'diesen Monat' : 'insgesamt';
  return (
    <section className="fun-hero rise-in" aria-label="Was du gestemmt hast">
      <div className="fun-hero-head">
        <span className="fun-hero-label">Was du gestemmt hast</span>
        <Seg value={range} onChange={setRange} label="Zeitraum" options={[['woche', 'Woche'], ['monat', 'Monat'], ['gesamt', 'Gesamt']]} />
      </div>
      <div className="lift-row">
        <div className="lift-things" aria-hidden="true">
          {m.passed ? Array.from({ length: shown }, (_, i) => (
            <span key={`${range}-${i}`} className="lift-thing" style={{ ['--i' as string]: i }}><WeightIcon k={m.passed!.key} /></span>
          )) : <span className="lift-thing ghost"><WeightIcon k={WEIGHTS[0].key} /></span>}
          {m.passed && m.times > 5 && <em>×{timesLabel(m.times)}</em>}
        </div>
        <div className="lift-text">
          <strong><CountUp value={l.kg} format={kg} /></strong>
          <span>
            {when} bewegt
            {m.passed && <> – das sind <b>{m.times >= 2 ? `${timesLabel(m.times)} ${WEIGHT_PLURAL[m.passed.key]}` : `mehr als ein ${m.passed.label}`}</b></>}.
            {' '}{liftLine(m)}
          </span>
        </div>
      </div>
      {m.next && (
        <>
          <div className="fun-progress"><span style={{ width: `${Math.max(3, m.share * 100)}%` }} /></div>
          <small className="fun-progress-label">Nächstes Ziel: {m.next.label} ({kg(m.next.value)})</small>
        </>
      )}
      {l.bodyReps > 0 && (
        <p className="fun-hero-note">Dazu {num(l.bodyReps, 0)} Wiederholungen ohne Gewicht – das sind etwa {num(Math.max(1, Math.round(l.bodyReps / REPS_PER_FLOOR)), 0)} Stockwerke Treppe.</p>
      )}
    </section>
  );
}

/* ---------- 2 Gewohnheiten: Garten ---------- */

function Plant({ stage, watered }: { stage: PlantStage; watered: boolean }) {
  return (
    <svg viewBox="0 0 60 110" className={`plant plant-${stage}`} aria-hidden="true">
      {watered && <path className="plant-drop" d="M44 8 q5 7 0 11 q-5 -4 0 -11z" />}
      {stage === 'samen' && <ellipse cx="30" cy="104" rx="5" ry="3.5" fill="#9c7a4e" />}
      {stage === 'keim' && (
        <g className="plant-sway">
          <path d="M30 108 V86" stroke="var(--brand)" strokeWidth="3" />
          <path d="M30 90 q-12 -2 -14 -12 q12 0 14 10z M30 86 q12 -4 12 -14 q-10 2 -12 12z" fill="#5ED486" />
        </g>
      )}
      {stage === 'busch' && (
        <g className="plant-sway">
          <path d="M30 108 V62" stroke="var(--brand)" strokeWidth="3.5" />
          <circle cx="22" cy="66" r="13" fill="#3CC56B" /><circle cx="38" cy="60" r="14" fill="var(--brand)" /><circle cx="30" cy="50" r="11" fill="#5ED486" />
          <circle cx="24" cy="62" r="2.6" fill="#FF6B6B" /><circle cx="40" cy="54" r="2.6" fill="#FF6B6B" />
        </g>
      )}
      {stage === 'blume' && (
        <g className="plant-sway">
          <path d="M30 108 V28" stroke="var(--brand)" strokeWidth="3.5" />
          <path d="M30 80 q-18 -5 -21 -18 q16 0 21 13z M30 62 q18 -5 21 -18 q-16 0 -21 13z" fill="var(--brand)" />
          <g transform="translate(30 24)">
            {[0, 45, 90, 135].map((a) => <ellipse key={a} rx="5" ry="13" fill="#FFC93C" transform={`rotate(${a})`} />)}
            <circle r="7" fill="#7A4A1F" />
          </g>
        </g>
      )}
      {stage === 'baum' && (
        <g className="plant-sway">
          <path d="M30 108 V58 M30 74 l-10 -10 M30 68 l9 -9" stroke="#8B5E34" strokeWidth="5" strokeLinecap="round" />
          <circle cx="18" cy="44" r="16" fill="#2BA350" /><circle cx="42" cy="42" r="16" fill="var(--brand)" /><circle cx="30" cy="26" r="18" fill="#5ED486" />
          <circle cx="20" cy="40" r="2.6" fill="#FF6B6B" /><circle cx="38" cy="30" r="2.6" fill="#FF6B6B" /><circle cx="44" cy="46" r="2.6" fill="#FF6B6B" />
        </g>
      )}
      {stage === 'welk' && (
        <g>
          <path d="M30 108 V76 q0 -12 -12 -10" stroke="#A89B7E" strokeWidth="3" fill="none" />
          <ellipse cx="15" cy="70" rx="6" ry="3.5" fill="#C2A878" transform="rotate(30 15 70)" />
          <ellipse cx="22" cy="104" rx="7" ry="2.5" fill="#C2A878" />
        </g>
      )}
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
      <div className="garden" style={{ ['--n' as string]: plants.length }}>
        {plants.map((p, i) => (
          <div key={p.habit.id} className="garden-bed rise-in" style={{ ['--delay' as string]: `${i * 60}ms` }} title={`${p.habit.name}: ${p.streak} ${p.streak === 1 ? 'Tag' : 'Tage'} in Folge`}>
            <Plant key={`${p.habit.id}-${p.doneToday}`} stage={p.stage} watered={p.doneToday} />
            <span className="garden-soil"><b>{p.streak}</b> {p.streak === 1 ? 'Tag' : 'Tage'}</span>
            <small>{p.habit.name}</small>
          </div>
        ))}
      </div>
      <p className="fun-line">{gardenLine(plants.map((p) => ({ name: p.habit.name, stage: p.stage })))}</p>
    </Panel>
  );
}

/* ---------- 3 Finanzen: Sparschwein und Döner-Kurs ---------- */

const THING_ICONS: Record<string, LucideIcon> = { doener: Sandwich, pizza: Pizza, kino: Popcorn, kaffee: Coffee, musik: Music, bier: Beer };
const PIG_SCALE: Record<PigMood, number> = { leer: 0.82, traurig: 0.9, ok: 1, dick: 1.14 };

function Pig({ mood, coinKey }: { mood: PigMood; coinKey: number }) {
  const sad = mood === 'leer' || mood === 'traurig';
  return (
    <svg viewBox="0 0 140 130" className="pig" aria-hidden="true">
      <g key={coinKey} className="pig-coin">
        <circle cx="78" cy="14" r="9" fill="#FFC93C" stroke="#E0A800" strokeWidth="2" />
        <text x="78" y="18" textAnchor="middle" fontSize="10" fontWeight="800" fill="#9A7400">€</text>
      </g>
      <g className="pig-body" style={{ transform: `scaleX(${PIG_SCALE[mood]})` }}>
        <ellipse cx="70" cy="78" rx="50" ry="36" fill="#FFB3C1" />
        <circle cx="116" cy="72" r="13" fill="#FF9BAE" /><circle cx="112" cy="70" r="2.2" fill="#B05068" /><circle cx="120" cy="70" r="2.2" fill="#B05068" />
        <path d="M42 48 l8 -16 l10 14z M78 44 l8 -14 l8 14z" fill="#FF9BAE" />
        <circle cx="96" cy="62" r="3" fill="#222" />
        {sad && <path d="M90 52 l10 4" stroke="#222" strokeWidth="2" strokeLinecap="round" />}
        <path d={sad ? 'M98 92 q6 -5 12 0' : 'M98 88 q6 5 12 0'} stroke="#B05068" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <rect x="62" y="42" width="22" height="4" rx="2" fill="#B05068" />
        <rect x="36" y="104" width="12" height="16" rx="4" fill="#FF9BAE" /><rect x="88" y="104" width="12" height="16" rx="4" fill="#FF9BAE" />
        <path d="M21 74 q-12 -4 -8 -14 q6 6 0 10" stroke="#FF9BAE" strokeWidth="3" fill="none" />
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
      <div className="pig-row">
        <Pig mood={m.mood} coinKey={incomes} />
        <div className="fun-text">
          <strong className={m.net < 0 ? 'fun-bad' : ''}>
            <CountUp value={m.net} format={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatMoney(Math.abs(v))}`} />
          </strong>
          <span>{m.net >= 0 ? 'diesen Monat übrig.' : 'diesen Monat im Minus.'} {pigLine(m)}</span>
        </div>
      </div>
      {m.top && things.length > 0 && (
        <>
          <p className="fun-sub"><b>{m.top.category}: {formatMoney(m.top.amount)}</b> – stattdessen hättest du …</p>
          <div className="money-fun">
            {things.slice(0, 6).map(({ thing, count }, i) => {
              const Icon = THING_ICONS[thing.key];
              return (
                <div key={`${month}-${thing.key}`} className="money-thing rise-in" style={{ ['--delay' as string]: `${i * 50}ms` }}>
                  <span className="money-icon"><Icon size={20} strokeWidth={2} /></span>
                  <strong><CountUp value={count} /></strong>
                  <span>{thing.label}</span>
                </div>
              );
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
    <section className="fun-hero candle-card" aria-label="Fokus-Kerze">
      <svg viewBox="0 0 90 150" className="candle" aria-hidden="true">
        <defs>
          <radialGradient id="candle-glow"><stop offset="0" stopColor="#FFC93C" stopOpacity="0.5" /><stop offset="1" stopColor="#FFC93C" stopOpacity="0" /></radialGradient>
        </defs>
        {lit && <circle cx="45" cy={top - 16} r="40" fill="url(#candle-glow)" />}
        {burning && (
          <g className={`candle-flame${lit ? '' : ' paused'}`} style={{ transformOrigin: `45px ${top - 4}px` }}>
            <path d={`M45 ${top - 34} q12 16 0 30 q-12 -14 0 -30z`} fill="#FFB020" />
            <path d={`M45 ${top - 22} q5 8 0 16 q-5 -8 0 -16z`} fill="#FFF3C4" />
          </g>
        )}
        {puff > 0 && !burning && (
          <g key={puff} className="candle-puff"><circle cx="45" cy={top - 14} r="6" /><circle cx="50" cy={top - 26} r="8" /><circle cx="43" cy={top - 40} r="10" /></g>
        )}
        <line x1="45" y1={top - 6} x2="45" y2={top} stroke="#555" strokeWidth="2" />
        <rect x="28" y={top} width="34" height={height} rx="5" fill="#F4EFE4" />
        <path d={`M28 ${top + 6} q8 6 12 0 q4 10 8 0`} fill="#E9E1CF" />
        <rect x="18" y="126" width="54" height="8" rx="4" fill="#5A5F5C" />
      </svg>
      <div className="fun-text">
        <span className="fun-hero-label">{burning ? (lit ? 'Kerze brennt' : 'Pause – Kerze flackert') : 'Heute fokussiert'}</span>
        <strong><CountUp value={minutes} format={(v) => (v >= 60 ? `${Math.floor(v / 60)} h ${String(Math.round(v % 60)).padStart(2, '0')} min` : `${Math.round(v)} min`)} /></strong>
        <span>{filmLine(minutes)}</span>
        {burning && <small className="fun-hero-note">Diese Kerze brennt noch {Math.ceil(left / 60_000)} min.</small>}
        {!burning && <small className="fun-hero-note">Starte den Timer, dann zündet die Kerze. Abbrechen bläst sie aus.</small>}
      </div>
    </section>
  );
}

/* ---------- 5 Wecker: Schlummer-Konto ---------- */

function Sleeper({ mood }: { mood: SleeperMood }) {
  const deep = mood === 'tief';
  const awake = mood === 'wach';
  return (
    <div className={`sleeper sleeper-${mood}`} aria-hidden="true">
      <svg viewBox="0 0 130 120" width="130" height="120">
        <rect x="8" y="70" width="114" height="34" rx="10" fill="var(--fun-bed)" />
        <rect x="8" y="56" width="40" height="24" rx="10" fill="var(--card)" stroke="var(--fun-bed)" />
        <g transform={awake ? 'translate(0 -10)' : deep ? 'translate(0 6)' : undefined}>
          <circle cx="36" cy="60" r="15" fill="#FFD9B8" />
          {awake
            ? <><circle cx="31" cy="59" r="2" fill="#7A5A40" /><circle cx="41" cy="59" r="2" fill="#7A5A40" /><path d="M31 66 q5 4 10 0" stroke="#7A5A40" strokeWidth="2" fill="none" strokeLinecap="round" /></>
            : <path d="M28 60 q4 3 8 0 M38 60 q4 3 8 0" stroke="#7A5A40" strokeWidth="2" fill="none" strokeLinecap="round" />}
          <path d="M22 54 q14 -18 30 0" fill="#7A5A40" />
        </g>
        <path d={deep ? 'M24 62 h98 v14 q-50 10 -98 0z' : 'M40 72 h82 v14 q-40 10 -82 0z'} fill="#8F9BFF" />
      </svg>
      {!awake && (
        <span className="zzz">
          <i>z</i><i>Z</i>{deep && <i>Z</i>}
        </span>
      )}
    </div>
  );
}

export function SnoozeFun() {
  const { data } = useStore();
  if (data.wakeLogs.length === 0) return null;
  const t = today();
  const b = snoozeBank(data.wakeLogs, `${t.slice(0, 7)}-01`);
  const mood = sleeperMood(b);
  const h = Math.floor(b.minutes / 60);
  const monthName = parseDate(t).toLocaleDateString('de-DE', { month: 'long' });
  return (
    <Panel title="Schlummer-Konto">
      <div className="pig-row">
        <Sleeper mood={mood} />
        <div className="fun-text">
          <strong>{h > 0 ? `${h} h ${String(b.minutes % 60).padStart(2, '0')} min` : `${b.minutes} min`}</strong>
          <span>im {monthName} zwischen Klingeln und Aufstehen ({b.presses}× geschlummert). {snoozeLine(b)}</span>
        </div>
      </div>
      <div className="fun-chips">
        {b.best > 0 && <span className="fun-chip good">Rekord: {b.best} {b.best === 1 ? 'Morgen' : 'Morgen'} ohne Schlummern</span>}
        <span className="fun-chip">{b.current > 0 ? `Gerade: ${b.current} in Folge sofort raus` : 'Heute geschlummert – morgen neue Runde'}</span>
      </div>
    </Panel>
  );
}

/* ---------- 6 Kalender: Wochen-Tetris ---------- */

const KIND_COLORS: Record<string, string> = { event: '#7FB6FF', lecture: '#C792FF', exam: '#FF8A65', project: '#FFC93C', trip: '#2BB35A' };
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

export function WeekTetris() {
  const entries = useCalendarEntries();
  const t = today();
  const days = weekDays(t);
  const load = weekLoad(entries, days);
  const v = weekVerdict(load);
  const max = Math.max(240, ...load.map((d) => d.minutes));
  const name = (d: string) => parseDate(d).toLocaleDateString('de-DE', { weekday: 'long' });
  const kindOf = new Map(entries.map((e) => [e.key, e.kind]));
  return (
    <Panel title="Wochen-Tetris">
      <div className="tetris" aria-hidden="true">
        {load.map((d, i) => (
          <div key={d.date} className={`tetris-col${d.date === v.busiest?.date ? ' busy' : ''}${d.date === v.freest?.date ? ' free' : ''}${d.date === t ? ' today' : ''}`}>
            <div className="tetris-stack">
              {d.blocks.slice(0, 10).map((b, k) => (
                <i key={b.key + k} style={{ height: `${Math.max(6, (b.minutes / max) * 100)}%`, background: b.color || KIND_COLORS[kindOf.get(b.key) ?? 'event'] || KIND_COLORS.event, ['--k' as string]: k + i }} />
              ))}
            </div>
            <small>{WEEKDAYS[i]}</small>
          </div>
        ))}
      </div>
      <p className="fun-line">
        {v.busiest ? <><b>{name(v.busiest.date)}</b> ist {busyLine(v.busiest)} </> : 'Diese Woche ist noch kein einziger Termin drin. '}
        {v.freest && <><b>{name(v.freest.date)}</b> dagegen: {freeLine(v.freest)}</>}
      </p>
      <p className="muted small">Freie Stunden diese Woche: {v.freeHours} – genug für {Math.floor(v.freeHours / WALK_HOURS)} lange Spaziergänge.</p>
    </Panel>
  );
}

/* ---------- 7 Aufgaben: Erledigt-Turm ---------- */

const BLOCK_COLORS = ['#2BB35A', '#FFC93C', '#7FB6FF', '#FF8A65', '#C792FF', '#5ED486'];

export function DoneTower() {
  const { data } = useStore();
  const count = doneCount(data.tasks);
  const prev = useRef(count);
  const [party, setParty] = useState(0);
  useEffect(() => {
    if (count > prev.current) setParty((p) => p + 1);
    prev.current = count;
  }, [count]);
  const m = measure(count * BLOCK_M, HEIGHTS);
  const shown = Math.min(12, count);
  return (
    <section className="tower-card" aria-label="Erledigt-Turm">
      <div className="tower" aria-hidden="true">
        {Array.from({ length: shown }, (_, i) => {
          const n = count - shown + i;
          return <i key={n} className={i === shown - 1 && party ? 'tower-new' : ''} style={{ background: BLOCK_COLORS[n % BLOCK_COLORS.length], transform: `rotate(${((n * 37) % 7) - 3}deg)`, width: `${78 + ((n * 13) % 20)}%` }} />;
        })}
        {party > 0 && (
          <span key={party} className="confetti">
            {BLOCK_COLORS.map((c, i) => <i key={c} style={{ background: c, ['--x' as string]: `${(i - 2.5) * 18}px`, ['--y' as string]: `${-30 - (i % 3) * 14}px`, animationDelay: `${i * 40}ms` }} />)}
          </span>
        )}
      </div>
      <div className="fun-text">
        <strong><CountUp value={count} /></strong>
        <span>{count === 1 ? 'Aufgabe' : 'Aufgaben'} erledigt, je ein Klötzchen ({num(count * BLOCK_M * 100, 0)} cm). {towerLine(count)}</span>
        {m.next && <span className="fun-progress small"><span style={{ width: `${Math.max(3, m.share * 100)}%` }} /></span>}
      </div>
    </section>
  );
}

/* ---------- 8 Schritte und Schlaf ---------- */

function Sheep({ tired, i }: { tired: boolean; i: number }) {
  return (
    <svg viewBox="0 0 40 30" className={`sheep${tired ? ' tired' : ''}`} style={{ ['--i' as string]: i }} aria-hidden="true">
      <g fill="var(--fun-wool)" stroke="var(--fun-wool-line)" strokeWidth="1">
        <circle cx="12" cy="14" r="7" /><circle cx="20" cy="11" r="8" /><circle cx="27" cy="14" r="7" /><circle cx="19" cy="18" r="7" />
      </g>
      <ellipse cx="33" cy="12" rx="5" ry="4" fill="#444" />
      <rect x="12" y="22" width="2.4" height="7" fill="#444" /><rect x="24" y="22" width="2.4" height="7" fill="#444" />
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
      <svg viewBox="0 0 300 80" className="walk-map" aria-hidden="true">
        <path d="M14 62 C70 6, 120 86, 170 36 S 260 26, 286 18" pathLength="100" className="walk-track" />
        <path d="M14 62 C70 6, 120 86, 170 36 S 260 26, 286 18" pathLength="100" className="walk-done" style={{ strokeDasharray: `${share * 100} 100` }} />
        <circle cx="14" cy="62" r="6" className="walk-start" />
        <circle cx="286" cy="18" r="6" className="walk-goal" />
        <text x="292" y="40" textAnchor="end" className="walk-label">{m.next ? m.next.label.replace(/^(einen|den) /, '') : 'Ziel'}</text>
      </svg>
      <div className="walk-row">
        <strong><CountUp value={w.weekKm} format={(v) => `${num(v)} km`} /></strong>
        <span>in den letzten 7 Tagen. {walkLine(w.weekKm)}</span>
      </div>
      <div className="fun-chips">
        {w.yearKm > 0 && <span className="fun-chip">Seit Jahresbeginn {num(w.yearKm, 0)} km{year.passed ? ` – ${year.times >= 2 ? `${timesLabel(year.times)}-mal ` : ''}${year.passed.label}` : ''}</span>}
      </div>
      {w.sleepNights > 0 && (
        <div className="sheep-row">
          <div className="sheep-fence" aria-hidden="true">{[0, 1, 2].map((i) => <Sheep key={i} i={i} tired={avgSleep > 0 && avgSleep < 360} />)}</div>
          <span><b>{num(sheep, 0)} Schäfchen</b> gezählt ({num(avgSleep / 60)} h pro Nacht). {sheepLine(avgSleep)}</span>
        </div>
      )}
    </Panel>
  );
}
