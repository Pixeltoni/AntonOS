import { useEffect, useMemo, useRef, useState } from 'react';
import { CapacitorHttp } from '@capacitor/core';
import { Globe, Plus, ScanBarcode, Star } from 'lucide-react';
import { useStore } from '../store';
import type { DateStr, Food, FoodLog, FoodSlot, Recipe } from '../types';
import { extras, isNativeApp } from '../lib/native';
import {
  choiceOf, FOOD_SLOTS, forAmount, fromOff, roundN, scaleN, isBarcode, logFor, logRecipe, offProductUrl, offSearchUrl, recentFoods, recipeNutrition, searchFoods, slotAt, type FoodChoice, type Nutrients,
} from '../lib/nutrition';
import { Sheet } from './sheet';
import { useToast } from './toast';
import { toBase64 } from './receipt';
import { Choice, Empty, Field, Stat, Stepper } from './ui';

type OffFood = Omit<Food, 'id'>;

/** JSON von Open Food Facts: in der App ohne CORS per CapacitorHttp, im Browser direkt */
async function getJson(url: string): Promise<{ status: number; body: unknown } | null> {
  try {
    if (isNativeApp()) {
      const r = await CapacitorHttp.get({ url, headers: { Accept: 'application/json', 'User-Agent': 'Daywerk/1.0 (iOS-App)' }, connectTimeout: 8000, readTimeout: 12_000 });
      return { status: r.status, body: typeof r.data === 'string' ? JSON.parse(r.data) : r.data };
    }
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return null;
  }
}

/** Produkt zu einem Barcode; „offline“, wenn Open Food Facts nicht erreichbar ist */
export async function lookupBarcode(code: string): Promise<OffFood | null | 'offline'> {
  const r = await getJson(offProductUrl(code.trim()));
  if (!r) return 'offline';
  const body = r.body as { status?: number; product?: Parameters<typeof fromOff>[0] } | null;
  if (r.status === 404 || !body || body.status === 0) return null;
  const food = fromOff({ ...body.product, code: body.product?.code || code.trim() });
  return food;
}

/** Suche bei Open Food Facts (Deutschland zuerst) */
export async function searchOnline(query: string): Promise<OffFood[] | 'offline'> {
  const r = await getJson(offSearchUrl(query.trim()));
  if (!r) return 'offline';
  const products = ((r.body as { products?: Parameters<typeof fromOff>[0][] } | null)?.products ?? []);
  const seen = new Set<string>();
  return products.map(fromOff).filter((f): f is OffFood => !!f && !seen.has(f.barcode || f.name) && !!seen.add(f.barcode || f.name));
}

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<{ rawValue: string }[]>;
}

/** Barcode auf einem Foto: in der App über Vision, im Browser über BarcodeDetector (falls vorhanden) */
async function readBarcode(file: File): Promise<string[]> {
  if (isNativeApp()) {
    const image = await toBase64(file);
    const { codes } = await extras((p) => p.detectBarcodes({ image }), { codes: [] as string[] });
    return codes;
  }
  const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
  if (!Detector) return [];
  try {
    const bitmap = await createImageBitmap(file);
    const found = await new Detector({ formats: ['ean_13', 'ean_8', 'upc_e', 'upc_a'] }).detect(bitmap);
    return found.map((f) => f.rawValue);
  } catch {
    return [];
  }
}

/** Knopf „Scannen“: Foto von der Kamera, Barcode lesen, Nummer weitergeben. `icon`: nur das Symbol */
export function ScanButton({ onCode, icon }: { onCode: (code: string) => void; icon?: boolean }) {
  const { show } = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const onPhoto = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    const codes = await readBarcode(f);
    setBusy(false);
    const code = codes.find(isBarcode) ?? codes[0];
    if (code) return onCode(code);
    show(isNativeApp() || 'BarcodeDetector' in window ? 'Kein Barcode erkannt. Halte die Kamera näher und gerade auf die Striche.' : 'Dieser Browser liest keine Barcodes. Tipp die Nummer unter den Strichen einfach ins Suchfeld.', undefined, 6000);
  };
  return (
    <>
      <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" className={icon ? 'icon' : 'with-icon'} onClick={() => file.current?.click()} disabled={busy} aria-label="Barcode scannen">
        <ScanBarcode size={22} strokeWidth={1.7} aria-hidden="true" />{!icon && (busy ? 'Liest …' : 'Scannen')}
      </button>
    </>
  );
}

