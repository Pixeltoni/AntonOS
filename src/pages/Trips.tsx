import { useState, type ReactNode } from 'react';
import { Bed, Bus, Car, MapPin, Pencil, Plane, Plus, RotateCcw, Save, TrainFront, Trash2, UsersRound } from 'lucide-react';
import { useStore, newId } from '../store';
import type { DateStr, ID, PackItem, Trip, TripLeg, TripLegKind } from '../types';
import { dayMonth, longDate, today } from '../lib/dates';
import { formatMoney } from '../lib/life';
import { amountInput, parseAmount } from '../lib/finance';
import { applyTemplate, LEG_KINDS, nextTrip, PACK_TEMPLATES, packProgress, packSections, phaseLabel, SECTION_ORDER, sortLegs, tripBudget, tripLine, tripRange, tripsLine } from '../lib/trips';
import { AddRow, CheckCircle, Empty, Field, GrowArea, Meter, NameField, PageHeader, Panel, Row } from '../components/ui';
import { Cover, ImageInput } from '../components/widgets';
import { AddButton, Sheet } from '../components/sheet';
import { MoreButton, usePressMenu } from '../components/pressmenu';
import { useToast } from '../components/toast';
import { useSync } from '../components/sync';
import { createSharedList, useMyName } from '../components/sharedlists';
import { itemsFromPacking, sharedError } from '../lib/sharedlists';
import { useDelete, useUndoable } from '../components/undo';
import { askText } from '../components/dialog';
import { tap } from '../lib/haptics';
import { AmountField } from './Finance';

type Draft = Omit<Trip, 'id'>;
const blank = (): Draft => ({ title: '', start: today(), end: today(), cover: '', budget: 0, legs: [], packing: [], note: '' });
const LEG_ICONS: Record<TripLegKind, ReactNode> = { flug: <Plane size={22} />, zug: <TrainFront size={22} />, bus: <Bus size={22} />, auto: <Car size={22} />, unterkunft: <Bed size={22} />, sonstiges: <MapPin size={22} /> };

function TripSheet({ initial, id, onClose }: { initial: Draft; id?: ID; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const [d, setD] = useState(initial);
  const [budget, setBudget] = useState(amountInput(initial.budget));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const invalid = !d.title.trim() || !d.start || d.end < d.start;
  return (
    <Sheet
      title={id ? 'Reise bearbeiten' : 'Neue Reise'}
      submitLabel={id ? 'Sichern' : 'Anlegen'}
      submitDisabled={invalid}
      onClose={onClose}
      onSubmit={() => {
        const next = { ...d, title: d.title.trim(), budget: Math.max(0, parseAmount(budget)) };
        if (id) update('trips', id, next);
        else location.hash = `#/reisen/${add('trips', next)}`;
        onClose();
      }}
    >
      <NameField label="Wohin?" value={d.title} onChange={(v) => set('title', v)} placeholder="Lissabon" autoFocus={!id} />
      <label>Von<input type="date" value={d.start} onChange={(e) => { const v = e.target.value; if (v) setD((x) => ({ ...x, start: v, end: x.end < v ? v : x.end })); }} /></label>
      <label>Bis<input type="date" value={d.end} min={d.start} onChange={(e) => e.target.value && set('end', e.target.value)} /></label>
      <label>Budget in Euro<input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="ohne" /></label>
      <Field title="Titelbild" wrap><ImageInput value={d.cover} onChange={(v) => set('cover', v)} label="Titelbild" /></Field>
      {d.end < d.start && <p className="note"><i className="dot" aria-hidden /> Das Ende liegt vor dem Start.</p>}
      {id && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('trips', id, `Reise „${d.title}“`); location.hash = '#/reisen'; }}>Reise löschen</button>}
    </Sheet>
  );
}

