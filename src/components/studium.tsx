import { useState, type CSSProperties } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { Admission, Course, ExerciseSheet, ID } from '../types';
import { courseGoalText, degreeGoalText, formatGrade, TARGET_STEPS, type GoalText } from '../lib/grades';
import { admissionState, defaultAdmission, describeAdmission, nextSheetNumber } from '../lib/sheets';
import { addDays, dayMonth, relativeLabel, today } from '../lib/dates';
import { formatNumber, parseNumber } from '../lib/training';
import { without } from '../lib/undo';
import { Choice, Panel, Row } from './ui';
import { AddButton, Sheet } from './sheet';
import { usePressMenu } from './pressmenu';
import { useUndoable } from './undo';

/** Auswahl eines Notenziels (1,0 bis 4,0) */
function TargetSelect({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  return (
    <label>{label}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">keins</option>
        {TARGET_STEPS.map((s) => <option key={s} value={s}>{formatGrade(s, 1)}</option>)}
      </select>
    </label>
  );
}

const Say = ({ goal }: { goal: GoalText | null }) => goal && (goal.warn ? <p className="alert">{goal.text}</p> : <p className="note">{goal.text}</p>);

/** Notenziel eines Kurses: Auswahl und was dafür noch nötig ist */
export function CourseGoal({ course }: { course: Course }) {
  const { data, update } = useStore();
  return (
    <div className="fields">
      <TargetSelect label="Notenziel" value={course.target ?? null} onChange={(target) => update('courses', course.id, { target })} />
      <Say goal={courseGoalText(course, data.grades)} />
    </div>
  );
}

/** Notenziel fürs ganze Studium: nötiger Schnitt in den restlichen ECTS */
export function DegreeGoal() {
  const { data, updateSettings } = useStore();
  const degree = { ects: 180, target: null, ...(data.settings.degree ?? {}) };
  const [ects, setEcts] = useState(String(degree.ects));
  const save = (patch: Partial<typeof degree>) => updateSettings({ degree: { ...degree, ...patch } });
  return (
    <Panel title="Ziel fürs Studium">
      <div className="fields">
        <TargetSelect label="Wunsch-Schnitt" value={degree.target} onChange={(target) => save({ target })} />
        <label>ECTS bis zum Abschluss
          <input
            inputMode="numeric" value={ects} onChange={(e) => setEcts(e.target.value)}
            onBlur={() => {
              const n = Math.round(parseNumber(ects) ?? 0);
              if (n > 0 && n <= 600) save({ ects: n });
              else setEcts(String(degree.ects));
            }}
          />
        </label>
        <Say goal={degreeGoalText(data.courses, data.grades, degree)} />
      </div>
    </Panel>
  );
}

/* ---------- Übungsblätter und Klausurzulassung ---------- */

/** Punkte auf einer Linie: der Punkt steht auf dem Erreichten, der Strich auf der Grenze, gepunktet geht es bis zur Hochrechnung */
function AdmissionLine({ course, sheets }: { course: Course; sheets: ExerciseSheet[] }) {
  const s = admissionState(course.admission!, sheets);
  const of = (n: number) => (s.total > 0 ? Math.min(1, n / s.total) : 0);
  return (
    <>
      <p className="lead">{formatNumber(s.earned)} von {formatNumber(s.required)} Punkten. <span>{s.status === 'geschafft' ? 'Damit bist du zur Klausur zugelassen.' : describeAdmission(s)}</span></p>
      <div className="reach" role="img" aria-label={`${formatNumber(s.earned)} von ${formatNumber(s.total)} Punkten, Zulassung ab ${formatNumber(s.required)}`} style={{ ['--at']: of(s.earned), ['--to']: s.status !== 'geschafft' && s.share !== null ? of(s.projected) : 0, ['--need']: of(s.required) } as CSSProperties}>
        <i /><u /><em /><b />
      </div>
    </>
  );
}

function SheetEditor({ course, sheet, onClose }: { course: Course; sheet?: ExerciseSheet; onClose: () => void }) {
  const { data, add, update } = useStore();
  const deleteSheet = useDeleteSheet();
  const own = data.sheets.filter((s) => s.courseId === course.id);
  const admission = course.admission ?? defaultAdmission();
  const last = [...own].filter((s) => s.due).sort((a, b) => (b.due ?? '').localeCompare(a.due ?? ''))[0];
  const [number, setNumber] = useState(String(sheet?.number ?? nextSheetNumber(own)));
  const [due, setDue] = useState(sheet?.due ?? (last?.due ? addDays(last.due, 7) : addDays(today(), 7)));
  const [time, setTime] = useState(sheet?.dueTime ?? last?.dueTime ?? '');
  const [points, setPoints] = useState(sheet?.points != null ? formatNumber(sheet.points) : '');
  const [max, setMax] = useState(formatNumber(sheet?.max ?? admission.maxPerSheet));
  const task = sheet?.taskId ? data.tasks.find((t) => t.id === sheet.taskId) : undefined;

  const save = () => {
    const n = Math.max(1, Math.round(parseNumber(number) ?? 1));
    const m = Math.max(1, parseNumber(max) ?? admission.maxPerSheet);
    const p = points.trim() ? Math.min(m, parseNumber(points) ?? 0) : null;
    const title = `Übungsblatt ${n}`;
    if (sheet) {
      update('sheets', sheet.id, { number: n, due: due || null, dueTime: time || undefined, points: p, max: m });
      if (task) {
        // Mit Punkten ist das Blatt offensichtlich abgegeben
        update('tasks', task.id, { title, due: due || null, dueTime: time || undefined, ...(p !== null && task.status !== 'erledigt' ? { status: 'erledigt' as const } : {}) });
      }
    } else {
      const taskId = add('tasks', { title, courseId: course.id, kind: 'Aufgabe', status: p !== null ? 'erledigt' : 'offen', priority: 'hoch', due: due || null, dueTime: time || undefined });
      add('sheets', { courseId: course.id, number: n, due: due || null, dueTime: time || undefined, points: p, max: m, taskId });
    }
    onClose();
  };

  return (
    <Sheet title={sheet ? `Blatt ${sheet.number}` : 'Neues Übungsblatt'} submitLabel={sheet ? 'Sichern' : 'Hinzufügen'} onClose={onClose} onSubmit={save}>
      <label className="big-number" style={{ ['--ch']: Math.max(1, points.length) } as CSSProperties}>
        <input inputMode="decimal" autoFocus={!!sheet && sheet.points === null} value={points} placeholder="0" onChange={(e) => setPoints(e.target.value.replace(/[^\d,.]/g, ''))} aria-label="Erreichte Punkte" />
        <span>von {max || '0'} Punkten</span>
      </label>
      <label>Nummer<input inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} /></label>
      <label>Mögliche Punkte<input inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} /></label>
      <label>Abgabe<input type="date" value={due ?? ''} onChange={(e) => setDue(e.target.value)} /></label>
      <label>Uhrzeit<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      <p className="note">{sheet ? 'Lass die Punkte leer, bis das Blatt korrigiert ist.' : 'Die Abgabe steht dann als Aufgabe in deiner Liste. Sobald Punkte da sind, ist sie erledigt.'}</p>
      {sheet && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); deleteSheet(sheet); }}>Blatt löschen</button>}
    </Sheet>
  );
}

