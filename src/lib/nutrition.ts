/**
 * Essen mit Nährwerten: Lebensmittel (eigene, gescannte und eine kleine Grundliste), Einträge pro Tag,
 * Wasser, Ziele (Eiweiß steigt an Trainingstagen) und Nährwerte von Rezepten aus ihren Zutaten.
 * Produkte per Barcode kommen von Open Food Facts (frei nutzbar), Laden in `components/nutrition.tsx`.
 */
import type { Data, DateStr, Food, FoodLog, FoodSlot, ID, Nutrients, NutritionSettings, Recipe, WaterLog, Workout } from '../types';
import { addDays } from './dates';
import { parseIngredients, parseNumber } from './recipes';

export type { Nutrients };

export const ZERO: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
export const addN = (a: Nutrients, b: Nutrients): Nutrients => ({ kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat });
export const scaleN = (n: Nutrients, f: number): Nutrients => ({ kcal: n.kcal * f, protein: n.protein * f, carbs: n.carbs * f, fat: n.fat * f });
export const roundN = (n: Nutrients): Nutrients => ({ kcal: Math.round(n.kcal), protein: Math.round(n.protein * 10) / 10, carbs: Math.round(n.carbs * 10) / 10, fat: Math.round(n.fat * 10) / 10 });

export const defaultNutrition = (): NutritionSettings => ({ kcal: 2200, protein: 110, trainingProtein: 25, water: 2000 });

export const FOOD_SLOTS: { id: FoodSlot; label: string }[] = [
  { id: 'fruehstueck', label: 'Frühstück' },
  { id: 'mittag', label: 'Mittagessen' },
  { id: 'abend', label: 'Abendessen' },
  { id: 'snack', label: 'Snacks' },
];

/** Passende Mahlzeit zur Uhrzeit */
export function slotAt(d: Date): FoodSlot {
  const h = d.getHours();
  if (h < 10) return 'fruehstueck';
  if (h < 15) return 'mittag';
  if (h >= 17 && h < 22) return 'abend';
  return 'snack';
}

/* ---------- Grundnahrungsmittel (Richtwerte je 100 g bzw. 100 ml) ---------- */

export interface BasicFood {
  name: string;
  /** Wortteile, an denen eine Zutat erkannt wird (klein geschrieben) */
  aliases: string[];
  per100: Nutrients;
  unit?: 'g' | 'ml';
  /** Gewicht eines Stücks (bzw. einer Zehe, Scheibe …) in g */
  piece?: number;
  /** Gramm je Esslöffel */
  spoon?: number;
  /** Gramm je Dose bzw. Packung */
  can?: number;
}

const n = (kcal: number, protein: number, carbs: number, fat: number): Nutrients => ({ kcal, protein, carbs, fat });

