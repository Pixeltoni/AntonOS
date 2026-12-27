/**
 * WG-Modus einer geteilten Liste: Putzplan (reihum, Punkte) und Kasse (wer schuldet wem).
 * Logik in lib/wg.ts, Laden und Live-Abgleich in components/wg.tsx.
 */
import { useMemo, useState, type CSSProperties } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { onDate, listing, type Line } from '../lib/headline';
import { today } from '../lib/dates';
import { memberName, sharedError, type SharedMember } from '../lib/sharedlists';
import {
  CHORE_PRESETS, CHORE_RHYTHMS, balances, choreStatus, formatCents, nextUp, parseCents, pointsTable, rhythmLabel, settleUp, sortChores, type WgChore, type WgExpense,
} from '../lib/wg';
import { CheckCircle, CheckMark, Empty, Field, Meter, NameField, Panel, Stepper } from '../components/ui';
import { Sheet } from '../components/sheet';
import { usePressMenu } from '../components/pressmenu';
import { useToast } from '../components/toast';
import type { useWg } from '../components/wg';
import { askConfirm } from '../components/dialog';
import { Who } from './Shared';

type Wg = ReturnType<typeof useWg>;
interface Props { wg: Wg; members: SharedMember[]; me: string | null }

const displayName = (members: SharedMember[], id: string | null, me: string | null) => {
  const n = memberName(members, id, me);
  return n === 'Du' ? members.find((m) => m.user_id === me)?.name || 'Du' : n;
};
const points = (n: number) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;

/* ---------- Putzplan ---------- */

export function choresLine(wg: Wg, members: SharedMember[], me: string | null): Line {
  const day = today();
  const first = sortChores(wg.chores, day).filter((c) => c.last_done !== day)[0];
  if (!first) return wg.ready ? (wg.chores.length ? ['Alles geputzt.', 'Heute ist nichts mehr zu tun.'] : ['Noch kein Putzplan.', 'Daywerk verteilt die Aufgaben reihum.']) : ['Putzplan.', 'Lade …'];
  const st = choreStatus(first, day);
  const next = nextUp(first, members);
  if (st.inDays > 0) return ['Nichts fällig.', `„${first.title}“ ist ${st.label} wieder dran.`];
  return [`„${first.title}“ ist dran.`, next === me ? 'Du bist an der Reihe.' : `${displayName(members, next, me)} ist an der Reihe.`];
}

function ChoreSheet({ wg, onClose }: { wg: Wg; onClose: () => void }) {
  const { show } = useToast();
  const [title, setTitle] = useState('');
  const [every, setEvery] = useState(7);
  const [worth, setWorth] = useState(2);
  return (
    <Sheet
      title="Neue Aufgabe" onClose={onClose} submitLabel="Anlegen" submitDisabled={!title.trim()}
      onSubmit={() => {
        void wg.addChore(title.trim().slice(0, 80), every, worth).catch((e) => show(sharedError(e)));
        onClose();
      }}
    >
      <NameField label="Aufgabe" autoFocus value={title} placeholder="Bad putzen" onChange={setTitle} />
      <label>Wie oft<select value={every} onChange={(e) => setEvery(Number(e.target.value))}>{CHORE_RHYTHMS.map((r) => <option key={r.days} value={r.days}>{r.label}</option>)}</select></label>
      <Field title="Punkte" text="Je mehr Arbeit, desto mehr Punkte"><Stepper label="Punkte" value={worth} onStep={(d) => setWorth(Math.min(5, Math.max(1, worth + d)))} canDown={worth > 1} canUp={worth < 5} /></Field>
    </Sheet>
  );
}

function ChoreRow({ chore, wg, members, me }: Props & { chore: WgChore }) {
  const { show } = useToast();
  const menu = usePressMenu();
  const day = today();
  const st = choreStatus(chore, day);
  const next = nextUp(chore, members);
  const doneToday = chore.last_done === day;
  const run = (p: Promise<unknown>) => p.catch((e) => show(sharedError(e)));
  const complete = () => {
    if (doneToday) return;
    wg.doChore(chore).then(
      (entry) => show(`${points(entry.points)} für dich`, { label: 'Widerrufen', run: () => void run(wg.undoChore(entry)) }),
      (e) => show(sharedError(e)),
    );
  };
  const remove = async () => {
    if (await askConfirm({ title: `„${chore.title}“ aus dem Putzplan löschen?`, message: 'Gilt für alle in der WG.', action: 'Löschen', danger: true })) void run(wg.removeChore(chore));
  };
  return (
    <li
      className={doneToday ? 'done' : ''}
      {...menu.press(() => ({
        title: chore.title, hint: `${rhythmLabel(chore.every_days)}, ${points(chore.points)}`,
        entries: [
          ...(doneToday ? [] : [{ label: 'Erledigt', icon: <Check size={22} />, run: complete }]),
          { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: !doneToday, run: () => void remove() },
        ],
      }))}
    >
      <CheckCircle on={doneToday} onClick={complete} label={`${chore.title} erledigt`} />
      <span className="grow"><strong className="task-title">{chore.title}</strong><small>{rhythmLabel(chore.every_days)}, {doneToday ? `heute von ${memberName(members, chore.last_by, me) === 'Du' ? 'dir' : memberName(members, chore.last_by, me)}` : <span className={st.inDays < 0 ? 'late' : ''}>{st.label}</span>}</small></span>
      {next && !doneToday && <span className="value">{next === me ? 'du' : displayName(members, next, me)}</span>}
      {menu.element}
    </li>
  );
}

