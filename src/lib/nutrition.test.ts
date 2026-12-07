import { describe, expect, it } from 'vitest';
import type { Data, Food, FoodLog } from '../types';
import { emptyData } from '../store';
import {
  addWater, dayTotals, defaultNutrition, fromOff, gramsOf, isBarcode, logFor, logRecipe, matchBasic, proteinGoal, recentFoods, recipeNutrition, searchFoods, summaryLine, waterOn, weekSummary, choiceOf,
} from './nutrition';
import { linkWater } from './nutrition';

let n = 0;
const newId = () => `n${++n}`;
const log = (patch: Partial<FoodLog>): FoodLog => ({ id: newId(), date: '2026-11-29', slot: 'mittag', name: 'Skyr', amount: 150, unit: 'g', kcal: 95, protein: 16.5, carbs: 6, fat: 0.3, ...patch });
const skyr: Food = { id: 'skyr', name: 'Skyr Natur', brand: 'Arla', barcode: '5701234567890', per100: { kcal: 63, protein: 11, carbs: 4, fat: 0.2 }, unit: 'g', portion: 150, pack: 450, image: '' };

describe('Essen: Zutaten erkennen', () => {
  it('findet Grundnahrungsmittel, der längste Treffer gewinnt', () => {
    expect(matchBasic('Salzkartoffeln')?.name).toBe('Kartoffeln');
    expect(matchBasic('Olivenöl')?.name).toBe('Öl');
    expect(matchBasic('Eier (Größe M)')?.name).toBe('Ei');
    expect(matchBasic('Paprikapulver, edelsüß')?.name).toBe('Gewürze');
    expect(matchBasic('rote Paprika')?.name).toBe('Paprika');
    expect(matchBasic('Buttermilch')?.name).toBe('Milch');
    // „ei“ nur als ganzes Wort
    expect(matchBasic('Brei')).toBeNull();
    expect(matchBasic('Drachenfrucht')).toBeNull();
  });

  it('rechnet Mengen in Gramm um', () => {
    const egg = matchBasic('Ei');
    expect(gramsOf('200 g', null)).toBe(200);
    expect(gramsOf('0,5 l', null)).toBe(500);
    expect(gramsOf('2', egg)).toBe(120);
    expect(gramsOf('1½ EL', matchBasic('Öl'))).toBe(15);
    expect(gramsOf('1 Dose', matchBasic('Kichererbsen'))).toBe(240);
    expect(gramsOf('2-3 Zehen', matchBasic('Knoblauch'))).toBe(10);
    expect(gramsOf('etwas', null)).toBeNull();
    expect(gramsOf('3', matchBasic('Hackfleisch'))).toBeNull();
  });
});

describe('Essen: Rezepte', () => {
  it('schätzt Nährwerte je Portion und nennt, was fehlt', () => {
    const r = recipeNutrition({ servings: 2, ingredients: '200 g Spaghetti\n2 EL Olivenöl\n2 Zehen Knoblauch\nSalz\n50 g Parmesan\n1 Prise Liebe' });
    expect(r.count).toBe(6);
    expect(r.known).toBe(5);
    expect(r.unknown).toEqual(['Liebe']);
    // 714 + 177 + 12 + 196 = 1099 kcal → 550 je Portion
    expect(r.perServing.kcal).toBeGreaterThan(520);
    expect(r.perServing.kcal).toBeLessThan(580);
    expect(r.perServing.protein).toBeGreaterThan(20);
  });

  it('nimmt eigene Lebensmittel als Zutat', () => {
    const r = recipeNutrition({ servings: 1, ingredients: '1 Becher Skyr Natur' }, [skyr]);
    expect(r.perServing).toMatchObject({ kcal: 284, protein: 49.5 });
  });

  it('trägt Portionen eines Rezepts ein', () => {
    const recipe = { id: 'r', title: 'Porridge', minutes: 5, servings: 1, ingredients: '60 g Haferflocken\n200 ml Milch', steps: '', image: '', url: '', tags: '' };
    const l = logRecipe(recipe, 2, '2026-11-29', 'fruehstueck');
    expect(l).toMatchObject({ name: 'Porridge', amount: 2, unit: 'Portion', recipeId: 'r' });
    expect(l.kcal).toBe(Math.round(2 * (0.6 * 372 + 2 * 64)));
  });
});

describe('Essen: Open Food Facts', () => {
  it('liest ein Produkt und rechnet kJ notfalls in kcal um', () => {
    const f = fromOff({ code: '4000000000000', product_name: 'Protein Pudding', brands: 'Ehrmann, Müller', quantity: '200 g', product_quantity: '200', serving_quantity: 200, nutriments: { energy_100g: 314, proteins_100g: 10, carbohydrates_100g: 5.3, fat_100g: '1,5' } });
    expect(f).toMatchObject({ name: 'Protein Pudding', brand: 'Ehrmann', barcode: '4000000000000', unit: 'g', portion: 200, pack: 200 });
    expect(f!.per100).toEqual({ kcal: 75, protein: 10, carbs: 5.3, fat: 1.5 });
    expect(fromOff({ product_name: 'Cola', quantity: '1,5 l', nutriments: { 'energy-kcal_100g': 42 } })!.unit).toBe('ml');
    expect(fromOff({ product_name: 'Ohne Werte', nutriments: {} })).toBeNull();
    expect(fromOff(null)).toBeNull();
  });

  it('erkennt Barcodes', () => {
    expect(isBarcode('4002971243703')).toBe(true);
    expect(isBarcode('12345678')).toBe(true);
    expect(isBarcode('Skyr')).toBe(false);
    expect(isBarcode('123')).toBe(false);
  });
});

