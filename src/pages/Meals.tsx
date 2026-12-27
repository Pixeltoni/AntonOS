import { useEffect, useRef, useState } from 'react';
import { CalendarPlus, Link2, ListOrdered, Pencil, Plus, ShoppingCart, Star, Trash2, UtensilsCrossed } from 'lucide-react';
import { useStore } from '../store';
import type { DateStr, ID, Meal, MealSlot, Recipe, WidgetVariant } from '../types';
import { addDays, longDate, parseDate, today } from '../lib/dates';
import { weekDays } from '../lib/calendar';
import { amount, duration, listing, type Line } from '../lib/headline';
import { safeHttpUrl } from '../lib/life';
import { categorize } from '../lib/shopping';
import { MEAL_SLOTS, mealTitle, missingIngredients, parseIngredients, parseSteps, plannedIngredients, scaleAmount, type Ingredient } from '../lib/recipes';
import { readLocal, writeLocal } from '../components/nav';
import { Full, Segments } from '../components/full';
import { usePressMenu } from '../components/pressmenu';
import { RecipeImport } from '../components/recipeimport';
import { AddButton, Sheet } from '../components/sheet';
import { useToast } from '../components/toast';
import { CheckCircle, Choice, Empty, Field, PageHeader, Pair, Panel, Stepper } from '../components/ui';
import { useDelete } from '../components/undo';
import { Cover, ImageInput } from '../components/widgets';
import { DayProtein, NutritionDay, NutritionLine, RecipeNutritionPanel, useFoodLine } from './Nutrition';

type Draft = Omit<Recipe, 'id'>;
const blank = (): Draft => ({ title: '', minutes: 30, servings: 2, ingredients: '', steps: '', image: '', url: '', tags: '' });

const slotName = (id: MealSlot) => MEAL_SLOTS.find((s) => s.id === id)?.label ?? '';
const portions = (n: number) => `${n} ${n === 1 ? 'Portion' : 'Portionen'}`;
const favoritesFirst = (a: Recipe, b: Recipe) => Number(!!b.favorite) - Number(!!a.favorite) || a.title.localeCompare(b.title);

/** Zutaten auf die Einkaufsliste – was schon offen draufsteht, kommt nicht doppelt. */
function useAddToShopping() {
  const { data, add } = useStore();
  const { show } = useToast();
  return (items: Ingredient[]) => {
    const open = new Set(data.shopping.filter((s) => !s.done).map((s) => s.name.toLowerCase()));
    const fresh = items.filter((i) => !open.has(i.name.toLowerCase()));
    for (const i of fresh) add('shopping', { name: i.name, amount: i.amount, aisle: categorize(i.name), done: false, added: today() });
    show(fresh.length ? `${fresh.length} ${fresh.length === 1 ? 'Zutat' : 'Zutaten'} auf der Einkaufsliste` : 'Steht schon alles auf der Einkaufsliste', { label: 'Ansehen', run: () => (location.hash = '#/einkauf') });
  };
}

/** Blatt: Rezept anlegen (auch aus einem Link) oder ändern */
function RecipeSheet({ recipe, onSave, onClose }: { recipe?: Recipe; onSave: (r: Draft) => void; onClose: () => void }) {
  const del = useDelete();
  const [r, setR] = useState<Draft>(recipe ?? blank);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setR((x) => ({ ...x, [k]: v }));
  return (
    <Sheet title={recipe ? 'Rezept' : 'Neues Rezept'} submitLabel="Sichern" submitDisabled={!r.title.trim()} onClose={onClose} onSubmit={() => onSave({ ...r, title: r.title.trim() })}>
      {!recipe && <RecipeImport onImport={(x) => setR((old) => ({ ...old, ...x }))} />}
      <label className="name-field"><span>Name</span><input value={r.title} onChange={(e) => set('title', e.target.value)} placeholder="Name des Gerichts" required /></label>
      <label>Minuten<input type="number" min={0} value={r.minutes || ''} onChange={(e) => set('minutes', Math.max(0, Number(e.target.value)))} /></label>
      <Field title="Portionen"><Stepper label="Portionen" value={r.servings} canDown={r.servings > 1} onStep={(d) => set('servings', Math.max(1, r.servings + d))} /></Field>
      <label>Zutaten<textarea rows={5} value={r.ingredients} onChange={(e) => set('ingredients', e.target.value)} placeholder={'Eine pro Zeile, z. B.\n2 Paprika\n200 g Feta'} /></label>
      <label>Zubereitung<textarea rows={5} value={r.steps} onChange={(e) => set('steps', e.target.value)} placeholder={'Ein Schritt pro Zeile, z. B.\nOfen auf 200 °C vorheizen'} /></label>
      <label>Schlagwörter<input value={r.tags} onChange={(e) => set('tags', e.target.value)} placeholder="vegetarisch, schnell" /></label>
      <label>Link<input type="url" value={r.url} onChange={(e) => set('url', e.target.value)} placeholder="zum Original" /></label>
      <Field title="Foto" wrap><ImageInput value={r.image} onChange={(v) => set('image', v)} label="Foto" /></Field>
      {recipe && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('recipes', recipe.id, `„${recipe.title}“`); location.hash = '#/essen'; }}>Rezept löschen</button>}
    </Sheet>
  );
}

