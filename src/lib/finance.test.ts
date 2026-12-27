import { describe, expect, it } from 'vitest';
import type { Recurring, Transaction } from '../types';
import { accountBalance, applyRecurring, balanceUntil, balanceCorrection, bookingDate, budgetStatus, dueRecurring, moneyCurve, moneyLine, monthForecast, nextBooking, parseAmount, toCsv } from './finance';

const rent: Recurring = { id: 'r', type: 'Ausgabe', description: 'Miete', amount: 390, category: 'Miete', account: 'Giro', day: 1, start: '2026-08', lastBooked: null };
const tx = (p: Partial<Transaction>): Transaction => ({ id: Math.random().toString(), type: 'Ausgabe', description: '', amount: 10, category: 'Sonstiges', account: 'Giro', date: '2026-10-05', ...p });

describe('Wiederkehrende Zahlungen', () => {
  it('bucht verpasste Monate nach, aber nichts in der Zukunft', () => {
    const r = dueRecurring([rent, { ...rent, id: 'abo', day: 28, amount: 7 }], [], '2026-10-27');
    expect(r.transactions.map((t) => t.date)).toEqual(['2026-08-01', '2026-09-01', '2026-10-01', '2026-08-28', '2026-09-28']);
    expect(r.transactions[0]).toMatchObject({ id: 'rec-r-2026-08', amount: 390, type: 'Ausgabe', category: 'Miete' });
    expect(r.booked).toEqual([{ id: 'r', lastBooked: '2026-10' }, { id: 'abo', lastBooked: '2026-09' }]);
  });

  it('bucht nichts doppelt', () => {
    const r = dueRecurring([{ ...rent, lastBooked: '2026-09' }], [{ id: 'rec-r-2026-10' }], '2026-10-27');
    expect(r.transactions).toEqual([]);
    expect(r.booked).toEqual([{ id: 'r', lastBooked: '2026-10' }]);
    expect(dueRecurring([{ ...rent, paused: true }], [], '2026-10-27').transactions).toEqual([]);
  });

  it('bucht nicht, was schon vom Bankkonto kam', () => {
    const fromBank = { id: 'bank-x-1', type: rent.type, amount: rent.amount, date: '2026-10-02', bank: 'K1:a' };
    const r = dueRecurring([{ ...rent, lastBooked: '2026-09' }], [fromBank], '2026-10-27');
    expect(r.transactions).toEqual([]);
    expect(r.booked).toEqual([{ id: 'r', lastBooked: '2026-10' }]);
    // anderer Betrag oder zu weit weg: wird gebucht
    expect(dueRecurring([{ ...rent, lastBooked: '2026-09' }], [{ ...fromBank, amount: rent.amount + 1 }], '2026-10-27').transactions).toHaveLength(1);
    expect(dueRecurring([{ ...rent, lastBooked: '2026-09' }], [{ ...fromBank, date: '2026-10-20' }], '2026-10-27').transactions).toHaveLength(1);
  });

  it('nimmt in kurzen Monaten den letzten Tag', () => {
    expect(bookingDate({ day: 31 }, '2026-02')).toBe('2026-02-28');
    expect(bookingDate({ day: 31 }, '2028-02')).toBe('2028-02-29');
    expect(nextBooking({ ...rent, lastBooked: '2026-10' }, '2026-10-27')).toBe('2026-11-01');
    expect(nextBooking({ ...rent, day: 30, lastBooked: '2026-09' }, '2026-10-27')).toBe('2026-10-30');
  });
});

describe('Abos mit längerem Abstand und Kündigung', () => {
  it('bucht jährliche Abos nur einmal im Jahr', () => {
    const yearly = { ...rent, id: 'y', every: 12, start: '2025-11', day: 3, lastBooked: '2025-11' };
    expect(dueRecurring([yearly], [], '2026-10-27').transactions).toEqual([]);
    expect(dueRecurring([yearly], [], '2026-11-05').transactions.map((t) => t.date)).toEqual(['2026-11-03']);
    expect(nextBooking(yearly, '2026-01-10')).toBe('2026-11-03');
    expect(dueRecurring([{ ...rent, every: 3, start: '2026-08' }], [], '2026-12-02').transactions.map((t) => t.date)).toEqual(['2026-08-01', '2026-11-01']);
  });

  it('bucht nach „gekündigt zum“ nicht mehr', () => {
    const cancelled = { ...rent, endsOn: '2026-09-30' };
    expect(dueRecurring([cancelled], [], '2026-12-02').transactions.map((t) => t.date)).toEqual(['2026-08-01', '2026-09-01']);
    expect(nextBooking({ ...cancelled, lastBooked: '2026-09' }, '2026-09-10')).toBeNull();
  });
});

describe('Automatisch buchen', () => {
  it('ändert nur, wenn etwas fällig ist', () => {
    const data = { recurring: [rent], transactions: [] } as unknown as Parameters<typeof applyRecurring>[0];
    const next = applyRecurring(data, '2026-08-15');
    expect(next.transactions.length).toBe(1);
    expect(next.recurring[0].lastBooked).toBe('2026-08');
    expect(applyRecurring(next, '2026-08-20')).toBe(next);
  });
});

