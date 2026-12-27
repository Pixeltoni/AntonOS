import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/** Ab dieser Strecke (px) entscheidet Wischen */
const DECIDE = 90;

/** Etwas zur Seite wegwischen, um zu entscheiden (Tag planen, Lernkarten): rechts ja, links nein. Gehört auf ein Element mit der Klasse `decide`. */
export function useDecide(choose: (right: boolean) => void, enabled = true) {
  const [dx, setDx] = useState(0);
  const drag = useRef<{ x0: number; id: number } | null>(null);
  const stop = () => {
    drag.current = null;
    setDx(0);
  };
  return {
    dx,
    handlers: {
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        if (!enabled || e.button !== 0) return;
        drag.current = { x0: e.clientX, id: e.pointerId };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
        if (drag.current?.id === e.pointerId) setDx(e.clientX - drag.current.x0);
      },
      onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
        if (drag.current?.id !== e.pointerId) return;
        const far = dx;
        stop();
        if (Math.abs(far) > DECIDE) choose(far > 0);
      },
      onPointerCancel: stop,
    },
  };
}
