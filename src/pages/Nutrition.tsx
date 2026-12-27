import { useMemo, useState } from 'react';
import { Beef, Flame, GlassWater, Plus, Trash2 } from 'lucide-react';
import { newId, useStore } from '../store';
import type { DateStr, FoodLog, FoodSlot, NutritionSettings, Recipe } from '../types';
import { longDate, parseDate, today } from '../lib/dates';
import { mealTitle } from '../lib/recipes';
import { addWater, dayTotals, daySummary, defaultNutrition, FOOD_SLOTS, logRecipe, recipeNutrition, summaryLine, weekSummary } from '../lib/nutrition';
import type { Line } from '../lib/headline';
import { tap } from '../lib/haptics';
import { amountOf, CoverageNote, FoodSheet, NutrientStats, ScanButton, fmtG, fmtKcal, shortLine } from '../components/nutrition';
import { usePressMenu } from '../components/pressmenu';
import { Sheet } from '../components/sheet';
import { useToast } from '../components/toast';
import { Bars, Empty, Field, Meter, Panel, Ring, Stepper } from '../components/ui';
import { useDelete } from '../components/undo';

const WATER_STEP = 250;

export function useNutritionSettings(): [NutritionSettings, (patch: Partial<NutritionSettings>) => void] {
  const { data, updateSettings } = useStore();
  const settings = { ...defaultNutrition(), ...(data.settings.nutrition ?? {}) };
  return [settings, (patch) => updateSettings({ nutrition: { ...settings, ...patch } })];
}

const liters = (ml: number) => (ml / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 });
const count = (v: number) => Math.round(v).toLocaleString('de-DE');

/** „Noch 740 kcal. 82 von 135 g Eiweiß, 1,2 von 2 Litern Wasser.“ */
export function useFoodLine(date: DateStr): Line {
  const { data } = useStore();
  const [settings] = useNutritionSettings();
  const d = daySummary(data, settings, date);
  const left = Math.round(settings.kcal - d.kcal);
  if (!d.logged && !d.water) return [date === today() ? 'Noch nichts eingetragen.' : 'Nichts eingetragen.', `Ziel sind ${count(settings.kcal)} kcal und ${d.proteinGoal} g Eiweiß.`];
  return [left >= 0 ? `Noch ${count(left)} kcal.` : `${count(-left)} kcal drüber.`, `${Math.round(d.protein)} von ${d.proteinGoal} g Eiweiß${d.training ? ' am Trainingstag' : ''}, ${liters(d.water)} von ${liters(settings.water)} Litern Wasser.`];
}