describe('Budget', () => {
  const txs = [
    tx({ category: 'Freizeit', amount: 73.6 }),
    tx({ category: 'Miete', amount: 390 }),
    tx({ type: 'Einnahme', category: 'Gehalt', amount: 620 }),
    tx({ category: 'Freizeit', amount: 50, date: '2026-09-30' }),
  ];
  it('rechnet Verfügbar und warnt ab 90 %', () => {
    const s = budgetStatus(txs, { budget: 1200, categoryBudgets: [{ category: 'Freizeit', amount: 80 }, { category: 'Studium', amount: 50 }] }, '2026-10', '2026-10-23');
    expect(s.available).toBeCloseTo(736.4);
    expect(s.daysLeft).toBe(8);
    expect(s.categories.map((c) => [c.category, c.warn])).toEqual([['Miete', false], ['Freizeit', true], ['Studium', false]]);
    expect(s.categories[1].share).toBeCloseTo(0.92);
  });
  it('nimmt ohne Budget den Saldo', () => {
    expect(budgetStatus(txs, { budget: 0, categoryBudgets: [] }, '2026-10', '2026-10-23').available).toBeCloseTo(156.4);
  });
});

describe('Satz und Kurve des Monats', () => {
  const txs = [
    tx({ amount: 400, date: '2026-10-01' }),
    tx({ amount: 60, date: '2026-10-20' }),
    tx({ type: 'Einnahme', amount: 1000, date: '2026-09-30' }),
    tx({ type: 'Einnahme', amount: 100, date: '2026-10-02' }),
  ];
  const with800 = { budget: 800, categoryBudgets: [] };
  const none = { budget: 0, categoryBudgets: [] };
  const line = (key: string, on: string, settings = with800, recurring: Recurring[] = []) => moneyLine(budgetStatus(txs, settings, key, on), key, on, monthForecast(txs, recurring, settings, on)).join(' ').replace(/\u00a0/g, ' ');

  it('sagt, was am Tag übrig ist', () => {
    expect(line('2026-10', '2026-10-22')).toBe('340 € übrig. Das sind 34 € am Tag bis zum 31.');
    expect(line('2026-10', '2026-10-31')).toBe('340 € übrig. Morgen beginnt ein neuer Monat.');
  });
  it('zieht ab, was fest noch abgeht', () => {
    expect(line('2026-10', '2026-10-22', with800, [{ ...rent, day: 28, amount: 140, start: '2026-10' }])).toBe('340 € übrig. Nach den festen Ausgaben sind das 20 € am Tag bis zum 31.');
    expect(line('2026-10', '2026-10-22', with800, [{ ...rent, day: 28, start: '2026-10' }])).toBe('340 € übrig. Bis zum 31. gehen aber noch 390 € für Festes ab.');
  });
  it('kennt überzogene, vergangene und kommende Monate', () => {
    expect(line('2026-10', '2026-10-22', { ...with800, budget: 400 })).toBe('60 € über dem Budget. Bis zum 31. sind es noch 9 Tage.');
    expect(line('2026-10', '2026-11-03')).toBe('340 € blieben übrig. Im Oktober hast du 460 € von 800 € ausgegeben.');
    expect(line('2026-12', '2026-11-03')).toBe('Dezember. Da ist noch nichts gebucht.');
    expect(line('2026-08', '2026-11-03')).toBe('Keine Buchungen. Im August steht nichts in Daywerk.');
  });
  it('nimmt ohne Budget den Kontostand', () => {
    expect(line('2026-10', '2026-10-22', none)).toBe('640 € auf dem Konto. Im Oktober hast du bisher 460 € ausgegeben.');
    expect(line('2026-10', '2026-11-03', none)).toBe('460 € ausgegeben. Dazu kamen im Oktober 100 € herein.');
  });
  it('zeichnet den Verlauf bis heute', () => {
    const c = moneyCurve(txs, with800, '2026-10', '2026-10-20');
    expect(c.count).toBe(32);
    expect(c.values.length).toBe(21);
    expect([c.values[0], c.values[1], c.values[19], c.values[20]]).toEqual([800, 400, 400, 340]);
    const konto = moneyCurve(txs, none, '2026-10', '2026-11-20').values;
    expect([konto[0], konto[1], konto[2], konto[31]]).toEqual([1000, 600, 700, 640]);
  });
  it('zieht spätere Buchungen in der Prognose nur einmal ab', () => {
    const later = [...txs, tx({ amount: 40, date: '2026-10-30' })];
    expect(monthForecast(later, [], with800, '2026-10-15').budgetLeft).toBe(800 - 400 - 60 - 40);
  });
  it('versteht Beträge in deutscher Schreibweise', () => {
    expect(['12,50', '12.50', '1.200,00', '1.200', '7 €', 'abc'].map(parseAmount)).toEqual([12.5, 12.5, 1200, 1200, 7, 0]);
  });
});

