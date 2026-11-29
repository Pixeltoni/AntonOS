import { useMemo, useState } from 'react';
import { Check, Dumbbell, GlassWater, Plus } from 'lucide-react';
import { newId, useStore } from '../store';
import type { DateStr, FoodSlot, NutritionSettings, Recipe } from '../types';
import { addDays, parseDate, today } from '../lib/dates';
import { mealTitle } from '../lib/recipes';
import {
  addWater, dayTotals, daySummary, defaultNutrition, FOOD_SLOTS, logRecipe, recipeNutrition, roundN, summaryLine, weekSummary,
} from '../lib/nutrition';
import { RING_COLORS, RING_TRACKS } from '../lib/rings';
import { Rings } from '../components/rings';
import { CountUp, Empty, Panel, Stepper } from '../components/ui';
import { CoverageNote, FoodSheet, NutrientTiles, ScanButton, fmtG, fmtKcal, shortLine } from '../components/nutrition';
import { useToast } from '../components/toast';

const WATER_STEP = 250;

export function useNutritionSettings(): [NutritionSettings, (patch: Partial<NutritionSettings>) => void] {
  const { data, updateSettings } = useStore();
  const settings = { ...defaultNutrition(), ...(data.settings.nutrition ?? {}) };
  return [settings, (patch) => updateSettings({ nutrition: { ...settings, ...patch } })];
}

const dayHead = (d: DateStr, t: DateStr) =>
  d === t ? 'Heute' : d === addDays(t, -1) ? 'Gestern' : parseDate(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

const liters = (ml: number) => (ml / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 });