export const fmtKcal = (v: number) => `${Math.round(v).toLocaleString('de-DE')} kcal`;
export const fmtG = (v: number) => `${(Math.round(v * 10) / 10).toLocaleString('de-DE', { maximumFractionDigits: v >= 10 ? 0 : 1 })} g`;

/** „550 kcal, 24 g Eiweiß“ */
export const shortLine = (n: Pick<Nutrients, 'kcal' | 'protein'>) => `${fmtKcal(n.kcal)}, ${fmtG(n.protein)} Eiweiß`;

/** „150 g“, „1,5 Portionen“ */
export const amountOf = (l: Pick<FoodLog, 'amount' | 'unit'>) =>
  l.unit === 'Portion' ? `${l.amount.toLocaleString('de-DE')} ${l.amount === 1 ? 'Portion' : 'Portionen'}` : `${l.amount} ${l.unit}`;

/** Nährwerte als vier Zahlen */
export function NutrientStats({ n }: { n: Nutrients }) {
  return (
    <div className="stats four">
      <Stat label="kcal" value={Math.round(n.kcal).toLocaleString('de-DE')} />
      <Stat label="Eiweiß" value={fmtG(n.protein)} />
      <Stat label="Kohlenhydrate" value={fmtG(n.carbs)} />
      <Stat label="Fett" value={fmtG(n.fat)} />
    </div>
  );
}

type Step =
  | { kind: 'search' }
  | { kind: 'amount'; choice: FoodChoice; pending?: OffFood }
  | { kind: 'recipe'; recipe: Recipe }
  | { kind: 'custom'; barcode: string; name: string };

