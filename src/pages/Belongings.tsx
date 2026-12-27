import { useState } from 'react';
import { Pencil, Trash2, Undo2 } from 'lucide-react';
import { useStore } from '../store';
import type { ID, Loan, LoanDirection, Warranty } from '../types';
import { dayMonth, relativeLabel, today } from '../lib/dates';
import { formatMoney, safeImageSrc } from '../lib/life';
import { amountInput, parseAmount } from '../lib/finance';
import { belongingsLine, leftLabel, loanStatus, loanWho, openLoans, sortWarranties, WARRANTY_OPTIONS, warrantyEnd, warrantyStatus } from '../lib/belongings';
import { Choice, Empty, Field, GrowArea, NameField, PageHeader, Panel, Row } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { ImageInput } from '../components/widgets';
import { useToast } from '../components/toast';
import { usePressMenu } from '../components/pressmenu';
import { useDelete } from '../components/undo';
import { tap } from '../lib/haptics';

type LoanDraft = Omit<Loan, 'id'>;
export const blankLoan = (direction: LoanDirection = 'verliehen', personId: ID | null = null): LoanDraft => ({ title: '', direction, personId, who: '', date: today(), due: null, returned: null, note: '' });

/** Leihe anlegen oder bearbeiten */
export function LoanSheet({ initial, id, onClose }: { initial: LoanDraft; id?: ID; onClose: () => void }) {
  const { data, add, update } = useStore();
  const del = useDelete();
  const [d, setD] = useState(initial);
  const set = <K extends keyof LoanDraft>(k: K, v: LoanDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const people = [...data.people].sort((a, b) => a.name.localeCompare(b.name));
  const hasWho = !!d.personId || !!d.who.trim();
  return (
    <Sheet
      title={id ? 'Bearbeiten' : 'Was fehlt wem?'}
      submitLabel={id ? 'Sichern' : 'Hinzufügen'}
      submitDisabled={!d.title.trim() || !hasWho}
      onClose={onClose}
      onSubmit={() => {
        const next = { ...d, title: d.title.trim(), who: d.personId ? '' : d.who.trim() };
        if (id) update('loans', id, next);
        else add('loans', next);
        onClose();
      }}
    >
      <Choice label="Richtung" value={d.direction} onChange={(v) => set('direction', v)} options={[['verliehen', 'Verliehen'], ['geliehen', 'Geliehen']]} />
      <NameField label="Was" value={d.title} onChange={(v) => set('title', v)} placeholder="Bohrmaschine" autoFocus={!id} />
      <label>{d.direction === 'verliehen' ? 'An' : 'Von'}
        <select value={d.personId ?? ''} onChange={(e) => set('personId', e.target.value || null)}>
          <option value="">Jemand anderes</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {!d.personId && <label>Name<input value={d.who} onChange={(e) => set('who', e.target.value)} placeholder="Jonas" /></label>}
      <label>Seit<input type="date" value={d.date} onChange={(e) => e.target.value && set('date', e.target.value)} /></label>
      <label>Zurück bis<input type="date" value={d.due ?? ''} onChange={(e) => set('due', e.target.value || null)} /></label>
      {id && <label>Zurück am<input type="date" value={d.returned ?? ''} onChange={(e) => set('returned', e.target.value || null)} /></label>}
      <label>Notiz<GrowArea value={d.note} onChange={(e) => set('note', e.target.value)} placeholder="Mit Koffer und zwei Bohrern" /></label>
      <p className="note">Steht ein Tag bei „Zurück bis“, erinnert dich Daywerk daran.</p>
      {id && <button type="button" className="row-button ruled danger" onClick={() => { del('loans', id, `„${d.title}“`); onClose(); }}>Eintrag löschen</button>}
    </Sheet>
  );
}

function LoanRow({ loan, showWho = true, onOpen }: { loan: Loan; showWho?: boolean; onOpen: () => void }) {
  const { data, update } = useStore();
  const { show } = useToast();
  const del = useDelete();
  const menu = usePressMenu();
  const t = today();
  const s = loanStatus(loan, t);
  const who = loanWho(loan, data.people);
  const back = () => {
    tap();
    update('loans', loan.id, { returned: t });
    show(`${loan.title} ist zurück`, { label: 'Widerrufen', run: () => update('loans', loan.id, { returned: null }) });
  };
  const late = s.state === 'ueberfaellig' || s.state === 'faellig';
  const text = [
    showWho && (loan.direction === 'verliehen' ? `bei ${who}` : `von ${who}`),
    loan.returned ? `zurück am ${dayMonth(loan.returned, t)}` : s.daysLeft === null ? `seit ${dayMonth(loan.date, t)}` : s.state === 'ueberfaellig' ? `überfällig seit ${dayMonth(loan.due!, t)}` : `zurück ${relativeLabel(loan.due!, t)}`,
  ].filter(Boolean).join(', ');
  return (
    <li
      className={loan.returned ? 'done' : ''}
      {...menu.press(() => ({
        title: loan.title, hint: text, detail: loan.note || undefined,
        entries: [
          ...(loan.returned ? [{ label: 'Doch noch offen', icon: <Undo2 size={22} />, run: () => update('loans', loan.id, { returned: null }) }] : [{ label: 'Ist zurück', icon: <Undo2 size={22} />, run: back }]),
          { label: 'Bearbeiten', icon: <Pencil size={22} />, run: onOpen },
          { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('loans', loan.id, `„${loan.title}“`) },
        ],
      }))}
    >
      <button type="button" className="row-button" onClick={onOpen}>
        <span className="grow"><strong>{loan.title}{late && <i className="dot" aria-label={s.state === 'ueberfaellig' ? 'überfällig' : 'bald fällig'} />}</strong><small>{text.charAt(0).toUpperCase() + text.slice(1)}</small></span>
      </button>
      {!loan.returned && <button type="button" className="small-pill" onClick={back} aria-label={`${loan.title} ist zurück`}>Zurück</button>}
      {menu.element}
    </li>
  );
}

/** Offene Leihen, darunter eingeklappt die letzten zurückgegebenen */
function LoanList({ loans, showWho, onOpen, emptyText }: { loans: Loan[]; showWho?: boolean; onOpen: (l: Loan) => void; emptyText: string }) {
  const open = openLoans(loans);
  const done = loans.filter((l) => l.returned).sort((a, b) => (b.returned ?? '').localeCompare(a.returned ?? '')).slice(0, 20);
  return (
    <>
      {open.length === 0 ? <Empty>{emptyText}</Empty> : <ul className="list">{open.map((l) => <LoanRow key={l.id} loan={l} showWho={showWho} onOpen={() => onOpen(l)} />)}</ul>}
      {done.length > 0 && (
        <details className="more-below">
          <summary><span className="grow">Zurückgegeben</span><span className="value">{done.length}</span></summary>
          <ul className="list">{done.map((l) => <LoanRow key={l.id} loan={l} showWho={showWho} onOpen={() => onOpen(l)} />)}</ul>
        </details>
      )}
    </>
  );
}

/** Auf der Seite eines Menschen: was ihr euch gegenseitig geliehen habt */
export function PersonLoans({ personId, name }: { personId: ID; name: string }) {
  const { data } = useStore();
  const [sheet, setSheet] = useState<{ initial: LoanDraft; id?: ID } | null>(null);
  const loans = data.loans.filter((l) => l.personId === personId);
  return (
    <Panel title="Verliehen und geliehen" actions={<AddButton label="Leihe eintragen" onClick={() => setSheet({ initial: blankLoan('verliehen', personId) })} />}>
      <LoanList loans={loans} showWho={false} onOpen={(l) => setSheet({ initial: l, id: l.id })} emptyText={`Nichts offen zwischen dir und ${name.split(' ')[0]}.`} />
      {sheet && <LoanSheet initial={sheet.initial} id={sheet.id} onClose={() => setSheet(null)} />}
    </Panel>
  );
}

type WarrantyDraft = Omit<Warranty, 'id'>;
export const blankWarranty = (patch: Partial<WarrantyDraft> = {}): WarrantyDraft => {
  const bought = patch.bought ?? today();
  const months = patch.months ?? 24;
  return { title: '', store: '', bought, months, until: warrantyEnd(bought, months), price: 0, photo: '', note: '', ...patch };
};

/** Garantie anlegen oder bearbeiten */
export function WarrantySheet({ initial, id, onClose }: { initial: WarrantyDraft; id?: ID; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const [d, setD] = useState(initial);
  const [price, setPrice] = useState(initial.price ? amountInput(initial.price) : '');
  const set = <K extends keyof WarrantyDraft>(k: K, v: WarrantyDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  // Kaufdatum oder Garantiezeit ändern → Ende neu rechnen
  const setPeriod = (bought: string, months: number) => setD((x) => ({ ...x, bought, months, until: warrantyEnd(bought, months) }));
  const known = WARRANTY_OPTIONS.some((o) => o.months === d.months);
  return (
    <Sheet
      title={id ? 'Garantie' : 'Neue Garantie'}
      submitLabel={id ? 'Sichern' : 'Hinzufügen'}
      submitDisabled={!d.title.trim()}
      onClose={onClose}
      onSubmit={() => {
        const next = { ...d, title: d.title.trim(), store: d.store.trim(), price: Math.max(0, parseAmount(price) ?? 0) };
        if (id) update('warranties', id, next);
        else add('warranties', next);
        onClose();
      }}
    >
      <NameField label="Was" value={d.title} onChange={(v) => set('title', v)} placeholder="Kopfhörer" autoFocus={!id} />
      <label>Gekauft bei<input value={d.store} onChange={(e) => set('store', e.target.value)} placeholder="MediaMarkt" /></label>
      <label>Gekauft am<input type="date" value={d.bought} onChange={(e) => e.target.value && setPeriod(e.target.value, d.months)} /></label>
      <label>Garantie
        <select value={known ? d.months : 'eigene'} onChange={(e) => e.target.value !== 'eigene' && setPeriod(d.bought, Number(e.target.value))}>
          {WARRANTY_OPTIONS.map((o) => <option key={o.months} value={o.months}>{o.label}</option>)}
          {!known && <option value="eigene">{d.months} Monate</option>}
        </select>
      </label>
      <label>Endet am<input type="date" value={d.until} onChange={(e) => e.target.value && set('until', e.target.value)} /></label>
      <label>Preis in Euro<input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="ohne" /></label>
      <Field title="Beleg" text="Foto vom Kassenzettel oder der Rechnung" wrap><ImageInput value={d.photo} onChange={(v) => set('photo', v)} label="Beleg" maxSize={1400} /></Field>
      <label>Notiz<GrowArea value={d.note} onChange={(e) => set('note', e.target.value)} placeholder="Seriennummer, Bestellnummer" /></label>
      <p className="note">Einen Monat vor dem Ende erinnert dich Daywerk, damit du Mängel noch rechtzeitig meldest.</p>
      {id && <button type="button" className="row-button ruled danger" onClick={() => { del('warranties', id, `Garantie „${d.title}“`); onClose(); }}>Garantie löschen</button>}
    </Sheet>
  );
}

function WarrantyRow({ w, onOpen }: { w: Warranty; onOpen: () => void }) {
  const t = today();
  const s = warrantyStatus(w, t);
  const img = safeImageSrc(w.photo);
  return (
    <Row
      icon={img ? <img className="cover-small" src={img} alt="" /> : undefined}
      title={<>{w.title}{s.state === 'bald' && <i className="dot" aria-label="endet bald" />}</>}
      sub={[w.store, w.price > 0 && formatMoney(w.price), s.state === 'abgelaufen' ? `bis ${dayMonth(w.until, t)}` : `gekauft am ${dayMonth(w.bought, t)}`].filter(Boolean).join(', ')}
      value={s.state === 'abgelaufen' ? undefined : leftLabel(s.daysLeft)} onClick={onOpen}
    />
  );
}

export function Belongings() {
  const { data } = useStore();
  const t = today();
  const [loanSheet, setLoanSheet] = useState<{ initial: LoanDraft; id?: ID } | null>(null);
  const [warrantySheet, setWarrantySheet] = useState<{ initial: WarrantyDraft; id?: ID } | null>(null);
  const { running, expired } = sortWarranties(data.warranties, t);
  const openWarranty = (w: Warranty) => setWarrantySheet({ initial: w, id: w.id });
  return (
    <>
      <PageHeader title="Verliehen und Garantien" headline={belongingsLine(data.loans, data.warranties, data.people, t)} />
      <div className="grid-2">
        <div className="stack">
          <Panel title="Verliehen" actions={<AddButton label="Verliehen eintragen" onClick={() => setLoanSheet({ initial: blankLoan('verliehen') })} />}>
            <LoanList loans={data.loans.filter((l) => l.direction === 'verliehen')} onOpen={(l) => setLoanSheet({ initial: l, id: l.id })} emptyText="Gerade hat niemand etwas von dir." />
          </Panel>
          <Panel title="Geliehen" actions={<AddButton label="Geliehen eintragen" onClick={() => setLoanSheet({ initial: blankLoan('geliehen') })} />}>
            <LoanList loans={data.loans.filter((l) => l.direction === 'geliehen')} onOpen={(l) => setLoanSheet({ initial: l, id: l.id })} emptyText="Du hast gerade nichts ausgeliehen." />
          </Panel>
        </div>
        <Panel title="Garantien" actions={<AddButton label="Garantie eintragen" onClick={() => setWarrantySheet({ initial: blankWarranty() })} />}>
          {running.length === 0 ? <Empty>Trag größere Käufe mit Foto vom Beleg ein. Beim Kassenzettel geht das mit „Garantie merken“ gleich mit.</Empty> : (
            <ul className="list">{running.map((w) => <WarrantyRow key={w.id} w={w} onOpen={() => openWarranty(w)} />)}</ul>
          )}
          {expired.length > 0 && (
            <details className="more-below">
              <summary><span className="grow">Abgelaufen</span><span className="value">{expired.length}</span></summary>
              <ul className="list">{expired.map((w) => <WarrantyRow key={w.id} w={w} onOpen={() => openWarranty(w)} />)}</ul>
            </details>
          )}
        </Panel>
      </div>
      {loanSheet && <LoanSheet initial={loanSheet.initial} id={loanSheet.id} onClose={() => setLoanSheet(null)} />}
      {warrantySheet && <WarrantySheet initial={warrantySheet.initial} id={warrantySheet.id} onClose={() => setWarrantySheet(null)} />}
    </>
  );
}
