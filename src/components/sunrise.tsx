import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { supabase } from '../lib/cloud';
import { planInputs, sunriseLamps, sunrisePlan } from '../lib/sunrise';
import type { Alarm, LightSettings } from '../types';
import { readCache } from './lights';
import { useSync } from './sync';

/**
 * Lichtwecker: legt den Plan aus `lib/sunrise.ts` in Supabase ab (`licht_plan_setzen`),
 * damit die Lampen auch bei gesperrtem iPhone hochfahren. Läuft auf jedem angemeldeten Gerät,
 * das die Lampen kennt; Geräte ohne bekannte Lampen fassen den Plan nicht an.
 */

const STATE_KEY = 'antonos:lichtwecker';
const EVENT = 'antonos:lichtwecker';
/** Plan spätestens nach so langer Zeit verlängern */
const REFRESH = 12 * 3_600_000;
/** Markiert „Lichtwecker ist aus und der Plan in der Cloud gelöscht“ */
const OFF = 'aus';

export interface SunriseUpload {
  /** planInputs des hochgeladenen Plans, OFF oder leer (noch nie) */
  inputs: string;
  userId: string;
  /** Zeitpunkt des letzten Hochladens (ms) */
  at: number;
  /** Anzahl geplanter Befehle */
  count: number;
  error: string;
}

const EMPTY: SunriseUpload = { inputs: '', userId: '', at: 0, count: 0, error: '' };

function readUpload(): SunriseUpload {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(STATE_KEY) || 'null') as Partial<SunriseUpload> | null) };
  } catch {
    return EMPTY;
  }
}

function writeUpload(s: SunriseUpload) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
  } catch {
    // dann wird beim nächsten Mal erneut hochgeladen
  }
  window.dispatchEvent(new Event(EVENT));
}

function message(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/Failed to fetch|NetworkError|Load failed/i.test(text)) return 'Keine Verbindung – der Plan wird hochgeladen, sobald du wieder online bist.';
  if (/licht_plan_setzen|schema cache|does not exist/i.test(text)) return 'Der Lichtwecker ist in der Cloud noch nicht eingerichtet.';
  return text || 'Der Plan ließ sich nicht hochladen.';
}

let running = false;

async function upload(userId: string, alarms: Alarm[], lights: LightSettings | undefined, sleepGoal: number | null, force = false) {
  if (running) return;
  const prev = readUpload();
  const sunrise = lights?.sunrise;
  const key = lights?.key ?? '';
  running = true;
  try {
    if (!sunrise?.enabled || !key) {
      if (prev.userId === userId && prev.inputs === OFF && !prev.error) return;
      const { error } = await supabase.rpc('licht_plan_setzen', { schluessel: null, schritte: [] });
      if (error) throw error;
      writeUpload({ inputs: OFF, userId, at: Date.now(), count: 0, error: '' });
      return;
    }
    const devices = readCache().devices;
    const lamps = sunriseLamps(sunrise.targets, devices, lights?.groups);
    // Lampen auf diesem Gerät (noch) unbekannt: den Plan eines anderen Geräts stehen lassen
    if (!lamps.length && devices.length === 0) return;
    const inputs = planInputs(alarms, sunrise, lamps, sleepGoal, key);
    if (!force && prev.userId === userId && prev.inputs === inputs && !prev.error && Date.now() - prev.at < REFRESH) return;
    const plan = sunrisePlan(alarms, sunrise, devices, lights?.groups ?? [], sleepGoal, new Date());
    const schritte = plan.map((s) => ({ at: new Date(s.at).toISOString(), body: s.body }));
    const { data, error } = await supabase.rpc('licht_plan_setzen', { schluessel: schritte.length ? key.trim() : null, schritte });
    if (error) throw error;
    writeUpload({ inputs, userId, at: Date.now(), count: typeof data === 'number' ? data : schritte.length, error: '' });
  } catch (e) {
    writeUpload({ ...prev, userId, error: message(e) });
  } finally {
    running = false;
  }
}

/** Hält den Plan in der Cloud aktuell (in der Shell eingehängt) */
export function useSunriseSync() {
  const { data } = useStore();
  const { user } = useSync();
  const lights = data.settings.lights;
  const sleepGoal = data.settings.sleep?.goal ?? null;
  const [tick, setTick] = useState(0);

  // Regelmäßig verlängern und nach dem Zurückkehren in die App prüfen
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    const visible = () => document.visibilityState === 'visible' && bump();
    const timer = setInterval(bump, 30 * 60_000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', bump);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', bump);
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => void upload(user.id, data.alarms, lights, sleepGoal), 2500);
    return () => clearTimeout(timer);
  }, [user, data.alarms, lights, sleepGoal, tick]);
}

/** Stand des Hochladens für die Licht-Seite, plus „jetzt hochladen“ */
export function useSunriseUpload() {
  const { data } = useStore();
  const { user } = useSync();
  const [state, setState] = useState(readUpload);
  useEffect(() => {
    const on = () => setState(readUpload());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  const retry = () => {
    if (user) void upload(user.id, data.alarms, data.settings.lights, data.settings.sleep?.goal ?? null, true);
  };
  return { state, signedIn: !!user, retry };
}