/** Blatt: Gericht einplanen. Was man tippt, sucht zugleich in den Rezepten; „Mensa“ geht ohne Rezept. */
function PlanSheet({ date, slot, recipeId, onClose }: { date: DateStr; slot: MealSlot; recipeId?: ID; onClose: () => void }) {
  const { data, add } = useStore();
  const [day, setDay] = useState(date);
  const [when, setWhen] = useState<MealSlot>(slot);
  const [pick, setPick] = useState<ID | ''>(recipeId ?? '');
  const recipe = data.recipes.find((r) => r.id === pick);
  const [text, setText] = useState(recipe?.title ?? '');
  const [servings, setServings] = useState(recipe?.servings ?? 2);
  const q = recipe ? '' : text.trim().toLowerCase();
  const list = data.recipes.filter((r) => r.title.toLowerCase().includes(q)).sort(favoritesFirst);
  return (
    <Sheet
      title="Einplanen" submitLabel="Einplanen" submitDisabled={!pick && !text.trim()} onClose={onClose}
      onSubmit={() => {
        add('meals', { date: day, slot: when, recipeId: pick || null, title: pick ? '' : text.trim(), servings: recipe && servings !== recipe.servings ? servings : undefined });
        onClose();
      }}
    >
      <label className="name-field"><span>Gericht</span><input value={text} onChange={(e) => { setText(e.target.value); setPick(''); }} placeholder="Was gibt es?" /></label>
      <Choice label="Mahlzeit" value={when} options={MEAL_SLOTS.map((s) => [s.id, s.label] as const)} onChange={setWhen} />
      <label>Tag<input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
      {recipe && <Field title="Portionen"><Stepper label="Portionen" value={servings} canDown={servings > 1} onStep={(d) => setServings((n) => Math.max(1, n + d))} /></Field>}
      {!recipe && list.length > 0 && (
        <>
          <h3>Deine Rezepte</h3>
          <ul className="list">
            {list.map((r) => <li key={r.id}><button type="button" className="row-button" onClick={() => { setPick(r.id); setText(r.title); setServings(r.servings); }}><span className="grow">{r.title}</span>{r.minutes > 0 && <span className="value">{r.minutes} Min.</span>}</button></li>)}
          </ul>
        </>
      )}
    </Sheet>
  );
}

