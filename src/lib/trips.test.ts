import { describe, expect, it } from 'vitest';
import type { Trip } from '../types';
import { applyTemplate, nextTrip, phaseLabel, tripLine, tripRange, tripsLine, PACK_TEMPLATES, packSections, sortLegs, tripBudget, tripDays, tripPhase } from './trips';

const trip = (p: Partial<Trip> = {}): Trip => ({ id: 't', title: 'Lissabon', start: '2026-11-12', end: '2026-11-16', cover: '', budget: 350, legs: [], packing: [], note: '', ...p });

describe('Reisen', () => {
  it('kennt Countdown, Reisetage und Ende', () => {
    expect(tripPhase(trip(), '2026-10-28')).toEqual({ phase: 'bald', days: 15 });
    expect(tripPhase(trip(), '2026-11-13')).toEqual({ phase: 'unterwegs', days: 2 });
    expect(tripPhase(trip(), '2026-11-20').phase).toBe('vorbei');
    expect(tripDays(trip())).toBe(5);
  });

  it('rechnet das Reisebudget pro Tag', () => {
    const txs = [{ tripId: 't', type: 'Ausgabe' as const, amount: 120 }, { tripId: 't', type: 'Ausgabe' as const, amount: 50 }, { tripId: 'x', type: 'Ausgabe' as const, amount: 99 }];
    expect(tripBudget(trip(), txs, '2026-10-28')).toEqual({ spent: 170, left: 180, perDay: 36 });
    expect(tripBudget(trip(), txs, '2026-11-15').perDay).toBe(90);
  });

  it('übernimmt Vorlagen ohne Doppelte und sortiert Abschnitte', () => {
    let n = 0;
    const packing = applyTemplate([{ id: 'x', title: 'personalausweis', section: 'Dokumente', done: true }], PACK_TEMPLATES[0], () => `id${n++}`);
    expect(packing.filter((p) => p.title.toLowerCase() === 'personalausweis')).toHaveLength(1);
    expect(packSections(packing).map((s) => s.section)).toEqual(['Dokumente', 'Kleidung', 'Hygiene', 'Technik']);
  });

  it('sortiert Etappen und findet die nächste Reise', () => {
    const legs = sortLegs([
      { id: 'b', kind: 'flug', title: 'Rückflug', date: '2026-11-16', time: '18:15', detail: '' },
      { id: 'c', kind: 'unterkunft', title: 'Hostel', date: '2026-11-12', time: '', detail: '' },
      { id: 'a', kind: 'flug', title: 'Hinflug', date: '2026-11-12', time: '07:40', detail: '' },
    ]);
    expect(legs.map((l) => l.id)).toEqual(['a', 'c', 'b']);
    expect(nextTrip([trip({ id: 'alt', start: '2026-01-01', end: '2026-01-03' }), trip(), trip({ id: 'spaet', start: '2027-02-01', end: '2027-02-05' })], '2026-10-28')?.id).toBe('t');
  });
});

describe('Texte rund um Reisen', () => {
  const trip = { id: 'r', title: 'Lissabon', start: '2027-03-12', end: '2027-03-16', cover: '', budget: 0, legs: [], note: '', packing: [] as { id: string; title: string; section: string; done: boolean }[] };
  it('schreibt den Zeitraum aus', () => {
    expect(tripRange(trip)).toBe('12. bis 16. März 2027');
    expect(tripRange({ start: '2026-12-28', end: '2027-01-02' })).toBe('28. Dezember bis 2. Januar 2027');
    expect(tripRange({ start: '2027-03-12', end: '2027-03-12' })).toBe('12. März 2027');
  });
  it('sagt, wo die Reise steht', () => {
    expect(phaseLabel(trip, '2027-03-11')).toBe('morgen');
    expect(phaseLabel(trip, '2027-03-13')).toBe('Tag 2 von 5');
    expect(tripLine(trip, '2027-03-02')).toEqual(['In 10 Tagen geht es los.', 'Die Packliste ist noch leer.']);
    expect(tripLine({ ...trip, packing: [{ id: 'a', title: 'Pass', section: 'Dokumente', done: false }] }, '2027-03-11')).toEqual(['Morgen geht es los.', 'Eine Sache fehlt noch im Koffer.']);
    expect(tripLine(trip, '2027-03-16')[1]).toBe('Heute geht es zurück.');
    expect(tripLine(trip, '2027-03-17')).toEqual(['Schon vorbei.', 'Seit gestern wieder da.']);
  });
  it('nennt oben die nächste Reise', () => {
    expect(tripsLine([], '2027-03-01')[0]).toBe('Gerade nichts geplant.');
    expect(tripsLine([trip], '2027-03-02')[0]).toBe('Lissabon ist in 10 Tagen.');
    expect(tripsLine([trip], '2027-03-12')).toEqual(['Du bist unterwegs.', 'Lissabon, Tag 1 von 5.']);
  });
});