export const BASIC_FOODS: BasicFood[] = [
  // Gewürze, Kräuter und Wasser zählen nicht
  { name: 'Gewürze', aliases: ['salz', 'pfeffer', 'paprikapulver', 'currypulver', 'curry', 'zimt', 'kreuzkümmel', 'oregano', 'basilikum', 'petersilie', 'schnittlauch', 'dill', 'thymian', 'rosmarin', 'koriander', 'muskat', 'chiliflocken', 'chili', 'kräuter', 'lorbeer', 'gewürz', 'wasser', 'backpulver', 'hefe', 'vanille'], per100: ZERO },
  { name: 'Apfel', aliases: ['apfel', 'äpfel'], per100: n(52, 0.3, 14, 0.2), piece: 150 },
  { name: 'Banane', aliases: ['banane'], per100: n(89, 1.1, 23, 0.3), piece: 120 },
  { name: 'Orange', aliases: ['orange', 'apfelsine'], per100: n(47, 0.9, 12, 0.1), piece: 180 },
  { name: 'Zitrone', aliases: ['zitrone', 'limette'], per100: n(29, 1.1, 9, 0.3), piece: 80 },
  { name: 'Beeren', aliases: ['erdbeere', 'himbeere', 'heidelbeere', 'blaubeere', 'beeren'], per100: n(40, 0.8, 9, 0.4) },
  { name: 'Kartoffeln', aliases: ['kartoffel'], per100: n(77, 2, 17, 0.1), piece: 100 },
  { name: 'Süßkartoffel', aliases: ['süßkartoffel', 'süsskartoffel'], per100: n(86, 1.6, 20, 0.1), piece: 250 },
  { name: 'Reis (roh)', aliases: ['reis', 'basmati', 'jasminreis', 'risottoreis'], per100: n(355, 7, 78, 0.6), spoon: 15 },
  { name: 'Nudeln (roh)', aliases: ['nudel', 'spaghetti', 'pasta', 'penne', 'fusilli', 'tagliatelle', 'linguine', 'makkaroni', 'farfalle', 'lasagneplatte', 'gnocchi'], per100: n(357, 12.5, 72, 1.5) },
  { name: 'Haferflocken', aliases: ['haferflocken', 'hafer', 'porridge', 'oats'], per100: n(372, 13.5, 59, 7), spoon: 8 },
  { name: 'Müsli', aliases: ['müsli', 'granola', 'cornflakes'], per100: n(370, 9, 66, 7), spoon: 10 },
  { name: 'Couscous, Bulgur, Quinoa (roh)', aliases: ['couscous', 'bulgur', 'quinoa'], per100: n(365, 13, 72, 2) },
  { name: 'Mehl', aliases: ['mehl', 'speisestärke', 'stärke'], per100: n(364, 10, 76, 1), spoon: 10 },
  { name: 'Brot', aliases: ['brot', 'vollkornbrot', 'baguette', 'ciabatta'], per100: n(230, 8, 43, 1.5), piece: 50 },
  { name: 'Toast', aliases: ['toast'], per100: n(260, 8, 48, 4), piece: 25 },
  { name: 'Brötchen', aliases: ['brötchen', 'semmel', 'bagel'], per100: n(270, 9, 53, 2), piece: 60 },
  { name: 'Wrap', aliases: ['wrap', 'tortilla'], per100: n(300, 8, 50, 7), piece: 60 },
  { name: 'Ei', aliases: ['ei', 'eier', 'eigelb', 'eiweiß'], per100: n(143, 12.6, 0.7, 9.9), piece: 60 },
  { name: 'Milch', aliases: ['milch', 'vollmilch', 'buttermilch'], per100: n(64, 3.4, 4.8, 3.6), unit: 'ml', spoon: 15 },
  { name: 'Pflanzendrink', aliases: ['hafermilch', 'haferdrink', 'sojamilch', 'sojadrink', 'mandelmilch', 'mandeldrink'], per100: n(45, 1, 6, 1.5), unit: 'ml', spoon: 15 },
  { name: 'Joghurt', aliases: ['joghurt', 'jogurt'], per100: n(68, 3.8, 4.7, 3.5), spoon: 20, can: 500 },
  { name: 'Skyr', aliases: ['skyr'], per100: n(63, 11, 4, 0.2), spoon: 20, can: 450 },
  { name: 'Magerquark', aliases: ['quark', 'magerquark'], per100: n(67, 12, 4, 0.3), spoon: 20, can: 500 },
  { name: 'Hüttenkäse', aliases: ['hüttenkäse', 'körniger frischkäse', 'cottage'], per100: n(98, 11, 3.4, 4.3), can: 200 },
  { name: 'Frischkäse', aliases: ['frischkäse'], per100: n(245, 6, 4, 23), spoon: 20 },
  { name: 'Sahne', aliases: ['sahne', 'schlagsahne', 'kochsahne'], per100: n(292, 2.4, 3.2, 30), unit: 'ml', spoon: 15, can: 200 },
  { name: 'Saure Sahne', aliases: ['saure sahne', 'schmand', 'crème fraîche', 'creme fraiche'], per100: n(240, 2.5, 3, 24), spoon: 15, can: 200 },
  { name: 'Butter', aliases: ['butter'], per100: n(741, 0.7, 0.6, 83), spoon: 12 },
  { name: 'Öl', aliases: ['öl', 'olivenöl', 'rapsöl', 'sonnenblumenöl', 'kokosöl', 'sesamöl'], per100: n(884, 0, 0, 100), unit: 'ml', spoon: 10 },
  { name: 'Feta', aliases: ['feta', 'hirtenkäse', 'schafskäse'], per100: n(264, 14, 4, 21), can: 200 },
  { name: 'Mozzarella', aliases: ['mozzarella'], per100: n(250, 18, 1, 19), piece: 125 },
  { name: 'Parmesan', aliases: ['parmesan', 'grana padano', 'pecorino'], per100: n(392, 36, 0, 26), spoon: 6 },
  { name: 'Käse', aliases: ['käse', 'gouda', 'emmentaler', 'cheddar', 'bergkäse'], per100: n(356, 25, 0, 27), piece: 25 },
  { name: 'Hähnchen', aliases: ['hähnchen', 'hühnchen', 'hühnerbrust', 'hähnchenbrust', 'pute', 'putenbrust', 'chicken'], per100: n(110, 23, 0, 1.5) },
  { name: 'Hackfleisch', aliases: ['hack', 'hackfleisch', 'gehacktes'], per100: n(250, 18, 0, 20) },
  { name: 'Rindfleisch', aliases: ['rind', 'steak', 'rinderhack'], per100: n(180, 21, 0, 10) },
  { name: 'Schweinefleisch', aliases: ['schwein', 'schnitzel', 'kotelett'], per100: n(160, 21, 0, 8) },
  { name: 'Schinken', aliases: ['schinken', 'kochschinken'], per100: n(107, 19, 1, 3), piece: 20 },
  { name: 'Salami', aliases: ['salami', 'chorizo'], per100: n(425, 21, 1, 37), piece: 10 },
  { name: 'Speck', aliases: ['speck', 'bacon', 'pancetta'], per100: n(400, 15, 1, 37) },
  { name: 'Wurst', aliases: ['wurst', 'würstchen', 'bratwurst', 'wiener'], per100: n(290, 13, 1, 26), piece: 60 },
  { name: 'Lachs', aliases: ['lachs'], per100: n(208, 20, 0, 13), piece: 125 },
  { name: 'Thunfisch', aliases: ['thunfisch'], per100: n(116, 26, 0, 1), can: 150 },
  { name: 'Fisch', aliases: ['fisch', 'kabeljau', 'seelachs', 'forelle'], per100: n(90, 19, 0, 1), piece: 125 },
  { name: 'Garnelen', aliases: ['garnele', 'shrimp', 'krabben'], per100: n(85, 18, 1, 1) },
  { name: 'Tofu', aliases: ['tofu', 'tempeh'], per100: n(144, 15, 2, 8.7), can: 200 },
  { name: 'Linsen (roh)', aliases: ['linsen'], per100: n(330, 24, 50, 1.5) },
  { name: 'Kichererbsen (Dose)', aliases: ['kichererbse'], per100: n(140, 7, 19, 2.6), can: 240 },
  { name: 'Bohnen (Dose)', aliases: ['bohnen', 'kidneybohnen', 'weiße bohnen', 'schwarze bohnen'], per100: n(110, 7, 15, 0.5), can: 250 },
  { name: 'Mais (Dose)', aliases: ['mais'], per100: n(86, 3.3, 19, 1.4), can: 285 },
  { name: 'Erbsen', aliases: ['erbsen'], per100: n(81, 5.4, 14, 0.4) },
  { name: 'Tomaten', aliases: ['tomate', 'cherrytomate', 'kirschtomate'], per100: n(18, 0.9, 3.9, 0.2), piece: 100 },
  { name: 'Tomaten aus der Dose', aliases: ['passierte tomaten', 'stückige tomaten', 'gehackte tomaten', 'tomatenpassata', 'passata', 'pizzatomaten'], per100: n(32, 1.4, 5, 0.2), can: 400 },
  { name: 'Tomatenmark', aliases: ['tomatenmark'], per100: n(90, 4.5, 15, 0.5), spoon: 15 },
  { name: 'Paprika', aliases: ['paprika', 'paprikaschote'], per100: n(27, 1, 5, 0.3), piece: 160 },
  { name: 'Zucchini', aliases: ['zucchini', 'zucchino'], per100: n(17, 1.2, 3, 0.3), piece: 200 },
  { name: 'Aubergine', aliases: ['aubergine'], per100: n(25, 1, 6, 0.2), piece: 250 },
  { name: 'Zwiebel', aliases: ['zwiebel', 'schalotte', 'frühlingszwiebel', 'lauchzwiebel'], per100: n(40, 1.1, 9, 0.1), piece: 80 },
  { name: 'Knoblauch', aliases: ['knoblauch'], per100: n(149, 6.4, 33, 0.5), piece: 4 },
  { name: 'Ingwer', aliases: ['ingwer'], per100: n(80, 1.8, 18, 0.8), piece: 10 },
  { name: 'Karotte', aliases: ['karotte', 'möhre', 'mohrrübe'], per100: n(41, 0.9, 10, 0.2), piece: 80 },
  { name: 'Brokkoli', aliases: ['brokkoli', 'broccoli', 'blumenkohl'], per100: n(34, 2.8, 7, 0.4), piece: 400 },
  { name: 'Spinat', aliases: ['spinat', 'mangold', 'grünkohl'], per100: n(23, 2.9, 3.6, 0.4) },
  { name: 'Salat', aliases: ['salat', 'rucola', 'feldsalat', 'eisberg', 'römersalat'], per100: n(15, 1.4, 2.9, 0.2), piece: 300 },
  { name: 'Gurke', aliases: ['gurke'], per100: n(15, 0.7, 3.6, 0.1), piece: 400 },
  { name: 'Pilze', aliases: ['pilze', 'champignon', 'pilz'], per100: n(22, 3.1, 3.3, 0.3) },
  { name: 'Lauch', aliases: ['lauch', 'porree', 'sellerie', 'fenchel', 'kohlrabi', 'kürbis', 'rote bete', 'spargel', 'kohl'], per100: n(30, 1.5, 6, 0.3), piece: 300 },
  { name: 'Avocado', aliases: ['avocado'], per100: n(160, 2, 9, 15), piece: 150 },
  { name: 'Oliven', aliases: ['olive'], per100: n(145, 1, 4, 15) },
  { name: 'Nüsse', aliases: ['nüsse', 'nuss', 'mandel', 'cashew', 'haselnuss', 'walnuss', 'pinienkerne', 'kerne', 'samen'], per100: n(600, 20, 15, 52), spoon: 10 },
  { name: 'Erdnussbutter', aliases: ['erdnussbutter', 'erdnussmus', 'nussmus'], per100: n(588, 25, 20, 50), spoon: 16 },
  { name: 'Zucker', aliases: ['zucker', 'puderzucker', 'rohrzucker'], per100: n(387, 0, 100, 0), spoon: 12 },
  { name: 'Honig', aliases: ['honig', 'ahornsirup', 'sirup', 'agavendicksaft'], per100: n(304, 0.3, 82, 0), spoon: 20 },
  { name: 'Marmelade', aliases: ['marmelade', 'konfitüre'], per100: n(250, 0.4, 60, 0.1), spoon: 20 },
  { name: 'Schokolade', aliases: ['schokolade', 'kakao', 'nutella'], per100: n(546, 4.9, 61, 31), piece: 25 },
  { name: 'Brühe', aliases: ['brühe', 'fond', 'bouillon'], per100: n(5, 0.3, 0.5, 0.2), unit: 'ml' },
  { name: 'Kokosmilch', aliases: ['kokosmilch'], per100: n(197, 2, 3, 21), unit: 'ml', can: 400 },
  { name: 'Sojasoße', aliases: ['sojasoße', 'sojasauce', 'senf', 'essig', 'ketchup'], per100: n(60, 3, 8, 0.5), spoon: 15 },
  { name: 'Mayonnaise', aliases: ['mayonnaise', 'mayo', 'aioli'], per100: n(680, 1, 1, 75), spoon: 15 },
  { name: 'Pesto', aliases: ['pesto'], per100: n(460, 5, 5, 46), spoon: 15, can: 190 },
  { name: 'Eiweißpulver', aliases: ['proteinpulver', 'eiweißpulver', 'whey'], per100: n(380, 78, 8, 6), piece: 30 },
  { name: 'Pizza', aliases: ['pizza'], per100: n(250, 10, 30, 10), piece: 350 },
  { name: 'Pommes', aliases: ['pommes'], per100: n(312, 3.4, 41, 15) },
  { name: 'Döner', aliases: ['döner', 'kebab', 'dürüm'], per100: n(215, 12, 20, 10), piece: 400 },
  { name: 'Burger', aliases: ['burger'], per100: n(250, 13, 24, 11), piece: 220 },
  { name: 'Orangensaft', aliases: ['saft', 'orangensaft', 'apfelsaft', 'smoothie'], per100: n(45, 0.7, 10, 0.2), unit: 'ml' },
  { name: 'Limonade', aliases: ['cola', 'limo', 'limonade', 'fanta', 'sprite', 'eistee'], per100: n(42, 0, 10.6, 0), unit: 'ml' },
  { name: 'Bier', aliases: ['bier', 'radler'], per100: n(43, 0.5, 3.6, 0), unit: 'ml' },
  { name: 'Wein', aliases: ['wein', 'sekt', 'prosecco'], per100: n(85, 0.1, 2.6, 0), unit: 'ml' },
  { name: 'Kaffee oder Tee', aliases: ['kaffee', 'espresso', 'tee'], per100: n(2, 0.1, 0.3, 0), unit: 'ml' },
];

