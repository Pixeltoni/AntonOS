import { useRef, useState, type ComponentType } from 'react';
import { emptyData, normalize, useStore } from '../store';
import { demoData } from '../demo';
import { today } from '../lib/dates';
import { spotifyEmbedUrl } from '../lib/life';
import { ImageInput } from '../components/widgets';
import { AppearanceEditor } from '../components/appearance';
import { CloudPanel, SYNC_LABEL, useSync } from '../components/sync';
import { TimeMachinePanel } from '../components/timemachine';
import { ClaudePanel } from '../components/claude';
import { Bell, ChevronLeft, ChevronRight, Cloud, DatabaseBackup, HeartPulse, History, LayoutDashboard, MapPin, Mic, Palette, Plug, RotateCcw, ScanFace, Search, X, type LucideIcon } from 'lucide-react';
import { AppPanel } from '../components/pwa';
import { PageHeader, Panel } from '../components/ui';
import { HealthPanel, LockPanel, PlacesPanel, SiriPanel } from '../components/iphone';
import { isNativeApp } from '../lib/native';
import { settingsGroups, settingsSection, type SettingsId, type SettingsSection } from '../lib/settingsnav';
import { askConfirm } from '../components/dialog';

const ICONS: Record<SettingsId, LucideIcon> = {
  design: Palette, dashboard: LayoutDashboard, app: Bell, 'face-id': ScanFace, health: HeartPulse, orte: MapPin, siri: Mic,
  sync: Cloud, claude: Plug, zeitmaschine: History, daten: DatabaseBackup, zuruecksetzen: RotateCcw,
};

const CONTENT: Record<SettingsId, ComponentType> = {
  design: AppearanceEditor, dashboard: DashboardSettings, app: AppPanel, 'face-id': LockPanel, health: HealthPanel, orte: PlacesPanel, siri: SiriPanel,
  sync: CloudPanel, claude: ClaudePanel, zeitmaschine: TimeMachinePanel, daten: BackupSettings, zuruecksetzen: ResetSettings,
};

const THEME_LABEL = { system: 'Wie System', hell: 'Hell', dunkel: 'Dunkel' };

/** Einstellungen wie in iOS: Liste mit Suche, jede Zeile führt auf eine Unterseite (`id` aus #/einstellungen/<id>) */
export function Settings({ id }: { id: string | null }) {
  const native = isNativeApp();
  const section = settingsSection(id, native);
  if (!section) return <SettingsList native={native} />;
  const Content = CONTENT[section.id];
  return (
    <>
      <a className="sl-back" href="#/einstellungen"><ChevronLeft size={18} /> Einstellungen</a>
      <PageHeader title={section.title} />
      <Panel><Content /></Panel>
    </>
  );
}

function SettingsList({ native }: { native: boolean }) {
  const { data } = useStore();
  const { status } = useSync();
  const [query, setQuery] = useState('');
  const groups = settingsGroups(native, query);
  /** Aktueller Wert rechts in der Zeile, wie in iOS */
  const value: Partial<Record<SettingsId, string>> = {
    design: THEME_LABEL[data.settings.appearance.theme],
    dashboard: data.settings.name,
    'face-id': data.settings.lock?.enabled ? 'Ein' : 'Aus',
    health: data.settings.health?.enabled ? 'Verbunden' : '',
    orte: data.settings.places?.length ? String(data.settings.places.length) : '',
    sync: SYNC_LABEL[status],
  };
  const row = (s: SettingsSection) => {
    const Glyph = ICONS[s.id];
    return (
      <li key={s.id}>
        <a className="set-row" href={`#/einstellungen/${s.id}`}>
          <span className="set-icon" data-morph style={{ background: s.color }} aria-hidden><Glyph size={17} color="#fff" /></span>
          <span className="grow">{s.title}</span>
          {value[s.id] && <span className="set-value">{value[s.id]}</span>}
          <ChevronRight size={16} className="set-chevron" aria-hidden />
        </a>
      </li>
    );
  };
  return (
    <>
      <PageHeader title="Einstellungen" />
      <div className="set">
        <label className="set-search">
          <Search size={17} aria-hidden />
          <input
            type="search"
            placeholder="Suchen"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              const first = groups[0]?.[0];
              if (e.key === 'Enter' && query.trim() && first) location.hash = `#/einstellungen/${first.id}`;
              if (e.key === 'Escape') setQuery('');
            }}
            aria-label="Einstellungen durchsuchen"
            enterKeyHint="go"
          />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="Suche leeren"><X size={14} /></button>}
        </label>
        {groups.map((g) => <ul key={g[0].id} className="set-group">{g.map(row)}</ul>)}
        {groups.length === 0 && <p className="empty">Keine Einstellung zu „{query.trim()}“ gefunden.</p>}
      </div>
    </>
  );
}

