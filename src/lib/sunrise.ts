/**
 * Lichtwecker: Vor dem Wecker fahren die Govee-Lampen wie ein Sonnenaufgang hoch
 * (Dunkelrot → Orange → Warmweiß), auf Wunsch abends vor der Schlafenszeit warm gedimmt.
 *
 * Das iPhone darf im Hintergrund nicht minütlich Befehle schicken. Deshalb rechnet die App hier
 * einen Plan für die nächsten Tage aus und legt ihn in Supabase ab (`licht_konto.plan`);
 * dort schickt `licht_tick()` jede Minute die fälligen Befehle an Govee (pg_cron + pg_net).
 * Laden und Hochladen: `components/sunrise.tsx`.
 */
import type { Alarm, LightGroup, SunriseSettings } from '../types';
import { bedtimeFor, nextRings } from './alarm';
import { toDateStr } from './dates';
import { controlBody, groupKey, groupMembers, type LightCommand, type LightDevice } from './govee';

export const SUNRISE_MINUTES = [10, 20, 30];
/** So viele Tage im Voraus wird geplant (danach frischt die App den Plan auf) */
export const SUNRISE_DAYS = 7;
/** Abstand zwischen zwei Schritten des Sonnenaufgangs in Minuten */
export const STEP_MINUTES = 2;
/** Abendlicht: so viele Minuten vor der Schlafenszeit */
export const EVENING_LEAD = 30;
export const EVENING_BRIGHTNESS = 30;
/** Weißton am Ende des Sonnenaufgangs bzw. für das Abendlicht */
export const SUNRISE_KELVIN = 2700;
export const EVENING_KELVIN = 2200;

export const defaultSunrise = (): SunriseSettings => ({ enabled: false, minutes: 20, targets: [], evening: false });

/** Ein Befehl, wie ihn Govee unter `device/control` als `payload` erwartet */
export interface PlanBody {
  sku: string;
  device: string;
  capability: { type: string; instance: string; value: unknown };
}

export interface PlanStep {
  /** Zeitpunkt (ms) */
  at: number;
  body: PlanBody;
}

type Rgb = [number, number, number];
const STOPS: [number, Rgb][] = [
  [0, [255, 24, 0]],
  [0.35, [255, 80, 0]],
  [0.7, [255, 140, 40]],
  [1, [255, 196, 120]],
];

const hex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Farbe des Sonnenaufgangs beim Anteil `t` (0 = Beginn, 1 = Weckzeit) */
export function sunriseColor(t: number): string {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i];
    const [t0, c0] = STOPS[i - 1];
    if (x <= t1) {
      const f = (x - t0) / (t1 - t0);
      return hex([0, 1, 2].map((k) => c0[k] + (c1[k] - c0[k]) * f) as Rgb);
    }
  }
  return hex(STOPS[STOPS.length - 1][1]);
}

/** Helligkeit in Prozent: beginnt kaum sichtbar und steigt zum Ende hin schneller */
export function sunriseBrightness(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return Math.max(1, Math.round(1 + 99 * x ** 1.8));
}

/** Lampen hinter den gewählten Zielen: eigene Gruppen aufgelöst, jede Lampe nur einmal, nur schaltbare */
export function sunriseLamps(targets: string[], devices: LightDevice[], groups: LightGroup[] = []): LightDevice[] {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const out = new Map<string, LightDevice>();
  for (const t of targets) {
    const group = groups.find((g) => groupKey(g.id) === t);
    const list = group ? groupMembers(group, devices) : byId.has(t) ? [byId.get(t)!] : [];
    for (const d of list) if (d.power) out.set(d.id, d);
  }
  return [...out.values()];
}

/** Weckmorgen der nächsten Tage: je Tag der früheste Wecker, der den Lichtwecker nutzt */
export function sunriseRings(alarms: Alarm[], now: Date, days = SUNRISE_DAYS): Date[] {
  const limit = now.getTime() + days * 86_400_000;
  const firstPerDay = new Map<string, Date>();
  for (const a of alarms) {
    if (a.sunrise === false) continue;
    for (const ring of nextRings(a, now, days + 1)) {
      if (ring.getTime() > limit) break;
      const key = toDateStr(ring);
      const known = firstPerDay.get(key);
      if (!known || ring < known) firstPerDay.set(key, ring);
    }
  }
  return [...firstPerDay.values()].sort((a, b) => a.getTime() - b.getTime());
}

