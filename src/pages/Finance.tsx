import { useEffect, useState, type CSSProperties } from 'react';
import { FileDown, Pencil, Scale, Trash2, Wallet } from 'lucide-react';
import { useStore } from '../store';
import type { BalanceCorrection, FinanceSettings, ID, SavingsPot, Transaction, TxType, WidgetVariant } from '../types';
import { formatDate, shortDay, today } from '../lib/dates';
import { euro, formatMoney, monthKey, monthLabel, shiftMonth } from '../lib/life';
import { amountInput, applyRecurring, balanceCorrection, budgetStatus, CATEGORIES, categoryIcon, moneyCurve, moneyLine, monthForecast, parseAmount, toCsv, type BudgetStatus } from '../lib/finance';
import { isRunning } from '../lib/subscriptions';
import { amount as count } from '../lib/headline';
import { defaultFinance } from '../demo';
import { Choice, Empty, GrowArea, Headline, Meter, NameField, PageHeader, Pair, Panel, Row, Toggle } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { Curve } from '../components/line';
import { Sym } from '../components/icons';
import { ReceiptButton } from '../components/receipt';
import { PigFun } from '../components/fun';
import { askText } from '../components/dialog';
import { useDelete } from '../components/undo';
import { MoreButton, usePressMenu } from '../components/pressmenu';

const ACCOUNTS = ['Girokonto', 'Bar', 'Kreditkarte', 'Sparkonto'];
const POT_COLORS = ['#007AFF', '#34C759', '#FF9500', '#AF52DE', '#FF2D55', '#30B0C7'];
const OWN = '\u0000';

/** Trägt fällige Daueraufträge ein – beim Start und einmal pro Stunde. */
export function useRecurringBookings() {
  const { mutate, data } = useStore();
  const count = data.recurring.length;
  useEffect(() => {
    const run = () => mutate((d) => applyRecurring(d, today()));
    run();
    const id = setInterval(run, 60 * 60_000);
    return () => clearInterval(id);
  }, [mutate, count]);
}

function useFinance() {
  const { data, updateSettings } = useStore();
  const finance = data.settings.finance ?? defaultFinance();
  return { finance, set: (patch: Partial<FinanceSettings>) => updateSettings({ finance: { ...finance, ...patch } }) };
}

/** Großes Betragsfeld oben im Blatt */
export function AmountField({ value, onChange, label, unit = '€', autoFocus }: { value: string; onChange: (v: string) => void; label: string; unit?: string; autoFocus?: boolean }) {
  return (
    <label className="big-number" style={{ ['--ch']: Math.max(1, value.length) } as CSSProperties}>
      <input inputMode="decimal" placeholder="0" value={value} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value.replace(/[^\d,.-]/g, ''))} aria-label={label} />
      <span>{unit}</span>
    </label>
  );
}

/** Auswahl aus festen und schon benutzten Werten; „Andere …“ fragt nach einem eigenen */
function OwnSelect({ label, value, options, ask, onChange }: { label: string; value: string; options: string[]; ask: string; onChange: (v: string) => void }) {
  return (
    <label>{label}
      <select
        value={value}
        onChange={(e) => {
          if (e.target.value !== OWN) return onChange(e.target.value);
          void askText({ title: ask, label: 'Name', submit: 'Übernehmen' }).then((name) => name?.trim() && onChange(name.trim()));
        }}
      >
        {[...new Set([...options, value])].filter(Boolean).map((o) => <option key={o} value={o}>{o}</option>)}
        <option value={OWN}>Andere …</option>
      </select>
    </label>
  );
}

export function CategorySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useStore();
  return <OwnSelect label="Kategorie" ask="Neue Kategorie" value={value} options={[...CATEGORIES, ...[...data.transactions, ...data.recurring].map((x) => x.category)]} onChange={onChange} />;
}

export function AccountSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useStore();
  return <OwnSelect label="Konto" ask="Neues Konto" value={value} options={[...ACCOUNTS, ...[...data.transactions, ...data.recurring].map((x) => x.account)]} onChange={onChange} />;
}

