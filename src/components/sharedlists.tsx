/**
 * Geteilte Listen: Laden, Live-Abgleich (Supabase Realtime) und Aktionen.
 * Logik ohne React in lib/sharedlists.ts, Datenbank in supabase/migrations/…_geteilte_listen.sql.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/cloud';
import {
  applyChange, sharedError, type ItemChange, type NewSharedItem, type SharedItem, type SharedKind, type SharedList, type SharedMember,
} from '../lib/sharedlists';
import { useStore } from '../store';
import { useSync } from './sync';
import { useToast } from './toast';

/* ---------- Zwischenspeicher (für sofortige Anzeige und offline) ---------- */

const CACHE = 'antonos:geteilt:';

function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(CACHE + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, value: unknown) {
  try {
    localStorage.setItem(CACHE + key, JSON.stringify(value));
  } catch {
    // voll oder gesperrt: dann eben ohne Zwischenspeicher
  }
}

function dropCache(key: string) {
  try {
    localStorage.removeItem(CACHE + key);
  } catch {
    // egal
  }
}

/** Name, unter dem man in geteilten Listen erscheint (Einstellungen → Dein Name) */
export function useMyName(): string {
  const { data } = useStore();
  return data.settings.name?.trim() ?? '';
}

/* ---------- Anlegen und Beitreten ---------- */

export async function createSharedList(title: string, kind: SharedKind, name: string, seed: NewSharedItem[] = []): Promise<string> {
  const { data: id, error } = await supabase.rpc('geteilte_liste_anlegen', { titel: title, art: kind, mein_name: name });
  if (error || !id) throw error ?? new Error('Anlegen fehlgeschlagen');
  if (seed.length) {
    const { error: e2 } = await supabase.from('shared_items').insert(seed.map((s) => ({ ...s, list_id: id })));
    if (e2) throw e2;
  }
  return id as string;
}

export async function joinSharedList(code: string, name: string): Promise<string> {
  const { data: id, error } = await supabase.rpc('geteilte_liste_beitreten', { code, mein_name: name });
  if (error || !id) throw error ?? new Error('Einladung ungültig');
  return id as string;
}

export interface InvitePreview {
  titel: string;
  art: SharedKind;
  von: string;
  mitglieder: number;
}

export async function previewInvite(code: string): Promise<InvitePreview | null> {
  const { data, error } = await supabase.rpc('geteilte_liste_vorschau', { code });
  if (error) throw error;
  return ((data ?? []) as InvitePreview[])[0] ?? null;
}

/* ---------- Einladung merken, bis man angemeldet ist ---------- */

const PENDING = 'antonos:einladung';

export function rememberInvite(code: string) {
  try {
    localStorage.setItem(PENDING, code);
  } catch {
    // egal
  }
}

