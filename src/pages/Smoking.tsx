import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Beer, Bus, Car, Church, Coffee, Fish, Goal, Landmark as LandmarkIcon, Minus, Mountain, Music, Pizza, Plus, Popcorn, Sandwich, Settings2, TrainFront, type LucideIcon } from 'lucide-react';
import { useStore } from '../store';
import type { Cigarette, SmokingSettings } from '../types';
import { addDays, parseDate, toDateStr, today } from '../lib/dates';
import { formatMoney } from '../lib/life';
import {
  ashtrayLine, cigaretteLength, moneyEquivalents,
  cigaretteAt, cigaretteTime, daySeries, durationLabel, factOfDay, hourHistogram, lastCigarette, longestBreak, MILESTONES,
  milestoneProgress, monthSeries, nicotineCurve, peakHour, personalFacts, pricePer, smokingSettings, smokingStats, sortCigarettes,
  weekdayAverages,
} from '../lib/smoking';
import { CountUp, Empty, PageHeader, Panel } from '../components/ui';
import { Sheet } from '../components/sheet';
import { useToast } from '../components/toast';

const WARN = '#FF9500';
const OVER = '#FF453A';
const num = (v: number, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d });
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

function useNow(stepMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), stepMs);
    return () => clearInterval(id);
  }, [stepMs]);
  return now;
}

/** Ring um die Zahl von heute: füllt sich bis zum Limit, danach orange/rot */
function LimitRing({ count, limit }: { count: number; limit: number }) {
  const r = 54;
  const c = 2 * Math.PI * r;
  const share = limit > 0 ? Math.min(1, count / limit) : Math.min(1, count / 20);
  const color = limit > 0 && count > limit ? OVER : limit > 0 && count === limit ? WARN : 'var(--brand)';
  return (
    <svg className="smoke-ring" viewBox="0 0 128 128" aria-hidden="true">
      <circle cx="64" cy="64" r={r} fill="none" stroke="rgb(255 255 255 / 0.1)" strokeWidth="11" />
      <circle cx="64" cy="64" r={r} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round"
        strokeDasharray={`${c * share} ${c}`} transform="rotate(-90 64 64)" style={{ transition: 'stroke-dasharray 0.7s var(--spring), stroke 0.3s' }} />
    </svg>
  );
}

function Hero({ logs, settings, now }: { logs: Cigarette[]; settings: SmokingSettings; now: Date }) {
  const { add, remove } = useStore();
  const { show } = useToast();
  const t = toDateStr(now);
  const todays = sortCigarettes(logs.filter((c) => c.date === t));
  const count = todays.length;
  const last = lastCigarette(logs);
  const since = last ? now.getTime() - last.getTime() : 0;
  const [puffs, setPuffs] = useState<number[]>([]);
  const plus = () => {
    const puff = Date.now();
    setPuffs((p) => [...p, puff]);
    setTimeout(() => setPuffs((p) => p.filter((x) => x !== puff)), 1800);
    const id = add('cigarettes', cigaretteAt(new Date()));
    show(`Zigarette um ${cigaretteAt(new Date()).time} eingetragen`, { label: 'Widerrufen', run: () => remove('cigarettes', id) });
  };
  const minus = () => {
    const lastToday = todays[todays.length - 1];
    if (lastToday) remove('cigarettes', lastToday.id);
  };
  const left = settings.limit > 0 ? settings.limit - count : null;
  return (
    <section className="smoke-hero rise-in">
      <div className="smoke-hero-count">
        <LimitRing count={count} limit={settings.limit} />
        <div className="smoke-hero-num">
          <strong><CountUp value={count} /></strong>
          <span>{settings.limit > 0 ? `von ${settings.limit}` : 'heute'}</span>
        </div>
      </div>
      <div className="smoke-hero-side">
        <span className="smoke-hero-label">Heute geraucht</span>
        <span className="smoke-hero-since">
          {last ? <>Letzte vor <strong>{durationLabel(since)}</strong></> : 'Noch nichts eingetragen'}
        </span>
        <span className="smoke-hero-meta">
          {formatMoney(count * pricePer(settings))}
          {left !== null && <> · {left > 0 ? `noch ${left} im Limit` : left === 0 ? 'Limit erreicht' : `${-left} über dem Limit`}</>}
        </span>
        <div className="smoke-hero-actions">
          <button type="button" className="smoke-minus" onClick={minus} disabled={!count} aria-label="Letzte von heute löschen"><Minus size={18} strokeWidth={2.6} /></button>
          <button type="button" className="smoke-plus" onClick={plus}>
            <Plus size={20} strokeWidth={2.8} /> Zigarette
            {puffs.map((p) => <span key={p} className="smoke-puffs" aria-hidden="true"><i /><i /><i /></span>)}
          </button>
        </div>
      </div>
    </section>
  );
}