/** Tab „Heute“ auf der Essen-Seite: Ringe für Kalorien, Eiweiß und Wasser, Eingetragenes, Woche und Ziele */
export function NutritionToday() {
  const { data, add, remove, mutate } = useStore();
  const { show } = useToast();
  const [settings, setSettings] = useNutritionSettings();
  const t = today();
  const [date, setDate] = useState(t);
  const [sheet, setSheet] = useState<{ slot?: FoodSlot; recipeId?: string; code?: string } | null>(null);
  const day = daySummary(data, settings, date);
  const totals = dayTotals(data.foodLog ?? [], date);
  const entries = (data.foodLog ?? []).filter((l) => l.date === date);
  const week = useMemo(() => weekSummary(data, settings, t), [data, settings, t]);

  // Geplante Rezepte des Tages, die noch nicht eingetragen sind
  // (je Mahlzeit: dasselbe Rezept mittags und abends zählt zweimal)
  const planned = data.meals.filter((m) => m.date === date && !entries.some((l) => l.slot === m.slot && (m.recipeId ? l.recipeId === m.recipeId : l.name === m.title)));

  const water = (delta: number) => mutate((d) => addWater(d, date, delta, newId));
  const drink = () => {
    water(WATER_STEP);
    show(`${WATER_STEP} ml Wasser · ${liters(day.water + WATER_STEP)} l ${date === t ? 'heute' : 'an dem Tag'}`, { label: 'Widerrufen', run: () => water(-WATER_STEP) });
  };

  const logPlanned = (recipe: Recipe, portions: number, slot: FoodSlot) => {
    add('foodLog', logRecipe(recipe, portions, date, slot, data.foods ?? []));
    show(`${recipe.title} eingetragen`);
  };

  const rings = [
    { share: settings.kcal ? totals.kcal / settings.kcal : 0, color: RING_COLORS.learn, track: RING_TRACKS.learn },
    { share: day.proteinGoal ? totals.protein / day.proteinGoal : 0, color: RING_COLORS.move, track: RING_TRACKS.move },
    { share: settings.water ? day.water / settings.water : 0, color: RING_COLORS.habits, track: RING_TRACKS.habits },
  ];
  const left = Math.round(settings.kcal - totals.kcal);

  return (
    <div className="food">
      <section className="food-hero rise-in" aria-label={`Essen ${dayHead(date, t)}`}>
        <div className="row between food-hero-top">
          <span className="food-kicker">Essen · {dayHead(date, t)}</span>
          <span className="food-daynav">
            <button type="button" onClick={() => setDate(addDays(date, -1))} aria-label="Tag davor">‹</button>
            <button type="button" onClick={() => setDate(addDays(date, 1))} disabled={date >= t} aria-label="Tag danach">›</button>
          </span>
        </div>
        <div className="food-hero-main">
          <div className="food-hero-ring">
            <Rings rings={rings} size={132} stroke={10} />
            <span>
              <strong><CountUp value={Math.abs(left)} format={(v) => Math.round(v).toLocaleString('de-DE')} /></strong>
              <small>{left >= 0 ? 'kcal übrig' : 'kcal drüber'}</small>
            </span>
          </div>
          <div className="food-hero-side">
            <div className="food-bar">
              <span><i style={{ background: RING_COLORS.learn }} />Kalorien</span>
              <span><strong>{Math.round(totals.kcal).toLocaleString('de-DE')}</strong><small> / {settings.kcal.toLocaleString('de-DE')} kcal</small></span>
            </div>
            <div className="food-bar">
              <span><i style={{ background: RING_COLORS.move }} />Eiweiß{day.training && <em className="food-training"><Dumbbell size={12} /> +{settings.trainingProtein} g Training</em>}</span>
              <span><strong>{Math.round(totals.protein)}</strong><small> / {day.proteinGoal} g</small></span>
            </div>
            <div className="food-bar">
              <span><i style={{ background: RING_COLORS.habits }} />Wasser</span>
              <span><strong>{liters(day.water)}</strong><small> / {liters(settings.water)} l</small></span>
            </div>
          </div>
        </div>
        <div className="food-hero-actions">
          <ScanButton className="food-btn brand" onCode={(code) => setSheet({ code })} />
          <button type="button" className="food-btn" onClick={() => setSheet({})}><Plus size={18} /><span>Eintragen</span></button>
          <button type="button" className="food-btn food-water" onClick={drink} aria-label={`${WATER_STEP} ml Wasser getrunken`} title={`${WATER_STEP} ml Wasser`}><GlassWater size={18} /><Plus size={13} strokeWidth={3} /></button>
        </div>
      </section>

      {planned.length > 0 && (
        <Panel title={date === t ? 'Heute geplant' : 'Geplant'}>
          <ul className="list dense food-list">
            {planned.map((m) => {
              const recipe = m.recipeId ? data.recipes.find((r) => r.id === m.recipeId) : undefined;
              const slot: FoodSlot = m.slot;
              if (!recipe) {
                return (
                  <li key={m.id} className="row">
                    <span className="grow">{mealTitle(m, data.recipes)}<span className="muted small"> · {FOOD_SLOTS.find((s) => s.id === slot)?.label}</span></span>
                    <button type="button" className="small" onClick={() => setSheet({ slot })}>Eintragen</button>
                  </li>
                );
              }
              const nut = recipeNutrition(recipe, data.foods ?? []);
              return (
                <li key={m.id} className="row">
                  <span className="grow">
                    <a href={`#/essen/${recipe.id}`}><strong>{recipe.title}</strong></a>
                    <span className="muted small">{FOOD_SLOTS.find((s) => s.id === slot)?.label}{nut.known ? ` · je Portion ${shortLine(nut.perServing)}` : ''}</span>
                  </span>
                  <button type="button" className="small primary" onClick={() => logPlanned(recipe, 1, slot)} disabled={nut.known === 0}>Gegessen</button>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <Panel title="Gegessen" actions={entries.length > 0 && <span className="muted small">{summaryLine(day)}</span>}>
        {entries.length === 0 && <Empty>{date === t ? 'Noch nichts eingetragen. Scann einen Barcode, such ein Lebensmittel oder trag ein Rezept ein.' : 'An diesem Tag ist nichts eingetragen.'}</Empty>}
        {FOOD_SLOTS.map((s) => {
          const list = entries.filter((l) => l.slot === s.id);
          if (!list.length) return null;
          const sum = roundN(list.reduce((a, l) => ({ kcal: a.kcal + l.kcal, protein: a.protein + l.protein, carbs: 0, fat: 0 }), { kcal: 0, protein: 0, carbs: 0, fat: 0 }));
          return (
            <div key={s.id} className="food-slot">
              <div className="row between food-slot-head">
                <h3>{s.label}</h3>
                <span className="muted small">{shortLine(sum)}</span>
                <button type="button" className="icon" onClick={() => setSheet({ slot: s.id })} aria-label={`Zu ${s.label} hinzufügen`}><Plus size={16} /></button>
              </div>
              <ul className="list dense food-list">
                {list.map((l) => (
                  <li key={l.id} className="row">
                    <span className="grow">
                      <strong>{l.name}</strong>
                      <span className="muted small">{l.unit === 'Portion' ? `${l.amount.toLocaleString('de-DE')} ${l.amount === 1 ? 'Portion' : 'Portionen'}` : `${l.amount} ${l.unit}`} · {shortLine(l)}</span>
                    </span>
                    <button
                      type="button"
                      className="icon"
                      aria-label={`${l.name} entfernen`}
                      onClick={() => {
                        remove('foodLog', l.id);
                        const copy: Partial<typeof l> = { ...l };
                        delete copy.id;
                        show(`${l.name} entfernt`, { label: 'Widerrufen', run: () => add('foodLog', copy as Omit<typeof l, 'id'>) });
                      }}
                    >×</button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {entries.length > 0 && <NutrientTiles n={totals} className="food-day-tiles" />}
      </Panel>

      <Panel title="Diese Woche">
        <div className="food-week" role="list">
          {week.map((d) => {
            const share = d.proteinGoal ? Math.min(1, d.protein / d.proteinGoal) : 0;
            return (
              <button
                key={d.date}
                type="button"
                role="listitem"
                className={`food-week-day ${d.date === date ? 'selected' : ''} ${d.hit ? 'hit' : ''} ${d.logged ? '' : 'empty'}`}
                onClick={() => setDate(d.date)}
                aria-label={`${dayHead(d.date, t)}: ${d.logged ? `${summaryLine(d)}${d.hit ? ', Ziel erreicht' : ''}` : 'nichts eingetragen'}`}
              >
                <span className="food-week-bar"><span style={{ height: `${Math.round(share * 100)}%` }} /></span>
                <span className="food-week-mark">{d.hit ? <Check size={12} strokeWidth={3} /> : d.training ? <Dumbbell size={11} /> : null}</span>
                <strong>{parseDate(d.date).toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')}</strong>
                <small>{d.logged ? Math.round(d.kcal).toLocaleString('de-DE') : '–'}</small>
              </button>
            );
          })}
        </div>
        <p className="muted small">Balken: Eiweiß im Verhältnis zum Ziel, darunter die Kalorien. Ein Haken heißt Eiweiß geschafft und höchstens 10 % über den Kalorien.</p>
      </Panel>

      <Panel title="Ziele">
        <div className="food-goals">
          <div className="sunrise-row"><span className="grow">Kalorien am Tag</span><Stepper label="Kalorien" value={`${settings.kcal.toLocaleString('de-DE')} kcal`} onStep={(dir) => setSettings({ kcal: Math.max(1000, Math.min(6000, settings.kcal + dir * 50)) })} /></div>
          <div className="sunrise-row"><span className="grow">Eiweiß am Tag</span><Stepper label="Eiweiß" value={`${settings.protein} g`} onStep={(dir) => setSettings({ protein: Math.max(20, Math.min(400, settings.protein + dir * 5)) })} /></div>
          <div className="sunrise-row">
            <span className="grow">An Trainingstagen zusätzlich<span className="small muted sunrise-hint">Gilt an jedem Tag mit eingetragenem oder geplantem Training.</span></span>
            <Stepper label="Eiweiß an Trainingstagen" value={`+${settings.trainingProtein} g`} canDown={settings.trainingProtein > 0} onStep={(dir) => setSettings({ trainingProtein: Math.max(0, Math.min(150, settings.trainingProtein + dir * 5)) })} />
          </div>
          <div className="sunrise-row"><span className="grow">Wasser am Tag</span><Stepper label="Wasser" value={`${liters(settings.water)} l`} onStep={(dir) => setSettings({ water: Math.max(500, Math.min(6000, settings.water + dir * 250)) })} /></div>
        </div>
        <p className="muted small">Barcodes und Produktwerte kommen von Open Food Facts, einer freien Datenbank. Richtwerte für Grundnahrungsmittel und Rezepte sind Schätzungen.</p>
      </Panel>

      {sheet && <FoodSheet date={date} slot={sheet.slot} recipeId={sheet.recipeId} code={sheet.code} onClose={() => setSheet(null)} />}
    </div>
  );
}

/** Nährwerte eines Rezepts (je Portion) mit „Gegessen“ */
export function RecipeNutritionPanel({ recipe }: { recipe: Recipe }) {
  const { data } = useStore();
  const [sheet, setSheet] = useState(false);
  const nut = recipeNutrition(recipe, data.foods ?? []);
  if (nut.count === 0) return null;
  return (
    <Panel title="Nährwerte je Portion" actions={nut.known > 0 && <button type="button" onClick={() => setSheet(true)}>Gegessen</button>}>
      {nut.known > 0 ? <NutrientTiles n={nut.perServing} /> : null}
      <CoverageNote nut={nut} />
      {sheet && <FoodSheet date={today()} recipeId={recipe.id} onClose={() => setSheet(false)} />}
    </Panel>
  );
}

/** Eiweiß-Haken im Wochenplan: Ziel an dem Tag geschafft */
export function DayHitMark({ date }: { date: DateStr }) {
  const { data } = useStore();
  const [settings] = useNutritionSettings();
  if (date > today()) return null;
  const d = daySummary(data, settings, date);
  if (!d.logged) return null;
  return (
    <span className={`food-hit ${d.hit ? 'on' : ''}`} title={`${summaryLine(d)}${d.hit ? ' – Ziel erreicht' : ''}`} aria-label={d.hit ? 'Ernährungsziel erreicht' : `Eiweiß ${Math.round(d.protein)} von ${d.proteinGoal} g`}>
      {d.hit ? <Check size={10} strokeWidth={3.2} /> : `${Math.round(d.protein)} g Eiweiß`}
    </span>
  );
}

/** Eine Zeile „1.640 kcal · 112 g Eiweiß · 1,8 l“ mit Balken fürs Eiweiß (Dashboard, Heute) */
export function NutritionLine() {
  const { data } = useStore();
  const [settings] = useNutritionSettings();
  const t = today();
  const d = daySummary(data, settings, t);
  if (!d.logged && !d.water) return null;
  const share = d.proteinGoal ? Math.min(1, d.protein / d.proteinGoal) : 0;
  return (
    <a className="food-line" href="#/essen">
      <span className="grow">
        <strong>{fmtKcal(d.kcal)}</strong>
        <span className="muted small"> · {fmtG(d.protein)} von {d.proteinGoal} g Eiweiß{d.water ? ` · ${liters(d.water)} l` : ''}</span>
      </span>
      <span className="food-line-bar" aria-hidden><span style={{ width: `${Math.round(share * 100)}%` }} /></span>
    </a>
  );
}

