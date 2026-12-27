import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Music, Star, Sun, type LucideIcon } from 'lucide-react';
import { newId, useStore } from '../store';
import type { Data, DateStr, JournalEntry } from '../types';
import { addDays, longDate, parseDate, today } from '../lib/dates';
import { AntonExtras, extras, isNativeApp } from '../lib/native';
import {
  AUTO_PHOTOS, betterSong, dayFacts, defaultJournal, entryOf, parseWeather, pickPhotos, placesAt, setDaySentence, songOfDay, upsertEntry, weatherOf, weatherUrl,
  type DayFacts, type DayPhoto, type RecentPlay, type WeatherIcon,
} from '../lib/journal';
import { api, loadToken, SpotifyError } from '../lib/spotify';
import { duration, listing, times } from '../lib/headline';
import { moodOf } from '../lib/review';
import { Full } from './full';
import { Sheet } from './sheet';
import { Row } from './ui';

/**
 * Tagebuch: sammelt beim Öffnen der App (und stündlich) Wetter, Lied des Tages, Fotos und Orte für heute
 * und gestern; die Karten setzen sich aus `dayFacts` zusammen (lib/journal.ts).
 */

const STATE_KEY = 'antonos:tagebuch';
const EVENT = 'antonos:tagebuch';
const NOW = 'antonos:tagebuch-jetzt';
/** Höchstens so oft von selbst sammeln */
const THROTTLE = 20 * 60_000;

export interface JournalCaptureState {
  at: number;
  /** Spotify fehlt die Erlaubnis für „Zuletzt gehört“ (vor dem Tagebuch verbunden) */
  spotifyScope: boolean;
}

function readState(): JournalCaptureState {
  try {
    return { at: 0, spotifyScope: false, ...(JSON.parse(localStorage.getItem(STATE_KEY) || 'null') as Partial<JournalCaptureState> | null) };
  } catch {
    return { at: 0, spotifyScope: false };
  }
}

