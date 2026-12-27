import { useState, type CSSProperties } from 'react';
import { CalendarRange, Check, Pencil, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { Course, ID } from '../types';
import { defaultSemester } from '../demo';
import { courseGrade, formatGrade } from '../lib/grades';
import { courseLine, coursesLine, nextSlot, slotWhen } from '../lib/studium';
import { addDays, daysBetween, hhmm, relativeLabel, shortDay, today } from '../lib/dates';
import { duration, inline } from '../lib/headline';
import { formatMinutes } from '../lib/tasks';
import { isDue } from '../lib/srs';
import { withoutCourse } from '../lib/undo';
import { TaskForm, TaskList } from '../components/TaskList';
import { Empty, NameField, PageHeader, Panel, Row } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { CourseSlots, SemesterSheet, Timetable } from '../components/timetable';
import { CourseGoal, SheetsPanel } from '../components/studium';
import { MoreButton, usePressMenu } from '../components/pressmenu';
import { useUndoable } from '../components/undo';
import { askConfirm } from '../components/dialog';
import { GradeSheet } from './Grades';

const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7', '#ec4899', '#64748b'];

type CourseDraft = Omit<Course, 'id'>;

const blank = (n: number, semester = ''): CourseDraft => ({ name: '', code: '', semester, lecturer: '', room: '', ects: 5, color: COLORS[n % COLORS.length] });

/** Löschen nimmt alles mit, was am Kurs hängt; darum mit Rückfrage und „Widerrufen“ */
function useDeleteCourse() {
  const undoable = useUndoable();
  return async (course: Course) => {
    if (!(await askConfirm({ title: `„${course.name}“ löschen?`, message: 'Aufgaben, Notizen, Karten, Prüfungen und Noten dieses Kurses gehen mit.', action: 'Kurs löschen', danger: true }))) return;
    if (location.hash.startsWith(`#/kurse/${course.id}`)) location.hash = '#/kurse';
    undoable(`„${course.name}“ gelöscht`, (d) => withoutCourse(d, course.id));
  };
}

function CourseSheet({ course, onClose }: { course?: Course; onClose: () => void }) {
  const { data, add, update } = useStore();
  const remove = useDeleteCourse();
  const [c, setC] = useState<CourseDraft>(course ?? blank(data.courses.length, data.courses[data.courses.length - 1]?.semester));
  const [ects, setEcts] = useState(String(c.ects).replace('.', ','));
  const set = <K extends keyof CourseDraft>(k: K, v: CourseDraft[K]) => setC((x) => ({ ...x, [k]: v }));
  const save = () => {
    const points = Number(ects.replace(',', '.'));
    const final = { ...c, name: c.name.trim(), ects: Number.isFinite(points) ? Math.max(0, points) : 0 };
    if (course) update('courses', course.id, final);
    else {
      const id = add('courses', final);
      location.hash = `#/kurse/${id}`;
    }
    onClose();
  };
  return (
    <Sheet title={course ? 'Kurs' : 'Neuer Kurs'} submitLabel={course ? 'Sichern' : 'Anlegen'} submitDisabled={!c.name.trim()} onSubmit={save} onClose={onClose}>
      <NameField label="Name" placeholder="Analysis I" value={c.name} onChange={(v) => set('name', v)} autoFocus={!course} />
      <label>Dozent/in<input value={c.lecturer} placeholder="Prof. Weber" onChange={(e) => set('lecturer', e.target.value)} /></label>
      <label>Raum<input value={c.room} placeholder="H 1" onChange={(e) => set('room', e.target.value)} /></label>
      <label>ECTS<input inputMode="decimal" value={ects} onChange={(e) => setEcts(e.target.value)} /></label>
      <label>Semester<input value={c.semester} placeholder="WiSe 26/27" onChange={(e) => set('semester', e.target.value)} /></label>
      <label>Kürzel<input value={c.code} placeholder="MA-101" onChange={(e) => set('code', e.target.value)} /></label>
      <div className="field wrap">
        <div><strong>Farbe</strong><span>Als kleiner Punkt im Kalender.</span></div>
        <div className="color-dots" role="radiogroup" aria-label="Farbe">
          {[...new Set([...COLORS, c.color])].map((color) => <button key={color} type="button" role="radio" aria-checked={c.color === color} aria-label={color} style={{ ['--c']: color } as CSSProperties} onClick={() => set('color', color)}><i /></button>)}
        </div>
      </div>
      {course && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); void remove(course); }}>Kurs löschen</button>}
    </Sheet>
  );
}

