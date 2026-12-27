/** Einstellungen: gruppierte Liste mit Unterseiten (#/einstellungen/<id>) und Suche. */

export type SettingsId = 'design' | 'dashboard' | 'app' | 'face-id' | 'health' | 'orte' | 'siri' | 'sync' | 'claude' | 'zeitmaschine' | 'daten' | 'zuruecksetzen';

export interface SettingsSection {
  id: SettingsId;
  title: string;
  /** Womit man es sonst noch findet */
  words: string;
  /** Nur in der iPhone-App */
  iphone?: boolean;
}

/** Gruppen in der Reihenfolge der Liste */
export const SETTINGS: SettingsSection[][] = [
  [
    { id: 'design', title: 'Design', words: 'hell dunkel dark mode farbe hintergrund hintergrundbild wallpaper aussehen' },
    { id: 'dashboard', title: 'Name und Dashboard', words: 'titelbild spotify playlist begrüßung übersicht profil' },
    { id: 'app', title: 'App und Mitteilungen', words: 'benachrichtigungen erinnerungen installieren home-bildschirm offline push test' },
  ],
  [
    { id: 'face-id', title: 'Face ID', words: 'sperren code touch id privat schutz tagebuch finanzen', iphone: true },
    { id: 'health', title: 'Apple Health', words: 'schritte schlaf workouts gesundheit', iphone: true },
    { id: 'orte', title: 'Erinnern am Ort', words: 'standort adresse ankommen supermarkt zuhause', iphone: true },
    { id: 'siri', title: 'Siri und Kurzbefehle', words: 'sprache aktionstaste', iphone: true },
  ],
  [
    { id: 'sync', title: 'Synchronisierung', words: 'cloud konto anmelden abmelden e-mail geräte supabase abgleich' },
    { id: 'claude', title: 'Mit Claude verbinden', words: 'ki assistent connector mcp' },
    { id: 'zeitmaschine', title: 'Zeitmaschine', words: 'wiederherstellen früher stand verlauf zurückholen' },
  ],
  [
    { id: 'daten', title: 'Backup', words: 'daten export import herunterladen einspielen sichern datei json' },
    { id: 'zuruecksetzen', title: 'Zurücksetzen', words: 'löschen beispieldaten alles neu' },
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
