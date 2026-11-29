import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CapacitorHttp } from '@capacitor/core';
import { Camera, Globe, Plus, ScanBarcode, Star } from 'lucide-react';
import { useStore } from '../store';
import type { DateStr, Food, FoodLog, FoodSlot, Recipe } from '../types';
import { extras, isNativeApp } from '../lib/native';
import {
  choiceOf, FOOD_SLOTS, forAmount, fromOff, roundN, scaleN, isBarcode, logFor, logRecipe, offProductUrl, offSearchUrl, recentFoods, recipeNutrition, searchFoods, slotAt, type FoodChoice, type Nutrients,
} from '../lib/nutrition';
import { Sheet } from './sheet';
import { useToast } from './toast';
import { toBase64 } from './receipt';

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

/** Knopf „Scannen“: Foto von der Kamera, Barcode lesen, Nummer weitergeben */
export function ScanButton({ onCode, className = '', children }: { onCode: (code: string) => void; className?: string; children?: ReactNode }) {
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
    show(isNativeApp() || 'BarcodeDetector' in window ? 'Kein Barcode erkannt. Halte die Kamera näher und gerade auf die Striche.' : 'Dieser Browser liest keine Barcodes – tipp die Nummer unter den Strichen einfach ins Suchfeld.', undefined, 6000);
  };
  return (
    <>
      <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" className={className} onClick={() => file.current?.click()} disabled={busy} aria-label="Barcode scannen">
        {isNativeApp() ? <Camera size={18} /> : <ScanBarcode size={18} />}<span>{busy ? 'Liest …' : children ?? 'Scannen'}</span>
      </button>
    </>
  );
}

export const fmtKcal = (v: number) => `${Math.round(v).toLocaleString('de-DE')} kcal`;
export const fmtG = (v: number) => `${(Math.round(v * 10) / 10).toLocaleString('de-DE', { maximumFractionDigits: v >= 10 ? 0 : 1 })} g`;

/** „550 kcal · 24 g Eiweiß“ */
export const shortLine = (n: Pick<Nutrients, 'kcal' | 'protein'>) => `${fmtKcal(n.kcal)} · ${fmtG(n.protein)} Eiweiß`;