export function Courses() {
  const { data } = useStore();
  const remove = useDeleteCourse();
  const menu = usePressMenu();
  const [sheet, setSheet] = useState<'neu' | 'semester' | ID | null>(null);
  const t = today();
  const semester = data.settings.semester ?? defaultSemester();
  const at = hhmm(new Date());
  const edited = data.courses.find((c) => c.id === sheet);
  return (
    <>
      <PageHeader
        title="Kurse" headline={coursesLine(data.courses, nextSlot(data.courses, semester, t, at), t)}
        actions={(
          <>
            <MoreButton label="Kurse" entries={[{ label: 'Semester und Erinnerung', icon: <CalendarRange size={22} />, run: () => setSheet('semester') }]} />
            <AddButton label="Neuer Kurs" onClick={() => setSheet('neu')} />
          </>
        )}
      />
      <Timetable />
      <ul className="list" style={{ ['--inset']: '26px' } as CSSProperties}>
        {data.courses.map((c) => {
          const next = nextSlot([c], semester, t, at);
          const exam = data.exams.filter((e) => e.courseId === c.id && e.date >= t).sort((a, b) => a.date.localeCompare(b.date))[0];
          const open = data.tasks.filter((x) => x.courseId === c.id && x.status !== 'erledigt').length;
          const grade = courseGrade(data.grades, c.id);
          const facts = [
            exam && daysBetween(t, exam.date) <= 45 ? `${inline(exam.title, 24)} ${relativeLabel(exam.date, t)}` : next && slotWhen(next, t),
            open > 0 && `${open} ${open === 1 ? 'Aufgabe' : 'Aufgaben'} offen`,
          ].filter(Boolean).join(', ');
          return (
            <Row
              key={c.id} href={`#/kurse/${c.id}`} icon={<i className="dot" style={{ ['--c']: c.color } as CSSProperties} />} title={c.name} sub={facts || c.lecturer} value={grade === null ? '' : formatGrade(grade, 1)}
              {...menu.press(() => ({
                title: c.name, hint: [c.lecturer, c.room].filter(Boolean).join(', '),
                entries: [
                  { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setSheet(c.id) },
                  { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => void remove(c) },
                ],
              }))}
            />
          );
        })}
      </ul>
      {menu.element}
      {sheet === 'neu' && <CourseSheet onClose={() => setSheet(null)} />}
      {sheet === 'semester' && <SemesterSheet onClose={() => setSheet(null)} />}
      {edited && <CourseSheet key={edited.id} course={edited} onClose={() => setSheet(null)} />}
    </>
  );
}

