/**
 * Sync 2.0: Änderungen von zwei Geräten pro Eintrag zusammenführen statt „Welche Version soll gelten?“.
 *
 * Drei Stände: `base` (zuletzt mit der Cloud abgeglichen), `local` (dieses Gerät) und `remote` (Cloud).
 * Je Eintrag (gleiche `id`) gilt: nur eine Seite hat ihn geändert → diese Änderung; beide → Feld für Feld,
 * und wo beide dasselbe Feld geändert haben, gewinnt dieses Gerät. Gelöscht wird nur, was die andere Seite
 * unverändert gelassen hat – eine Bearbeitung gewinnt gegen das Löschen. Ohne `base` (z. B. erster Abgleich
 * nach dem Update) wird vereinigt: nichts geht verloren, Gelöschtes kann zurückkommen.
 */
import type { Data } from '../types';

/** Gleich im Inhalt (Reihenfolge der Schlüssel egal) */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    // undefined und fehlend gelten als gleich
    return a === b || (a === undefined && b === undefined);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => same(x, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const k of keys) if (!same(ao[k], bo[k])) return false;
  return true;
}

export interface MergeStats {
  /** Von der Cloud übernommene Änderungen (neu, geändert, gelöscht) */
  fromRemote: number;
  /** Einträge, die auf beiden Geräten geändert wurden */
  conflicts: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasIds = (list: unknown[]) => list.every((x) => isObj(x) && typeof x.id === 'string');

/** Ein Wert ohne innere Struktur: wer ihn geändert hat, gewinnt; beide → dieses Gerät */
function mergeValue<T>(base: T | undefined, local: T, remote: T, stats: MergeStats, hasBase: boolean): T {
  if (same(local, remote)) return local;
  if (hasBase && same(local, base)) {
    stats.fromRemote++;
    return remote;
  }
  if (hasBase && same(remote, base)) return local;
  stats.conflicts++;
  return local === undefined ? remote : local;
}

/** Feld für Feld (Einträge, Einstellungen) */
function mergeFields(base: Obj | undefined, local: Obj, remote: Obj, stats: MergeStats, hasBase: boolean): Obj {
  const out: Obj = {};
  let fromRemote = false;
  let conflict = false;
  for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const l = local[k];
    const r = remote[k];
    let v: unknown;
    if (same(l, r)) v = l;
    else if (hasBase && base && same(l, base[k])) {
      v = r;
      fromRemote = true;
    } else if (hasBase && base && same(r, base[k])) v = l;
    else {
      v = l === undefined ? r : l;
      conflict = true;
    }
    if (v !== undefined) out[k] = v;
  }
  if (fromRemote || conflict) stats.fromRemote++;
  if (conflict) stats.conflicts++;
  return out;
}

/** Eine Liste mit `id`-Einträgen */
function mergeList(base: Obj[] | undefined, local: Obj[], remote: Obj[], stats: MergeStats, hasBase: boolean): Obj[] {
  const B = new Map((base ?? []).map((x) => [x.id as string, x]));
  const L = new Map(local.map((x) => [x.id as string, x]));
  const R = new Map(remote.map((x) => [x.id as string, x]));
  const out: Obj[] = [];
  for (const r of remote) {
    const id = r.id as string;
    const l = L.get(id);
    const b = B.get(id);
    if (l) {
      if (same(l, r)) out.push(l);
      else if (hasBase && b && same(l, b)) {
        out.push(r);
        stats.fromRemote++;
      } else if (hasBase && b && same(r, b)) out.push(l);
      else out.push(mergeFields(hasBase ? b : undefined, l, r, stats, hasBase && !!b));
    } else if (hasBase && b) {
      // Auf diesem Gerät gelöscht: bleibt weg, außer die Cloud hat den Eintrag inzwischen geändert
      if (!same(r, b)) {
        out.push(r);
        stats.fromRemote++;
      }
    } else {
      out.push(r);
      stats.fromRemote++;
    }
  }
  // Was es nur hier gibt: an seiner Stelle einsortieren (hinter dem Eintrag, der hier davor steht)
  let inserted: Obj[] = out;
  for (let i = 0; i < local.length; i++) {
    const l = local[i];
    const id = l.id as string;
    if (R.has(id)) continue;
    const b = B.get(id);
    if (hasBase && b && same(l, b)) {
      // In der Cloud gelöscht und hier unverändert: weg
      stats.fromRemote++;
      continue;
    }
    let before = -1;
    for (let j = i - 1; j >= 0; j--) {
      const p = inserted.findIndex((x) => x.id === local[j].id);
      if (p >= 0) {
        before = p;
        break;
      }
    }
    inserted = [...inserted.slice(0, before + 1), l, ...inserted.slice(before + 1)];
  }
  return inserted;
}

