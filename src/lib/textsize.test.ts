import { describe, expect, it } from 'vitest';
import { textScale } from './textsize';

describe('iPhone-Textgröße', () => {
  it('lässt die Standardgröße unverändert', () => expect(textScale(17)).toBe(1));
  it('wächst und schrumpft mit der Einstellung', () => {
    expect(textScale(21)).toBeCloseTo(1.235, 3);
    expect(textScale(15)).toBeCloseTo(0.882, 3);
  });
  it('bleibt in Grenzen und verträgt Unsinn', () => {
    expect(textScale(53)).toBe(1.35);
    expect(textScale(12)).toBe(0.85);
    expect(textScale(NaN)).toBe(1);
  });
});
