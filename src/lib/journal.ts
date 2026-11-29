/**
 * Tagebuch, das sich selbst schreibt: Jeder Tag wird eine Karte aus dem, was ohnehin in Daywerk steht
 * (Stimmung, Schritte, Training, Ringe, Lernzeit, Termine, Reisen, Geburtstage) plus dem, was nur am Tag
 * selbst greifbar ist und deshalb in `data.journal` festgehalten wird: Fotos (Kennungen aus der iPhone-
 * Mediathek, die Bilder bleiben auf dem iPhone), Wetter (Open-Meteo), Lied des Tages (Spotify) und Orte.
 * Sammeln: `components/journal.tsx`, Seite: `pages/Journal.tsx`.
 */
import type { CalEvent, Data, DateStr, ID, JournalEntry, JournalSettings, JournalSong, JournalWeather, Place } from '../types';
import { addDays, parseDate, toDateStr } from './dates';
import { occursOn } from './recurrence';
import { birthdayIn } from './people';
import { ringDay, defaultRingGoals } from './rings';

export const defaultJournal = (): JournalSettings => ({ photos: true, weather: true, song: true, places: true });

/** So viele Fotos landen von selbst auf einer Karte */
export const AUTO_PHOTOS = 4;

/* ---------- Wetter (Open-Meteo, WMO-Wettercodes) ---------- */

export type WeatherIcon = 'sonne' | 'wolkig' | 'bedeckt' | 'nebel' | 'niesel' | 'regen' | 'schnee' | 'gewitter';

