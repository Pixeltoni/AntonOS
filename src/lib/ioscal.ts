/**
 * iPhone-Kalender (EventKit) in beide Richtungen:
 *
 * - Übernehmen: Termine aus den gewählten iPhone-Kalendern (iCloud, Google, Exchange, Uni-Abos …)
 *   landen als einzelne Vorkommen in `data.events` (`feedId` `ios:<Kalender>`, Verknüpfung in `ext`).
 *   Wird so ein Termin in Daywerk geändert, weicht er von `ext.hash` ab und geht zurück aufs iPhone.
 *   Gelöscht wird auf dem iPhone nur, was in Daywerk ausdrücklich gelöscht wurde (`settings.iosCal.deleted`) –
 *   nie, weil ein Termin beim Abgleich fehlt.
 * - Spiegeln: eigene Termine (auf Wunsch auch Stundenplan, Prüfungen, Reisen) schreibt Daywerk in den
 *   iPhone-Kalender „Daywerk“. Jeder gespiegelte Termin trägt einen Link `antonos://termin/<Eintrag>?tag=…&h=…`;
 *   nur solche Termine fasst Daywerk dort an. Änderungen daran auf dem iPhone kommen bei einzelnen
 *   eigenen Terminen zurück nach Daywerk, neue Termine im Kalender „Daywerk“ werden eigene Termine.
 *
 * Plugin-Aufrufe und Zeitplan: `components/ioscal.tsx`, Swift: `AntonExtras.swift`.
 */
import type { CalEvent, Data, DateStr, EventColor, ID, IosCalendar, IosCalendarSettings, IosMirrorKind } from '../types';
import { EVENT_COLORS, type CalendarEntry } from './calendar';
import { addDays, daysBetween, parseDate, toDateStr } from './dates';
import { startsOn } from './recurrence';

/** Übernommen werden Termine von so vielen Tagen zurück bis so viele Tage voraus */
export const IMPORT_PAST = 30;
export const IMPORT_FUTURE = 180;
/** Gespiegelt wird ab einer Woche zurück bis ein Jahr voraus */
export const MIRROR_PAST = 7;
export const MIRROR_FUTURE = 365;
export const MIRROR_TITLE = 'Daywerk';
export const MIRROR_SCHEME = 'antonos://termin/';
export const MIRROR_KINDS: { id: IosMirrorKind; label: string }[] = [
  { id: 'termine', label: 'Termine' },
  { id: 'stundenplan', label: 'Stundenplan' },
  { id: 'pruefungen', label: 'Prüfungen' },
  { id: 'reisen', label: 'Reisen' },
];
export const DEFAULT_MIRROR_KINDS: IosMirrorKind[] = ['termine', 'stundenplan', 'pruefungen'];
/** So viele ausgeblendete Termine werden höchstens gemerkt */
const MAX_DELETED = 500;

export const defaultIosCal = (): IosCalendarSettings => ({ enabled: false, calendars: [], mirror: true, mirrorKinds: DEFAULT_MIRROR_KINDS, deleted: [] });

export const feedIdFor = (calendarId: string) => `ios:${calendarId}`;
export const calendarOf = (e: Pick<CalEvent, 'feedId'>) => (e.feedId?.startsWith('ios:') ? e.feedId.slice(4) : null);
export const isIosEvent = (e: Pick<CalEvent, 'feedId' | 'ext'>) => !!e.ext || !!calendarOf(e);
export const linkKey = (id: string, occ: string) => `${id}|${occ}`;

/** Kalender, wie ihn das Plugin meldet */
export interface NativeCalendar {
  id: string;
  title: string;
  color: string;
  source: string;
  writable: boolean;
  /** local, caldav, exchange, subscription, birthday */
  type: string;
}

