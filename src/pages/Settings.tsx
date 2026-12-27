import { useRef, useState, type ComponentType } from 'react';
import { Bell, Cloud, DatabaseBackup, HeartPulse, History, LayoutDashboard, MapPin, Mic, Palette, Plug, RotateCcw, ScanFace, Search, type LucideIcon } from 'lucide-react';
import { emptyData, normalize, useStore } from '../store';
import { demoData } from '../demo';
import { hhmm, toDateStr, today } from '../lib/dates';
import { onDate, type Line } from '../lib/headline';
import { spotifyEmbedUrl } from '../lib/life';
import { isNativeApp } from '../lib/native';
import { settingsGroups, settingsSection, type SettingsId } from '../lib/settingsnav';
import { AppearanceEditor } from '../components/appearance';
import { ClaudePanel } from '../components/claude';
import { askConfirm } from '../components/dialog';
import { HealthPanel, LockPanel, PlacesPanel, SiriPanel } from '../components/iphone';
import { AppPanel } from '../components/pwa';
import { CloudPanel, SYNC_LABEL, syncLine, useSync } from '../components/sync';
import { TimeMachinePanel } from '../components/timemachine';
import { useToast } from '../components/toast';
import { Empty, Field, PageHeader, Row } from '../components/ui';
import { ImageInput } from '../components/widgets';

const ICONS: Record<SettingsId, LucideIcon> = {
  design: Palette, dashboard: LayoutDashboard, app: Bell, 'face-id': ScanFace, health: HeartPulse, orte: MapPin, siri: Mic,
  sync: Cloud, claude: Plug, zeitmaschine: History, daten: DatabaseBackup, zuruecksetzen: RotateCcw,
};

/** Jede Unterseite zeichnet sich ganz, samt Satz oben */
const CONTENT: Record<SettingsId, ComponentType<{ title: string }>> = {
  design: DesignSettings, dashboard: DashboardSettings, app: AppPanel, 'face-id': LockPanel, health: HealthPanel, orte: PlacesPanel, siri: SiriPanel,
  sync: SyncSettings, claude: ClaudePanel, zeitmaschine: TimeMachinePanel, daten: BackupSettings, zuruecksetzen: ResetSettings,
};

const THEME_LABEL = { system: 'Automatisch', hell: 'Hell', dunkel: 'Dunkel' };

/** Einstellungen: Liste mit Suche, jede Zeile führt auf eine Unterseite (`id` aus #/einstellungen/<id>) */
export function Settings({ id }: { id: string | null }) {
  const native = isNativeApp();
  const section = settingsSection(id, native);
  if (!section) return <SettingsList native={native} />;
  const Content = CONTENT[section.id];
  return <Content title={section.title} />;
}

function SettingsList({ native }: { native: boolean }) {
  const { data } = useStore();
  const { status } = useSync();
  /** null: Suche zu */
  const [query, setQuery] = useState<string | null>(null);
  const groups = settingsGroups(native, query ?? '');
  const lock = data.settings.lock;
  /** Was gerade gilt, rechts in der Zeile */
  const value: Partial<Record<SettingsId, string>> = {
    design: THEME_LABEL[data.settings.appearance.theme],
    dashboard: data.settings.name,
    'face-id': lock?.enabled && lock.pages.length ? `${lock.pages.length} ${lock.pages.length === 1 ? 'Bereich' : 'Bereiche'}` : 'Aus',
    health: data.settings.health?.enabled ? 'An' : '',
    orte: data.settings.places?.length ? String(data.settings.places.length) : '',
    sync: SYNC_LABEL[status],
  };
  return (
    <>
      <PageHeader
        title="Einstellungen"
        quiet=""
        headline={['Einstellungen.', syncLine(status, null)[0]]}
        actions={<button type="button" className={`round ${query === null ? '' : 'selected'}`} aria-label="Einstellungen durchsuchen" aria-expanded={query !== null} onClick={() => setQuery(query === null ? '' : null)}><Search size={20} aria-hidden="true" /></button>}
      />
      {query !== null && (
        <div className="search-field">
          <input
            type="search" placeholder="Suchen" value={query} autoFocus enterKeyHint="go" aria-label="Einstellungen durchsuchen"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              const first = groups[0]?.[0];
              if (e.key === 'Enter' && query.trim() && first) location.hash = `#/einstellungen/${first.id}`;
              if (e.key === 'Escape') setQuery(null);
            }}
          />
        </div>
      )}
      <div className="settings">
        {groups.map((g) => (
          <ul key={g[0].id} className="list" style={{ ['--inset' as string]: '38px' }}>
            {g.map((s) => {
              const Glyph = ICONS[s.id];
              return <Row key={s.id} icon={<Glyph size={22} aria-hidden="true" />} title={s.title} value={value[s.id]} href={`#/einstellungen/${s.id}`} />;
            })}
          </ul>
        ))}
      </div>
      {groups.length === 0 && <Empty>Nichts zu „{query?.trim()}“ gefunden.</Empty>}
    </>
  );
}