/** Buchung eintragen oder ändern */
function TxSheet({ tx, onClose }: { tx?: Transaction; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const [type, setType] = useState<TxType>(tx?.type ?? 'Ausgabe');
  const [amount, setAmount] = useState(amountInput(tx?.amount ?? 0));
  const [description, setDescription] = useState(tx?.description ?? '');
  const [category, setCategory] = useState(tx?.category ?? 'Lebensmittel');
  const [account, setAccount] = useState(tx?.account ?? 'Girokonto');
  const [date, setDate] = useState(tx?.date ?? today());
  const [repeat, setRepeat] = useState(false);
  const value = Math.abs(parseAmount(amount));
  const save = () => {
    const base = { type, description: description.trim(), amount: value, category, account };
    if (tx) update('transactions', tx.id, { ...base, date });
    // Daueraufträge bucht Daywerk selbst, auch diesen Monat, sobald der Tag erreicht ist
    else if (repeat) add('recurring', { ...base, day: Number(date.slice(8)), start: date.slice(0, 7), lastBooked: null });
    else add('transactions', { ...base, date });
    onClose();
  };
  return (
    <Sheet title={tx ? 'Buchung' : 'Neue Buchung'} submitLabel={tx ? 'Sichern' : 'Eintragen'} submitDisabled={!(value > 0) || !date} onSubmit={save} onClose={onClose}>
      <AmountField label="Betrag in Euro" value={amount} onChange={setAmount} autoFocus={!tx} />
      <Choice label="Art" value={type} options={[['Ausgabe', 'Ausgabe'], ['Einnahme', 'Einnahme']]} onChange={(next) => {
        setType(next);
        if (!tx && next === 'Einnahme' && category === 'Lebensmittel') setCategory('Gehalt');
        if (!tx && next === 'Ausgabe' && category === 'Gehalt') setCategory('Lebensmittel');
      }} />
      <NameField label="Beschreibung" placeholder={type === 'Ausgabe' ? 'Wofür?' : 'Woher?'} value={description} onChange={setDescription} />
      <CategorySelect value={category} onChange={setCategory} />
      <AccountSelect value={account} onChange={setAccount} />
      <label>Tag<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
      {!tx && <Toggle title="Jeden Monat" text="Daywerk bucht den Betrag dann immer an diesem Tag." on={repeat} onChange={setRepeat} />}
      {tx?.potId && <p className="note">Der Stand im Spartopf bleibt, wie er ist.</p>}
      {tx && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('transactions', tx.id, `„${tx.description || tx.category}“`); }}>Buchung löschen</button>}
    </Sheet>
  );
}

const plusMinus = (x: Pick<Transaction, 'type' | 'amount'>) => `${x.type === 'Einnahme' ? '+' : '−'}${formatMoney(x.amount)}`;

