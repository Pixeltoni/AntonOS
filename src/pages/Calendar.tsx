import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck2, CalendarPlus, Download, Eye, Link2, Upload } from 'lucide-react';
import { useStore } from '../store';
import type { DateStr } from '../types';
import { formatDate, isoWeek, longDate, parseDate, today } from '../lib/dates';
import { KIND_LABELS, onDay, shiftAnchor, weekDays, type CalendarMode, type EntryKind } from '../lib/calendar';
import { agendaLine, busyMinutes, monthLine, weekLine } from '../lib/calline';
import { amount, onDate } from '../lib/headline';
import { newEventsOnly, parseICS, toICS } from '../lib/ics';
import { monthKey } from '../lib/life';
import { parseEventQuickAdd } from '../lib/quickadd';
import { blankEvent, useCalendarEntries } from '../components/calendar';
import { CalendarScope, DayEntries, DayStrip, MonthBoard, MonthGrid, Timeline, useCalendarScope, useSwipeNav } from '../components/calviews';
import { FeedsPanel } from '../components/feeds';
import { WeekTetris } from '../components/fun';
import { IosCalendarPanel } from '../components/ioscal';
import { readLocal, useMedia, writeLocal } from '../components/nav';
import { MoreButton } from '../components/pressmenu';
import { Sheet } from '../components/sheet';
import { useToast } from '../components/toast';
import { AddRow, Choice, Empty, PageHeader, Pair, Panel, Row, Toggle } from '../components/ui';

const MODE_KEY = 'antonos:kalender-ansicht';
const FILTER_KEY = 'antonos:kalender-filter';
const MODES = [['tag', 'Tag'], ['woche', 'Woche'], ['monat', 'Monat']] as const;

