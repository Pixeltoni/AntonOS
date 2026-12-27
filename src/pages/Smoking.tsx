import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Beer, Bus, Car, Church, Coffee, Fish, Goal, Landmark as LandmarkIcon, Mountain, Music, Pizza, Popcorn, Sandwich, Settings2, SquarePen, TrainFront, Trash2, type LucideIcon } from 'lucide-react';
import { useStore } from '../store';
import type { Cigarette, SmokingSettings } from '../types';
import { addDays, dayMonth, parseDate, toDateStr, today } from '../lib/dates';
import { euro, formatMoney } from '../lib/life';
import { bump } from '../lib/haptics';
import {
  ashtrayLine, cigaretteLength, moneyEquivalents,
  cigaretteAt, cigaretteTime, daySeries, durationLabel, factOfDay, hourHistogram, lastCigarette, longestBreak, MILESTONES,
  milestoneProgress, monthSeries, nicotineCurve, peakHour, personalFacts, pricePer, smokingLine, smokingSettings, smokingStats, sortCigarettes,
  weekdayAverages,
} from '../lib/smoking';
import { howOften } from '../lib/fun';
import { Bars, Choice, CountUp, Empty, PageHeader, Panel, Progress, ProgressPie, Stat, Stepper } from '../components/ui';
import { AmountField } from './Finance';
import { Curve } from '../components/line';
import { Sheet } from '../components/sheet';
import { useToast } from '../components/toast';
import { MoreButton, usePressMenu } from '../components/pressmenu';
import { useDelete } from '../components/undo';

const num = (v: number, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d });
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

function useNow(stepMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), stepMs);
    return () => clearInterval(id);
  }, [stepMs]);
  return now;
}

/**
 * Die Zigarette als Linie, der Punkt ist die Glut: Mit jeder eingetragenen brennt sie ein Stück ab.
 * Ohne Limit reicht sie für 20 Stück.
 */
function Ember({ count, limit, puff }: { count: number; limit: number; puff: number }) {
  const of = limit > 0 ? limit : Math.max(20, count);
  return (
    <div className="ember" style={{ ['--left' as string]: Math.max(0, 1 - count / of) } as CSSProperties} role="img" aria-label={limit > 0 ? `${count} von ${limit} geraucht` : `${count} heute geraucht`}>
      <i /><u />
      <b>{puff > 0 && <svg key={puff} viewBox="0 0 40 60" aria-hidden="true"><path d="M20 58c-8-10 7-15 0-26s7-15 0-26" /><path d="M27 58c-6-8 5-13 0-21s5-11 0-18" /></svg>}</b>
      <span>{limit > 0 ? `${count} von ${limit}` : count === 0 ? 'heute keine' : `${count} heute`}</span>
    </div>
  );
}

type Range = '7' | '30' | '12m';

function History({ logs, t, limit }: { logs: Cigarette[]; t: string; limit: number }) {
  const [range, setRange] = useState<Range>('7');
  const bars = useMemo(() => {
    const within = (n: number) => (limit > 0 ? n <= limit : undefined);
    if (range === '12m') {
      return monthSeries(logs, t, 12).map((m) => {
        const name = MONTHS[Number(m.month.slice(5)) - 1];
        return { key: m.month, text: name.slice(0, 1), value: m.days ? m.count / m.days : 0, now: m.month === t.slice(0, 7), label: `${name}: ${m.count}` };
      });
    }
    const days = Number(range);
    return daySeries(logs, t, days).map((d, i) => ({
      key: d.date, value: d.count, now: d.date === t, done: days === 7 ? within(d.count) : undefined, label: `${dayMonth(d.date)}: ${d.count}`,
      text: days === 7 ? WEEKDAYS[(parseDate(d.date).getDay() + 6) % 7] : i % 5 === 4 ? String(Number(d.date.slice(8))) : '',
    }));
  }, [logs, t, range, limit]);
  const values = bars.map((b) => b.value);
  const average = values.reduce((s, v) => s + v, 0) / Math.max(1, values.filter((_, i) => i < values.length - 1 || values[i] > 0).length);
  return (
    <Panel title="Verlauf">
      <Choice<Range> label="Zeitraum" value={range} onChange={setRange} options={[['7', '7 Tage'], ['30', '30 Tage'], ['12m', 'Jahr']]} />
      <div className={range === '30' ? 'bars-dense' : undefined}><Bars key={range} label={`Zigaretten, ${range === '12m' ? 'Schnitt je Monat' : `letzte ${range} Tage`}`} bars={bars} /></div>
      <p className="note">Im Schnitt {num(average)} am Tag{limit > 0 && range === '7' ? `, der Punkt heißt: höchstens ${limit}` : ''}.</p>
    </Panel>
  );
}

