import { useRef, useState, type CSSProperties } from 'react';
import { Check, FolderInput, Pencil, RotateCcw, Share, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { ID, ShoppingItem, WidgetVariant } from '../types';
import { today } from '../lib/dates';
import { amount, type Line } from '../lib/headline';
import { formatMoney } from '../lib/life';
import { AISLES, categorize, parseShopping, rememberBought } from '../lib/shopping';
import { itemShareText } from '../lib/share';
import { AddRow, CheckCircle, Empty, NameField, PageHeader, Panel } from '../components/ui';
import { Sheet } from '../components/sheet';
import { useToast } from '../components/toast';
import { useDelete, useUndoable } from '../components/undo';
import { MoreButton, usePressMenu, useShareEntry, type PressMenu } from '../components/pressmenu';
import { SharedListsPanel } from './Shared';

const aisleOf = (id: string) => AISLES.find((a) => a.id === id) ?? AISLES[AISLES.length - 1];

/** Neue Artikel, auch mehrere auf einmal: „Milch, 6 Eier, 500 g Hack“ */
function useAddItems() {
  const { data, add, update } = useStore();
  return (input: string) => {
    for (const { name, amount: menge } of parseShopping(input)) {
      // Steht der Artikel schon offen auf der Liste, nur die Menge übernehmen
      const open = data.shopping.find((x) => !x.done && x.name.toLowerCase() === name.toLowerCase());
      if (open) {
        if (menge) update('shopping', open.id, { amount: menge });
        continue;
      }
      add('shopping', { name, amount: menge, aisle: categorize(name), done: false, added: today() });
    }
  };
}

function useToggleItem() {
  const { update } = useStore();
  const { show } = useToast();
  return (item: ShoppingItem) => {
    update('shopping', item.id, { done: !item.done });
    if (!item.done) show(`„${item.name}“ im Wagen`, { label: 'Widerrufen', run: () => update('shopping', item.id, { done: false }) }, 4000);
  };
}

function ItemRow({ item, onEdit }: { item: ShoppingItem; /** Ohne: nur abhaken (Übersicht) */ onEdit?: () => void }) {
  const { update } = useStore();
  const del = useDelete();
  const toggle = useToggleItem();
  const menu = usePressMenu();
  const share = useShareEntry();
  const row = useRef<HTMLLIElement>(null);
  const pickAisle = () => row.current && menu.show(row.current.getBoundingClientRect(), {
    title: item.name,
    hint: 'In welche Abteilung?',
    entries: AISLES.map((a) => ({ label: a.label, icon: aisleOf(item.aisle).id === a.id ? <Check size={20} /> : null, run: () => update('shopping', item.id, { aisle: a.id }) })),
  });
  const build = (): PressMenu => ({
    title: item.name,
    hint: [item.amount, aisleOf(item.aisle).label].filter(Boolean).join(', '),
    entries: [
      { label: item.done ? 'Zurück auf die Liste' : 'Im Wagen', icon: item.done ? <RotateCcw size={22} /> : <Check size={22} />, run: () => toggle(item) },
      ...(onEdit ? [{ label: 'Bearbeiten', icon: <Pencil size={22} />, run: onEdit }] : []),
      { label: 'Andere Abteilung', icon: <FolderInput size={22} />, run: pickAisle },
      share(itemShareText(item)),
      { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('shopping', item.id, `„${item.name}“`) },
    ],
  });
  const body = <><span className="grow task-title">{item.name}</span>{item.amount && <span className="value">{item.amount}</span>}</>;
  return (
    <li ref={row} className={item.done ? 'done' : ''} {...menu.press(build)}>
      <CheckCircle on={item.done} onClick={() => toggle(item)} label={item.name} />
      {onEdit ? <button type="button" className="row-button" onClick={onEdit}>{body}</button> : body}
      {menu.element}
    </li>
  );
}

function ItemSheet({ item, onClose }: { item: ShoppingItem; onClose: () => void }) {
  const { update } = useStore();
  const del = useDelete();
  const set = (patch: Partial<ShoppingItem>) => update('shopping', item.id, patch);
  return (
    <Sheet title="Artikel" onClose={onClose}>
      <NameField label="Artikel" value={item.name} onChange={(name) => set({ name })} />
      <label>Menge<input value={item.amount} placeholder="500 g" onChange={(e) => set({ amount: e.target.value })} /></label>
      <label>Abteilung<select value={item.aisle} onChange={(e) => set({ aisle: e.target.value })}>{AISLES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
      <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('shopping', item.id, `„${item.name}“`); }}>Artikel löschen</button>
    </Sheet>
  );
}

function AddItems({ placeholder }: { placeholder: string }) {
  const addItems = useAddItems();
  const [text, setText] = useState('');
  const preview = parseShopping(text);
  return (
    <AddRow
      value={text} onChange={setText} label="Hinzufügen" placeholder={placeholder}
      onAdd={() => { addItems(text); setText(''); }}
      hint={preview.length > 1 ? `${amount(preview.length, 'Artikel', 'Artikel', '')}: ${preview.map((x) => itemShareText(x)).join(', ')}` : undefined}
    />
  );
}

const Items = ({ items, onEdit }: { items: ShoppingItem[]; onEdit?: (id: ID) => void }) => (
  <ul className="list" style={{ ['--inset']: '42px' } as CSSProperties}>{items.map((x) => <ItemRow key={x.id} item={x} onEdit={onEdit && (() => onEdit(x.id))} />)}</ul>
);

