/**
 * WG-Modus einer geteilten Liste: Putzplan (reihum, Punkte) und Kasse (wer schuldet wem).
 * Logik in lib/wg.ts, Laden und Live-Abgleich in components/wg.tsx.
 */
import { useMemo, useState } from 'react';
import { HandCoins, Plus, Sparkles, Trophy, X } from 'lucide-react';
import { formatDate, today } from '../lib/dates';
import { memberName, sharedError, type SharedMember } from '../lib/sharedlists';
import {
  CHORE_PRESETS, CHORE_RHYTHMS, balances, choreStatus, formatCents, nextUp, parseCents, pointsTable, rhythmLabel, settleUp, sortChores, type WgChore,
} from '../lib/wg';
import { CheckCircle, Empty, Panel } from '../components/ui';
import { useToast } from '../components/toast';
import type { useWg } from '../components/wg';
import { Avatar } from './Shared';
import { askConfirm } from '../components/dialog';

type Wg = ReturnType<typeof useWg>;

const displayName = (members: SharedMember[], id: string | null, me: string | null) => {
  const n = memberName(members, id, me);
  return n === 'Du' ? members.find((m) => m.user_id === me)?.name || 'Du' : n;
};

/* ---------- Putzplan ---------- */

/** `side`: nur die Tafel für die rechte Spalte */
export function WgChores({ wg, members, me, side }: { wg: Wg; members: SharedMember[]; me: string | null; side?: boolean }) {
  const { show } = useToast();
  const day = today();
  const [title, setTitle] = useState('');
  const [every, setEvery] = useState(7);
  const [points, setPoints] = useState(2);
  const chores = useMemo(() => sortChores(wg.chores, day), [wg.chores, day]);
  const month = `${day.slice(0, 7)}-01`;
  const table = useMemo(() => pointsTable(wg.done, members, month), [wg.done, members, month]);
  const best = Math.max(1, ...table.map((r) => r.points));
  const run = (p: Promise<unknown>) => p.catch((e) => show(sharedError(e)));

  const complete = (c: WgChore) => {
    wg.doChore(c).then(
      (entry) => show(`„${c.title}“ erledigt · +${entry.points} ${entry.points === 1 ? 'Punkt' : 'Punkte'}`, { label: 'Widerrufen', run: () => void run(wg.undoChore(entry)) }),
      (e) => show(sharedError(e)),
    );
  };
  const add = (t: string, e: number, p: number) => {
    if (!t.trim()) return;
    void run(wg.addChore(t, e, p));
  };

  if (side) return (
    <>
      <Panel icon={Trophy} title="Punkte diesen Monat">
        <ul className="list dense wg-table">
          {table.map((r, i) => (
            <li key={r.user_id} className="row">
              <span className="wg-rank">{i + 1}</span>
              <Avatar name={displayName(members, r.user_id, me)} userId={r.user_id} small />
              <span className="grow col">
                <span>{displayName(members, r.user_id, me)}{r.user_id === me && <span className="muted small"> (du)</span>}</span>
                <span className="wg-bar"><i style={{ width: `${(r.points / best) * 100}%` }} /></span>
              </span>
              <strong>{r.points}</strong>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
  return (
    <>
      <section className="panel sl-main">
        <form
          className="wg-add"
          onSubmit={(e) => {
            e.preventDefault();
            add(title, every, points);
            setTitle('');
          }}
        >
          <input className="grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Aufgabe, z. B. „Bad putzen“" maxLength={80} aria-label="Neue Aufgabe" />
          <select value={every} onChange={(e) => setEvery(Number(e.target.value))} aria-label="Wie oft">
            {CHORE_RHYTHMS.map((r) => <option key={r.days} value={r.days}>{r.label}</option>)}
          </select>
          <select value={points} onChange={(e) => setPoints(Number(e.target.value))} aria-label="Punkte">
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'Punkt' : 'Punkte'}</option>)}
          </select>
          <button type="submit" className="primary" disabled={!title.trim()}><Plus size={15} /> Dazu</button>
        </form>
        {chores.length === 0 ? (
          <>
            <Empty>{wg.ready ? 'Noch kein Putzplan. Lege Aufgaben an – Daywerk verteilt sie reihum.' : 'Lade Putzplan …'}</Empty>
            {wg.ready && (
              <div className="wg-presets">
                {CHORE_PRESETS.map((p) => (
                  <button key={p.title} type="button" className="small" onClick={() => add(p.title, p.every_days, p.points)}>
                    <Plus size={13} /> {p.title}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <ul className="sl-list">
            {chores.map((c) => {
              const st = choreStatus(c, day);
              const next = nextUp(c, members);
              const doneToday = c.last_done === day;
              return (
                <li key={c.id} className={`sl-row wg-chore ${st.inDays < 0 ? 'late' : st.inDays === 0 ? 'due' : ''}`}>
                  <CheckCircle on={doneToday} onClick={() => !doneToday && complete(c)} label={`${c.title} erledigt`} />
                  <span className="grow col">
                    <strong>{c.title}</strong>
                    <span className="muted small">
                      {rhythmLabel(c.every_days)} · {doneToday ? `heute von ${memberName(members, c.last_by, me)}` : <span className="wg-when">{st.label}</span>}
                    </span>
                  </span>
                  {next && !doneToday && (
                    <span className="wg-next" title={`Als Nächstes dran: ${displayName(members, next, me)}`}>
                      <Avatar name={displayName(members, next, me)} userId={next} small />
                      <span className="small">{next === me ? 'du' : displayName(members, next, me)}</span>
                    </span>
                  )}
                  <span className="wg-points">{c.points} P</span>
                  <button type="button" className="icon sl-delete" aria-label={`${c.title} löschen`} onClick={() => void askConfirm({ title: `„${c.title}“ aus dem Putzplan löschen?`, message: 'Gilt für alle in der WG.', action: 'Löschen', danger: true }).then((ok) => ok && run(wg.removeChore(c)))}>
                    <X size={15} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="muted small">Reihum in der Reihenfolge, in der ihr beigetreten seid – wer etwas erledigt, gibt es an die nächste Person weiter.</p>
      </section>
    </>
  );
}

/* ---------- Kasse ---------- */

/** `side`: nur die Tafel für die rechte Spalte */
export function WgCash({ wg, members, me, side }: { wg: Wg; members: SharedMember[]; me: string | null; side?: boolean }) {
  const { show } = useToast();
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState(me ?? '');
  const [split, setSplit] = useState<string[] | null>(null);
  const everyone = members.map((m) => m.user_id);
  const chosen = split ?? everyone;
  const bal = useMemo(() => balances(wg.expenses, members), [wg.expenses, members]);
  const transfers = useMemo(() => settleUp(bal), [bal]);
  const mine = bal.get(me ?? '') ?? 0;
  const cents = parseCents(amount);
  const run = (p: Promise<unknown>) => p.catch((e) => show(sharedError(e)));
  const name = (id: string) => displayName(members, id, me);

  const add = () => {
    if (!title.trim() || !cents || !chosen.length) return;
    const payer = members.some((m) => m.user_id === paidBy) ? paidBy : me;
    if (!payer) return;
    void run(wg.addExpense({ title: title.trim().slice(0, 80), amount_cents: cents, paid_by: payer, split: chosen, settle: false }).then(() => {
      setTitle('');
      setAmount('');
      setSplit(null);
      show(`${formatCents(cents)} eingetragen`);
    }));
  };

  if (side) return (
    <>
      <Panel icon={HandCoins} title="Wer schuldet wem">
        {transfers.length === 0 ? (
          <p className="muted small"><Sparkles size={14} /> Alles ausgeglichen.</p>
        ) : (
          <ul className="list dense">
            {transfers.map((t) => (
              <li key={`${t.from}-${t.to}`} className="row wg-transfer">
                <span className="grow">
                  <strong>{t.from === me ? 'Du' : name(t.from)}</strong> → <strong>{t.to === me ? 'dir' : name(t.to)}</strong>
                </span>
                <strong>{formatCents(t.cents)}</strong>
                {(t.from === me || t.to === me) && (
                  <button
                    type="button"
                    className="small"
                    onClick={() =>
                      void askConfirm({ title: `${formatCents(t.cents)} von ${name(t.from)} an ${name(t.to)} als bezahlt eintragen?`, action: 'Eintragen' })
                        .then((ok) => ok && run(wg.addExpense({ title: 'Ausgleich', amount_cents: t.cents, paid_by: t.from, split: [t.to], settle: true })))
                    }
                  >
                    Bezahlt
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="muted small">So wenige Überweisungen wie möglich. „Bezahlt“ trägt den Ausgleich für alle ein.</p>
      </Panel>
    </>
  );
  return (
    <>
      <section className="panel sl-main">
        <div className={`wg-balance ${mine > 0 ? 'plus' : mine < 0 ? 'minus' : ''}`}>
          <span className="muted small">Dein Stand</span>
          <strong>{mine === 0 ? 'Alles ausgeglichen' : mine > 0 ? `Du bekommst ${formatCents(mine)}` : `Du schuldest ${formatCents(-mine)}`}</strong>
        </div>
        <form
          className="wg-expense"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <div className="row">
            <input className="grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Wofür, z. B. „Klopapier“" maxLength={80} aria-label="Wofür" />
            <input className="narrow" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00 €" aria-label="Betrag" />
          </div>
          <div className="row wrap">
            <label className="row">
              <span className="muted small">Bezahlt von</span>
              <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
                {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.user_id === me ? 'mir' : m.name || 'Ohne Namen'}</option>)}
              </select>
            </label>
          </div>
          <div className="wg-split" role="group" aria-label="Für wen">
            <span className="muted small">Für</span>
            {members.map((m) => {
              const on = chosen.includes(m.user_id);
              return (
                <button
                  key={m.user_id}
                  type="button"
                  className={`wg-chip ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  onClick={() => setSplit(on ? chosen.filter((x) => x !== m.user_id) : [...chosen, m.user_id])}
                >
                  {m.user_id === me ? 'mich' : m.name || 'Ohne Namen'}
                </button>
              );
            })}
          </div>
          <button type="submit" className="primary" disabled={!title.trim() || !cents || !chosen.length}>
            <Plus size={15} /> Eintragen{cents && chosen.length > 1 ? ` · ${formatCents(Math.ceil(cents / chosen.length))} pro Kopf` : ''}
          </button>
        </form>
        <h3 className="wg-h">Verlauf</h3>
        {wg.expenses.length === 0 ? (
          <Empty>{wg.ready ? 'Noch nichts eingetragen.' : 'Lade Kasse …'}</Empty>
        ) : (
          <ul className="sl-list">
            {wg.expenses.slice(0, 40).map((e) => (
              <li key={e.id} className={`sl-row wg-exp ${e.settle ? 'settle' : ''}`}>
                <Avatar name={name(e.paid_by)} userId={e.paid_by} small />
                <span className="grow col">
                  <span>{e.settle ? `${name(e.paid_by)} → ${e.split.map(name).join(', ')}` : e.title}</span>
                  <span className="muted small">
                    {formatDate(e.spent_on)} · {e.settle ? 'Ausgleich' : `${name(e.paid_by)} hat bezahlt${e.split.length === members.length ? ' · für alle' : ` · für ${e.split.map(name).join(', ')}`}`}
                  </span>
                </span>
                <strong>{formatCents(e.amount_cents)}</strong>
                <button type="button" className="icon sl-delete" aria-label={`${e.title} löschen`} onClick={() => void askConfirm({ title: `„${e.title}“ (${formatCents(e.amount_cents)}) für alle löschen?`, action: 'Löschen', danger: true }).then((ok) => ok && run(wg.removeExpense(e)))}>
                  <X size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
