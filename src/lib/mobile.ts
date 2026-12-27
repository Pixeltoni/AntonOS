/** Handy-Verhalten wie bei einer echten App: kein Zoomen, offene Fenster halten die Seite dahinter fest und bleiben über der Tastatur. */

/** Alles, was über der Seite liegt und selbst scrollen soll (Blätter, Suche, Menüs, Vollbild) */
export const OVERLAY_SELECTOR = ['.modal-backdrop', '.press', '.plus-layer', '.spotlight-page', '.full'].map((s) => `${s}:not(.leaving)`).join(', ');

/** Zwei-Finger-Zoom und Doppeltipp-Zoom abschalten (iOS ignoriert dafür „user-scalable=no“). */
export function disableZoom() {
  const stop = (e: Event) => e.preventDefault();
  // Safari meldet Zwei-Finger-Gesten als eigene Ereignisse
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('gesturechange', stop, { passive: false });
  document.addEventListener('touchmove', (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
}

let lockedAt: number | null = null;

/** Steht die Seite gerade fest, weil etwas darüber liegt? Dann meldet `window.scrollY` 0. */
export const isScrollLocked = () => lockedAt !== null;

/** Seite festhalten: `overflow: hidden` reicht auf dem iPhone nicht, darum wird der Body fixiert. */
function lock() {
  if (lockedAt !== null) return;
  lockedAt = window.scrollY;
  const s = document.body.style;
  s.position = 'fixed';
  s.top = `-${lockedAt}px`;
  s.left = '0';
  s.right = '0';
  s.width = '100%';
  s.overflow = 'hidden';
}

function unlock() {
  if (lockedAt === null) return;
  const y = lockedAt;
  const s = document.body.style;
  s.position = s.top = s.left = s.right = s.width = s.overflow = '';
  window.scrollTo(0, y);
  lockedAt = null;
}

/** Beobachtet die Seite und sperrt das Scrollen dahinter, solange irgendein Fenster offen ist – auch bei künftigen Fenstern. */
export function lockScrollBehindOverlays() {
  let queued = false;
  const check = () => {
    queued = false;
    if (document.querySelector(OVERLAY_SELECTOR)) lock();
    else unlock();
  };
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(check);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  check();
}

/**
 * Höhe der Tastatur als `--kb` und sichtbare Höhe als `--vvh`: Blätter und das Suchfeld bleiben darüber.
 * Das iPhone verkleinert beim Tippen nur den sichtbaren Ausschnitt, nicht die Seite.
 */
export function followKeyboard() {
  const view = window.visualViewport;
  if (!view) return;
  const root = document.documentElement;
  const apply = () => {
    const kb = Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
    // Kleine Unterschiede sind Leisten des Browsers, keine Tastatur
    const open = kb > 80;
    root.style.setProperty('--kb', open ? `${kb}px` : '0px');
    if (open) root.style.setProperty('--vvh', `${Math.round(view.height)}px`);
    else root.style.removeProperty('--vvh');
    root.toggleAttribute('data-kb', open);
  };
  view.addEventListener('resize', apply);
  view.addEventListener('scroll', apply);
  apply();
}
