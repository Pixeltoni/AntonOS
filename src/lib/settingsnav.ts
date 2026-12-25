/** Einstellungen wie in iOS: gruppierte Liste mit Unterseiten (#/einstellungen/<id>) und Suche. */

export type SettingsId = 'design' | 'dashboard' | 'app' | 'face-id' | 'health' | 'orte' | 'siri' | 'sync' | 'claude' | 'zeitmaschine' | 'daten' | 'zuruecksetzen';

export interface SettingsSection {
  id: SettingsId;
  title: string;
  /** Farbe des Symbols */
  color: string;
  /** Womit man es sonst noch findet */
  words: string;
  /** Nur in der iPhone-App */
  iphone?: boolean;
}

/** Gruppen in der Reihenfolge der Liste */
export const SETTINGS: SettingsSection[][] = [
  [
    { id: 'design', title: 'Design', color: '#5856D6', words: 'hell dunkel dark mode farbe hintergrund hintergrundbild wallpaper aussehen' },
    { id: 'dashboard', title: 'Name und Dashboard', color: '#34C759', words: 'titelbild spotify playlist begrüßung übersicht profil' },
    { id: 'app', title: 'App und Mitteilungen', color: '#FF3B30', words: 'benachrichtigungen erinnerungen installieren home-bildschirm offline push test' },
  ],
  [
    { id: 'face-id', title: 'Face ID', color: '#30B050', words: 'sperren code touch id privat schutz tagebuch finanzen', iphone: true },
    { id: 'health', title: 'Apple Health', color: '#FF2D55', words: 'schritte schlaf workouts gesundheit', iphone: true },
    { id: 'orte', title: 'Erinnern am Ort', color: '#007AFF', words: 'standort adresse ankommen supermarkt zuhause', iphone: true },
    { id: 'siri', title: 'Siri und Kurzbefehle', color: '#1C1C1E', words: 'sprache aktionstaste', iphone: true },
  ],
  [
    { id: 'sync', title: 'Synchronisierung', color: '#32ADE6', words: 'cloud konto anmelden abmelden e-mail geräte supabase abgleich' },
    { id: 'claude', title: 'Mit Claude verbinden', color: '#D97757', words: 'ki assistent connector mcp' },
    { id: 'zeitmaschine', title: 'Zeitmaschine', color: '#FF9500', words: 'wiederherstellen früher stand verlauf zurückholen' },
  ],
  [
    { id: 'daten', title: 'Backup', color: '#8E8E93', words: 'daten export import herunterladen einspielen sichern datei json' },
    { id: 'zuruecksetzen', title: 'Zurücksetzen', color: '#FF3B30', words: 'löschen beispieldaten alles neu' },
  ],
];

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Sichtbare Gruppen; mit Suchtext nur Treffer (jedes Wort muss im Titel oder in den Stichworten vorkommen) */
export function settingsGroups(native: boolean, query = ''): SettingsSection[][] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return SETTINGS
    .map((group) => group.filter((s) => (native || !s.iphone) && words.every((w) => plain(`${s.title} ${s.words}`).includes(w))))
    .filter((group) => group.length > 0);
}

export const settingsSection = (id: string | null, native: boolean): SettingsSection | undefined =>
  SETTINGS.flat().find((s) => s.id === id && (native || !s.iphone));
