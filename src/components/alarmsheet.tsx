/** Blatt für einen Wecker: Schlafkreis, Wiederholung, Ton, Aufgabe zum Abschalten. Ton und Aufgabe haben eigene Seiten darin. */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Moon, Music2, Play } from 'lucide-react';
import { useStore } from '../store';
import type { Alarm, AlarmChallenge, AlarmSound, ID } from '../types';
import {
  bedtimeFor, CHALLENGES, cycleTimes, daysLabel, defaultSleep, isSkipping, memoryLength, shakeTarget, skipNext, SNOOZE_MINUTES, snoozeOf, spotifyUri,
  WAKE_CHECK_MINUTES, WEEKDAYS, youtubeId,
} from '../lib/alarm';
import { clampClipStart, CLIP_SECONDS, maxClipStart, mmss } from '../lib/clip';
import { hhmm, longDate, parseDate, today } from '../lib/dates';
import { times } from '../lib/headline';
import { tap } from '../lib/haptics';
import { safeImageSrc } from '../lib/life';
import { dialArc, dialMinute, dialPoint, fromMinute, shiftTime, toMinute } from '../lib/sleepdial';
import { formatMinutes } from '../lib/tasks';
import { api } from '../lib/spotify';
import { SONGS, toneLabel, toneOf, TONES } from '../lib/tones';
import {
  audioDuration, deleteSoundFile, loadSoundFile, previewClip, previewTone, QrScanner, removeNativeClip, saveNativeClip, saveSoundFile, testAlarm, testNativeAlarm, unlockAlarmAudio,
} from './alarm';
import { showNotice } from './dialog';
import { Sheet } from './sheet';
import { useSpotify } from './spotify';
import { useToast } from './toast';
import { CheckMark, Choice, Field, Regler, Stepper, Toggle } from './ui';

export type AlarmDraft = Omit<Alarm, 'id'>;

const soundLabel = (a: Pick<Alarm, 'tone' | 'sound' | 'soundName'>) => {
  if (a.sound === 'datei') return a.soundName || 'Eigenes Lied';
  if (a.sound === 'spotify') return a.soundName || 'Spotify';
  if (a.sound === 'youtube') return 'YouTube';
  return toneLabel(a.tone);
};

const taskLabel = (a: AlarmDraft) => {
  const c = CHALLENGES.find((x) => x.id === a.challenge)?.label ?? 'Rechnen';
  if (a.challenge === 'rechnen') return `${c}, ${a.rounds === 1 ? 'eine Aufgabe' : `${a.rounds} Aufgaben`}`;
  if (a.challenge === 'schuetteln') return `${c}, ${times(shakeTarget(a.level))}`;
  return c;
};

/* ---------- Schlafkreis ---------- */

const HOURS = Array.from({ length: 24 }, (_, i) => i);

/**
 * Ein Tag als Kreis: der schwarze Bogen ist der Schlaf, am orangen Punkt klingelt es.
 * Ziehen stellt in Schritten von fünf Minuten, ein Tipp auf die Uhrzeit öffnet die Eingabe auf die Minute.
 */