/** Offene Artikel nach Abteilung, in der Reihenfolge eines Rundgangs durch den Supermarkt */
function ByAisle({ items, onEdit }: { items: ShoppingItem[]; onEdit?: (id: ID) => void }) {
  return (
    <div className="aisles">
      {AISLES.map((a) => {
        const list = items.filter((x) => aisleOf(x.aisle).id === a.id);
        return list.length > 0 && <section key={a.id}><h3>{a.label}</h3><Items items={list} onEdit={onEdit} /></section>;
      })}
    </div>
  );
}

/** Für die Übersicht */
export function ShoppingWidget({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const { data } = useStore();
  const open = data.shopping.filter((x) => !x.done);
  const max = variant === 'kompakt' ? 5 : 8;
  return (
    <div className="col">
      {variant !== 'kompakt' && <AddItems placeholder="Was fehlt?" />}
      {open.length === 0 ? <Empty>Nichts zu kaufen.</Empty> : variant === 'detail' ? <ByAisle items={open} /> : <Items items={open.slice(0, max)} />}
      {variant !== 'detail' && open.length > max && <a className="more" href="#/einkauf">{open.length - max} weitere</a>}
    </div>
  );
}

/** Artikel im Wagen abräumen, als „häufig gekauft“ merken und auf Wunsch als Ausgabe buchen */
function FinishSheet({ items, onClose }: { items: ShoppingItem[]; onClose: () => void }) {
  const { mutate } = useStore();
  const { show } = useToast();
  const [total, setTotal] = useState('');
  const paid = Number(total.replace(',', '.'));
  const finish = () => {
    const names = items.map((x) => x.name);
    mutate((d) => ({
      ...d,
      shopping: d.shopping.filter((x) => !x.done),
      settings: { ...d.settings, shoppingFrequent: rememberBought(d.settings.shoppingFrequent, names) },
      transactions: paid > 0
        ? [...d.transactions, { id: crypto.randomUUID(), type: 'Ausgabe', description: 'Einkauf', amount: Math.round(paid * 100) / 100, category: 'Lebensmittel', account: 'Girokonto', date: today() }]
        : d.transactions,
    }));
    onClose();
    show(paid > 0 ? `${formatMoney(paid)} als Ausgabe eingetragen` : 'Einkauf abgeschlossen');
  };
  return (
    <Sheet title="Einkauf abschließen" onClose={onClose} submitLabel="Abschließen" onSubmit={finish}>
      <label className="big-number" style={{ ['--ch']: Math.max(1, total.length) } as CSSProperties}>
        <input autoFocus inputMode="decimal" placeholder="0" value={total} onChange={(e) => setTotal(e.target.value.replace(/[^\d,.]/g, ''))} aria-label="Betrag des Einkaufs in Euro" />
        <span>€</span>
      </label>
      <p className="note">Mit Betrag trägt Daywerk den Einkauf als Ausgabe für Lebensmittel ein. Ohne räumt es nur {items.length === 1 ? 'den Artikel' : `die ${items.length} Artikel`} aus dem Wagen.</p>
    </Sheet>
  );
}

export function Shopping() {
  const { data } = useStore();
  const undoable = useUndoable();
  const addItems = useAddItems();
  const share = useShareEntry();
  const [editing, setEditing] = useState<ID | null>(null);
  const [finishing, setFinishing] = useState(false);
  const open = data.shopping.filter((x) => !x.done);
  const done = data.shopping.filter((x) => x.done);
  const edited = data.shopping.find((x) => x.id === editing);
  const first = AISLES.find((a) => open.some((x) => aisleOf(x.aisle).id === a.id));
  const suggestions = data.settings.shoppingFrequent.filter((f) => !open.some((x) => x.name.toLowerCase() === f.name.toLowerCase())).slice(0, 12);
  const line: Line = open.length
    ? [`${amount(open.length, 'Sache fehlt', 'Sachen fehlen')}.`, done.length ? `${amount(done.length, 'liegt', 'liegen')} im Wagen.` : first && first.id !== 'sonstiges' && open.length > 1 ? `Los geht es bei ${first.label.replace(' & ', ' und ')}.` : undefined]
    : done.length ? ['Alles im Wagen.', 'Du kannst den Einkauf abschließen.'] : ['Nichts zu kaufen.', 'Schreib auf, was fehlt.'];

  return (
    <>
      <PageHeader
        title="Einkaufsliste" headline={line}
        actions={open.length > 0 && <MoreButton label="Einkaufsliste" entries={[{ ...share(open.map((x) => itemShareText(x)).join('\n')), label: 'Liste teilen', icon: <Share size={22} /> }]} />}
      />
      <div>
        <AddItems placeholder="Milch, 6 Eier, 500 g Hack" />
        <ByAisle items={open} onEdit={setEditing} />
      </div>
      {done.length > 0 && (
        <Panel title="Im Wagen" actions={<button type="button" className="small-pill" onClick={() => setFinishing(true)}>Abschließen</button>}>
          <Items items={done} onEdit={setEditing} />
        </Panel>
      )}
      {suggestions.length > 0 && (
        <Panel title="Kaufst du oft" actions={<button type="button" className="more" onClick={() => undoable('Vorschläge zurückgesetzt', (d) => ({ ...d, settings: { ...d.settings, shoppingFrequent: [] } }))}>Zurücksetzen</button>}>
          <div className="chips">{suggestions.map((f) => <button key={f.name} type="button" onClick={() => addItems(f.name)}>{f.name}</button>)}</div>
        </Panel>
      )}
      <SharedListsPanel kind="einkauf" />
      {edited && <ItemSheet item={edited} onClose={() => setEditing(null)} />}
      {finishing && <FinishSheet items={done} onClose={() => setFinishing(false)} />}
    </>
  );
}
