import { useState, type CSSProperties } from 'react';
import { CirclePause, CirclePlay, Pencil, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { ID, Recurring, TxType } from '../types';
import { dayMonth, shortDay, today } from '../lib/dates';
import { euro, formatMoney, monthKey } from '../lib/life';
import { amount as count, type Line } from '../lib/headline';
import { amountInput, categoryIcon, nextBooking, parseAmount } from '../lib/finance';
import { contractStatus, contractText, detectSubscriptions, INTERVALS, isRunning, perMonth, priceChanges, subscriptionTotals } from '../lib/subscriptions';
import { Choice, Empty, Meter, NameField, PageHeader, Panel, Toggle } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { Sym } from '../components/icons';
import { useToast } from '../components/toast';
import { useDelete } from '../components/undo';
import { usePressMenu } from '../components/pressmenu';
import { readLocal, writeLocal } from '../components/nav';
import { AccountSelect, AmountField, CategorySelect } from './Finance';

const NOTICE: [number, string][] = [[0, 'keine'], [14, '2 Wochen'], [30, '1 Monat'], [60, '2 Monate'], [90, '3 Monate']];
const RENEW: [number, string][] = [[0, 'endet von selbst'], [1, 'um 1 Monat'], [12, 'um 12 Monate'], [24, 'um 24 Monate']];
const DISMISSED_KEY = 'antonos:abo-vorschlaege-aus';

const everyName = (every = 1) => INTERVALS.find((i) => i.months === every)?.label ?? `alle ${every} Monate`;

type Draft = Omit<Recurring, 'id'>;
const blank = (): Draft => ({ type: 'Ausgabe', description: '', amount: 0, category: 'Abos', account: 'Girokonto', day: Number(today().slice(8)), start: monthKey(today()), lastBooked: null, every: 1, termEnd: null, noticeDays: 0, renewMonths: 0, endsOn: null });

/** Feste Zahlung oder Einnahme anlegen und ändern */
function AboSheet({ initial, id, onClose }: { initial: Draft; id?: ID; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const [d, setD] = useState(initial);
  const [amount, setAmount] = useState(amountInput(initial.amount));
  const [contract, setContract] = useState(!!initial.termEnd);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const value = Math.abs(parseAmount(amount));
  const fixed = contract && d.type === 'Ausgabe';
  const save = () => {
    const next = { ...d, description: d.description.trim(), amount: value, termEnd: fixed ? d.termEnd || null : null, noticeDays: fixed ? d.noticeDays : 0, renewMonths: fixed ? d.renewMonths : 0 };
    if (id) update('recurring', id, next);
    else add('recurring', next);
    onClose();
  };
  return (
    <Sheet title={id ? d.description || d.category : 'Neue feste Zahlung'} submitLabel={id ? 'Sichern' : 'Hinzufügen'} submitDisabled={!d.description.trim() || !(value > 0)} onClose={onClose} onSubmit={save}>
      <AmountField label="Betrag in Euro" value={amount} onChange={setAmount} autoFocus={!id} />
      <Choice<TxType> label="Art" value={d.type} options={[['Ausgabe', 'Ausgabe'], ['Einnahme', 'Einnahme']]} onChange={(type) => setD({ ...d, type, category: !id && type === 'Einnahme' && d.category === 'Abos' ? 'Gehalt' : !id && type === 'Ausgabe' && d.category === 'Gehalt' ? 'Abos' : d.category })} />
      <NameField label="Name" placeholder={d.type === 'Ausgabe' ? 'Handyvertrag' : 'Nebenjob'} value={d.description} onChange={(v) => set('description', v)} />
      <label>Wie oft<select value={d.every ?? 1} onChange={(e) => set('every', Number(e.target.value))}>{INTERVALS.map((i) => <option key={i.months} value={i.months}>{i.label}</option>)}</select></label>
      <label>Am Tag<select value={d.day} onChange={(e) => set('day', Number(e.target.value))}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}.</option>)}</select></label>
      <label>{(d.every ?? 1) > 1 ? 'Zum ersten Mal im' : 'Ab Monat'}<input type="month" value={d.start} onChange={(e) => e.target.value && set('start', e.target.value)} /></label>
      <CategorySelect value={d.category} onChange={(v) => set('category', v)} />
      <AccountSelect value={d.account} onChange={(v) => set('account', v)} />
      {d.type === 'Ausgabe' && <Toggle title="Vertrag mit Laufzeit" text="Zwei Wochen vor der Kündigungsfrist erinnert dich Daywerk." on={contract} onChange={setContract} />}
      {fixed && (
        <>
          <label>Laufzeit endet am<input type="date" value={d.termEnd ?? ''} onChange={(e) => set('termEnd', e.target.value || null)} /></label>
          <label>Kündigungsfrist<select value={d.noticeDays ?? 0} onChange={(e) => set('noticeDays', Number(e.target.value))}>{NOTICE.map(([days, text]) => <option key={days} value={days}>{text}</option>)}</select></label>
          <label>Verlängert sich<select value={d.renewMonths ?? 0} onChange={(e) => set('renewMonths', Number(e.target.value))}>{RENEW.map(([months, text]) => <option key={months} value={months}>{text}</option>)}</select></label>
        </>
      )}
      {id && <label>{d.type === 'Ausgabe' ? 'Gekündigt zum' : 'Endet am'}<input type="date" value={d.endsOn ?? ''} onChange={(e) => set('endsOn', e.target.value || null)} /></label>}
      {id && <Toggle title="Pausiert" text="Solange bucht Daywerk nichts." on={!!d.paused} onChange={(on) => set('paused', on)} />}
      {!id && <p className="note">Daywerk bucht den Betrag dann von selbst in den Finanzen.</p>}
      {id && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('recurring', id, `„${d.description}“`); }}>Löschen</button>}
    </Sheet>
  );
}

