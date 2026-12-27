import { describe, expect, it } from 'vitest';
import { navDirection } from './navigation';

const isTab = (page: string) => ['heute', 'kalender', 'aufgaben', 'bereiche'].includes(page);

describe('Richtung beim Seitenwechsel', () => {
  it('schiebt Unterseiten darüber und zurück wieder weg', () => {
    expect(navDirection(['einstellungen'], ['einstellungen', 'design'], isTab)).toBe('vor');
    expect(navDirection(['einstellungen', 'design'], ['einstellungen'], isTab, true)).toBe('zurueck');
    expect(navDirection(['bereiche'], ['finanzen'], isTab)).toBe('vor');
    expect(navDirection(['finanzen'], ['bereiche'], isTab, true)).toBe('zurueck');
    expect(navDirection(['heute'], ['gewohnheiten'], isTab)).toBe('vor');
    expect(navDirection(['finanzen'], ['abos'], isTab)).toBe('vor');
    expect(navDirection(['abos'], ['finanzen'], isTab, true)).toBe('zurueck');
  });
  it('blendet zwischen Tabs weich über, auch wenn man aus einer Unterseite kommt', () => {
    expect(navDirection(['heute'], ['bereiche'], isTab)).toBe('blende');
    expect(navDirection(['kalender'], ['heute'], isTab, true)).toBe('blende');
    expect(navDirection(['finanzen'], ['kalender'], isTab)).toBe('blende');
  });
  it('lässt Vollbild-Seiten mit ihrer eigenen Bewegung kommen', () => {
    expect(navDirection(['heute'], ['abend'], isTab)).toBeNull();
    expect(navDirection(['abend'], ['heute'], isTab, true)).toBeNull();
  });
  it('bewegt nichts innerhalb derselben Ebene', () => {
    expect(navDirection(['notizen', 'a'], ['notizen', 'b'], isTab)).toBeNull();
    expect(navDirection(['heute'], ['heute'], isTab)).toBeNull();
  });
});