const clean = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-zäöüß ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Grundnahrungsmittel zu einem Zutaten- oder Suchnamen (längster Treffer gewinnt: „Salzkartoffeln“ → Kartoffeln) */
export function matchBasic(name: string): BasicFood | null {
  const text = ` ${clean(name)} `;
  let best: { food: BasicFood; len: number } | null = null;
  for (const food of BASIC_FOODS) {
    for (const alias of food.aliases) {
      // kurze Wörter („ei“, „öl“) nur als ganzes Wort, längere auch mitten im Wort („Salzkartoffeln“)
      const hit = alias.length <= 3 ? text.includes(` ${alias} `) : text.includes(alias);
      if (hit && (!best || alias.length > best.len)) best = { food, len: alias.length };
    }
  }
  return best?.food ?? null;
}

/* ---------- Mengen ---------- */

/** Menge einer Zutat in Gramm (bzw. ml); null, wenn sie sich nicht schätzen lässt */
export function gramsOf(amount: string, food: Pick<BasicFood, 'piece' | 'spoon' | 'can'> | null): number | null {
  const m = amount.trim().match(/^([\d.,/½⅓⅔¼¾ ]+?)(?:\s*-\s*([\d.,/½⅓⅔¼¾]+))?\s*([a-zäöüß.]*)$/i);
  if (!m) return null;
  const a = parseNumber(m[1]);
  if (a === null) return null;
  const b = m[2] ? parseNumber(m[2]) : null;
  const v = b !== null ? (a + b) / 2 : a;
  const unit = m[3].toLowerCase().replace(/\.$/, '');
  const spoon = food?.spoon ?? 12;
  switch (unit) {
    case 'g': case 'ml': return v;
    case 'kg': case 'l': return v * 1000;
    case 'mg': return v / 1000;
    case 'cl': return v * 10;
    case 'dl': return v * 100;
    case 'el': return v * spoon;
    case 'tl': return v * spoon / 3;
    case 'msp': case 'prise': case 'prisen': return v * 0.3;
    case 'dose': case 'dosen': case 'pck': case 'päckchen': case 'packung': case 'packungen': case 'becher': case 'glas': case 'gläser':
      return v * (food?.can ?? 250);
    case 'tasse': case 'tassen': return v * 150;
    case 'handvoll': return v * 30;
    case 'bund': return v * 40;
    case 'zweig': case 'zweige': case 'blatt': case 'blätter': return v;
    case '': case 'stk': case 'stück': case 'x': case 'zehe': case 'zehen': case 'scheibe': case 'scheiben':
      return food?.piece ? v * food.piece : null;
    default: return null;
  }
}