function DashboardSettings() {
  const { data, updateSettings } = useStore();
  const spotify = data.settings.spotifyUrl;
  return (
    <div className="form-grid">
      <label>Dein Name<input value={data.settings.name} onChange={(e) => updateSettings({ name: e.target.value })} /></label>
      <label className="full">Titelbild<ImageInput value={data.settings.cover} onChange={(cover) => updateSettings({ cover })} /></label>
      <label className="full">
        Spotify-Link (Playlist, Album oder Song)
        <input
          placeholder="https://open.spotify.com/playlist/…"
          value={spotify}
          onChange={(e) => updateSettings({ spotifyUrl: e.target.value })}
        />
        {spotify && !spotifyEmbedUrl(spotify) && <span className="danger small">Das ist kein gültiger Spotify-Link.</span>}
      </label>
    </div>
  );
}

function BackupSettings() {
  const { data, replaceAll } = useStore();
  const { user } = useSync();
  const file = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');

  const exportData = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `antonos-backup-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importData = async (f: File) => {
    try {
      replaceAll(normalize(JSON.parse(await f.text())));
      setMessage('Import erfolgreich.');
    } catch {
      setMessage('Die Datei konnte nicht gelesen werden.');
    }
  };

  return (
    <>
      <p className="muted">
        {user
          ? 'Deine Daten liegen auf diesem Gerät und geschützt in der Cloud. Ein zusätzliches Backup schadet trotzdem nicht.'
          : 'Ohne Anmeldung werden alle Daten nur lokal in diesem Browser gespeichert. Mach ab und zu ein Backup – besonders bevor du den Browser-Speicher löschst oder das Gerät wechselst.'}
      </p>
      <div className="row wrap">
        <button className="primary" onClick={exportData}>Backup herunterladen</button>
        <button onClick={() => file.current?.click()}>Backup einspielen</button>
        <input
          ref={file}
          type="file"
          accept="application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void askConfirm({ title: 'Backup einspielen?', message: 'Alle aktuellen Daten werden durch das Backup ersetzt.', action: 'Daten ersetzen', danger: true }).then((ok) => { if (ok) void importData(f); });
            e.target.value = '';
          }}
        />
      </div>
      {message && <p>{message}</p>}
    </>
  );
}

function ResetSettings() {
  const { replaceAll } = useStore();
  return (
    <div className="row wrap">
      <button onClick={() => void askConfirm({ title: 'Beispieldaten laden?', message: 'Deine aktuellen Daten werden dabei ersetzt.', action: 'Daten ersetzen', danger: true }).then((ok) => ok && replaceAll(demoData()))}>
        Beispieldaten laden
      </button>
      <button className="danger" onClick={() => void askConfirm({ title: 'Wirklich alle Daten löschen?', message: 'Lade vorher am besten ein Backup herunter.', action: 'Alles löschen', danger: true }).then((ok) => ok && replaceAll(emptyData()))}>
        Alles löschen
      </button>
    </div>
  );
}
