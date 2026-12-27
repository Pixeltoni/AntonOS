import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, Pencil, Play, Trash2 } from 'lucide-react';
import { newId, useStore } from '../store';
import type { ID, Routine, RoutineStep } from '../types';
import { addDays, longDate, today } from '../lib/dates';
import { amount, listing, word, type Line } from '../lib/headline';
import { fromTemplate, matchHabit, moveStep, parseStep, ranToday, ROUTINE_COLORS, ROUTINE_TEMPLATES, routineMinutes, routineStreak, type RoutineTemplate } from '../lib/routines';
import { tap } from '../lib/haptics';
import { AddButton, Sheet } from '../components/sheet';
import { AddRow, CheckMark, Choice, Field, NameField, PageHeader, Panel, Stepper } from '../components/ui';
import { IconPicker } from '../components/iconpicker';
import { Sym } from '../components/icons';
import { usePressMenu } from '../components/pressmenu';
import { useRoutine } from '../components/routine';
import { useToast } from '../components/toast';
import { useDelete } from '../components/undo';

const minutesLabel = (m: number) => `${m.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Min.`;
const steps = (n: number) => (n === 1 ? 'ein Schritt' : `${word(n).toLowerCase()} Schritte`);
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** Routine in der Liste: antippen bearbeitet, „Los“ startet; darunter die letzten sieben Tage als Punkte */
function RoutineRow({ routine, onEdit }: { routine: Routine; onEdit: () => void }) {
  const { run, start } = useRoutine();
  const del = useDelete();
  const menu = usePressMenu();
  const t = today();
  const here = run?.routineId === routine.id ? run : null;
  const streak = routineStreak(routine, t);
  const runs = routine.runs ?? [];
  const text = here
    ? `Schritt ${here.index + 1} von ${routine.steps.length}`
    : cap([steps(routine.steps.length), routineMinutes(routine) > 0 && minutesLabel(routineMinutes(routine)), streak > 1 && `${streak} Tage in Folge`].filter(Boolean).join(', '));
  return (
    <li
      {...menu.press(() => ({
        title: routine.name, hint: text, detail: routine.steps.map((s) => s.title).join(', '),
        entries: [
          { label: here ? 'Weiter' : 'Starten', icon: <Play size={22} />, run: () => start(routine.id) },
          { label: 'Bearbeiten', icon: <Pencil size={22} />, run: onEdit },
          { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('routines', routine.id, `„${routine.name}“`) },
        ],
      }))}
    >
      <button type="button" className="row-button" onClick={onEdit}>
        <span className="row-icon"><Sym emoji={routine.icon} size={22} /></span>
        <span className="grow">
          <strong>{routine.name}</strong>
          <small>{text}</small>
          <span className="dots7" role="img" aria-label={`${runs.filter((r) => r.date > addDays(t, -7)).length} von sieben Tagen gemacht`}>
            {Array.from({ length: 7 }, (_, i) => addDays(t, i - 6)).map((d) => <i key={d} className={runs.some((r) => r.date === d) ? 'on' : ''} title={longDate(d)} />)}
          </span>
        </span>
      </button>
      <button type="button" className="small-pill" onClick={() => start(routine.id)} disabled={!routine.steps.length} aria-label={`${routine.name} ${here ? 'öffnen' : 'starten'}`}>{here ? 'Weiter' : 'Los'}</button>
      {menu.element}
    </li>
  );
}

