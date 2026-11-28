import { describe, expect, it } from 'vitest';
import type { Task, Transaction, WakeLog, Workout } from '../types';
import {
  BLOCK_M, busyLine, candleBurn, doneCount, doneSince, filmLine, gardenLine, HEIGHTS, insteadOf, liftedBetween, liftLine, measure, monthMoney,
  pigLine, plantStage, sheepLine, sleeperMood, snoozeBank, snoozeLine, stepsKm, timesLabel, towerLine, walked, walkLine, weekLoad, weekVerdict, WEIGHTS,
} from './fun';

describe('Maßstab', () => {
  it('ordnet Werte zwischen zwei Vergleichsgrößen ein', () => {
    const m = measure(12480, WEIGHTS);
    expect(m.passed?.key).toBe('elefant');
    expect(m.times).toBeCloseTo(2.08);
    expect(m.next?.key).toBe('tram');
    expect(m.share).toBeCloseTo(12480 / 40000);
  });
  it('kommt mit kleinen und riesigen Werten klar', () => {
    expect(measure(10, WEIGHTS).passed).toBeNull();
    const big = measure(1e9, WEIGHTS);
    expect(big.next).toBeNull();
    expect(big.share).toBe(1);
  });
  it('rundet Mal-Angaben freundlich', () => {
    expect(timesLabel(2.08)).toBe('2');
    expect(timesLabel(1.46)).toBe('1,4');
    expect(timesLabel(12.9)).toBe('12');
  });
});

const workout = (date: string, sets: { weight: number; reps: number }[], done = true): Workout => ({
  id: date + sets.length, title: 'Push', type: 'Krafttraining', date, done, notes: '',
  exercises: [{ exerciseId: 'x', name: 'Bank', sets }],
});

describe('Training', () => {
  it('summiert Gewicht mal Wiederholungen nur für erledigte Trainings im Zeitraum', () => {
    const w = [
      workout('2026-11-23', [{ weight: 60, reps: 10 }, { weight: 0, reps: 20 }]),
      workout('2026-11-24', [{ weight: 100, reps: 5 }], false),
      workout('2026-11-10', [{ weight: 100, reps: 5 }]),
    ];
    const l = liftedBetween(w, '2026-11-23', '2026-11-29');
    expect(l.kg).toBe(600);
    expect(l.bodyReps).toBe(20);
    expect(l.sets).toBe(2);
  });
  it('hat Sprüche für jede Stufe', () => {
    expect(liftLine(measure(0, WEIGHTS))).toMatch(/Hanteln/);
    expect(liftLine(measure(12000, WEIGHTS))).toMatch(/Elefanten/);
  });
});

describe('Gewohnheiten', () => {
  it('lässt Pflanzen mit der Serie wachsen', () => {
    expect(plantStage(0, false)).toBe('samen');
    expect(plantStage(0, true)).toBe('welk');
    expect(plantStage(2, true)).toBe('keim');
    expect(plantStage(5, true)).toBe('busch');
    expect(plantStage(20, true)).toBe('blume');
    expect(plantStage(40, true)).toBe('baum');
  });
  it('spricht über die beste und die welke Pflanze', () => {
    const line = gardenLine([{ name: 'Lesen', stage: 'blume' }, { name: 'Dehnen', stage: 'welk' }]);
    expect(line).toContain('„Lesen“ ist eine Sonnenblume');
    expect(line).toContain('Dehnen');
    expect(gardenLine([])).toMatch(/Beet/);
  });
});

const tx = (p: Partial<Transaction>): Transaction => ({ id: Math.random().toString(36), type: 'Ausgabe', description: '', amount: 0, category: 'Essen', account: '', date: '2026-11-10', ...p });

describe('Finanzen', () => {
  it('rechnet den Monat ohne Spartopf-Buchungen und findet die größte freie Kategorie', () => {
    const m = monthMoney([
      tx({ type: 'Einnahme', amount: 1000, category: 'Gehalt' }),
      tx({ amount: 600, category: 'Wohnen', id: 'rec-miete-2026-11' }),
      tx({ amount: 96, category: 'Lieferdienst' }),
      tx({ amount: 40, category: 'Essen' }),
      tx({ amount: 300, category: 'Miete' }),
      tx({ amount: 200, category: 'Sparen', potId: 'p1' }),
      tx({ amount: 999, category: 'Lieferdienst', date: '2026-10-01' }),
    ], '2026-11');
    expect(m.income).toBe(1000);
    expect(m.expenses).toBe(1036);
    expect(m.net).toBe(-36);
    expect(m.mood).toBe('traurig');
    expect(m.top).toEqual({ category: 'Lieferdienst', amount: 96 });
    expect(pigLine(m)).toMatch(/traurig/);
  });
  it('ist traurig bei Minus und rechnet in Döner um', () => {
    const m = monthMoney([tx({ type: 'Einnahme', amount: 100 }), tx({ amount: 150 })], '2026-11');
    expect(m.mood).toBe('traurig');
    expect(insteadOf(96).find((x) => x.thing.key === 'doener')?.count).toBe(12);
    expect(insteadOf(1)).toEqual([]);
  });
});

