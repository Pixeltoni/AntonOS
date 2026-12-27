import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { App as NativeApp } from '@capacitor/app';
import { Car, Copy, Headphones, Laptop, Music2, Pause, Play, SkipBack, SkipForward, Smartphone, Speaker, Tablet, Tv, Volume2, X } from 'lucide-react';
import { useStore } from '../store';
import type { WidgetVariant } from '../types';
import { api, completeLogin, deviceKind, handleRedirect, isNativeCallback, loadToken, login, logout, accessToken, parseCallback, findPhone, pickDevice, redirectUri, spotifyAppUri, SpotifyError, type Device, type DeviceKind } from '../lib/spotify';
import { isNativeApp } from '../lib/native';
import { safeImageSrc, spotifyEmbedUrl } from '../lib/life';
import type { Line } from '../lib/headline';
import { inline } from '../lib/headline';
import { Float } from './float';
import { useToast } from './toast';
import { Empty, Panel, Regler, Row } from './ui';

/* ---------- Minimale Typen für Web API und Web Playback SDK ---------- */

interface Image { url: string }
interface Track { name: string; uri: string; duration_ms: number; artists: { name: string }[]; album: { name: string; images: Image[] } }
interface PlaybackContext { type: string; uri: string; external_urls?: { spotify?: string } }
interface PlaybackState {
  is_playing: boolean;
  context: PlaybackContext | null;
  progress_ms: number | null;
  item: Track | null;
  device: { id: string | null; name: string; type?: string; volume_percent: number | null };
  shuffle_state: boolean;
}
interface Playlist { id: string; name: string; uri: string; images: Image[] | null; tracks?: { total: number }; items?: { total: number } }
interface Profile { display_name: string | null; product?: string }

interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  activateElement(): Promise<void>;
  addListener(event: string, cb: (arg: never) => void): void;
}
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: { Player: new (opts: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume: number }) => SdkPlayer };
  }
}

/* ---------- Kontext ---------- */

interface SpotifyCtx {
  clientId: string;
  connected: boolean;
  profile: Profile | null;
  state: PlaybackState | null;
  deviceId: string | null;
  error: string;
  busy: boolean;
  connect(): void;
  disconnect(): void;
  command(action: () => Promise<unknown>): Promise<void>;
  playContext(uri: string): Promise<void>;
  playHere(): Promise<void>;
  /** Wiedergabe fortsetzen oder starten – sucht bei Bedarf selbst ein Gerät. */
  resume(): Promise<void>;
  /** Wiedergabe auf ein anderes Gerät schieben. */
  transfer(id: string): Promise<void>;
  /** Spotify-App öffnen (optional direkt mit Playlist/Album). */
  openApp(uri?: string | null): void;
  /** Nur in der App: auf dem eigenen iPhone abspielen. */
  playOnPhone(): Promise<void>;
  devices: Device[];
  loadDevices(): Promise<Device[]>;
  refresh(): Promise<PlaybackState | null>;
}

const Ctx = createContext<SpotifyCtx | null>(null);

export function useSpotify(): SpotifyCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSpotify außerhalb von SpotifyProvider');
  return c;
}