/** Fenster: etwas Gegessenes eintragen – suchen, scannen, Rezept wählen oder eigenes Lebensmittel anlegen */
export function FoodSheet({ date, slot: initialSlot, recipeId, code, onClose }: { date: DateStr; slot?: FoodSlot; recipeId?: string; code?: string; onClose: () => void }) {
  const { data, add, update } = useStore();
  const { show } = useToast();
  const foods = data.foods ?? [];
  const log = data.foodLog ?? [];
  const startRecipe = recipeId ? data.recipes.find((r) => r.id === recipeId) : undefined;
  const [step, setStep] = useState<Step>(startRecipe ? { kind: 'recipe', recipe: startRecipe } : { kind: 'search' });
  const [slot, setSlot] = useState<FoodSlot>(initialSlot ?? slotAt(new Date()));
  const [query, setQuery] = useState(code ?? '');
  const [online, setOnline] = useState<OffFood[] | null>(null);
  const [busy, setBusy] = useState<'' | 'online' | 'code'>('');
  const [grams, setGrams] = useState(100);
  const [portions, setPortions] = useState(1);

  const q = query.trim();
  const results = useMemo(() => searchFoods(q, foods, log), [q, foods, log]);
  const recipes = useMemo(() => (q ? data.recipes.filter((r) => r.title.toLowerCase().includes(q.toLowerCase())).slice(0, 5) : []), [q, data.recipes]);
  const recent = useMemo(() => (q ? [] : recentFoods(log, date)), [q, log, date]);

  const pick = (choice: FoodChoice, pending?: OffFood) => {
    setGrams(choice.portion || 100);
    setStep({ kind: 'amount', choice, pending });
  };
  const pickOff = (f: OffFood) => {
    const own = f.barcode ? foods.find((x) => x.barcode === f.barcode) : undefined;
    if (own) pick(choiceOf(own));
    else pick({ key: `off:${f.barcode || f.name}`, name: f.name, brand: f.brand, per100: f.per100, unit: f.unit, portion: f.portion, pack: f.pack, image: f.image, foodId: null }, f);
  };

  const byCode = async (code: string) => {
    const own = foods.find((f) => f.barcode === code);
    if (own) return pick(choiceOf(own));
    setBusy('code');
    const found = await lookupBarcode(code);
    setBusy('');
    if (found === 'offline') return show('Open Food Facts ist gerade nicht erreichbar. Bist du online?');
    if (!found) {
      show('Dieses Produkt kennt Open Food Facts noch nicht. Leg es einfach selbst an.', undefined, 6000);
      return setStep({ kind: 'custom', barcode: code, name: q && !isBarcode(q) ? q : '' });
    }
    pickOff(found);
  };

  const scanned = (c: string) => {
    setQuery(c);
    setOnline(null);
    void byCode(c);
  };

  // Aus „Scannen“ geöffnet: Produkt gleich nachschlagen
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !code) return;
    started.current = true;
    void byCode(code);
  }, [code]);

  const runOnline = async () => {
    setBusy('online');
    const found = await searchOnline(q);
    setBusy('');
    if (found === 'offline') return show('Open Food Facts ist gerade nicht erreichbar. Bist du online?');
    setOnline(found);
  };

  const repeat = (l: FoodLog) => {
    const copy: Partial<FoodLog> = { ...l };
    delete copy.id;
    add('foodLog', { ...(copy as Omit<FoodLog, 'id'>), date, slot });
    show(`${l.name} eingetragen`);
    onClose();
  };

  const submitAmount = () => {
    if (step.kind !== 'amount' || grams <= 0) return;
    let choice = step.choice;
    // Gescannte und online gefundene Produkte merkt sich Daywerk für das nächste Mal
    if (step.pending && !choice.foodId) {
      const id = add('foods', step.pending);
      choice = { ...choice, foodId: id };
    }
    add('foodLog', logFor(choice, grams, date, slot));
    show(`${choice.name} eingetragen`);
    onClose();
  };

  const submitRecipe = () => {
    if (step.kind !== 'recipe' || portions <= 0) return;
    add('foodLog', logRecipe(step.recipe, portions, date, slot, foods));
    show(`${step.recipe.title} eingetragen`);
    onClose();
  };

  const slotPicker = <Choice label="Mahlzeit" value={slot} options={FOOD_SLOTS.map((s) => [s.id, s.label.replace('essen', '')] as const)} onChange={setSlot} />;
  const other = <button type="button" className="link" onClick={() => setStep({ kind: 'search' })}>Etwas anderes wählen</button>;

  if (step.kind === 'custom') return <CustomFoodSheet barcode={step.barcode} name={step.name} onClose={onClose} onBack={() => setStep({ kind: 'search' })} onSaved={(food) => pick(choiceOf(food))} />;

  if (step.kind === 'recipe') {
    const nut = recipeNutrition(step.recipe, foods);
    const total = roundN(scaleN(nut.perServing, portions));
    return (
      <Sheet title={step.recipe.title} submitLabel="Eintragen" submitDisabled={portions <= 0 || nut.known === 0} onClose={onClose} onSubmit={submitRecipe}>
        {slotPicker}
        <Field title="Portionen"><Stepper label="Portionen" value={portions.toLocaleString('de-DE')} onStep={(d) => setPortions((p) => Math.max(0.5, p + d * 0.5))} canDown={portions > 0.5} /></Field>
        <NutrientStats n={total} />
        <CoverageNote nut={nut} />
        {!startRecipe && other}
      </Sheet>
    );
  }

  if (step.kind === 'amount') {
    const { choice } = step;
    const own = choice.foodId ? foods.find((f) => f.id === choice.foodId) : undefined;
    const n = forAmount(choice.per100, grams);
    const u = choice.unit;
    const picks: [string, number][] = [];
    if (choice.portion > 0) picks.push([`1 Portion, ${choice.portion} ${u}`, choice.portion], ['2 Portionen', choice.portion * 2]);
    if (choice.pack > 0 && choice.pack !== choice.portion) picks.push([`Ganze Packung, ${choice.pack} ${u}`, choice.pack]);
    for (const v of [50, 100, 200]) if (v !== choice.portion) picks.push([`${v} ${u}`, v]);
    return (
      <Sheet title={choice.name} submitLabel="Eintragen" submitDisabled={grams <= 0} onClose={onClose} onSubmit={submitAmount}>
        <div className="row picked">
          {choice.image && <img src={choice.image} alt="" loading="lazy" />}
          <span className="grow muted">{[choice.brand, `${fmtKcal(choice.per100.kcal)} je 100 ${u}`].filter(Boolean).join(', ')}</span>
          {own && (
            <button type="button" className={`icon star ${own.favorite ? 'on' : ''}`} aria-pressed={!!own.favorite} aria-label={own.favorite ? 'Nicht mehr merken' : 'Oben in der Suche merken'} onClick={() => update('foods', own.id, { favorite: !own.favorite })}>
              <Star size={20} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}
        </div>
        <label className="big-number">
          <input type="number" inputMode="decimal" min={0} step="any" value={grams || ''} style={{ ['--ch' as string]: Math.max(1, String(grams || 0).length) }} onChange={(e) => setGrams(Math.max(0, Number(e.target.value.replace(',', '.')) || 0))} autoFocus aria-label={`Menge in ${u}`} />
          <span>{u}</span>
        </label>
        <div className="chips scroll-x">
          {picks.map(([text, v]) => <button key={text} type="button" className={grams === v ? 'selected' : ''} onClick={() => setGrams(v)}>{text}</button>)}
        </div>
        {slotPicker}
        <NutrientStats n={n} />
        {!choice.foodId && !step.pending && <p className="note">Richtwerte für {choice.name}. Genauer wird es mit einem gescannten Produkt.</p>}
        {other}
      </Sheet>
    );
  }

  return (
    <Sheet title="Was gab es?" onClose={onClose}>
      <div className="search-field">
        <input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOnline(null); }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (isBarcode(q)) void byCode(q);
            else if (q.length >= 3) void runOnline();
          }}
          placeholder="Suchen oder Barcode"
          aria-label="Lebensmittel suchen"
          enterKeyHint="search"
          autoFocus={!code}
        />
        <ScanButton icon onCode={scanned} />
      </div>
      {slotPicker}

      {isBarcode(q) && (
        <button type="button" className="row-button" onClick={() => void byCode(q)} disabled={busy === 'code'}>
          <ScanBarcode size={22} strokeWidth={1.7} /><span className="grow">{busy === 'code' ? 'Suche Produkt …' : `Barcode ${q} nachschlagen`}</span>
        </button>
      )}

      {recent.length > 0 && (
        <>
          <h3>Zuletzt gegessen</h3>
          <ul className="list">
            {recent.map((l) => <li key={l.id}><button type="button" className="row-button" onClick={() => repeat(l)}><span className="grow"><strong>{l.name}</strong><small>{amountOf(l)}, {shortLine(l)}</small></span><Plus size={20} className="chevron" aria-hidden="true" /></button></li>)}
          </ul>
        </>
      )}

      {(results.length > 0 || recipes.length > 0) && (
        <ul className="list">
          {recipes.map((r) => {
            const nut = recipeNutrition(r, foods);
            return <FoodRow key={r.id} name={r.title} text={`Rezept${nut.known ? `, je Portion ${shortLine(nut.perServing)}` : ''}`} onClick={() => { setPortions(1); setStep({ kind: 'recipe', recipe: r }); }} />;
          })}
          {results.map((c) => <FoodRow key={c.key} name={c.name} image={c.image} text={[c.brand, `${shortLine(c.per100)} je 100 ${c.unit}`, !c.foodId ? 'Richtwert' : ''].filter(Boolean).join(', ')} onClick={() => pick(c)} />)}
        </ul>
      )}

      {q.length >= 3 && !isBarcode(q) && online === null && (
        <button type="button" className="row-button ruled" onClick={() => void runOnline()} disabled={busy === 'online'}>
          <Globe size={22} strokeWidth={1.7} /><span className="grow">{busy === 'online' ? 'Suche bei Open Food Facts …' : `„${q}“ bei Open Food Facts suchen`}</span>
        </button>
      )}
      {online && (
        <>
          <h3>Open Food Facts</h3>
          {online.length === 0 ? <Empty>Nichts gefunden.</Empty> : (
            <ul className="list">{online.map((f) => <FoodRow key={f.barcode || f.name} name={f.name} image={f.image} text={[f.brand, `${shortLine(f.per100)} je 100 ${f.unit}`].filter(Boolean).join(', ')} onClick={() => pickOff(f)} />)}</ul>
          )}
        </>
      )}

      <button type="button" className="link" onClick={() => setStep({ kind: 'custom', barcode: isBarcode(q) ? q : '', name: isBarcode(q) ? '' : q })}>Eigenes Lebensmittel anlegen</button>
    </Sheet>
  );
}

