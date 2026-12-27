import { useState, type CSSProperties } from 'react';
import { useStore } from '../store';
import type { Course, Grade, ID } from '../types';
import { checkGrade, courseGrade, formatGrade, gradeAt, GRADE_STEPS, gradesLine, PASS_LIMIT, summary } from '../lib/grades';
import { Empty, NameField, PageHeader, Row } from '../components/ui';
import { Sheet } from '../components/sheet';
import { CourseGoal, DegreeGoal } from '../components/studium';
import { useDelete } from '../components/undo';

export function GradeSheet({ course, grade, onClose }: { course: Course; grade?: Grade; onClose: () => void }) {
  const { data, add, update } = useStore();
  const del = useDelete();
  const used = data.grades.filter((g) => g.courseId === course.id && g.id !== grade?.id).reduce((s, g) => s + g.weight, 0);
  const [title, setTitle] = useState(grade?.title ?? '');
  const [value, setValue] = useState(grade ? formatGrade(grade.value, 1) : '');
  const [weight, setWeight] = useState(String(grade?.weight ?? (used < 100 ? 100 - used : 100)).replace('.', ','));
  const [error, setError] = useState('');
  return (
    <Sheet
      title={grade ? 'Note' : 'Neue Note'} submitLabel={grade ? 'Sichern' : 'Eintragen'} onClose={onClose}
      onSubmit={() => {
        const problem = checkGrade(value, weight) ?? (title.trim() ? null : 'Wofür ist die Note?');
        if (problem) return setError(problem);
        const final = { title: title.trim(), value: Number(value.replace(',', '.')), weight: Number(weight.replace(',', '.')) };
        if (grade) update('grades', grade.id, final);
        else add('grades', { courseId: course.id, ...final });
        onClose();
      }}
    >
      <label className="big-number" style={{ ['--ch']: Math.max(3, value.length) } as CSSProperties}>
        <input inputMode="decimal" value={value} placeholder="1,7" onChange={(e) => { setValue(e.target.value.replace(/[^\d,.]/g, '')); setError(''); }} aria-label="Note von 1,0 bis 5,0" />
      </label>
      <div className="chips scroll-x" role="group" aria-label="Häufige Noten">
        {[...GRADE_STEPS, 5].map((g) => <button key={g} type="button" aria-pressed={value === formatGrade(g, 1)} className={value === formatGrade(g, 1) ? 'selected' : ''} onClick={() => { setValue(formatGrade(g, 1)); setError(''); }}>{formatGrade(g, 1)}</button>)}
      </div>
      <NameField label="Leistung" placeholder="Klausur" value={title} onChange={(v) => { setTitle(v); setError(''); }} />
      <label>Zählt in %<input inputMode="decimal" value={weight} onChange={(e) => { setWeight(e.target.value); setError(''); }} /></label>
      <p className="note">{course.name}</p>
      {error && <p className="alert" role="alert">{error}</p>}
      {grade && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('grades', grade.id, 'Note'); }}>Note löschen</button>}
    </Sheet>
  );
}

/** Alle Kursnoten auf einer Linie von 1,0 bis 4,0; der Punkt ist der Schnitt */
function GradeLine({ values, average }: { values: number[]; average: number }) {
  return (
    <div className="scale" role="img" aria-label={`Schnitt ${formatGrade(average)} auf der Linie von 1,0 bis 4,0`}>
      {values.map((v, i) => <i key={i} style={{ left: `${gradeAt(v)}%` }} />)}
      <b style={{ left: `${gradeAt(average)}%` }} />
      {[1, 2, 3, 4].map((v) => <span key={v} style={{ left: `${gradeAt(v)}%` }}>{formatGrade(v, 1)}</span>)}
    </div>
  );
}

export function Grades() {
  const { data } = useStore();
  const s = summary(data.courses, data.grades);
  const [sheet, setSheet] = useState<ID | null>(null);
  const [editing, setEditing] = useState<ID | 'neu' | null>(null);
  const open = data.courses.find((c) => c.id === sheet);
  const graded = data.courses.map((c) => ({ c, value: courseGrade(data.grades, c.id), own: data.grades.filter((g) => g.courseId === c.id) }));
  const own = graded.find((g) => g.c.id === sheet)?.own ?? [];
  const weight = own.reduce((sum, g) => sum + g.weight, 0);
  const edited = own.find((g) => g.id === editing);

  return (
    <>
      <PageHeader title="Noten" headline={gradesLine(s)} />
      {s.average !== null && <GradeLine values={graded.flatMap((g) => (g.value === null ? [] : [g.value]))} average={s.average} />}
      {data.courses.length === 0 && <Empty>Leg zuerst <a href="#/kurse">Kurse</a> an, dann lassen sich Noten eintragen.</Empty>}
      <ul className="list">
        {graded.map(({ c, value, own: list }) => (
          <Row
            key={c.id} title={c.name} onClick={() => setSheet(c.id)}
            sub={[...list.map((g) => `${g.title} ${formatGrade(g.value, 1)}`), `${c.ects.toLocaleString('de-DE')} ECTS`].join(', ')}
            value={value === null ? '' : <span className={value > PASS_LIMIT ? 'late' : 'strong'}>{formatGrade(value, 1)}</span>}
          />
        ))}
      </ul>
      {data.courses.length > 0 && <DegreeGoal />}
      {open && (
        <Sheet title={open.name} onClose={() => setSheet(null)}>
          <p className="lead">
            {own.length ? `${formatGrade(courseGrade(data.grades, open.id), 1)} bisher.` : 'Noch keine Note.'}{' '}
            <span>{own.length && weight > 100 ? `Die Teile ergeben ${weight} %, Daywerk rechnet anteilig.` : own.length && weight < 100 ? `Noch ${100 - weight} % sind offen.` : own.length ? 'Alle Teile sind benotet.' : `Der Kurs zählt ${open.ects.toLocaleString('de-DE')} ECTS.`}</span>
          </p>
          <ul className="list">
            {own.map((g) => <li key={g.id}><button type="button" className="row-button" onClick={() => setEditing(g.id)}><span className="grow"><strong>{g.title}</strong><small>zählt {g.weight.toLocaleString('de-DE')} %</small></span><span className="amount">{formatGrade(g.value, 1)}</span></button></li>)}
            <Row title="Note eintragen" onClick={() => setEditing('neu')} />
          </ul>
          <CourseGoal course={open} />
        </Sheet>
      )}
      {open && editing === 'neu' && <GradeSheet course={open} onClose={() => setEditing(null)} />}
      {open && edited && <GradeSheet key={edited.id} course={open} grade={edited} onClose={() => setEditing(null)} />}
    </>
  );
}