/* ---------- Rezepte ---------- */

export interface RecipeNutrition {
  /** je Portion */
  perServing: Nutrients;
  total: Nutrients;
  /** Zutaten, deren Werte Daywerk schätzen konnte */
  known: number;
  count: number;
  unknown: string[];
}

/** Eigene Lebensmittel als Zutat (z. B. gescannter Skyr) – genauer als die Grundliste */
function matchOwn(name: string, foods: Food[]): Food | null {
  const text = clean(name);
  if (!text) return null;
  return foods.find((f) => clean(f.name) === text) ?? foods.find((f) => text.length >= 4 && clean(f.name).includes(text)) ?? null;
}

/** Nährwerte eines Rezepts aus seinen Zutaten (Richtwerte) */
export function recipeNutrition(recipe: Pick<Recipe, 'ingredients' | 'servings'>, foods: Food[] = []): RecipeNutrition {
  const items = parseIngredients(recipe.ingredients);
  let total = ZERO;
  let known = 0;
  const unknown: string[] = [];
  for (const it of items) {
    const own = matchOwn(it.name, foods);
    const basic = own ? null : matchBasic(it.name);
    const per100 = own?.per100 ?? basic?.per100;
    const shape = own ? { piece: own.portion || undefined, can: own.pack || own.portion || undefined } : basic;
    if (!per100) {
      unknown.push(it.name);
      continue;
    }
    if (per100 === ZERO) {
      known++;
      continue;
    }
    const grams = it.amount ? gramsOf(it.amount, shape ?? null) : shape?.piece ?? null;
    if (grams === null) {
      unknown.push(it.name);
      continue;
    }
    total = addN(total, scaleN(per100, grams / 100));
    known++;
  }
  const servings = Math.max(1, recipe.servings || 1);
  return { perServing: roundN(scaleN(total, 1 / servings)), total: roundN(total), known, count: items.length, unknown };
}