function writeState(patch: Partial<JournalCaptureState>) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({ ...readState(), ...patch }));
  } catch {
    // nicht schlimm
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useJournalState(): JournalCaptureState {
  const [s, set] = useState(readState);
  useEffect(() => {
    const on = () => set(readState());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return s;
}

/** Jetzt sammeln (z. B. nachdem Fotos erlaubt wurden) */
export const captureNow = () => window.dispatchEvent(new Event(NOW));

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Zeitüberschreitung')), ms))]);

/** Standort: in der App (nur wenn schon erlaubt), sonst „Zuhause“ bzw. der erste gespeicherte Ort */
async function whereAmI(d: Data): Promise<{ lat: number; lon: number; live: boolean } | null> {
  if (isNativeApp()) {
    const { state } = await extras((p) => p.locationStatus({ ask: false }), { state: 'unavailable' as const });
    if (state === 'granted') {
      try {
        const pos = await withTimeout(AntonExtras.currentLocation(), 10_000);
        return { ...pos, live: true };
      } catch {
        // dann eben ein gespeicherter Ort
      }
    }
  }
  const places = d.settings.places ?? [];
  const home = places.find((p) => p.kind === 'zuhause') ?? places[0];
  return home ? { lat: home.lat, lon: home.lon, live: false } : null;
}

let running = false;

async function capture(get: () => Data, mutate: (fn: (d: Data) => Data) => void): Promise<void> {
  if (running) return;
  running = true;
  try {
    const d = get();
    const s = { ...defaultJournal(), ...(d.settings.journal ?? {}) };
    const t = today();
    const y = addDays(t, -1);
    const patches = new Map<DateStr, Partial<JournalEntry>>();
    const patch = (day: DateStr, p: Partial<JournalEntry>) => patches.set(day, { ...(patches.get(day) ?? {}), ...p });

    const where = s.weather || s.places ? await whereAmI(d) : null;
    if (s.weather && where && navigator.onLine) {
      try {
        const res = await fetch(weatherUrl(where.lat, where.lon));
        const map = parseWeather(await res.json());
        for (const day of [y, t]) {
          const w = map.get(day);
          if (w) patch(day, { weather: w });
        }
      } catch {
        // ohne Wetter
      }
    }
    if (s.places && where?.live) {
      const here = placesAt(where.lat, where.lon, d.settings.places ?? []);
      const known = entryOf(d, t)?.places ?? [];
      if (here.some((p) => !known.includes(p))) patch(t, { places: [...new Set([...known, ...here])] });
    }

    const clientId = d.settings.spotifyClientId.trim();
    if (s.song && clientId && loadToken() && navigator.onLine) {
      try {
        const start = parseDate(t).getTime();
        const todays = await api<{ items: RecentPlay[] }>(clientId, `/me/player/recently-played?limit=50&after=${start}`);
        const before = await api<{ items: RecentPlay[] }>(clientId, `/me/player/recently-played?limit=50&before=${start}`);
        for (const [day, items] of [[t, todays?.items ?? []], [y, before?.items ?? []]] as const) {
          const song = betterSong(entryOf(d, day)?.song, songOfDay(items, day));
          if (song) patch(day, { song });
        }
        writeState({ spotifyScope: false });
      } catch (e) {
        if (e instanceof SpotifyError && e.status === 403) writeState({ spotifyScope: true });
      }
    }

    if (s.photos && isNativeApp()) {
      const { state } = await extras((p) => p.photosStatus({ ask: false }), { state: 'unavailable' as const });
      if (state === 'granted') {
        for (const day of [y, t]) {
          if (entryOf(d, day)?.photosPicked) continue;
          const { photos } = await extras((p) => p.photosOfDay({ date: day }), { photos: [] as DayPhoto[] });
          const ids = pickPhotos(photos, AUTO_PHOTOS);
          if (ids.length || entryOf(d, day)?.photos.length) patch(day, { photos: ids });
        }
      }
    }

    if (patches.size) mutate((cur) => [...patches].reduce((acc, [day, p]) => upsertEntry(acc, day, p, newId), cur));
    writeState({ at: Date.now() });
  } finally {
    running = false;
  }
}

/** In der Shell: sammelt beim Start, beim Zurückkehren (höchstens alle 20 Minuten) und stündlich */
export function useJournalCapture() {
  const { data, mutate } = useStore();
  const ref = useRef(data);
  ref.current = data;
  useEffect(() => {
    const run = (force = false) => {
      if (!force && Date.now() - readState().at < THROTTLE) return;
      void capture(() => ref.current, mutate);
    };
    const first = setTimeout(() => run(), 8000);
    const timer = setInterval(() => run(true), 60 * 60_000);
    const visible = () => document.visibilityState === 'visible' && run();
    const now = () => run(true);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener(NOW, now);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener(NOW, now);
    };
  }, [mutate]);
}

/* ---------- Fotos aus der Mediathek ---------- */

const thumbCache = new Map<string, string>();

/** Verkleinerte Fotos (nur in der App); Schlüssel = Kennung, Wert = data:-URL */
export function usePhotoThumbs(ids: string[], size = 360): Record<string, string> {
  const key = ids.join(',');
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!isNativeApp() || !ids.length) return;
    const missing = ids.filter((id) => !thumbCache.has(`${size}:${id}`));
    if (!missing.length) return;
    let alive = true;
    void extras((p) => p.photoThumbs({ ids: missing, size }), { thumbs: [] }).then(({ thumbs }) => {
      for (const t of thumbs) thumbCache.set(`${size}:${t.id}`, `data:image/jpeg;base64,${t.data}`);
      if (alive) setTick((x) => x + 1);
    });
    return () => {
      alive = false;
    };
  }, [key, size]); // eslint-disable-line react-hooks/exhaustive-deps
  const out: Record<string, string> = {};
  for (const id of ids) {
    const url = thumbCache.get(`${size}:${id}`);
    if (url) out[id] = url;
  }
  return out;
}

const WEATHER_ICONS: Record<WeatherIcon, LucideIcon> = {
  sonne: Sun, wolkig: CloudSun, bedeckt: Cloud, nebel: CloudFog, niesel: CloudDrizzle, regen: CloudRain, schnee: CloudSnow, gewitter: CloudLightning,
};

