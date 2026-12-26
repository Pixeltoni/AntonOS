/**
 * Erinnerungen per Push vom Server (Supabase-Funktion `supabase/functions/erinnerungen`).
 * Das iPhone plant Erinnerungen selbst (lib/schedule.ts) – aber nur, was es beim letzten Abgleich
 * schon kannte. Was z. B. über die Claude-Verbindung oder am PC dazukommt, schickt der Server,
 * sofern kein Gerät dieselbe Erinnerung (`tag|at`) schon selbst geplant hat.
 * Ohne Importe, weil Deno die Datei mitlädt. Kennungen und Texte gleich halten mit `plannedNotices`.
 */

export interface PushReminder {
  /** Gleiche Kennung wie in `plannedNotices` */
  tag: string;
  /** Zeitpunkt in ms */
  at: number;
  title: string;
  body: string;
  href: string;
  /** Aufgabe hinter der Erinnerung (Knopf „Erledigt“) */
  taskId?: string;
}

interface TaskLike {
  id: string;
  title: string;
  status: string;
  due: string | null;
  dueTime?: string;
  remind?: boolean;
}

interface EventLike {
  id: string;
  title: string;
  note?: string;
  start: string;
  startTime: string;
  repeat?: unknown;
  remind?: number | null;
  location?: string;
}

/** Schlüssel, mit dem Gerät und Server dieselbe Erinnerung erkennen */
export const reminderKey = (tag: string, at: number): string => `${tag}|${at}`;

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Versatz der Zeitzone (ms) zu einem Zeitpunkt, z. B. +1 h für Europe/Berlin im Winter */
function offset(ms: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(ms / 1000) * 1000;
}

/** Wanduhrzeit `day` `time` in der Zeitzone `zone` als Zeitpunkt (ms); null bei ungültigen Angaben */
export function zonedTime(day: string, time: string, zone: string): number | null {
  const d = DAY.exec(day);
  const t = HHMM.exec(time);
  if (!d || !t) return null;
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  try {
    // zweimal, damit es auch um die Zeitumstellung stimmt
    const first = wall - offset(wall, zone);
    return wall - offset(first, zone);
  } catch {
    return null;
  }
}

/**
 * Erinnerungen, die im Zeitfenster (`now - windowMs`, `now`] fällig sind: Aufgaben mit Erinnerung
 * und einmalige Termine mit Erinnerung. Serientermine plant nur das Gerät.
 */
export function dueReminders(
  data: { tasks?: TaskLike[]; events?: EventLike[] },
  now: number,
  zone: string,
  windowMs: number,
): PushReminder[] {
  const out: PushReminder[] = [];
  for (const task of data.tasks ?? []) {
    if (!task.remind || task.status === 'erledigt' || !task.due || !task.dueTime) continue;
    const at = zonedTime(task.due, task.dueTime, zone);
    if (at === null) continue;
    out.push({ tag: `task-${task.id}`, at, title: `🔔 ${task.title}`, body: `Erinnerung · ${task.dueTime} Uhr`, href: '#/aufgaben', taskId: task.id });
  }
  for (const e of data.events ?? []) {
    if (!e.remind || e.remind < 0 || !e.startTime || e.repeat) continue;
    const start = zonedTime(e.start, e.startTime, zone);
    if (start === null) continue;
    const at = start - e.remind * 60_000;
    const sameDay = zonedDay(at, zone) === e.start;
    const body = `${sameDay ? 'um' : 'morgen um'} ${e.startTime}${e.location ? ` · ${e.location}` : ''}${e.note ? ` · ${e.note}` : ''}`;
    out.push({ tag: `ev-${e.id}`, at, title: e.title, body, href: `#/kalender/${e.start}` });
  }
  return out.filter((r) => r.at > now - windowMs && r.at <= now).sort((a, b) => a.at - b.at);
}

/** Tag (YYYY-MM-DD) eines Zeitpunkts in der Zeitzone (um den Versatz verschoben, darum hier toISOString) */
function zonedDay(ms: number, zone: string): string {
  return new Date(ms + offset(ms, zone)).toISOString().slice(0, 10);
}

/** Nachricht für Apple (APNs): sichtbar, mit Stapel, Knöpfen und Ziel wie die Mitteilungen der App */
export function apnsPayload(r: PushReminder): Record<string, unknown> {
  return {
    aps: {
      alert: { title: r.title, body: r.body },
      sound: 'default',
      'thread-id': r.taskId ? 'aufgaben' : 'kalender',
      ...(r.taskId ? { category: 'daywerk.aufgabe', 'interruption-level': 'time-sensitive' } : {}),
    },
    // gleich aufgebaut wie bei @capacitor/local-notifications, damit „Erledigt“ und Antippen wirken
    cap_extra: { href: r.href, ...(r.taskId ? { task: r.taskId } : {}) },
  };
}