const readMode = (): CalendarMode => MODES.find(([m]) => m === readLocal(MODE_KEY))?.[0] ?? 'monat';
function readHidden(): EntryKind[] {
  try {
    const list = JSON.parse(readLocal(FILTER_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((k) => k in KIND_LABELS) : [];
  } catch {
    return [];
  }
}

/** Kalender: `#/kalender`, ein bestimmter Tag `#/kalender/2027-01-14`, verbundene Kalender `#/kalender/verbunden` */
export function Calendar({ param }: { param?: string }) {
  const all = useCalendarEntries();
  const [hidden, setHidden] = useState(readHidden);
  const [filter, setFilter] = useState(false);
  const entries = useMemo(() => (hidden.length ? all.filter((e) => !hidden.includes(e.kind)) : all), [all, hidden]);
  const day = param && /^\d{4}-\d{2}-\d{2}$/.test(param) ? param : undefined;
  const [mode, setModeState] = useState<CalendarMode>(() => (day ? 'tag' : readMode()));
  const [anchor, setAnchor] = useState<DateStr>(day ?? today());
  const setMode = (m: CalendarMode) => {
    setModeState(m);
    writeLocal(MODE_KEY, m);
  };
  if (param === 'verbunden') return <Connected />;
  return (
    <CalendarScope entries={entries} onShowDay={(d) => { setAnchor(d); setMode('tag'); }}>
      <View mode={mode} setMode={setMode} anchor={anchor} setAnchor={setAnchor} onFilter={() => setFilter(true)} filtered={hidden.length > 0} />
      {filter && (
        <FilterSheet
          hidden={hidden} onClose={() => setFilter(false)}
          onToggle={(k) => {
            const next = hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k];
            setHidden(next);
            writeLocal(FILTER_KEY, JSON.stringify(next));
          }}
        />
      )}
    </CalendarScope>
  );
}

function View({ mode, setMode, anchor, setAnchor, onFilter, filtered }: { mode: CalendarMode; setMode: (m: CalendarMode) => void; anchor: DateStr; setAnchor: (d: DateStr) => void; onFilter: () => void; filtered: boolean }) {
  const { entries, openNew } = useCalendarScope();
  const wide = useMedia('(min-width: 801px)');
  const t = today();
  const week = weekDays(anchor);
  const body = useRef<HTMLDivElement>(null);
  const go = (dir: -1 | 1) => {
    const next = shiftAnchor(mode, anchor, dir);
    setAnchor(mode === 'monat' && monthKey(next) === monthKey(t) ? t : next);
  };
  useSwipeNav(body, go);
  const now = new Date();
  const line = useMemo(
    () => (mode === 'monat' ? monthLine(entries, anchor, t) : mode === 'woche' ? weekLine(entries, anchor, t) : agendaLine(entries, anchor, t, now.getHours() * 60 + now.getMinutes())),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, entries, anchor, t, now.getMinutes()],
  );
  const away = mode === 'monat' ? monthKey(anchor) !== monthKey(t) : mode === 'woche' ? !week.includes(t) : anchor !== t;
  const showDay = (d: DateStr) => {
    setAnchor(d);
    setMode('tag');
  };

  // Pfeiltasten blättern, T = heute, N = neuer Termin, D/W/M = Ansicht
  const keys = useRef<Record<string, () => void>>({});
  keys.current = {
    ArrowLeft: () => go(-1), ArrowRight: () => go(1), t: () => setAnchor(t), n: () => openNew(anchor),
    d: () => setMode('tag'), w: () => setMode('woche'), m: () => setMode('monat'),
  };
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement | null;
      if (ev.metaKey || ev.ctrlKey || ev.altKey || document.querySelector('.modal-backdrop, .press, .spotlight')) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const run = keys.current[ev.key.length === 1 ? ev.key.toLowerCase() : ev.key];
      if (!run) return;
      ev.preventDefault();
      run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const month = parseDate(anchor).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  const unit = mode === 'monat' ? ['Voriger Monat', 'Nächster Monat'] : mode === 'woche' ? ['Vorige Woche', 'Nächste Woche'] : ['Voriger Tag', 'Nächster Tag'];
  const has = (d: DateStr) => entries.some((e) => onDay(e, d));
  const heading = (d: DateStr) => (d === t ? 'Heute' : longDate(d));

  return (
    <>
      <PageHeader
        title="Kalender"
        quiet={mode === 'monat' ? month.split(' ')[1] : mode === 'woche' ? (wide ? `Woche ${isoWeek(parseDate(anchor))}, ${month}` : `Woche ${isoWeek(parseDate(anchor))}`) : month}
        headline={line}
        actions={(
          <>
            <Pair prev={unit[0]} next={unit[1]} onPrev={() => go(-1)} onNext={() => go(1)} />
            <MoreButton
              label="Mehr"
              entries={[
                { label: 'Neuer Termin', icon: <CalendarPlus size={22} />, run: () => openNew(anchor) },
                { label: 'Heute', icon: <CalendarCheck2 size={22} />, run: () => setAnchor(t) },
                { label: filtered ? 'Einiges ist ausgeblendet' : 'Was zu sehen ist', icon: <Eye size={22} />, section: true, run: onFilter },
                { label: 'Verbundene Kalender', icon: <Link2 size={22} />, run: () => { location.hash = '#/kalender/verbunden'; } },
              ]}
            />
          </>
        )}
        tools={(
          <>
            <Choice label="Ansicht" value={mode} options={MODES} onChange={setMode} />
            {away && <button type="button" className="to-now" onClick={() => setAnchor(t)}>Heute</button>}
          </>
        )}
      />

      {wide && <QuickEvent day={anchor} onAdded={setAnchor} />}
      <div ref={body} className="cal-body" key={mode}>
        {mode === 'monat' && (wide ? <MonthBoard anchor={anchor} onPickDay={showDay} /> : <MonthGrid picked={anchor} onPick={setAnchor} />)}
        {mode === 'woche' && (wide ? <Timeline days={week} onPickDay={showDay} /> : <DayStrip days={week} load={busyMinutes(entries, week)} picked={anchor} onPick={(d) => { setAnchor(d); document.getElementById(`tag-${d}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} />)}
        {mode === 'tag' && (
          <>
            <DayStrip days={week} load={busyMinutes(entries, week)} picked={anchor} onPick={setAnchor} />
            <Timeline key={anchor} days={[anchor]} />
          </>
        )}
      </div>

      {!wide && mode === 'monat' && (
        <Panel title={heading(anchor)}>
          {has(anchor) ? <DayEntries key={anchor} day={anchor} /> : <Empty>Der Tag ist noch frei.</Empty>}
          <QuickEvent day={anchor} onAdded={setAnchor} />
        </Panel>
      )}
      {!wide && mode === 'woche' && (
        <>
          {week.filter(has).map((d) => <section key={d} id={`tag-${d}`} className="panel day-group"><div className="panel-head"><h2>{heading(d)}</h2></div><DayEntries day={d} /></section>)}
          <QuickEvent day={week.includes(t) ? t : anchor} onAdded={setAnchor} />
        </>
      )}
      {!wide && mode === 'tag' && <QuickEvent day={anchor} onAdded={setAnchor} />}
      {mode === 'woche' && week.includes(t) && <WeekTetris />}
    </>
  );
}

/** Eine Zeile zum Eintragen: „Lerngruppe morgen 14-16 Uhr @Bibliothek“ */
function QuickEvent({ day, onAdded }: { day: DateStr; onAdded: (day: DateStr) => void }) {
  const { add } = useStore();
  const { edit } = useCalendarScope();
  const { show } = useToast();
  const [text, setText] = useState('');
  const t = today();
  const q = text.trim() ? parseEventQuickAdd(text, t, day) : null;
  const when = q && [onDate(q.start, t).replace(/^./, (c) => c.toUpperCase()), q.startTime && (q.endTime ? `${q.startTime} bis ${q.endTime}` : `um ${q.startTime}`), q.end && `bis ${formatDate(q.end)}`, q.repeat && 'wiederholt sich', q.location].filter(Boolean).join(', ');
  const submit = () => {
    if (!q?.title) return;
    const initial = {
      ...blankEvent(q.start, q.startTime), title: q.title, end: q.end, endTime: q.startTime ? q.endTime : '', priority: q.priority ?? 'mittel' as const,
      location: q.location, repeat: q.repeat ? { freq: q.repeat, until: null, except: [] } : null,
    };
    const eventId = add('events', initial);
    setText('');
    onAdded(q.start);
    show(`„${q.title}“ eingetragen`, { label: 'Bearbeiten', run: () => edit({ initial, eventId }) });
  };
  return <AddRow value={text} onChange={setText} onAdd={submit} disabled={!q?.title} placeholder={day === t ? 'Termin eintragen' : `Termin ${onDate(day, t)}`} label="Termin eintragen" hint={when ? `${when}.` : undefined} />;
}

function FilterSheet({ hidden, onToggle, onClose }: { hidden: EntryKind[]; onToggle: (k: EntryKind) => void; onClose: () => void }) {
  return (
    <Sheet title="Was zu sehen ist" onClose={onClose}>
      {(Object.keys(KIND_LABELS) as EntryKind[]).map((k) => <Toggle key={k} title={KIND_LABELS[k]} on={!hidden.includes(k)} onChange={() => onToggle(k)} />)}
    </Sheet>
  );
}

/** iPhone-Kalender, Abos und Dateien */
function Connected() {
  const { data, add } = useStore();
  const { show } = useToast();
  const file = useRef<HTMLInputElement>(null);
  const ios = data.settings.iosCal;
  const count = (data.settings.feeds?.length ?? 0) + (ios?.enabled ? ios.calendars.filter((c) => c.on).length : 0);
  const own = data.events.filter((e) => !e.feedId);

  const download = () => {
    const url = URL.createObjectURL(new Blob([toICS(own)], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'daywerk-kalender.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const load = async (f: File) => {
    try {
      const incoming = parseICS(await f.text());
      const fresh = newEventsOnly(data.events, incoming);
      fresh.forEach((e) => add('events', e));
      const skipped = incoming.length - fresh.length;
      show(incoming.length === 0 ? 'Keine Termine in der Datei gefunden' : `${amount(fresh.length, 'Termin', 'Termine', '')} übernommen${skipped ? `, ${skipped} schon vorhanden` : ''}`);
    } catch {
      show('Die Datei konnte nicht gelesen werden');
    }
  };

  return (
    <>
      <PageHeader title="Verbunden" headline={count ? [`${amount(count, 'Kalender', 'Kalender', '')} verbunden.`, 'Ihre Termine stehen neben deinen.'] : ['Noch nichts verbunden.', 'Hol dir Termine vom iPhone, aus der Uni oder aus einer Datei dazu.']} />
      <Panel title="iPhone-Kalender"><IosCalendarPanel /></Panel>
      <Panel title="Abonnierte Kalender"><FeedsPanel /></Panel>
      <Panel title="Als Datei">
        <ul className="list" style={{ ['--inset' as string]: '38px' }}>
          <Row icon={<Download size={22} />} title="Aus Datei übernehmen" sub="Eine .ics-Datei von Google, Apple oder der Uni" onClick={() => file.current?.click()} />
          {own.length > 0 && <Row icon={<Upload size={22} />} title="Eigene Termine sichern" value={own.length} onClick={download} />}
        </ul>
        <input
          ref={file} type="file" accept=".ics,text/calendar" hidden
          onChange={(ev) => {
            const f = ev.target.files?.[0];
            if (f) void load(f);
            ev.target.value = '';
          }}
        />
      </Panel>
    </>
  );
}
