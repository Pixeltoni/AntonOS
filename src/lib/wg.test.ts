import { describe, expect, it } from 'vitest';
import { balances, choreStatus, nextUp, parseCents, pointsTable, settleUp, shares, type WgExpense } from './wg';
import type { SharedMember } from './sharedlists';

const m = (id: string, joined: string): SharedMember => ({ list_id: 'l', user_id: id, name: id, joined_at: joined });
const members = [m('b', '2026-02-01'), m('a', '2026-01-01'), m('c', '2026-03-01')];
const exp = (paid_by: string, amount_cents: number, split: string[], settle = false): WgExpense => ({
  id: Math.random().toString(), list_id: 'l', title: 'x', amount_cents, paid_by, split, spent_on: '2026-12-01', settle, added_by: paid_by, created_at: '',
});

describe('Putzplan', () => {
  it('reihum nach Beitritt', () => {
    expect(nextUp({ last_by: null }, members)).toBe('a');
    expect(nextUp({ last_by: 'a' }, members)).toBe('b');
    expect(nextUp({ last_by: 'c' }, members)).toBe('a');
    expect(nextUp({ last_by: 'weg' }, members)).toBe('a');
  });

  it('fällig ab Anlegen, dann im Rhythmus', () => {
    expect(choreStatus({ every_days: 7, last_done: null, created_at: '2026-12-20T10:00:00Z' }, '2026-12-23')).toMatchObject({ inDays: -3, label: 'seit 3 Tagen fällig' });
    expect(choreStatus({ every_days: 7, last_done: '2026-12-20', created_at: '' }, '2026-12-23')).toMatchObject({ due: '2026-12-27', label: 'in 4 Tagen' });
  });

  it('Punkte seit Monatsanfang', () => {
    const done = [
      { id: '1', chore_id: 'x', list_id: 'l', user_id: 'a', done_on: '2026-12-02', points: 3, created_at: '' },
      { id: '2', chore_id: 'x', list_id: 'l', user_id: 'c', done_on: '2026-12-05', points: 1, created_at: '' },
      { id: '3', chore_id: 'x', list_id: 'l', user_id: 'c', done_on: '2026-11-30', points: 5, created_at: '' },
    ];
    expect(pointsTable(done, members, '2026-12-01').map((r) => [r.user_id, r.points])).toEqual([['a', 3], ['c', 1], ['b', 0]]);
  });
});

describe('WG-Kasse', () => {
  it('teilt auf den Cent genau', () => {
    const s = shares(1000, ['c', 'a', 'b']);
    expect([...s.values()].reduce((x, y) => x + y, 0)).toBe(1000);
    expect(s.get('a')).toBe(334);
  });

  it('Salden und Ausgleich', () => {
    const bal = balances([exp('a', 3000, ['a', 'b', 'c']), exp('b', 600, ['a', 'b', 'c'])], members);
    expect(Object.fromEntries(bal)).toEqual({ a: 1800, b: -600, c: -1200 });
    expect(settleUp(bal)).toEqual([{ from: 'c', to: 'a', cents: 1200 }, { from: 'b', to: 'a', cents: 600 }]);
    // Ausgleich gebucht → alles auf null
    const after = balances([exp('a', 3000, ['a', 'b', 'c']), exp('b', 600, ['a', 'b', 'c']), exp('c', 1200, ['a'], true), exp('b', 600, ['a'], true)], members);
    expect([...after.values()].every((v) => v === 0)).toBe(true);
  });

  it('liest Beträge', () => {
    expect(parseCents('12,50 €')).toBe(1250);
    expect(parseCents('1.234,5')).toBe(123450);
    expect(parseCents('7')).toBe(700);
    expect(parseCents('abc')).toBeNull();
    expect(parseCents('0')).toBeNull();
  });
});