/* ---------- Produkte von Open Food Facts ---------- */

export const offProductUrl = (code: string) =>
  `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=code,product_name,product_name_de,generic_name_de,brands,nutriments,serving_quantity,quantity,product_quantity,image_front_small_url`;

export const offSearchUrl = (query: string) =>
  `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}&search_simple=1&action=process&json=1&page_size=15&lc=de&cc=de&fields=code,product_name,product_name_de,brands,nutriments,serving_quantity,quantity,product_quantity,image_front_small_url`;

interface OffProduct {
  code?: string;
  product_name?: string;
  product_name_de?: string;
  generic_name_de?: string;
  brands?: string;
  nutriments?: Record<string, number | string | undefined>;
  serving_quantity?: number | string;
  quantity?: string;
  product_quantity?: number | string;
  image_front_small_url?: string;
}

const num = (v: unknown) => {
  const x = typeof v === 'string' ? Number(v.replace(',', '.')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(x) && x >= 0 ? x : null;
};

/** Ein Produkt von Open Food Facts als Lebensmittel (ohne id); null ohne Namen oder Nährwerte */
export function fromOff(p: OffProduct | null | undefined): Omit<Food, 'id'> | null {
  if (!p) return null;
  const name = (p.product_name_de || p.product_name || p.generic_name_de || '').trim();
  const nm = p.nutriments ?? {};
  const kcal = num(nm['energy-kcal_100g']) ?? (num(nm['energy_100g']) !== null ? num(nm['energy_100g'])! / 4.184 : null);
  if (!name || kcal === null) return null;
  const quantity = (p.quantity ?? '').toLowerCase();
  const unit: 'g' | 'ml' = /\b\d+(?:[.,]\d+)?\s*(ml|l|cl)\b/.test(quantity) ? 'ml' : 'g';
  return {
    name,
    brand: (p.brands ?? '').split(',')[0].trim(),
    barcode: p.code ?? '',
    per100: roundN({ kcal, protein: num(nm.proteins_100g) ?? 0, carbs: num(nm.carbohydrates_100g) ?? 0, fat: num(nm.fat_100g) ?? 0 }),
    unit,
    portion: Math.round(num(p.serving_quantity) ?? 0),
    pack: Math.round(num(p.product_quantity) ?? 0),
    image: p.image_front_small_url ?? '',
  };
}

/** Sieht nach einem Barcode aus (EAN-8, EAN-13, UPC) */
export const isBarcode = (s: string) => /^\d{8}$|^\d{12,14}$/.test(s.trim());

/* ---------- Tage und Ziele ---------- */

export const logNutrients = (l: Pick<FoodLog, 'kcal' | 'protein' | 'carbs' | 'fat'>): Nutrients => ({ kcal: l.kcal, protein: l.protein, carbs: l.carbs, fat: l.fat });

export function dayTotals(log: FoodLog[], date: DateStr): Nutrients {
  return roundN(log.filter((l) => l.date === date).reduce((sum, l) => addN(sum, logNutrients(l)), ZERO));
}

/** Trainingstag: geplant oder erledigt */
export const isTrainingDay = (workouts: Pick<Workout, 'date'>[], date: DateStr) => workouts.some((w) => w.date === date);

/** Eiweißziel des Tages – an Trainingstagen höher */
export function proteinGoal(settings: NutritionSettings, workouts: Pick<Workout, 'date'>[], date: DateStr): number {
  return settings.protein + (isTrainingDay(workouts, date) ? settings.trainingProtein : 0);
}

/** Nährwerte für eine Menge eines Lebensmittels */
export function forAmount(per100: Nutrients, grams: number): Nutrients {
  return roundN(scaleN(per100, Math.max(0, grams) / 100));
}

/* ---------- Auswahl beim Eintragen ---------- */

/** Etwas, das man essen kann: eigenes Lebensmittel, Grundnahrungsmittel oder Rezept */
export interface FoodChoice {
  key: string;
  name: string;
  brand: string;
  per100: Nutrients;
  unit: 'g' | 'ml';
  /** Vorgeschlagene Menge (Portion bzw. Stück) in g/ml */
  portion: number;
  pack: number;
  image: string;
  foodId: ID | null;
}

export const choiceOf = (f: Food): FoodChoice => ({ key: `f:${f.id}`, name: f.name, brand: f.brand, per100: f.per100, unit: f.unit, portion: f.portion, pack: f.pack, image: f.image, foodId: f.id });

const basicChoice = (b: BasicFood): FoodChoice => ({ key: `b:${b.name}`, name: b.name, brand: '', per100: b.per100, unit: b.unit ?? 'g', portion: b.piece ?? 0, pack: b.can ?? 0, image: '', foodId: null });

/** Lebensmittel zur Suche: eigene zuerst (Favoriten, dann oft gegessene), danach die Grundliste */
export function searchFoods(query: string, foods: Food[], log: FoodLog[] = [], limit = 12): FoodChoice[] {
  const q = clean(query);
  const used = new Map<string, number>();
  for (const l of log) if (l.foodId) used.set(l.foodId, (used.get(l.foodId) ?? 0) + 1);
  const own = foods
    .filter((f) => !q || clean(`${f.name} ${f.brand}`).includes(q) || f.barcode === query.trim())
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0) || a.name.localeCompare(b.name))
    .map(choiceOf);
  const basic = !q ? [] : BASIC_FOODS
    .filter((b) => b.per100 !== ZERO && (clean(b.name).includes(q) || b.aliases.some((a) => a.startsWith(q) || (q.length >= 4 && a.includes(q)))))
    .map(basicChoice);
  return [...own, ...basic].slice(0, limit);
}

