import { describe, expect, it } from 'vitest';
import type { Cigarette } from '../types';
import {
  cigaretteAt, daySeries, durationLabel, factOfDay, FACTS, hourHistogram, lastCigarette, longestBreak, milestoneProgress,
  ashtrayLine, cigaretteLength, moneyEquivalents, monthSeries, nicotineCurve, resolveCigaretteActions, widgetSmoking, peakHour, personalFacts, pricePer, smokingHint, smokingSettings, smokingStats, weekdayAverages, weekStart,
} from './smoking';

let n = 0;
const cig = (date: string, time = '12:00'): Cigarette => ({ id: `c${n++}`, date, time });
const many = (date: string, count: number) => Array.from({ length: count }, (_, i) => cig(date, `${String(8 + i).padStart(2, '0')}:00`));
const s = smokingSettings();

describe('Zigaretten-Zähler', () => {
  it('rechnet den Preis pro Stück', () => {
    expect(pricePer(s)).toBeCloseTo(0.45);
    expect(pricePer({ ...s, perPack: 0 })).toBe(0);
  });

  it('trägt mit Datum und Uhrzeit ein', () => {
    expect(cigaretteAt(new Date(2026, 10, 28, 9, 5))).toEqual({ date: '2026-11-28', time: '09:05' });
  });

  it('zählt Tage, Wochen und Monate', () => {
    // 28.11.2026 ist ein Samstag, die Woche beginnt am Montag, 23.11.
    expect(weekStart('2026-11-28')).toBe('2026-11-23');
    const logs = [...many('2026-11-28', 3), ...many('2026-11-27', 5), ...many('2026-11-23', 2), ...many('2026-11-20', 4), ...many('2026-10-31', 1)];
    const st = smokingStats(logs, '2026-11-28', s);
    expect(st.today).toBe(3);
    expect(st.yesterday).toBe(5);
    expect(st.week).toBe(10);
    expect(st.lastWeek).toBe(4);
    expect(st.month).toBe(14);
    expect(st.total).toBe(15);
    expect(st.costToday).toBeCloseTo(1.35);
    expect(st.lifeMinutes).toBe(300);
  });

  it('nimmt für den Schnitt nur Tage seit dem ersten Eintrag', () => {
    const logs = [...many('2026-11-26', 6), ...many('2026-11-27', 4)];
    const st = smokingStats(logs, '2026-11-28', s);
    expect(st.avg7).toBe(5);
    expect(st.trend).toBeNull();
    expect(st.trackedDays).toBe(3);
  });

  it('zeigt den Trend gegenüber der Vorwoche', () => {
    const logs: Cigarette[] = [];
    for (let i = 1; i <= 14; i++) {
      const d = new Date(2026, 10, 28 - i);
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      logs.push(...many(date, i <= 7 ? 8 : 10));
    }
    const st = smokingStats(logs, '2026-11-28', s);
    expect(st.avg7).toBe(8);
    expect(st.prevAvg7).toBe(10);
    expect(st.trend).toBe(-20);
  });

  it('zählt Tage im Limit und das Gesparte', () => {
    const logs = [...many('2026-11-25', 9), ...many('2026-11-26', 4), ...many('2026-11-27', 5), ...many('2026-11-28', 2)];
    const st = smokingStats(logs, '2026-11-28', { ...s, limit: 5, baseline: 10 });
    expect(st.streak).toBe(3);
    // 4 Tage × 10 früher = 40, geraucht 20 → 20 × 0,45 €
    expect(st.saved).toBeCloseTo(9);
    expect(smokingStats(logs, '2026-11-28', s).streak).toBeNull();
    expect(smokingStats(logs, '2026-11-28', { ...s, limit: 1 }).streak).toBe(0);
  });

  it('baut Tages- und Monatsreihen', () => {
    const logs = [...many('2026-11-28', 2), ...many('2026-11-26', 1), ...many('2026-10-03', 3)];
    expect(daySeries(logs, '2026-11-28', 3)).toEqual([{ date: '2026-11-26', count: 1 }, { date: '2026-11-27', count: 0 }, { date: '2026-11-28', count: 2 }]);
    const ms = monthSeries(logs, '2026-11-28', 3);
    expect(ms.map((m) => m.month)).toEqual(['2026-09', '2026-10', '2026-11']);
    expect(ms.map((m) => m.count)).toEqual([0, 3, 3]);
    expect(ms[2].days).toBe(28);
    expect(ms[1].days).toBe(31);
  });

  it('findet die letzte Zigarette und die längste Pause', () => {
    const logs = [cig('2026-11-27', '22:00'), cig('2026-11-28', '07:30'), cig('2026-11-28', '09:00')];
    expect(lastCigarette(logs)).toEqual(new Date(2026, 10, 28, 9, 0));
    expect(lastCigarette([])).toBeNull();
    expect(longestBreak(logs, '2026-11-01')).toBe(9.5 * 3600_000);
  });

  it('beschriftet Zeitspannen', () => {
    expect(durationLabel(42 * 60_000)).toBe('42 Min.');
    expect(durationLabel((2 * 60 + 14) * 60_000)).toBe('2:14 Std.');
    expect(durationLabel((24 + 5) * 3600_000)).toBe('1 Tag 5 Std.');
  });

  it('verteilt auf Stunden und Wochentage', () => {
    const logs = [cig('2026-11-27', '08:10'), cig('2026-11-27', '08:50'), cig('2026-11-26', '20:00')];
    const bins = hourHistogram(logs, '2026-11-01');
    expect(bins[8]).toBe(2);
    expect(peakHour(bins)).toBe(8);
    expect(peakHour(Array(24).fill(0))).toBeNull();
    const wd = weekdayAverages(logs, '2026-11-28', 1);
    expect(wd[4]).toBe(2); // Freitag
    expect(wd[3]).toBe(1); // Donnerstag
  });

  it('halbiert das Nikotin alle zwei Stunden', () => {
    const logs = [cig('2026-11-28', '08:00')];
    const curve = nicotineCurve(logs, new Date(2026, 10, 28, 8, 0), new Date(2026, 10, 28, 12, 0), 120);
    expect(curve.map((p) => p.level)).toEqual([1, 0.5, 0.25]);
  });

  it('zeigt die Erholung seit der letzten Zigarette', () => {
    expect(milestoneProgress(10 * 60_000)).toMatchObject({ reached: 0, share: 0.5 });
    const p = milestoneProgress(13 * 3600_000);
    expect(p.reached).toBe(2);
    expect(p.next?.label).toBe('1 Tag');
    expect(milestoneProgress(20 * 365 * 86_400_000)).toMatchObject({ next: null, share: 1 });
  });

  it('wechselt die Fakten täglich und rechnet eigene', () => {
    expect(FACTS).toContain(factOfDay('2026-11-28'));
    expect(factOfDay('2026-11-28')).not.toBe(factOfDay('2026-11-29'));
    const logs = many('2026-11-27', 10);
    const facts = personalFacts(smokingStats(logs, '2026-11-28', s), s);
    expect(facts[0]).toContain('Zigaretten im Jahr');
    expect(personalFacts(smokingStats([], '2026-11-28', s), s)).toEqual([]);
  });

  it('meldet den Stand für die Bereiche-Kachel', () => {
    const logs = many('2026-11-28', 3);
    expect(smokingHint(logs, '2026-11-28', s)).toBe('3 heute');
    expect(smokingHint(logs, '2026-11-28', { ...s, limit: 8 })).toBe('3 von 8 heute');
    expect(smokingHint([], '2026-11-28', s)).toBeNull();
  });

  it('legt den Stand für das Widget ab', () => {
    const logs = [cig('2026-11-28', '09:00'), cig('2026-11-28', '07:00'), cig('2026-11-26', '20:00')];
    const w = widgetSmoking(logs, { ...s, limit: 6 }, '2026-11-28')!;
    expect(w.today).toBe(2);
    expect(w.week).toEqual([0, 0, 0, 0, 1, 0, 2]);
    expect(w.lastAt).toBe(new Date(2026, 10, 28, 9, 0).getTime());
    expect(w.limit).toBe(6);
    expect(w.price).toBe(0.45);
    expect(widgetSmoking([], undefined, '2026-11-28')).toBeNull();
    expect(widgetSmoking([], s, '2026-11-28')?.today).toBe(0);
  });

  it('übernimmt Tipps aus dem Widget der Reihe nach', () => {
    const logs = [{ id: 'a', date: '2026-11-28', time: '08:00' }, { id: 'b', date: '2026-11-28', time: '10:00' }];
    const at = (h: number, m = 0) => new Date(2026, 10, 28, h, m).getTime();
    // +1 um 12:00, − (nimmt die gerade getippte), − (nimmt b), +1 um 12:30
    const ops = resolveCigaretteActions(logs, [
      { done: true, day: '2026-11-28', at: at(12) },
      { done: false, day: '2026-11-28', at: at(12, 1) },
      { done: false, day: '2026-11-28', at: at(12, 2) },
      { done: true, day: '2026-11-28', at: at(12, 30) },
    ]);
    expect(ops).toEqual([
      { op: 'remove', collection: 'cigarettes', id: 'b' },
      { op: 'add', collection: 'cigarettes', item: { date: '2026-11-28', time: '12:30' } },
    ]);
    expect(resolveCigaretteActions([], [{ done: false, day: '2026-11-28', at: at(9) }])).toEqual([]);
  });
});