function Tile({ label, value, hint, tone, delay }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'good' | 'bad'; delay: number }) {
  return (
    <div className="stat rise-in" style={{ ['--delay' as string]: `${delay}ms` }}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint && <span className={`stat-hint ${tone ? `smoke-${tone}` : ''}`}>{hint}</span>}
    </div>
  );
}

type Range = '7' | '30' | '12m';

/** Balken mit gestrichelter Limit-Linie */
function Bars({ bars, limit }: { bars: { key: string; label: string; value: number; today?: boolean; title: string }[]; limit: number }) {
  const max = Math.max(1, limit, ...bars.map((b) => b.value));
  const dense = bars.length > 14;
  return (
    <div className={`smoke-bars ${dense ? 'dense' : ''}`}>
      {limit > 0 && <span className="smoke-limit" style={{ bottom: `calc(${(limit / max) * 100}% * 0.86 + 22px)` }}><em>Limit {limit}</em></span>}
      {bars.map((b, i) => {
        const color = limit > 0 && b.value > limit ? OVER : b.today ? 'var(--brand)' : 'var(--smoke-bar)';
        return (
          <div key={b.key} className={`smoke-bar ${b.today ? 'today' : ''}`} title={b.title}>
            {!dense && b.value > 0 && <b>{num(b.value)}</b>}
            <span className="smoke-bar-col"><span style={{ height: `${(b.value / max) * 100}%`, background: color, animationDelay: `${i * 18}ms` }} /></span>
            <small>{b.label}</small>
          </div>
        );
      })}
    </div>
  );
}

function History({ logs, t, limit }: { logs: Cigarette[]; t: string; limit: number }) {
  const [range, setRange] = useState<Range>('7');
  const bars = useMemo(() => {
    if (range === '12m') {
      return monthSeries(logs, t, 12).map((m) => ({
        key: m.month, label: MONTHS[Number(m.month.slice(5)) - 1].slice(0, 1), value: m.days ? m.count / m.days : 0,
        today: m.month === t.slice(0, 7), title: `${MONTHS[Number(m.month.slice(5)) - 1]}: ${m.count} (Ø ${num(m.days ? m.count / m.days : 0)} pro Tag)`,
      }));
    }
    const days = Number(range);
    return daySeries(logs, t, days).map((d, i) => ({
      key: d.date, value: d.count, today: d.date === t, title: `${parseDate(d.date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })}: ${d.count}`,
      label: days === 7 ? WEEKDAYS[(parseDate(d.date).getDay() + 6) % 7] : i % 5 === 4 || d.date === t ? String(Number(d.date.slice(8))) : '',
    }));
  }, [logs, t, range]);
  return (
    <Panel title="Verlauf" actions={
      <div className="segmented" role="radiogroup" aria-label="Zeitraum">
        {([['7', '7 Tage'], ['30', '30 Tage'], ['12m', 'Jahr']] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={range === k} className={range === k ? 'selected' : ''} onClick={() => setRange(k)}>{l}</button>
        ))}
      </div>
    }>
      <Bars bars={bars} limit={limit} />
      {range === '12m' && <p className="muted small">Schnitt pro Tag in jedem Monat.</p>}
    </Panel>
  );
}

