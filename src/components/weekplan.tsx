import { CalendarRange } from 'lucide-react';
import { useStore } from '../store';
import type { DateStr } from '../types';
import { addDays, daysBetween, today } from '../lib/dates';
import { formatMoney } from '../lib/life';
import { tap } from '../lib/haptics';
import { focusState, mondayOf, spentBetween, weekPrompt } from '../lib/weekplan';
import { CheckCircle, Meter, Row } from './ui';

/** Gibt es auf „Heute“ etwas zur Woche zu zeigen? */
export function hasWeekCard(plans: Parameters<typeof weekPrompt>[0], t: DateStr): boolean {
  const { current, plan } = weekPrompt(plans, t);
  return !!plan || !!current?.focus.length || !!current?.budget;
}

const euros = (n: number) => formatMoney(n).replace(/,00(?=\s*€)/, '');

/** Wochenbudget: was übrig ist, und ob das Geld schneller weggeht als die Tage */
export function WeekBudget({ budget, spent, monday, t }: { budget: number; spent: number; monday: DateStr; t: DateStr }) {
  const left = budget - spent;
  const share = Math.min(1, spent / budget);
  const pace = Math.min(7, Math.max(1, daysBetween(monday, t) + 1)) / 7;
  const over = left < 0;
  return (
    <ul className="meters">
      <Meter
        name="Wochenbudget" share={share} href="#/finanzen"
        text={over ? <span className="negative">{euros(-left)} drüber</span> : `noch ${euros(left)}${share > pace + 0.1 ? ', etwas schneller als geplant' : ''}`}
      />
    </ul>
  );
}

/** „Heute“: Wochenziele abhaken, das Wochenbudget im Blick – und am Wochenende der Anstoß zum Planen */
export function WeekCard() {
  const { data, update } = useStore();
  const t = today();
  const { current, plan } = weekPrompt(data.weekPlans, t);
  const toggle = (id: string) => {
    if (!current) return;
    tap();
    update('weekPlans', current.id, { focus: current.focus.map((f) => (f.id === id ? { ...f, done: !f.done } : f)) });
  };
  const spent = current?.budget ? spentBetween(data.transactions, current.week, addDays(current.week, 6)) : 0;
  return (
    <>
      <ul className="list" style={{ ['--inset' as string]: '42px' }}>
        {current?.focus.map((f) => {
          const s = focusState(f, data, current.week);
          return (
            <li key={f.id} className={s.done ? 'done' : ''}>
              {/* Gemessene Ziele haken sich selbst ab */}
              <CheckCircle on={s.done} label={`„${f.text}“ ${s.done ? 'wieder offen' : 'geschafft'}`} onClick={() => (f.done || !s.done) && toggle(f.id)} />
              <span className="grow"><strong className="task-title">{f.text}</strong>{s.text && <small>{s.text}</small>}</span>
            </li>
          );
        })}
        {plan && <Row icon={<CalendarRange size={22} strokeWidth={1.7} />} title={plan === mondayOf(t) ? 'Diese Woche planen' : 'Nächste Woche planen'} value="fünf Minuten" dot href="#/wochenplan" />}
      </ul>
      {current?.budget ? <WeekBudget budget={current.budget} spent={spent} monday={current.week} t={t} /> : null}
    </>
  );
}