function Templates({ templates, onPick }: { templates: RoutineTemplate[]; onPick(t: RoutineTemplate): void }) {
  return (
    <ul className="list" style={{ ['--inset']: '42px' } as CSSProperties}>
      {templates.map((tpl) => (
        <li key={tpl.name}>
          <button type="button" className="row-button" onClick={() => onPick(tpl)}>
            <CheckMark plus />
            <span className="grow"><strong>{tpl.name}</strong><small>{listing(tpl.steps.map((s) => s.title), 3)}</small></span>
            <span className="value">{minutesLabel(routineMinutes(tpl))}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const ICONS = ['🌅', '🌙', '📚', '🧘', '🏃', '🛁', '🧹', '💪', '☕️', '✨'];
const STEP_ICONS = ['💧', '🧘', '🚿', '🗓️', '🪥', '📖', '🧹', '☕️', '🏃', '💊', '📝', '🧠'];

function RoutineSheet({ routine, onClose }: { routine?: Routine; onClose: () => void }) {
  const { data, add, update } = useStore();
  const del = useDelete();
  const menu = usePressMenu();
  const [r, setR] = useState<Omit<Routine, 'id' | 'runs'>>(() => ({
    name: routine?.name ?? '', icon: routine?.icon ?? '✨', color: routine?.color ?? ROUTINE_COLORS[data.routines.length % ROUTINE_COLORS.length],
    when: routine?.when ?? null, steps: routine?.steps ?? [], alarmId: routine?.alarmId ?? null, placeId: routine?.placeId ?? null,
  }));
  const set = (patch: Partial<typeof r>) => setR((x) => ({ ...x, ...patch }));
  const [text, setText] = useState('');
  const [open, setOpen] = useState<ID | null>(null);
  const step = r.steps.find((s) => s.id === open);
  const change = (id: ID, patch: Partial<RoutineStep>) => set({ steps: r.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const move = (id: ID, by: -1 | 1) => setR((x) => ({ ...x, steps: moveStep(x.steps, id, by) }));
  const drop = (id: ID) => setR((x) => ({ ...x, steps: x.steps.filter((s) => s.id !== id) }));
  const total = routineMinutes(r);
  const places = data.settings.places ?? [];
  const addStep = () => {
    const parsed = parseStep(text);
    if (!parsed.title) return;
    set({ steps: [...r.steps, { ...parsed, id: newId(), icon: '•', habitId: matchHabit(parsed.title, data.habits) }] });
    setText('');
  };

  return (
    <Sheet
      title={routine ? 'Routine' : 'Neue Routine'} onClose={onClose} submitLabel={routine ? 'Sichern' : 'Anlegen'} submitDisabled={!r.name.trim() || !r.steps.length}
      onSubmit={() => {
        const clean = { ...r, name: r.name.trim(), icon: r.icon || '✨' };
        if (routine) update('routines', routine.id, clean);
        else add('routines', { ...clean, runs: [] });
        onClose();
      }}
    >
      <NameField label="Name" autoFocus={!routine} placeholder="Morgenroutine" value={r.name} onChange={(name) => set({ name })} />
      {r.steps.length > 0 && (
        <ul className="list" style={{ ['--inset']: '38px' } as CSSProperties}>
          {r.steps.map((s, i) => {
            const habit = data.habits.find((h) => h.id === s.habitId);
            return (
              <li
                key={s.id}
                {...menu.press(() => ({
                  title: s.title, hint: s.minutes > 0 ? minutesLabel(s.minutes) : 'Ohne Uhr',
                  entries: [
                    { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setOpen(s.id) },
                    ...(i > 0 ? [{ label: 'Nach oben', icon: <ArrowUp size={22} />, run: () => move(s.id, -1) }] : []),
                    ...(i < r.steps.length - 1 ? [{ label: 'Nach unten', icon: <ArrowDown size={22} />, run: () => move(s.id, 1) }] : []),
                    { label: 'Entfernen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => drop(s.id) },
                  ],
                }))}
              >
                <button type="button" className="row-button" onClick={() => setOpen(s.id)}>
                  <span className="row-icon">{s.icon && s.icon !== '•' ? <Sym emoji={s.icon} size={21} /> : <span className="quiet-num">{i + 1}</span>}</span>
                  <span className="grow"><strong>{s.title}</strong>{habit && <small>hakt „{habit.name}“ ab</small>}</span>
                  <span className="value">{s.minutes > 0 ? minutesLabel(s.minutes) : 'ohne Uhr'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <AddRow value={text} onChange={setText} onAdd={addStep} placeholder={r.steps.length ? 'Nächster Schritt' : 'Erster Schritt, z. B. Duschen 10'} label="Schritt hinzufügen" hint={text.trim() ? `${parseStep(text).title}, ${minutesLabel(parseStep(text).minutes)}` : undefined} />
      {r.steps.length > 1 && <p className="note">Zusammen {minutesLabel(total)} Halte einen Schritt, um ihn zu verschieben.</p>}

      <Field title="Symbol" wrap><IconPicker value={r.icon} options={ICONS} onChange={(icon) => set({ icon })} /></Field>
      <Field title="Auf „Heute“ anbieten" wrap>
        <div className="grow"><Choice label="Auf „Heute“ anbieten" value={r.when ?? 'nie'} options={[['nie', 'Nie'], ['morgen', 'Morgens'], ['tag', 'Tags'], ['abend', 'Abends']]} onChange={(w) => set({ when: w === 'nie' ? null : (w as Routine['when']) })} /></div>
      </Field>
      {data.alarms.length > 0 && (
        <label>Nach dem Wecker
          <select value={r.alarmId ?? ''} onChange={(e) => set({ alarmId: e.target.value || null })}>
            <option value="">Nein</option>
            {data.alarms.map((a) => <option key={a.id} value={a.id}>{a.time}{a.label ? `, ${a.label}` : ''}{a.days.length ? '' : ', einmalig'}</option>)}
          </select>
        </label>
      )}
      {places.length > 0 && (
        <label>Beim Ankommen fragen
          <select value={r.placeId ?? ''} onChange={(e) => set({ placeId: e.target.value || null })}>
            <option value="">Nein</option>
            {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <small>Nur in der iPhone-App: Eine Mitteilung fragt nach, ein Tipp startet die Routine.</small>
        </label>
      )}
      {routine && <button type="button" className="row-button ruled danger" onClick={() => { del('routines', routine.id, `„${routine.name}“`); onClose(); }}>Routine löschen</button>}
      {step && <StepSheet step={step} onChange={(p) => change(step.id, p)} onRemove={() => { setOpen(null); drop(step.id); }} onClose={() => setOpen(null)} />}
      {menu.element}
    </Sheet>
  );
}

function StepSheet({ step, onChange, onRemove, onClose }: { step: RoutineStep; onChange: (patch: Partial<RoutineStep>) => void; onRemove: () => void; onClose: () => void }) {
  const { data } = useStore();
  const by = (dir: -1 | 1) => onChange({ minutes: Math.max(0, Math.min(240, step.minutes + dir * (step.minutes + dir * 0.5 < 5 && step.minutes % 1 ? 0.5 : 1))) });
  return (
    <Sheet title="Schritt" onClose={onClose}>
      <NameField label="Schritt" value={step.title} onChange={(title) => onChange({ title })} />
      <Field title="Dauer" text={step.minutes > 0 ? undefined : 'Ohne Uhr, du hakst den Schritt selbst ab'}><Stepper label="Dauer in Minuten" value={minutesLabel(step.minutes)} onStep={by} canDown={step.minutes > 0} /></Field>
      <Field title="Symbol" wrap><IconPicker value={step.icon === '•' ? '' : step.icon} options={STEP_ICONS} onChange={(icon) => onChange({ icon })} /></Field>
      {data.habits.length > 0 && (
        <label>Gewohnheit abhaken
          <select value={step.habitId ?? ''} onChange={(e) => onChange({ habitId: e.target.value || null })}>
            <option value="">Keine</option>
            {data.habits.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        </label>
      )}
      <button type="button" className="row-button ruled danger" onClick={onRemove}>Schritt entfernen</button>
    </Sheet>
  );
}

export function Routines({ start }: { start: ID | null }) {
  const { data, add } = useStore();
  const routine = useRoutine();
  const { show } = useToast();
  const [editing, setEditing] = useState<ID | 'neu' | null>(null);
  const edited = editing && editing !== 'neu' ? data.routines.find((r) => r.id === editing) : undefined;
  const t = today();

  // Start über einen Link (Mitteilung beim Ankommen, Kurzbefehl): einmal starten, dann die normale Adresse
  useEffect(() => {
    if (!start) return;
    if (data.routines.some((r) => r.id === start)) routine.start(start);
    location.replace('#/routinen');
  }, [start]); // nur beim Öffnen des Links

  const pick = (tpl: RoutineTemplate) => {
    tap();
    const id = add('routines', fromTemplate(tpl, data.habits, newId));
    show(`„${tpl.name}“ angelegt`, { label: 'Anpassen', run: () => setEditing(id) });
  };
  const templates = ROUTINE_TEMPLATES.filter((tpl) => !data.routines.some((r) => r.name === tpl.name));
  const running = data.routines.find((r) => r.id === routine.run?.routineId);
  const done = data.routines.filter((r) => ranToday(r, t));
  const line: Line = !data.routines.length ? ['Noch keine Routine.', 'Schritt für Schritt durch Morgen, Abend und Lernen.']
    : running ? [`${running.name} läuft.`, `Schritt ${routine.run!.index + 1} von ${running.steps.length}.`]
    : [`${amount(data.routines.length, 'Routine', 'Routinen')}.`, done.length ? `Heute geschafft: ${listing(done.map((r) => r.name))}.` : 'Heute war noch keine dran.'];

  return (
    <>
      <PageHeader title="Routinen" headline={line} actions={<AddButton label="Neue Routine" onClick={() => setEditing('neu')} />} />
      {data.routines.length > 0 && <ul className="list" style={{ ['--inset']: '38px' } as CSSProperties}>{data.routines.map((r) => <RoutineRow key={r.id} routine={r} onEdit={() => setEditing(r.id)} />)}</ul>}
      {templates.length > 0 && (
        <Panel title="Vorlagen">
          <Templates templates={templates} onPick={pick} />
          {!data.routines.length && <p className="note">Ein großer Ring zählt jeden Schritt herunter, Ton und Vibration melden den nächsten. Passende Gewohnheiten haken sich von selbst ab.</p>}
        </Panel>
      )}
      {editing === 'neu' && <RoutineSheet onClose={() => setEditing(null)} />}
      {edited && <RoutineSheet key={edited.id} routine={edited} onClose={() => setEditing(null)} />}
    </>
  );
}