/** Leere Reiseseite: ein Punkt läuft einmal um die Welt */
function Globe() {
  return (
    <svg className="globe" viewBox="0 0 300 300" aria-hidden="true">
      <g>
        <circle cx="150" cy="150" r="128" />
        <path d="M22 150h256M39 86h222M39 214h222M150 22v256" />
        <ellipse cx="150" cy="150" rx="92" ry="128" />
        <ellipse cx="150" cy="150" rx="42" ry="128" />
      </g>
      <circle className="globe-dot" r="9" />
    </svg>
  );
}

function TripCard({ trip }: { trip: Trip }) {
  const t = today();
  const { done, total } = packProgress(trip.packing);
  return (
    <a href={`#/reisen/${trip.id}`} className="trip-card">
      <Cover src={trip.cover} emoji="✈️" className="banner" />
      <strong>{trip.title}</strong>
      <small>{tripRange(trip)}{total > 0 ? `, ${done === total ? 'alles gepackt' : `${done} von ${total} gepackt`}` : ''}</small>
      <span className="value">{phaseLabel(trip, t)}</span>
    </a>
  );
}

export function Trips() {
  const { data } = useStore();
  const t = today();
  const [adding, setAdding] = useState(false);
  const upcoming = data.trips.filter((x) => x.end >= t).sort((a, b) => a.start.localeCompare(b.start));
  const past = data.trips.filter((x) => x.end < t).sort((a, b) => b.start.localeCompare(a.start));
  return (
    <>
      <PageHeader title="Reisen" headline={tripsLine(data.trips, t)} actions={<AddButton label="Neue Reise" onClick={() => setAdding(true)} />} />
      {upcoming.length === 0 ? (
        <>
          <Globe />
          <button type="button" className="primary wide" onClick={() => setAdding(true)}>Reise anlegen</button>
        </>
      ) : <div className="trip-cards">{upcoming.map((x) => <TripCard key={x.id} trip={x} />)}</div>}
      {past.length > 0 && (
        <Panel title="Schon dort gewesen">
          <ul className="list">{past.map((x) => <Row key={x.id} title={x.title} sub={tripRange(x)} href={`#/reisen/${x.id}`} icon={x.cover ? <Cover src={x.cover} emoji="✈️" className="cover-small" /> : undefined} />)}</ul>
        </Panel>
      )}
      {adding && <TripSheet initial={blank()} onClose={() => setAdding(false)} />}
    </>
  );
}

/** Etappe anlegen oder ändern: Flug, Zug, Unterkunft … */
function LegSheet({ trip, leg, onClose }: { trip: Trip; leg?: TripLeg; onClose: () => void }) {
  const { update } = useStore();
  const undoable = useUndoable();
  const [d, setD] = useState<Omit<TripLeg, 'id'>>(leg ?? { kind: 'zug', title: '', date: trip.start, time: '', detail: '' });
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  const save = () => {
    const next = { ...d, title: d.title.trim(), detail: d.detail.trim() };
    update('trips', trip.id, { legs: leg ? trip.legs.map((l) => (l.id === leg.id ? { ...next, id: leg.id } : l)) : [...trip.legs, { ...next, id: newId() }] });
    onClose();
  };
  const place = d.kind === 'unterkunft' || d.kind === 'sonstiges';
  return (
    <Sheet title={leg ? LEG_KINDS[d.kind] : 'Neue Etappe'} submitLabel={leg ? 'Sichern' : 'Hinzufügen'} submitDisabled={!d.title.trim()} onSubmit={save} onClose={onClose}>
      <NameField label="Was" value={d.title} onChange={(v) => set('title', v)} placeholder={d.kind === 'unterkunft' ? 'Hostel in Alfama' : d.kind === 'flug' ? 'München nach Lissabon' : place ? 'Stadtführung' : 'Berlin nach Hamburg'} autoFocus={!leg} />
      <label>Art<select value={d.kind} onChange={(e) => set('kind', e.target.value as TripLegKind)}>{(Object.keys(LEG_KINDS) as TripLegKind[]).map((k) => <option key={k} value={k}>{LEG_KINDS[k]}</option>)}</select></label>
      <label>Tag<input type="date" value={d.date} onChange={(e) => e.target.value && set('date', e.target.value)} /></label>
      <label>Uhrzeit<input type="time" value={d.time} onChange={(e) => set('time', e.target.value)} /></label>
      <label>Details<GrowArea value={d.detail} onChange={(e) => set('detail', e.target.value)} placeholder={place ? 'Adresse, Buchungsnummer' : 'Gleis, Platz, Buchungsnummer'} /></label>
      {leg && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); undoable(`„${leg.title}“ gelöscht`, (x) => ({ ...x, trips: x.trips.map((y) => (y.id === trip.id ? { ...y, legs: y.legs.filter((l) => l.id !== leg.id) } : y)) })); }}>Etappe löschen</button>}
    </Sheet>
  );
}