export function TransactionList({ txs }: { txs: Transaction[] }) {
  const { data } = useStore();
  const del = useDelete();
  const menu = usePressMenu();
  const [open, setOpen] = useState<ID | null>(null);
  const t = today();
  const edited = data.transactions.find((x) => x.id === open);
  if (txs.length === 0) return <Empty>Keine Buchungen.</Empty>;
  return (
    <>
      <ul className="list" style={{ ['--inset']: '38px' } as CSSProperties}>
        {txs.map((x) => {
          const name = x.description || x.category;
          const facts = [name === x.category ? '' : x.category, x.id.startsWith('rec-') ? 'fest' : '', shortDay(x.date, t)].filter(Boolean).join(', ');
          return (
            <li key={x.id} {...menu.press(() => ({
              title: name, hint: `${plusMinus(x)}, ${formatDate(x.date)}`,
              entries: [
                { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setOpen(x.id) },
                { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('transactions', x.id, `„${name}“`) },
              ],
            }))}>
              <button type="button" className="row-button" onClick={() => setOpen(x.id)}>
                <span className="row-icon"><Sym emoji={categoryIcon(x.category)} size={21} /></span>
                <span className="grow"><strong>{name}</strong><small>{facts}</small></span>
                <span className={`amount ${x.type === 'Einnahme' ? '' : 'muted'}`}>{plusMinus(x)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {menu.element}
      {edited && <TxSheet key={edited.id} tx={edited} onClose={() => setOpen(null)} />}
    </>
  );
}

export const sortTx = (txs: Transaction[]): Transaction[] => [...txs].sort((a, b) => b.date.localeCompare(a.date));

/** Verlauf des Monats: der Punkt steht auf heute, gepunktet geht es weiter bis zum voraussichtlichen Stand am Monatsende */
function MonthCurve({ month, height }: { month: string; height?: number }) {
  const { data } = useStore();
  const { finance } = useFinance();
  const [at, setAt] = useState<number | null>(null);
  const t = today();
  const { values, count: stops } = moneyCurve(data.transactions, finance, month, t);
  const f = month === monthKey(t) ? monthForecast(data.transactions, data.recurring, finance, t) : null;
  const ahead = f && f.daysLeft > 0 ? f.budgetLeft ?? f.end : undefined;
  const here = Math.min(at ?? values.length - 1, values.length - 1);
  const text = `${here === 0 ? 'Zu Beginn' : `Am ${here}.`} ${euro(values[here])}`;
  return (
    <Curve
      values={values} count={stops} min={finance.budget > 0 ? Math.min(0, ahead ?? 0, ...values) : undefined} at={at} onAt={setAt} ahead={ahead} height={height}
      label={finance.budget > 0 ? 'Was vom Budget übrig ist' : 'Kontostand'} text={text} bubble={text} ends={['1.', `${stops - 1}.`]}
    />
  );
}

/** Was bis zum Monatsende noch kommt; aufgeklappt steht, wie sich die Zahl zusammensetzt */
function Forecast() {
  const { data } = useStore();
  const { finance } = useFinance();
  const t = today();
  const f = monthForecast(data.transactions, data.recurring, finance, t);
  const budget = f.budgetLeft !== null;
  const upcoming = budget ? f.upcoming.filter((u) => u.type === 'Ausgabe') : f.upcoming;
  if (f.daysLeft === 0 || (upcoming.length === 0 && f.variable === 0)) return null;
  const last = `${Number(t.slice(8)) + f.daysLeft}.`;
  const end = f.budgetLeft ?? f.end;
  const start = budget ? end + f.variable + upcoming.reduce((s, u) => s + u.amount, 0) : f.now;
  return (
    <details className="forecast">
      <summary>
        <span>{budget && end < 0 ? <>Am {last} bist du voraussichtlich {euro(Math.round(-end))} über dem Budget.</> : <>Am {last} {budget ? 'bleiben' : 'sind'} voraussichtlich {euro(Math.round(end))} {budget ? 'übrig' : 'auf dem Konto'}.</>}</span>
      </summary>
      <ul className="list">
        <li><span className="grow">Jetzt</span><span className="amount">{formatMoney(start)}</span></li>
        {upcoming.map((u) => <li key={u.id}><span className="grow">{u.description || 'Dauerauftrag'}<small>{shortDay(u.date, t)}</small></span><span className="amount muted">{plusMinus(u)}</span></li>)}
        {f.variable > 0 && <li><span className="grow">Alltag<small>{count(f.daysLeft, 'Tag', 'Tage', '')}, im Schnitt {formatMoney(f.perDay)}</small></span><span className="amount muted">−{formatMoney(f.variable)}</span></li>}
      </ul>
      {f.variable === 0 && <p className="note">Was der Alltag kostet, schätzt Daywerk ab 30 Tagen mit Buchungen.</p>}
    </details>
  );
}

/** Kategorien mit Budget als Balken, der Rest als Zeilen; ohne jedes Budget Balken im Vergleich */
function Categories({ status, onOpen }: { status: BudgetStatus; onOpen: (category: string) => void }) {
  const planned = status.categories.filter((c) => c.budget > 0);
  const others = status.categories.filter((c) => !c.budget && c.spent > 0);
  const top = Math.max(1, ...others.map((c) => c.spent));
  return (
    <>
      {planned.length > 0 && (
        <ul className="meters">
          {planned.map((c) => {
            const left = Math.round((c.budget - c.spent) * 100) / 100;
            return <Meter key={c.category} name={<>{c.category}{c.warn && <i className="dot" aria-label="fast aufgebraucht" />}</>} text={left < 0 ? `${euro(-left)} drüber` : `noch ${euro(left)}`} share={c.share} onClick={() => onOpen(c.category)} />;
          })}
        </ul>
      )}
      {others.length > 0 && (
        <Panel title={planned.length ? 'Ohne eigenes Budget' : 'Wofür du Geld ausgibst'}>
          <ul className="meters">{others.map((c) => <Meter key={c.category} name={c.category} text={euro(Math.round(c.spent * 100) / 100)} share={c.spent / top} onClick={() => onOpen(c.category)} />)}</ul>
        </Panel>
      )}
    </>
  );
}

/** Eine Kategorie im Monat: Budget ändern, Buchungen ansehen */
function CategorySheet({ category, month, onClose }: { category: string; month: string; onClose: () => void }) {
  const { data } = useStore();
  const { finance, set } = useFinance();
  const budget = finance.categoryBudgets.find((b) => b.category === category)?.amount ?? 0;
  const [raw, setRaw] = useState(amountInput(budget));
  const txs = sortTx(data.transactions.filter((x) => x.type === 'Ausgabe' && x.category === category && monthKey(x.date) === month));
  const spent = Math.round(txs.reduce((s, x) => s + x.amount, 0) * 100) / 100;
  const left = Math.round((budget - spent) * 100) / 100;
  const save = (value: number) => {
    const known = finance.categoryBudgets.some((b) => b.category === category);
    set({ categoryBudgets: value > 0 ? known ? finance.categoryBudgets.map((b) => (b.category === category ? { ...b, amount: value } : b)) : [...finance.categoryBudgets, { category, amount: value }] : finance.categoryBudgets.filter((b) => b.category !== category) });
  };
  return (
    <Sheet title={category} onClose={onClose}>
      <p className="lead">{euro(spent)} ausgegeben. <span>{!budget ? 'Ein eigenes Budget gibt es dafür nicht.' : left < 0 ? `Das sind ${euro(-left)} mehr als geplant.` : `Noch ${euro(left)} von ${euro(budget)} frei.`}</span></p>
      <label>Budget im Monat in €<input inputMode="decimal" placeholder="keins" value={raw} onChange={(e) => { setRaw(e.target.value); save(Math.max(0, parseAmount(e.target.value))); }} /></label>
      {txs.length > 0 && <TransactionList txs={txs} />}
    </Sheet>
  );
}

function BudgetSheet({ onClose }: { onClose: () => void }) {
  const { finance, set } = useFinance();
  const [budget, setBudget] = useState(amountInput(finance.budget));
  const [rows, setRows] = useState(finance.categoryBudgets.map((b) => ({ category: b.category, raw: amountInput(b.amount) })));
  const free = CATEGORIES.filter((c) => c !== 'Gehalt' && c !== 'BAföG' && !rows.some((r) => r.category === c));
  const sum = rows.reduce((s, r) => s + Math.max(0, parseAmount(r.raw)), 0);
  const total = Math.max(0, parseAmount(budget));
  return (
    <Sheet
      title="Budget" submitLabel="Sichern" onClose={onClose}
      onSubmit={() => {
        set({ budget: total, categoryBudgets: rows.map((r) => ({ category: r.category, amount: Math.max(0, parseAmount(r.raw)) })).filter((r) => r.amount > 0) });
        onClose();
      }}
    >
      <AmountField label="Budget im Monat in Euro" value={budget} onChange={setBudget} unit="€ im Monat" />
      {rows.map((r, i) => (
        <label key={r.category}>{r.category}<input inputMode="decimal" placeholder="keins" value={r.raw} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, raw: e.target.value } : x)))} /></label>
      ))}
      <label>Kategorie dazu
        <select
          value="" onChange={(e) => {
            const add = (category?: string) => category && setRows((all) => (all.some((r) => r.category === category) ? all : [...all, { category, raw: '' }]));
            if (e.target.value === OWN) void askText({ title: 'Neue Kategorie', label: 'Name', submit: 'Übernehmen' }).then((name) => add(name?.trim()));
            else add(e.target.value);
          }}
        >
          <option value="" disabled>wählen</option>
          {free.map((c) => <option key={c}>{c}</option>)}
          <option value={OWN}>Andere …</option>
        </select>
      </label>
      <p className="note">{sum > total && total > 0 ? `Zusammen sind das ${euro(sum)}, also ${euro(Math.round((sum - total) * 100) / 100)} mehr als dein Budget.` : 'Leer heißt: kein eigenes Budget. Ab 90 Prozent bekommt eine Kategorie einen Punkt.'}</p>
    </Sheet>
  );
}