/** Die letzten 18 Wochen, je größer der Punkt, desto mehr */
function Heatmap({ logs, t }: { logs: Cigarette[]; t: string }) {
  const weeks = 18;
  const end = addDays(t, 6 - ((parseDate(t).getDay() + 6) % 7));
  const days = daySeries(logs, end, weeks * 7);
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <Panel title="Kalender">
      <div className="heat" style={{ ['--weeks' as string]: weeks } as CSSProperties} role="img" aria-label="Zigaretten pro Tag, letzte 18 Wochen">
        {days.map((d) => <i key={d.date} className={d.date === t ? 'on' : d.date > t ? 'ahead' : ''} style={{ ['--s' as string]: d.count ? 0.34 + 0.66 * (d.count / max) : 0.16 } as CSSProperties} title={`${dayMonth(d.date)}: ${d.count}`} />)}
      </div>
      <p className="note">Jede Spalte ist eine Woche. Je größer der Punkt, desto mehr waren es.</p>
    </Panel>
  );
}

function Rhythm({ logs, t }: { logs: Cigarette[]; t: string }) {
  const [by, setBy] = useState<'stunde' | 'tag'>('stunde');
  const bins = hourHistogram(logs, addDays(t, -29));
  const peak = peakHour(bins);
  const wd = weekdayAverages(logs, t, 8);
  const top = wd.some((v) => v > 0) ? wd.indexOf(Math.max(...wd)) : -1;
  if (peak === null) return null;
  return (
    <Panel title="Dein Rhythmus">
      <p className="lead">Meist zwischen {peak} und {peak + 1} Uhr. {top >= 0 && <span>Am stärksten am {DAYS[top]}.</span>}</p>
      <Choice label="Nach" value={by} onChange={setBy} options={[['stunde', 'Uhrzeit'], ['tag', 'Wochentag']]} />
      <div className={by === 'stunde' ? 'bars-dense' : undefined}>
        {by === 'stunde'
          ? <Bars key="stunde" label="Zigaretten nach Uhrzeit, letzte 30 Tage" bars={bins.map((v, h) => ({ key: String(h), text: h % 6 === 0 ? String(h) : '', value: v, now: h === peak }))} />
          : <Bars key="tag" label="Schnitt je Wochentag, letzte 8 Wochen" bars={wd.map((v, i) => ({ key: String(i), text: WEEKDAYS[i], value: v, now: i === top }))} />}
      </div>
    </Panel>
  );
}

/** Nikotin heute: grobe Kurve mit 2 h Halbwertszeit */
function Nicotine({ logs, now }: { logs: Cigarette[]; now: Date }) {
  const [at, setAt] = useState<number | null>(null);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const curve = nicotineCurve(logs, start, now, 10);
  if (!curve.some((p) => p.level > 0.05)) return null;
  const here = curve[at ?? curve.length - 1];
  const time = here.at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return (
    <Panel title="Nikotin heute">
      <p className="lead">{here.level < 0.05 ? 'Kaum noch etwas.' : `Etwa ${num(here.level)}-mal.`} <span>{here.level < 0.05 ? 'Das Nikotin ist fast abgebaut.' : `So viel wie von ${num(here.level)} Zigaretten ${at === null ? 'ist' : `war um ${time}`} im Blut.`}</span></p>
      <Curve values={curve.map((p) => p.level)} count={145} min={0} at={at} onAt={setAt} label="Nikotin im Blut" text={`${time}: ${num(here.level)}`} bubble={at === null ? undefined : time} ends={['0 Uhr', '24 Uhr']} height={110} />
      <p className="note">Es halbiert sich etwa alle zwei Stunden. Das ist eine grobe Schätzung, kein Messwert.</p>
    </Panel>
  );
}