function SleepDial({ time, goal, onChange }: { time: string; goal: number; onChange: (time: string) => void }) {
  const [grabbed, setGrabbed] = useState(false);
  const minute = toMinute(time);
  const bed = bedtimeFor(new Date(2026, 0, 2, Math.floor(minute / 60), minute % 60), goal);
  const from = bed.getHours() * 60 + bed.getMinutes();
  const sun = dialPoint(minute);
  const moon = dialPoint(from);
  const aim = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const next = fromMinute(dialMinute(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2));
    if (next === time) return;
    tap();
    onChange(next);
  };
  const stop = () => setGrabbed(false);
  const onKey = (e: KeyboardEvent) => {
    const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
    if (!by) return;
    e.preventDefault();
    onChange(shiftTime(time, by));
  };
  return (
    <div
      className={`dial no-swipe ${grabbed ? 'grabbed' : ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0 || e.target instanceof HTMLInputElement) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setGrabbed(true);
        aim(e);
      }}
      onPointerMove={(e) => grabbed && aim(e)}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" /><path d={dialArc(from, minute)} /></svg>
      {HOURS.map((h) => (h % 6 === 0
        ? <b key={h} style={{ left: `${dialPoint(h * 60, 31.5).x}%`, top: `${dialPoint(h * 60, 31.5).y}%` }}>{h}</b>
        : <u key={h} style={{ transform: `rotate(${h * 15}deg)` }} />))}
      <i className="dial-bed" style={{ left: `${moon.x}%`, top: `${moon.y}%` }}><Moon size={16} aria-hidden="true" /></i>
      <i
        className="dial-dot" role="slider" tabIndex={0} aria-label="Weckzeit" aria-valuemin={0} aria-valuemax={1435} aria-valuenow={minute} aria-valuetext={`${time} Uhr`}
        style={{ left: `${sun.x}%`, top: `${sun.y}%` }} onKeyDown={onKey}
      />
      <label className="dial-time">
        <strong>{time}</strong>
        <span>Ins Bett um {hhmm(bed)}</span>
        <input type="time" value={time} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label="Uhrzeit auf die Minute" />
      </label>
    </div>
  );
}

/* ---------- Lied aus Spotify ---------- */

interface SpotifyItem { uri: string; name: string; detail: string; image: string | null }
interface Img { url: string }
interface ApiPlaylist { uri: string; name: string; images: Img[] | null; owner?: { display_name?: string } }
interface ApiTrack { uri: string; name: string; artists: { name: string }[]; album: { images: Img[] } }
interface ApiAlbum { uri: string; name: string; artists: { name: string }[]; images: Img[] }

const fromPlaylist = (p: ApiPlaylist): SpotifyItem => ({ uri: p.uri, name: p.name, detail: 'Playlist', image: p.images?.[0]?.url ?? null });
const fromTrack = (t: ApiTrack): SpotifyItem => ({ uri: t.uri, name: t.name, detail: `Song von ${t.artists.map((x) => x.name).join(', ')}`, image: t.album.images.at(-1)?.url ?? null });
const fromAlbum = (a: ApiAlbum): SpotifyItem => ({ uri: a.uri, name: a.name, detail: `Album von ${a.artists.map((x) => x.name).join(', ')}`, image: a.images.at(-1)?.url ?? null });

/** Song, Album oder Playlist aus dem verbundenen Spotify-Konto wählen – deine Playlists oder per Suche */
function SpotifyPicker({ value, onPick }: { value: string; onPick: (uri: string, name: string) => void }) {
  const { clientId, connected } = useSpotify();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SpotifyItem[] | null>(null);
  const [error, setError] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    if (!connected || !clientId) return;
    const q = query.trim();
    const my = ++seq.current;
    const timer = setTimeout(
      () => {
        setError('');
        const load = q
          ? api<{ tracks?: { items: (ApiTrack | null)[] }; playlists?: { items: (ApiPlaylist | null)[] }; albums?: { items: (ApiAlbum | null)[] } }>(
              clientId,
              `/search?type=track,playlist,album&limit=8&q=${encodeURIComponent(q)}`,
            ).then((r) => [
              ...(r?.tracks?.items ?? []).filter((x): x is ApiTrack => !!x).map(fromTrack),
              ...(r?.playlists?.items ?? []).filter((x): x is ApiPlaylist => !!x).map(fromPlaylist),
              ...(r?.albums?.items ?? []).filter((x): x is ApiAlbum => !!x).map(fromAlbum),
            ])
          : api<{ items: (ApiPlaylist | null)[] }>(clientId, '/me/playlists?limit=50').then((r) => (r?.items ?? []).filter((x): x is ApiPlaylist => !!x).map(fromPlaylist));
        load
          .then((list) => my === seq.current && setItems(list))
          .catch(() => my === seq.current && (setItems([]), setError('Spotify ist gerade nicht erreichbar.')));
      },
      q ? 350 : 0,
    );
    return () => clearTimeout(timer);
  }, [query, connected, clientId]);

  if (!connected) return <p className="note">Verbinde zuerst unter <a href="#/musik">Musik</a> dein Spotify-Konto. Dann suchst du dir hier ein Lied oder eine Playlist aus.</p>;
  return (
    <>
      <div className="search-field"><input type="search" value={query} placeholder="Song, Album oder Playlist" onChange={(e) => setQuery(e.target.value)} aria-label="Spotify durchsuchen" /></div>
      {error && <p className="note danger" role="alert">{error}</p>}
      {items === null && <div className="loading" role="status" aria-label="Spotify wird geladen" />}
      {items?.length === 0 && !error && <p className="note">Nichts gefunden.</p>}
      <ul className="list spotify-picks" style={{ ['--inset' as string]: '98px' }}>
        {items?.map((it) => {
          const img = safeImageSrc(it.image ?? undefined);
          return (
            <li key={it.uri}>
              <button type="button" className="row-button" aria-pressed={it.uri === value} onClick={() => onPick(it.uri, it.name)}>
                <CheckMark on={it.uri === value} />
                {img ? <img src={img} alt="" loading="lazy" /> : <span className="no-cover"><Music2 size={20} aria-hidden="true" /></span>}
                <span className="grow"><strong>{it.name}</strong><small>{it.detail}</small></span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/* ---------- Blatt ---------- */

type Part = 'ton' | 'aufgabe';

const LEVELS: Partial<Record<AlarmChallenge, (level: 1 | 2 | 3) => string>> = {
  rechnen: (l) => ({ 1: 'Zum Beispiel 34 + 27', 2: 'Zum Beispiel 7 × 13 + 21', 3: 'Zum Beispiel 23 × 17' })[l],
  schuetteln: (l) => `${shakeTarget(l)}-mal schütteln`,
  memory: (l) => `${memoryLength(l)} Schritte merken`,
};

export function AlarmSheet({ initial, id, native, onClose }: { initial: AlarmDraft; id?: ID; native: boolean; onClose: () => void }) {
  const { data, add, update, remove } = useStore();
  const { show } = useToast();
  const sunrise = data.settings.lights?.sunrise;
  const goal = (data.settings.sleep ?? defaultSleep()).goal;
  const [a, setA] = useState<AlarmDraft>(initial);
  const [part, setPart] = useState<Part | null>(null);
  const [scanning, setScanning] = useState(false);
  // Eigenes Lied: neu gewählte Datei und Länge (für den Ausschnitt)
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState(0);
  const set = (patch: Partial<AlarmDraft>) => setA((x) => ({ ...x, ...patch }));
  const snooze = snoozeOf(a);
  const now = new Date();

  const problem = (): string => {
    if (!/^\d\d:\d\d$/.test(a.time)) return 'Wähl noch eine Uhrzeit.';
    if (a.sound === 'spotify' && !spotifyUri(a.soundUrl)) return 'Wähl noch ein Lied aus Spotify.';
    if (a.sound === 'datei' && !file && !(initial.sound === 'datei' && initial.soundName)) return 'Wähl noch ein Lied aus.';
    if (a.sound === 'youtube' && !youtubeId(a.soundUrl)) return 'Der YouTube-Link stimmt noch nicht.';
    if (a.challenge === 'qr' && !a.qr) return 'Scann zuerst einen QR-Code.';
    if (a.days.length === 0 && a.date && parseDate(a.date).getTime() + (Number(a.time.slice(0, 2)) * 60 + Number(a.time.slice(3))) * 60_000 <= Date.now()) {
      return a.date < today() ? 'Das Datum liegt in der Vergangenheit.' : 'Diese Uhrzeit ist heute schon vorbei. Wähl eine spätere oder einen anderen Tag.';
    }
    return '';
  };

  const save = async () => {
    const p = problem();
    if (p) return show(p);
    unlockAlarmAudio();
    const changed = a.time !== initial.time || a.days.join() !== initial.days.join();
    const final: AlarmDraft = {
      ...a,
      label: a.label.trim(),
      phrase: a.phrase.trim(),
      enabled: true,
      armedAt: Date.now(),
      tone: toneOf(a.tone),
      soundUrl: a.sound === 'spotify' || a.sound === 'youtube' ? a.soundUrl.trim() : '',
      soundName: a.sound === 'ton' ? undefined : a.soundName,
      clipStart: a.sound === 'datei' ? Math.max(0, Math.round(a.clipStart ?? 0)) : undefined,
      date: a.days.length === 0 ? a.date || undefined : undefined,
      // Neue Uhrzeit oder Tage: „Nur den nächsten auslassen“ gilt nicht mehr
      skip: changed ? undefined : a.skip,
    };
    const alarmId = id ?? add('alarms', final);
    if (id) update('alarms', id, final);
    if (final.sound === 'datei') {
      const problems: string[] = [];
      if (file) await saveSoundFile(alarmId, file).catch(() => problems.push('Das Lied ließ sich auf diesem Gerät nicht speichern.'));
      // iOS-App: Ausschnitt als echten Weckton ablegen (neu bei neuem Lied oder anderem Start)
      if (native && (file || final.clipStart !== initial.clipStart || initial.sound !== 'datei')) {
        const blob = file ?? (await loadSoundFile(alarmId).catch(() => undefined));
        if (blob) await saveNativeClip(alarmId, blob, final.clipStart ?? 0).catch(() => problems.push('Der Ausschnitt fürs gesperrte iPhone ließ sich nicht erstellen. Dort klingelt der Weckton.'));
      }
      if (problems.length) await showNotice('Nicht alles ist gesichert', problems.join(' '));
    } else if (id && initial.sound === 'datei') {
      void deleteSoundFile(id);
      void removeNativeClip(id);
    }
    onClose();
  };

  // Eigenes Lied: Länge der gespeicherten Datei für den Ausschnitt-Regler
  useEffect(() => {
    if (part !== 'ton' || a.sound !== 'datei' || file || !id || initial.sound !== 'datei') return;
    let cancelled = false;
    void loadSoundFile(id).then((blob) => blob && audioDuration(blob)).then((d) => !cancelled && d && setDuration(d)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [part, a.sound, file, id, initial.sound]);

  const pickFile = (f: File | null) => {
    setFile(f);
    setDuration(0);
    if (!f) return;
    set({ soundName: f.name.replace(/\.[^.]+$/, ''), clipStart: 0 });
    void audioDuration(f).then(setDuration);
  };
  const songBlob = async () => file ?? (id && initial.sound === 'datei' ? await loadSoundFile(id).catch(() => undefined) : undefined);
  const chooseSound = (sound: AlarmSound) => {
    if (sound === a.sound) return;
    const same = sound === initial.sound;
    set({
      sound,
      soundUrl: same ? initial.soundUrl : '',
      soundName: same ? initial.soundName : sound === 'datei' && file ? file.name.replace(/\.[^.]+$/, '') : undefined,
      // Lieder laufen nach dem Stopp standardmäßig weiter – am iPhone kommen Spotify und YouTube erst dann
      keepMusic: a.keepMusic,
    });
  };

  /** Klingelt gleich hier, wie am Morgen */
  const tryHere = () => {
    const p = problem();
    if (p) return show(p);
    // Neu gewähltes Lied: zum Testen unter eigener ID ablegen, das gespeicherte bleibt
    if (a.sound === 'datei' && file) void saveSoundFile('test', file).then(() => testAlarm({ ...a, id: 'test', qr: a.qr }));
    else testAlarm({ ...a, id: id ?? 'test', qr: a.qr });
  };
  const tryNative = () => {
    const p = problem();
    if (p) return show(p);
    const testId = id ?? 'test';
    const clip = a.sound === 'datei' ? songBlob().then((b) => (b ? saveNativeClip(testId, b, a.clipStart ?? 0) : undefined)).catch(() => undefined) : Promise.resolve();
    clip
      .then(() => testNativeAlarm({ ...a, id: testId }))
      .then((s) => show(`In ${s} Sekunden klingelt das iPhone. Sperr es ruhig.`))
      .catch(() => show('Der iPhone-Wecker ließ sich nicht stellen.'));
  };
  const drop = () => {
    const alarm = data.alarms.find((x) => x.id === id);
    if (!alarm || !id) return;
    remove('alarms', id);
    void deleteSoundFile(id);
    void removeNativeClip(id);
    onClose();
    // Ein eigenes Lied ist mit dem Wecker weg, dann klingelt nach dem Widerrufen der Weckton
    show('Wecker gelöscht', { label: 'Widerrufen', run: () => add('alarms', { ...alarm, ...(alarm.sound === 'datei' ? { sound: 'ton' as const, soundName: undefined } : {}) }) });
  };

  const link = (title: string, value: string, to: Part) => (
    <button type="button" className="row-button ruled" onClick={() => setPart(to)}>
      <span>{title}</span><span className="value one-line">{value}</span><ChevronRight size={17} className="chevron" aria-hidden="true" />
    </button>
  );

  if (part) {
    return (
      <Sheet
        title={part === 'ton' ? 'Ton' : 'Aufgabe'} onClose={onClose} onSubmit={() => setPart(null)} submitLabel="Fertig"
        head={<><button type="button" className="sheet-close" onClick={() => setPart(null)} aria-label="Zurück"><ChevronLeft size={21} aria-hidden="true" /></button><h2>{part === 'ton' ? 'Ton' : 'Aufgabe'}</h2></>}
      >
        {part === 'ton' ? soundPart() : taskPart()}
      </Sheet>
    );
  }

  function soundPart(): ReactNode {
    const song = a.sound !== 'ton';
    const start = clampClipStart(a.clipStart, duration || CLIP_SECONDS);
    const chosen = !!(file || a.soundName);
    return (
      <>
        <Choice label="Womit es klingelt" value={a.sound} options={[['ton', 'Weckton'], ['datei', 'Eigenes'], ['spotify', 'Spotify'], ['youtube', 'YouTube']] as [AlarmSound, string][]} onChange={chooseSound} />
        {a.sound === 'datei' && (
          <div className="sound-own">
            <label className="button">
              {chosen ? 'Anderes Lied wählen' : 'Lied wählen'}
              <input type="file" className="sr-only" accept="audio/*" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
            </label>
            {chosen && <p className="lead">{a.soundName || file?.name}.{duration > 0 && <span> {mmss(duration)} lang.</span>}</p>}
            {duration > CLIP_SECONDS + 1 && (
              <Field title="Ausschnitt" text={`${mmss(start)} bis ${mmss(start + CLIP_SECONDS)}`} wrap>
                <Regler value={start} min={0} max={maxClipStart(duration)} step={1} onChange={(clipStart) => set({ clipStart })} label="Start des Ausschnitts" />
              </Field>
            )}
            {chosen && <button type="button" className="with-icon" onClick={() => void songBlob().then((b) => b && previewClip(b, start))}><Play size={18} aria-hidden="true" />Anhören</button>}
            <p className="note">Dein Lied klingelt {CLIP_SECONDS} Sekunden lang, wenn Daywerk offen ist. Am gesperrten iPhone klingelt der Ton unten, weil Apple dort nur fest eingebaute Lieder erlaubt. Die Datei bleibt auf diesem Gerät.</p>
          </div>
        )}
        {a.sound === 'spotify' && (
          <div className="sound-own">
            <SpotifyPicker value={spotifyUri(a.soundUrl) ? a.soundUrl : ''} onPick={(uri, name) => set({ soundUrl: uri, soundName: name })} />
            <p className="note">Braucht Spotify Premium. Öffne Spotify vorher kurz, damit dein Handy als Gerät erscheint.</p>
          </div>
        )}
        {a.sound === 'youtube' && (
          <div className="sound-own"><input value={a.soundUrl} placeholder="Link zum Video" inputMode="url" onChange={(e) => set({ soundUrl: e.target.value })} aria-label="YouTube-Link" /></div>
        )}
        {(a.sound === 'spotify' || a.sound === 'youtube') && (
          <p className="note">{native ? 'Am gesperrten iPhone klingelt zuerst der Ton unten, dein Lied startet nach dem Stopp. Bei offener App spielt es sofort.' : 'Spielt, solange Daywerk offen ist. Am gesperrten iPhone klingelt zuerst der Ton unten.'}</p>
        )}
        <section className="part">
          {song && <h3>{native && a.sound !== 'datei' ? 'Ton am gesperrten iPhone' : 'Falls das Lied nicht klappt'}</h3>}
          <ul className="list" style={{ ['--inset' as string]: '42px' }}>
            {[...SONGS.map((x) => ({ ...x, hint: native ? `${x.hint}, dein Lied` : `${x.hint}, nur in der iPhone-App` })), ...TONES].map((t) => {
              const on = toneOf(a.tone) === t.id;
              return (
                <li key={t.id}>
                  <button type="button" className="row-button" aria-pressed={on} onClick={() => { set({ tone: t.id }); previewTone(t.id); }}>
                    <CheckMark on={on} /><span className="grow"><strong>{t.label}</strong><small>{t.hint}</small></span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        <Toggle title="Sanft lauter werden" text="Bei offener App nach 45 Sekunden voll laut" on={!!a.fadeIn} onChange={(fadeIn) => set({ fadeIn })} />
        {song && <Toggle title="Lied danach weiterspielen" text="Auch während der Aufgabe" on={a.keepMusic !== false} onChange={(keepMusic) => set({ keepMusic })} />}
      </>
    );
  }

  function taskPart(): ReactNode {
    const level = LEVELS[a.challenge];
    return (
      <>
        <ul className="list" style={{ ['--inset' as string]: '42px' }}>
          {CHALLENGES.map((c) => (
            <li key={c.id}>
              <button type="button" className="row-button" aria-pressed={a.challenge === c.id} onClick={() => set({ challenge: c.id })}>
                <CheckMark on={a.challenge === c.id} /><span className="grow"><strong>{c.label}</strong><small>{c.hint}</small></span>
              </button>
            </li>
          ))}
        </ul>
        {level && (
          <Field title="Wie schwer?" text={level(a.level)} wrap>
            <Choice label="Schwierigkeit" value={String(a.level)} options={[['1', 'Leicht'], ['2', 'Mittel'], ['3', 'Schwer']]} onChange={(l) => set({ level: Number(l) as 1 | 2 | 3 })} />
          </Field>
        )}
        {a.challenge === 'rechnen' && <Field title="Aufgaben"><Stepper label="Aufgaben" value={a.rounds} canDown={a.rounds > 1} canUp={a.rounds < 10} onStep={(d) => set({ rounds: Math.min(10, Math.max(1, a.rounds + d)) })} /></Field>}
        {a.challenge === 'text' && <label>Dein Satz<input value={a.phrase} placeholder="leer, dann wechselt er" onChange={(e) => set({ phrase: e.target.value })} /></label>}
        {a.challenge === 'qr' && (
          <div className="sound-own">
            {scanning ? <QrScanner onResult={(text) => { set({ qr: text }); setScanning(false); }} /> : <button type="button" onClick={() => setScanning(true)}>{a.qr ? 'Anderen Code scannen' : 'QR-Code scannen'}</button>}
            <p className="note">{a.qr ? 'Ein Code ist gesichert. ' : ''}Nimm einen, der weit weg vom Bett ist, zum Beispiel im Bad oder auf einer Packung in der Küche.</p>
          </div>
        )}
        <p className="note">
          {a.challenge === 'keine'
            ? 'Ein Wisch, und er ist sofort aus.'
            : `Nach dem Stopp hast du ${a.challenge === 'qr' ? '60' : a.challenge === 'schuetteln' || a.challenge === 'memory' ? '30' : '15'} Sekunden, jede Eingabe verlängert sie. Sonst klingelt er wieder.`}
          {a.challenge === 'schuetteln' && ' Merkt das Gerät keine Bewegung, wird stattdessen gerechnet.'}
        </p>
      </>
    );
  }

  const skipping = !!id && isSkipping({ ...a, id }, now);
  return (
    <Sheet
      title={id ? 'Wecker bearbeiten' : 'Neuer Wecker'} className="alarm-sheet" submitLabel={id ? 'Sichern' : 'Wecker stellen'} onClose={onClose} onSubmit={() => void save()}
      head={<input className="sheet-name" value={a.label} placeholder={id ? 'Wecker' : 'Neuer Wecker'} aria-label="Name" onChange={(e) => set({ label: e.target.value })} />}
    >
      <SleepDial time={a.time} goal={goal} onChange={(time) => set({ time })} />
      <div className="grid-2 fixed">
        <button type="button" onClick={() => set({ time: shiftTime(a.time, -5) })}>5 Min. früher</button>
        <button type="button" onClick={() => set({ time: shiftTime(a.time, 5) })}>5 Min. später</button>
      </div>
      <details className="more-below">
        <summary>Jetzt ins Bett?</summary>
        <p className="note">Zu diesen Zeiten endet ein Schlafzyklus, dann fällt das Aufstehen leichter.</p>
        <div className="chips">
          {cycleTimes(now).map((c) => (
            <button key={c.cycles} type="button" className={a.time === hhmm(c.at) ? 'selected' : ''} aria-pressed={a.time === hhmm(c.at)} onClick={() => set({ time: hhmm(c.at) })} aria-label={`${hhmm(c.at)}, ${formatMinutes(c.cycles * 90)} Schlaf`}>
              {hhmm(c.at)}<small>{formatMinutes(c.cycles * 90)}</small>
            </button>
          ))}
        </div>
      </details>
      <Field title="Wiederholen" text={a.days.length ? daysLabel(a.days) : a.date ? `Nur am ${longDate(a.date).replace(/^\S+ /, '')}` : 'Nur einmal'} wrap>
        <div className="days" role="group" aria-label="Wochentage">
          {WEEKDAYS.map((d, i) => {
            const on = a.days.includes(i + 1);
            return <button key={d} type="button" className={on ? 'selected' : ''} aria-pressed={on} onClick={() => set({ days: on ? a.days.filter((x) => x !== i + 1) : [...a.days, i + 1].sort() })}>{d}</button>;
          })}
        </div>
      </Field>
      {a.days.length === 0 && <label>Tag<input type="date" value={a.date ?? ''} min={today()} onChange={(e) => set({ date: e.target.value || undefined })} /></label>}
      {link('Ton', soundLabel(a as Alarm), 'ton')}
      {link('Aufgabe', taskLabel(a), 'aufgabe')}
      <Toggle title="Schlummern" text={snooze.on ? `${snooze.minutes} Minuten, höchstens ${times(snooze.max)}` : undefined} on={snooze.on} onChange={(on) => set({ snooze: on, snoozeMinutes: a.snoozeMinutes ?? 9, snoozeMax: a.snoozeMax ?? 3 })} />
      {snooze.on && (
        <div className="under">
          <Choice label="Wie lange schlummern" value={String(snooze.minutes)} options={SNOOZE_MINUTES.map((m) => [String(m), `${m} Min.`])} onChange={(m) => set({ snoozeMinutes: Number(m) })} />
          <Choice label="Wie oft schlummern" value={String(snooze.max)} options={[1, 2, 3, 5, 10].map((m) => [String(m), `${m}×`])} onChange={(m) => set({ snoozeMax: Number(m) })} />
        </div>
      )}
      <Toggle title="Wach-Check" text={a.wakeCheck ? `Fragt nach ${a.wakeCheckMinutes ?? 5} Minuten, ob du wach bist` : 'Fragt später noch einmal, ob du wach bist'} on={!!a.wakeCheck} onChange={(on) => set({ wakeCheck: on, wakeCheckMinutes: a.wakeCheckMinutes ?? 5 })} />
      {a.wakeCheck && (
        <div className="under"><Choice label="Wann der Wach-Check kommt" value={String(a.wakeCheckMinutes ?? 5)} options={WAKE_CHECK_MINUTES.map((m) => [String(m), `${m} Min.`])} onChange={(m) => set({ wakeCheckMinutes: Number(m) })} /></div>
      )}
      <Toggle title="Guten Morgen" text="Danach Termine, Aufgaben und Gewohnheiten" on={a.morning !== false} onChange={(morning) => set({ morning })} />
      {sunrise?.enabled && <Toggle title="Lichtwecker" text={`Die Lampen gehen ${sunrise.minutes} Minuten vorher langsam an`} on={a.sunrise !== false} onChange={(on) => set({ sunrise: on })} />}
      <button type="button" className="row-button ruled" onClick={tryHere}>Jetzt ausprobieren</button>
      {native && <button type="button" className="row-button ruled" onClick={tryNative}>Am gesperrten iPhone ausprobieren</button>}
      {id && a.days.length > 0 && initial.enabled && (
        <button type="button" className="row-button ruled" onClick={() => set(skipping ? { skip: undefined } : skipNext({ ...a, id, enabled: true }, now))}>
          {skipping ? `Am ${parseDate(a.skip!).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })} doch klingeln` : 'Nur den nächsten auslassen'}
        </button>
      )}
      {id && <button type="button" className="row-button ruled danger" onClick={drop}>Wecker löschen</button>}
    </Sheet>
  );
}
