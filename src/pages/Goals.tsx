import { useState } from 'react';
import { useStore } from '../store';
import type { Goal, GoalArea, WidgetVariant } from '../types';
import { formatDate, relativeLabel, today } from '../lib/dates';
import { goalProgress } from '../lib/goals';
import { amount, inline, type Line } from '../lib/headline';
import { Cover, ImageInput } from '../components/widgets';
import { Empty, Meter, NameField, PageHeader, Panel, Regler } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { GoalResults } from '../components/goals';
import { useDelete } from '../components/undo';

const AREAS: GoalArea[] = ['Studium', 'Karriere', 'Gesundheit', 'Persönlich', 'Finanzen'];

/** Bild-Mosaik aller Ziele, wie ein Vision Board an der Wand */
export function VisionBoard({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const { data } = useStore();
  const t = today();
  if (data.goals.length === 0) return <Empty>Noch keine Ziele. <a href="#/ziele">Leg eins an.</a></Empty>;
  const goals = variant === 'kompakt' ? data.goals.slice(0, 4) : data.goals;
  if (!goals.some((g) => g.image)) return <ul className="meters">{goals.map((g) => <GoalMeter key={g.id} goal={g} href="#/ziele" />)}</ul>;
  return (
    <div className="gallery">
      {goals.map((g) => (
        <a key={g.id} href="#/ziele">
          <Cover src={g.image} emoji="🎯" />
          <strong>{g.title}</strong>
          <small>{variant === 'detail' && g.why ? g.why : `${goalProgress(g, data, t)} %`}</small>
        </a>
      ))}
    </div>
  );
}

function GoalMeter({ goal, href, onClick }: { goal: Goal; href?: string; onClick?: () => void }) {
  const { data } = useStore();
  const progress = goalProgress(goal, data, today());
  return <Meter name={goal.title} text={progress >= 100 ? 'Geschafft' : `${progress} %`} share={progress / 100} href={href} onClick={onClick} />;
}

export function Goals() {
  const { data } = useStore();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const t = today();
  const goal = data.goals.find((g) => g.id === open);
  const running = data.goals.filter((g) => goalProgress(g, data, t) < 100);
  const best = [...running].sort((a, b) => goalProgress(b, data, t) - goalProgress(a, data, t))[0];
  const line: Line = !data.goals.length ? ['Wofür machst du das alles?', 'Was willst du dieses Semester erreichen?']
    : !running.length ? ['Alles erreicht.', 'Zeit für ein neues Ziel.']
    : [`${amount(running.length, 'Ziel', 'Ziele', '')}.`, running.length > 1 && goalProgress(best, data, t) > 0 ? `Am weitesten bist du bei ${inline(best.title)}.` : undefined];

  return (
    <>
      <PageHeader title="Ziele" headline={line} actions={<AddButton label="Neues Ziel" onClick={() => setAdding(true)} />} />
      {data.goals.length === 0 && <div className="row"><button type="button" onClick={() => setAdding(true)}>Ziel anlegen</button></div>}
      {AREAS.map((area) => {
        const goals = data.goals.filter((g) => g.area === area);
        return goals.length > 0 && (
          <Panel key={area} title={area}>
            {goals.map((g) => (
              <article key={g.id} className="goal">
                {g.image && <button type="button" className="goal-cover" onClick={() => setOpen(g.id)} aria-label={`${g.title} bearbeiten`}><Cover src={g.image} className="banner" /></button>}
                <ul className="meters"><GoalMeter goal={g} onClick={() => setOpen(g.id)} /></ul>
                {(g.why || g.deadline) && <p className="note">{[g.why, g.deadline && `Bis ${formatDate(g.deadline)}, ${relativeLabel(g.deadline, t)}.`].filter(Boolean).map((x) => String(x).replace(/([^.!?])$/, '$1.')).join(' ')}</p>}
                <GoalResults goal={g} />
              </article>
            ))}
          </Panel>
        );
      })}
      {adding && <NewGoal onClose={() => setAdding(false)} />}
      {goal && <GoalSheet goal={goal} onClose={() => setOpen(null)} />}
    </>
  );
}

function NewGoal({ onClose }: { onClose: () => void }) {
  const { add } = useStore();
  const [g, setG] = useState({ title: '', area: 'Studium' as GoalArea, why: '', deadline: '', image: '' });
  const set = (patch: Partial<typeof g>) => setG((x) => ({ ...x, ...patch }));
  return (
    <Sheet
      title="Neues Ziel" onClose={onClose} submitDisabled={!g.title.trim()}
      onSubmit={() => {
        add('goals', { title: g.title.trim(), area: g.area, why: g.why.trim(), deadline: g.deadline || null, progress: 0, image: g.image });
        onClose();
      }}
    >
      <NameField label="Ziel" autoFocus value={g.title} placeholder="Analysis mit 2,0" onChange={(title) => set({ title })} />
      <Fields {...g} onChange={set} />
    </Sheet>
  );
}

function Fields({ area, why, deadline, image, onChange }: { area: GoalArea; why: string; deadline: string; image: string; onChange: (patch: { area?: GoalArea; why?: string; deadline?: string; image?: string }) => void }) {
  return (
    <>
      <label>Bereich<select value={area} onChange={(e) => onChange({ area: e.target.value as GoalArea })}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></label>
      <label>Bis wann<input type="date" value={deadline} onChange={(e) => onChange({ deadline: e.target.value })} /></label>
      <label>Warum ist dir das wichtig?<textarea rows={2} value={why} onChange={(e) => onChange({ why: e.target.value })} /></label>
      <ImageInput value={image} onChange={(v) => onChange({ image: v })} label="Bild, das dich daran erinnert" />
    </>
  );
}

function GoalSheet({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const { update } = useStore();
  const del = useDelete();
  const set = (patch: Partial<Goal>) => update('goals', goal.id, patch);
  return (
    <Sheet title="Ziel" onClose={onClose}>
      <NameField label="Ziel" value={goal.title} onChange={(title) => title && set({ title })} />
      {!goal.results?.length && (
        <div className="field wrap">
          <div className="row between"><strong>Fortschritt</strong><b>{goal.progress} %</b></div>
          <Regler label={`Fortschritt ${goal.title}`} min={0} max={100} step={5} value={goal.progress} onChange={(progress) => set({ progress })} />
        </div>
      )}
      <GoalResults goal={goal} edit />
      <Fields area={goal.area} why={goal.why} deadline={goal.deadline ?? ''} image={goal.image ?? ''} onChange={(p) => set({ ...p, ...(p.deadline !== undefined ? { deadline: p.deadline || null } : {}) } as Partial<Goal>)} />
      <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('goals', goal.id, `Ziel „${goal.title}“`); }}>Ziel löschen</button>
    </Sheet>
  );
}