function AboList({ list, onOpen }: { list: Recurring[]; onOpen: (r: Recurring) => void }) {
  const { update } = useStore();
  const del = useDelete();
  const menu = usePressMenu();
  const t = today();
  return (
    <>
      <ul className="list" style={{ ['--inset']: '38px' } as CSSProperties}>
        {list.map((r) => {
          const s = contractStatus(r, t);
          const next = nextBooking(r, t);
          const off = s.state === 'beendet' || s.state === 'pausiert';
          const name = r.description || r.category;
          return (
            <li key={r.id} {...menu.press(() => ({
              title: name, hint: `${formatMoney(r.amount)} ${everyName(r.every)}`,
              entries: [
                { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => onOpen(r) },
                ...(s.state === 'beendet' ? [] : [{ label: r.paused ? 'Fortsetzen' : 'Pausieren', icon: r.paused ? <CirclePlay size={22} /> : <CirclePause size={22} />, run: () => update('recurring', r.id, { paused: !r.paused }) }]),
                { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('recurring', r.id, `„${name}“`) },
              ],
            }))}>
              <button type="button" className="row-button" onClick={() => onOpen(r)}>
                <span className="row-icon"><Sym emoji={categoryIcon(r.category)} size={21} /></span>
                <span className="grow"><strong>{name}</strong><small>{[!off && next && shortDay(next, t), (r.every ?? 1) > 1 && everyName(r.every), contractText(s, t)].filter(Boolean).join(', ')}</small></span>
                <span className={`amount ${off ? 'muted' : ''}`}>{formatMoney(r.amount)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {menu.element}
    </>
  );
}

export function Subscriptions() {
  const { data, add, update, mutate } = useStore();
  const { show } = useToast();
  const t = today();
  const [sheet, setSheet] = useState<{ initial: Draft; id?: ID } | null>(null);
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(readLocal(DISMISSED_KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  const byNext = (list: Recurring[]) => list.map((r) => ({ r, next: nextBooking(r, t) ?? '9999' })).sort((a, b) => a.next.localeCompare(b.next)).map((x) => x.r);
  const running = byNext(data.recurring.filter((r) => isRunning(r, t)));
  const out = running.filter((r) => r.type === 'Ausgabe');
  const income = running.filter((r) => r.type === 'Einnahme');
  const stopped = data.recurring.filter((r) => !isRunning(r, t));
  const totals = subscriptionTotals(data.recurring, t);
  const deadlines = out.map((r) => ({ r, s: contractStatus(r, t) })).filter((x) => x.s.state === 'frist');
  const hints = detectSubscriptions(data.transactions, data.recurring, t).filter((h) => !dismissed.includes(h.description.toLowerCase())).slice(0, 4);
  const changes = priceChanges(data.transactions, data.recurring, t).filter((c) => !dismissed.includes(`preis:${c.recurringId}:${c.to}`));
  const open = (r: Recurring) => setSheet({ initial: r, id: r.id });

  const dismiss = (name: string) => {
    const next = [...dismissed, name.toLowerCase()].slice(-100);
    setDismissed(next);
    writeLocal(DISMISSED_KEY, JSON.stringify(next));
  };
  const line: Line = out.length
    ? [`${euro(totals.month)} im Monat.`, `${count(out.length, 'feste Zahlung', 'feste Zahlungen')}, im Jahr ${out.length === 1 ? 'macht das' : 'sind das zusammen'} ${euro(Math.round(totals.year))}.`]
    : ['Noch keine Abos.', 'Trag ein, was regelmäßig abgeht, dann bucht Daywerk es von selbst.'];

  return (
    <>
      <PageHeader title="Abos und Verträge" headline={line} actions={<AddButton label="Neue feste Zahlung" onClick={() => setSheet({ initial: blank() })} />} />

      {(deadlines.length > 0 || changes.length > 0 || hints.length > 0) && (
        <div className="notices">
          {deadlines.map(({ r, s }) => (
            <div key={r.id} className="alert" role="status">
              <strong>{r.description} {s.daysLeft === 0 ? 'ist nur noch heute kündbar.' : `ist noch ${s.daysLeft === 1 ? 'einen Tag' : `${s.daysLeft} Tage`} kündbar.`}</strong>
              <p className="note">{(r.renewMonths ?? 0) > 0 ? `Danach verlängert sich der Vertrag am ${dayMonth(s.termEnd!, t)} um ${r.renewMonths === 1 ? 'einen Monat' : `${r.renewMonths} Monate`}.` : `Er läuft am ${dayMonth(s.termEnd!, t)} aus.`}</p>
              <div className="row wrap">
                <button
                  type="button" className="small-pill"
                  onClick={() => {
                    add('tasks', { title: `${r.description} kündigen`, courseId: null, kind: 'Aufgabe', status: 'offen', priority: 'hoch', due: s.deadline, note: `Kündigungsfrist am ${dayMonth(s.deadline!, t)}` });
                    show('Aufgabe angelegt', { label: 'Ansehen', run: () => (location.hash = '#/aufgaben') });
                  }}
                >
                  Als Aufgabe
                </button>
                <button type="button" className="small-pill" onClick={() => update('recurring', r.id, { endsOn: s.termEnd })}>Schon gekündigt</button>
              </div>
            </div>
          ))}
          {changes.map((c) => {
            const every = Math.max(1, data.recurring.find((r) => r.id === c.recurringId)?.every ?? 1);
            return (
              <div key={c.recurringId} className="alert" role="status">
                <strong>{c.description} kostet jetzt {formatMoney(c.to)}.</strong>
                <p className="note">Im Abo stehen noch {formatMoney(c.from)}. Im Jahr sind das {formatMoney((Math.abs(c.to - c.from) * 12) / every)} {c.to > c.from ? 'mehr' : 'weniger'}.</p>
                <div className="row wrap">
                  <button type="button" className="small-pill" onClick={() => { update('recurring', c.recurringId, { amount: c.to }); show(`„${c.description}“ kostet jetzt ${formatMoney(c.to)}`); }}>Betrag anpassen</button>
                  <button type="button" className="small-pill" onClick={() => dismiss(`preis:${c.recurringId}:${c.to}`)}>Passt so</button>
                </div>
              </div>
            );
          })}
          {hints.map((h) => (
            <div key={h.description} className="alert">
              <strong>Ist {h.description} ein Abo?</strong>
              <p className="note">Du hast schon {h.months} Mal {everyName(h.every)} {formatMoney(h.amount)} bezahlt{h.priceChange ? `, davor ${formatMoney(h.priceChange.from)}` : ''}.</p>
              <div className="row wrap">
                <button
                  type="button" className="small-pill"
                  onClick={() => {
                    mutate((d) => ({ ...d, recurring: [...d.recurring, { id: crypto.randomUUID(), type: 'Ausgabe', description: h.description, amount: h.amount, category: h.category === 'Sonstiges' ? 'Abos' : h.category, account: h.account, day: h.day, start: h.last, lastBooked: h.last, every: h.every }] }));
                    show(`„${h.description}“ als Abo gesichert`);
                  }}
                >
                  Ja, eintragen
                </button>
                <button type="button" className="small-pill" onClick={() => dismiss(h.description)}>Nein</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {out.length > 0 && <Panel title="Als Nächstes"><AboList list={out} onOpen={open} /></Panel>}
      {totals.byCategory.length > 1 && (
        <Panel title="Im Monat">
          <ul className="meters">{totals.byCategory.map((c) => <Meter key={c.category} name={c.category} text={formatMoney(c.amount)} share={c.amount / totals.byCategory[0].amount} />)}</ul>
        </Panel>
      )}
      {income.length > 0 && (
        <Panel title="Kommt herein" actions={<span className="value">{euro(Math.round(income.reduce((s, r) => s + perMonth(r), 0) * 100) / 100)} im Monat</span>}>
          <AboList list={income} onOpen={open} />
        </Panel>
      )}
      {stopped.length > 0 && (
        <details className="panel">
          <summary>Beendet oder pausiert <span className="value">{stopped.length}</span></summary>
          <AboList list={stopped} onOpen={open} />
        </details>
      )}
      {data.recurring.length === 0 && <Empty>Miete, Handyvertrag, Streaming, Fitnessstudio: alles, was von selbst abgeht.</Empty>}
      {sheet && <AboSheet initial={sheet.initial} id={sheet.id} onClose={() => setSheet(null)} />}
    </>
  );
}