function Recovery({ logs, now }: { logs: Cigarette[]; now: Date }) {
  const last = lastCigarette(logs);
  if (!last) return null;
  const since = now.getTime() - last.getTime();
  const p = milestoneProgress(since);
  const shown = MILESTONES.slice(Math.max(0, p.reached - 1), p.reached + 3);
  return (
    <Panel title="Dein Körper erholt sich">
      <p className="lead">Seit {durationLabel(since)} rauchfrei. {p.next && <span>In {durationLabel(p.next.minutes * 60_000 - since)} kommt das nächste Etappenziel.</span>}</p>
      <ul className="list" style={{ ['--inset']: '36px' } as CSSProperties}>
        {shown.map((m) => {
          const i = MILESTONES.indexOf(m);
          return (
            <li key={m.minutes}>
              <ProgressPie size={22} share={i < p.reached ? 1 : i === p.reached ? p.share : 0} />
              <span className="grow"><strong>{m.label}</strong><small>{m.text}</small></span>
            </li>
          );
        })}
      </ul>
      <p className="note">Nach Angaben der WHO und des Deutschen Krebsforschungszentrums.</p>
    </Panel>
  );
}

/** Kleine Zahl aus der Kennung, damit jede Kippe immer gleich liegt */
const hash = (text: string) => {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
};

/** Aschenbecher von oben: jede Zigarette von heute liegt als Kippe drin, die letzte glimmt */
function Ashtray({ logs, t, limit }: { logs: Cigarette[]; t: string; limit: number }) {
  const todays = sortCigarettes(logs.filter((c) => c.date === t)).slice(-30);
  const over = limit > 0 && todays.length > limit;
  return (
    <Panel title="Aschenbecher">
      <svg className="sketch ashtray" viewBox="0 0 200 200" role="img" aria-label={`${todays.length} Kippen im Aschenbecher`}>
        <circle cx="100" cy="100" r="94" /><circle cx="100" cy="100" r="68" className="thin" />
        {[45, 135, 225, 315].map((a) => <path key={a} className="thin" d="M94 7v18q6 5 12 0V7" transform={`rotate(${a} 100 100)`} />)}
        {todays.map((c, i) => {
          const h = hash(c.id);
          const angle = ((h % 360) * Math.PI) / 180;
          const dist = 6 + ((h >> 9) % 36);
          const len = 30 + ((h >> 5) % 12);
          return (
            <g key={c.id} transform={`translate(${(100 + Math.cos(angle) * dist).toFixed(1)} ${(100 + Math.sin(angle) * dist).toFixed(1)}) rotate(${(h >> 3) % 360})`}>
              <g className="butt" style={{ ['--i' as string]: i } as CSSProperties}>
                <rect x={-len / 2} y="-4" width={len} height="8" rx="3" /><path d={`M${len / 2 - 11} -4v8`} />
                {i === todays.length - 1 && <circle className="dot" cx={-len / 2} cy="0" r="3.6" />}
              </g>
            </g>
          );
        })}
        {over && [0, 1, 2].map((k) => <path key={k} className="fume" style={{ ['--i' as string]: k } as CSSProperties} d={`M${88 + k * 12} 96c-8-14 8-22 0-36s8-22 0-34`} />)}
      </svg>
      <p className="lead"><CountUp value={todays.length} /> {todays.length === 1 ? 'Kippe' : 'Kippen'}. <span>{ashtrayLine(todays.length, limit)}</span></p>
    </Panel>
  );
}

const THING_ICONS: Record<string, LucideIcon> = { doener: Sandwich, pizza: Pizza, kino: Popcorn, kaffee: Coffee, musik: Music, bier: Beer };