/** Kontostand direkt berichtigen: zählt weder als Einnahme noch als Ausgabe */
function BalanceSheet({ month, status, onClose }: { month: string; status: BudgetStatus; onClose: () => void }) {
  const { data } = useStore();
  const { finance, set } = useFinance();
  const { balance } = status;
  const [value, setValue] = useState(balance.end.toFixed(2).replace('.', ','));
  const t = today();
  const list = finance.balanceCorrections ?? [];
  const save = (balanceCorrections: BalanceCorrection[]) => { set({ balanceCorrections }); onClose(); };
  const before = monthLabel(shiftMonth(month, -1)).split(' ')[0];
  return (
    <Sheet
      title="Kontostand" submitLabel="Berichtigen" submitDisabled={!value.trim() || parseAmount(value) === balance.end} onClose={onClose}
      onSubmit={() => {
        const c = balanceCorrection(data.transactions, list, month, parseAmount(value), t);
        if (c) save([...list, { id: `korr-${Date.now().toString(36)}`, ...c }]);
        else onClose();
      }}
    >
      <AmountField label="Richtiger Kontostand in Euro" value={value} onChange={setValue} />
      <p className="note">{month === monthKey(t) ? 'Stand von heute.' : 'Stand am Monatsende.'} Stimmt er nicht, schreib den richtigen hin. Das zählt nicht als Einnahme oder Ausgabe.</p>
      <ul className="list">
        <li><span className="grow">Aus dem {before}</span><span className="amount">{formatMoney(balance.start)}</span></li>
        <li><span className="grow">Einnahmen</span><span className="amount">+{formatMoney(status.income)}</span></li>
        <li><span className="grow">Ausgaben</span><span className="amount">−{formatMoney(status.spent)}</span></li>
        {balance.corrected !== 0 && <li><span className="grow">Berichtigt</span><span className="amount">{balance.corrected > 0 ? '+' : '−'}{formatMoney(Math.abs(balance.corrected))}</span></li>}
      </ul>
      {balance.corrected !== 0 && <button type="button" className="row-button ruled" onClick={() => save(list.filter((c) => monthKey(c.date) !== month))}>Berichtigung zurücknehmen</button>}
    </Sheet>
  );
}