export function CourseDetail({ id }: { id: ID }) {
  const { data } = useStore();
  const remove = useDeleteCourse();
  const [sheet, setSheet] = useState<'kurs' | 'note' | ID | null>(null);
  const course = data.courses.find((c) => c.id === id);
  if (!course) return <Empty>Den Kurs gibt es nicht mehr. <a href="#/kurse">Zu den Kursen</a></Empty>;

  const t = today();
  const notes = data.notes.filter((x) => x.courseId === id && !x.deletedAt);
  const cards = data.cards.filter((x) => x.courseId === id);
  const due = cards.filter((c) => isDue(c, t)).length;
  const exams = data.exams.filter((x) => x.courseId === id && x.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  const grades = data.grades.filter((x) => x.courseId === id);
  const grade = courseGrade(data.grades, id);
  const sessions = data.sessions.filter((x) => x.courseId === id);
  const total = sessions.reduce((s, x) => s + x.minutes, 0);
  const week = sessions.filter((x) => x.date >= addDays(t, -6)).reduce((s, x) => s + x.minutes, 0);
  const tasks = data.tasks.filter((x) => x.courseId === id);
  const done = tasks.filter((x) => x.status === 'erledigt');
  const edited = grades.find((g) => g.id === sheet);
  const facts = [course.lecturer, `${course.ects.toLocaleString('de-DE')} ECTS`, course.semester, course.code].filter(Boolean).join(', ');

  return (
    <>
      <PageHeader
        title={course.name} headline={courseLine(course, data.exams, nextSlot([course], data.settings.semester ?? defaultSemester(), t, hhmm(new Date())), t)}
        actions={(
          <MoreButton
            label={course.name}
            entries={[
              { label: 'Kurs bearbeiten', icon: <Pencil size={22} />, run: () => setSheet('kurs') },
              { label: 'Kurs löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => void remove(course) },
            ]}
          />
        )}
        tools={<p className="note">{facts}</p>}
      />
      <div className="grid-2">
        <div className="stack">
          <Panel title="Aufgaben" actions={done.length > 0 && <span className="value"><Check size={16} aria-hidden="true" /> {done.length} von {tasks.length}</span>}>
            <TaskForm courseId={id} />
            <TaskList tasks={tasks.filter((x) => x.status !== 'erledigt')} showCourse={false} emptyText="Für diesen Kurs ist nichts offen." />
          </Panel>
          <SheetsPanel course={course} />
        </div>
        <div className="stack">
          <Panel title="Lernen">
            <ul className="list">
              {exams.map((e) => <Row key={e.id} title={e.title} sub={[shortDay(e.date, t), e.time, e.location].filter(Boolean).join(', ')} value={relativeLabel(e.date, t)} href="#/pruefungen" />)}
              <Row title="Lernkarten" value={cards.length ? due ? `${due} fällig` : 'alles wiederholt' : 'noch keine'} href={`#/lernen/${id}`} />
              <Row title="Lernzeit" sub={total ? `insgesamt ${duration(total)}` : 'noch nichts gelernt'} value={week ? `${formatMinutes(week)} in 7 Tagen` : ''} href="#/fokus" />
            </ul>
          </Panel>
          <CourseSlots course={course} />
          <Panel title="Noten" actions={<AddButton label="Neue Note" onClick={() => setSheet('note')} />}>
            {grades.length > 0 && (
              <>
                <p className="lead">{formatGrade(grade, 1)} bisher.{grades.reduce((s, g) => s + g.weight, 0) < 100 && <span> Noch {100 - grades.reduce((s, g) => s + g.weight, 0)} % sind offen.</span>}</p>
                <ul className="list">
                  {grades.map((g) => <li key={g.id}><button type="button" className="row-button" onClick={() => setSheet(g.id)}><span className="grow"><strong>{g.title}</strong><small>zählt {g.weight.toLocaleString('de-DE')} %</small></span><span className="amount">{formatGrade(g.value, 1)}</span></button></li>)}
                </ul>
              </>
            )}
            <CourseGoal course={course} />
          </Panel>
          {notes.length > 0 && (
            <Panel title="Notizen">
              <ul className="list">{notes.map((n) => <Row key={n.id} title={n.title || 'Ohne Titel'} href={`#/notizen/${n.id}`} />)}</ul>
            </Panel>
          )}
        </div>
      </div>
      {sheet === 'kurs' && <CourseSheet course={course} onClose={() => setSheet(null)} />}
      {sheet === 'note' && <GradeSheet course={course} onClose={() => setSheet(null)} />}
      {edited && <GradeSheet key={edited.id} course={course} grade={edited} onClose={() => setSheet(null)} />}
    </>
  );
}