/** Zuletzt Gegessenes zum schnellen Wiederholen (ein Eintrag je Name, häufigste zuerst) */
export function recentFoods(log: FoodLog[], before: DateStr, days = 21, limit = 8): FoodLog[] {
  const from = addDays(before, -days);
  const byName = new Map<string, { last: FoodLog; count: number }>();
  for (const l of log) {
    if (l.date < from || l.date > before) continue;
    const k = l.name.toLowerCase();
    const cur = byName.get(k);
    if (!cur) byName.set(k, { last: l, count: 1 });
    else byName.set(k, { last: l.date >= cur.last.date ? l : cur.last, count: cur.count + 1 });
  }
  return [...byName.values()].sort((a, b) => b.count - a.count || b.last.date.localeCompare(a.last.date)).slice(0, limit).map((x) => x.last);
}

/** Eintrag fürs Ernährungstagebuch aus einer Auswahl und Menge */
export function logFor(choice: FoodChoice, grams: number, date: DateStr, slot: FoodSlot): Omit<FoodLog, 'id'> {
  return { date, slot, name: choice.brand ? `${choice.name} (${choice.brand})` : choice.name, amount: Math.round(grams), unit: choice.unit, foodId: choice.foodId, recipeId: null, ...forAmount(choice.per100, grams) };
}

