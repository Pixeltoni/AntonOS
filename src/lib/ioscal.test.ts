import { describe, expect, it } from 'vitest';
import type { CalEvent, Data, IosCalendarSettings } from '../types';
import { emptyData } from '../store';
import type { CalendarEntry } from './calendar';
import {
  applySync, deleteEvent, eventHash, fieldsFromNative, fromNative, mergeCalendars, mirrorItems, mirrorUrl, nativeHash, nearestColor, ownCopy,
  parseMirrorUrl, planSync, toNative, type NativeEvent, type SyncInput,
} from './ioscal';

const native = (patch: Partial<NativeEvent> = {}): NativeEvent => ({
  id: 'ek1', calendarId: 'cal', title: 'Zahnarzt', notes: '', location: 'Praxis', url: '', allDay: false,
  start: '2026-11-30T10:00', end: '2026-11-30T11:00', recurring: false, occurrence: '2026-11-30T10:00', ...patch,
});

const settings = (patch: Partial<IosCalendarSettings> = {}): IosCalendarSettings => ({
  enabled: true, mirror: false, calendars: [{ id: 'cal', name: 'Privat', color: 'blau', source: 'iCloud', writable: true, on: true }], deleted: [], ...patch,
});

let n = 0;
const newId = () => `id${++n}`;
const input = (patch: Partial<SyncInput>): SyncInput => ({ events: [], settings: settings(), imported: [], mirrored: [], mirror: [], newId, ...patch });
const imported = (patch: Partial<NativeEvent> = {}, id = 'local'): CalEvent => ({ ...fromNative(native(patch), 'blau'), id });

const data = (events: CalEvent[], ios = settings()): Data => {
  const d = emptyData();
  return { ...d, events, settings: { ...d.settings, iosCal: ios } };
};

describe('iPhone-Kalender: Umrechnen', () => {
  it('übernimmt Zeiten, ganztägige und mehrtägige Termine', () => {
    expect(fieldsFromNative(native())).toMatchObject({ start: '2026-11-30', end: null, startTime: '10:00', endTime: '11:00' });
    expect(fieldsFromNative(native({ allDay: true, start: '2026-12-01T00:00', end: '2026-12-03T23:59' }))).toMatchObject({ start: '2026-12-01', end: '2026-12-03', startTime: '' });
    // Ende um 0:00 des Folgetags zählt zum Vortag
    expect(fieldsFromNative(native({ allDay: true, start: '2026-12-01T00:00', end: '2026-12-02T00:00' })).end).toBeNull();
    expect(fieldsFromNative(native({ start: '2026-11-30T22:00', end: '2026-12-01T02:00' }))).toMatchObject({ end: '2026-12-01', endTime: '02:00' });
    expect(fieldsFromNative(native({ title: '  ' })).title).toBe('Termin');
  });

  it('schreibt Daywerk-Termine so, dass sie unverändert zurückkommen', () => {
    const timed = { title: 'Lernen', note: 'Kapitel 3', location: '', start: '2026-12-02', end: null, startTime: '14:00', endTime: '16:00' };
    const allDay = { ...timed, startTime: '', endTime: '', end: '2026-12-04' };
    for (const f of [timed, allDay]) expect(fieldsFromNative(toNative(f))).toEqual(f);
    expect(toNative({ ...timed, endTime: '' })).toMatchObject({ start: '2026-12-02T14:00', end: '2026-12-02T15:00' });
    expect(toNative({ ...timed, startTime: '22:00', endTime: '01:00' }).end).toBe('2026-12-03T01:00');
  });

  it('findet die passende Daywerk-Farbe', () => {
    expect(nearestColor('#1badf8')).toBe('blau');
    expect(nearestColor('#ff2968')).toBe('rot');
    expect(nearestColor('#63da38')).toBe('gruen');
    expect(nearestColor('#ff9500')).toBe('orange');
    expect(nearestColor('#cc73e1')).toBe('lila');
  });

  it('merkt sich neue Kalender, ohne Geburtstage und ohne den eigenen', () => {
    const live = [
      { id: 'a', title: 'Privat', color: '#1badf8', source: 'iCloud', writable: true, type: 'caldav' },
      { id: 'b', title: 'Geburtstage', color: '#888888', source: 'Andere', writable: false, type: 'birthday' },
      { id: 'm', title: 'Daywerk', color: '#2bb85d', source: 'iCloud', writable: true, type: 'caldav' },
    ];
    const merged = mergeCalendars([], live, 'm');
    expect(merged.map((c) => [c.id, c.on])).toEqual([['a', true], ['b', false]]);
    // Unverändert → dieselbe Liste
    expect(mergeCalendars(merged, live, 'm')).toBe(merged);
    expect(mergeCalendars(merged, [{ ...live[0], title: 'Zuhause' }], 'm')[0].name).toBe('Zuhause');
  });

  it('liest den Link gespiegelter Termine', () => {
    expect(parseMirrorUrl(mirrorUrl('ev-abc', '2026-12-01', 'xyz'))).toEqual({ ref: 'ev-abc', day: '2026-12-01', hash: 'xyz' });
    expect(parseMirrorUrl('https://example.com')).toBeNull();
    expect(parseMirrorUrl('antonos://termin/x?tag=morgen')).toBeNull();
  });
});

