import { describe, expect, it } from 'vitest';
import { navDirection } from './navigation';

describe('Richtung beim Seitenwechsel', () => {
  it('geht tiefer nach vorn und zurück wieder zurück', () => {
    expect(navDirection(['einstellungen'], ['einstellungen', 'design'])).toBe('vor');
    expect(navDirection(['einstellungen', 'design'], ['einstellungen'])).toBe('zurueck');
    expect(navDirection(['bereiche'], ['finanzen'])).toBe('vor');
    expect(navDirection(['finanzen'], ['bereiche'])).toBe('zurueck');
  });
  it('blendet zwischen Tabs und fremden Seiten über', () => {
    expect(navDirection(['heute'], ['bereiche'])).toBe('blende');
    expect(navDirection([], ['kalender'])).toBe('blende');
    expect(navDirection(['aufgaben'], ['notizen', 'x'])).toBe('blende');
  });
  it('bewegt nichts innerhalb derselben Ebene', () => {
    expect(navDirection(['notizen', 'a'], ['notizen', 'b'])).toBeNull();
    expect(navDirection(['heute'], ['heute'])).toBeNull();
  });
});