describe('Kontostand', () => {
  const txs = [
    tx({ type: 'Einnahme', amount: 1000, date: '2026-09-01' }),
    tx({ amount: 300, date: '2026-09-15' }),
    tx({ amount: 50, date: '2026-10-05' }),
    tx({ type: 'Einnahme', amount: 20, date: '2026-10-31' }),
  ];
  it('übernimmt den Stand vom Monatsende in den nächsten Monat', () => {
    expect(accountBalance(txs, [], '2026-09')).toEqual({ start: 0, end: 700, corrected: 0 });
    expect(accountBalance(txs, [], '2026-10')).toEqual({ start: 700, end: 670, corrected: 0 });
    expect(accountBalance(txs, [], '2026-11')).toEqual({ start: 670, end: 670, corrected: 0 });
  });
  it('korrigiert den Stand ohne Einnahme oder Ausgabe', () => {
    const c = balanceCorrection(txs, [], '2026-10', 1000.5, '2026-10-20');
    expect(c).toEqual({ date: '2026-10-20', amount: 330.5 });
    const list = [{ id: 'k', ...c! }];
    expect(accountBalance(txs, list, '2026-10')).toEqual({ start: 700, end: 1000.5, corrected: 330.5 });
    expect(accountBalance(txs, list, '2026-11').start).toBe(1000.5);
    const s = budgetStatus(txs, { budget: 0, categoryBudgets: [], balanceCorrections: list }, '2026-10', '2026-10-20');
    expect([s.income, s.spent, s.available]).toEqual([20, 50, -30]);
    expect(s.balance.end).toBe(1000.5);
  });
  it('bucht frühere Monate am Monatsletzten und lässt Gleiches weg', () => {
    expect(balanceCorrection(txs, [], '2026-09', 650, '2026-10-20')).toEqual({ date: '2026-09-30', amount: -50 });
    expect(balanceCorrection(txs, [], '2026-10', 670, '2026-10-20')).toBeNull();
  });
});

describe('CSV-Export', () => {
  it('schreibt deutsches Excel-Format und entschärft Formeln', () => {
    const csv = toCsv([tx({ description: '=HYPERLINK("x")', amount: 12.5, date: '2026-10-02' }), tx({ type: 'Einnahme', description: 'Job; Oktober', amount: 620, date: '2026-10-01' })]);
    expect(csv.startsWith('﻿Datum;Art;Beschreibung;Kategorie;Konto;Betrag\r\n')).toBe(true);
    const lines = csv.trim().split('\r\n');
    expect(lines[1]).toBe('01.10.2026;Einnahme;"Job; Oktober";Sonstiges;Giro;620,00');
    expect(lines[2]).toBe(`02.10.2026;Ausgabe;"'=HYPERLINK(""x"")";Sonstiges;Giro;-12,50`);
  });
});

describe('Monatsprognose', () => {
  it('rechnet Daueraufträge und den Alltagsschnitt bis zum Monatsende hoch', () => {
    const txs = [
      tx({ type: 'Einnahme', amount: 1000, date: '2026-09-01' }),
      // 90 Tage lang Alltag: 9 × 30 € = 270 € → 3 € pro Tag
      ...Array.from({ length: 9 }, (_, i) => tx({ amount: 30, date: `2026-${String(9 + Math.floor(i / 4)).padStart(2, '0')}-${String(10 + (i % 4) * 4).padStart(2, '0')}` })),
      tx({ id: 'rec-r-2026-10', description: 'Miete', amount: 390, date: '2026-10-01' }),
      tx({ amount: 50, date: '2026-10-29', potId: 'p' }),
    ];
    const abo: Recurring = { ...rent, id: 'abo', description: 'Handy', amount: 15, day: 28 };
    const f = monthForecast(txs, [rent, abo], { budget: 0, categoryBudgets: [] }, '2026-10-20');
    expect(f.daysLeft).toBe(11);
    // Schon eingetragene spätere Buchung (hier in den Spartopf) zählt nicht zu „jetzt“, sondern zu „kommt noch“
    expect(f.upcoming.map((u) => [u.description, u.amount, u.date])).toEqual([['', 30, '2026-10-22'], ['Handy', 15, '2026-10-28'], ['', 50, '2026-10-29']]);
    expect(f.now).toBe(balanceUntil(txs, [], '2026-10-20'));
    expect(f.perDay).toBeGreaterThan(0);
    expect(f.end).toBe(Math.round((f.now - 30 - 15 - 50 - f.variable) * 100) / 100);
  });

  it('schätzt ohne genug Verlauf keine Alltagsausgaben', () => {
    const f = monthForecast([tx({ date: '2026-10-15' })], [], { budget: 300, categoryBudgets: [] }, '2026-10-20');
    expect(f.variable).toBe(0);
    expect(f.budgetLeft).toBe(290);
  });
});