/** Nährwerte als vier kleine Kacheln */
export function NutrientTiles({ n, className = '' }: { n: Nutrients; className?: string }) {
  return (
    <div className={`food-tiles ${className}`}>
      <span><strong>{Math.round(n.kcal).toLocaleString('de-DE')}</strong><small>kcal</small></span>
      <span><strong>{fmtG(n.protein)}</strong><small>Eiweiß</small></span>
      <span><strong>{fmtG(n.carbs)}</strong><small>Kohlenhydr.</small></span>
      <span><strong>{fmtG(n.fat)}</strong><small>Fett</small></span>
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
      show('Dieses Produkt kennt Open Food Facts noch nicht – leg es einfach selbst an.', undefined, 6000);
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

  const slotPicker = (
    <div className="segmented food-slots" role="radiogroup" aria-label="Mahlzeit">
      {FOOD_SLOTS.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={slot === s.id} className={slot === s.id ? 'selected' : ''} onClick={() => setSlot(s.id)}>{s.label.replace('essen', '')}</button>
      ))}
    </div>
  );

  if (step.kind === 'custom') return <CustomFoodSheet barcode={step.barcode} name={step.name} onClose={onClose} onBack={() => setStep({ kind: 'search' })} onSaved={(food) => pick(choiceOf(food))} />;

  if (step.kind === 'recipe') {
    const nut = recipeNutrition(step.recipe, foods);
    const total = roundN(scaleN(nut.perServing, portions));
    return (
      <Sheet title="Rezept eintragen" submitLabel="Eintragen" submitDisabled={portions <= 0 || nut.known === 0} onClose={onClose} onSubmit={submitRecipe}>
        <div className="food-picked">
          <strong>{step.recipe.title}</strong>
          <span className="muted small">je Portion {shortLine(nut.perServing)}</span>
        </div>
        {slotPicker}
        <div className="row between">
          <span>Portionen</span>
          <div className="stepper" role="group" aria-label="Portionen">
            <button type="button" onClick={() => setPortions((p) => Math.max(0.5, p - 0.5))} aria-label="Portionen weniger">−</button>
            <output>{portions.toLocaleString('de-DE')}</output>
            <button type="button" onClick={() => setPortions((p) => p + 0.5)} aria-label="Portionen mehr">+</button>
          </div>
        </div>
        <NutrientTiles n={total} />
        <CoverageNote nut={nut} />
        {!startRecipe && <button type="button" className="link small" onClick={() => setStep({ kind: 'search' })}>‹ Etwas anderes</button>}
      </Sheet>
    );
  }

  if (step.kind === 'amount') {
    const { choice } = step;
    const own = choice.foodId ? foods.find((f) => f.id === choice.foodId) : undefined;
    const n = forAmount(choice.per100, grams);
    const u = choice.unit;
    return (
      <Sheet title="Wie viel?" submitLabel="Eintragen" submitDisabled={grams <= 0} onClose={onClose} onSubmit={submitAmount}>
        <div className="food-picked">
          {choice.image && <img src={choice.image} alt="" loading="lazy" />}
          <span className="grow">
            <strong>{choice.name}</strong>
            <span className="muted small">{[choice.brand, `${fmtKcal(choice.per100.kcal)} je 100 ${u}`].filter(Boolean).join(' · ')}</span>
          </span>
          {own && (
            <button type="button" className={`icon food-star ${own.favorite ? 'on' : ''}`} aria-pressed={!!own.favorite} aria-label={own.favorite ? 'Nicht mehr merken' : 'Oben in der Suche merken'} onClick={() => update('foods', own.id, { favorite: !own.favorite })}>
              <Star size={18} fill={own.favorite ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>
        {slotPicker}
        <div className="row food-amount">
          <label className="grow">Menge
            <span className="food-amount-input">
              <input type="number" inputMode="decimal" min={0} step="any" value={grams || ''} onChange={(e) => setGrams(Math.max(0, Number(e.target.value.replace(',', '.')) || 0))} autoFocus aria-label={`Menge in ${u}`} />
              <span className="muted">{u}</span>
            </span>
          </label>
        </div>
        <div className="chip-row">
          {choice.portion > 0 && <button type="button" className={`food-chip ${grams === choice.portion ? 'on' : ''}`} onClick={() => setGrams(choice.portion)}>1 Portion · {choice.portion} {u}</button>}
          {choice.portion > 0 && <button type="button" className={`food-chip ${grams === choice.portion * 2 ? 'on' : ''}`} onClick={() => setGrams(choice.portion * 2)}>2 Portionen</button>}
          {choice.pack > 0 && choice.pack !== choice.portion && <button type="button" className={`food-chip ${grams === choice.pack ? 'on' : ''}`} onClick={() => setGrams(choice.pack)}>Ganze Packung · {choice.pack} {u}</button>}
          {[50, 100, 200].filter((v) => v !== choice.portion).map((v) => <button key={v} type="button" className={`food-chip ${grams === v ? 'on' : ''}`} onClick={() => setGrams(v)}>{v} {u}</button>)}
        </div>
        <NutrientTiles n={n} />
        {!choice.foodId && !step.pending && <p className="muted small">Richtwerte für {choice.name}. Genauer wird es mit einem gescannten Produkt.</p>}
        <button type="button" className="link small" onClick={() => setStep({ kind: 'search' })}>‹ Etwas anderes</button>
      </Sheet>
    );
  }

  return (
    <Sheet title="Essen eintragen" onClose={onClose}>
      <div className="row food-search">
        <input
          className="grow"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOnline(null); }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (isBarcode(q)) void byCode(q);
            else if (q.length >= 3) void runOnline();
          }}
          placeholder="Suchen oder Barcode eintippen"
          aria-label="Lebensmittel suchen"
          enterKeyHint="search"
          autoFocus={!code}
        />
        <ScanButton className="food-scan" onCode={scanned} />
      </div>
      {slotPicker}

      {isBarcode(q) && (
        <button type="button" className="food-row" onClick={() => void byCode(q)} disabled={busy === 'code'}>
          <ScanBarcode size={18} /><span className="grow">{busy === 'code' ? 'Suche Produkt …' : `Barcode ${q} nachschlagen`}</span>
        </button>
      )}

      {recent.length > 0 && (
        <>
          <h3 className="food-head">Zuletzt gegessen</h3>
          <ul className="list dense food-list">
            {recent.map((l) => (
              <li key={l.id}>
                <button type="button" className="food-row" onClick={() => repeat(l)}>
                  <span className="grow"><strong>{l.name}</strong><span className="muted small">{l.unit === 'Portion' ? `${l.amount.toLocaleString('de-DE')} ${l.amount === 1 ? 'Portion' : 'Portionen'}` : `${l.amount} ${l.unit}`} · {shortLine(l)}</span></span>
                  <Plus size={18} className="food-plus" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {(results.length > 0 || recipes.length > 0) && (
        <ul className="list dense food-list">
          {recipes.map((r) => {
            const nut = recipeNutrition(r, foods);
            return (
              <li key={r.id}>
                <button type="button" className="food-row" onClick={() => { setPortions(1); setStep({ kind: 'recipe', recipe: r }); }}>
                  <span className="grow"><strong>{r.title}</strong><span className="muted small">Rezept{nut.known ? ` · je Portion ${shortLine(nut.perServing)}` : ''}</span></span>
                </button>
              </li>
            );
          })}
          {results.map((c) => (
            <li key={c.key}>
              <button type="button" className="food-row" onClick={() => pick(c)}>
                {c.image ? <img src={c.image} alt="" loading="lazy" /> : null}
                <span className="grow"><strong>{c.name}</strong><span className="muted small">{[c.brand, `${fmtKcal(c.per100.kcal)} · ${fmtG(c.per100.protein)} Eiweiß je 100 ${c.unit}`, !c.foodId ? 'Richtwert' : ''].filter(Boolean).join(' · ')}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {q.length >= 3 && !isBarcode(q) && online === null && (
        <button type="button" className="food-row" onClick={() => void runOnline()} disabled={busy === 'online'}>
          <Globe size={18} /><span className="grow">{busy === 'online' ? 'Suche bei Open Food Facts …' : `„${q}“ bei Open Food Facts suchen`}</span>
        </button>
      )}
      {online && (
        <>
          <h3 className="food-head">Open Food Facts</h3>
          {online.length === 0 ? <p className="muted small">Nichts gefunden.</p> : (
            <ul className="list dense food-list">
              {online.map((f) => (
                <li key={f.barcode || f.name}>
                  <button type="button" className="food-row" onClick={() => pickOff(f)}>
                    {f.image ? <img src={f.image} alt="" loading="lazy" /> : null}
                    <span className="grow"><strong>{f.name}</strong><span className="muted small">{[f.brand, `${fmtKcal(f.per100.kcal)} · ${fmtG(f.per100.protein)} Eiweiß je 100 ${f.unit}`].filter(Boolean).join(' · ')}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <button type="button" className="link small food-custom" onClick={() => setStep({ kind: 'custom', barcode: isBarcode(q) ? q : '', name: isBarcode(q) ? '' : q })}>
        Eigenes Lebensmittel anlegen
      </button>
    </Sheet>
  );
}

/** Wie viele Zutaten Daywerk schätzen konnte */
export function CoverageNote({ nut }: { nut: ReturnType<typeof recipeNutrition> }) {
  if (nut.count === 0) return <p className="muted small">Ohne Zutaten lassen sich keine Nährwerte schätzen.</p>;
  if (nut.unknown.length === 0) return <p className="muted small">Geschätzt aus allen {nut.count} Zutaten.</p>;
  return <p className="muted small">Geschätzt aus {nut.known} von {nut.count} Zutaten – ohne {nut.unknown.slice(0, 3).join(', ')}{nut.unknown.length > 3 ? ' …' : ''}. Mit Mengen in g, ml, EL oder Stück wird es genauer.</p>;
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
      title="Eigenes Lebensmittel"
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
      <p className="muted small">Die Werte stehen auf der Packung unter „Nährwerte je 100 {f.unit}“.{barcode ? ` Daywerk merkt sich den Barcode ${barcode}.` : ''}</p>
      <div className="form-grid">
        <label className="full">Name<input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="z. B. Proteinriegel Erdnuss" required autoFocus /></label>
        <label>Marke<input value={f.brand} onChange={(e) => set('brand', e.target.value)} placeholder="optional" /></label>
        <label>Einheit
          <select value={f.unit} onChange={(e) => set('unit', e.target.value)}>
            <option value="g">Gramm</option>
            <option value="ml">Milliliter</option>
          </select>
        </label>
        <label>kcal je 100 {f.unit}<input inputMode="decimal" value={f.kcal} onChange={(e) => set('kcal', e.target.value)} required /></label>
        <label>Eiweiß (g)<input inputMode="decimal" value={f.protein} onChange={(e) => set('protein', e.target.value)} /></label>
        <label>Kohlenhydrate (g)<input inputMode="decimal" value={f.carbs} onChange={(e) => set('carbs', e.target.value)} /></label>
        <label>Fett (g)<input inputMode="decimal" value={f.fat} onChange={(e) => set('fat', e.target.value)} /></label>
        <label className="full">Eine Portion ({f.unit})<input inputMode="decimal" value={f.portion} onChange={(e) => set('portion', e.target.value)} placeholder="z. B. 45 für einen Riegel" /></label>
      </div>
      <button type="button" className="link small" onClick={onBack}>‹ Zurück zur Suche</button>
    </Sheet>
  );
}