function FoodRow({ name, text, image, onClick }: { name: string; text: string; image?: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" className="row-button" onClick={onClick}>
        {image ? <img className="cover-small" src={image} alt="" loading="lazy" /> : null}
        <span className="grow"><strong>{name}</strong><small>{text}</small></span>
      </button>
    </li>
  );
}

/** Wie viele Zutaten Daywerk schätzen konnte */
export function CoverageNote({ nut }: { nut: ReturnType<typeof recipeNutrition> }) {
  if (nut.count === 0) return <p className="note">Ohne Zutaten lassen sich keine Nährwerte schätzen.</p>;
  if (nut.unknown.length === 0) return <p className="note">Geschätzt aus allen {nut.count} Zutaten.</p>;
  return <p className="note">Geschätzt aus {nut.known} von {nut.count} Zutaten, ohne {nut.unknown.slice(0, 3).join(', ')}{nut.unknown.length > 3 ? ' …' : ''}. Mit Mengen in g, ml, EL oder Stück wird es genauer.</p>;
}

/** Eigenes Lebensmittel (z. B. ein Produkt, das Open Food Facts nicht kennt) */
function CustomFoodSheet({ barcode, name, onClose, onBack, onSaved }: { barcode: string; name: string; onClose: () => void; onBack: () => void; onSaved: (f: Food) => void }) {
  const { add } = useStore();
  const [f, setF] = useState({ name, brand: '', kcal: '', protein: '', carbs: '', fat: '', unit: 'g' as 'g' | 'ml', portion: '' });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const num = (v: string) => Math.max(0, Number(v.replace(',', '.')) || 0);
  const ok = f.name.trim() && f.kcal.trim();
  return (
    <Sheet
      title="Lebensmittel"
      submitLabel="Weiter"
      submitDisabled={!ok}
      onClose={onClose}
      onSubmit={() => {
        if (!ok) return;
        const food: Omit<Food, 'id'> = { name: f.name.trim(), brand: f.brand.trim(), barcode, per100: { kcal: num(f.kcal), protein: num(f.protein), carbs: num(f.carbs), fat: num(f.fat) }, unit: f.unit, portion: Math.round(num(f.portion)), pack: 0, image: '' };
        const id = add('foods', food);
        onSaved({ ...food, id });
      }}
    >
      <label className="name-field"><span>Name</span><input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="z. B. Proteinriegel" required autoFocus /></label>
      <p className="muted">Die Werte stehen auf der Packung unter „Nährwerte je 100 {f.unit}“.{barcode ? ` Daywerk merkt sich den Barcode ${barcode}.` : ''}</p>
      <label>Marke<input value={f.brand} onChange={(e) => set('brand', e.target.value)} placeholder="optional" /></label>
      <label>Einheit
        <select value={f.unit} onChange={(e) => set('unit', e.target.value)}>
          <option value="g">Gramm</option>
          <option value="ml">Milliliter</option>
        </select>
      </label>
      <label>kcal je 100 {f.unit}<input inputMode="decimal" value={f.kcal} onChange={(e) => set('kcal', e.target.value)} placeholder="nötig" required /></label>
      <label>Eiweiß in g<input inputMode="decimal" value={f.protein} onChange={(e) => set('protein', e.target.value)} placeholder="0" /></label>
      <label>Kohlenhydrate in g<input inputMode="decimal" value={f.carbs} onChange={(e) => set('carbs', e.target.value)} placeholder="0" /></label>
      <label>Fett in g<input inputMode="decimal" value={f.fat} onChange={(e) => set('fat', e.target.value)} placeholder="0" /></label>
      <label>Eine Portion in {f.unit}<input inputMode="decimal" value={f.portion} onChange={(e) => set('portion', e.target.value)} placeholder="z. B. 45" /></label>
      <button type="button" className="link" onClick={onBack}>Zurück zur Suche</button>
    </Sheet>
  );
}
