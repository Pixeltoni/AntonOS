import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, ImageIcon, MapPin, Music, Star, Sun, X, type LucideIcon } from 'lucide-react';
import { newId, useStore } from '../store';
import type { Data, DateStr, JournalEntry } from '../types';
import { addDays, hours, parseDate, today } from '../lib/dates';
import { AntonExtras, extras, isNativeApp } from '../lib/native';
import {
  AUTO_PHOTOS, betterSong, dayFacts, defaultJournal, entryOf, parseWeather, pickPhotos, placesAt, setDaySentence, songOfDay, upsertEntry, weatherOf, weatherUrl,
  type DayFacts, type DayPhoto, type RecentPlay, type WeatherIcon,
} from '../lib/journal';
import { api, loadToken, SpotifyError } from '../lib/spotify';
import { moodOf } from '../lib/review';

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

export function WeatherBadge({ code, max, min }: { code: number; max: number; min: number }) {
  const w = weatherOf(code);
  const Icon = WEATHER_ICONS[w.icon];
  return (
    <span className="journal-weather" title={`${w.label}, ${min}° bis ${max}°`}>
      <Icon size={16} aria-hidden />
      <span>{max}°<span className="muted"> / {min}°</span></span>
    </span>
  );
}

/** Großansicht eines Fotos */
function Lightbox({ id, onClose }: { id: string; onClose: () => void }) {
  const big = usePhotoThumbs([id], 1600)[id];
  const small = usePhotoThumbs([id], 360)[id];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="journal-lightbox" role="dialog" aria-modal="true" aria-label="Foto" onClick={onClose}>
      {(big || small) && <img src={big || small} alt="" />}
      <button type="button" className="icon" aria-label="Schließen" onClick={onClose}><X size={20} /></button>
    </div>,
    document.body,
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
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Fotos wählen">
        <div className="row between">
          <h2>Fotos vom {parseDate(date).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="Schließen">×</button>
        </div>
        {photos === null ? (
          <p className="muted small">Lädt …</p>
        ) : photos.length === 0 ? (
          <p className="muted small">An diesem Tag gibt es keine Fotos in deiner Mediathek (oder Daywerk darf sie nicht sehen).</p>
        ) : (
          <div className="journal-pick">
            {photos.slice(0, 24).map((p) => (
              <button key={p.id} type="button" className={sel.includes(p.id) ? 'on' : ''} aria-pressed={sel.includes(p.id)} onClick={() => toggle(p.id)}>
                {thumbs[p.id] ? <img src={thumbs[p.id]} alt="" /> : <span />}
                <small>{p.at.slice(11)}</small>
              </button>
            ))}
          </div>
        )}
        <div className="row between">
          <span className="small muted">{sel.length} gewählt</span>
          <div className="row">
            <button type="button" onClick={onClose}>Abbrechen</button>
            <button type="button" className="primary" onClick={() => onSave(photos ? photos.filter((p) => sel.includes(p.id)).map((p) => p.id) : sel)}>Übernehmen</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Photos({ entry, date, editable }: { entry: JournalEntry | null; date: DateStr; editable: boolean }) {
  const { mutate } = useStore();
  const ids = entry?.photos ?? [];
  const thumbs = usePhotoThumbs(ids, 480);
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const native = isNativeApp();
  if (!ids.length && !(native && editable)) return null;
  return (
    <>
      {ids.length > 0 && native && (
        <div className={`journal-photos n${Math.min(ids.length, 4)}`}>
          {ids.slice(0, 4).map((id) => (
            <button key={id} type="button" onClick={() => setOpen(id)} aria-label="Foto ansehen">
              {thumbs[id] ? <img src={thumbs[id]} alt="" /> : <span className="journal-photo-wait" />}
            </button>
          ))}
        </div>
      )}
      {ids.length > 0 && !native && (
        <span className="journal-chip"><ImageIcon size={14} aria-hidden /> {ids.length} {ids.length === 1 ? 'Foto' : 'Fotos'} auf dem iPhone</span>
      )}
      {native && editable && (
        <button type="button" className="link small journal-pick-btn" onClick={() => setPicking(true)}>{ids.length ? 'Andere Fotos wählen' : 'Fotos wählen'}</button>
      )}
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
  if (!editable) return value ? <p className="journal-sentence">„{value}“</p> : null;
  return (
    <textarea
      className="journal-input"
      rows={2}
      value={text}
      placeholder="Ein Satz zum Tag …"
      aria-label="Satz zum Tag"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() !== value && mutate((d) => setDaySentence(d, date, text, newId))}
    />
  );
}

const duration = (minutes: number) => (minutes < 60 ? `${Math.round(minutes)} Min.` : `${hours(minutes)} Std.`);

/** Kurze Fakten als Chips */
function FactChips({ f }: { f: DayFacts }) {
  const chips: { key: string; text: string; color?: string }[] = [];
  if (f.mood) chips.push({ key: 'mood', text: moodOf(f.mood).label, color: moodOf(f.mood).color });
  if (f.steps) chips.push({ key: 'steps', text: `${f.steps.toLocaleString('de-DE')} Schritte` });
  for (const [i, w] of f.workouts.entries()) chips.push({ key: `w${i}`, text: w.minutes ? `${w.title} · ${w.minutes} Min.` : w.title });
  if (f.ringsTotal && f.ringsClosed) chips.push({ key: 'rings', text: f.ringsClosed === f.ringsTotal ? 'Alle Ringe zu' : `${f.ringsClosed} von ${f.ringsTotal} Ringen` });
  if (f.learnMinutes) chips.push({ key: 'learn', text: `${duration(f.learnMinutes)} gelernt` });
  if (f.tasksDone) chips.push({ key: 'tasks', text: `${f.tasksDone} ${f.tasksDone === 1 ? 'Aufgabe' : 'Aufgaben'} erledigt` });
  if (f.sleepMinutes) chips.push({ key: 'sleep', text: `${duration(f.sleepMinutes)} Schlaf` });
  if (f.trip) chips.push({ key: 'trip', text: f.trip });
  for (const b of f.birthdays) chips.push({ key: `b${b}`, text: `Geburtstag: ${b}` });
  if (!chips.length) return null;
  return (
    <div className="journal-chips">
      {chips.map((c) => (
        <span key={c.key} className="journal-chip">
          {c.color && <i style={{ background: c.color }} aria-hidden />}
          {c.text}
        </span>
      ))}
    </div>
  );
}

const dayLabel = (date: DateStr) => {
  const t = today();
  if (date === t) return 'Heute';
  if (date === addDays(t, -1)) return 'Gestern';
  return parseDate(date).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', ...(date.slice(0, 4) !== t.slice(0, 4) ? { year: 'numeric' } : {}) });
};

/** Eine Tageskarte. `editable`: Satz und Fotos lassen sich ändern; `hero`: dunkel, z. B. „Heute vor einem Jahr“ */
export function DayCard({ date, editable = false, hero = false, title }: { date: DateStr; editable?: boolean; hero?: boolean; title?: string }) {
  const { data, mutate } = useStore();
  const f = useMemo(() => dayFacts(data, date), [data, date]);
  const e = f.entry;
  return (
    <article className={`journal-card${hero ? ' hero' : ''}`}>
      <header className="journal-head">
        <div className="grow">
          {title && <span className="journal-kicker">{title}</span>}
          <h3>{dayLabel(date)}</h3>
        </div>
        {e?.weather && <WeatherBadge {...e.weather} />}
        <button
          type="button"
          className={`icon journal-star${e?.starred ? ' on' : ''}`}
          aria-pressed={!!e?.starred}
          aria-label={e?.starred ? 'Markierung entfernen' : 'Tag markieren'}
          onClick={() => mutate((d) => upsertEntry(d, date, { starred: !entryOf(d, date)?.starred }, newId))}
        >
          <Star size={18} />
        </button>
      </header>
      <Photos entry={e} date={date} editable={editable} />
      <Sentence date={date} value={f.sentence} editable={editable} />
      <FactChips f={f} />
      {(f.places.length > 0 || f.events.length > 0) && (
        <p className="journal-line small muted">
          {f.places.length > 0 && <><MapPin size={13} aria-hidden /> {f.places.slice(0, 4).join(', ')}{f.places.length > 4 ? ` und ${f.places.length - 4} mehr` : ''}</>}
          {f.places.length > 0 && f.events.length > 0 && ' · '}
          {f.events.length > 0 && `${f.events.slice(0, 3).join(', ')}${f.events.length > 3 ? ` und ${f.events.length - 3} mehr` : ''}`}
        </p>
      )}
      {e?.song && (
        <a className="journal-song" href={e.song.url || undefined} target="_blank" rel="noreferrer">
          {e.song.image ? <img src={e.song.image} alt="" /> : <span className="journal-song-ph"><Music size={16} /></span>}
          <span className="grow">
            <small>Lied des Tages{e.song.plays > 1 ? ` · ${e.song.plays}× gehört` : ''}</small>
            <strong>{e.song.title}</strong>
            <span className="muted">{e.song.artist}</span>
          </span>
        </a>
      )}
    </article>
  );
}