/** Was das Geld sonst gewesen wäre */
function MoneyFun({ month, total, year }: { month: number; total: number; year: number }) {
  const [range, setRange] = useState<'monat' | 'gesamt' | 'jahr'>('monat');
  const sum = range === 'monat' ? month : range === 'gesamt' ? total : year;
  return (
    <Panel title="Stattdessen">
      <Choice label="Zeitraum" value={range} onChange={setRange} options={[['monat', 'Monat'], ['gesamt', 'Bisher'], ['jahr', 'Jahr']]} />
      <p className="lead"><CountUp value={sum} format={formatMoney} />. <span>{range === 'jahr' ? 'So viel wird es hochgerechnet aufs Jahr.' : range === 'gesamt' ? 'Ausgegeben, seit du zählst.' : 'Diesen Monat ausgegeben.'} Dafür gäbe es auch:</span></p>
      <div className="rings three">
        {moneyEquivalents(sum).map(({ thing, count }) => {
          const Icon = THING_ICONS[thing.key];
          return <div key={`${range}-${thing.key}`}><Icon size={30} strokeWidth={1.5} aria-hidden="true" /><b><CountUp value={count} /> {thing.label}</b></div>;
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
  const Goal = (l.next ?? l.passed) && LANDMARK_ICONS[(l.next ?? l.passed)!.key];
  return (
    <Panel title="Aneinandergelegt">
      <p className="lead">{num(l.meters)} Meter. <span>{l.passed ? (l.times >= 2 ? `Das ist ${howOften(l.times)} so lang wie ${l.passed.label}.` : `Das ist länger als ${l.passed.label}.`) : `So lang sind deine ${total.toLocaleString('de-DE')} Zigaretten hintereinander.`}</span></p>
      <div className="row"><span className="grow"><Progress value={Math.max(2, l.share * 100)} /></span>{Goal && <Goal size={26} strokeWidth={1.6} aria-hidden="true" />}</div>
      {l.next && <p className="note">Bis {l.next.label.replace(/^ein /, 'zu einem ').replace(/^der /, 'zum ').replace(/^die /, 'zur ')} fehlen noch {Math.ceil((l.next.meters - l.meters) / 0.084).toLocaleString('de-DE')} Stück.</p>}
    </Panel>
  );
}

function Facts({ facts }: { facts: string[] }) {
  const [i, setI] = useState(0);
  if (!facts.length) return null;
  return (
    <Panel title="Gut zu wissen" actions={facts.length > 1 ? <button type="button" className="small-pill" onClick={() => setI((x) => x + 1)}>Nächster</button> : undefined}>
      <p key={i} className="lead rise-in" aria-live="polite">{facts[i % facts.length]}</p>
    </Panel>
  );
}

function TodayList({ logs, t }: { logs: Cigarette[]; t: string }) {
  const del = useDelete();
  const menu = usePressMenu();
  const todays = sortCigarettes(logs.filter((c) => c.date === t)).reverse();
  if (!todays.length) return null;
  return (
    <Panel title="Heute">
      <ul className="list">
        {todays.map((c, i) => {
          const prev = todays[i + 1];
          const gap = prev ? cigaretteTime(c).getTime() - cigaretteTime(prev).getTime() : null;
          return (
            <li key={c.id} {...menu.press(() => ({ title: `${c.time} Uhr`, entries: [{ label: 'Löschen', icon: <Trash2 size={22} />, danger: true, run: () => del('cigarettes', c.id, 'Zigarette') }] }))}>
              <span className="grow">{c.time}</span><span className="value">{gap !== null ? `${durationLabel(gap)} danach` : 'die erste'}</span>
            </li>
          );
        })}
      </ul>
      {menu.element}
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
    <Sheet title="Nachtragen" submitLabel={count === 1 ? 'Eine eintragen' : `${count} eintragen`} onClose={onClose} submitDisabled={!date || !time} onSubmit={() => {
      for (let i = 0; i < count; i++) add('cigarettes', { date, time });
      onClose();
    }}>
      <div className="row center"><Stepper big label="Anzahl" value={count} canDown={count > 1} canUp={count < 40} onStep={(dir) => setCount((n) => n + dir)} /></div>
      <label>Tag<input type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      <label>Uhrzeit<input type="time" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} /></label>
    </Sheet>
  );
}

function SettingsSheet({ settings, onClose }: { settings: SmokingSettings; onClose: () => void }) {
  const { updateSettings } = useStore();
  const [d, setD] = useState({ packPrice: String(settings.packPrice).replace('.', ','), perPack: String(settings.perPack), limit: String(settings.limit || ''), baseline: String(settings.baseline || '') });
  const n = (v: string) => Math.max(0, Number(v.replace(',', '.')) || 0);
  const whole = (v: string) => v.replace(/\D/g, '').slice(0, 3);
  return (
    <Sheet title="Zähler" submitLabel="Sichern" onClose={onClose} onSubmit={() => {
      updateSettings({ smoking: { packPrice: n(d.packPrice), perPack: Math.round(n(d.perPack)) || 20, limit: Math.round(n(d.limit)), baseline: Math.round(n(d.baseline)) } });
      onClose();
    }}>
      <AmountField label="Preis einer Schachtel" value={d.packPrice} onChange={(packPrice) => setD({ ...d, packPrice })} />
      <label>Stück in der Schachtel<input inputMode="numeric" value={d.perPack} onChange={(e) => setD({ ...d, perPack: whole(e.target.value) })} /></label>
      <label>Tageslimit<input inputMode="numeric" value={d.limit} onChange={(e) => setD({ ...d, limit: whole(e.target.value) })} placeholder="keins" /></label>
      <label>Früher pro Tag<input inputMode="numeric" value={d.baseline} onChange={(e) => setD({ ...d, baseline: whole(e.target.value) })} placeholder="ohne" /></label>
      <p className="note">Mit einem Limit zählt Daywerk die Tage, an denen du es hältst. „Früher pro Tag“ rechnet aus, wie viel du heute gegenüber damals sparst.</p>
    </Sheet>
  );
}

export function Smoking() {
  const { data, add, remove } = useStore();
  const { show } = useToast();
  const now = useNow();
  const t = toDateStr(now);
  const logs = data.cigarettes ?? [];
  const settings = smokingSettings(data.settings.smoking);
  const st = smokingStats(logs, t, settings);
  const [sheet, setSheet] = useState<'add' | 'settings' | null>(null);
  const [puff, setPuff] = useState(0);
  const brk = longestBreak(logs, addDays(t, -29));
  const facts = [...personalFacts(st, settings), factOfDay(t), factOfDay(addDays(t, 3)), factOfDay(addDays(t, 6))].filter((f, i, a) => a.indexOf(f) === i);
  const last = lastCigarette(logs);
  const smoked = () => {
    bump();
    setPuff((x) => x + 1);
    const at = cigaretteAt(new Date());
    const id = add('cigarettes', at);
    show(`Um ${at.time} eingetragen`, { label: 'Widerrufen', run: () => remove('cigarettes', id) });
  };
  return (
    <>
      <PageHeader
        title="Rauchen" headline={smokingLine(st.today, settings.limit, last && last > now ? now : last, now)}
        actions={<MoreButton label="Zähler" entries={[
          { label: 'Nachtragen', icon: <SquarePen size={22} />, run: () => setSheet('add') },
          { label: 'Preis und Limit', icon: <Settings2 size={22} />, run: () => setSheet('settings') },
        ]} />}
      />
      <Ember count={st.today} limit={settings.limit} puff={puff} />
      <button type="button" className="primary wide" onClick={smoked}>Eine geraucht</button>
      {st.total === 0 ? <Empty>Preis und Limit stellst du oben im Menü ein.</Empty> : (
        <>
          <div className="stats four">
            <Stat label="Diese Woche" value={st.week} hint={st.trend === null ? `Vorwoche bis heute ${st.lastWeek}` : st.trend === 0 ? 'wie letzte Woche' : `${Math.abs(st.trend)} % ${st.trend > 0 ? 'mehr' : 'weniger'} als davor`} />
            <Stat label="Am Tag" value={<CountUp value={st.avg7 || st.today} format={(v) => num(v)} />} hint={st.avg30 ? `in 30 Tagen ${num(st.avg30)}` : 'letzte 7 Tage'} />
            <Stat label="Dieser Monat" value={<CountUp value={st.costMonth} format={(v) => euro(Math.round(v))} />} hint={`${st.month} Stück, je ${formatMoney(pricePer(settings))}`} />
            <Stat label={st.saved !== null ? 'Gespart' : 'Aufs Jahr'} value={<CountUp value={st.saved ?? st.costYear} format={(v) => euro(Math.round(v))} />} hint={st.saved !== null ? 'gegenüber früher' : 'hochgerechnet'} />
            {st.streak !== null && <Stat label="Im Limit" value={st.streak} hint={st.streak === 1 ? 'Tag' : 'Tage in Folge'} />}
            {brk > 0 && <Stat label="Längste Pause" value={durationLabel(brk)} hint="in 30 Tagen" />}
          </div>
          <div className="grid-2">
            <div className="stack">
              <TodayList logs={logs} t={t} />
              <History logs={logs} t={t} limit={settings.limit} />
              <Rhythm logs={logs} t={t} />
              <Nicotine logs={logs} now={now} />
              <Heatmap logs={logs} t={t} />
            </div>
            <div className="stack">
              <Recovery logs={logs} now={now} />
              <MoneyFun month={st.costMonth} total={st.costTotal} year={st.costYear} />
              <Ashtray logs={logs} t={t} limit={settings.limit} />
              <Length total={st.total} />
              <Facts facts={facts} />
            </div>
          </div>
          <p className="note">Gezählt seit dem {dayMonth(st.firstDate!, t)}, zusammen {st.total.toLocaleString('de-DE')}.</p>
        </>
      )}
      {sheet === 'add' && <AddSheet onClose={() => setSheet(null)} />}
      {sheet === 'settings' && <SettingsSheet settings={settings} onClose={() => setSheet(null)} />}
    </>
  );
}