/** Termin bzw. Vorkommen, wie ihn das Plugin meldet (Zeiten als Ortszeit „YYYY-MM-DDTHH:MM“) */
export interface NativeEvent {
  id: string;
  calendarId: string;
  title: string;
  notes: string;
  location: string;
  url: string;
  allDay: boolean;
  start: string;
  end: string;
  /** Teil einer Serie */
  recurring: boolean;
  /** Ursprünglicher Beginn des Vorkommens */
  occurrence: string;
}

/** Inhalt eines Termins fürs iPhone; ohne `url` bleibt der vorhandene Link unverändert */
export interface NativePayload {
  title: string;
  notes: string;
  location: string;
  allDay: boolean;
  start: string;
  end: string;
  url?: string;
}

export type CalendarOp =
  | ({ op: 'save'; id?: string; occurrence?: string; calendarId?: string } & NativePayload)
  | { op: 'delete'; id: string; occurrence?: string };

export interface OpResult {
  ok: boolean;
  id?: string;
  error?: string;
  missing?: boolean;
}

/** Die Felder eines Termins, die mit dem iPhone abgeglichen werden */
export type EventFields = Pick<CalEvent, 'title' | 'note' | 'location' | 'start' | 'end' | 'startTime' | 'endTime'>;

/** Kurze Prüfsumme (FNV-1a) */
export function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function eventHash(e: EventFields): string {
  const end = e.end && e.end > e.start ? e.end : null;
  return hashText(JSON.stringify([e.title.trim(), e.note.trim(), (e.location ?? '').trim(), e.start, end, e.startTime, e.endTime]));
}

