import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

let host: HTMLElement | null = null;

/** Gemeinsamer Platz über der Leiste unten: läuft mehreres zugleich, stapelt es sich */
function floats(): HTMLElement {
  if (!host) {
    host = document.createElement('div');
    host.className = 'floats';
    document.body.append(host);
  }
  return host;
}

/** Was im Hintergrund weiterläuft (Fokus, Routine, Musik): Kapsel aus Glas über der Leiste unten */
export function Float({ children, label }: { children: ReactNode; label: string }) {
  return createPortal(<div className="float" role="status" aria-label={label}>{children}</div>, floats());
}