type From = 'konto' | 'einnahme' | 'ohne';

function PotSheet({ pot, onClose }: { pot: SavingsPot; onClose: () => void }) {
  const { update, add } = useStore();
  const del = useDelete();
  const [out, setOut] = useState(false);
  const [raw, setRaw] = useState('');
  const [from, setFrom] = useState<From>('konto');
  const [note, setNote] = useState('');
  const [target, setTarget] = useState(amountInput(pot.target));
  const value = Math.abs(parseAmount(raw));
  const left = Math.round((pot.target - pot.saved) * 100) / 100;
  const book = () => {
    update('pots', pot.id, { saved: Math.max(0, Math.round((pot.saved + (out ? -value : value)) * 100) / 100) });
    const base = { amount: value, category: 'Sparen', account: 'Sparkonto', date: today(), potId: pot.id };
    // Vom Konto ist eine Ausgabe (zählt zum Budget), Geld von außen eine Einnahme, Herausnehmen kommt zurück aufs Konto
    if (out) add('transactions', { ...base, type: 'Einnahme', description: `Aus Spartopf: ${pot.name}` });
    else if (from === 'konto') add('transactions', { ...base, type: 'Ausgabe', description: `Spartopf: ${pot.name}` });
    else if (from === 'einnahme') add('transactions', { ...base, type: 'Einnahme', description: `${note.trim() || 'Einnahme'}, Spartopf ${pot.name}` });
    onClose();
  };
  return (
    <Sheet
      title={pot.name} submitLabel={out ? 'Herausnehmen' : 'Hineinlegen'} submitDisabled={!(value > 0) || (out && value > pot.saved)} onSubmit={book} onClose={onClose}
      head={<GrowArea className="sheet-name" value={pot.name} onChange={(e) => update('pots', pot.id, { name: e.target.value.replace(/\n/g, ' ') })} aria-label="Name des Spartopfs" />}
    >
      <p className="lead">{euro(pot.saved)} gespart. <span>{left > 0 ? `Noch ${euro(left)} bis zum Ziel.` : 'Das Ziel ist erreicht.'}</span></p>
      <Choice label="Richtung" value={out ? 'raus' : 'rein'} options={[['rein', 'Hineinlegen'], ['raus', 'Herausnehmen']]} onChange={(v) => setOut(v === 'raus')} />
      <AmountField label="Betrag in Euro" value={raw} onChange={setRaw} />
      {!out && (
        <label>Woher
          <select value={from} onChange={(e) => setFrom(e.target.value as From)}>
            <option value="konto">vom Konto</option>
            <option value="einnahme">Geschenk oder Einnahme</option>
            <option value="ohne">nur den Stand ändern</option>
          </select>
        </label>
      )}
      {!out && from === 'einnahme' && <label>Von wem<input value={note} placeholder="Oma" onChange={(e) => setNote(e.target.value)} /></label>}
      <p className="note">{out ? 'Das Geld kommt als Einnahme zurück aufs Konto.' : from === 'konto' ? 'Das zählt als Ausgabe zum Budget.' : from === 'einnahme' ? 'Das zählt als Einnahme und belastet dein Budget nicht.' : 'Es entsteht keine Buchung.'}</p>
      <label>Ziel in €<input inputMode="decimal" value={target} onChange={(e) => { setTarget(e.target.value); const v = parseAmount(e.target.value); if (v > 0) update('pots', pot.id, { target: v }); }} /></label>
      <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('pots', pot.id, `Spartopf „${pot.name}“`); }}>Spartopf löschen</button>
    </Sheet>
  );
}

