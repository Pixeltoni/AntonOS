import { describe, expect, it } from 'vitest';
import { SETTINGS, settingsGroups, settingsSection } from './settingsnav';

const ids = (native: boolean, query?: string) => settingsGroups(native, query).flat().map((s) => s.id);

describe('Einstellungen', () => {
  it('zeigt iPhone-Funktionen nur in der App', () => {
    expect(ids(true)).toHaveLength(SETTINGS.flat().length);
    expect(ids(false)).not.toContain('face-id');
    expect(settingsSection('face-id', false)).toBeUndefined();
    expect(settingsSection('sync', false)?.title).toBe('Synchronisierung');
  });
  it('findet über Titel, Stichworte und ohne Umlaute', () => {
    expect(ids(false, 'dunkel')).toEqual(['design']);
    expect(ids(false, 'zuruck')).toEqual(['zeitmaschine', 'zuruecksetzen']);
    expect(ids(true, 'apple schlaf')).toEqual(['health']);
    expect(settingsGroups(true, 'gibt es nicht')).toEqual([]);
  });
});
