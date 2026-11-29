import { useMemo, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { useStore } from '../store';
import type { DateStr, JournalSettings } from '../types';
import { addDays, parseDate, today } from '../lib/dates';
import { dayFacts, defaultJournal, hasStory, storyDays, yearAgo } from '../lib/journal';
import { extras, isNativeApp } from '../lib/native';
import { login } from '../lib/spotify';
import { captureNow, DayCard, useJournalState } from '../components/journal';
import { PageHeader, Panel } from '../components/ui';
import { useToast } from '../components/toast';

const PAGE = 20;

const monthOf = (day: DateStr) => parseDate(day).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });

/** Tagebuch: heute zum Ergänzen, „Heute vor einem Jahr“ und alle Tage mit Geschichte zum Durchblättern */
export function Journal() {
  const { data, updateSettings } = useStore();
  const { show } = useToast();
  const state = useJournalState();
  const t = today();
  const [limit, setLimit] = useState(PAGE);
  const [starred, setStarred] = useState(false);
  const settings = { ...defaultJournal(), ...(data.settings.journal ?? {}) };
  const set = (patch: Partial<JournalSettings>) => updateSettings({ journal: { ...settings, ...patch } });

  const ago = yearAgo(t);
  const showAgo = useMemo(() => hasStory(dayFacts(data, ago)), [data, ago]);
  const days = useMemo(() => {
    const list = storyDays(data, addDays(t, -1), starred ? 400 : limit);
    return starred ? list.filter((d) => (data.journal ?? []).some((j) => j.date === d && j.starred)) : list;
  }, [data, t, limit, starred]);

  const allowPhotos = async () => {
    const { state: s } = await extras((p) => p.photosStatus({ ask: true }), { state: 'unavailable' as const });
    if (s === 'granted') {
      set({ photos: true });
      captureNow();
      show('Fotos des Tages kommen jetzt ins Tagebuch');
    } else show('Ohne Zugriff auf die Fotos geht es nicht – erlauben kannst du ihn in den iPhone-Einstellungen unter Apps › Daywerk › Fotos.', undefined, 8000);
  };

  let lastMonth = '';
  return (
    <div className="journal">
      <PageHeader title="Tagebuch" subtitle="Jeder Tag wird von selbst eine Karte – du ergänzt nur einen Satz." />

      <DayCard date={t} editable title="Dein Tag" />
      {showAgo && <DayCard date={ago} hero title="Heute vor einem Jahr" />}

      <div className="row between journal-filter">
        <h2>Frühere Tage</h2>
        <div className="segmented" role="radiogroup" aria-label="Tage filtern">
          <button type="button" role="radio" aria-checked={!starred} className={!starred ? 'selected' : ''} onClick={() => setStarred(false)}>Alle</button>
          <button type="button" role="radio" aria-checked={starred} className={starred ? 'selected' : ''} onClick={() => setStarred(true)}>Markiert</button>
        </div>
      </div>

      {days.length === 0 && <p className="muted small">{starred ? 'Noch keine markierten Tage – tippe auf den Stern einer Karte.' : 'Hier erscheinen deine Tage, sobald es etwas zu erzählen gibt.'}</p>}
      {days.map((day) => {
        const month = monthOf(day);
        const head = month !== lastMonth;
        lastMonth = month;
        return (
          <div key={day}>
            {head && <h3 className="journal-month">{month}</h3>}
            <DayCard date={day} />
          </div>
        );
      })}
      {!starred && days.length >= limit && (
        <div className="row journal-more">
          <button type="button" onClick={() => setLimit((l) => l + PAGE)}>Mehr Tage</button>
        </div>
      )}

      <Panel title="Was Daywerk sammelt">
        <div className="journal-settings">
          <label className="sunrise-row">
            <span className="grow">
              Fotos des Tages
              <span className="small muted sunrise-hint">{isNativeApp() ? 'Bis zu vier Fotos aus deiner Mediathek, Favoriten zuerst. Die Bilder bleiben auf dem iPhone.' : 'Nur in der iPhone-App; die Bilder bleiben auf dem iPhone.'}</span>
            </span>
            <input type="checkbox" className="switch" checked={settings.photos} onChange={(e) => set({ photos: e.target.checked })} />
          </label>
          {isNativeApp() && settings.photos && (
            <button type="button" className="small journal-allow" onClick={() => void allowPhotos()}><ImageIcon size={15} /> Zugriff auf Fotos prüfen</button>
          )}
          <label className="sunrise-row">
            <span className="grow">
              Wetter
              <span className="small muted sunrise-hint">Von Open-Meteo, mit ungefährem Ort (Standort in der App, sonst dein Ort „Zuhause“).</span>
            </span>
            <input type="checkbox" className="switch" checked={settings.weather} onChange={(e) => set({ weather: e.target.checked })} />
          </label>
          <label className="sunrise-row">
            <span className="grow">
              Lied des Tages
              <span className="small muted sunrise-hint">Das meistgehörte Lied bei Spotify.</span>
            </span>
            <input type="checkbox" className="switch" checked={settings.song} onChange={(e) => set({ song: e.target.checked })} />
          </label>
          {settings.song && state.spotifyScope && data.settings.spotifyClientId.trim() && (
            <p className="small danger">
              Spotify muss dafür einmal neu verbunden werden.{' '}
              <button type="button" className="link small" onClick={() => void login(data.settings.spotifyClientId.trim())}>Jetzt verbinden</button>
            </p>
          )}
          <label className="sunrise-row">
            <span className="grow">
              Orte
              <span className="small muted sunrise-hint">Gespeicherte Orte, an denen du Daywerk geöffnet hast, und Orte deiner Termine.</span>
            </span>
            <input type="checkbox" className="switch" checked={settings.places} onChange={(e) => set({ places: e.target.checked })} />
          </label>
        </div>
      </Panel>
    </div>
  );
}