function NewPot({ onClose }: { onClose: () => void }) {
  const { data, add } = useStore();
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const goal = parseAmount(target);
  return (
    <Sheet
      title="Neuer Spartopf" submitDisabled={!name.trim() || !(goal > 0)} onClose={onClose}
      onSubmit={() => { add('pots', { name: name.trim(), icon: '🐷', target: goal, saved: 0, color: POT_COLORS[data.pots.length % POT_COLORS.length] }); onClose(); }}
    >
      <NameField label="Name" placeholder="Auslandssemester" value={name} onChange={setName} autoFocus />
      <label>Ziel in €<input inputMode="decimal" placeholder="2.000" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
    </Sheet>
  );
}

function Pots() {
  const { data } = useStore();
  const [open, setOpen] = useState<ID | 'neu' | null>(null);
  const pot = data.pots.find((p) => p.id === open);
  return (
    <Panel title="Spartöpfe" actions={<AddButton label="Neuer Spartopf" onClick={() => setOpen('neu')} />}>
      {data.pots.length === 0 ? <Empty>Leg Geld für etwas Bestimmtes zurück, zum Beispiel für ein Auslandssemester.</Empty> : (
        <ul className="meters">{data.pots.map((p) => <Meter key={p.id} name={p.name} text={p.saved >= p.target ? `${euro(p.saved)}, geschafft` : `${euro(p.saved)} von ${euro(p.target)}`} share={p.target > 0 ? p.saved / p.target : 0} onClick={() => setOpen(p.id)} />)}</ul>
      )}
      {pot && <PotSheet key={pot.id} pot={pot} onClose={() => setOpen(null)} />}
      {open === 'neu' && <NewPot onClose={() => setOpen(null)} />}
    </Panel>
  );
}