describe('iPhone-Kalender: Übernehmen', () => {
  it('legt neue Termine an und lässt unveränderte in Ruhe', () => {
    const first = planSync(input({ imported: [native()] }));
    expect(first.add).toHaveLength(1);
    expect(first.add[0]).toMatchObject({ title: 'Zahnarzt', feedId: 'ios:cal', color: 'blau', ext: { id: 'ek1', occ: '' } });
    const again = planSync(input({ events: [imported()], imported: [native()] }));
    expect(again).toMatchObject({ add: [], replace: [], drop: [], ops: [] });
  });

  it('übernimmt Änderungen vom iPhone und entfernt dort gelöschte Termine nur in Daywerk', () => {
    const changed = planSync(input({ events: [imported()], imported: [native({ title: 'Zahnarzt Dr. Hahn' })] }));
    expect(changed.replace[0].patch).toMatchObject({ title: 'Zahnarzt Dr. Hahn' });
    const gone = planSync(input({ events: [imported()], imported: [] }));
    expect(gone.drop).toEqual(['local']);
    expect(gone.ops).toEqual([]);
  });

  it('schickt Änderungen aus Daywerk zurück aufs iPhone', () => {
    const edited = { ...imported(), title: 'Zahnarzt verschoben', startTime: '12:00', endTime: '13:00' };
    const plan = planSync(input({ events: [edited], imported: [native()] }));
    expect(plan.ops).toEqual([{ op: 'save', id: 'ek1', occurrence: undefined, title: 'Zahnarzt verschoben', notes: '', location: 'Praxis', allDay: false, start: '2026-11-30T12:00', end: '2026-11-30T13:00' }]);
    const after = applySync(data([edited]), plan, [{ ok: true }]);
    expect(after.events[0].ext!.hash).toBe(eventHash(edited));
    // Schreibgeschützt: der iPhone-Stand gewinnt
    const ro = planSync(input({ events: [edited], imported: [native()], settings: settings({ calendars: [{ ...settings().calendars[0], writable: false }] }) }));
    expect(ro.ops).toEqual([]);
    expect(ro.replace[0].patch).toMatchObject({ title: 'Zahnarzt' });
  });

  it('ändert bei Serien nur das eine Vorkommen', () => {
    const occ = { recurring: true, occurrence: '2026-12-07T10:00', start: '2026-12-07T10:00', end: '2026-12-07T11:00' };
    const edited = { ...imported(occ), title: 'Ausnahmsweise später' };
    const plan = planSync(input({ events: [edited], imported: [native(occ)] }));
    expect(plan.ops[0]).toMatchObject({ op: 'save', id: 'ek1', occurrence: '2026-12-07T10:00' });
  });

  it('löscht auf dem iPhone nur, was in Daywerk gelöscht wurde', () => {
    const d = deleteEvent(data([imported()]), 'local');
    expect(d.events).toEqual([]);
    expect(d.settings.iosCal!.deleted).toEqual(['ek1|']);
    const plan = planSync(input({ events: d.events, settings: d.settings.iosCal!, imported: [native()] }));
    expect(plan.ops).toEqual([{ op: 'delete', id: 'ek1', occurrence: undefined }]);
    expect(plan.add).toEqual([]);
    expect(applySync(d, plan, [{ ok: true }]).settings.iosCal!.deleted).toEqual([]);
    // Fehlgeschlagen: bleibt gemerkt
    expect(applySync(d, plan, [{ ok: false, error: 'x' }]).settings.iosCal!.deleted).toEqual(['ek1|']);
  });

  it('blendet Termine aus schreibgeschützten Kalendern dauerhaft aus', () => {
    const ios = settings({ calendars: [{ ...settings().calendars[0], writable: false }], deleted: ['ek1|'] });
    const plan = planSync(input({ settings: ios, imported: [native()] }));
    expect(plan.ops).toEqual([]);
    expect(plan.add).toEqual([]);
    expect(applySync(data([], ios), plan, []).settings.iosCal!.deleted).toEqual(['ek1|']);
    // Taucht der Termin nicht mehr auf, wird er vergessen
    const later = planSync(input({ settings: ios, imported: [] }));
    expect(applySync(data([], ios), later, []).settings.iosCal!.deleted).toEqual([]);
  });

  it('übernimmt nichts aus ausgeschalteten Kalendern und nichts Gespiegeltes', () => {
    const off = settings({ calendars: [{ ...settings().calendars[0], on: false }] });
    expect(planSync(input({ settings: off, imported: [native()] })).add).toEqual([]);
    expect(planSync(input({ imported: [native({ url: mirrorUrl('ev-x', '2026-11-30', 'h') })] })).add).toEqual([]);
  });

  it('lässt in der Zwischenzeit geänderte Termine stehen', () => {
    const plan = planSync(input({ events: [imported()], imported: [native({ title: 'Neu vom iPhone' })] }));
    const meanwhile = { ...imported(), title: 'Gerade in Daywerk geändert' };
    expect(applySync(data([meanwhile]), plan, []).events[0].title).toBe('Gerade in Daywerk geändert');
  });
});