/** Blatt: Zutaten der Woche prüfen und auf die Einkaufsliste setzen */
function WeekShoppingSheet({ items, onClose }: { items: Ingredient[]; onClose: () => void }) {
  const { data } = useStore();
  const addToShopping = useAddToShopping();
  const onList = new Set(data.shopping.filter((s) => !s.done).map((s) => s.name.toLowerCase()));
  const [chosen, setChosen] = useState(() => new Set(items.filter((i) => !onList.has(i.name.toLowerCase())).map((i) => i.name)));
  const toggle = (name: string) => setChosen((s) => {
    const n = new Set(s);
    if (!n.delete(name)) n.add(name);
    return n;
  });
  return (
    <Sheet
      title="Wocheneinkauf" submitLabel={`${chosen.size} auf die Einkaufsliste`} submitDisabled={chosen.size === 0} onClose={onClose}
      onSubmit={() => {
        addToShopping(items.filter((i) => chosen.has(i.name)));
        onClose();
      }}
    >
      <p className="muted">Alles für die geplanten Gerichte ab heute. Nimm den Haken weg, wenn du etwas noch zu Hause hast.</p>
      <ul className="list" style={{ ['--inset' as string]: '42px' }}>
        {items.map((i) => (
          <li key={i.name}>
            <CheckCircle on={chosen.has(i.name)} label={i.name} onClick={() => toggle(i.name)} />
            <span className="grow">{i.name}{onList.has(i.name.toLowerCase()) && <small>steht schon auf der Liste</small>}</span>
            <span className="value">{i.amount}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** Essensplan einer Woche, ein Tag je Zeile (auch in der Wochenplanung) */
export function MealWeek({ anchor }: { anchor: DateStr }) {
  const { data } = useStore();
  const del = useDelete();
  const menu = usePressMenu();
  const t = today();
  const [plan, setPlan] = useState<{ date: DateStr; slot: MealSlot } | null>(null);
  const [shopping, setShopping] = useState(false);
  const days = weekDays(anchor);
  const items = plannedIngredients(data.meals, data.recipes, days.filter((d) => d >= t));
  const entry = (m: Meal) => {
    const title = mealTitle(m, data.recipes);
    const text = [slotName(m.slot), m.servings && portions(m.servings)].filter(Boolean).join(', ');
    const press = menu.press(() => ({
      title, hint: `${longDate(m.date)}, ${text}`,
      entries: [
        ...(m.recipeId ? [{ label: 'Rezept ansehen', icon: <UtensilsCrossed size={20} />, run: () => (location.hash = `#/essen/${m.recipeId}`) }] : []),
        { label: 'Aus dem Plan nehmen', icon: <Trash2 size={20} />, danger: true, run: () => del('meals', m.id, title) },
      ],
    }));
    const body = <><strong>{title}</strong><small>{text}</small></>;
    return m.recipeId ? <a key={m.id} href={`#/essen/${m.recipeId}`} {...press}>{body}</a> : <span key={m.id} {...press}>{body}</span>;
  };
  return (
    <>
      <ul className="list day-list meal-week">
        {days.map((d) => {
          const meals = MEAL_SLOTS.flatMap((s) => data.meals.filter((m) => m.date === d && m.slot === s.id));
          const free = MEAL_SLOTS.find((s) => !meals.some((m) => m.slot === s.id));
          return (
            <li key={d} className={d === t ? 'now' : d < t ? 'past' : ''}>
              <time dateTime={d} aria-label={longDate(d)}>{parseDate(d).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2)}</time>
              <div className="grow">
                {meals.map(entry)}
                {!meals.length && <button type="button" className="quiet-add" onClick={() => setPlan({ date: d, slot: 'abend' })}>{d < t ? 'nichts eingetragen' : 'noch offen'}</button>}
                <DayProtein date={d} />
              </div>
              <button type="button" className="icon" onClick={() => setPlan({ date: d, slot: free?.id ?? 'abend' })} aria-label={`Gericht für ${longDate(d)} einplanen`}><Plus size={20} aria-hidden="true" /></button>
            </li>
          );
        })}
      </ul>
      {items.length > 0
        ? <button type="button" className="with-icon wide" onClick={() => setShopping(true)}><ShoppingCart size={20} strokeWidth={1.8} aria-hidden="true" />Zutaten auf die Einkaufsliste</button>
        : data.recipes.length === 0 && <p className="note">Leg unter „Rezepte“ deine Lieblingsgerichte an. Dann kommen die Zutaten mit einem Tipp auf die Einkaufsliste.</p>}
      {menu.element}
      {plan && <PlanSheet date={plan.date} slot={plan.slot} onClose={() => setPlan(null)} />}
      {shopping && <WeekShoppingSheet items={items} onClose={() => setShopping(false)} />}
    </>
  );
}

/** „Drei Gerichte geplant. Mittwoch und Sonntag sind noch offen.“ */
export function useMealLine(anchor: DateStr): Line {
  const { data } = useStore();
  const t = today();
  const days = weekDays(anchor);
  const n = data.meals.filter((m) => days.includes(m.date)).length;
  const open = days.filter((d) => d >= t && !data.meals.some((m) => m.date === d)).map((d) => parseDate(d).toLocaleDateString('de-DE', { weekday: 'long' }));
  const rest = !open.length ? (days[6] < t ? undefined : 'Für jeden Tag gibt es etwas.') : open.length === 1 ? `${open[0]} ist noch offen.` : open.length > 3 ? `${open.length} Tage sind noch offen.` : `${listing(open)} sind noch offen.`;
  return [`${n === 1 ? 'Ein Gericht' : n ? `${amount(n, 'Gericht', 'Gerichte')}` : 'Noch nichts'} geplant.`, rest];
}

function Gallery() {
  const { data } = useStore();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const list = data.recipes.filter((r) => !q || `${r.title} ${r.tags} ${r.ingredients}`.toLowerCase().includes(q)).sort(favoritesFirst);
  if (!data.recipes.length) return <Empty>Tipp auf das Plus und füg den Link zu einem Rezept ein. Daywerk übernimmt Zutaten, Schritte, Zeit und Foto.</Empty>;
  return (
    <>
      {data.recipes.length > 5 && <div className="search-field"><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Gericht oder Zutat" aria-label="Rezepte durchsuchen" /></div>}
      {!list.length && <Empty>Kein Rezept passt zu „{query.trim()}“.</Empty>}
      <div className="gallery">
        {list.map((r) => (
          <a key={r.id} href={`#/essen/${r.id}`}>
            <Cover src={r.image} emoji="🍽️" />
            <strong>{r.favorite && <Star size={15} fill="currentColor" className="inline-icon" aria-label="Favorit" />}{r.title}</strong>
            <small>{[r.minutes > 0 && `${r.minutes} Min.`, portions(r.servings)].filter(Boolean).join(', ')}</small>
          </a>
        ))}
      </div>
    </>
  );
}

const TAB_KEY = 'antonos:essen-ansicht';
const TABS = [['heute', 'Heute'], ['plan', 'Woche'], ['rezepte', 'Rezepte']] as const;
type Tab = (typeof TABS)[number][0];

export function Meals() {
  const { data, add } = useStore();
  const t = today();
  const [date, setDate] = useState(t);
  const [anchor, setAnchor] = useState(t);
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<Tab>(() => {
    const stored = readLocal(TAB_KEY);
    return TABS.some(([id]) => id === stored) ? (stored as Tab) : 'heute';
  });
  const food = useFoodLine(date);
  const week = useMealLine(anchor);
  const favorites = data.recipes.filter((r) => r.favorite).length;
  const recipes: Line = [`${amount(data.recipes.length, 'Rezept', 'Rezepte', '')}.`, favorites ? `${favorites === 1 ? 'Eins davon ist' : `${favorites} davon sind`} Favorit.` : undefined];
  const days = weekDays(anchor);
  const range = `${parseDate(days[0]).getDate()}. bis ${longDate(days[6]).split(', ').pop()}`;
  return (
    <>
      <PageHeader
        title="Essen"
        headline={tab === 'plan' ? week : tab === 'rezepte' ? recipes : food}
        quiet={tab === 'plan' ? range : tab === 'heute' && date !== t ? longDate(date) : 'Essen'}
        actions={
          tab === 'plan' ? <Pair prev="Vorige Woche" next="Nächste Woche" onPrev={() => setAnchor(addDays(anchor, -7))} onNext={() => setAnchor(addDays(anchor, 7))} />
            : tab === 'heute' ? <Pair prev="Tag davor" next="Tag danach" canNext={date < t} onPrev={() => setDate(addDays(date, -1))} onNext={() => setDate(addDays(date, 1))} />
              : <AddButton label="Neues Rezept" onClick={() => setAdding(true)} />
        }
        tools={<Choice label="Ansicht" value={tab} options={TABS} onChange={(next) => { setTab(next); writeLocal(TAB_KEY, next); }} />}
      />
      {tab === 'heute' ? <NutritionDay date={date} onDate={setDate} /> : tab === 'plan' ? <MealWeek anchor={anchor} /> : <Gallery />}
      {adding && <RecipeSheet onClose={() => setAdding(false)} onSave={(r) => { const id = add('recipes', r); setAdding(false); location.hash = `#/essen/${id}`; }} />}
    </>
  );
}

/** Kochen: ein Schritt pro Bild, große Schrift, der Bildschirm bleibt an. Rechts tippen geht weiter, links zurück. */
function CookMode({ recipe, factor, onClose }: { recipe: Recipe; factor: number; onClose: () => void }) {
  const steps = parseSteps(recipe.steps);
  const [i, setI] = useState(0);
  const [list, setList] = useState(false);
  const last = i === steps.length - 1;
  const go = useRef((_by: number) => undefined as void);
  go.current = (by) => setI((x) => Math.max(0, Math.min(steps.length - 1, x + by)));
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => undefined);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go.current(1);
      if (e.key === 'ArrowLeft') go.current(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      lock?.release().catch(() => undefined);
    };
  }, []);
  return (
    <Full
      label={`Kochen: ${recipe.title}`} className="cook" onClose={onClose}
      corner={<><button type="button" className="round" aria-pressed={list} onClick={() => setList(!list)} aria-label={list ? 'Schritte zeigen' : 'Zutaten zeigen'}><ListOrdered size={20} aria-hidden="true" /></button><Segments count={steps.length} at={i} /></>}
    >
      <div className="full-page">
        {list ? (
          <ul className="list full-scroll">
            {parseIngredients(recipe.ingredients).map((x, k) => <li key={k}><span className="grow">{x.name}</span><span className="value">{scaleAmount(x.amount, factor)}</span></li>)}
          </ul>
        ) : (
          <button type="button" className="cook-step" onClick={(e) => go.current(e.detail && e.clientX < window.innerWidth / 3 ? -1 : 1)} aria-label={`Schritt ${i + 1} von ${steps.length}: ${steps[i]}`}><span key={i}>{steps[i]}</span></button>
        )}
        <div className="full-foot">
          {list ? <button type="button" className="primary" onClick={() => setList(false)}>Zu den Schritten</button> : <button type="button" className="primary" onClick={() => (last ? onClose() : go.current(1))}>{last ? 'Guten Appetit' : 'Weiter'}</button>}
        </div>
      </div>
    </Full>
  );
}

export function RecipeDetail({ id }: { id: ID }) {
  const { data, update } = useStore();
  const addToShopping = useAddToShopping();
  const recipe = data.recipes.find((r) => r.id === id);
  const [editing, setEditing] = useState(false);
  const [servings, setServings] = useState(recipe?.servings ?? 2);
  const [have, setHave] = useState<Set<string>>(new Set());
  const [cooking, setCooking] = useState(false);
  const [planning, setPlanning] = useState(false);
  if (!recipe) return <PageHeader title="Essen" headline={['Dieses Rezept gibt es nicht mehr.']} />;

  const factor = recipe.servings > 0 ? servings / recipe.servings : 1;
  const ingredients = parseIngredients(recipe.ingredients).map((i) => ({ ...i, amount: scaleAmount(i.amount, factor) }));
  const steps = parseSteps(recipe.steps);
  const missing = missingIngredients(ingredients, have, data.shopping);
  const onList = new Set(data.shopping.filter((s) => !s.done).map((s) => s.name.toLowerCase()));
  const link = safeHttpUrl(recipe.url);
  const planned = data.meals.filter((m) => m.recipeId === id && m.date >= today()).sort((a, b) => a.date.localeCompare(b.date));
  const toggleHave = (name: string) => setHave((s) => {
    const n = new Set(s);
    const k = name.toLowerCase();
    if (!n.delete(k)) n.add(k);
    return n;
  });

  return (
    <>
      <PageHeader
        title={recipe.title}
        headline={[`${recipe.title}.`, [recipe.minutes ? duration(recipe.minutes) : '', recipe.tags].filter(Boolean).join(', ') || undefined]}
        quiet="Rezept"
        actions={
          <>
            <button type="button" className={`round star ${recipe.favorite ? 'on' : ''}`} onClick={() => update('recipes', id, { favorite: !recipe.favorite })} aria-pressed={!!recipe.favorite} aria-label="Favorit"><Star size={20} strokeWidth={1.8} aria-hidden="true" /></button>
            <button type="button" className="round" onClick={() => setEditing(true)} aria-label="Bearbeiten"><Pencil size={19} strokeWidth={1.8} aria-hidden="true" /></button>
          </>
        }
      />
      {recipe.image && <Cover src={recipe.image} className="banner" />}
      <div className="row fill">
        <button type="button" className="with-icon" onClick={() => setPlanning(true)}><CalendarPlus size={20} strokeWidth={1.8} aria-hidden="true" />Einplanen</button>
        {steps.length > 0 && <button type="button" className="primary" onClick={() => setCooking(true)}>Kochen</button>}
      </div>
      {planned.length > 0 && <p className="note">Geplant: {planned.map((m) => `${longDate(m.date)} (${slotName(m.slot)})`).join(', ')}</p>}
      <div className="grid-2">
        <Panel title="Zutaten" actions={ingredients.length > 0 && <Stepper label="Portionen" value={servings} canDown={servings > 1} onStep={(d) => setServings((n) => Math.max(1, n + d))} />}>
          {ingredients.length === 0 ? <Empty>Noch keine Zutaten.</Empty> : (
            <>
              <p className="note">Für {portions(servings)}. Hak ab, was du schon zu Hause hast.</p>
              <ul className="list" style={{ ['--inset' as string]: '42px' }}>
                {ingredients.map((x, k) => {
                  const ok = have.has(x.name.toLowerCase());
                  return (
                    <li key={k} className={ok ? 'done' : ''}>
                      <CheckCircle on={ok} label={`${x.name} ist da`} onClick={() => toggleHave(x.name)} />
                      <span className="grow task-title">{x.name}{!ok && onList.has(x.name.toLowerCase()) && <small>auf der Einkaufsliste</small>}</span>
                      <span className="value">{x.amount}</span>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="with-icon wide" disabled={missing.length === 0} onClick={() => addToShopping(missing)}><ShoppingCart size={20} strokeWidth={1.8} aria-hidden="true" />{missing.length ? `${missing.length} auf die Einkaufsliste` : 'Alles da'}</button>
            </>
          )}
        </Panel>
        <Panel title="Zubereitung">
          {steps.length === 0 ? <Empty>{link ? 'Die Schritte stehen im Original.' : 'Noch keine Schritte.'}</Empty> : <ol className="steps">{steps.map((s, k) => <li key={k}>{s}</li>)}</ol>}
          {link && <a className="button with-icon" href={link} target="_blank" rel="noreferrer"><Link2 size={20} strokeWidth={1.8} aria-hidden="true" />Original öffnen</a>}
        </Panel>
      </div>
      <RecipeNutritionPanel recipe={recipe} />
      {editing && <RecipeSheet recipe={recipe} onClose={() => setEditing(false)} onSave={(r) => { update('recipes', id, r); setServings(r.servings); setEditing(false); }} />}
      {cooking && <CookMode recipe={recipe} factor={factor} onClose={() => setCooking(false)} />}
      {planning && <PlanSheet date={today()} slot="abend" recipeId={id} onClose={() => setPlanning(false)} />}
    </>
  );
}

/** Übersicht und „Heute“: was es heute (und morgen) gibt */
export function MealsWidget({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const { data } = useStore();
  const t = today();
  const days = variant === 'kompakt' ? [t] : [t, addDays(t, 1)];
  const meals = days.flatMap((d) => MEAL_SLOTS.flatMap((s) => data.meals.filter((m) => m.date === d && m.slot === s.id)));
  const eaten = (data.foodLog ?? []).some((l) => l.date === t) || (data.water ?? []).some((w) => w.date === t && w.ml > 0);
  if (!meals.length && !eaten) return <Empty>Noch nichts geplant. <a href="#/essen">Woche planen</a></Empty>;
  return (
    <>
      {eaten && <NutritionLine />}
      {meals.length > 0 && (
        <ul className="list">
          {meals.map((m) => (
            <li key={m.id}>
              <a className="grow" href={m.recipeId ? `#/essen/${m.recipeId}` : '#/essen'}><strong>{mealTitle(m, data.recipes)}</strong></a>
              <span className="value">{m.date === t ? slotName(m.slot) : `Morgen ${slotName(m.slot).replace(/s$/, '')}`}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