/** Beginn des nächsten Sonnenaufgangs (läuft er gerade, dessen Beginn), oder null */
export function nextSunrise(alarms: Alarm[], sunrise: SunriseSettings | undefined, now: Date): { start: Date; ring: Date } | null {
  if (!sunrise?.enabled) return null;
  const lead = sunrise.minutes * 60_000;
  const ring = sunriseRings(alarms, new Date(now.getTime() - lead)).find((r) => r.getTime() > now.getTime());
  return ring ? { start: new Date(ring.getTime() - lead), ring } : null;
}

const body = (d: LightDevice, cmd: LightCommand): PlanBody | null => {
  const b = controlBody(d, cmd, '');
  return b ? (b.payload as PlanBody) : null;
};

/** Befehle für eine Lampe beim Anteil `t` des Sonnenaufgangs */
export function sunriseCommands(d: LightDevice, t: number, first: boolean): PlanBody[] {
  const cmds: LightCommand[] = [];
  if (first) cmds.push({ kind: 'power', on: true });
  if (t >= 1 && d.colorTemp) cmds.push({ kind: 'colorTemp', kelvin: SUNRISE_KELVIN });
  else if (d.color) cmds.push({ kind: 'color', hex: sunriseColor(t) });
  if (d.brightness) cmds.push({ kind: 'brightness', value: sunriseBrightness(t) });
  return cmds.map((c) => body(d, c)).filter((b): b is PlanBody => !!b);
}

/** Befehle fürs Abendlicht: warm und gedimmt */
export function eveningCommands(d: LightDevice): PlanBody[] {
  const cmds: LightCommand[] = [];
  if (d.colorTemp) cmds.push({ kind: 'colorTemp', kelvin: EVENING_KELVIN });
  else if (d.color) cmds.push({ kind: 'color', hex: '#ff8a3d' });
  if (d.brightness) cmds.push({ kind: 'brightness', value: EVENING_BRIGHTNESS });
  else cmds.push({ kind: 'power', on: true });
  return cmds.map((c) => body(d, c)).filter((b): b is PlanBody => !!b);
}

/**
 * Der ganze Plan: für jeden Weckmorgen alle STEP_MINUTES Minuten ein Schritt, vom Beginn bis zur Weckzeit,
 * plus (wenn gewünscht) Abendlicht vor der Schlafenszeit. Nur Schritte nach `now`, sortiert.
 */
export function sunrisePlan(
  alarms: Alarm[],
  sunrise: SunriseSettings | undefined,
  devices: LightDevice[],
  groups: LightGroup[],
  sleepGoal: number | null,
  now: Date,
  days = SUNRISE_DAYS,
): PlanStep[] {
  if (!sunrise?.enabled) return [];
  const lamps = sunriseLamps(sunrise.targets, devices, groups);
  if (!lamps.length) return [];
  const minutes = Math.max(STEP_MINUTES, sunrise.minutes);
  const steps = Math.round(minutes / STEP_MINUTES);
  const out: PlanStep[] = [];
  const nowMs = now.getTime();
  for (const ring of sunriseRings(alarms, now, days)) {
    const start = ring.getTime() - minutes * 60_000;
    for (let k = 0; k <= steps; k++) {
      const at = start + k * STEP_MINUTES * 60_000;
      if (at <= nowMs) continue;
      for (const d of lamps) for (const b of sunriseCommands(d, k / steps, k === 0)) out.push({ at, body: b });
    }
    if (sunrise.evening && sleepGoal) {
      const at = bedtimeFor(ring, sleepGoal).getTime() - EVENING_LEAD * 60_000;
      if (at > nowMs) for (const d of lamps) for (const b of eveningCommands(d)) out.push({ at, body: b });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Kurze Vorschau zum Ausprobieren: wenige Schritte, je Schritt die Befehle pro Lampe */
export function previewSteps(count = 4): number[] {
  return Array.from({ length: count }, (_, i) => i / (count - 1));
}

/** Alles, wovon der Plan abhängt – ändert sich das, muss neu hochgeladen werden */
export function planInputs(alarms: Alarm[], sunrise: SunriseSettings | undefined, lamps: LightDevice[], sleepGoal: number | null, key: string): string {
  return JSON.stringify({
    s: sunrise ?? null,
    a: alarms.map((a) => [a.id, a.time, a.days, a.enabled, a.date, a.skip, a.pausedUntil, a.sunrise]),
    l: lamps.map((d) => [d.id, d.sku, !!d.brightness, d.color, !!d.colorTemp]),
    g: sunrise?.evening ? sleepGoal : null,
    k: key.trim(),
  });
}
