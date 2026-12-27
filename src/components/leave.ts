import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Schluss-Animation für alles, was sich öffnet: React nimmt ein geschlossenes Blatt sofort aus der Seite.
 * Darum bleibt für einen Moment eine Kopie ohne Funktion stehen, die nur hinausgleitet (Klasse `leaving` in styles.css).
 */
export function useLeave<T extends HTMLElement>(ms = 320): RefObject<T | null> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (el) leave(el, ms);
    };
  }, [ms]);
  return ref;
}

function leave(el: HTMLElement, ms: number) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const scrolled = [el, ...el.querySelectorAll<HTMLElement>('*')].map((x) => x.scrollTop);
  const copy = el.cloneNode(true) as HTMLElement;
  queueMicrotask(() => {
    // Der Strict Mode räumt zur Probe auf, das Element bleibt dabei stehen
    if (el.isConnected) return;
    for (const x of [copy, ...copy.querySelectorAll<HTMLElement>('[id]')]) x.removeAttribute('id');
    copy.classList.add('leaving');
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    document.body.append(copy);
    [copy, ...copy.querySelectorAll<HTMLElement>('*')].forEach((x, i) => {
      if (scrolled[i]) x.scrollTop = scrolled[i];
    });
    window.setTimeout(() => copy.remove(), ms);
  });
}
