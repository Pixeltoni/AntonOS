/** Flüssige Seitenwechsel: Richtung bestimmen und per View Transition überblenden (Styles unter `[data-nav]`). */

export type NavDirection = 'vor' | 'zurueck' | 'blende';

const ROOTS = new Set(['bereiche', 'heute', 'dashboard']);

/**
 * Wie eine neue Seite hereinkommt: tiefer = `vor` (von rechts), zurück = `zurueck`, sonst weich überblenden.
 * Innerhalb derselben Ebene einer Seite (andere Notiz, anderer Tag) ohne Bewegung.
 */
export function navDirection(from: string[], to: string[]): NavDirection | null {
  if (from[0] === to[0]) return from.length === to.length ? null : to.length > from.length ? 'vor' : 'zurueck';
  if (from[0] === 'bereiche' && !ROOTS.has(to[0])) return 'vor';
  if (to[0] === 'bereiche' && !ROOTS.has(from[0])) return 'zurueck';
  return 'blende';
}

type Doc = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void>; ready: Promise<void>; updateCallbackDone: Promise<void> } };

/** Teil einer Kachel, der in den Titel der Seite übergeht (Symbol auf dem Homescreen, in den Einstellungen) */
const tileOf = (route: string[]) => {
  const link = [...document.querySelectorAll<HTMLElement>(`main a[href="#/${CSS.escape(route[0] ?? '')}${route[1] ? `/${CSS.escape(route[1])}` : ''}"]`)].find((a) => {
    const r = a.getBoundingClientRect();
    return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  });
  return link?.querySelector<HTMLElement>('[data-morph]') ?? null;
};
const heading = () => document.querySelector<HTMLElement>('main .page-header h1');

/** Führt `update` (Seite neu zeichnen) als Übergang aus; ohne Unterstützung oder bei „Bewegung reduzieren“ sofort. */
export function transitionTo(from: string[], to: string[], update: () => void) {
  const doc = document as Doc;
  const dir = navDirection(from, to);
  if (!dir || !doc.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return update();
  const root = document.documentElement;
  const token = `${Date.now()}-${Math.random()}`;
  const old = dir === 'vor' ? tileOf(to) : dir === 'zurueck' ? heading() : null;
  let fresh: HTMLElement | null = null;
  const clear = (el: HTMLElement | null) => el?.style.removeProperty('view-transition-name');
  root.dataset.nav = dir;
  root.dataset.navToken = token;
  if (old) old.style.setProperty('view-transition-name', 'morph');
  const run = doc.startViewTransition(() => {
    clear(old);
    update();
    if (!old) return;
    fresh = dir === 'vor' ? heading() : tileOf(from);
    fresh?.style.setProperty('view-transition-name', 'morph');
  });
  run.ready.catch(() => undefined);
  run.finished.catch(() => undefined).finally(() => {
    clear(old);
    clear(fresh);
    // Läuft schon der nächste Wechsel, gehört die Markierung ihm
    if (root.dataset.navToken !== token) return;
    delete root.dataset.nav;
    delete root.dataset.navToken;
  });
}
