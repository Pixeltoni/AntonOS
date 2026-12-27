import { useMemo, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { useStore } from '../store';
import type { JournalSettings } from '../types';
import { addDays, longDate, parseDate, today } from '../lib/dates';
import { dayFacts, defaultJournal, hasStory, storyDays, yearAgo } from '../lib/journal';
import { amount } from '../lib/headline';
import { extras, isNativeApp } from '../lib/native';
import { login } from '../lib/spotify';
import { captureNow, DayCard, useJournalState } from '../components/journal';
import { Sheet } from '../components/sheet';
import { Empty, PageHeader, Pair } from '../components/ui';
import { useToast } from '../components/toast';

const PAGE = 20;

const monthOf = (day: string) => parseDate(day).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });

/** Tagebuch, mit `day` nur dieser eine Tag (`#/tagebuch/2027-01-14`, z. B. aus dem Kalender) */
export function Journal({ day }: { day?: string }) {
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? <OneDay day={day} /> : <AllDays />;
}

function OneDay({ day }: { day: string }) {
  const t = today();
  const go = (days: number) => location.replace(`#/tagebuch/${addDays(day, days)}`);
  return (
    <>
      <PageHeader title="Tagebuch" quiet={monthOf(day)} headline={[`${longDate(day)}.`]} actions={<Pair prev="Tag davor" next="Tag danach" onPrev={() => go(-1)} onNext={() => go(1)} canNext={day < t} />} />
      <DayCard date={day} editable />
    </>
  );
}

/** Heute zum Ergänzen, „Vor einem Jahr“ und alle Tage mit Geschichte zum Durchblättern */
function AllDays() {
  const { data } = useStore();
  const t = today();
  const [limit, setLimit] = useState(PAGE);
  const [starred, setStarred] = useState(false);
  const [settings, setSettings] = useState(false);
  const ago = yearAgo(t);
  const showAgo = useMemo(() => hasStory(dayFacts(data, ago)), [data, ago]);
  const all = useMemo(() => storyDays(data, addDays(t, -1), 400), [data, t]);
  const marked = new Set((data.journal ?? []).filter((j) => j.starred).map((j) => j.date));
  const days = starred ? all.filter((d) => marked.has(d)) : all.slice(0, limit);

  let lastMonth = '';
  return (
    <>
      <PageHeader
        title="Tagebuch"
        headline={all.length ? [`${amount(all.length, 'Tag', 'Tage', '')} erzählt.`, 'Jeder schreibt sich fast von selbst, du ergänzt nur einen Satz.'] : ['Dein erster Tag.', 'Das meiste schreibt sich von selbst, du ergänzt nur einen Satz.']}
        actions={<button type="button" className="round" onClick={() => setSettings(true)} aria-label="Was Daywerk sammelt"><Settings2 size={20} aria-hidden="true" /></button>}
      />
      <DayCard date={t} editable />
      {showAgo && <DayCard date={ago} title="Vor einem Jahr" />}
      {all.length > 0 && (
        <div className="segmented" role="radiogroup" aria-label="Frühere Tage">
          <button type="button" role="radio" aria-checked={!starred} className={!starred ? 'selected' : ''} onClick={() => setStarred(false)}>Alle Tage</button>
          <button type="button" role="radio" aria-checked={starred} className={starred ? 'selected' : ''} onClick={() => setStarred(true)}>Mit Stern</button>
        </div>
      )}
      {days.length === 0 && <Empty>{starred ? 'Noch kein Tag hat einen Stern. Tippe neben dem Datum darauf.' : 'Hier erscheinen deine Tage, sobald es etwas zu erzählen gibt.'}</Empty>}
      {days.map((day) => {
        const month = monthOf(day);
        const head = month !== lastMonth;
        lastMonth = month;
        return (
          <div key={day} className="stack">
            {head && <p className="month-mark">{month}</p>}
            <DayCard date={day} />
          </div>
        );
      })}
      {!starred && all.length > limit && <button type="button" onClick={() => setLimit((l) => l + PAGE)}>Mehr Tage</button>}
      {settings && <SourcesSheet onClose={() => setSettings(false)} />}
    </>
  );
}

/** Was von selbst ins Tagebuch kommt */
function SourcesSheet({ onClose }: { onClose: () => void }) {
  const { data, updateSettings } = useStore();
  const { show } = useToast();
  const state = useJournalState();
  const settings = { ...defaultJournal(), ...(data.settings.journal ?? {}) };
  const set = (patch: Partial<JournalSettings>) => updateSettings({ journal: { ...settings, ...patch } });
  const allowPhotos = async () => {
    const { state: s } = await extras((p) => p.photosStatus({ ask: true }), { state: 'unavailable' as const });
    if (s === 'granted') {
      set({ photos: true });
      captureNow();
      show('Fotos des Tages kommen jetzt ins Tagebuch');
    } else show('Erlaube den Zugriff in den iPhone-Einstellungen unter Apps, Daywerk, Fotos.', undefined, 8000);
  };
  const rows: [key: keyof JournalSettings, title: string, text: string][] = [
    ['photos', 'Fotos des Tages', isNativeApp() ? 'bis zu vier, Favoriten zuerst. Sie bleiben auf dem iPhone.' : 'nur in der iPhone-App. Sie bleiben auf dem iPhone.'],
    ['weather', 'Wetter', 'von Open-Meteo, nur mit ungefährem Ort'],
    ['song', 'Lied des Tages', 'was du bei Spotify am meisten gehört hast'],
    ['places', 'Orte', 'gespeicherte Orte und die deiner Termine'],
  ];
  return (
    <Sheet title="Kommt von selbst dazu" onClose={onClose}>
      {rows.map(([key, title, text]) => (
        <div key={key} className="field">
          <div><strong>{title}</strong><span>{text}</span></div>
          <input type="checkbox" className="switch" checked={!!settings[key]} onChange={(e) => set({ [key]: e.target.checked })} aria-label={title} />
        </div>
      ))}
      {isNativeApp() && settings.photos && <button type="button" onClick={() => void allowPhotos()}>Zugriff auf Fotos prüfen</button>}
      {settings.song && state.spotifyScope && data.settings.spotifyClientId.trim() && (
        <p className="alert">Spotify muss dafür einmal neu verbunden werden. <button type="button" className="link" onClick={() => void login(data.settings.spotifyClientId.trim())}>Verbinden</button></p>
      )}
    </Sheet>
  );
}
