import { describe, expect, it } from 'vitest';
import type { Transaction } from '../types';
import {
  accountKey, bankError, bankTxId, daysLeft, describe as describeTx, dueForSync, fetchFrom, guessCategory, importBankTxs, linkAccounts, maskIban, normalizeBankTx, parseBankReturn,
  pruneSeen, sameAccount, type BankTx, type RawBankTx,
} from './bank';

const raw = (over: Partial<RawBankTx> = {}): RawBankTx => ({
  entry_reference: 'E1',
  transaction_amount: { amount: '12.34', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  status: 'BOOK',
  booking_date: '2026-11-20',
  creditor: { name: 'REWE Markt GmbH' },
  debtor: { name: 'Anton' },
  remittance_information: ['REWE SAGT DANKE', '1234'],
  ...over,
});

describe('normalizeBankTx', () => {
  it('liest Ausgaben und Einnahmen', () => {
    expect(normalizeBankTx(raw(), 'K1')).toEqual({ ref: 'K1:E1', date: '2026-11-20', type: 'Ausgabe', amount: 12.34, name: 'REWE Markt GmbH', text: 'REWE SAGT DANKE 1234', booked: true });
    const income = normalizeBankTx(raw({ credit_debit_indicator: 'CRDT', debtor: { name: 'Uni Hamburg' }, status: 'PDNG' }), 'K1')!;
    expect(income.type).toBe('Einnahme');
    expect(income.name).toBe('Uni Hamburg');
    expect(income.booked).toBe(false);
  });

  it('nimmt ohne Kennung einen stabilen Fingerabdruck', () => {
    const a = normalizeBankTx(raw({ entry_reference: null, transaction_id: null }), 'K1')!;
    const b = normalizeBankTx(raw({ entry_reference: undefined }), 'K1')!;
    expect(a.ref).toBe(b.ref);
    expect(a.ref).not.toBe('K1:');
    expect(normalizeBankTx(raw({ entry_reference: null, transaction_amount: { amount: '12.35' } }), 'K1')!.ref).not.toBe(a.ref);
  });

  it('verwirft Umsätze ohne Betrag oder Datum', () => {
    expect(normalizeBankTx(raw({ transaction_amount: { amount: 'x' } }), 'K1')).toBeNull();
    expect(normalizeBankTx(raw({ booking_date: null, value_date: null }), 'K1')).toBeNull();
    expect(normalizeBankTx(raw({ booking_date: null, value_date: '2026-11-21' }), 'K1')?.date).toBe('2026-11-21');
  });
});

describe('Beschreibung und Kategorie', () => {
  it('macht Händlernamen lesbar', () => {
    expect(describeTx({ name: 'REWE Markt GmbH', text: '' })).toBe('REWE Markt');
    expect(describeTx({ name: 'PayPal Europe S.a.r.l. et Cie S.C.A', text: '1043 PP.1234 PayPal Ihr Einkauf bei Spotify AB, Artikel 1' })).toBe('Spotify AB');
    expect(describeTx({ name: '', text: 'Miete Dezember' })).toBe('Miete Dezember');
    expect(describeTx({ name: 'DB VERTRIEB GMBH', text: '' })).toBe('Db Vertrieb');
  });

  it('rät die Kategorie, am liebsten wie beim letzten Mal', () => {
    const tx = (name: string, text = '', type: 'Ausgabe' | 'Einnahme' = 'Ausgabe') => ({ name, text, type });
    expect(guessCategory(tx('REWE Markt GmbH'), [])).toBe('Lebensmittel');
    expect(guessCategory(tx('DB Vertrieb GmbH'), [])).toBe('Mobilität');
    expect(guessCategory(tx('Spotify AB'), [])).toBe('Abos');
    expect(guessCategory(tx('Muster GmbH', 'Gehalt November', 'Einnahme'), [])).toBe('Gehalt');
    expect(guessCategory(tx('Muster GmbH', 'Gehalt November'), [])).toBe('Sonstiges');
    expect(guessCategory(tx('Café Klatsch'), [{ description: 'Café Klatsch', category: 'Freizeit', type: 'Ausgabe' }])).toBe('Freizeit');
  });
});

describe('importBankTxs', () => {
  const bt = (ref: string, date: string, amount: number, over: Partial<BankTx> = {}): BankTx => ({ ref, date, type: 'Ausgabe', amount, name: 'REWE Markt GmbH', text: '', booked: true, ...over });
  const manual = (id: string, date: string, amount: number, over: Partial<Transaction> = {}): Transaction => ({ id, type: 'Ausgabe', description: 'Einkauf', amount, category: 'Lebensmittel', account: 'Girokonto', date, ...over });

  it('legt neue Buchungen an und merkt sie sich', () => {
    const r = importBankTxs([bt('K1:a', '2026-11-20', 12.34), bt('K1:b', '2026-11-21', 3, { booked: false })], [], { account: 'Girokonto', since: '2026-11-01', seen: {} });
    expect(r.add).toEqual([{ id: bankTxId('K1:a'), type: 'Ausgabe', description: 'REWE Markt', amount: 12.34, category: 'Lebensmittel', account: 'Girokonto', date: '2026-11-20', bank: 'K1:a' }]);
    expect(r.seen).toEqual({ 'K1:a': '2026-11-20' });
  });

  it('verknüpft statt doppelt zu buchen, wenn es schon eine Buchung von Hand gibt', () => {
    const r = importBankTxs(
      [bt('K1:a', '2026-11-20', 12.34), bt('K1:b', '2026-11-20', 12.34)],
      [manual('m1', '2026-11-18', 12.34), manual('m2', '2026-11-10', 12.34)],
      { account: 'Girokonto', since: '2026-11-01', seen: {} },
    );
    expect(r.link).toEqual([{ id: 'm1', bank: 'K1:a' }]);
    expect(r.add.map((t) => t.bank)).toEqual(['K1:b']);
  });

  it('holt gelöschte, alte oder schon verknüpfte Umsätze nicht noch einmal', () => {
    const r = importBankTxs(
      [bt('K1:a', '2026-11-20', 5), bt('K1:old', '2026-10-30', 5), bt('K1:c', '2026-11-22', 7)],
      [manual('m1', '2026-11-22', 7, { bank: 'K1:c' })],
      { account: 'Girokonto', since: '2026-11-01', seen: { 'K1:a': '2026-11-20' } },
    );
    expect(r.add).toEqual([]);
    expect(r.link).toEqual([]);
  });
});

describe('Abruf', () => {
  it('holt ab einige Tage vor dem letzten Abruf, nie vor dem Start und höchstens 90 Tage zurück', () => {
    expect(fetchFrom({ since: '2026-11-01' }, '2026-11-29')).toBe('2026-11-01');
    expect(fetchFrom({ since: '2026-11-01', lastSync: '2026-11-28T10:00:00Z' }, '2026-11-29')).toBe('2026-11-21');
    expect(fetchFrom({ since: '2026-11-25', lastSync: '2026-11-28T10:00:00Z' }, '2026-11-29')).toBe('2026-11-25');
    expect(fetchFrom({ since: '2026-01-01' }, '2026-11-29')).toBe('2026-08-31');
  });

  it('holt nach einem unvollständigen Abruf wieder ab demselben Tag', () => {
    expect(fetchFrom({ since: '2026-11-01', lastSync: '2026-11-28T10:00:00Z', resumeFrom: '2026-11-05' }, '2026-11-29')).toBe('2026-11-05');
    expect(fetchFrom({ since: '2026-11-10', lastSync: '2026-11-28T10:00:00Z', resumeFrom: '2026-11-05' }, '2026-11-29')).toBe('2026-11-10');
  });

  it('ruft automatisch höchstens alle 6 Stunden ab', () => {
    const acc = { uid: 'K1', connection: 'v', label: 'Giro', iban: '', account: 'Girokonto', enabled: true, since: '2026-11-01' };
    const now = Date.parse('2026-11-29T12:00:00Z');
    expect(dueForSync({ accounts: [acc], seen: {} }, now)).toBe(true);
    expect(dueForSync({ accounts: [{ ...acc, lastSync: '2026-11-29T08:00:00Z' }], seen: {} }, now)).toBe(false);
    expect(dueForSync({ accounts: [{ ...acc, lastSync: '2026-11-29T05:00:00Z' }], seen: {} }, now)).toBe(true);
    expect(dueForSync({ accounts: [{ ...acc, enabled: false }], seen: {} }, now)).toBe(false);
    expect(dueForSync(undefined, now)).toBe(false);
  });

  it('vergisst verarbeitete Umsätze nach 120 Tagen', () => {
    expect(pruneSeen({ a: '2026-11-01', b: '2026-07-01' }, '2026-11-29')).toEqual({ a: '2026-11-01' });
  });
});

describe('Konten verbinden', () => {
  const konto = (uid: string, iban = 'DE12 3456 7890 1234 5678 90', hash?: string) => ({ uid, iban, name: 'Girokonto', waehrung: 'EUR', ...(hash ? { hash } : {}) });

  it('legt neue Konten aktiv ab Monatsanfang an', () => {
    const r = linkAccounts(undefined, { id: 'v1', konten: [konto('K1', 'DE11', 'h1')] }, '2026-11-29');
    expect(r.accounts).toEqual([{ uid: 'K1', connection: 'v1', label: 'Girokonto', iban: 'DE11', account: 'Girokonto', enabled: true, since: '2026-11-01', hash: 'h1' }]);
  });

  it('erkennt beim Neu-Verbinden dasselbe Konto und behält die Kennung der Umsätze', () => {
    const first = linkAccounts(undefined, { id: 'v1', konten: [konto('K1')] }, '2026-11-29');
    const tuned = { ...first, accounts: [{ ...first.accounts[0], account: 'Bank', lastSync: '2026-11-29T08:00:00Z' }], seen: { 'K1:a': '2026-11-20' } };
    const again = linkAccounts(tuned, { id: 'v2', konten: [konto('K9', 'DE12345678901234567890')] }, '2027-02-27');
    expect(again.accounts).toHaveLength(1);
    expect(again.accounts[0]).toMatchObject({ uid: 'K9', key: 'K1', connection: 'v2', account: 'Bank', since: '2026-11-01', lastSync: '2026-11-29T08:00:00Z' });
    expect(accountKey(again.accounts[0])).toBe('K1');
    expect(again.seen).toEqual({ 'K1:a': '2026-11-20' });
    // Ein drittes Mal: die feste Kennung bleibt die erste
    expect(accountKey(linkAccounts(again, { id: 'v3', konten: [konto('K10')] }, '2027-05-01').accounts[0])).toBe('K1');
  });

  it('vergleicht lieber über den Hash als über die IBAN', () => {
    const a = { uid: 'K1', iban: 'DE11', hash: 'h1' };
    expect(sameAccount(a, konto('K2', '', 'h1'))).toBe(true);
    expect(sameAccount(a, konto('K2', 'DE11', 'h2'))).toBe(false);
    expect(sameAccount({ uid: 'K1', iban: 'de 11' }, konto('K2', 'DE11', 'h2'))).toBe(true);
    expect(sameAccount({ uid: 'K1', iban: '' }, konto('K2', ''))).toBe(false);
    expect(sameAccount({ uid: 'K1', iban: '' }, konto('K1', ''))).toBe(true);
  });

  it('ordnet zwei Konten derselben Bank nicht demselben Eintrag zu', () => {
    const first = linkAccounts(undefined, { id: 'v1', konten: [konto('K1', 'DE11'), konto('K2', 'DE22')] }, '2026-11-29');
    const again = linkAccounts(first, { id: 'v2', konten: [konto('K8', 'DE22'), konto('K9', 'DE11'), konto('K7', 'DE33')] }, '2026-12-02');
    expect(again.accounts.map((a) => [a.uid, accountKey(a), a.connection])).toEqual([
      ['K9', 'K1', 'v2'],
      ['K8', 'K2', 'v2'],
      ['K7', 'K7', 'v2'],
    ]);
    expect(again.accounts[2].since).toBe('2026-12-01');
  });
});

describe('Rückkehr von der Bank', () => {
  it('liest Web- und App-Rückkehr', () => {
    expect(parseBankReturn('https://pixeltoni.github.io/AntonOS/?bank_code=abc&bank_state=web.1#/finanzen')).toEqual({ code: 'abc', state: 'web.1', error: undefined });
    expect(parseBankReturn('antonos://bank?code=abc&state=app.1')).toEqual({ code: 'abc', state: 'app.1', error: undefined });
    expect(parseBankReturn('antonos://bank?error=access_denied&state=app.1')?.error).toBe('access_denied');
    expect(parseBankReturn('https://pixeltoni.github.io/AntonOS/?code=abc')).toBeNull();
    expect(parseBankReturn('antonos://spotify-callback?code=abc')).toBeNull();
  });
});

it('Kleinkram', () => {
  expect(maskIban('DE12 3456 7890 1234 5678 90')).toBe('DE12 3456 … 7890');
  expect(daysLeft('2026-12-09T12:00:00Z', Date.parse('2026-11-29T12:00:00Z'))).toBe(10);
  expect(bankError('abgelaufen')).toMatch(/neu/);
  expect(bankError(undefined, 404)).toMatch(/noch nicht veröffentlicht/);
});