describe('Fokus', () => {
  it('vergleicht Fokus-Zeit mit Filmen', () => {
    expect(filmLine(0)).toMatch(/Popcorn/);
    expect(filmLine(200)).toContain('Titanic');
    expect(filmLine(600)).toContain('Herr der Ringe');
    expect(filmLine(150)).toMatch(/Spielfilm/);
  });
  it('begrenzt die Kerze', () => {
    expect(candleBurn(-1)).toBe(0);
    expect(candleBurn(2)).toBe(1);
  });
});

const wake = (date: string, snoozes: number, late: number): WakeLog => {
  const ringAt = new Date(`${date}T07:00`).getTime();
  return { id: date, date, alarmId: 'a', ringAt, offAt: ringAt + late * 60_000, snoozes };
};

describe('Wecker', () => {
  it('führt das Schlummer-Konto', () => {
    const logs = [wake('2026-10-30', 0, 1), wake('2026-11-01', 0, 1), wake('2026-11-02', 3, 27), wake('2026-11-03', 0, 2), wake('2026-11-04', 0, 1)];
    const b = snoozeBank(logs, '2026-11-01');
    expect(b.mornings).toBe(4);
    expect(b.presses).toBe(3);
    expect(b.minutes).toBe(31);
    expect(b.best).toBe(2);
    expect(b.current).toBe(2);
    expect(sleeperMood(b)).toBe('muede');
    expect(snoozeLine(b)).toContain('Sitcom');
  });
  it('lobt Morgen ohne Schlummern', () => {
    const b = snoozeBank([wake('2026-11-01', 0, 1)], '2026-11-01');
    expect(sleeperMood(b)).toBe('wach');
    expect(snoozeLine(b)).toMatch(/ernst genommen/);
  });
});

describe('Kalender', () => {
  const days = ['2026-11-23', '2026-11-24', '2026-11-25'];
  const e = (key: string, start: string, time = '', endTime = '', kind: 'event' | 'task' = 'event') => ({ key, start, end: start, time, endTime, kind, label: key });
  it('stapelt Termine je Tag und findet den vollsten und freiesten Tag', () => {
    const load = weekLoad([e('a', '2026-11-23', '09:00', '17:00'), e('b', '2026-11-23', '18:00', '19:30'), e('c', '2026-11-24'), e('t', '2026-11-25', '', '', 'task')], days);
    expect(load.map((d) => d.minutes)).toEqual([570, 60, 0]);
    const v = weekVerdict(load);
    expect(v.busiest?.date).toBe('2026-11-23');
    expect(v.freest?.date).toBe('2026-11-25');
    expect(v.freeHours).toBe(Math.round((3 * 14 * 60 - 630) / 60));
    expect(busyLine(load[0])).toMatch(/randvoll/);
  });
  it('hat ohne Termine keinen vollsten Tag', () => {
    expect(weekVerdict(weekLoad([], days)).busiest).toBeNull();
  });
});

describe('Aufgaben', () => {
  const t = (status: Task['status'], completedAt?: string) => ({ status, completedAt });
  it('zählt erledigte Aufgaben', () => {
    const list = [t('erledigt', '2026-11-20'), t('erledigt'), t('offen')];
    expect(doneCount(list)).toBe(2);
    expect(doneSince(list, '2026-11-01')).toBe(1);
  });
  it('vergleicht die Turmhöhe', () => {
    expect(towerLine(0)).toMatch(/Fundament/);
    expect(towerLine(3)).toMatch(/Dackel/);
    expect(towerLine(214)).toContain('eine Giraffe');
    expect(Math.round(214 * BLOCK_M * 100) / 100).toBeGreaterThan(HEIGHTS.find((h) => h.key === 'giraffe')!.value);
  });
});

describe('Schritte und Schlaf', () => {
  it('rechnet Schritte in Kilometer für Woche und Jahr', () => {
    const w = walked([
      { id: '1', date: '2026-11-28', steps: 10000, sleepMinutes: 420 },
      { id: '2', date: '2026-11-25', steps: 8000, sleepMinutes: 0 },
      { id: '3', date: '2026-03-01', steps: 4000, sleepMinutes: 500 },
      { id: '4', date: '2025-12-31', steps: 9999, sleepMinutes: 0 },
    ], '2026-11-28');
    expect(w.weekKm).toBeCloseTo(13.5);
    expect(w.yearKm).toBeCloseTo(16.5);
    expect(w.weekSleepMin).toBe(420);
    expect(w.sleepNights).toBe(1);
    expect(stepsKm(1000)).toBeCloseTo(0.75);
  });
  it('hat Sprüche für Strecke und Schlaf', () => {
    expect(walkLine(0)).toMatch(/Schuhe/);
    expect(walkLine(14)).toMatch(/Halbmarathon/);
    expect(walkLine(90)).toContain('Bodensee');
    expect(walkLine(100)).toMatch(/Bodensee/);
    expect(sheepLine(300)).toMatch(/erschöpft/);
    expect(sheepLine(480)).toMatch(/Feierabend/);
  });
});