/** Eintrag für Portionen eines Rezepts */
export function logRecipe(recipe: Recipe, portions: number, date: DateStr, slot: FoodSlot, foods: Food[] = []): Omit<FoodLog, 'id'> {
  const { perServing } = recipeNutrition(recipe, foods);
  return { date, slot, name: recipe.title, amount: portions, unit: 'Portion', foodId: null, recipeId: recipe.id, ...roundN(scaleN(perServing, portions)) };
}

/* ---------- Wasser ---------- */

export const waterOn = (water: WaterLog[], date: DateStr) => water.find((w) => w.date === date)?.ml ?? 0;

/** Wasser ändern (+250 ml, −250 ml); nie unter 0 */
export function addWater(data: Data, date: DateStr, delta: number, newId: () => ID): Data {
  const list = data.water ?? [];
  const cur = list.find((w) => w.date === date);
  const ml = Math.max(0, Math.min(10_000, (cur?.ml ?? 0) + delta));
  if ((cur?.ml ?? 0) === ml) return data;
  return { ...data, water: cur ? list.map((w) => (w === cur ? { ...w, ml } : w)) : [...list, { id: newId(), date, ml }] };
}

/* ---------- Woche ---------- */

export interface DaySummary {
  date: DateStr;
  kcal: number;
  protein: number;
  water: number;
  proteinGoal: number;
  training: boolean;
  /** Etwas eingetragen */
  logged: boolean;
  /** Eiweißziel erreicht und Kalorien höchstens 10 % drüber */
  hit: boolean;
}