function useDeleteSheet() {
  const { data } = useStore();
  const undoable = useUndoable();
  return (sheet: ExerciseSheet) => {
    const task = data.tasks.find((t) => t.id === sheet.taskId);
    undoable(`Blatt ${sheet.number}${task ? ' und Aufgabe' : ''} gelöscht`, (d) => {
      const next = without(d, 'sheets', sheet.id);
      return task ? without(next, 'tasks', task.id) : next;
    });
  };
}

function AdmissionEditor({ course, onClose }: { course: Course; onClose: () => void }) {
  const { update } = useStore();
  const undoable = useUndoable();
  const a = course.admission ?? defaultAdmission();
  const [sheets, setSheets] = useState(String(a.sheets));
  const [maxPer, setMaxPer] = useState(formatNumber(a.maxPerSheet));
  const [required, setRequired] = useState(formatNumber(a.required));
  const [unit, setUnit] = useState<Admission['unit']>(a.unit);
  return (
    <Sheet
      title="Klausurzulassung" submitLabel="Sichern" onClose={onClose}
      onSubmit={() => {
        update('courses', course.id, {
          admission: {
            sheets: Math.max(1, Math.round(parseNumber(sheets) ?? a.sheets)),
            maxPerSheet: Math.max(1, parseNumber(maxPer) ?? a.maxPerSheet),
            required: Math.max(0, parseNumber(required) ?? a.required),
            unit,
          },
        });
        onClose();
      }}
    >
      <Choice label="Einheit der Grenze" value={unit} options={[['prozent', 'Prozent'], ['punkte', 'Punkte']]} onChange={setUnit} />
      <label>{unit === 'prozent' ? 'Nötig in %' : 'Nötige Punkte'}<input inputMode="decimal" value={required} onChange={(e) => setRequired(e.target.value)} /></label>
      <label>Blätter im Semester<input inputMode="numeric" value={sheets} onChange={(e) => setSheets(e.target.value)} /></label>
      <label>Punkte pro Blatt<input inputMode="decimal" value={maxPer} onChange={(e) => setMaxPer(e.target.value)} /></label>
      {course.admission && (
        <button type="button" className="row-button ruled danger" onClick={() => { onClose(); undoable('Klausurzulassung ausgeschaltet', (d) => ({ ...d, courses: d.courses.map((c) => (c.id === course.id ? { ...c, admission: null } : c)) })); }}>
          Nicht mehr mitrechnen
        </button>
      )}
    </Sheet>
  );
}