export function SpotifyProvider({ children }: { children: ReactNode }) {
  const { data } = useStore();
  const clientId = data.settings.spotifyClientId.trim();
  const [connected, setConnected] = useState(() => loadToken() !== null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [state, setState] = useState<PlaybackState | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]);
  const player = useRef<SdkPlayer | null>(null);
  /** In der App: Was nach dem Öffnen der Spotify-App abgespielt werden soll, sobald Daywerk wieder vorne ist. */
  const pending = useRef<{ body: Record<string, unknown> | null; at: number; phone?: boolean } | null>(null);

  // Rückkehr vom Spotify-Login verarbeiten
  useEffect(() => {
    if (!clientId) return;
    handleRedirect(clientId)
      .then((done) => done && setConnected(true))
      .catch((e: Error) => setError(e.message));
  }, [clientId]);

  // iOS-App: Spotify leitet auf antonos://spotify-callback zurück, das System reicht die Adresse hierher
  useEffect(() => {
    if (!clientId || !isNativeApp()) return;
    const handle = NativeApp.addListener('appUrlOpen', ({ url }) => {
      if (!isNativeCallback(url)) return;
      void import('@capacitor/browser').then(({ Browser }) => Browser.close()).catch(() => undefined);
      location.hash = '#/musik';
      completeLogin(clientId, parseCallback(url.slice(url.indexOf('?'))))
        .then((done) => {
          if (done) {
            setError('');
            setConnected(true);
          }
        })
        .catch((e: Error) => setError(e.message));
    });
    return () => void handle.then((h) => h.remove());
  }, [clientId]);

  const fail = useCallback((e: unknown) => {
    setError(e instanceof Error ? e.message : String(e));
    if (!loadToken()) setConnected(false);
  }, []);

  const refresh = useCallback(async (): Promise<PlaybackState | null> => {
    if (!clientId || !loadToken()) return null;
    try {
      const next = await api<PlaybackState>(clientId, '/me/player?additional_types=episode');
      setState(next);
      return next;
    } catch (e) {
      fail(e);
      return null;
    }
  }, [clientId, fail]);

  const loadDevices = useCallback(async (): Promise<Device[]> => {
    if (!clientId || !loadToken()) return [];
    try {
      const list = (await api<{ devices: Device[] }>(clientId, '/me/player/devices'))?.devices ?? [];
      setDevices(list);
      return list;
    } catch {
      return [];
    }
  }, [clientId]);

  const openApp = useCallback((uri?: string | null) => {
    // In der App reicht iOS spotify:-Adressen an die Spotify-App weiter
    if (isNativeApp()) location.href = spotifyAppUri(uri);
    else window.open(uri ? `https://open.spotify.com/${uri.split(':').slice(1).join('/')}` : 'https://open.spotify.com/', '_blank', 'noopener');
  }, []);

  /**
   * Startet die Wiedergabe (body null = fortsetzen). Ist kein Gerät aktiv, sucht Daywerk selbst eins;
   * findet es keins, öffnet es in der App die Spotify-App und spielt nach der Rückkehr weiter.
   */
  const start = useCallback(
    async (body: Record<string, unknown> | null, allowOpen = true) => {
      const send = (device?: string | null) =>
        api(clientId, `/me/player/play${device ? `?device_id=${device}` : ''}`, { method: 'PUT', body: body ? JSON.stringify(body) : undefined });
      if (state?.device?.id) {
        try {
          await send();
          return;
        } catch (e) {
          if (!(e instanceof SpotifyError) || e.status !== 404) throw e;
        }
      }
      const target = deviceId ?? pickDevice(await loadDevices(), isNativeApp())?.id;
      if (target) {
        await send(target);
        return;
      }
      if (isNativeApp() && allowOpen) {
        pending.current = { body, at: Date.now() };
        openApp(typeof body?.context_uri === 'string' ? body.context_uri : null);
        return;
      }
      throw new Error(
        isNativeApp()
          ? 'Spotify ist noch auf keinem Gerät bereit. Tippe in der Spotify-App einmal auf Play, dann übernimmt Daywerk.'
          : 'Kein aktives Gerät. Starte die Wiedergabe „Hier im Browser“ oder öffne Spotify auf einem Gerät.',
      );
    },
    [clientId, state?.device?.id, deviceId, loadDevices, openApp],
  );

  // Profil laden und Wiedergabe regelmäßig abfragen
  useEffect(() => {
    if (!connected || !clientId) return;
    api<Profile>(clientId, '/me').then(setProfile).catch(fail);
    refresh();
    loadDevices();
    const timer = setInterval(() => document.visibilityState === 'visible' && refresh(), 4000);
    return () => clearInterval(timer);
  }, [connected, clientId, refresh, loadDevices, fail]);

  // Beim Zurückkehren (Tab oder App wieder vorne) sofort aktualisieren statt auf den nächsten Takt zu warten
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    if (!connected || !clientId) return;
    const back = async () => {
      const now = await refresh();
      void loadDevices();
      const wanted = pending.current;
      pending.current = null;
      if (!wanted || Date.now() - wanted.at > 3 * 60_000) return;
      // „Dieses iPhone“ gewählt: Wiedergabe aufs iPhone holen, sobald es als Gerät auftaucht
      if (wanted.phone) {
        if (now?.is_playing && now.device.type?.toLowerCase() === 'smartphone') return;
        for (const wait of [800, 2000, 4000]) {
          await new Promise((r) => setTimeout(r, wait));
          const phone = findPhone(await loadDevices());
          if (!phone?.id) continue;
          try {
            await api(clientId, '/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [phone.id], play: true }) });
            setError('');
            setTimeout(() => void refresh(), 600);
            setTimeout(() => void loadDevices(), 900);
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
          return;
        }
        setError('Das iPhone hat sich bei Spotify noch nicht gemeldet. Tippe in der Spotify-App einmal auf Play, dann erscheint es hier.');
        return;
      }
      // Nach dem Ausflug in die Spotify-App: dort Gewähltes weiterspielen, falls noch nichts läuft
      if (now?.is_playing) return;
      // Die Spotify-App braucht nach dem Start einen Moment, bis sie als Gerät auftaucht
      for (const wait of [800, 2000, 4000]) {
        await new Promise((r) => setTimeout(r, wait));
        try {
          await startRef.current(wanted.body, false);
          setError('');
          setTimeout(() => void refresh(), 600);
          return;
        } catch (e) {
          if (wait === 4000) setError(e instanceof Error ? e.message : String(e));
        }
      }
    };
    // In der iOS-App reicht appStateChange (visibilitychange käme zusätzlich und würde doppelt laden)
    if (isNativeApp()) {
      const handle = NativeApp.addListener('appStateChange', ({ isActive }) => isActive && void back());
      return () => void handle.then((h) => h.remove());
    }
    const onVisible = () => document.visibilityState === 'visible' && void back();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [connected, clientId, refresh, loadDevices]);


  // Web Playback SDK: macht diesen Browser zu einem Spotify-Gerät (nur mit Premium).
  // In der iOS-App fehlt dem WebView der Kopierschutz dafür – dort steuert Daywerk nur andere Geräte.
  useEffect(() => {
    if (!connected || !clientId || profile?.product !== 'premium' || isNativeApp()) return;
    let cancelled = false;
    const setup = () => {
      if (cancelled || !window.Spotify) return;
      const p = new window.Spotify.Player({
        name: 'Daywerk',
        getOAuthToken: (cb) => void accessToken(clientId).then(cb).catch(fail),
        volume: 0.6,
      });
      p.addListener('ready', ({ device_id }: { device_id: string }) => setDeviceId(device_id));
      p.addListener('not_ready', () => setDeviceId(null));
      p.addListener('player_state_changed', () => void refresh());
      p.addListener('initialization_error', ({ message }: { message: string }) => setError(`Player: ${message}`));
      p.addListener('authentication_error', ({ message }: { message: string }) => setError(`Anmeldung: ${message}`));
      p.addListener('account_error', () => setError('Für die Wiedergabe im Browser brauchst du Spotify Premium.'));
      p.connect();
      player.current = p;
    };
    if (window.Spotify) setup();
    else {
      window.onSpotifyWebPlaybackSDKReady = setup;
      if (!document.getElementById('spotify-sdk')) {
        const s = document.createElement('script');
        s.id = 'spotify-sdk';
        s.src = 'https://sdk.scdn.co/spotify-player.js';
        document.body.appendChild(s);
      }
    }
    return () => {
      cancelled = true;
      player.current?.disconnect();
      player.current = null;
      setDeviceId(null);
    };
  }, [connected, clientId, profile?.product, refresh, fail]);

  const command = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError('');
      try {
        await action();
        setTimeout(refresh, 400);
      } catch (e) {
        fail(e);
      } finally {
        setBusy(false);
      }
    },
    [refresh, fail],
  );

  const playHere = useCallback(async () => {
    if (!deviceId) return;
    await player.current?.activateElement();
    await command(() => api(clientId, '/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [deviceId], play: true }) }));
  }, [clientId, deviceId, command]);

  const playContext = useCallback(
    async (uri: string) => {
      await player.current?.activateElement();
      await command(() => start({ context_uri: uri }));
    },
    [start, command],
  );

  const resume = useCallback(async () => {
    if (deviceId && !state?.device?.id) return playHere();
    await command(() => start(null));
  }, [deviceId, state?.device?.id, playHere, start, command]);

  const transfer = useCallback(
    async (id: string) => {
      await command(() => api(clientId, '/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [id], play: true }) }));
      setTimeout(() => void loadDevices(), 800);
    },
    [clientId, command, loadDevices],
  );

  /** In der App: Wiedergabe aufs eigene iPhone holen – notfalls über einen kurzen Abstecher in die Spotify-App. */
  const playOnPhone = useCallback(async () => {
    const phone = findPhone(await loadDevices());
    if (phone?.id) {
      await command(() => api(clientId, '/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [phone.id], play: true }) }));
      setTimeout(() => void loadDevices(), 800);
      return;
    }
    pending.current = { body: null, at: Date.now(), phone: true };
    openApp(state?.context?.uri ?? null);
  }, [clientId, command, loadDevices, openApp, state?.context?.uri]);

  const value: SpotifyCtx = {
    clientId,
    connected,
    profile,
    state,
    deviceId,
    error,
    busy,
    connect: () => {
      setError('');
      login(clientId).catch(fail);
    },
    disconnect: () => {
      logout();
      player.current?.disconnect();
      setConnected(false);
      setProfile(null);
      setState(null);
    },
    command,
    playContext,
    playHere,
    resume,
    transfer,
    openApp,
    playOnPhone,
    devices,
    loadDevices,
    refresh,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* ---------- Oberfläche ---------- */

const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
const artists = (t: Track) => t.artists.map((a) => a.name).join(', ');
const DEVICE_ICONS: Record<DeviceKind, ReactNode> = {
  handy: <Smartphone size={22} />, computer: <Laptop size={22} />, tablet: <Tablet size={22} />, box: <Speaker size={22} />, tv: <Tv size={22} />, auto: <Car size={22} />, andere: <Headphones size={22} />,
};

/** Adresse zum Kopieren: antippen genügt */
function CopyLine({ text }: { text: string }) {
  const { show } = useToast();
  return (
    <button type="button" className="copy-line" onClick={() => void navigator.clipboard?.writeText(text).then(() => show('Kopiert'), () => show(text))}>
      <code>{text}</code><Copy size={18} aria-label="Kopieren" />
    </button>
  );
}

const DASHBOARD = <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener noreferrer">Spotify Developer Dashboard</a>;

function Setup() {
  const { data, updateSettings } = useStore();
  const [id, setId] = useState(data.settings.spotifyClientId);
  return (
    <Panel title="Einmal einrichten">
      <ol className="steps">
        <li>Öffne das {DASHBOARD} und melde dich an.</li>
        <li>Tipp auf „Create app“. Name und Beschreibung sind egal, zum Beispiel „Daywerk“.</li>
        <li>Trag als „Redirect URI“ genau diese Adresse ein:<CopyLine text={redirectUri()} /></li>
        {isNativeApp() && <li>Nutzt du Daywerk auch im Browser? Dann trag dort zusätzlich die Adresse ein, die Daywerk im Browser hier zeigt. Mehrere sind erlaubt.</li>}
        <li>Wähl bei den APIs „Web API“ und „Web Playback SDK“ und speichere.</li>
        <li>Kopier die „Client ID“ aus den Einstellungen der App hierher:</li>
      </ol>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          updateSettings({ spotifyClientId: id.trim() });
        }}
      >
        <input placeholder="Client ID" value={id} onChange={(e) => setId(e.target.value)} aria-label="Spotify Client ID" autoCapitalize="off" autoCorrect="off" />
        <button className="primary wide" type="submit" disabled={!/^[a-f0-9]{32}$/i.test(id.trim())}>Weiter</button>
      </form>
      <p className="note">Die Client ID ist nicht geheim. Deine Anmeldung bleibt auf diesem Gerät und kommt nicht ins Backup.</p>
    </Panel>
  );
}

function Embed() {
  const { data } = useStore();
  const embed = spotifyEmbedUrl(data.settings.spotifyUrl);
  // In der iPhone-App spielt die eingebettete Playlist nur 30-Sekunden-Ausschnitte – dort lieber die Spotify-App
  if (!embed || isNativeApp()) return null;
  return <iframe title="Spotify-Playlist" src={embed} className="spotify" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" />;
}

interface Queue { currently_playing: Track | null; queue: Track[] }

/** Zurück, Abspielen, Weiter */
function Controls() {
  const s = useSpotify();
  const playing = s.state?.is_playing ?? false;
  const call = (path: string, method = 'POST') => void s.command(() => api(s.clientId, path, { method }));
  return (
    <div className="song-controls">
      <button type="button" className="icon" onClick={() => call('/me/player/previous')} disabled={s.busy || !s.state} aria-label="Zurück"><SkipBack size={26} fill="currentColor" /></button>
      <button type="button" className="primary round" onClick={() => (playing ? call('/me/player/pause', 'PUT') : void s.resume())} disabled={s.busy} aria-label={playing ? 'Pause' : 'Abspielen'}>
        {playing ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" />}
      </button>
      <button type="button" className="icon" onClick={() => call('/me/player/next')} disabled={s.busy || !s.state} aria-label="Weiter"><SkipForward size={26} fill="currentColor" /></button>
    </div>
  );
}

/** Regler für die Lautstärke; schickt erst, wenn er losgelassen wird */
function Volume({ level }: { level: number }) {
  const s = useSpotify();
  const [value, setValue] = useState(level);
  const send = () => void s.command(() => api(s.clientId, `/me/player/volume?volume_percent=${value}`, { method: 'PUT' }));
  return (
    <div className="row volume">
      <Volume2 size={20} aria-hidden />
      <Regler min={0} max={100} step={5} value={value} onChange={setValue} label="Lautstärke" onPointerUp={send} onKeyUp={send} />
    </div>
  );
}

/** Cover, Titel, wie weit er ist, und die Knöpfe */
function Song() {
  const s = useSpotify();
  const track = s.state?.item ?? null;
  const cover = safeImageSrc(track?.album.images[0]?.url);
  const playing = s.state?.is_playing ?? false;
  const at = s.state?.progress_ms ?? 0;
  return (
    <div className={`song ${playing ? 'playing' : ''}`}>
      {cover ? <img src={cover} alt="" className="cover" /> : <span className="cover placeholder"><Music2 size={40} aria-hidden /></span>}
      {track && (
        <div className="song-time">
          <div className="progress" key={track.uri}><span style={{ width: `${(at / track.duration_ms) * 100}%` }} /></div>
          <span>{fmt(at)}</span><span>{fmt(track.duration_ms)}</span>
        </div>
      )}
      <Controls />
      {s.state?.device?.volume_percent != null && <Volume key={s.state.device.id} level={s.state.device.volume_percent} />}
    </div>
  );
}

/** Was als Nächstes läuft; antippen springt dorthin */
function UpNext({ rows }: { rows: number }) {
  const s = useSpotify();
  const { state, clientId } = s;
  const track = state?.item ?? null;
  const [queue, setQueue] = useState<Track[]>([]);
  // Warteschlange neu laden, sobald ein anderer Titel läuft
  useEffect(() => {
    if (!track) {
      setQueue([]);
      return;
    }
    let cancelled = false;
    api<Queue>(clientId, '/me/player/queue')
      .then((q) => !cancelled && setQueue((q?.queue ?? []).slice(0, 12)))
      .catch(() => !cancelled && setQueue([]));
    return () => {
      cancelled = true;
    };
  }, [track?.uri, clientId]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = queue.filter((t) => t.uri !== track?.uri).slice(0, rows);
  if (!list.length) return null;
  const play = (t: Track) =>
    void s.command(() =>
      api(clientId, '/me/player/play', {
        method: 'PUT',
        body: JSON.stringify(state?.context?.uri ? { context_uri: state.context.uri, offset: { uri: t.uri } } : { uris: [t.uri] }),
      }),
    );
  return (
    <Panel title="Als Nächstes">
      <ul className="list">{list.map((t, i) => <li key={`${t.uri}-${i}`}><button type="button" className="row-button" disabled={s.busy} onClick={() => play(t)}><span className="grow"><strong>{t.name}</strong><small>{artists(t)}</small></span><span className="value">{fmt(t.duration_ms)}</span></button></li>)}</ul>
    </Panel>
  );
}

/** Geräte zum Hin- und Herschieben der Wiedergabe (Spotify Connect). */
function Devices() {
  const s = useSpotify();
  const activeId = s.state?.device?.id ?? null;
  const list = s.devices.filter((d) => d.id);
  // iOS meldet das iPhone bei Spotify nur, solange die Spotify-App aktiv ist – deshalb eine feste Zeile
  const addPhone = isNativeApp() && !list.some((d) => d.type.toLowerCase() === 'smartphone');
  const addBrowser = s.deviceId && !list.some((d) => d.id === s.deviceId);
  return (
    <Panel title="Wo es spielt" actions={<button type="button" className="link" onClick={() => void s.loadDevices()} disabled={s.busy}>Neu suchen</button>}>
      {list.length === 0 && !addPhone && !addBrowser ? <Empty>Gerade ist kein Gerät online. Öffne Spotify auf dem Handy, am Laptop oder auf einem Lautsprecher.</Empty> : (
        <ul className="list" style={{ ['--inset' as string]: '38px' }}>
          {addPhone && <Row icon={DEVICE_ICONS.handy} title="Dieses iPhone" sub="öffnet kurz Spotify" onClick={() => void s.playOnPhone()} />}
          {addBrowser && <Row icon={DEVICE_ICONS.computer} title="Dieser Browser" onClick={() => void s.playHere()} />}
          {list.map((d) => {
            const active = d.id === activeId || (!activeId && d.is_active);
            return (
              <li key={d.id}>
                <button type="button" className="row-button" disabled={s.busy || (d.is_restricted && !active)} aria-pressed={active} onClick={() => { if (!active) void s.transfer(d.id!); }}>
                  <span className="row-icon">{DEVICE_ICONS[deviceKind(d.type)]}</span>
                  <span className="grow"><strong>{d.name}{active && <i className="dot" aria-hidden />}</strong></span>
                  {active && <span className="value">spielt hier</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Playlists() {
  const s = useSpotify();
  const [lists, setLists] = useState<Playlist[] | null>(null);
  useEffect(() => {
    api<{ items: Playlist[] }>(s.clientId, '/me/playlists?limit=50')
      .then((r) => setLists(r?.items.filter(Boolean) ?? []))
      .catch(() => setLists([]));
  }, [s.clientId]);
  return (
    <Panel title="Deine Playlists">
      {lists === null ? <div className="loading" role="status" aria-label="Playlists werden geladen"><i /><i /><i /></div> : lists.length === 0 ? <Empty>Keine Playlists gefunden.</Empty> : (
        <div className="gallery playlists">
          {lists.map((p) => {
            const img = safeImageSrc(p.images?.[0]?.url);
            return (
              <button key={p.id} type="button" onClick={() => void s.playContext(p.uri)} aria-label={`${p.name} abspielen`}>
                {img ? <img className="cover" src={img} alt="" loading="lazy" /> : <span className="cover placeholder"><Music2 size={26} aria-hidden /></span>}
                <strong>{p.name}</strong>
              </button>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

/** Oben auf der Musik-Seite: was läuft, von wem und wo */
export function useMusicLine(): Line {
  const s = useSpotify();
  const track = s.state?.item;
  if (!s.clientId) return ['Deine Musik in Daywerk.', 'Verbinde einmal dein Spotify-Konto.'];
  if (!s.connected) return ['Fast fertig.', 'Melde dich noch bei Spotify an.'];
  if (!track) return ['Gerade ist es still.', 'Such dir eine Playlist aus.'];
  const where = s.state?.device?.name;
  return [`${inline(track.name)}.`, `Von ${artists(track)}${s.state?.is_playing ? where ? `, auf ${where}` : '' : ', pausiert'}.`];
}

/** Die Musik-Seite: Einrichtung, Anmeldung, Player, Geräte und Playlists */
export function SpotifyPage() {
  const s = useSpotify();
  if (!s.clientId) return <><Embed /><Setup /></>;
  const error = s.error && <p className="note" role="alert"><i className="dot" aria-hidden /> {s.error}</p>;
  if (!s.connected) {
    return (
      <>
        <button type="button" className="primary wide" onClick={s.connect}>Mit Spotify anmelden</button>
        {error}
        {isNativeApp() && <Panel><p className="note">Meldet Spotify „Invalid redirect URI“? Dann trag im {DASHBOARD} bei deiner App zusätzlich diese Adresse ein:</p><CopyLine text={redirectUri()} /></Panel>}
        <Embed />
      </>
    );
  }
  const premium = s.profile?.product === 'premium';
  return (
    <>
      <div className="grid-2">
        <div className="stack">
          <Song />
          {error}
          {s.profile && !premium && <p className="note">Ohne Spotify Premium lässt sich die Wiedergabe nicht von außen steuern. {isNativeApp() ? 'Spiel deine Musik in der Spotify-App ab.' : 'Die eingebettete Playlist geht trotzdem.'}</p>}
          {!premium && <Embed />}
          {!premium && isNativeApp() && <button type="button" className="wide" onClick={() => s.openApp()}>Spotify öffnen</button>}
        </div>
        <div className="stack">
          <UpNext rows={6} />
          <Devices />
        </div>
      </div>
      <Playlists />
    </>
  );
}

/** Musik in der Übersicht: eine Zeile mit Knöpfen, ausführlich auch die nächsten Titel */
export function MusicWidget({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const s = useSpotify();
  const [first, rest] = useMusicLine();
  const track = s.state?.item ?? null;
  const cover = safeImageSrc(track?.album.images[0]?.url);
  if (!s.connected) return <><Embed /><ul className="list"><Row title={first} sub={rest} href="#/musik" /></ul></>;
  return (
    <>
      <a className="row" href="#/musik">
        {cover ? <img src={cover} alt="" className="cover-small" /> : <span className="cover-small cover placeholder"><Music2 size={20} aria-hidden /></span>}
        <span className="grow"><strong className="one-line">{track?.name ?? 'Gerade ist es still'}</strong><small className="one-line muted">{track ? artists(track) : 'Such dir eine Playlist aus'}</small></span>
      </a>
      <Controls />
      {variant === 'detail' && <UpNext rows={5} />}
    </>
  );
}

/** Kapsel über der Leiste, damit die Musik auf allen Seiten steuerbar bleibt. Pausiert lässt sie sich ausblenden. */
export function MiniPlayer({ hidden }: { hidden: boolean }) {
  const s = useSpotify();
  const [closed, setClosed] = useState<string | null>(null);
  const track = s.state?.item;
  if (hidden || !s.connected || !track || !s.state || closed === track.uri) return null;
  const { is_playing: playing } = s.state;
  const cover = safeImageSrc(track.album.images[0]?.url);
  const call = (path: string, method = 'POST') => void s.command(() => api(s.clientId, path, { method }));
  return (
    <Float label="Musik">
      <a href="#/musik" className="float-main">
        {cover ? <img src={cover} alt="" className="cover-small" /> : <Music2 size={22} aria-hidden />}
        <span><b>{track.name}</b><small>{artists(track)}</small></span>
      </a>
      <button type="button" className="icon" onClick={() => (playing ? call('/me/player/pause', 'PUT') : void s.resume())} disabled={s.busy} aria-label={playing ? 'Pause' : 'Abspielen'}>{playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button>
      {playing
        ? <button type="button" className="icon" onClick={() => call('/me/player/next')} disabled={s.busy} aria-label="Weiter"><SkipForward size={22} fill="currentColor" /></button>
        : <button type="button" className="icon" onClick={() => setClosed(track.uri)} aria-label="Musik ausblenden"><X size={20} /></button>}
    </Float>
  );
}
