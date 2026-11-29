import { describe, expect, it } from 'vitest';
import {
  applyChange, doneItems, formatCode, groupOpen, initials, inviteLink, itemsFromInput, itemsFromPacking, lastActivity,
  memberColor, memberName, parseInvite, relativeTime, type SharedItem, type SharedMember,
} from './sharedlists';

const item = (id: string, text: string, extra: Partial<SharedItem> = {}): SharedItem => ({
  id, list_id: 'L', text, amount: '', section: '', done: false, done_by: null, done_at: null, added_by: 'me',
  created_at: `2026-11-29T10:0${id.length}:00Z`, updated_at: '2026-11-29T10:00:00Z', ...extra,
});
const members: SharedMember[] = [
  { list_id: 'L', user_id: 'me', name: 'Anton', joined_at: '2026-11-28T09:00:00Z' },
  { list_id: 'L', user_id: 'sam', name: 'Sam', joined_at: '2026-11-28T10:00:00Z' },
];

describe('Geteilte Listen', () => {
  it('liest Einladungen aus Link oder Code', () => {
    expect(parseInvite('https://pixeltoni.github.io/AntonOS/#/geteilt/einladung/YGA8KEQY')).toBe('YGA8KEQY');
    expect(parseInvite(' yga8-keqy ')).toBe('YGA8KEQY');
    expect(parseInvite('YGA8KEQ')).toBeNull();
    expect(parseInvite('YGA0KEQY')).toBeNull();
    expect(inviteLink('YGA8KEQY', 'https://x.de/app/#/einkauf')).toBe('https://x.de/app/#/geteilt/einladung/YGA8KEQY');
    expect(formatCode('YGA8KEQY')).toBe('YGA8-KEQY');
  });

  it('zerlegt Eingaben je nach Art der Liste', () => {
    expect(itemsFromInput('Milch, 6 Eier, Spülmittel', 'einkauf')).toEqual([
      { text: 'Milch', amount: '', section: 'kuehl' },
      { text: 'Eier', amount: '6', section: 'kuehl' },
      { text: 'Spülmittel', amount: '', section: 'drogerie' },
    ]);
    expect(itemsFromInput('ladekabel, Sonnencreme', 'packliste', 'Technik').map((x) => [x.text, x.section])).toEqual([['Ladekabel', 'Technik'], ['Sonnencreme', 'Technik']]);
    expect(itemsFromInput('Kino buchen', 'liste')).toEqual([{ text: 'Kino buchen', amount: '', section: '' }]);
    expect(itemsFromPacking([
      { id: '1', title: 'Pass', section: 'Dokumente', done: false },
      { id: '2', title: 'Socken', section: '', done: true },
    ])).toEqual([{ text: 'Pass', amount: '', section: 'Dokumente' }]);
  });

  it('sortiert nach Supermarkt-Rundgang bzw. Packlisten-Abschnitt', () => {
    const shop = [item('a', 'Spülmittel', { section: 'drogerie' }), item('bb', 'Äpfel', { section: 'obst' }), item('ccc', 'Milch', { section: 'kuehl', done: true })];
    expect(groupOpen(shop, 'einkauf').map((g) => [g.label, g.items.map((x) => x.text)])).toEqual([['Obst & Gemüse', ['Äpfel']], ['Drogerie & Haushalt', ['Spülmittel']]]);
    const pack = [item('a', 'Kabel', { section: 'Technik' }), item('bb', 'Pass', { section: 'Dokumente' }), item('ccc', 'Schirm', { section: 'Regen' })];
    expect(groupOpen(pack, 'packliste').map((g) => g.label)).toEqual(['Dokumente', 'Technik', 'Regen']);
    expect(groupOpen([item('bb', 'B'), item('a', 'A')], 'liste')[0].items.map((x) => x.text)).toEqual(['A', 'B']);
    expect(doneItems([item('a', 'A', { done: true, done_at: '2026-11-29T08:00:00Z' }), item('b', 'B', { done: true, done_at: '2026-11-29T09:00:00Z' })]).map((x) => x.text)).toEqual(['B', 'A']);
  });

  it('spielt Live-Änderungen ein, ohne Neueres zu überschreiben', () => {
    const items = [item('a', 'Milch', { updated_at: '2026-11-29T10:05:00Z' })];
    const insert = applyChange(items, { eventType: 'INSERT', new: item('b', 'Eier'), old: {} }, 'L');
    expect(insert.map((x) => x.text)).toEqual(['Milch', 'Eier']);
    expect(applyChange(insert, { eventType: 'INSERT', new: item('b', 'Eier'), old: {} }, 'L')).toHaveLength(2);
    expect(applyChange(items, { eventType: 'INSERT', new: item('c', 'Fremd', { list_id: 'X' }), old: {} }, 'L')).toBe(items);
    expect(applyChange(items, { eventType: 'UPDATE', new: { ...items[0], done: true, updated_at: '2026-11-29T10:04:00Z' }, old: {} }, 'L')[0].done).toBe(false);
    expect(applyChange(items, { eventType: 'UPDATE', new: { ...items[0], done: true, updated_at: '2026-11-29T10:06:00Z' }, old: {} }, 'L')[0].done).toBe(true);
    expect(applyChange(items, { eventType: 'DELETE', new: {}, old: { id: 'a' } }, 'L')).toEqual([]);
    expect(applyChange(items, { eventType: 'DELETE', new: {}, old: { id: 'zzz' } }, 'L')).toBe(items);
  });

  it('zeigt, wer was gemacht hat', () => {
    expect(memberName(members, 'sam', 'me')).toBe('Sam');
    expect(memberName(members, 'me', 'me')).toBe('Du');
    expect(memberName(members, 'weg', 'me')).toBe('Jemand');
    expect(initials('Anna Lena Berg')).toBe('AB');
    expect(initials(' sam ')).toBe('S');
    expect(memberColor('sam')).toBe(memberColor('sam'));
    const now = new Date('2026-11-29T10:30:00Z');
    const items = [item('a', '6 Eier', { done: true, done_by: 'sam', done_at: '2026-11-29T10:29:40Z' }), item('b', 'Milch', { done: true, done_by: 'me', done_at: '2026-11-29T10:30:00Z' })];
    expect(lastActivity(items, members, 'me', now)).toBe('Sam hat „6 Eier“ abgehakt · gerade eben');
    expect(relativeTime('2026-11-29T10:10:00Z', now)).toBe('vor 20 Min.');
  });
});
