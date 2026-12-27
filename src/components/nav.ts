import { useStore } from '../store';
import type { NavItem } from '../types';
import { DEFAULT_SIDEBAR, mergeWithDefaults } from '../lib/layout';
import { normalizeTabs, pushRecent } from '../lib/areas';

/** Alle Seiten in der Reihenfolge und mit den Namen aus der Sidebar */
export function useNavItems(): NavItem[] {
  const { data } = useStore();
  return mergeWithDefaults(data.settings.sidebar, DEFAULT_SIDEBAR, 'path', 'group');
}

/** Die drei frei wählbaren Tabs */
export function useTabs(): string[] {
  const { data } = useStore();
  const items = useNavItems();
  return normalizeTabs(data.settings.tabs, items.map((i) => i.path));
}

/* ---------- Nur auf diesem Gerät ---------- */

export const readLocal = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const writeLocal = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* privat/voll – egal */
  }
};

const RECENT_KEY = 'antonos:zuletzt';

/** Zuletzt geöffnete Seiten, für die Vorschläge in der Suche */
export function readRecent(): string[] {
  try {
    const list = JSON.parse(readLocal(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Von der Shell bei jedem Seitenwechsel aufgerufen */
export function rememberPage(path: string) {
  const before = readRecent();
  const next = pushRecent(before, path);
  if (next !== before) writeLocal(RECENT_KEY, JSON.stringify(next));
}
