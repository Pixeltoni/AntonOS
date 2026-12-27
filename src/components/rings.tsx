import { useEffect, useRef, type ReactNode } from 'react';
import { Check, Dumbbell, GraduationCap, Repeat, Timer } from 'lucide-react';
import { success } from '../lib/haptics';
import { useStore } from '../store';
import type { DateStr, RingSource, WidgetVariant } from '../types';
import { today } from '../lib/dates';
import { defaultRingGoals, openRings, ringDay, weekOf, type RingDay } from '../lib/rings';
import { useToast } from './toast';
import { notify } from '../lib/notify';
import { Sym } from './icons';
import { Ring } from './ui';

export function useRingDay(date: DateStr = today()): RingDay {
  const { data } = useStore();
  return ringDay(data, data.settings.rings ?? defaultRingGoals(), date);
}

const ICONS: Partial<Record<RingSource, ReactNode>> = { learn: <GraduationCap />, focus: <Timer />, move: <Dumbbell />, tasks: <Check />, habits: <Repeat /> };

/** Symbol im Ring: je Quelle eins, bei einer einzelnen Gewohnheit ihr eigenes */
export function useRingIcon(): (source: RingSource) => ReactNode {
  const { data } = useStore();
  return (source) => ICONS[source] ?? <Sym emoji={data.habits.find((h) => source === `habit:${h.id}`)?.icon ?? '⭐'} size={22} />;
}

/** Ein Tag als ein Ring: wie weit alle zusammen sind, voll erst, wenn alle geschlossen sind */
export function DayRing({ day, size }: { day: RingDay; size: number }) {
  const mean = day.rings.length ? day.rings.reduce((sum, r) => sum + Math.min(1, r.share), 0) / day.rings.length : 0;
  return <Ring share={day.closed ? 1 : Math.min(0.97, mean)} size={size} />;
}

/** Die Ringe von heute nebeneinander, mit Namen und Stand */
export function RingsRow({ day, size }: { day: RingDay; size?: number }) {
  const icon = useRingIcon();
  return (
    <div className="rings" role="list" aria-label="Ringe von heute">
      {day.rings.map((r) => (
        <div key={r.slot} role="listitem">
          <Ring share={r.share} icon={icon(r.source)} size={size} />
          <b>{r.label}</b>
          <small>{r.text}</small>
        </div>
      ))}
    </div>
  );
}

/** Montag bis Sonntag der Woche von `date`, je Tag ein kleiner Kreis */
export function WeekStrip({ date = today() }: { date?: DateStr }) {
  const { data } = useStore();
  const goals = data.settings.rings ?? defaultRingGoals();
  const t = today();
  return (
    <div className="week-dots" aria-label="Ringe der Woche">
      {weekOf(date).map((d) => {
        const day = ringDay(data, goals, d);
        return (
          <span key={d} className={d === t ? 'now' : ''} title={day.closed && d <= t ? 'Alle Ringe geschlossen' : undefined}>
            {d > t ? <Ring share={0} size={32} /> : <DayRing day={day} size={32} />}
            {new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')}
          </span>
        );
      })}
    </div>
  );
}

/** Dashboard- und Homescreen-Widget */
export function RingsWidget({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const day = useRingDay();
  return (
    <>
      <RingsRow day={day} size={variant === 'kompakt' ? 52 : undefined} />
      {variant === 'detail' && <WeekStrip />}
    </>
  );
}

const REMINDED_KEY = 'antonos:ring-reminder';

/**
 * Erinnert am Abend, wenn ein Ring noch offen ist – als System-Mitteilung, falls erlaubt,
 * sonst als Hinweis in der App. Funktioniert, solange Daywerk geöffnet ist.
 */
export function useRingReminder() {
  const { data } = useStore();
  const { show } = useToast();
  const goals = data.settings.rings ?? defaultRingGoals();

  // Spürbar, sobald heute ein Ring zugeht
  const closed = ringDay(data, goals, today()).rings.filter((r) => r.share >= 1).length;
  const lastClosed = useRef(closed);
  useEffect(() => {
    if (closed > lastClosed.current) success();
    lastClosed.current = closed;
  }, [closed]);

  useEffect(() => {
    if (!goals.reminder) return;
    const check = () => {
      const t = today();
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      if (hhmm < goals.reminderTime) return;
      try {
        if (localStorage.getItem(REMINDED_KEY) === t) return;
        localStorage.setItem(REMINDED_KEY, t);
      } catch {
        return;
      }
      const open = openRings(ringDay(data, goals, t));
      if (open.length === 0) return;
      const text = `Noch offen: ${open.join(', ')}`;
      notify('Daywerk – schließ deine Ringe', text, 'ringe').then((ok) => {
        if (!ok) show(text, { label: 'Ansehen', run: () => (location.hash = '#/gewohnheiten') }, 10000);
      });
    };
    check();
    const id = setInterval(check, 60_000);
    return () => clearInterval(id);
  }, [data, goals, show]);
}