export function weatherOf(code: number): { label: string; icon: WeatherIcon } {
  if (code === 0) return { label: 'Sonnig', icon: 'sonne' };
  if (code <= 2) return { label: 'Heiter', icon: 'wolkig' };
  if (code === 3) return { label: 'Bedeckt', icon: 'bedeckt' };
  if (code === 45 || code === 48) return { label: 'Nebel', icon: 'nebel' };
  if (code >= 51 && code <= 57) return { label: 'Nieselregen', icon: 'niesel' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: 'Regen', icon: 'regen' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Schnee', icon: 'schnee' };
  if (code >= 95) return { label: 'Gewitter', icon: 'gewitter' };
  return { label: 'Wechselhaft', icon: 'wolkig' };
}

/** Ungefährer Ort reicht (auf etwa einen Kilometer gerundet) */
export const weatherUrl = (lat: number, lon: number) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&past_days=2&forecast_days=1`;

/** Antwort von Open-Meteo → Wetter je Tag */
export function parseWeather(json: unknown): Map<DateStr, JournalWeather> {
  const out = new Map<DateStr, JournalWeather>();
  const daily = (json as { daily?: { time?: string[]; weather_code?: number[]; temperature_2m_max?: number[]; temperature_2m_min?: number[] } } | null)?.daily;
  if (!daily?.time) return out;
  daily.time.forEach((day, i) => {
    const code = daily.weather_code?.[i];
    const max = daily.temperature_2m_max?.[i];
    const min = daily.temperature_2m_min?.[i];
    if (typeof code === 'number' && typeof max === 'number' && typeof min === 'number') out.set(day, { code, max: Math.round(max), min: Math.round(min) });
  });
  return out;
}

/* ---------- Fotos ---------- */

export interface DayPhoto {
  id: string;
  /** Aufnahmezeit „YYYY-MM-DDTHH:MM“ */
  at: string;
  favorite: boolean;
  width: number;
  height: number;
}

/** Fotos für die Karte: Favoriten zuerst, sonst gleichmäßig über den Tag verteilt; in zeitlicher Reihenfolge */
export function pickPhotos(photos: DayPhoto[], max = AUTO_PHOTOS): string[] {
  if (photos.length <= max) return photos.map((p) => p.id);
  const chosen = new Set(photos.filter((p) => p.favorite).slice(0, max).map((p) => p.id));
  const rest = photos.filter((p) => !chosen.has(p.id));
  const need = max - chosen.size;
  for (let k = 0; k < need; k++) chosen.add(rest[Math.floor(((k + 0.5) * rest.length) / need)].id);
  return photos.filter((p) => chosen.has(p.id)).map((p) => p.id);
}

/* ---------- Lied des Tages (Spotify „Zuletzt gehört“) ---------- */

export interface RecentPlay {
  played_at: string;
  track: { id: string; name: string; artists?: { name: string }[]; album?: { images?: { url: string; width?: number }[] }; external_urls?: { spotify?: string } } | null;
}

/** Am häufigsten gehörtes Lied an `day` (bei Gleichstand das zuletzt gehörte) */
export function songOfDay(items: RecentPlay[], day: DateStr): JournalSong | null {
  const counts = new Map<string, { n: number; last: number; play: RecentPlay }>();
  for (const it of items) {
    if (!it.track?.id) continue;
    const at = new Date(it.played_at);
    if (Number.isNaN(at.getTime()) || toDateStr(at) !== day) continue;
    const c = counts.get(it.track.id);
    if (c) {
      c.n++;
      if (at.getTime() > c.last) c.last = at.getTime();
    } else counts.set(it.track.id, { n: 1, last: at.getTime(), play: it });
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n || b.last - a.last)[0];
  if (!best?.play.track) return null;
  const t = best.play.track;
  const images = [...(t.album?.images ?? [])].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return {
    id: t.id,
    title: t.name,
    artist: (t.artists ?? []).map((a) => a.name).join(', '),
    image: (images.find((i) => (i.width ?? 0) >= 120) ?? images[images.length - 1])?.url ?? '',
    url: t.external_urls?.spotify ?? '',
    plays: best.n,
  };
}

/** Behält das Lied mit den meisten Wiedergaben (spätere Abrufe sehen oft nur die letzten 50) */
export function betterSong(old: JournalSong | null | undefined, next: JournalSong | null): JournalSong | null {
  if (!next) return old ?? null;
  if (!old) return next;
  if (old.id === next.id) return { ...next, plays: Math.max(old.plays, next.plays) };
  return next.plays > old.plays ? next : old;
}

/* ---------- Orte ---------- */

/** Abstand in Metern (Haversine) */
export function distance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

/** Gespeicherte Orte, an denen man gerade ist */
export function placesAt(lat: number, lon: number, places: Place[]): string[] {
  return places.filter((p) => distance(lat, lon, p.lat, p.lon) <= Math.max(100, p.radius || 150) + 50).map((p) => p.name);
}

/* ---------- Einträge ---------- */

export const entryOf = (data: Pick<Data, 'journal'>, date: DateStr) => (data.journal ?? []).find((j) => j.date === date);

const blankEntry = (date: DateStr, id: ID): JournalEntry => ({ id, date, text: '', photos: [] });

/** Eintrag eines Tages ändern bzw. anlegen; gibt `data` unverändert zurück, wenn sich nichts ändert */
export function upsertEntry(data: Data, date: DateStr, patch: Partial<JournalEntry>, newId: () => ID): Data {
  const list = data.journal ?? [];
  const old = list.find((j) => j.date === date);
  const next = { ...(old ?? blankEntry(date, newId())), ...patch, id: old?.id ?? newId(), date };
  if (old && JSON.stringify(old) === JSON.stringify(next)) return data;
  return { ...data, journal: old ? list.map((j) => (j.id === old.id ? next : j)) : [...list, next] };
}

/** Der Satz zum Tag: steht er im Stimmungstagebuch, gilt der, sonst der im Tagebuch */
export function daySentence(data: Pick<Data, 'moods' | 'journal'>, date: DateStr): string {
  return data.moods.find((m) => m.date === date)?.note?.trim() || entryOf(data, date)?.text?.trim() || '';
}

/** Satz zum Tag speichern – dort, wo er auch angezeigt wird */
export function setDaySentence(data: Data, date: DateStr, text: string, newId: () => ID): Data {
  const mood = data.moods.find((m) => m.date === date);
  const clean = text.trim();
  if (mood) {
    const next = { ...data, moods: data.moods.map((m) => (m.id === mood.id ? { ...m, note: clean } : m)) };
    return entryOf(data, date)?.text ? upsertEntry(next, date, { text: '' }, newId) : next;
  }
  return upsertEntry(data, date, { text: clean }, newId);
}

/* ---------- Was an einem Tag los war ---------- */

export interface DayFacts {
  date: DateStr;
  mood: number | null;
  sentence: string;
  steps: number;
  sleepMinutes: number;
  workouts: { title: string; minutes: number }[];
  ringsClosed: number;
  ringsTotal: number;
  learnMinutes: number;
  tasksDone: number;
  habitsDone: number;
  /** Termine des Tages */
  events: string[];
  /** Davon einmalige (Serien allein machen noch keine Geschichte) */
  singleEvents: number;
  /** Orte aus Terminen und gespeicherten Orten */
  places: string[];
  trip: string | null;
  birthdays: string[];
  entry: JournalEntry | null;
}

const eventOn = (e: CalEvent, day: DateStr) => {
  const end = e.end && e.end > e.start ? e.end : e.start;
  return e.repeat ? occursOn(e.repeat, e.start, end, day) : e.start <= day && end >= day;
};

export function dayFacts(data: Data, date: DateStr): DayFacts {
  const mood = data.moods.find((m) => m.date === date) ?? null;
  const health = data.healthDays.find((h) => h.date === date);
  const entry = entryOf(data, date) ?? null;
  const ring = ringDay(data, data.settings.rings ?? defaultRingGoals(), date);
  const events = data.events.filter((e) => eventOn(e, date)).sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
  const year = Number(date.slice(0, 4));
  const places = [...new Set([...(entry?.places ?? []), ...events.map((e) => (e.location ?? '').trim()).filter(Boolean)])];
  return {
    date,
    mood: mood?.mood ?? null,
    sentence: daySentence(data, date),
    steps: health?.steps ?? 0,
    sleepMinutes: health?.sleepMinutes || (mood?.sleep ? Math.round(mood.sleep * 60) : 0),
    workouts: data.workouts.filter((w) => w.done && w.date === date).map((w) => ({ title: w.title || w.type || 'Training', minutes: w.minutes ?? 0 })),
    ringsClosed: ring.rings.filter((r) => r.share >= 1).length,
    ringsTotal: ring.rings.length,
    learnMinutes: ring.learn,
    tasksDone: data.tasks.filter((t) => t.status === 'erledigt' && t.completedAt === date).length,
    habitsDone: ring.habitsDone,
    events: events.map((e) => e.title).filter(Boolean),
    singleEvents: events.filter((e) => !e.repeat).length,
    places,
    trip: (data.trips ?? []).find((t) => t.start <= date && t.end >= date)?.title ?? null,
    birthdays: (data.people ?? []).filter((p) => p.birthday && birthdayIn(p.birthday, year) === date).map((p) => p.name),
    entry,
  };
}

/**
 * Gibt es zu diesem Tag etwas zu erzählen? Was jedes Jahr bzw. jede Woche von selbst wiederkommt
 * (Geburtstage, Serientermine, Wetter) reicht allein nicht – sonst wäre jeder Tag voll.
 */
export function hasStory(f: DayFacts): boolean {
  const e = f.entry;
  return !!(
    f.mood || f.sentence || f.steps || f.workouts.length || f.learnMinutes || f.tasksDone || f.singleEvents || f.trip ||
    (e && (e.photos.length || e.song || e.starred || (e.places ?? []).length))
  );
}

/** Tage mit Geschichte, neueste zuerst, ab `from` höchstens `limit` Stück (sucht bis zu `span` Tage zurück) */
export function storyDays(data: Data, from: DateStr, limit: number, span = 800): DateStr[] {
  const out: DateStr[] = [];
  for (let i = 0; i < span && out.length < limit; i++) {
    const day = addDays(from, -i);
    if (hasStory(dayFacts(data, day))) out.push(day);
  }
  return out;
}

/** Derselbe Tag vor einem Jahr (29. Februar → 28. Februar) */
export function yearAgo(date: DateStr): DateStr {
  const d = parseDate(date);
  const target = new Date(d.getFullYear() - 1, d.getMonth(), 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), last));
  return toDateStr(target);
}

/** Kurze Zeile wie „9.840 Schritte · Push-Tag · Gut gelaunt“ (für Vorschauen und Teilen) */
export function factLine(f: DayFacts, moodLabel: (v: number) => string): string {
  const parts: string[] = [];
  if (f.steps) parts.push(`${f.steps.toLocaleString('de-DE')} Schritte`);
  if (f.workouts.length) parts.push(f.workouts.map((w) => w.title).join(', '));
  if (f.learnMinutes) parts.push(`${Math.round(f.learnMinutes)} Min. gelernt`);
  if (f.mood) parts.push(moodLabel(f.mood));
  if (f.trip) parts.push(f.trip);
  return parts.join(' · ');
}