/** Kalender der letzten 18 Wochen, je dunkler, desto mehr */
function Heatmap({ logs, t }: { logs: Cigarette[]; t: string }) {
  const weeks = 18;
  const end = addDays(t, 6 - ((parseDate(t).getDay() + 6) % 7));
  const days = daySeries(logs, end, weeks * 7);
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <Panel title="Kalender">
      <div className="smoke-heat" style={{ ['--weeks' as string]: weeks }}>
        {WEEKDAYS.map((w, i) => <span key={w} className="smoke-heat-wd" style={{ gridRow: i + 1 }}>{i % 2 === 0 ? w : ''}</span>)}
        {days.map((d, i) => {
          const future = d.date > t;
          const level = d.count ? 0.18 + 0.82 * (d.count / max) : 0;
          return (
            <span key={d.date} className={`smoke-heat-cell ${d.date === t ? 'today' : ''} ${future ? 'future' : ''}`}
              style={{ gridColumn: Math.floor(i / 7) + 2, gridRow: (i % 7) + 1, ['--lv' as string]: level }}
              title={`${parseDate(d.date).toLocaleDateString('de-DE')}: ${d.count}`} />
          );
        })}
      </div>
      <div className="smoke-heat-legend muted small"><span>weniger</span>{[0, 0.3, 0.55, 0.8, 1].map((l) => <i key={l} style={{ ['--lv' as string]: l }} />)}<span>mehr</span></div>
    </Panel>
  );
}