describe('iPhone-Kalender: Spiegeln', () => {
  const entry = (patch: Partial<CalendarEntry> = {}): CalendarEntry => ({ key: 'ev-e1', start: '2026-12-01', end: '2026-12-01', time: '09:00', endTime: '10:00', label: 'Sport', kind: 'event', eventId: 'e1', ...patch });
  const own: CalEvent = { id: 'e1', title: 'Sport', note: '', start: '2026-12-01', end: null, startTime: '09:00', endTime: '10:00', priority: 'mittel' };
  const mirrorOn = settings({ mirror: true, mirrorId: 'dw' });

  it('macht aus Serien einzelne Termine im Zeitraum und lässt fremde Termine weg', () => {
    const items = mirrorItems(
      [entry({ recur: { freq: 'woechentlich', until: null, except: ['2026-12-08'] } }), entry({ key: 'ev-feed', eventId: 'feed' }), entry({ key: 't-1', kind: 'task' })],
      ['termine'], new Set(['e1']), '2026-12-01', '2026-12-22',
    );
    expect(items.map((i) => i.day)).toEqual(['2026-12-01', '2026-12-15', '2026-12-22']);
    expect(items[0].eventId).toBeUndefined();
    expect(mirrorItems([entry({ kind: 'lecture', key: 'l-1' })], ['termine'], new Set(), '2026-12-01', '2026-12-22')).toEqual([]);
  });

  it('legt fehlende an, aktualisiert geänderte und löscht übrige', () => {
    const [item] = mirrorItems([entry()], ['termine'], new Set(['e1']), '2026-11-01', '2026-12-31');
    const created = planSync(input({ events: [own], settings: mirrorOn, mirror: [item] }));
    expect(created.ops).toEqual([{ op: 'save', calendarId: 'dw', ...item.payload }]);

    const onPhone = native({ id: 'm1', calendarId: 'dw', title: 'Sport', location: '', start: '2026-12-01T09:00', end: '2026-12-01T10:00', url: item.payload.url! });
    expect(planSync(input({ events: [own], settings: mirrorOn, mirror: [item], mirrored: [onPhone] })).ops).toEqual([]);

    const [moved] = mirrorItems([entry({ label: 'Sport mit Lea' })], ['termine'], new Set(['e1']), '2026-11-01', '2026-12-31');
    expect(planSync(input({ events: [own], settings: mirrorOn, mirror: [moved], mirrored: [onPhone] })).ops[0]).toMatchObject({ op: 'save', id: 'm1', title: 'Sport mit Lea' });

    expect(planSync(input({ events: [], settings: mirrorOn, mirror: [], mirrored: [onPhone] })).ops).toEqual([{ op: 'delete', id: 'm1' }]);
    // Ausgeschaltet: Kopien verschwinden
    expect(planSync(input({ events: [own], settings: { ...mirrorOn, mirror: false }, mirror: [item], mirrored: [onPhone] })).ops).toEqual([{ op: 'delete', id: 'm1' }]);
  });

  it('holt Änderungen am iPhone zurück und übernimmt neue Termine aus dem Kalender „Daywerk“', () => {
    const [item] = mirrorItems([entry()], ['termine'], new Set(['e1']), '2026-11-01', '2026-12-31');
    const edited = native({ id: 'm1', calendarId: 'dw', title: 'Sport', location: '', start: '2026-12-01T18:00', end: '2026-12-01T19:00', url: item.payload.url! });
    const plan = planSync(input({ events: [own], settings: mirrorOn, mirror: [item], mirrored: [edited] }));
    expect(plan.replace[0]).toMatchObject({ id: 'e1', patch: { startTime: '18:00', endTime: '19:00' } });
    const after = applySync(data([own], mirrorOn), plan, [{ ok: true }]);
    expect(after.events[0].startTime).toBe('18:00');
    expect(parseMirrorUrl((plan.ops[0] as { url: string }).url)!.hash).toBe(nativeHash(edited));

    const fresh = native({ id: 'm2', calendarId: 'dw', title: 'Kino', location: '', url: '' });
    const adopt = planSync(input({ events: [], settings: mirrorOn, mirror: [], mirrored: [fresh] }));
    expect(adopt.add[0]).toMatchObject({ title: 'Kino', startTime: '10:00' });
    expect(adopt.add[0].feedId).toBeUndefined();
    expect(parseMirrorUrl((adopt.ops[0] as { url: string }).url)!.ref).toBe(`ev-${adopt.add[0].id}`);
    // Ließ sich der Link nicht speichern, kommt der Termin (noch) nicht dazu – sonst gäbe es ihn doppelt
    expect(applySync(data([], mirrorOn), adopt, [{ ok: false }]).events).toEqual([]);
    expect(applySync(data([], mirrorOn), adopt, [{ ok: true }]).events).toHaveLength(1);
  });
});

describe('iPhone-Kalender: Kopieren', () => {
  it('macht aus einem übernommenen Termin einen eigenen', () => {
    const copy = ownCopy(imported());
    expect(copy.feedId).toBeUndefined();
    expect(copy.ext).toBeUndefined();
    expect(copy.title).toBe('Zahnarzt');
  });
});