function Itinerary({ trip }: { trip: Trip }) {
  const [open, setOpen] = useState<TripLeg | 'neu' | null>(null);
  const legs = sortLegs(trip.legs);
  const days = [...new Set(legs.map((l) => l.date))];
  return (
    <Panel title="Ablauf" actions={<AddButton label="Etappe hinzufügen" onClick={() => setOpen('neu')} />}>
      {legs.length === 0 ? <Empty>Trag Flug, Zug oder Unterkunft ein, mit Uhrzeit, Gleis oder Buchungsnummer.</Empty> : days.map((day) => (
        <section key={day} className="part">
          <h3>{longDate(day)}</h3>
          <ul className="list" style={{ ['--inset' as string]: '38px' }}>
            {legs.filter((l) => l.date === day).map((l) => <Row key={l.id} icon={LEG_ICONS[l.kind]} title={l.title} sub={l.detail || LEG_KINDS[l.kind]} value={l.time || undefined} onClick={() => setOpen(l)} />)}
          </ul>
        </section>
      ))}
      {open && <LegSheet trip={trip} leg={open === 'neu' ? undefined : open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

function PackRow({ item, onToggle, onRemove }: { item: PackItem; onToggle: () => void; onRemove: () => void }) {
  const menu = usePressMenu();
  return (
    <li className={item.done ? 'done' : ''} {...menu.press(() => ({ title: item.title, hint: item.section, entries: [{ label: 'Von der Liste nehmen', icon: <Trash2 size={22} />, danger: true, run: onRemove }] }))}>
      <CheckCircle on={item.done} onClick={onToggle} label={`${item.title} gepackt`} />
      <span className="grow">{item.title}</span>
      {menu.element}
    </li>
  );
}

function PackList({ trip }: { trip: Trip }) {
  const { data, update, updateSettings } = useStore();
  const { show } = useToast();
  const undoable = useUndoable();
  const { user } = useSync();
  const myName = useMyName();
  const [title, setTitle] = useState('');
  const [section, setSection] = useState('Sonstiges');
  const { done, total } = packProgress(trip.packing);
  const own = data.settings.packTemplates ?? [];
  const setPacking = (packing: PackItem[]) => update('trips', trip.id, { packing });
  const add = () => {
    if (!title.trim()) return;
    setPacking([...trip.packing, { id: newId(), title: title.trim(), section, done: false }]);
    setTitle('');
  };
  /** Als geteilte Packliste anlegen (mit allem, was noch nicht gepackt ist) und dorthin wechseln */
  const sharePacking = async () => {
    if (!user) {
      location.hash = '#/geteilt';
      return;
    }
    try {
      const id = await createSharedList(`Packliste ${trip.title}`.slice(0, 80), 'packliste', myName, itemsFromPacking(trip.packing));
      location.hash = `#/geteilt/${id}`;
      show('Geteilte Packliste angelegt. Lade jetzt deine Mitreisenden ein.');
    } catch (e) {
      show(sharedError(e));
    }
  };
  const saveTemplate = async () => {
    const name = await askText({ title: 'Als Vorlage sichern', label: 'Name der Vorlage', value: trip.title });
    if (!name) return;
    const items = trip.packing.map((p) => ({ title: p.title, section: p.section }));
    updateSettings({ packTemplates: [...own.filter((x) => x.name !== name), { name, items }] });
    show(`Vorlage „${name}“ gesichert`);
  };
  const removeTemplate = (name: string) => undoable(`Vorlage „${name}“ gelöscht`, (d) => ({ ...d, settings: { ...d.settings, packTemplates: (d.settings.packTemplates ?? []).filter((x) => x.name !== name) } }));
  return (
    <Panel
      title="Packliste"
      actions={
        <MoreButton
          label="Mehr zur Packliste"
          entries={[
            { label: 'Mit Mitreisenden teilen', icon: <UsersRound size={22} />, run: () => void sharePacking() },
            ...(total > 0 ? [{ label: 'Als Vorlage sichern', icon: <Save size={22} />, run: () => void saveTemplate() }] : []),
            ...(done > 0 ? [{ label: 'Alle Haken entfernen', icon: <RotateCcw size={22} />, run: () => setPacking(trip.packing.map((p) => ({ ...p, done: false }))) }] : []),
            ...own.map((o, i) => ({ label: `Vorlage „${o.name}“ löschen`, icon: <Trash2 size={22} />, danger: true, section: i === 0, run: () => removeTemplate(o.name) })),
          ]}
        />
      }
    >
      <ul className="meters">{total > 0 && <Meter name="Gepackt" text={`${done} von ${total}`} share={done / total} />}</ul>
      <div className="chips scroll-x" role="group" aria-label="Vorlage übernehmen">
        {[...PACK_TEMPLATES, ...own].map((tpl) => (
          <button key={tpl.name} type="button" onClick={() => { tap(); setPacking(applyTemplate(trip.packing, tpl, newId)); show(`Vorlage „${tpl.name}“ übernommen`); }}><Plus size={16} aria-hidden />{tpl.name}</button>
        ))}
      </div>
      {packSections(trip.packing).map(({ section: name, items }) => (
        <section key={name} className="part">
          <h3>{name}</h3>
          <ul className="list" style={{ ['--inset' as string]: '42px' }}>
            {items.map((p) => (
              <PackRow
                key={p.id} item={p}
                onToggle={() => setPacking(trip.packing.map((x) => (x.id === p.id ? { ...x, done: !x.done } : x)))}
                onRemove={() => undoable(`„${p.title}“ entfernt`, (d) => ({ ...d, trips: d.trips.map((x) => (x.id === trip.id ? { ...x, packing: x.packing.filter((y) => y.id !== p.id) } : x)) }))}
              />
            ))}
          </ul>
        </section>
      ))}
      <AddRow value={title} onChange={setTitle} onAdd={add} placeholder={total ? 'Noch etwas einpacken' : 'Powerbank'} label="Gegenstand">
        <select value={section} onChange={(e) => setSection(e.target.value)} aria-label="Abschnitt">{SECTION_ORDER.map((s) => <option key={s}>{s}</option>)}</select>
      </AddRow>
    </Panel>
  );
}

function SpendingSheet({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const { add } = useStore();
  const t = today();
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState<DateStr>(t < trip.start ? t : t > trip.end ? trip.end : t);
  const value = parseAmount(amount);
  return (
    <Sheet
      title="Ausgabe" submitLabel="Eintragen" submitDisabled={!(value > 0)} onClose={onClose}
      onSubmit={() => {
        add('transactions', { type: 'Ausgabe', description: desc.trim() || trip.title, amount: value, category: 'Reisen', account: 'Girokonto', date, tripId: trip.id });
        onClose();
      }}
    >
      <AmountField value={amount} onChange={setAmount} label="Betrag in Euro" autoFocus />
      <label>Wofür<input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Hostel" /></label>
      <label>Tag<input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      <p className="note">Steht auch in deinen Finanzen, unter Reisen.</p>
    </Sheet>
  );
}

function SpendingRow({ id, title, date, amount }: { id: ID; title: string; date: DateStr; amount: number }) {
  const del = useDelete();
  const menu = usePressMenu();
  return (
    <li {...menu.press(() => ({ title, hint: `${formatMoney(amount)}, ${dayMonth(date, today())}`, entries: [{ label: 'Löschen', icon: <Trash2 size={22} />, danger: true, run: () => del('transactions', id, `„${title}“`) }] }))}>
      <span className="grow"><strong>{title}</strong><small>{dayMonth(date, today())}</small></span>
      <span className="amount">{formatMoney(amount)}</span>
      {menu.element}
    </li>
  );
}

function TripSpending({ trip }: { trip: Trip }) {
  const { data } = useStore();
  const [adding, setAdding] = useState(false);
  const txs = data.transactions.filter((x) => x.tripId === trip.id).sort((a, b) => b.date.localeCompare(a.date));
  const b = tripBudget(trip, data.transactions, today());
  return (
    <Panel title="Ausgaben" actions={<AddButton label="Ausgabe eintragen" onClick={() => setAdding(true)} />}>
      {trip.budget > 0 && (
        <ul className="meters">
          <Meter name={b.left < 0 ? `${formatMoney(-b.left)} zu viel` : `Noch ${formatMoney(b.left)}`} text={`von ${formatMoney(trip.budget)}`} share={b.spent / trip.budget} />
        </ul>
      )}
      {trip.budget > 0 && b.perDay > 0 && <p className="note">Das sind {formatMoney(b.perDay)} für jeden Tag.</p>}
      {txs.length === 0 ? <Empty>Noch nichts ausgegeben.</Empty> : <ul className="list">{txs.map((x) => <SpendingRow key={x.id} id={x.id} title={x.description} date={x.date} amount={x.amount} />)}</ul>}
      {adding && <SpendingSheet trip={trip} onClose={() => setAdding(false)} />}
    </Panel>
  );
}

export function TripDetail({ id }: { id: ID }) {
  const { data, update } = useStore();
  const trip = data.trips.find((x) => x.id === id);
  const [editing, setEditing] = useState(false);
  if (!trip) return <><PageHeader title="Reise" /><Empty>Diese Reise gibt es nicht mehr. <a href="#/reisen">Alle Reisen</a></Empty></>;
  return (
    <>
      <PageHeader title={trip.title} headline={tripLine(trip, today())} actions={<button type="button" className="round" aria-label="Reise bearbeiten" onClick={() => setEditing(true)}><Pencil size={20} /></button>} />
      {trip.cover && <Cover src={trip.cover} emoji="✈️" className="banner" />}
      <p className="lead">{tripRange(trip)}</p>
      <div className="grid-2">
        <div className="stack">
          <Itinerary trip={trip} />
          <TripSpending trip={trip} />
          <Panel title="Notiz">
            <GrowArea className="plain-area" value={trip.note} onChange={(e) => update('trips', id, { note: e.target.value })} placeholder="Ideen, Adressen, Restaurants" aria-label="Notiz zur Reise" />
          </Panel>
        </div>
        <PackList trip={trip} />
      </div>
      {editing && <TripSheet initial={trip} id={id} onClose={() => setEditing(false)} />}
    </>
  );
}

/** Übersicht: wie lange es bis zur nächsten Reise dauert */
export function TripWidget() {
  const { data } = useStore();
  const t = today();
  const trip = nextTrip(data.trips, t);
  if (!trip) return <Empty>Keine Reise geplant.</Empty>;
  const { done, total } = packProgress(trip.packing);
  return (
    <ul className="list">
      <Row title={trip.title} sub={`${tripRange(trip)}${total > 0 ? `, ${done} von ${total} gepackt` : ''}`} value={phaseLabel(trip, t)} href={`#/reisen/${trip.id}`} />
    </ul>
  );
}