const THEME_LINE: Record<keyof typeof THEME_LABEL, Line> = {
  system: ['Hell oder dunkel.', 'Daywerk richtet sich nach deinem Gerät.'],
  hell: ['Immer hell.', 'Auch abends.'],
  dunkel: ['Immer dunkel.', 'Auch am Tag.'],
};

function DesignSettings({ title }: { title: string }) {
  const { data } = useStore();
  return (
    <>
      <PageHeader title={title} headline={THEME_LINE[data.settings.appearance.theme]} />
      <AppearanceEditor />
    </>
  );
}

function SyncSettings({ title }: { title: string }) {
  const { status, lastSynced } = useSync();
  const at = lastSynced ? new Date(lastSynced) : null;
  return (
    <>
      <PageHeader title={title} headline={syncLine(status, at && `${onDate(toDateStr(at), today())} um ${hhmm(at)}`)} />
      <CloudPanel />
    </>
  );
}

function DashboardSettings({ title }: { title: string }) {
  const { data, updateSettings } = useStore();
  const { name, spotifyUrl: spotify, cover } = data.settings;
  return (
    <>
      <PageHeader title={title} headline={name.trim() ? [`Hallo ${name.trim()}.`, 'So grüßt dich die Übersicht am PC.'] : ['Wie heißt du?', 'Die Übersicht am PC grüßt dich dann.']} />
      <div className="fields">
        <label>Dein Name<input value={name} onChange={(e) => updateSettings({ name: e.target.value })} /></label>
        <Field title="Titelbild" text="über der Übersicht am PC" wrap><ImageInput value={cover} onChange={(next) => updateSettings({ cover: next })} /></Field>
        <label>Spotify-Link<input placeholder="Playlist, Album oder Song" value={spotify} onChange={(e) => updateSettings({ spotifyUrl: e.target.value })} />
          {spotify && !spotifyEmbedUrl(spotify) && <small className="danger">Das ist kein Link von Spotify.</small>}
        </label>
      </div>
    </>
  );
}

function BackupSettings({ title }: { title: string }) {
  const { data, replaceAll } = useStore();
  const { user } = useSync();
  const { show } = useToast();
  const file = useRef<HTMLInputElement>(null);

  const exportData = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `antonos-backup-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importData = async (f: File) => {
    const before = data;
    try {
      replaceAll(normalize(JSON.parse(await f.text())));
      show('Backup eingespielt', { label: 'Widerrufen', run: () => replaceAll(before) }, 10_000);
    } catch {
      show('Diese Datei ist kein Backup von Daywerk.');
    }
  };

  return (
    <>
      <PageHeader title={title} headline={user ? ['Deine Daten sind sicher.', 'Sie liegen hier und geschützt in der Cloud.'] : ['Alles liegt nur hier.', 'Mach ab und zu ein Backup, vor allem vor einem Gerätewechsel.']} />
      <div className="stack">
        <button type="button" className="primary wide" onClick={exportData}>Backup sichern</button>
        <button type="button" className="wide" onClick={() => file.current?.click()}>Backup einspielen</button>
        <p className="note">Das Backup ist eine Datei mit allem, was in Daywerk steht. Heb sie dort auf, wo nur du hinkommst.</p>
      </div>
      <input
        ref={file}
        type="file"
        accept="application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void askConfirm({ title: 'Backup einspielen?', message: 'Alles, was jetzt in Daywerk steht, wird durch das Backup ersetzt.', action: 'Daten ersetzen', danger: true }).then((ok) => { if (ok) void importData(f); });
          e.target.value = '';
        }}
      />
    </>
  );
}

function ResetSettings({ title }: { title: string }) {
  const { replaceAll } = useStore();
  return (
    <>
      <PageHeader title={title} headline={['Von vorn anfangen.', 'Mach vorher am besten ein Backup.']} />
      <ul className="list">
        <Row title="Backup sichern" href="#/einstellungen/daten" />
        <li><button type="button" className="row-button" onClick={() => void askConfirm({ title: 'Beispieldaten laden?', message: 'Alles, was jetzt in Daywerk steht, wird dabei ersetzt.', action: 'Daten ersetzen', danger: true }).then((ok) => ok && replaceAll(demoData()))}>Beispieldaten laden</button></li>
        <li><button type="button" className="row-button danger" onClick={() => void askConfirm({ title: 'Wirklich alles löschen?', message: 'Alle Einträge sind dann weg, auch auf deinen anderen Geräten.', action: 'Alles löschen', danger: true }).then((ok) => ok && replaceAll(emptyData()))}>Alles löschen</button></li>
      </ul>
    </>
  );
}
