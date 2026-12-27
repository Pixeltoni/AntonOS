import { describe, expect, it } from 'vitest';
import type { Recurring, Transaction } from '../types';
import { cancelDeadline, contractStatus, currentTermEnd, detectSubscriptions, contractText, perMonth, priceChanges, subscriptionTotals } from './subscriptions';

const base: Recurring = { id: 'a', type: 'Ausgabe', description: 'Fitnessstudio', amount: 19.9, category: 'Sport', account: 'Giro', day: 1, start: '2026-01', lastBooked: null };
const tx = (p: Partial<Transaction>): Transaction => ({ id: Math.random().toString(), type: 'Ausgabe', description: 'Netflix', amount: 10.99, category: 'Abos', account: 'Giro', date: '2026-10-05', ...p });

describe('Abos & Verträge', () => {
  it('rechnet auf den Monat und das Jahr um', () => {
    expect(perMonth({ amount: 60, every: 12 })).toBe(5);
    const totals = subscriptionTotals([base, { ...base, id: 'b', amount: 60, every: 12, category: 'Abos' }, { ...base, id: 'c', paused: true }, { ...base, id: 'd', type: 'Einnahme' }], '2026-10-28');
    expect(totals.month).toBe(24.9);
    expect(totals.year).toBe(298.8);
    expect(totals.byCategory.map((c) => c.category)).toEqual(['Sport', 'Abos']);
  });

  it('findet die nächste Kündigungsfrist und rückt bei Verlängerung weiter', () => {
    const contract = { ...base, termEnd: '2026-11-30', noticeDays: 21, renewMonths: 12 };
    expect(cancelDeadline(contract, '2026-10-28')).toBe('2026-11-09');
    expect(contractStatus(contract, '2026-10-28')).toMatchObject({ state: 'frist', daysLeft: 12 });
    // Frist verpasst: verlängert sich um ein Jahr
    expect(currentTermEnd(contract, '2026-11-10')).toBe('2027-11-30');
    expect(contractStatus(contract, '2026-11-10').state).toBe('laufzeit');
    // Ohne Verlängerung bleibt das Ende stehen
    expect(currentTermEnd({ ...contract, renewMonths: 0 }, '2027-03-01')).toBe('2026-11-30');
  });

  it('kennt gekündigte, pausierte und flexible Abos', () => {
    expect(contractStatus({ ...base, endsOn: '2026-11-30' }, '2026-10-28')).toMatchObject({ state: 'gekuendigt', daysLeft: 33 });
    expect(contractStatus({ ...base, endsOn: '2026-09-30' }, '2026-10-28').state).toBe('beendet');
    expect(contractStatus({ ...base, paused: true }, '2026-10-28').state).toBe('pausiert');
    expect(contractStatus(base, '2026-10-28').state).toBe('flexibel');
    const says = (r: Recurring, on = '2026-10-28') => contractText(contractStatus(r, on), on);
    const contract = { ...base, termEnd: '2026-11-30', noticeDays: 21, renewMonths: 12 };
    expect(says(contract)).toBe('kündbar bis 9. November');
    expect(says(contract, '2026-11-09')).toBe('nur noch heute kündbar');
    expect(says({ ...base, endsOn: '2027-01-31' })).toBe('gekündigt zum 31. Januar 2027');
    expect(says(base)).toBe('');
  });

  it('erkennt Abos in den Buchungen', () => {
    const txs = [
      tx({ date: '2026-08-05' }), tx({ date: '2026-09-05' }), tx({ date: '2026-10-05' }),
      tx({ description: 'Mensa', amount: 4.5, date: '2026-10-01' }), tx({ description: 'Mensa', amount: 4.5, date: '2026-10-02' }), tx({ description: 'Mensa', amount: 4.5, date: '2026-09-02' }),
      tx({ description: 'Spotify', amount: 5.99, date: '2026-09-15' }), tx({ description: 'Spotify', amount: 5.99, date: '2026-10-15' }),
      tx({ id: 'rec-x-2026-10', description: 'Miete', amount: 390 }), tx({ id: 'rec-x-2026-09', description: 'Miete', amount: 390, date: '2026-09-05' }),
    ];
    const hints = detectSubscriptions(txs, [{ ...base, description: 'spotify' }], '2026-10-28');
    expect(hints).toEqual([{ description: 'Netflix', amount: 10.99, category: 'Abos', account: 'Giro', day: 5, months: 3, every: 1, first: '2026-08', last: '2026-10' }]);
  });
});

describe('Abo-Detektiv', () => {
  it('findet jährliche Abos und Preiserhöhungen', () => {
    const txs = [
      tx({ description: 'Domain', amount: 12, date: '2025-11-02' }), tx({ description: 'Domain', amount: 12, date: '2026-11-01' }),
      tx({ description: 'Gym', amount: 29.9, date: '2026-08-01' }), tx({ description: 'Gym', amount: 29.9, date: '2026-09-01' }), tx({ description: 'Gym', amount: 32.9, date: '2026-10-01' }),
    ];
    const hints = detectSubscriptions(txs, [], '2026-10-20');
    expect(hints.find((h) => h.description === 'Gym')).toMatchObject({ every: 1, months: 3, amount: 32.9, priceChange: { from: 29.9, to: 32.9 } });
    // Jährlich: die letzte Zahlung liegt in der Zukunft des 20.10. – erst ab dem 1.11. sichtbar
    expect(detectSubscriptions(txs, [], '2026-11-05').find((h) => h.description === 'Domain')).toMatchObject({ every: 12, months: 2 });
  });

  it('übergeht unregelmäßige und beendete Zahlungen', () => {
    const txs = [
      tx({ description: 'Kino', amount: 11, date: '2026-06-03' }), tx({ description: 'Kino', amount: 11, date: '2026-06-20' }),
      tx({ description: 'Friseur', amount: 25, date: '2026-03-10' }), tx({ description: 'Friseur', amount: 25, date: '2026-07-22' }),
      tx({ description: 'Alt-Abo', amount: 9.99, date: '2026-01-05' }), tx({ description: 'Alt-Abo', amount: 9.99, date: '2026-02-05' }),
      tx({ description: 'Strom', amount: 40, date: '2026-08-15' }), tx({ description: 'Strom', amount: 95, date: '2026-09-15' }),
    ];
    expect(detectSubscriptions(txs, [], '2026-10-01')).toEqual([]);
  });

  it('meldet einen geänderten Preis bei einem gespeicherten Abo', () => {
    const txs = [tx({ description: 'fitnessstudio', amount: 24.9, date: '2026-10-01' }), tx({ id: 'rec-a-2026-10', description: 'Fitnessstudio', amount: 19.9, date: '2026-10-01' })];
    expect(priceChanges(txs, [base], '2026-10-28')).toEqual([{ recurringId: 'a', description: 'Fitnessstudio', from: 19.9, to: 24.9, date: '2026-10-01' }]);
    expect(priceChanges(txs, [{ ...base, amount: 24.9 }], '2026-10-28')).toEqual([]);
  });
});