export function daySummary(data: Pick<Data, 'foodLog' | 'water' | 'workouts'>, settings: NutritionSettings, date: DateStr): DaySummary {
  const totals = dayTotals(data.foodLog ?? [], date);
  const goal = proteinGoal(settings, data.workouts, date);
  const logged = (data.foodLog ?? []).some((l) => l.date === date);
  return {
    date,
    kcal: totals.kcal,
    protein: totals.protein,
    water: waterOn(data.water ?? [], date),
    proteinGoal: goal,
    training: isTrainingDay(data.workouts, date),
    logged,
    hit: logged && totals.protein >= goal && totals.kcal <= settings.kcal * 1.1,
  };
}

/** Die sieben Tage bis einschließlich `end` */
export function weekSummary(data: Pick<Data, 'foodLog' | 'water' | 'workouts'>, settings: NutritionSettings, end: DateStr): DaySummary[] {
  return Array.from({ length: 7 }, (_, i) => daySummary(data, settings, addDays(end, i - 6)));
}

/** „1.640 kcal · 112 g Eiweiß · 1,8 l“ */
export function summaryLine(s: Pick<DaySummary, 'kcal' | 'protein' | 'water'>): string {
  const parts = [`${Math.round(s.kcal).toLocaleString('de-DE')} kcal`, `${Math.round(s.protein)} g Eiweiß`];
  if (s.water > 0) parts.push(`${(s.water / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} l`);
  return parts.join(' · ');
}

/* ---------- Wasser: Gewohnheit und Essen sind ein Zähler ---------- */

/** ml je Einheit der Gewohnheit (null = keine Wassermenge) */
function mlPerUnit(unit: string | undefined): number | null {
  const u = (unit ?? '').trim().toLowerCase();
  if (u === 'l' || u === 'liter') return 1000;
  if (u === 'ml') return 1;
  return null;
}

/** Die Wasser-Gewohnheit (z. B. „2 Liter Wasser“ mit Einheit l), falls es eine gibt */
export function waterHabit(habits: Data['habits']): { id: ID; ml: number } | null {
  for (const h of habits) {
    const ml = mlPerUnit(h.unit);
    if (ml && h.target && (/wasser|water|trinken/i.test(h.name) || h.icon === '💧')) return { id: h.id, ml };
  }
  return null;
}

/**
 * Hält Wasser bei Essen und die Wasser-Gewohnheit gleich: Hat sich eine Seite für einen Tag
 * geändert, zieht die andere mit (die Gewohnheit gewinnt, wenn sich beide geändert haben).
 * Gibt `next` unverändert zurück, wenn nichts zu tun ist.
 */
export function linkWater(prev: Data, next: Data, newId: () => ID): Data {
  if (prev.habitLogs === next.habitLogs && prev.water === next.water && prev.habits === next.habits) return next;
  const habit = waterHabit(next.habits);
  if (!habit) return next;
  const logMl = (d: Data, date: DateStr) => {
    const l = d.habitLogs.find((x) => x.habitId === habit.id && x.date === date);
    return l ? Math.round((l.amount ?? 0) * habit.ml) : 0;
  };
  const days = new Set<DateStr>();
  for (const l of [...prev.habitLogs, ...next.habitLogs]) if (l.habitId === habit.id) days.add(l.date);
  for (const w of [...(prev.water ?? []), ...(next.water ?? [])]) days.add(w.date);
  let out = next;
  for (const date of days) {
    const habitNow = logMl(next, date);
    const waterNow = waterOn(next.water ?? [], date);
    if (habitNow === waterNow) continue;
    const habitChanged = habitNow !== logMl(prev, date);
    const waterChanged = waterNow !== waterOn(prev.water ?? [], date);
    if (habitChanged) {
      out = addWater(out, date, habitNow - waterOn(out.water ?? [], date), newId);
    } else if (waterChanged) {
      const amount = Math.round((waterNow / habit.ml) * 1000) / 1000;
      const log = out.habitLogs.find((x) => x.habitId === habit.id && x.date === date);
      const habitLogs = amount === 0
        ? out.habitLogs.filter((x) => x !== log)
        : log
          ? out.habitLogs.map((x) => (x === log ? { ...x, amount } : x))
          : [...out.habitLogs, { id: newId(), habitId: habit.id, date, amount }];
      out = { ...out, habitLogs };
    }
  }
  return out;
}
