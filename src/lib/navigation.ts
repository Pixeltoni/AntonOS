/** Flüssige Seitenwechsel: Richtung bestimmen und per View Transition zeigen (Styles unter `[data-nav]`). */

export type NavDirection = 'vor' | 'zurueck' | 'blende';

/** Diese Seiten liegen als Vollbild über „Heute“ und kommen mit ihrer eigenen Bewegung (components/full.tsx) */
const FULL_PAGES = ['abend'];

/**
 * Wie eine neue Seite hereinkommt: Unterseiten schieben sich von rechts darüber (`vor`), zurück gleiten sie wieder weg
 * (`zurueck`), Tabs wechseln weich (`blende`). Innerhalb derselben Ebene (andere Notiz, anderer Tag) bewegt sich nichts.
 */
export function navDirection(from: string[], to: string[], isTab: (page: string) => boolean, back = false): NavDirection | null {
  if (FULL_PAGES.includes(from[0]) || FULL_PAGES.includes(to[0])) return null;
  if (from[0] === to[0]) return from.length === to.length ? null : to.length > from.length ? 'vor' : 'zurueck';
  const toTab = to.length < 2 && isTab(to[0]);
  if (toTab && from.length < 2 && isTab(from[0])) return 'blende';
  return back ? 'zurueck' : toTab ? 'blende' : 'vor';
}

/* ---------- Zurück ---------- */

let position = -1;
let forced = false;

/**
 * Merkt sich in jedem Eintrag des Browserverlaufs seine Nummer – daran ist zu erkennen, ob ein Wechsel zurück führt.
 * Bei jedem Seitenwechsel einmal aufrufen; `true` heißt zurück.
 */
export function trackHistory(): boolean {
  const known = (history.state as { pos?: number } | null)?.pos;
  const back = forced || (known !== undefined && known < position);
  position = known ?? (forced ? position : position + 1);
  forced = false;
  if (known === undefined) history.replaceState({ ...(history.state as object | null), pos: position }, '');
  return back;
}

/** Wie der Zurück-Knopf auf dem iPhone. Kam man direkt hierher (Widget, Mitteilung), geht es zur Seite darüber. */
export function goBack(parent: string) {
  const here = location.hash;
  const up = () => {
    forced = true;
    location.replace(parent);
  };
  if (position <= 0) return up();
  history.back();
  // War der Verlauf doch leer, bleibt nur der Weg nach oben
  window.setTimeout(() => location.hash === here && up(), 400);
}

/* ---------- Übergang ---------- */

type Doc = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void>; ready: Promise<void> } };

/** Führt `update` (Seite neu zeichnen) als Übergang aus; ohne Unterstützung oder bei „Bewegung reduzieren“ sofort. */
export function transitionTo(dir: NavDirection | null, update: () => void) {
  const doc = document as Doc;
  if (!dir || !doc.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return update();
  const root = document.documentElement;
  const token = `${Date.now()}-${Math.random()}`;
  root.dataset.nav = dir;
  root.dataset.navToken = token;
  const run = doc.startViewTransition(update);
  run.ready.catch(() => undefined);
  run.finished.catch(() => undefined).finally(() => {
    // Läuft schon der nächste Wechsel, gehört die Markierung ihm
    if (root.dataset.navToken !== token) return;
    delete root.dataset.nav;
    delete root.dataset.navToken;
  });
}
