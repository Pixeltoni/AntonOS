import { describe, expect, it } from 'vitest';
import { apnsPayload, dueReminders, reminderKey, zonedTime } from './pushreminders';

const task = (over = {}) => ({ id: 't1', title: 'Pflanzen gießen', status: 'offen', due: '2026-12-26', dueTime: '12:00', remind: true, ...over });

describe('zonedTime', () => {
  it('rechnet Berliner Wanduhrzeit in UTC um (Winter und Sommer)', () => {
    expect(new Date(zonedTime('2026-12-26', '12:00', 'Europe/Berlin')!).toISOString()).toBe('2026-12-26T11:00:00.000Z');
    expect(new Date(zonedTime('2026-07-01', '08:30', 'Europe/Berlin')!).toISOString()).toBe('2026-07-01T06:30:00.000Z');
  });
  it('stimmt am Tag der Zeitumstellung', () => {
    expect(new Date(zonedTime('2026-03-29', '04:00', 'Europe/Berlin')!).toISOString()).toBe('2026-03-29T02:00:00.000Z');
    expect(new Date(zonedTime('2026-10-25', '12:00', 'Europe/Berlin')!).toISOString()).toBe('2026-10-25T11:00:00.000Z');
  });
  it('lehnt Unsinn ab', () => {
    expect(zonedTime('morgen', '12:00', 'Europe/Berlin')).toBeNull();
    expect(zonedTime('2026-12-26', '25:00', 'Europe/Berlin')).toBeNull();
    expect(zonedTime('2026-12-26', '12:00', 'Mond/Basis')).toBeNull();
  });
});

describe('dueReminders', () => {
  const now = Date.parse('2026-12-26T11:00:30Z');
  it('findet fällige Aufgaben mit Erinnerung – gleiche Kennung wie plannedNotices', () => {
    const [r] = dueReminders({ tasks: [task()] }, now, 'Europe/Berlin', 10 * 60_000);
    expect(r).toMatchObject({ tag: 'task-t1', title: '🔔 Pflanzen gießen', body: 'Erinnerung · 12:00 Uhr', href: '#/aufgaben', taskId: 't1' });
    expect(reminderKey(r.tag, r.at)).toBe(`task-t1|${Date.parse('2026-12-26T11:00:00Z')}`);
  });
  it('lässt Erledigtes, ohne Erinnerung, Zukunft und zu Altes weg', () => {
    const tasks = [task({ id: 'a', status: 'erledigt' }), task({ id: 'b', remind: false }), task({ id: 'c', dueTime: '12:05' }), task({ id: 'd', dueTime: '11:40' }), task({ id: 'e', dueTime: undefined })];
    expect(dueReminders({ tasks }, now, 'Europe/Berlin', 10 * 60_000)).toEqual([]);
  });
  it('erinnert an einmalige Termine vorher, nicht an Serien', () => {
    const ev = { id: 'e1', title: 'Zahnarzt', start: '2026-12-26', startTime: '12:15', remind: 15, location: 'Praxis' };
    const list = dueReminders({ events: [ev, { ...ev, id: 'e2', repeat: { freq: 'woechentlich' } }] }, now, 'Europe/Berlin', 10 * 60_000);
    expect(list).toEqual([{ tag: 'ev-e1', at: Date.parse('2026-12-26T11:00:00Z'), title: 'Zahnarzt', body: 'um 12:15 · Praxis', href: '#/kalender/2026-12-26' }]);
  });
  it('sagt „morgen“, wenn die Erinnerung am Vortag kommt', () => {
    const ev = { id: 'e1', title: 'Früh', start: '2026-12-27', startTime: '00:30', remind: 60 };
    const at = Date.parse('2026-12-26T22:30:00Z');
    expect(dueReminders({ events: [ev] }, at, 'Europe/Berlin', 60_000)[0].body).toBe('morgen um 00:30');
  });
});

describe('apnsPayload', () => {
  it('trägt Knöpfe, Dringlichkeit und Ziel wie lokale Mitteilungen', () => {
    const [r] = dueReminders({ tasks: [task()] }, Date.parse('2026-12-26T11:00:30Z'), 'Europe/Berlin', 60_000);
    expect(apnsPayload(r)).toEqual({
      aps: { alert: { title: '🔔 Pflanzen gießen', body: 'Erinnerung · 12:00 Uhr' }, sound: 'default', 'thread-id': 'aufgaben', category: 'daywerk.aufgabe', 'interruption-level': 'time-sensitive' },
      cap_extra: { href: '#/aufgaben', task: 't1' },
    });
  });
});