/** Übungsblätter im Kurs: Abgaben, Punkte und ob es für die Klausur reicht */
export function SheetsPanel({ course }: { course: Course }) {
  const { data } = useStore();
  const menu = usePressMenu();
  const deleteSheet = useDeleteSheet();
  const [open, setOpen] = useState<ID | 'neu' | 'regel' | null>(null);
  const sheets = data.sheets.filter((s) => s.courseId === course.id).sort((a, b) => b.number - a.number);
  const edited = sheets.find((s) => s.id === open);
  const t = today();
  return (
    <Panel title="Übungsblätter" actions={<AddButton label="Neues Übungsblatt" onClick={() => setOpen('neu')} />}>
      {course.admission && <AdmissionLine course={course} sheets={sheets} />}
      <ul className="list">
        {sheets.map((s) => {
          const task = s.taskId ? data.tasks.find((x) => x.id === s.taskId) : undefined;
          const submitted = s.points !== null || task?.status === 'erledigt';
          const late = !submitted && s.due !== null && s.due < t;
          return (
            <li key={s.id} {...menu.press(() => ({
              title: `Blatt ${s.number}`,
              entries: [
                { label: s.points === null ? 'Punkte eintragen' : 'Bearbeiten', icon: <Pencil size={22} />, run: () => setOpen(s.id) },
                { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => deleteSheet(s) },
              ],
            }))}>
              <button type="button" className="row-button" onClick={() => setOpen(s.id)}>
                <span className="grow">
                  <strong>Blatt {s.number}</strong>
                  <small>{late && <span className="late">überfällig, </span>}{s.points !== null && s.due ? dayMonth(s.due, t) : submitted ? 'abgegeben' : s.due ? `Abgabe ${relativeLabel(s.due, t)}${!submitted && s.dueTime ? ` um ${s.dueTime}` : ''}` : 'ohne Frist'}</small>
                </span>
                {s.points !== null && <span className="value">{formatNumber(s.points)} von {formatNumber(s.max)}</span>}
              </button>
            </li>
          );
        })}
        <Row title={course.admission ? 'Regel für die Zulassung' : 'Punkte für die Zulassung mitrechnen'} value={course.admission ? `ab ${formatNumber(course.admission.required)}${course.admission.unit === 'prozent' ? ' %' : ' Punkten'}` : ''} onClick={() => setOpen('regel')} />
      </ul>
      {menu.element}
      {edited && <SheetEditor key={edited.id} course={course} sheet={edited} onClose={() => setOpen(null)} />}
      {open === 'neu' && <SheetEditor course={course} onClose={() => setOpen(null)} />}
      {open === 'regel' && <AdmissionEditor course={course} onClose={() => setOpen(null)} />}
    </Panel>
  );
}
