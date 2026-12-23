/**
 * WG-Modus: Putzplan und Kasse einer geteilten Liste der Art „wg“, live über Supabase Realtime.
 * Logik in lib/wg.ts, Tabellen in supabase/migrations/20261223_wg.sql.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/cloud';
import { addDays, today } from '../lib/dates';
import type { WgChore, WgChoreDone, WgExpense } from '../lib/wg';

/** So weit zurück wird Erledigtes geladen (für die Punkte des Monats reicht das) */
const DONE_DAYS = 62;

type Row = { id: string; list_id?: string };

function applyRow<T extends Row>(cur: T[], p: { eventType: string; new: unknown; old: unknown }, listId: string): T[] {
  if (p.eventType === 'DELETE') {
    const id = (p.old as Partial<T>)?.id;
    return id ? cur.filter((x) => x.id !== id) : cur;
  }
  const row = p.new as T;
  if (!row?.id || row.list_id !== listId) return cur;
  return cur.some((x) => x.id === row.id) ? cur.map((x) => (x.id === row.id ? row : x)) : [...cur, row];
}

export function useWg(listId: string, enabled: boolean, me: string | null) {
  const [chores, setChores] = useState<WgChore[]>([]);
  const [done, setDone] = useState<WgChoreDone[]>([]);
  const [expenses, setExpenses] = useState<WgExpense[]>([]);
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    const [c, d, e] = await Promise.all([
      supabase.from('shared_chores').select('*').eq('list_id', listId).order('created_at'),
      supabase.from('shared_chore_done').select('*').eq('list_id', listId).gte('done_on', addDays(today(), -DONE_DAYS)),
      supabase.from('shared_expenses').select('*').eq('list_id', listId).order('spent_on', { ascending: false }),
    ]);
    if (c.data) setChores(c.data as WgChore[]);
    if (d.data) setDone(d.data as WgChoreDone[]);
    if (e.data) setExpenses(e.data as WgExpense[]);
    setReady(!c.error && !d.error && !e.error);
  }, [listId]);

  useEffect(() => {
    if (!enabled) return;
    void load();
    const on = <T extends Row>(set: (fn: (cur: T[]) => T[]) => void) => (p: { eventType: string; new: unknown; old: unknown }) => set((cur) => applyRow(cur, p, listId));
    const channel = supabase
      .channel(`wg:${listId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_chores' }, on(setChores))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_chore_done' }, on(setDone))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_expenses' }, on(setExpenses))
      .subscribe((status) => status === 'SUBSCRIBED' && void load());
    const again = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', again);
    return () => {
      void supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', again);
    };
  }, [enabled, listId, load]);

  const actions = {
    async addChore(title: string, every_days: number, points: number) {
      const { error } = await supabase.from('shared_chores').insert({ list_id: listId, title: title.trim().slice(0, 80), every_days, points });
      if (error) throw error;
      void load();
    },
    async editChore(chore: WgChore, patch: Partial<Pick<WgChore, 'title' | 'every_days' | 'points'>>) {
      setChores((cur) => cur.map((x) => (x.id === chore.id ? { ...x, ...patch } : x)));
      const { error } = await supabase.from('shared_chores').update(patch).eq('id', chore.id);
      if (error) {
        void load();
        throw error;
      }
    },
    async removeChore(chore: WgChore) {
      setChores((cur) => cur.filter((x) => x.id !== chore.id));
      const { error } = await supabase.from('shared_chores').delete().eq('id', chore.id);
      if (error) {
        void load();
        throw error;
      }
    },
    /** Erledigt: Punkte und „zuletzt gemacht“ setzt die Datenbank */
    async doChore(chore: WgChore) {
      const on = today();
      setChores((cur) => cur.map((x) => (x.id === chore.id ? { ...x, last_done: on, last_by: me } : x)));
      const { data, error } = await supabase.from('shared_chore_done').insert({ chore_id: chore.id, list_id: listId, user_id: me, done_on: on }).select().single();
      if (error) {
        void load();
        throw error;
      }
      setDone((cur) => (cur.some((x) => x.id === data.id) ? cur : [...cur, data as WgChoreDone]));
      void load();
      return data as WgChoreDone;
    },
    async undoChore(entry: WgChoreDone) {
      setDone((cur) => cur.filter((x) => x.id !== entry.id));
      const { error } = await supabase.from('shared_chore_done').delete().eq('id', entry.id);
      void load();
      if (error) throw error;
    },
    async addExpense(row: Pick<WgExpense, 'title' | 'amount_cents' | 'paid_by' | 'split' | 'settle'>) {
      const { error } = await supabase.from('shared_expenses').insert({ ...row, list_id: listId, spent_on: today() });
      if (error) throw error;
      void load();
    },
    async removeExpense(e: WgExpense) {
      setExpenses((cur) => cur.filter((x) => x.id !== e.id));
      const { error } = await supabase.from('shared_expenses').delete().eq('id', e.id);
      if (error) {
        void load();
        throw error;
      }
    },
  };

  return { chores, done, expenses, ready, reload: load, ...actions };
}