function Weather({ code, max, min }: { code: number; max: number; min: number }) {
  const w = weatherOf(code);
  const Icon = WEATHER_ICONS[w.icon];
  return <span className="day-weather" title={`${w.label}, ${min}° bis ${max}°`}><Icon size={18} strokeWidth={1.8} aria-label={w.label} />{max}°</span>;
}

/** Großansicht eines Fotos */
function Lightbox({ id, onClose }: { id: string; onClose: () => void }) {
  const big = usePhotoThumbs([id], 1600)[id];
  const small = usePhotoThumbs([id], 360)[id];
  return (
    <Full label="Foto" className="photo" onClose={onClose}>
      <button type="button" className="photo-stage" onClick={onClose} aria-label="Foto schließen">{(big || small) && <img src={big || small} alt="" />}</button>
    </Full>
  );
}

/** Alle Fotos eines Tages zum Auswählen */
function PhotoPicker({ date, chosen, onSave, onClose }: { date: DateStr; chosen: string[]; onSave: (ids: string[]) => void; onClose: () => void }) {
  const [photos, setPhotos] = useState<DayPhoto[] | null>(null);
  const [sel, setSel] = useState<string[]>(chosen);
  useEffect(() => {
    void extras((p) => p.photosOfDay({ date }), { photos: [] as DayPhoto[] }).then((r) => setPhotos(r.photos));
  }, [date]);
  const thumbs = usePhotoThumbs((photos ?? []).map((p) => p.id).slice(0, 24), 240);
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <Sheet
      title={`Fotos vom ${parseDate(date).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}`} onClose={onClose}
      submitLabel={sel.length ? `${sel.length} übernehmen` : 'Ohne Fotos'} onSubmit={() => onSave(photos ? photos.filter((p) => sel.includes(p.id)).map((p) => p.id) : sel)}
    >
      {photos === null ? <div className="loading" role="status" aria-label="Fotos werden geladen" />
        : photos.length === 0 ? <p className="muted">An diesem Tag gibt es keine Fotos in deiner Mediathek, oder Daywerk darf sie nicht sehen.</p>
          : (
            <div className="photo-grid">
              {photos.slice(0, 24).map((p) => (
                <button key={p.id} type="button" className={sel.includes(p.id) ? 'on' : ''} aria-pressed={sel.includes(p.id)} aria-label={`Foto von ${p.at.slice(11)}`} onClick={() => toggle(p.id)}>
                  {thumbs[p.id] && <img src={thumbs[p.id]} alt="" />}
                  <i><Check size={15} strokeWidth={2.6} aria-hidden="true" /></i>
                </button>
              ))}
            </div>
          )}
    </Sheet>
  );
}

function Photos({ entry, date, editable }: { entry: JournalEntry | null; date: DateStr; editable: boolean }) {
  const { mutate } = useStore();
  const ids = entry?.photos ?? [];
  const thumbs = usePhotoThumbs(ids, 480);
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  if (!isNativeApp() || (!ids.length && !editable)) return null;
  return (
    <>
      {ids.length > 0 && (
        <div className={`photos n${Math.min(ids.length, 4)}`}>
          {ids.slice(0, 4).map((id) => (
            <button key={id} type="button" onClick={() => setOpen(id)} aria-label="Foto ansehen">{thumbs[id] && <img src={thumbs[id]} alt="" />}</button>
          ))}
        </div>
      )}
      {editable && <button type="button" className="link" onClick={() => setPicking(true)}>{ids.length ? 'Andere Fotos wählen' : 'Fotos wählen'}</button>}
      {open && <Lightbox id={open} onClose={() => setOpen(null)} />}
      {picking && (
        <PhotoPicker
          date={date}
          chosen={ids}
          onClose={() => setPicking(false)}
          onSave={(next) => {
            mutate((d) => upsertEntry(d, date, { photos: next, photosPicked: true }, newId));
            setPicking(false);
          }}
        />
      )}
    </>
  );
}