function useMonth(month: string) {
  const { data } = useStore();
  const { finance } = useFinance();
  const t = today();
  const status = budgetStatus(data.transactions, finance, month, t);
  const forecast = month === monthKey(t) ? monthForecast(data.transactions, data.recurring, finance, t) : undefined;
  return { status, line: moneyLine(status, month, t, forecast) };
}

/** Für die Übersicht: Satz, Kurve und (ausführlich) die Kategorien */
export function BudgetWidget({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const month = monthKey(today());
  const { status, line } = useMonth(month);
  const [category, setCategory] = useState<string | null>(null);
  return (
    <div className="stack">
      <Headline as="p" className="part" text={line} />
      {variant !== 'kompakt' && <MonthCurve month={month} height={110} />}
      {variant === 'detail' && <Categories status={status} onOpen={setCategory} />}
      {category && <CategorySheet category={category} month={month} onClose={() => setCategory(null)} />}
    </div>
  );
}

const SHOWN = 6;

export function Finance() {
  const { data } = useStore();
  const t = today();
  const now = monthKey(t);
  const [month, setMonth] = useState(now);
  const [sheet, setSheet] = useState<'neu' | 'budget' | 'konto' | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const { status, line } = useMonth(month);
  const txs = sortTx(data.transactions.filter((x) => monthKey(x.date) === month));
  const running = data.recurring.filter((r) => isRunning(r, t)).length;

  const exportCsv = (list: Transaction[], name: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(list)], { type: 'text/csv;charset=utf-8' }));
    a.download = `daywerk-buchungen-${name}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <PageHeader
        title="Finanzen" headline={line}
        actions={(
          <>
            <MoreButton
              label="Finanzen"
              entries={[
                { label: 'Budget ändern', icon: <Wallet size={22} />, run: () => setSheet('budget') },
                ...(month <= now ? [{ label: 'Kontostand berichtigen', icon: <Scale size={22} />, run: () => setSheet('konto') }] : []),
                ...(txs.length ? [{ label: `${monthLabel(month)} als Tabelle`, icon: <FileDown size={22} />, section: true, run: () => exportCsv(txs, month) }] : []),
                ...(data.transactions.length ? [{ label: 'Alle Buchungen als Tabelle', icon: <FileDown size={22} />, section: !txs.length, run: () => exportCsv(data.transactions, t) }] : []),
              ]}
            />
            <ReceiptButton />
            <AddButton label="Neue Buchung" onClick={() => setSheet('neu')} />
          </>
        )}
        tools={(
          <>
            {month !== now && <button type="button" className="to-now" onClick={() => setMonth(now)}>Dieser Monat</button>}
            <Pair prev="Voriger Monat" next="Nächster Monat" onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} />
          </>
        )}
      />
      {month <= now && txs.length > 0 && <MonthCurve key={month} month={month} height={168} />}
      {month === now && <Forecast />}
      <Categories status={status} onOpen={setCategory} />
      <div className="grid-2">
        <Panel title="Buchungen" actions={txs.length > SHOWN && <button type="button" className="more" onClick={() => setAll(!all)}>{all ? 'Weniger' : `Alle ${txs.length}`}</button>}>
          <TransactionList txs={all ? txs : txs.slice(0, SHOWN)} />
        </Panel>
        <div className="stack">
          <Panel title="Konto">
            <ul className="list">
              {month <= now && <Row title="Kontostand" value={euro(status.balance.end)} onClick={() => setSheet('konto')} />}
              <Row title="Budget im Monat" value={status.budget > 0 ? euro(status.budget) : 'keins'} onClick={() => setSheet('budget')} />
              <Row title="Feste Zahlungen und Abos" value={running ? String(running) : ''} href="#/abos" />
            </ul>
          </Panel>
          <Pots />
          <PigFun month={month} />
        </div>
      </div>
      {sheet === 'neu' && <TxSheet onClose={() => setSheet(null)} />}
      {sheet === 'budget' && <BudgetSheet onClose={() => setSheet(null)} />}
      {sheet === 'konto' && <BalanceSheet month={month} status={status} onClose={() => setSheet(null)} />}
      {category && <CategorySheet key={category} category={category} month={month} onClose={() => setCategory(null)} />}
    </>
  );
}