/** Ein Tag auf der Essen-Seite: drei Ringe, Geplantes, Gegessenes und die Woche */
export function NutritionDay({ date, onDate }: { date: DateStr; onDate: (date: DateStr) => void }) {
  const { data, add, mutate } = useStore();
  const { show } = useToast();
  const del = useDelete();
  const menu = usePressMenu();
  const [settings] = useNutritionSettings();
  const t = today();
  const [sheet, setSheet] = useState<{ slot?: FoodSlot; code?: string } | null>(null);
  const [goals, setGoals] = useState(false);
  const day = daySummary(data, settings, date);
  const totals = dayTotals(data.foodLog ?? [], date);
  const entries = (data.foodLog ?? []).filter((l) => l.date === date);
  const week = useMemo(() => weekSummary(data, settings, t), [data, settings, t]);

  // Geplante Gerichte des Tages, die noch nicht eingetragen sind (je Mahlzeit: dasselbe Rezept mittags und abends zählt zweimal)
  const planned = data.meals.filter((m) => m.date === date && !entries.some((l) => l.slot === m.slot && (m.recipeId ? l.recipeId === m.recipeId : l.name === m.title)));

  const water = (delta: number) => mutate((d) => addWater(d, date, delta, newId));
  const drink = () => {
    tap();
    water(WATER_STEP);
    show(`${WATER_STEP} ml Wasser, ${liters(day.water + WATER_STEP)} Liter ${date === t ? 'heute' : 'an dem Tag'}`, { label: 'Widerrufen', run: () => water(-WATER_STEP) });
  };
  const logPlanned = (recipe: Recipe, slot: FoodSlot) => {
    add('foodLog', logRecipe(recipe, 1, date, slot, data.foods ?? []));
    show(`${recipe.title} eingetragen`);
  };
  const entryMenu = (l: FoodLog) => menu.press(() => ({
    title: l.name, hint: `${amountOf(l)}, ${shortLine(l)}`, detail: `${fmtG(l.carbs)} Kohlenhydrate, ${fmtG(l.fat)} Fett`,
    entries: [{ label: 'Löschen', icon: <Trash2 size={20} />, danger: true, run: () => del('foodLog', l.id, l.name) }],
  }));

  return (
    <>
      <div className="rings three">
        <button type="button" onClick={() => setGoals(true)} aria-label={`${fmtKcal(totals.kcal)} von ${fmtKcal(settings.kcal)}, Ziele ändern`}>
          <Ring share={settings.kcal ? totals.kcal / settings.kcal : 0} icon={<Flame strokeWidth={1.7} />} /><b>{count(totals.kcal)}</b><small>kcal</small>
        </button>
        <button type="button" onClick={() => setGoals(true)} aria-label={`${Math.round(totals.protein)} von ${day.proteinGoal} g Eiweiß, Ziele ändern`}>
          <Ring share={day.proteinGoal ? totals.protein / day.proteinGoal : 0} icon={<Beef strokeWidth={1.7} />} /><b>{Math.round(totals.protein)} g</b><small>Eiweiß</small>
        </button>
        <button type="button" onClick={drink} aria-label={`${liters(day.water)} von ${liters(settings.water)} Litern Wasser, ${WATER_STEP} ml eintragen`}>
          <Ring share={settings.water ? day.water / settings.water : 0} icon={<GlassWater strokeWidth={1.7} />} /><b>{liters(day.water)} l</b><small>Wasser</small>
        </button>
      </div>
      <div className="row fill">
        <ScanButton onCode={(code) => setSheet({ code })} />
        <button type="button" className="primary" onClick={() => setSheet({})}>Eintragen</button>
      </div>

      {planned.length > 0 && (
        <Panel title="Geplant">
          <ul className="list">
            {planned.map((m) => {
              const recipe = m.recipeId ? data.recipes.find((r) => r.id === m.recipeId) : undefined;
              const slot = FOOD_SLOTS.find((s) => s.id === m.slot)?.label ?? '';
              const nut = recipe && recipeNutrition(recipe, data.foods ?? []);
              const known = !!nut?.known;
              return (
                <li key={m.id}>
                  {recipe
                    ? <a className="grow" href={`#/essen/${recipe.id}`}><strong>{recipe.title}</strong><small>{slot}{known ? `, ${shortLine(nut.perServing)}` : ''}</small></a>
                    : <span className="grow"><strong>{mealTitle(m, data.recipes)}</strong><small>{slot}</small></span>}
                  <button type="button" className="small-pill" onClick={() => (recipe && known ? logPlanned(recipe, m.slot) : setSheet({ slot: m.slot }))}>{recipe && known ? 'Gegessen' : 'Eintragen'}</button>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      {FOOD_SLOTS.map((s) => {
        const list = entries.filter((l) => l.slot === s.id);
        if (!list.length) return null;
        return (
          <Panel key={s.id} title={s.label} actions={<button type="button" className="icon" onClick={() => setSheet({ slot: s.id })} aria-label={`Zu ${s.label} hinzufügen`}><Plus size={22} aria-hidden="true" /></button>}>
            <ul className="list">
              {list.map((l) => <li key={l.id} {...entryMenu(l)}><span className="grow"><strong>{l.name}</strong><small>{amountOf(l)}, {fmtG(l.protein)} Eiweiß</small></span><span className="value">{fmtKcal(l.kcal)}</span></li>)}
            </ul>
          </Panel>
        );
      })}
      {entries.length === 0 && <Empty>{date === t ? 'Scann einen Barcode, such ein Lebensmittel oder trag ein Rezept ein.' : 'An diesem Tag ist nichts eingetragen.'}</Empty>}
      {entries.length > 0 && <NutrientStats n={totals} />}

      <Panel title="Diese Woche">
        <Bars
          label="Eiweiß im Verhältnis zum Ziel" max={1} onPick={onDate}
          bars={week.map((d) => ({
            key: d.date, value: d.proteinGoal ? Math.min(1, d.protein / d.proteinGoal) : 0, now: d.date === date, done: d.hit,
            text: parseDate(d.date).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2),
            label: `${longDate(d.date)}: ${d.logged ? `${summaryLine(d)}${d.hit ? ', Ziel erreicht' : ''}` : 'nichts eingetragen'}`,
          }))}
        />
        <p className="note">Der Balken zeigt das Eiweiß. Ein Punkt heißt: Eiweiß geschafft und höchstens 10 % über den Kalorien.</p>
      </Panel>
      <button type="button" className="link" onClick={() => setGoals(true)}>Ziele ändern</button>

      {menu.element}
      {goals && <GoalsSheet onClose={() => setGoals(false)} />}
      {sheet && <FoodSheet date={date} slot={sheet.slot} code={sheet.code} onClose={() => setSheet(null)} />}
    </>
  );
}

function GoalsSheet({ onClose }: { onClose: () => void }) {
  const [settings, set] = useNutritionSettings();
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  return (
    <Sheet title="Ziele am Tag" onClose={onClose}>
      <Field title="Kalorien" text="kcal"><Stepper label="Kalorien" value={count(settings.kcal)} onStep={(d) => set({ kcal: clamp(settings.kcal + d * 50, 1000, 6000) })} /></Field>
      <Field title="Eiweiß" text="Gramm"><Stepper label="Eiweiß" value={settings.protein} onStep={(d) => set({ protein: clamp(settings.protein + d * 5, 20, 400) })} /></Field>
      <Field title="Mehr Eiweiß beim Training" text="Gramm, an Tagen mit Training"><Stepper label="Eiweiß an Trainingstagen" value={`+${settings.trainingProtein}`} canDown={settings.trainingProtein > 0} onStep={(d) => set({ trainingProtein: clamp(settings.trainingProtein + d * 5, 0, 150) })} /></Field>
      <Field title="Wasser" text="Liter"><Stepper label="Wasser" value={liters(settings.water)} onStep={(d) => set({ water: clamp(settings.water + d * 250, 500, 6000) })} /></Field>
      <p className="note">Barcodes und Produktwerte kommen von Open Food Facts, einer freien Datenbank. Werte für Grundnahrungsmittel und Rezepte sind Schätzungen.</p>
    </Sheet>
  );
}

/** Nährwerte eines Rezepts (je Portion) mit „Gegessen“ */
export function RecipeNutritionPanel({ recipe }: { recipe: Recipe }) {
  const { data } = useStore();
  const [sheet, setSheet] = useState(false);
  const nut = recipeNutrition(recipe, data.foods ?? []);
  if (nut.count === 0) return null;
  return (
    <Panel title="Nährwerte je Portion" actions={nut.known > 0 && <button type="button" className="small-pill" onClick={() => setSheet(true)}>Gegessen</button>}>
      {nut.known > 0 ? <NutrientStats n={nut.perServing} /> : null}
      <CoverageNote nut={nut} />
      {sheet && <FoodSheet date={today()} recipeId={recipe.id} onClose={() => setSheet(false)} />}
    </Panel>
  );
}

/** Wie viel Eiweiß an dem Tag war, im Wochenplan */
export function DayProtein({ date }: { date: DateStr }) {
  const { data } = useStore();
  const [settings] = useNutritionSettings();
  if (date > today()) return null;
  const d = daySummary(data, settings, date);
  if (!d.logged) return null;
  return <span className="value">{d.hit ? 'Ziel erreicht' : `${Math.round(d.protein)} von ${d.proteinGoal} g Eiweiß`}</span>;
}

/** Eine Zeile mit Balken fürs Eiweiß (Übersicht, „Heute“) */
export function NutritionLine() {
  const { data } = useStore();
  const [settings] = useNutritionSettings();
  const d = daySummary(data, settings, today());
  if (!d.logged && !d.water) return null;
  return (
    <ul className="meters">
      <Meter href="#/essen" name={fmtKcal(d.kcal)} text={`${Math.round(d.protein)} von ${d.proteinGoal} g Eiweiß${d.water ? `, ${liters(d.water)} l Wasser` : ''}`} share={d.proteinGoal ? d.protein / d.proteinGoal : 0} />
    </ul>
  );
}

