import { describe, expect, it } from 'vitest';
import type { Alarm, SunriseSettings } from '../types';
import type { LightDevice } from './govee';
import { eveningCommands, nextSunrise, planInputs, sunriseBrightness, sunriseColor, sunriseCommands, sunriseLamps, sunrisePlan, sunriseRings } from './sunrise';

const alarm = (patch: Partial<Alarm> = {}): Alarm => ({
  id: 'w', time: '07:00', label: '', days: [1, 2, 3, 4, 5], enabled: true, armedAt: 0, sound: 'ton', soundUrl: '',
  challenge: 'rechnen', level: 2, rounds: 3, phrase: '', qr: '', ...patch,
});

const lamp = (id: string, patch: Partial<LightDevice> = {}): LightDevice => ({
  id, sku: 'H6008', name: id, group: false, power: true, brightness: { min: 1, max: 100 }, color: true, colorTemp: { min: 2000, max: 9000 }, scenes: false, ...patch,
});

const on = (patch: Partial<SunriseSettings> = {}): SunriseSettings => ({ enabled: true, minutes: 20, targets: ['a'], ...patch });
// 2026-11-02 ist ein Montag
const at = (s: string) => new Date(s);

describe('Lichtwecker: Verlauf', () => {
  it('beginnt dunkelrot und endet warmweiß', () => {
    expect(sunriseColor(0)).toBe('#ff1800');
    expect(sunriseColor(1)).toBe('#ffc478');
    expect(sunriseColor(-1)).toBe(sunriseColor(0));
    expect(sunriseColor(2)).toBe(sunriseColor(1));
  });

  it('wird stetig heller, von 1 bis 100 Prozent', () => {
    const values = [0, 0.25, 0.5, 0.75, 1].map(sunriseBrightness);
    expect(values[0]).toBe(1);
    expect(values[4]).toBe(100);
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1]);
  });
});

describe('Lichtwecker: Lampen', () => {
  it('löst eigene Gruppen auf und nimmt jede Lampe nur einmal', () => {
    const devices = [lamp('a'), lamp('b'), lamp('c', { power: false })];
    const groups = [{ id: 'g', name: 'Schlafzimmer', members: ['a', 'b', 'c'] }];
    expect(sunriseLamps(['gruppe:g', 'a', 'weg'], devices, groups).map((d) => d.id)).toEqual(['a', 'b']);
  });

  it('schickt nur, was die Lampe kann', () => {
    const plain = lamp('p', { color: false, colorTemp: null });
    expect(sunriseCommands(plain, 0, true).map((b) => b.capability.instance)).toEqual(['powerSwitch', 'brightness']);
    expect(sunriseCommands(lamp('a'), 0.5, false).map((b) => b.capability.instance)).toEqual(['colorRgb', 'brightness']);
    expect(sunriseCommands(lamp('a'), 1, false).map((b) => b.capability.instance)).toEqual(['colorTemperatureK', 'brightness']);
    expect(sunriseCommands(lamp('a', { colorTemp: null }), 1, false)[0].capability.instance).toBe('colorRgb');
    expect(eveningCommands(lamp('a')).map((b) => b.capability.value)).toEqual([2200, 30]);
    expect(eveningCommands(lamp('x', { brightness: null, color: false, colorTemp: null })).map((b) => b.capability.instance)).toEqual(['powerSwitch']);
  });
});

describe('Lichtwecker: Plan', () => {
  it('nimmt je Tag den frühesten Wecker und lässt ausgenommene weg', () => {
    const rings = sunriseRings([alarm(), alarm({ id: 'f', time: '06:30', days: [2] }), alarm({ id: 'x', time: '05:00', sunrise: false })], at('2026-11-02T08:00:00'), 3);
    expect(rings.map((r) => r.toString())).toEqual([at('2026-11-03T06:30:00'), at('2026-11-04T07:00:00'), at('2026-11-05T07:00:00')].map((r) => r.toString()));
  });

  it('plant alle zwei Minuten einen Schritt bis zur Weckzeit', () => {
    const plan = sunrisePlan([alarm({ days: [] , date: '2026-11-03' })], on(), [lamp('a')], [], null, at('2026-11-02T22:00:00'));
    const times = [...new Set(plan.map((s) => s.at))];
    expect(times).toHaveLength(11);
    expect(new Date(times[0])).toEqual(at('2026-11-03T06:40:00'));
    expect(new Date(times[10])).toEqual(at('2026-11-03T07:00:00'));
    // Am Anfang einschalten, am Ende voll hell
    expect(plan[0].body.capability.instance).toBe('powerSwitch');
    expect(plan[plan.length - 1].body.capability).toMatchObject({ instance: 'brightness', value: 100 });
    expect(plan[0].body).toMatchObject({ sku: 'H6008', device: 'a' });
  });

  it('lässt schon vergangene Schritte weg und ist aus, wenn nichts gewählt ist', () => {
    const a = alarm({ days: [], date: '2026-11-03' });
    const late = sunrisePlan([a], on(), [lamp('a')], [], null, at('2026-11-03T06:55:00'));
    expect(new Date(late[0].at)).toEqual(at('2026-11-03T06:56:00'));
    expect(sunrisePlan([a], on({ enabled: false }), [lamp('a')], [], null, at('2026-11-02T22:00:00'))).toEqual([]);
    expect(sunrisePlan([a], on({ targets: [] }), [lamp('a')], [], null, at('2026-11-02T22:00:00'))).toEqual([]);
  });

  it('dimmt abends eine halbe Stunde vor der Schlafenszeit', () => {
    const plan = sunrisePlan([alarm({ days: [], date: '2026-11-03' })], on({ evening: true }), [lamp('a')], [], 8 * 60, at('2026-11-02T18:00:00'));
    // Wecker 7:00, 8 Std. Schlaf + 15 Min. Einschlafen → Bett 22:45 → Abendlicht 22:15
    expect(new Date(plan[0].at)).toEqual(at('2026-11-02T22:15:00'));
    expect(plan[0].body.capability.value).toBe(2200);
  });

  it('kennt den nächsten Sonnenaufgang, auch während er läuft', () => {
    const a = [alarm()];
    expect(nextSunrise(a, on(), at('2026-11-02T06:00:00'))?.start).toEqual(at('2026-11-02T06:40:00'));
    expect(nextSunrise(a, on(), at('2026-11-02T06:50:00'))?.ring).toEqual(at('2026-11-02T07:00:00'));
    expect(nextSunrise(a, on(), at('2026-11-06T08:00:00'))?.ring).toEqual(at('2026-11-09T07:00:00'));
    expect(nextSunrise(a, undefined, at('2026-11-02T06:00:00'))).toBeNull();
  });

  it('merkt Änderungen an Weckern, Einstellungen und Lampen', () => {
    const base = planInputs([alarm()], on(), [lamp('a')], 480, 'k');
    expect(planInputs([alarm({ time: '07:05' })], on(), [lamp('a')], 480, 'k')).not.toBe(base);
    expect(planInputs([alarm()], on({ minutes: 30 }), [lamp('a')], 480, 'k')).not.toBe(base);
    expect(planInputs([alarm()], on(), [lamp('b')], 480, 'k')).not.toBe(base);
    // Schlafziel zählt nur mit Abendlicht
    expect(planInputs([alarm()], on(), [lamp('a')], 420, 'k')).toBe(base);
  });
});
