import { describe, expect, it } from 'vitest';
import type { Data } from '../types';
import { emptyData } from '../store';
import {
  betterSong, dayFacts, daySentence, distance, hasStory, parseWeather, pickPhotos, placesAt, setDaySentence, songOfDay, storyDays, upsertEntry, weatherOf, weatherUrl, yearAgo,
  type DayPhoto, type RecentPlay,
} from './journal';

let n = 0;
const newId = () => `j${++n}`;
const base = (patch: Partial<Data> = {}): Data => ({ ...emptyData(), ...patch });

describe('Tagebuch: Wetter', () => {
  it('übersetzt Wettercodes', () => {
    expect(weatherOf(0)).toEqual({ label: 'Sonnig', icon: 'sonne' });
    expect(weatherOf(63).icon).toBe('regen');
    expect(weatherOf(73).icon).toBe('schnee');
    expect(weatherOf(95).icon).toBe('gewitter');
  });

  it('liest die Tageswerte und schickt nur einen ungefähren Ort', () => {
    const map = parseWeather({ daily: { time: ['2026-11-28', '2026-11-29'], weather_code: [3, 61], temperature_2m_max: [8.6, 7.2], temperature_2m_min: [2.1, null] } });
    expect(map.get('2026-11-28')).toEqual({ code: 3, max: 9, min: 2 });
    expect(map.has('2026-11-29')).toBe(false);
    expect(parseWeather(null).size).toBe(0);
    expect(weatherUrl(48.137154, 11.576124)).toContain('latitude=48.14&longitude=11.58');
  });
});

describe('Tagebuch: Fotos', () => {
  const photo = (i: number, favorite = false): DayPhoto => ({ id: `p${i}`, at: `2026-11-28T${String(8 + i).padStart(2, '0')}:00`, favorite, width: 4032, height: 3024 });

  it('nimmt Favoriten zuerst und verteilt den Rest über den Tag', () => {
    const all = Array.from({ length: 10 }, (_, i) => photo(i, i === 7));
    const picked = pickPhotos(all, 4);
    expect(picked).toHaveLength(4);
    expect(picked).toContain('p7');
    // in zeitlicher Reihenfolge
    expect(picked).toEqual([...picked].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))));
    expect(pickPhotos(all.slice(0, 3))).toEqual(['p0', 'p1', 'p2']);
  });
});

describe('Tagebuch: Lied des Tages', () => {
  const play = (id: string, at: string): RecentPlay => ({ played_at: at, track: { id, name: `Lied ${id}`, artists: [{ name: 'Band' }], album: { images: [{ url: 'gross', width: 640 }, { url: 'klein', width: 64 }, { url: 'mittel', width: 300 }] }, external_urls: { spotify: `https://open.spotify.com/track/${id}` } } });

  it('zählt nur den Tag und nimmt das meistgehörte Lied', () => {
    const items = [play('a', '2026-11-28T09:00:00'), play('b', '2026-11-28T10:00:00'), play('b', '2026-11-28T11:00:00'), play('c', '2026-11-27T12:00:00'), play('c', '2026-11-27T13:00:00'), play('c', '2026-11-27T14:00:00')];
    expect(songOfDay(items, '2026-11-28')).toMatchObject({ id: 'b', title: 'Lied b', artist: 'Band', image: 'mittel', plays: 2 });
    expect(songOfDay(items, '2026-11-20')).toBeNull();
  });

  it('vergisst ein häufiger gehörtes Lied nicht, wenn spätere Abrufe weniger sehen', () => {
    const old = { id: 'a', title: 'A', artist: '', image: '', url: '', plays: 6 };
    expect(betterSong(old, { ...old, id: 'b', plays: 2 })).toBe(old);
    expect(betterSong(old, { ...old, plays: 3 })!.plays).toBe(6);
    expect(betterSong(null, null)).toBeNull();
  });
});

