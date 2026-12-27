import { useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { useStore } from '../store';
import { addDays, today } from '../lib/dates';
import { listTasks } from '../lib/tasks';
import { onDay, sortEntries } from '../lib/calendar';
import { isHabitDone } from '../lib/life';
import { hhmm, skipNext } from '../lib/alarm';
import { dayCloseDue, dayTitle, defaultDayClose, openForToday, tomorrowAlarm, toTomorrow } from '../lib/dayclose';
import { amount, inline, listing, word } from '../lib/headline';
import { goBack } from '../lib/navigation';
import { notify } from '../lib/notify';
import { success, tap } from '../lib/haptics';
import { isNativeApp } from '../lib/native';
import { useCalendarEntries } from '../components/calendar';
import { Full } from '../components/full';
import { MoodLine } from '../components/mood';
import { Sheet } from '../components/sheet';
import { useToast } from '../components/toast';
import { CheckCircle, Headline, Row } from '../components/ui';
import { DayCard } from '../components/journal';

type Step = 'stimmung' | 'offen' | 'satz' | 'fazit';

/** „Tag abschließen“ im Vollbild, ein Gedanke nach dem anderen: Stimmung, Offenes, ein Satz fürs Tagebuch, morgen. */
export function Evening() {
  const { data, add, update, updateSettings } = useStore();
  const entries = useCalendarEntries();
  const t = today();
  const tomorrow = addDays(t, 1);
  const now = new Date();
  const settings = data.settings.dayClose ?? defaultDayClose();
  const [reminder, setReminder] = useState(false);

  const mood = data.moods.find((m) => m.date === t);
  const [picked, setPicked] = useState<number | null>(mood?.mood ?? null);
  const openTasks = openForToday(listTasks(data.tasks), t);
  const openHabits = data.habits.filter((h) => !isHabitDone(data.habitLogs, h, t));
  const open = openTasks.length + openHabits.length;

  // Was am Anfang offen war, bestimmt die Schritte. Sie ändern sich nicht mehr, während man abhakt.
  const [steps] = useState<Step[]>(() => (open ? ['stimmung', 'offen', 'satz', 'fazit'] : ['stimmung', 'satz', 'fazit']));
  const [index, setIndex] = useState(0);
  const step = steps[index];
  const next = () => {
    if (step === 'stimmung' && picked !== null) {
      if (mood) update('moods', mood.id, { mood: picked });
      else add('moods', { date: t, mood: picked, note: '', sleep: null });
    }
    tap();
    setIndex(index + 1);
  };

  const habitDone = (id: string) => {
    const habit = data.habits.find((h) => h.id === id);
    const log = data.habitLogs.find((l) => l.habitId === id && l.date === t);
    if (log) update('habitLogs', log.id, { amount: habit?.target });
    else add('habitLogs', habit?.target ? { habitId: id, date: t, amount: habit.target } : { habitId: id, date: t });
  };

  const events = sortEntries(entries.filter((e) => onDay(e, tomorrow) && e.kind !== 'task' && !e.done)).slice(0, 5);
  const wake = tomorrowAlarm(data.alarms, now);
  const doneNames = [
    ...listTasks(data.tasks).filter((x) => x.status === 'erledigt' && x.completedAt === t).map((x) => x.title),
    ...data.habits.filter((h) => isHabitDone(data.habitLogs, h, t)).map((h) => h.name),
    ...data.workouts.filter((w) => w.done && w.date === t).map((w) => w.title || w.type),
  ].map((x) => inline(x, 28));

  const finish = () => {
    updateSettings({ dayClose: { ...settings, last: t } });
    success();
    goBack('#/heute');
  };

  return (
    <Full
      label="Tag abschließen" className="evening" onClose={() => goBack('#/heute')}
      corner={step === 'stimmung' && <button type="button" className="round" onClick={() => setReminder(true)} aria-label="Erinnerung am Abend"><Bell size={20} aria-hidden="true" /></button>}
    >
      <div className="full-page" key={step}>
        {step === 'stimmung' && (
          <>
            <Headline as="h2" text={['Wie war dein Tag?']} />
            <MoodLine mood={picked} onPick={setPicked} shape />
          </>
        )}
        {step === 'offen' && (
          <>
            <Headline as="h2" text={open ? [`${amount(open, 'Sache', 'Sachen')} noch offen.`, 'Schnell abhaken oder auf morgen schieben.'] : ['Nichts mehr offen.']} />
            <ul className="list full-scroll" style={{ ['--inset' as string]: '42px' }}>
              {openTasks.map((x) => (
                <li key={x.id}>
                  <CheckCircle on={false} label={`${x.title} erledigen`} onClick={() => { success(); update('tasks', x.id, { status: 'erledigt' }); }} />
                  <span className="grow task-title">{x.title}</span>
                  <button type="button" className="small-pill" onClick={() => update('tasks', x.id, toTomorrow(x, t))}>Morgen</button>
                </li>
              ))}
              {openHabits.map((h) => (
                <li key={h.id}>
                  <CheckCircle on={false} label={`${h.name} abhaken`} onClick={() => { success(); habitDone(h.id); }} />
                  <span className="grow task-title">{h.name}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {step === 'satz' && (
          <>
            <Headline as="h2" text={['Was bleibt?', 'Ein Satz fürs Tagebuch, wenn du magst.']} />
            <div className="full-scroll"><DayCard date={t} editable bare /></div>
          </>
        )}
        {step === 'fazit' && (
          <>
            <Headline
              as="h2" className="slow"
              text={doneNames.length ? [`${doneNames.length === 1 ? 'Eine Sache' : `${word(doneNames.length)} Dinge`} geschafft.`, `${listing(doneNames, 6)}.`] : ['Das war dein Tag.', 'Morgen ist ein neuer.']}
            />
            <div className="full-scroll">
              <h3>{dayTitle(tomorrow).split(',')[0]}</h3>
              <ul className="list day-list">
                {events.map((e) => (
                  <li key={e.key}><div className="grow"><time>{e.time || 'Tag'}</time><span className="grow"><strong>{inline(e.label)}</strong>{e.location && <small>{e.location}</small>}</span></div></li>
                ))}
                {!events.length && <li><p className="muted">Noch ist nichts geplant.</p></li>}
              </ul>
              <div className="field">
                {wake ? <div><strong>Wecker um {hhmm(wake.at)}</strong><span>{wake.alarm.label || 'nur morgen auslassen, wenn du ausschläfst'}</span></div> : <div><strong>Kein Wecker</strong><span>für morgen ist keiner gestellt</span></div>}
                {wake ? <button type="button" onClick={() => update('alarms', wake.alarm.id, skipNext(wake.alarm, now))}>Auslassen</button> : <a className="button" href="#/wecker">Stellen</a>}
              </div>
            </div>
          </>
        )}
        <div className="full-foot">
          {step === 'offen' && openTasks.length > 1 && <button type="button" onClick={() => openTasks.forEach((x) => update('tasks', x.id, toTomorrow(x, t)))}>Alle Aufgaben auf morgen</button>}
          {step === 'fazit' ? <button type="button" className="primary" onClick={finish}>Gute Nacht</button> : <button type="button" className="primary" onClick={next}>Weiter</button>}
        </div>
      </div>
      {reminder && (
        <Sheet title="Erinnerung" onClose={() => setReminder(false)}>
          <div className="field">
            <div><strong>Jeden Abend erinnern</strong><span>damit der Tag einen Schluss bekommt</span></div>
            <input type="checkbox" className="switch" checked={settings.enabled} onChange={(e) => updateSettings({ dayClose: { ...settings, enabled: e.target.checked } })} aria-label="Jeden Abend erinnern" />
          </div>
          {settings.enabled && <label>Uhrzeit<input type="time" value={settings.time} onChange={(e) => e.target.value && updateSettings({ dayClose: { ...settings, time: e.target.value } })} /></label>}
          {settings.last === t && <ul className="list"><Row title="Abschluss von heute zurücknehmen" onClick={() => { updateSettings({ dayClose: { ...settings, last: undefined } }); setReminder(false); }} /></ul>}
        </Sheet>
      )}
    </Full>
  );
}

const REMINDED_KEY = 'antonos:abend';

/** Erinnert im offenen Daywerk (Web) zur eingestellten Uhrzeit – die iPhone-App plant die Mitteilung im Voraus. */
export function useDayCloseReminder() {
  const { data } = useStore();
  const { show } = useToast();
  const ref = useRef(data);
  ref.current = data;
  useEffect(() => {
    const check = () => {
      const day = dayCloseDue(ref.current.settings.dayClose ?? defaultDayClose(), new Date());
      if (!day) return;
      try {
        if (localStorage.getItem(REMINDED_KEY) === day) return;
        localStorage.setItem(REMINDED_KEY, day);
      } catch {
        return;
      }
      if (location.hash.startsWith('#/abend')) return;
      const go = { label: 'Abschließen', run: () => (location.hash = '#/abend') };
      if (isNativeApp()) return show('Zeit, den Tag abzuschließen', go, 10000);
      notify('Tag abschließen', 'Wie war dein Tag? Offenes auf morgen schieben und den Wecker prüfen.', `abend-${day}`).then((ok) => {
        if (!ok) show('Zeit, den Tag abzuschließen', go, 10000);
      });
    };
    check();
    const id = setInterval(check, 60_000);
    return () => clearInterval(id);
  }, [show]);
}