describe('Essen: Tage, Ziele und Wasser', () => {
  it('sucht eigene Lebensmittel zuerst und dann die Grundliste', () => {
    const found = searchFoods('sky', [skyr]);
    expect(found[0]).toMatchObject({ name: 'Skyr Natur', foodId: 'skyr' });
    expect(found.some((f) => f.name === 'Skyr' && f.foodId === null)).toBe(true);
    expect(searchFoods('salz', [])).toEqual([]);
    expect(searchFoods('5701234567890', [skyr])[0].foodId).toBe('skyr');
  });

  it('rechnet Einträge für eine Menge', () => {
    const l = logFor(choiceOf(skyr), 150, '2026-11-29', 'snack');
    expect(l).toMatchObject({ name: 'Skyr Natur (Arla)', amount: 150, unit: 'g', foodId: 'skyr', kcal: 95, protein: 16.5 });
  });

  it('zählt den Tag zusammen und hebt das Eiweißziel an Trainingstagen', () => {
    const entries = [log({}), log({ kcal: 600, protein: 40 }), log({ date: '2026-11-28', kcal: 2000, protein: 140 })];
    expect(dayTotals(entries, '2026-11-29')).toMatchObject({ kcal: 695, protein: 56.5 });
    const settings = defaultNutrition();
    const workouts = [{ date: '2026-11-28' }];
    expect(proteinGoal(settings, workouts, '2026-11-28')).toBe(settings.protein + settings.trainingProtein);
    expect(proteinGoal(settings, workouts, '2026-11-29')).toBe(settings.protein);
    const d: Pick<Data, 'foodLog' | 'water' | 'workouts'> = { foodLog: entries, water: [{ id: 'w', date: '2026-11-29', ml: 1750 }], workouts: workouts as Data['workouts'] };
    const week = weekSummary(d, settings, '2026-11-29');
    expect(week).toHaveLength(7);
    expect(week[5]).toMatchObject({ date: '2026-11-28', training: true, hit: true, proteinGoal: 135 });
    expect(week[6]).toMatchObject({ logged: true, hit: false, water: 1750 });
    expect(week[0].logged).toBe(false);
    expect(summaryLine({ kcal: 1640, protein: 112.4, water: 1800 })).toBe('1.640 kcal · 112 g Eiweiß · 1,8 l');
  });

  it('zählt Wasser je Tag, nie unter null', () => {
    let d = addWater({ ...emptyData() }, '2026-11-29', 250, newId);
    d = addWater(d, '2026-11-29', 250, newId);
    expect(waterOn(d.water, '2026-11-29')).toBe(500);
    expect(d.water).toHaveLength(1);
    d = addWater(d, '2026-11-29', -1000, newId);
    expect(waterOn(d.water, '2026-11-29')).toBe(0);
    expect(addWater(d, '2026-11-29', -250, newId)).toBe(d);
  });

  it('schlägt zuletzt Gegessenes vor', () => {
    const entries = [log({ name: 'Skyr', date: '2026-11-27' }), log({ name: 'skyr', date: '2026-11-28', amount: 200 }), log({ name: 'Apfel' }), log({ name: 'Alt', date: '2026-10-01' })];
    const recent = recentFoods(entries, '2026-11-29');
    expect(recent.map((r) => r.name)).toEqual(['skyr', 'Apfel']);
    expect(recent[0].amount).toBe(200);
  });
});

describe('linkWater', () => {
  const ids = () => { let n = 0; return () => `n${++n}`; };
  const base = () => ({
    habits: [{ id: 'h', name: '2 Liter Wasser', icon: '💧', target: 2, unit: 'l' }],
    habitLogs: [] as { id: string; habitId: string; date: string; amount?: number }[],
    water: [] as { id: string; date: string; ml: number }[],
  }) as unknown as Data;

  it('Wasser bei Essen zählt für die Gewohnheit', () => {
    const prev = base();
    const next = { ...prev, water: [{ id: 'w', date: '2026-12-07', ml: 250 }] };
    const out = linkWater(prev, next, ids());
    expect(out.habitLogs).toEqual([{ id: 'n1', habitId: 'h', date: '2026-12-07', amount: 0.25 }]);
  });

  it('Gewohnheit zählt für Wasser bei Essen', () => {
    const prev = { ...base(), water: [{ id: 'w', date: '2026-12-07', ml: 250 }], habitLogs: [{ id: 'l', habitId: 'h', date: '2026-12-07', amount: 0.25 }] };
    const next = { ...prev, habitLogs: [{ id: 'l', habitId: 'h', date: '2026-12-07', amount: 0.75 }] };
    expect(linkWater(prev, next, ids()).water).toEqual([{ id: 'w', date: '2026-12-07', ml: 750 }]);
  });

  it('Abhaken ohne Menge und Entfernen ziehen mit', () => {
    const prev = { ...base(), water: [{ id: 'w', date: '2026-12-07', ml: 500 }], habitLogs: [{ id: 'l', habitId: 'h', date: '2026-12-07', amount: 0.5 }] };
    const done = linkWater(prev, { ...prev, habitLogs: [{ id: 'l', habitId: 'h', date: '2026-12-07', amount: 2 }] }, ids());
    expect(done.water[0].ml).toBe(2000);
    const zero = linkWater(prev, { ...prev, water: [{ id: 'w', date: '2026-12-07', ml: 0 }] }, ids());
    expect(zero.habitLogs).toEqual([]);
  });

  it('ohne Wasser-Gewohnheit bleibt alles, wie es ist', () => {
    const prev = { ...base(), habits: [] };
    const next = { ...prev, water: [{ id: 'w', date: '2026-12-07', ml: 250 }] };
    expect(linkWater(prev, next, ids())).toBe(next);
  });
});