function Sentence({ date, value, editable }: { date: DateStr; value: string; editable: boolean }) {
  const { mutate } = useStore();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  if (!editable) return value ? <p className="day-sentence">{value}</p> : null;
  return (
    <textarea
      className="day-sentence"
      rows={2}
      value={text}
      placeholder="Ein Satz zum Tag"
      aria-label="Satz zum Tag"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() !== value && mutate((d) => setDaySentence(d, date, text, newId))}
    />
  );
}

/** Was an dem Tag war, als ein leiser Satz */
function facts(f: DayFacts): string {
  const list: string[] = [];
  if (f.mood) list.push(moodOf(f.mood).label);
  if (f.steps) list.push(`${f.steps.toLocaleString('de-DE')} Schritte`);
  for (const w of f.workouts) list.push(w.minutes ? `${w.title} (${w.minutes} Minuten)` : w.title);
  if (f.ringsTotal && f.ringsClosed) list.push(f.ringsClosed === f.ringsTotal ? 'alle Ringe zu' : `${f.ringsClosed} von ${f.ringsTotal} Ringen`);
  if (f.learnMinutes) list.push(`${duration(f.learnMinutes)} gelernt`);
  if (f.tasksDone) list.push(`${f.tasksDone} ${f.tasksDone === 1 ? 'Aufgabe' : 'Aufgaben'} erledigt`);
  if (f.sleepMinutes) list.push(`${duration(f.sleepMinutes)} Schlaf`);
  if (f.trip) list.push(f.trip);
  for (const b of f.birthdays) list.push(`Geburtstag von ${b}`);
  if (f.places.length) list.push(listing(f.places, 4));
  if (f.events.length) list.push(listing(f.events, 4));
  if (!isNativeApp() && f.entry?.photos.length) list.push(`${f.entry.photos.length} ${f.entry.photos.length === 1 ? 'Foto' : 'Fotos'} auf dem iPhone`);
  if (!list.length) return '';
  const text = list.join(', ');
  return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}.`;
}

const dayLabel = (date: DateStr) => {
  const t = today();
  if (date === t) return 'Heute';
  if (date === addDays(t, -1)) return 'Gestern';
  return date.slice(0, 4) === t.slice(0, 4) ? longDate(date) : `${longDate(date)} ${date.slice(0, 4)}`;
};

/** Ein Tag im Tagebuch. `editable`: Satz und Fotos lassen sich ändern; `bare`: ohne Datum und Stern (Tagesabschluss) */
export function DayCard({ date, editable = false, bare = false, title }: { date: DateStr; editable?: boolean; bare?: boolean; title?: string }) {
  const { data, mutate } = useStore();
  const f = useMemo(() => dayFacts(data, date), [data, date]);
  const e = f.entry;
  const text = facts(f);
  return (
    <article className="day">
      {!bare && (
        <header className="panel-head">
          <h2>{title ?? dayLabel(date)}{title && <small>{dayLabel(date)}</small>}</h2>
          {e?.weather && <Weather {...e.weather} />}
          <button
            type="button" className={`icon star ${e?.starred ? 'on' : ''}`} aria-pressed={!!e?.starred} aria-label={e?.starred ? 'Markierung entfernen' : 'Tag markieren'}
            onClick={() => mutate((d) => upsertEntry(d, date, { starred: !entryOf(d, date)?.starred }, newId))}
          >
            <Star size={20} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </header>
      )}
      <Sentence date={date} value={f.sentence} editable={editable} />
      <Photos entry={e} date={date} editable={editable} />
      {text && <p className="note">{text}</p>}
      {e?.song && (
        <ul className="list">
          <Row
            icon={e.song.image ? <img className="cover-small" src={e.song.image} alt="" /> : <Music size={22} strokeWidth={1.7} />}
            title={e.song.title} sub={`${e.song.artist}${e.song.plays > 1 ? `, ${times(e.song.plays)} gehört` : ''}`}
            onClick={() => e.song?.url && window.open(e.song.url, '_blank', 'noreferrer')}
          />
        </ul>
      )}
    </article>
  );
}