describe('Tagebuch: Orte', () => {
  it('erkennt gespeicherte Orte in der Nähe', () => {
    expect(Math.round(distance(48.137, 11.575, 48.138, 11.575))).toBe(111);
    const places = [{ id: 'b', name: 'Bibliothek', lat: 48.15, lon: 11.58, radius: 120, kind: 'ort' as const }];
    expect(placesAt(48.1505, 11.5801, places)).toEqual(['Bibliothek']);
    expect(placesAt(48.16, 11.58, places)).toEqual([]);
  });
});

describe('Tagebuch: Einträge und Tage', () => {
  it('legt Einträge an und ändert sie, ohne Unverändertes neu zu speichern', () => {
    const d = upsertEntry(base(), '2026-11-28', { weather: { code: 0, max: 5, min: 1 } }, newId);
    expect(d.journal).toHaveLength(1);
    expect(upsertEntry(d, '2026-11-28', { weather: { code: 0, max: 5, min: 1 } }, newId)).toBe(d);
    const e = upsertEntry(d, '2026-11-28', { starred: true }, newId);
    expect(e.journal[0]).toMatchObject({ starred: true, weather: { code: 0 } });
  });

  it('speichert den Satz zum Tag dort, wo er angezeigt wird', () => {
    const withMood = base({ moods: [{ id: 'm', date: '2026-11-28', mood: 4, note: '', sleep: null }] });
    const a = setDaySentence(withMood, '2026-11-28', ' Endlich die Abgabe durch. ', newId);
    expect(a.moods[0].note).toBe('Endlich die Abgabe durch.');
    expect(daySentence(a, '2026-11-28')).toBe('Endlich die Abgabe durch.');
    const b = setDaySentence(base(), '2026-11-28', 'Ohne Stimmung', newId);
    expect(b.journal[0].text).toBe('Ohne Stimmung');
    expect(daySentence(b, '2026-11-28')).toBe('Ohne Stimmung');
  });

  it('sammelt, was an einem Tag los war', () => {
    const d = base({
      moods: [{ id: 'm', date: '2026-11-28', mood: 5, note: 'Pizza mit Freunden', sleep: 7 }],
      healthDays: [{ id: 'h', date: '2026-11-28', steps: 9840, sleepMinutes: 0 }],
      workouts: [{ id: 'w', title: 'Push', type: 'Kraft', date: '2026-11-28', done: true, notes: '', minutes: 55 }],
      events: [
        { id: 'e', title: 'Abgabe', note: '', start: '2026-11-28', end: null, startTime: '10:00', endTime: '', priority: 'mittel', location: 'Uni' },
        { id: 'r', title: 'Chor', note: '', start: '2026-11-14', end: null, startTime: '19:00', endTime: '', priority: 'mittel', repeat: { freq: 'woechentlich', until: null } },
      ],
      journal: [{ id: 'j', date: '2026-11-28', text: '', photos: ['x'], places: ['Bibliothek'] }],
    });
    const f = dayFacts(d, '2026-11-28');
    expect(f).toMatchObject({ mood: 5, sentence: 'Pizza mit Freunden', steps: 9840, sleepMinutes: 420, events: ['Abgabe', 'Chor'], places: ['Bibliothek', 'Uni'] });
    expect(f.workouts).toEqual([{ title: 'Push', minutes: 55 }]);
    expect(hasStory(f)).toBe(true);
    expect(hasStory(dayFacts(base(), '2026-11-28'))).toBe(false);
    // Nur der Serientermin bzw. nur ein Geburtstag: keine eigene Karte
    expect(storyDays(d, '2026-11-30', 5, 30)).toEqual(['2026-11-28']);
    const bday = base({ people: [{ id: 'p', name: 'Lea', birthday: '11-21' } as Data['people'][number]] });
    expect(dayFacts(bday, '2026-11-21').birthdays).toEqual(['Lea']);
    expect(hasStory(dayFacts(bday, '2026-11-21'))).toBe(false);
  });

  it('kennt den Tag vor einem Jahr', () => {
    expect(yearAgo('2026-11-29')).toBe('2025-11-29');
    expect(yearAgo('2028-02-29')).toBe('2027-02-28');
  });
});