function Rhythm({ logs, t }: { logs: Cigarette[]; t: string }) {
  const from = addDays(t, -29);
  const bins = hourHistogram(logs, from);
  const peak = peakHour(bins);
  const max = Math.max(1, ...bins);
  const wd = weekdayAverages(logs, t, 8);
  const wdMax = Math.max(1, ...wd);
  const topDay = wd.some((v) => v > 0) ? wd.indexOf(Math.max(...wd)) : -1;
  return (
    <Panel title="Dein Rhythmus">
      <p className="smoke-lead">{peak === null ? 'Sobald du ein paar Tage zählst, siehst du hier, wann du am meisten rauchst.' : <>Am meisten rauchst du zwischen <strong>{peak} und {peak + 1} Uhr</strong>{topDay >= 0 && <>, am stärksten am <strong>{['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'][topDay]}</strong></>}.</>}</p>
      <div className="smoke-hours" aria-label="Zigaretten nach Uhrzeit, letzte 30 Tage">
        {bins.map((v, h) => <span key={h} className={h === peak ? 'peak' : ''} style={{ height: `${Math.max(4, (v / max) * 100)}%` }} title={`${h} Uhr: ${v}`} />)}
      </div>
      <div className="smoke-hours-axis muted small"><span>0</span><span>6</span><span>12</span><span>18</span><span>24 Uhr</span></div>
      <div className="smoke-weekdays">
        {wd.map((v, i) => (
          <div key={i} className={i === topDay ? 'top' : ''}>
            <span className="muted small">{WEEKDAYS[i]}</span>
            <span className="smoke-wd-track"><span style={{ width: `${(v / wdMax) * 100}%` }} /></span>
            <span className="small">{num(v)}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

/** Nikotin heute: grobe Kurve mit 2 h Halbwertszeit */
function Nicotine({ logs, now }: { logs: Cigarette[]; now: Date }) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const curve = nicotineCurve(logs, start, now, 10);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const span = end.getTime() - start.getTime();
  const max = Math.max(1, ...curve.map((p) => p.level));
  const W = 300;
  const H = 80;
  const pts = curve.map((p) => [((p.at.getTime() - start.getTime()) / span) * W, H - (p.level / max) * (H - 6)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = pts.length ? `${line} L${pts[pts.length - 1][0].toFixed(1)} ${H} L0 ${H} Z` : '';
  const current = curve.length ? curve[curve.length - 1].level : 0;
  return (
    <Panel title="Nikotin heute">
      <div className="smoke-nic-wrap">
      <svg className="smoke-nic" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="smoke-nic-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={WARN} stopOpacity="0.35" />
            <stop offset="1" stopColor={WARN} stopOpacity="0" />
          </linearGradient>
        </defs>
        {area && <path d={area} fill="url(#smoke-nic-fill)" />}
        {line && <path d={line} fill="none" stroke={WARN} strokeWidth="2" vectorEffect="non-scaling-stroke" />}
      </svg>
      {pts.length > 0 && <span className="smoke-nic-dot" style={{ left: `${(pts[pts.length - 1][0] / W) * 100}%`, top: `${(pts[pts.length - 1][1] / H) * 100}%` }} />}
      </div>
      <div className="smoke-hours-axis muted small"><span>0</span><span>6</span><span>12</span><span>18</span><span>24 Uhr</span></div>
      <p className="muted small">
        {current < 0.05 ? 'Gerade kaum noch Nikotin im Blut.' : `Gerade etwa ${num(current)}-mal die Menge einer Zigarette im Blut.`} Nikotin halbiert sich etwa alle zwei Stunden – grobe Schätzung, kein Messwert.
      </p>
    </Panel>
  );
}

function Recovery({ logs, now }: { logs: Cigarette[]; now: Date }) {
  const last = lastCigarette(logs);
  if (!last) return null;
  const since = now.getTime() - last.getTime();
  const p = milestoneProgress(since);
  const shown = MILESTONES.slice(Math.max(0, p.reached - 2), p.reached + 3);
  return (
    <Panel title="Dein Körper erholt sich">
      <p className="smoke-lead">Seit der letzten Zigarette sind <strong>{durationLabel(since)}</strong> vergangen.{p.next && <> Nächstes Etappenziel in {durationLabel(p.next.minutes * 60_000 - since)}.</>}</p>
      <ol className="smoke-miles">
        {shown.map((m) => {
          const i = MILESTONES.indexOf(m);
          const done = i < p.reached;
          const current = i === p.reached;
          return (
            <li key={m.minutes} className={done ? 'done' : current ? 'current' : ''}>
              <span className="smoke-mile-dot" style={current ? { ['--p' as string]: `${p.share * 360}deg` } : undefined} />
              <div>
                <strong>{m.label}</strong>
                <span>{m.text}</span>
                {current && <span className="smoke-mile-bar"><span style={{ width: `${p.share * 100}%` }} /></span>}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="muted small">Nach Angaben der WHO und des Deutschen Krebsforschungszentrums.</p>
    </Panel>
  );
}

/** Kleine Zahl aus der Kennung, damit jede Kippe immer gleich liegt */
const hash = (text: string) => {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
};

/** Aschenbecher von oben: jede Zigarette von heute liegt als Kippe drin */
function Ashtray({ logs, t, limit }: { logs: Cigarette[]; t: string; limit: number }) {
  const todays = sortCigarettes(logs.filter((c) => c.date === t)).slice(-30);
  const over = limit > 0 && todays.length > limit;
  return (
    <Panel title="Aschenbecher">
      <div className="ashtray-wrap">
        <svg className="ashtray" viewBox="0 0 200 200" role="img" aria-label={`${todays.length} Kippen im Aschenbecher`}>
          <defs>
            <radialGradient id="ash-dish" cx="50%" cy="45%" r="60%">
              <stop offset="0" stopColor="var(--ash-dish-1)" />
              <stop offset="1" stopColor="var(--ash-dish-2)" />
            </radialGradient>
            <radialGradient id="ash-floor" cx="50%" cy="50%" r="50%">
              <stop offset="0" stopColor="var(--ash-floor-1)" />
              <stop offset="1" stopColor="var(--ash-floor-2)" />
            </radialGradient>
          </defs>
          <circle cx="100" cy="100" r="92" fill="url(#ash-dish)" />
          {[0, 90, 180, 270].map((a) => (
            <rect key={a} x="94" y="4" width="12" height="20" rx="6" fill="var(--ash-floor-2)" transform={`rotate(${a + 45} 100 100)`} />
          ))}
          <circle cx="100" cy="100" r="66" fill="url(#ash-floor)" />
          {todays.length > 0 && <circle cx="100" cy="100" r={Math.min(52, 10 + todays.length * 2.5)} fill="var(--ash-ash)" opacity="0.35" style={{ filter: "blur(2px)" }} />}
          {todays.map((c, i) => {
            const h = hash(c.id);
            const ang = (h % 360);
            const dist = 6 + ((h >> 9) % 34);
            const x = 100 + Math.cos((ang * Math.PI) / 180) * dist;
            const y = 100 + Math.sin((ang * Math.PI) / 180) * dist;
            const rot = (h >> 3) % 360;
            const len = 34 + ((h >> 5) % 12);
            return (
              <g key={c.id} className="ash-butt" style={{ ['--i' as string]: i }} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot})`}>
                <rect x={-len / 2} y="-4.5" width={len} height="9" rx="3" fill="#f4f1ea" stroke="rgb(0 0 0 / 0.12)" strokeWidth="0.6" />
                <rect x={len / 2 - 14} y="-4.5" width="14" height="9" rx="3" fill="#e2913a" />
                <rect x={len / 2 - 14} y="-4.5" width="2" height="9" fill="#c9762a" />
                <path d={`M${-len / 2 + 1} -4.5 h5 l-2 3 l2 3 l-2 3 h-3 a3 3 0 0 1 -3 -3 v-3 a3 3 0 0 1 3 -3z`} fill="#55524d" />
              </g>
            );
          })}
          {over && [0, 1, 2].map((k) => (
            <path key={k} className="ash-smoke" style={{ ['--k' as string]: k }} d={`M${88 + k * 12} 96 c -8 -14, 8 -22, 0 -36 s 8 -22, 0 -34`} />
          ))}
        </svg>
        <div className="ashtray-text">
          <strong><CountUp value={todays.length} /> {todays.length === 1 ? 'Kippe' : 'Kippen'}</strong>
          <span>{ashtrayLine(todays.length, limit)}</span>
        </div>
      </div>
    </Panel>
  );
}

const THING_ICONS: Record<string, LucideIcon> = { doener: Sandwich, pizza: Pizza, kino: Popcorn, kaffee: Coffee, musik: Music, bier: Beer };

/** Was das Geld sonst gewesen wäre */
function MoneyFun({ month, total, year }: { month: number; total: number; year: number }) {
  const [range, setRange] = useState<'monat' | 'gesamt' | 'jahr'>('monat');
  const amount = range === 'monat' ? month : range === 'gesamt' ? total : year;
  return (
    <Panel title="Stattdessen hättest du …" actions={
      <div className="segmented" role="radiogroup" aria-label="Zeitraum">
        {([['monat', 'Monat'], ['gesamt', 'Bisher'], ['jahr', 'Jahr']] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={range === k} className={range === k ? 'selected' : ''} onClick={() => setRange(k)}>{l}</button>
        ))}
      </div>
    }>
      <p className="smoke-lead">{range === 'jahr' ? 'Hochgerechnet aufs Jahr' : range === 'gesamt' ? 'Seit du zählst' : 'Diesen Monat'} sind <strong>{formatMoney(amount)}</strong> in Rauch aufgegangen. Das wären:</p>
      <div className="money-fun">
        {moneyEquivalents(amount).map(({ thing, count }, i) => {
          const Icon = THING_ICONS[thing.key];
          return (
            <div key={`${range}-${thing.key}`} className="money-thing rise-in" style={{ ['--delay' as string]: `${i * 50}ms` }}>
              <span className="money-icon"><Icon size={20} strokeWidth={2} /></span>
              <strong><CountUp value={count} /></strong>
              <span>{thing.label}</span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

const LANDMARK_ICONS: Record<string, LucideIcon> = { auto: Car, bus: Bus, wal: Fish, feld: Goal, dom: Church, zug: TrainFront, eiffel: LandmarkIcon, zugspitze: Mountain };

/** Alle Zigaretten aneinandergelegt */
function Length({ total }: { total: number }) {
  if (!total) return null;
  const l = cigaretteLength(total);
  const Next = l.next ? LANDMARK_ICONS[l.next.key] : null;
  const Passed = l.passed ? LANDMARK_ICONS[l.passed.key] : null;
  return (
    <Panel title="Aneinandergelegt">
      <p className="smoke-lead">
        Deine {total.toLocaleString('de-DE')} Zigaretten wären hintereinander <strong>{num(l.meters)} m</strong> lang
        {l.passed ? <> – {l.times >= 2 ? <>{num(l.times)}-mal so lang wie {l.passed.label}</> : <>länger als {l.passed.label}</>}.</> : '.'}
      </p>
      <div className="cig-ruler" aria-hidden="true">
        <span className="cig-ruler-track">
          <span className="cig-ruler-fill" style={{ width: `${Math.max(4, l.share * 100)}%` }}><i /></span>
        </span>
        <span className="cig-ruler-goal">{Next ? <Next size={22} /> : Passed ? <Passed size={22} /> : null}</span>
      </div>
      {l.next && <p className="muted small">Bis {l.next.label.replace(/^ein /, 'zu einem ').replace(/^der /, 'zum ').replace(/^die /, 'zur ')} ({num(l.next.meters, 0)} m) fehlen noch {num(l.next.meters - l.meters)} m – das wären {Math.ceil((l.next.meters - l.meters) / 0.084).toLocaleString('de-DE')} Zigaretten.</p>}
    </Panel>
  );
}

function Facts({ facts }: { facts: string[] }) {
  const [i, setI] = useState(0);
  if (!facts.length) return null;
  const fact = facts[i % facts.length];
  return (
    <Panel title="Gut zu wissen" actions={facts.length > 1 ? <button type="button" className="small-pill" onClick={() => setI((x) => x + 1)}>Nächster</button> : undefined}>
      <p key={i} className="smoke-fact rise-in">{fact}</p>
      <div className="smoke-dots" aria-hidden="true">{facts.map((_, k) => <i key={k} className={k === i % facts.length ? 'on' : ''} />)}</div>
    </Panel>
  );
}

function TodayList({ logs, t, onAdd }: { logs: Cigarette[]; t: string; onAdd: () => void }) {
  const { remove } = useStore();
  const todays = sortCigarettes(logs.filter((c) => c.date === t)).reverse();
  return (
    <Panel title="Heute" actions={<button type="button" className="small-pill" onClick={onAdd}>Nachtragen</button>}>
      {todays.length === 0 ? <Empty>Heute noch keine. Stark!</Empty> : (
        <ul className="list dense smoke-today">
          {todays.map((c, i) => {
            const prev = todays[i + 1];
            const gap = prev ? cigaretteTime(c).getTime() - cigaretteTime(prev).getTime() : null;
            return (
              <li key={c.id}>
                <span className="smoke-time">{c.time}</span>
                <span className="grow muted small">{gap !== null ? `${durationLabel(gap)} nach der davor` : 'erste heute'}</span>
                <button type="button" className="icon" onClick={() => remove('cigarettes', c.id)} aria-label={`Zigarette um ${c.time} löschen`}>×</button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function AddSheet({ onClose }: { onClose: () => void }) {
  const { add } = useStore();
  const now = cigaretteAt(new Date());
  const [date, setDate] = useState(now.date);
  const [time, setTime] = useState(now.time);
  const [count, setCount] = useState(1);
  return (
    <Sheet title="Nachtragen" onClose={onClose} submitDisabled={!date || !time} onSubmit={() => {
      for (let i = 0; i < count; i++) add('cigarettes', { date, time });
      onClose();
    }}>
      <div className="form-grid">
        <label>Tag<input type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <label>Uhrzeit<input type="time" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} /></label>
        <label>Anzahl<input type="number" min={1} max={40} value={count} onChange={(e) => setCount(Math.max(1, Math.min(40, Number(e.target.value) || 1)))} /></label>
      </div>
    </Sheet>
  );
}

function SettingsSheet({ settings, onClose }: { settings: SmokingSettings; onClose: () => void }) {
  const { updateSettings } = useStore();
  const [d, setD] = useState({ packPrice: String(settings.packPrice).replace('.', ','), perPack: String(settings.perPack), limit: String(settings.limit || ''), baseline: String(settings.baseline || '') });
  const n = (v: string) => Math.max(0, Number(v.replace(',', '.')) || 0);
  return (
    <Sheet title="Zähler einstellen" submitLabel="Sichern" onClose={onClose} onSubmit={() => {
      updateSettings({ smoking: { packPrice: n(d.packPrice), perPack: Math.round(n(d.perPack)) || 20, limit: Math.round(n(d.limit)), baseline: Math.round(n(d.baseline)) } });
      onClose();
    }}>
      <div className="form-grid">
        <label>Preis pro Schachtel in €<input inputMode="decimal" value={d.packPrice} onChange={(e) => setD({ ...d, packPrice: e.target.value })} /></label>
        <label>Stück pro Schachtel<input inputMode="numeric" value={d.perPack} onChange={(e) => setD({ ...d, perPack: e.target.value })} /></label>
        <label>Tageslimit<input inputMode="numeric" value={d.limit} onChange={(e) => setD({ ...d, limit: e.target.value })} placeholder="keins" /></label>
        <label>Früher pro Tag<input inputMode="numeric" value={d.baseline} onChange={(e) => setD({ ...d, baseline: e.target.value })} placeholder="optional" /></label>
      </div>
      <p className="muted small">Mit einem Limit füllt sich der Ring bis zur Grenze und zählt die Tage in Folge. „Früher pro Tag“ rechnet aus, wie viel du gegenüber damals sparst.</p>
    </Sheet>
  );
}

export function Smoking() {
  const { data } = useStore();
  const now = useNow();
  const t = toDateStr(now);
  const logs = data.cigarettes ?? [];
  const settings = smokingSettings(data.settings.smoking);
  const st = smokingStats(logs, t, settings);
  const [sheet, setSheet] = useState<'add' | 'settings' | null>(null);
  const brk = longestBreak(logs, addDays(t, -29));
  const facts = [...personalFacts(st, settings), factOfDay(t), factOfDay(addDays(t, 3)), factOfDay(addDays(t, 6))].filter((f, i, a) => a.indexOf(f) === i);
  const trendTone = st.trend === null || st.trend === 0 ? undefined : st.trend < 0 ? 'good' : 'bad';
  return (
    <>
      <PageHeader title="Rauchen" subtitle={st.total ? `Seit ${parseDate(st.firstDate!).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })} gezählt · ${st.total} insgesamt` : 'Zähl deine Zigaretten – mit Statistik, Kosten und Fakten'}
        actions={<button type="button" className="icon smoke-gear" onClick={() => setSheet('settings')} aria-label="Zähler einstellen"><Settings2 size={18} /></button>} />
      <div className="smoke-top">
        <Hero logs={logs} settings={settings} now={now} />
        <div className="smoke-tiles">
          <Tile delay={40} label="Diese Woche" value={<CountUp value={st.week} />} tone={trendTone}
            hint={st.trend === null ? `Vorwoche bis heute: ${st.lastWeek}` : `${st.trend > 0 ? '+' : '−'}${Math.abs(st.trend)} % zur Vorwoche`} />
          <Tile delay={80} label="Ø pro Tag" value={<CountUp value={st.avg7 || st.today} format={(v) => num(v)} />} hint={st.avg30 ? `30 Tage: ${num(st.avg30)}` : 'letzte 7 Tage'} />
          <Tile delay={120} label="Diesen Monat" value={<CountUp value={st.costMonth} format={(v) => formatMoney(v)} />} hint={`${st.month} Zigaretten`} />
          <Tile delay={160} label={st.saved !== null ? 'Gespart' : 'Aufs Jahr'} value={<CountUp value={st.saved ?? st.costYear} format={(v) => formatMoney(v)} />}
            tone={st.saved !== null ? 'good' : undefined} hint={st.saved !== null ? 'gegenüber früher' : 'hochgerechnet'} />
          {st.streak !== null && <Tile delay={200} label="Im Limit" value={<CountUp value={st.streak} />} hint={st.streak === 1 ? 'Tag in Folge' : 'Tage in Folge'} tone={st.streak > 0 ? 'good' : undefined} />}
          {brk > 0 && <Tile delay={240} label="Längste Pause" value={durationLabel(brk).replace(/ \d+ min$/, '')} hint="letzte 30 Tage" />}
        </div>
      </div>
      <div className="grid-2">
        <div className="stack">
          <History logs={logs} t={t} limit={settings.limit} />
          <Rhythm logs={logs} t={t} />
          <Heatmap logs={logs} t={t} />
          <MoneyFun month={st.costMonth} total={st.costTotal} year={st.costYear} />
        </div>
        <div className="stack">
          <Ashtray logs={logs} t={t} limit={settings.limit} />
          <Recovery logs={logs} now={now} />
          <Facts facts={facts} />
          <Length total={st.total} />
          <Nicotine logs={logs} now={now} />
          <TodayList logs={logs} t={t} onAdd={() => setSheet('add')} />
        </div>
      </div>
      {sheet === 'add' && <AddSheet onClose={() => setSheet(null)} />}
      {sheet === 'settings' && <SettingsSheet settings={settings} onClose={() => setSheet(null)} />}
    </>
  );
}
