/**
 * Tresor auf dem Gerät (IndexedDB): der zuletzt mit der Cloud abgeglichene Stand (Grundlage fürs
 * Zusammenführen, lib/merge.ts) und ein Stand je Tag für die Zeitmaschine (30 Tage).
 * Zu groß für localStorage, deshalb hier. Fehler sind nie schlimm: dann fehlt eben die Grundlage
 * (es wird vereinigt) bzw. der Tagesstand.
 */
import type { Data, DateStr } from '../types';

const DB_NAME = 'antonos-tresor';
const STORE = 'kv';
export const LOCAL_DAYS = 30;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  }).finally(() => db.close());
}

const get = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key)).catch(() => undefined);
const put = (key: string, value: unknown) => run<void>('readwrite', (s) => s.put(value, key)).catch(() => undefined);
const del = (key: string) => run<void>('readwrite', (s) => s.delete(key)).catch(() => undefined);
const keys = () => run<IDBValidKey[]>('readonly', (s) => s.getAllKeys()).catch(() => [] as IDBValidKey[]);

/* ---------- Grundlage fürs Zusammenführen ---------- */

export const saveBase = (userId: string, data: Data) => put(`grundlage:${userId}`, data);
export const loadBase = (userId: string) => get<Data>(`grundlage:${userId}`).then((d) => d ?? null);

/* ---------- Tagesstände ---------- */

export const saveDay = (day: DateStr, data: Data) => put(`tag:${day}`, data);
export const loadDay = (day: DateStr) => get<Data>(`tag:${day}`).then((d) => d ?? null);

/** Gespeicherte Tage, neueste zuerst */
export async function listDays(): Promise<DateStr[]> {
  return (await keys())
    .map(String)
    .filter((k) => k.startsWith('tag:'))
    .map((k) => k.slice(4))
    .sort()
    .reverse();
}

/** Ältere Tage als `keepFrom` entfernen */
export async function pruneDays(keepFrom: DateStr): Promise<void> {
  for (const day of await listDays()) if (day < keepFrom) await del(`tag:${day}`);
}