describe('Spaß mit Zahlen', () => {
  it('hat für jeden Aschenbecher einen Spruch', () => {
    expect(ashtrayLine(0, 0)).toContain('Blitzblank');
    expect(ashtrayLine(9, 8)).toContain('1 über dem Limit');
    expect(ashtrayLine(8, 8)).toContain('Limit');
    expect(ashtrayLine(20, 0)).toContain('Urlaub');
  });
  it('rechnet Geld in Döner um', () => {
    const doener = moneyEquivalents(30).find((e) => e.thing.key === 'doener');
    expect(doener?.count).toBe(4);
  });
  it('legt alle Zigaretten aneinander', () => {
    const l = cigaretteLength(500);
    expect(l.meters).toBeCloseTo(42);
    expect(l.passed?.key).toBe('wal');
    expect(l.next?.key).toBe('feld');
    expect(l.share).toBeCloseTo(0.4);
    expect(cigaretteLength(0)).toMatchObject({ passed: null, times: 0 });
  });
});

import { smokingLine } from './smoking';

describe('Satz oben auf der Rauchen-Seite', () => {
  const now = new Date(2026, 11, 23, 12, 0);
  it('sagt, wie viele und wie lange die letzte her ist', () => {
    expect(smokingLine(4, 0, new Date(2026, 11, 23, 10, 40), now)).toEqual(['Vier heute.', 'Die letzte ist 1:20 Stunden her.']);
    expect(smokingLine(4, 7, new Date(2026, 11, 23, 11, 59, 40), now)[1]).toBe('Die letzte ist gerade eben gewesen, noch drei bis zum Limit.');
    expect(smokingLine(8, 7, new Date(2026, 11, 23, 11, 30), now)[1]).toBe('Die letzte ist 30 Minuten her, eine über dem Limit.');
    expect(smokingLine(0, 0, new Date(2026, 11, 20, 12, 0), now)).toEqual(['Heute noch keine.', 'Die letzte ist 3 Tage her.']);
  });
  it('kennt den leeren Anfang', () => expect(smokingLine(0, 0, null, now)[0]).toBe('Noch keine gezählt.'));
});
