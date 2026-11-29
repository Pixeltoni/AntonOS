/**
 * Datenformat-Version. Erhöhen, sobald eine neue Version Bereiche hinzufügt,
 * die ältere Versionen nicht kennen (z. B. 2 = Kalendertermine, 3 = Daueraufträge und Spartöpfe, 4 = Einkaufsliste, 5 = Stimmung, 6 = Trainingsplan, 7 = Rezepte, Menschen und Reisen, 8 = Wecker, 9 = eigene Aufgabenlisten, 10 = Wecker wieder da, 11 = Aufsteh-Statistik, 12 = Apple-Health-Tageswerte, 13 = Übungsblätter, Routinen und Wochenplanung, 14 = Verliehen und Garantien, 15 = Zigaretten-Zähler, 16 = Tagebuch, 17 = Essen mit Nährwerten).
 */
export const SCHEMA_VERSION = 17;

/** Build-Kennung, wird beim Bauen gesetzt (siehe vite.config.ts). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** Wurde der Cloud-Stand von einer neueren Daywerk-Version gespeichert? */
export function isNewerSchema(remote: unknown): boolean {
  if (!remote || typeof remote !== 'object') return false;
  const v = (remote as { schemaVersion?: unknown }).schemaVersion;
  return typeof v === 'number' && v > SCHEMA_VERSION;
}