/** Ein beliebiger Teil der Daten */
function mergeAny(base: unknown, local: unknown, remote: unknown, stats: MergeStats, hasBase: boolean): unknown {
  if (Array.isArray(local) && Array.isArray(remote) && hasIds(local) && hasIds(remote)) {
    const b = Array.isArray(base) && hasIds(base) ? (base as Obj[]) : undefined;
    return mergeList(b, local as Obj[], remote as Obj[], stats, hasBase && !!b);
  }
  return mergeValue(base, local, remote, stats, hasBase);
}

/**
 * Führt die Stände zusammen. Listen mit `id` pro Eintrag, die Einstellungen pro Schlüssel
 * (Listen darin wie Orte oder eigene Widgets ebenfalls pro Eintrag), alles andere als Ganzes.
 */
export function mergeData(base: Data | null, local: Data, remote: Data): { data: Data; stats: MergeStats } {
  const stats: MergeStats = { fromRemote: 0, conflicts: 0 };
  const hasBase = base !== null;
  const out: Obj = {};
  const l = local as unknown as Obj;
  const r = remote as unknown as Obj;
  const b = (base ?? {}) as unknown as Obj;
  for (const key of new Set([...Object.keys(l), ...Object.keys(r)])) {
    if (key === 'schemaVersion') {
      out[key] = Math.max(Number(l[key]) || 0, Number(r[key]) || 0) || undefined;
      continue;
    }
    if (key === 'settings' && isObj(l[key]) && isObj(r[key])) {
      const ls = l[key] as Obj;
      const rs = r[key] as Obj;
      const bs = isObj(b[key]) ? (b[key] as Obj) : undefined;
      const settings: Obj = {};
      for (const k of new Set([...Object.keys(ls), ...Object.keys(rs)])) {
        const v = mergeAny(bs?.[k], ls[k], rs[k], stats, hasBase && !!bs);
        if (v !== undefined) settings[k] = v;
      }
      out[key] = settings;
      continue;
    }
    const v = mergeAny(b[key], l[key], r[key], stats, hasBase);
    if (v !== undefined) out[key] = v;
  }
  if (out.schemaVersion === undefined) delete out.schemaVersion;
  return { data: out as unknown as Data, stats };
}

type DailyLists = Pick<Data, 'habitLogs'> & Partial<Pick<Data, 'water'>>;

/**
 * Tageswerte, die es pro Tag nur einmal geben darf (Gewohnheit + Tag, Wasser je Tag). Tragen zwei
 * Geräte unabhängig voneinander etwas ein, entstehen beim Zusammenführen zwei Einträge mit
 * verschiedener `id` – angezeigt wurde dann nur der erste. Hier werden sie zu einem zusammengelegt
 * (Mengen addiert, beide wurden ja wirklich eingetragen). Gibt dieselbe Liste zurück, wenn nichts doppelt ist.
 */
export function combineDailyLogs<T extends DailyLists>(data: T): T {
  let out = data;
  const logs = data.habitLogs;
  const seenLog = new Map<string, number>();
  let mergedLogs: typeof logs | null = null;
  logs.forEach((l, i) => {
    const key = `${l.habitId}|${l.date}`;
    const first = seenLog.get(key);
    if (first === undefined) {
      seenLog.set(key, mergedLogs ? mergedLogs.length : i);
      if (mergedLogs) mergedLogs.push(l);
      return;
    }
    mergedLogs ??= logs.slice(0, i);
    const a = mergedLogs[first];
    const amount = a.amount === undefined && l.amount === undefined ? undefined : Math.round(((a.amount ?? 0) + (l.amount ?? 0)) * 1000) / 1000;
    mergedLogs[first] = amount === undefined ? a : { ...a, amount };
  });
  if (mergedLogs) out = { ...out, habitLogs: mergedLogs };

  const water = data.water;
  if (Array.isArray(water)) {
    const seen = new Map<string, number>();
    let merged: typeof water | null = null;
    water.forEach((w, i) => {
      const first = seen.get(w.date);
      if (first === undefined) {
        seen.set(w.date, merged ? merged.length : i);
        if (merged) merged.push(w);
        return;
      }
      merged ??= water.slice(0, i);
      merged[first] = { ...merged[first], ml: Math.min(10_000, (merged[first].ml || 0) + (w.ml || 0)) };
    });
    if (merged) out = { ...out, water: merged };
  }
  return out;
}