/** Nach dem Anmelden (auch nach Bestätigungsmail und Neustart) eine gemerkte Einladung annehmen */
export function usePendingInvite() {
  const { user } = useSync();
  const name = useMyName();
  const { show } = useToast();
  useEffect(() => {
    if (!user) return;
    let code: string | null = null;
    try {
      code = localStorage.getItem(PENDING);
      localStorage.removeItem(PENDING);
    } catch {
      return;
    }
    if (!code) return;
    joinSharedList(code, name)
      .then((id) => {
        location.hash = `#/geteilt/${id}`;
        show('Du bist jetzt bei der Liste dabei');
      })
      .catch((e) => show(sharedError(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
}

/* ---------- Übersicht ---------- */

export interface ListSummary extends SharedList {
  members: SharedMember[];
  open: number;
  total: number;
}

export function useSharedOverview() {
  const { user } = useSync();
  const [lists, setLists] = useState<ListSummary[] | null>(() => (user ? readCache<ListSummary[]>(`uebersicht:${user.id}`) : null));
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user) {
      setLists([]);
      return;
    }
    const { data: rows, error: e1 } = await supabase.from('shared_lists').select('*, shared_list_members(*)').order('created_at');
    if (e1) {
      setError(sharedError(e1));
      setLists((cur) => cur ?? []);
      return;
    }
    type Row = SharedList & { shared_list_members: SharedMember[] };
    const ids = (rows as Row[]).map((r) => r.id);
    const { data: items } = ids.length
      ? await supabase.from('shared_items').select('list_id, done').in('list_id', ids)
      : { data: [] as { list_id: string; done: boolean }[] };
    const counts = (items ?? []) as { list_id: string; done: boolean }[];
    const next = (rows as Row[]).map(({ shared_list_members, ...l }) => ({
      ...l,
      members: [...shared_list_members].sort((a, b) => a.joined_at.localeCompare(b.joined_at)),
      open: counts.filter((c) => c.list_id === l.id && !c.done).length,
      total: counts.filter((c) => c.list_id === l.id).length,
    }));
    setError('');
    setLists(next);
    writeCache(`uebersicht:${user.id}`, next);
  }, [user]);

  useEffect(() => {
    void load();
    const again = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', again);
    };
  }, [load]);

  return { lists, error, reload: load };
}

/* ---------- Eine Liste, live ---------- */

export type ListState = 'laedt' | 'bereit' | 'weg' | 'fehler';

interface Cached {
  list: SharedList;
  members: SharedMember[];
  items: SharedItem[];
}

export function useSharedList(id: string) {
  const { user } = useSync();
  const me = user?.id ?? null;
  // Zwischenspeicher je Konto: nach Ab- oder Ummelden nie die Liste eines anderen Kontos zeigen
  const cacheKey = me ? `${me}:${id}` : null;
  const [cached] = useState(() => (cacheKey ? readCache<Cached>(cacheKey) : null));
  const [shownFor, setShownFor] = useState(cacheKey);
  const [list, setList] = useState<SharedList | null>(cached?.list ?? null);
  const [members, setMembers] = useState<SharedMember[]>(cached?.members ?? []);
  const [items, setItems] = useState<SharedItem[]>(cached?.items ?? []);
  const [state, setState] = useState<ListState>(cached ? 'bereit' : 'laedt');
  const [live, setLive] = useState(false);
  if (shownFor !== cacheKey) {
    // Anderes Konto oder andere Liste: Stand sofort austauschen (vor dem Zeichnen)
    const next = cacheKey ? readCache<Cached>(cacheKey) : null;
    setShownFor(cacheKey);
    setList(next?.list ?? null);
    setMembers(next?.members ?? []);
    setItems(next?.items ?? []);
    setState(next ? 'bereit' : 'laedt');
  }

  const load = useCallback(async () => {
    if (!user) return;
    const [l, m, i] = await Promise.all([
      supabase.from('shared_lists').select('*').eq('id', id).maybeSingle(),
      supabase.from('shared_list_members').select('*').eq('list_id', id).order('joined_at'),
      supabase.from('shared_items').select('*').eq('list_id', id),
    ]);
    if (l.error || m.error || i.error) {
      setState((s) => (s === 'bereit' ? s : 'fehler'));
      return;
    }
    if (!l.data) {
      setState('weg');
      if (cacheKey) dropCache(cacheKey);
      return;
    }
    setList(l.data as SharedList);
    setMembers(m.data as SharedMember[]);
    setItems(i.data as SharedItem[]);
    setState('bereit');
  }, [id, user, cacheKey]);

  // Stand merken, damit die Liste beim nächsten Öffnen sofort (auch offline) da ist
  useEffect(() => {
    if (cacheKey && list && state === 'bereit') writeCache(cacheKey, { list, members, items });
  }, [cacheKey, list, members, items, state]);

  useEffect(() => {
    if (!user) return;
    void load();
    const onItem = (p: unknown) => setItems((cur) => applyChange(cur, p as ItemChange, id));
    const channel = supabase
      .channel(`geteilt:${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'shared_items', filter: `list_id=eq.${id}` }, onItem)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'shared_items', filter: `list_id=eq.${id}` }, onItem)
      // Löschungen lassen sich nicht filtern: kommen für alle Listen, applyChange nimmt nur eigene
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'shared_items' }, onItem)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_list_members', filter: `list_id=eq.${id}` }, () => void load())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'shared_list_members' }, (p) => {
        if ((p.old as Partial<SharedMember>)?.list_id === id) void load();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'shared_lists', filter: `id=eq.${id}` }, (p) => setList(p.new as SharedList))
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'shared_lists' }, (p) => {
        if ((p.old as Partial<SharedList>)?.id === id) void load();
      })
      .subscribe((status) => {
        setLive(status === 'SUBSCRIBED');
        // Nach jedem (Wieder-)Verbinden einmal alles holen, falls Meldungen verpasst wurden
        if (status === 'SUBSCRIBED') void load();
      });
    const again = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    return () => {
      void supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', again);
    };
  }, [id, user, load]);

  /** Server-Stand eines Eintrags übernehmen */
  const accept = (rows: SharedItem[] | null) => {
    if (rows?.length) setItems((cur) => rows.reduce((acc, row) => applyChange(acc, { eventType: 'UPDATE', new: row, old: {} }, id), cur));
  };

  const actions = {
    async add(rows: NewSharedItem[]) {
      if (!rows.length) return;
      const now = new Date().toISOString();
      const temp: SharedItem[] = rows.map((r) => ({
        ...r, id: crypto.randomUUID(), list_id: id, done: false, done_by: null, done_at: null, added_by: me, created_at: now, updated_at: '',
      }));
      setItems((cur) => [...cur, ...temp]);
      const { data, error } = await supabase.from('shared_items').insert(temp.map(({ id: itemId, text, amount, section }) => ({ id: itemId, list_id: id, text, amount, section }))).select();
      if (error) {
        setItems((cur) => cur.filter((x) => !temp.some((t) => t.id === x.id)));
        throw error;
      }
      accept(data as SharedItem[]);
    },
    async toggle(item: SharedItem) {
      const done = !item.done;
      setItems((cur) => cur.map((x) => (x.id === item.id ? { ...x, done, done_by: done ? me : null, done_at: done ? new Date().toISOString() : null } : x)));
      const { data, error } = await supabase.from('shared_items').update({ done }).eq('id', item.id).select();
      if (error) {
        setItems((cur) => cur.map((x) => (x.id === item.id ? item : x)));
        throw error;
      }
      accept(data as SharedItem[]);
    },
    async edit(item: SharedItem, patch: Partial<NewSharedItem>) {
      setItems((cur) => cur.map((x) => (x.id === item.id ? { ...x, ...patch } : x)));
      const { data, error } = await supabase.from('shared_items').update(patch).eq('id', item.id).select();
      if (error) {
        setItems((cur) => cur.map((x) => (x.id === item.id ? item : x)));
        throw error;
      }
      accept(data as SharedItem[]);
    },
    async remove(item: SharedItem) {
      setItems((cur) => cur.filter((x) => x.id !== item.id));
      const { error } = await supabase.from('shared_items').delete().eq('id', item.id);
      if (error) {
        setItems((cur) => [...cur, item]);
        throw error;
      }
    },
    async clearDone() {
      const done = items.filter((x) => x.done);
      if (!done.length) return;
      setItems((cur) => cur.filter((x) => !x.done));
      const { error } = await supabase.from('shared_items').delete().in('id', done.map((x) => x.id));
      if (error) {
        void load();
        throw error;
      }
    },
    async rename(title: string) {
      const { error } = await supabase.from('shared_lists').update({ title: title.trim().slice(0, 80) }).eq('id', id);
      if (error) throw error;
      void load();
    },
    async setMyName(name: string) {
      if (!me) return;
      const { error } = await supabase.from('shared_list_members').update({ name: name.trim().slice(0, 40) }).eq('list_id', id).eq('user_id', me);
      if (error) throw error;
      void load();
    },
    async removeMember(userId: string) {
      const { error } = await supabase.from('shared_list_members').delete().eq('list_id', id).eq('user_id', userId);
      if (error) throw error;
      void load();
    },
    async leave() {
      if (!me) return;
      const { error } = await supabase.from('shared_list_members').delete().eq('list_id', id).eq('user_id', me);
      if (error) throw error;
      if (cacheKey) dropCache(cacheKey);
    },
    async deleteList() {
      const { error } = await supabase.from('shared_lists').delete().eq('id', id);
      if (error) throw error;
      if (cacheKey) dropCache(cacheKey);
    },
    async newCode() {
      const { data, error } = await supabase.rpc('geteilte_liste_neuer_code', { liste: id });
      if (error) throw error;
      setList((cur) => (cur ? { ...cur, invite_code: data as string } : cur));
    },
  };

  return { list, members, items, state, live, me, reload: load, ...actions };
}

/** Teilen per Systemblatt (iPhone, Handy-Browser), sonst Link kopieren. Gibt zurück, was passiert ist. */
export async function shareLink(title: string, text: string, url: string): Promise<'geteilt' | 'kopiert' | 'nichts'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'geteilt';
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'nichts';
    }
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    return 'kopiert';
  } catch {
    return 'nichts';
  }
}

/** Kleiner Hinweis, wenn jemand anderes gerade etwas abgehakt hat (nur solange die Liste offen ist) */
export function useOthersNotice(items: SharedItem[], me: string | null, describe: (item: SharedItem) => string | null) {
  const { show } = useToast();
  const seen = useRef<Map<string, boolean> | null>(null);
  useEffect(() => {
    const prev = seen.current;
    if (items.length) seen.current = new Map(items.map((x) => [x.id, x.done]));
    // Erster Stand (Laden, Zwischenspeicher) ist keine neue Meldung
    if (!prev) return;
    const fresh = items.find(
      (x) => x.done && !prev.get(x.id) && x.done_by && x.done_by !== me && x.done_at && Date.now() - Date.parse(x.done_at) < 60_000,
    );
    const text = fresh ? describe(fresh) : null;
    if (text) show(text, undefined, 3500);
  }, [items, me, describe, show]);
}