export function WgChores({ wg, members, me }: Props) {
  const { show } = useToast();
  const day = today();
  const [adding, setAdding] = useState(false);
  const chores = useMemo(() => sortChores(wg.chores, day), [wg.chores, day]);
  const table = useMemo(() => pointsTable(wg.done, members, `${day.slice(0, 7)}-01`), [wg.done, members, day]);
  const best = Math.max(1, ...table.map((r) => r.points));
  const left = CHORE_PRESETS.filter((p) => !chores.some((c) => c.title === p.title));

  return (
    <>
      {chores.length > 0 && <ul className="list" style={{ ['--inset']: '42px' } as CSSProperties}>{chores.map((c) => <ChoreRow key={c.id} chore={c} wg={wg} members={members} me={me} />)}</ul>}
      {wg.ready && <div className="row"><button type="button" onClick={() => setAdding(true)}>Aufgabe anlegen</button></div>}
      {wg.ready && chores.length === 0 && (
        <Panel title="Vorschläge">
          <ul className="list" style={{ ['--inset']: '42px' } as CSSProperties}>
            {left.map((p) => (
              <li key={p.title}>
                <button type="button" className="row-button" onClick={() => void wg.addChore(p.title, p.every_days, p.points).catch((e) => show(sharedError(e)))}>
                  <CheckMark plus /><span className="grow">{p.title}</span><span className="value">{rhythmLabel(p.every_days)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {chores.length > 0 && (
        <Panel title="Punkte im Monat">
          <ul className="meters">{table.map((r) => <Meter key={r.user_id} name={r.user_id === me ? 'Du' : displayName(members, r.user_id, me)} text={String(r.points)} share={r.points / best} />)}</ul>
          <p className="note">Reihum in der Reihenfolge, in der ihr beigetreten seid. Wer etwas erledigt, gibt es an die nächste Person weiter.</p>
        </Panel>
      )}
      {adding && <ChoreSheet wg={wg} onClose={() => setAdding(false)} />}
    </>
  );
}

/* ---------- Kasse ---------- */

export function cashLine(wg: Wg, members: SharedMember[], me: string | null): Line {
  const bal = balances(wg.expenses, members);
  const mine = bal.get(me ?? '') ?? 0;
  if (!wg.ready) return ['Kasse.', 'Lade …'];
  if (!mine) return ['Alles ausgeglichen.', wg.expenses.length ? undefined : 'Trag ein, was du für alle bezahlt hast.'];
  const others = settleUp(bal).filter((t) => t.from === me || t.to === me).map((t) => displayName(members, t.from === me ? t.to : t.from, me));
  return mine > 0 ? [`Du bekommst ${formatCents(mine)}.`, `Von ${listing(others)}.`] : [`Du schuldest ${formatCents(-mine)}.`, `Am einfachsten an ${listing(others)}.`];
}

function ExpenseSheet({ wg, members, me, onClose }: Props & { onClose: () => void }) {
  const { show } = useToast();
  const [title, setTitle] = useState('');
  const [sum, setSum] = useState('');
  const [paidBy, setPaidBy] = useState(me ?? members[0]?.user_id ?? '');
  const [split, setSplit] = useState(() => members.map((m) => m.user_id));
  const cents = parseCents(sum);
  const save = () => {
    if (!cents) return;
    wg.addExpense({ title: title.trim().slice(0, 80), amount_cents: cents, paid_by: paidBy, split, settle: false }).then(() => show(`${formatCents(cents)} eingetragen`), (e) => show(sharedError(e)));
    onClose();
  };
  return (
    <Sheet title="Für alle bezahlt" onClose={onClose} submitLabel="Eintragen" submitDisabled={!title.trim() || !cents || !split.length} onSubmit={save}>
      <label className="big-number" style={{ ['--ch']: Math.max(1, sum.length) } as CSSProperties}>
        <input autoFocus inputMode="decimal" placeholder="0" value={sum} onChange={(e) => setSum(e.target.value.replace(/[^\d,.]/g, ''))} aria-label="Betrag in Euro" /><span>€</span>
      </label>
      <label>Wofür<input value={title} placeholder="Klopapier" maxLength={80} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Bezahlt von<select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>{members.map((m) => <option key={m.user_id} value={m.user_id}>{m.user_id === me ? 'mir' : m.name || 'Ohne Namen'}</option>)}</select></label>
      <Field title="Für" text={cents && split.length > 1 ? `${formatCents(Math.ceil(cents / split.length))} pro Kopf` : undefined} wrap>
        <div className="chips" role="group" aria-label="Für wen">
          {members.map((m) => {
            const on = split.includes(m.user_id);
            return <button key={m.user_id} type="button" className={on ? 'selected' : ''} aria-pressed={on} onClick={() => setSplit(on ? split.filter((x) => x !== m.user_id) : [...split, m.user_id])}>{m.user_id === me ? 'mich' : m.name || 'Ohne Namen'}</button>;
          })}
        </div>
      </Field>
    </Sheet>
  );
}

function ExpenseRow({ expense: e, wg, members, me }: Props & { expense: WgExpense }) {
  const { show } = useToast();
  const menu = usePressMenu();
  const name = (id: string) => displayName(members, id, me);
  const title = e.settle ? `${name(e.paid_by)} an ${listing(e.split.map(name))}` : e.title;
  const text = `${onDate(e.spent_on, today())}, ${e.settle ? 'Ausgleich' : `${name(e.paid_by)} für ${e.split.length === members.length ? 'alle' : listing(e.split.map(name))}`}`;
  const remove = async () => {
    if (await askConfirm({ title: `„${e.title}“ über ${formatCents(e.amount_cents)} für alle löschen?`, action: 'Löschen', danger: true })) void wg.removeExpense(e).catch((x) => show(sharedError(x)));
  };
  return (
    <li {...menu.press(() => ({ title, hint: formatCents(e.amount_cents), detail: text, entries: [{ label: 'Löschen', icon: <Trash2 size={22} />, danger: true, run: () => void remove() }] }))}>
      <Who name={name(e.paid_by)} />
      <span className="grow"><strong>{title}</strong><small>{text.replace(/^./, (c) => c.toUpperCase())}</small></span>
      <span className="amount">{formatCents(e.amount_cents)}</span>
      {menu.element}
    </li>
  );
}

export function WgCash({ wg, members, me }: Props) {
  const { show } = useToast();
  const [adding, setAdding] = useState(false);
  const transfers = useMemo(() => settleUp(balances(wg.expenses, members)), [wg.expenses, members]);
  const name = (id: string) => displayName(members, id, me);
  const settle = async (from: string, to: string, cents: number) => {
    if (await askConfirm({ title: `${formatCents(cents)} von ${name(from)} an ${name(to)} als bezahlt eintragen?`, action: 'Eintragen' }))
      void wg.addExpense({ title: 'Ausgleich', amount_cents: cents, paid_by: from, split: [to], settle: true }).catch((e) => show(sharedError(e)));
  };
  return (
    <>
      <div className="row"><button type="button" className="primary" onClick={() => setAdding(true)}>Ausgabe eintragen</button></div>
      {transfers.length > 0 && (
        <Panel title="Zum Ausgleichen">
          <ul className="list">
            {transfers.map((t) => (
              <li key={`${t.from}-${t.to}`}>
                <span className="grow"><strong>{t.from === me ? 'Du' : name(t.from)} an {t.to === me ? 'dich' : name(t.to)}</strong><small>{formatCents(t.cents)}</small></span>
                {(t.from === me || t.to === me) && <button type="button" className="small-pill" onClick={() => void settle(t.from, t.to, t.cents)}>Bezahlt</button>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel title="Verlauf">
        {wg.expenses.length === 0 ? <Empty>{wg.ready ? 'Noch nichts eingetragen.' : 'Lade …'}</Empty> : (
          <ul className="list" style={{ ['--inset']: '44px' } as CSSProperties}>{wg.expenses.slice(0, 40).map((e) => <ExpenseRow key={e.id} expense={e} wg={wg} members={members} me={me} />)}</ul>
        )}
      </Panel>
      {adding && <ExpenseSheet wg={wg} members={members} me={me} onClose={() => setAdding(false)} />}
    </>
  );
}