/** Nächste Farbe aus der Daywerk-Palette zu einer iPhone-Kalenderfarbe */
export function nearestColor(hex: string): EventColor {
  const rgb = (h: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
    const n = m ? parseInt(m[1], 16) : 0x888888;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [r, g, b] = rgb(hex);
  let best: EventColor = 'blau';
  let dist = Infinity;
  for (const [key, { hex: h }] of Object.entries(EVENT_COLORS) as [EventColor, { hex: string }][]) {
    const [r2, g2, b2] = rgb(h);
    const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
    if (d < dist) {
      dist = d;
      best = key;
    }
  }
  return best;
}

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (day: DateStr, time: string) => `${day}T${time}`;

/** „YYYY-MM-DDTHH:MM“ + Minuten */
export function addMinutes(at: string, minutes: number): string {
  const [day, time] = at.split('T');
  const [h, m] = time.split(':').map(Number);
  const d = parseDate(day);
  d.setHours(h, m + minutes, 0, 0);
  return `${toDateStr(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** iPhone-Zeiten → Felder eines Daywerk-Termins */
export function fieldsFromNative(n: Pick<NativeEvent, 'title' | 'notes' | 'location' | 'allDay' | 'start' | 'end'>): EventFields {
  const start = n.start.slice(0, 10);
  const startTime = n.start.slice(11, 16);
  let last = (n.end || n.start).slice(0, 10);
  let endTime = (n.end || n.start).slice(11, 16);
  if (last < start) last = start;
  if (n.allDay) {
    // Manche Kalender enden ganztägig um 0:00 des Folgetags
    if (endTime === '00:00' && last > start) last = addDays(last, -1);
    return { title: n.title.trim() || 'Termin', note: n.notes.trim(), location: n.location.trim(), start, end: last > start ? last : null, startTime: '', endTime: '' };
  }
  if (last === start && endTime <= startTime) endTime = '';
  return { title: n.title.trim() || 'Termin', note: n.notes.trim(), location: n.location.trim(), start, end: last > start ? last : null, startTime, endTime };
}

/** Daywerk-Termin → iPhone-Termin (ohne Endzeit: eine Stunde) */
export function toNative(e: EventFields, url?: string): NativePayload {
  const last = e.end && e.end > e.start ? e.end : e.start;
  const base = { title: e.title.trim() || 'Termin', notes: e.note.trim(), location: (e.location ?? '').trim(), ...(url === undefined ? {} : { url }) };
  if (!e.startTime) return { ...base, allDay: true, start: stamp(e.start, '00:00'), end: stamp(last, '23:59') };
  const start = stamp(e.start, e.startTime);
  let end = e.endTime ? stamp(last, e.endTime) : addMinutes(start, 60);
  // „22:00 bis 02:00“ an einem Tag endet am Folgetag
  if (end <= start) end = e.endTime ? stamp(addDays(e.start, 1), e.endTime) : addMinutes(start, 60);
  return { ...base, allDay: false, start, end };
}

/** Prüfsumme eines iPhone-Termins, so wie Daywerk ihn sehen würde */
export const nativeHash = (n: Pick<NativeEvent, 'title' | 'notes' | 'location' | 'allDay' | 'start' | 'end'>) => eventHash(fieldsFromNative(n));

/** Übernommener Termin aus einem iPhone-Termin */
export function fromNative(n: NativeEvent, color: EventColor): Omit<CalEvent, 'id'> {
  const fields = fieldsFromNative(n);
  return {
    ...fields,
    priority: 'mittel',
    color,
    repeat: null,
    remind: null,
    feedId: feedIdFor(n.calendarId),
    ext: { id: n.id, occ: n.recurring ? n.occurrence : '', hash: eventHash(fields) },
  };
}

/* ---------- Kalenderliste ---------- */

/** Gemerkte Kalender mit der Liste vom iPhone abgleichen: Namen aktualisieren, neue dazu (Geburtstage aus) */
export function mergeCalendars(saved: IosCalendar[], live: NativeCalendar[], mirrorId?: string): IosCalendar[] {
  const out = saved.map((c) => {
    const n = live.find((l) => l.id === c.id);
    return n ? { ...c, name: n.title, source: n.source, writable: n.writable } : c;
  });
  for (const n of live) {
    if (n.id === mirrorId || out.some((c) => c.id === n.id)) continue;
    out.push({ id: n.id, name: n.title, color: nearestColor(n.color), source: n.source, writable: n.writable, on: n.type !== 'birthday' });
  }
  return JSON.stringify(out) === JSON.stringify(saved) ? saved : out;
}

/* ---------- Spiegeln ---------- */

export const mirrorUrl = (ref: string, day: DateStr, hash: string) => `${MIRROR_SCHEME}${encodeURIComponent(ref)}?tag=${day}&h=${hash}`;

export function parseMirrorUrl(url: string): { ref: string; day: DateStr; hash: string } | null {
  if (!url.startsWith(MIRROR_SCHEME)) return null;
  const [path, query = ''] = url.slice(MIRROR_SCHEME.length).split('?');
  const params = new URLSearchParams(query);
  const day = params.get('tag') ?? '';
  if (!path || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  try {
    return { ref: decodeURIComponent(path), day, hash: params.get('h') ?? '' };
  } catch {
    return null;
  }
}

/** Ein Vorkommen, das im Kalender „Daywerk“ stehen soll */
export interface MirrorItem {
  /** `<Eintrag>|<Tag>` */
  key: string;
  ref: string;
  day: DateStr;
  payload: NativePayload;
  hash: string;
  /** Eigener Termin ohne Wiederholung: Änderungen auf dem iPhone kommen zurück */
  eventId?: ID;
}

const KIND_OF: Partial<Record<CalendarEntry['kind'], IosMirrorKind>> = { event: 'termine', lecture: 'stundenplan', exam: 'pruefungen', trip: 'reisen' };

/** Alle Vorkommen der gewählten Arten im Zeitraum; Serien werden zu einzelnen Terminen */
export function mirrorItems(entries: CalendarEntry[], kinds: IosMirrorKind[], ownEventIds: Set<ID>, from: DateStr, to: DateStr): MirrorItem[] {
  const out: MirrorItem[] = [];
  for (const e of entries) {
    const kind = KIND_OF[e.kind];
    if (!kind || !kinds.includes(kind)) continue;
    if (e.kind === 'event' && (!e.eventId || !ownEventIds.has(e.eventId))) continue;
    const span = Math.max(0, daysBetween(e.start, e.end));
    const days: DateStr[] = [];
    if (e.recur) {
      let d = e.start > addDays(from, -span) ? e.start : addDays(from, -span);
      for (let i = 0; d <= to && i < 800; i++, d = addDays(d, 1)) if (startsOn(e.recur, e.start, d)) days.push(d);
    } else if (e.end >= from && e.start <= to) days.push(e.start);
    for (const day of days) {
      const fields: EventFields = {
        title: e.label,
        note: e.note ?? '',
        location: e.location ?? '',
        start: day,
        end: span ? addDays(day, span) : null,
        startTime: e.time,
        endTime: e.time ? e.endTime : '',
      };
      const payload = toNative(fields);
      const hash = nativeHash(payload);
      out.push({
        key: linkKey(e.key, day),
        ref: e.key,
        day,
        payload: { ...payload, url: mirrorUrl(e.key, day, hash) },
        hash,
        eventId: e.kind === 'event' && !e.recur ? e.eventId : undefined,
      });
    }
  }
  return out;
}

/* ---------- Abgleich ---------- */

/** Was nach dem Abgleich mit dem Ergebnis einer Änderung auf dem iPhone passiert */
export type OpMeta =
  | { kind: 'push'; eventId: ID; hash: string }
  | { kind: 'delete'; key: string }
  /** Im Kalender „Daywerk“ auf dem iPhone angelegt: der eigene Termin kommt nur dazu, wenn der Link gespeichert ist */
  | { kind: 'adopt'; eventId: ID }
  | { kind: 'mirror' };

export interface SyncPlan {
  ops: CalendarOp[];
  meta: OpMeta[];
  /** Neue übernommene bzw. auf dem iPhone angelegte eigene Termine */
  add: CalEvent[];
  /** Auf dem iPhone geänderte Termine; nur anwenden, wenn der Termin in Daywerk noch `expect` entspricht */
  replace: { id: ID; patch: Partial<CalEvent>; expect: string }[];
  /** Nicht mehr vorhandene übernommene Termine */
  drop: ID[];
  /** Gelöschte Termine, die auf dem iPhone nicht mehr auftauchen: vergessen */
  forget: string[];
}

export interface SyncInput {
  events: CalEvent[];
  settings: IosCalendarSettings;
  /** Termine aus den übernommenen Kalendern */
  imported: NativeEvent[];
  /** Termine im Kalender „Daywerk“ (leer, wenn nicht gespiegelt wird) */
  mirrored: NativeEvent[];
  /** Soll-Stand im Kalender „Daywerk“ */
  mirror: MirrorItem[];
  newId: () => ID;
}

export function planSync({ events, settings, imported, mirrored, mirror, newId }: SyncInput): SyncPlan {
  const plan: SyncPlan = { ops: [], meta: [], add: [], replace: [], drop: [], forget: [] };
  const op = (o: CalendarOp, m: OpMeta) => {
    plan.ops.push(o);
    plan.meta.push(m);
  };
  const calendars = new Map(settings.calendars.map((c) => [c.id, c]));
  const tomb = new Set(settings.deleted ?? []);
  const local = new Map<string, CalEvent>();
  for (const e of events) {
    if (!e.ext) continue;
    const key = linkKey(e.ext.id, e.ext.occ);
    if (local.has(key)) plan.drop.push(e.id);
    else local.set(key, e);
  }

  // 1. Übernehmen
  const seen = new Set<string>();
  for (const n of imported) {
    const cal = calendars.get(n.calendarId);
    if (!cal?.on || n.calendarId === settings.mirrorId || n.url.startsWith(MIRROR_SCHEME)) continue;
    const occ = n.recurring ? n.occurrence : '';
    const key = linkKey(n.id, occ);
    if (seen.has(key)) continue;
    seen.add(key);
    const have = local.get(key);
    if (tomb.has(key)) {
      // Schreibgeschützte Kalender: bleibt nur ausgeblendet
      if (cal.writable) op({ op: 'delete', id: n.id, occurrence: occ || undefined }, { kind: 'delete', key });
      if (have) plan.drop.push(have.id);
      continue;
    }
    const draft = fromNative(n, cal.color);
    if (!have) {
      plan.add.push({ ...draft, id: newId() });
      continue;
    }
    const localHash = eventHash(have);
    const remoteHash = draft.ext!.hash;
    const moved = have.feedId !== draft.feedId;
    if (localHash !== have.ext!.hash && cal.writable) {
      // In Daywerk geändert: Daywerk gewinnt
      op({ op: 'save', id: n.id, occurrence: occ || undefined, ...toNative(have) }, { kind: 'push', eventId: have.id, hash: localHash });
      if (moved) plan.replace.push({ id: have.id, patch: { feedId: draft.feedId }, expect: localHash });
    } else if (remoteHash !== have.ext!.hash || localHash !== have.ext!.hash || moved) {
      const fields: EventFields = { title: draft.title, note: draft.note, location: draft.location, start: draft.start, end: draft.end, startTime: draft.startTime, endTime: draft.endTime };
      plan.replace.push({ id: have.id, patch: { ...fields, feedId: draft.feedId, ...(moved ? { color: cal.color } : {}), ext: draft.ext }, expect: localHash });
    }
  }
  for (const [key, e] of local) if (!seen.has(key)) plan.drop.push(e.id);

  // Auf dem iPhone schon weg (oder außerhalb des Zeitraums): nicht länger merken
  for (const key of tomb) if (!seen.has(key)) plan.forget.push(key);

  // 2. Spiegeln (ausgeschaltet: die Kopien im Kalender „Daywerk“ verschwinden)
  if (settings.mirrorId) {
    const on = settings.mirror;
    const wanted = new Map(on ? mirror.map((m) => [m.key, m]) : []);
    const own = new Map(events.filter((e) => !isIosEvent(e) && !e.feedId).map((e) => [e.id, e]));
    const done = new Set<string>();
    for (const n of mirrored) {
      const link = parseMirrorUrl(n.url);
      if (!link) {
        // Auf dem iPhone im Kalender „Daywerk“ angelegt → eigener Termin in Daywerk
        if (!on || n.recurring) continue;
        const fields = fieldsFromNative(n);
        const id = newId();
        plan.add.push({ ...fields, id, priority: 'mittel', color: null, repeat: null, remind: null });
        const payload = toNative(fields);
        const hash = nativeHash(payload);
        const ref = `ev-${id}`;
        done.add(linkKey(ref, fields.start));
        op({ op: 'save', id: n.id, ...payload, url: mirrorUrl(ref, fields.start, hash) }, { kind: 'adopt', eventId: id });
        continue;
      }
      const key = linkKey(link.ref, link.day);
      const item = wanted.get(key);
      if (!item || done.has(key)) {
        op({ op: 'delete', id: n.id }, { kind: 'mirror' });
        continue;
      }
      done.add(key);
      const onPhone = nativeHash(n);
      if (onPhone === link.hash) {
        if (item.hash !== link.hash) op({ op: 'save', id: n.id, ...item.payload }, { kind: 'mirror' });
        continue;
      }
      // Auf dem iPhone geändert
      const mine = item.eventId ? own.get(item.eventId) : undefined;
      if (mine && item.hash === link.hash) {
        const fields = fieldsFromNative(n);
        plan.replace.push({ id: mine.id, patch: fields, expect: eventHash(mine) });
        const payload = toNative(fields);
        const hash = nativeHash(payload);
        op({ op: 'save', id: n.id, ...payload, url: mirrorUrl(item.ref, fields.start, hash) }, { kind: 'mirror' });
        // Neuer Tag → neuer Schlüssel; der alte gilt als erledigt
        done.add(linkKey(item.ref, fields.start));
      } else op({ op: 'save', id: n.id, ...item.payload }, { kind: 'mirror' });
    }
    if (on) for (const item of mirror) if (!done.has(item.key)) op({ op: 'save', calendarId: settings.mirrorId, ...item.payload }, { kind: 'mirror' });
  }
  return plan;
}

/** Wendet den Plan auf den neuesten Stand an (in der Zwischenzeit geänderte Termine bleiben, wie sie sind) */
export function applySync(d: Data, plan: SyncPlan, results: OpResult[]): Data {
  const ios = d.settings.iosCal;
  if (!ios) return d;
  const pushed = new Map<ID, string>();
  const gone = new Set(plan.forget);
  const failedAdopt = new Set<ID>();
  plan.meta.forEach((m, i) => {
    const r = results[i];
    if (m.kind === 'push' && r?.ok) pushed.set(m.eventId, m.hash);
    if (m.kind === 'delete' && (r?.ok || r?.missing)) gone.add(m.key);
    if (m.kind === 'adopt' && !r?.ok) failedAdopt.add(m.eventId);
  });
  const drop = new Set(plan.drop);
  const replace = new Map(plan.replace.map((r) => [r.id, r]));
  let changed = false;
  const events: CalEvent[] = [];
  for (const e of d.events) {
    if (drop.has(e.id)) {
      changed = true;
      continue;
    }
    let next = e;
    const r = replace.get(e.id);
    if (r && eventHash(e) === r.expect) next = { ...next, ...r.patch };
    const hash = pushed.get(e.id);
    if (hash && next.ext && eventHash(next) === hash) next = { ...next, ext: { ...next.ext, hash } };
    if (next !== e) changed = true;
    events.push(next);
  }
  const keys = new Set(events.filter((e) => e.ext).map((e) => linkKey(e.ext!.id, e.ext!.occ)));
  const ids = new Set(events.map((e) => e.id));
  for (const a of plan.add) {
    if (ids.has(a.id) || failedAdopt.has(a.id) || (a.ext && keys.has(linkKey(a.ext.id, a.ext.occ)))) continue;
    events.push(a);
    changed = true;
  }
  // Gelöschte Termine: auf dem iPhone erledigte vergessen, ausgeblendete und neu dazugekommene behalten
  const before = ios.deleted ?? [];
  const nextDeleted = before.filter((k) => !gone.has(k));
  const deletedChanged = nextDeleted.length !== before.length;
  if (!changed && !deletedChanged) return d;
  return {
    ...d,
    events: changed ? events : d.events,
    settings: deletedChanged ? { ...d.settings, iosCal: { ...ios, deleted: nextDeleted } } : d.settings,
  };
}

/** Termin in Daywerk löschen; bei iPhone-Terminen merken, damit er dort auch verschwindet bzw. ausgeblendet bleibt */
export function deleteEvent(d: Data, id: ID): Data {
  const e = d.events.find((x) => x.id === id);
  const events = d.events.filter((x) => x.id !== id);
  if (!e?.ext || !d.settings.iosCal) return { ...d, events };
  const key = linkKey(e.ext.id, e.ext.occ);
  const deleted = [...(d.settings.iosCal.deleted ?? []).filter((k) => k !== key), key].slice(-MAX_DELETED);
  return { ...d, events, settings: { ...d.settings, iosCal: { ...d.settings.iosCal, deleted } } };
}

/** Kopie eines Termins als eigener Termin (ohne Verknüpfung mit Abo oder iPhone) */
export function ownCopy<T extends Partial<CalEvent>>(e: T): T {
  const copy = { ...e };
  delete copy.feedId;
  delete copy.ext;
  return copy;
}

/** Zeiträume für den Abgleich */
export function windows(now: Date) {
  const day = toDateStr(now);
  return {
    importFrom: addDays(day, -IMPORT_PAST),
    importTo: addDays(day, IMPORT_FUTURE),
    mirrorFrom: addDays(day, -MIRROR_PAST),
    mirrorTo: addDays(day, MIRROR_FUTURE),
  };
}
