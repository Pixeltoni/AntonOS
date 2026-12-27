import { useMemo, useState, type CSSProperties } from 'react';
import { Pencil, Play, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { Exam, ID } from '../types';
import { dayMonth, parseDate, relativeLabel, today } from '../lib/dates';
import { listing } from '../lib/headline';
import { isDue } from '../lib/srs';
import { admissionShort } from '../lib/sheets';
import { examMarks, examsLine } from '../lib/studium';
import { defaultStudy, planStudy, statusLabel, type StudyBlock, type StudyStatus } from '../lib/studyplan';
import { CourseSelect, Meter, NameField, PageHeader, Row } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { useCalendarEntries } from '../components/calendar';
import { useFocus } from '../components/focus';
import { usePressMenu } from '../components/pressmenu';
import { useDelete } from '../components/undo';

type Draft = Omit<Exam, 'id'>;

function ExamSheet({ initial, id, onClose }: { initial: Draft; id?: ID; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const [e, setE] = useState<Draft>(initial);
  const [hours, setHours] = useState(initial.studyHours ? String(initial.studyHours) : '');
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setE((x) => ({ ...x, [k]: v }));
  const save = () => {
    const goal = Math.round(Number(hours.replace(',', '.')));
    const studyHours = goal > 0 ? Math.min(500, goal) : null;
    const final = { ...e, title: e.title.trim(), location: e.location.trim(), studyHours };
    // Der Lernplan beginnt mit dem Tag, an dem er eingetragen wird
    if (studyHours && !initial.studyHours) final.planFrom = today();
    if (id) update('exams', id, final);
    else add('exams', final);
    onClose();
  };
  return (
    <Sheet title={id ? 'Prüfung' : 'Neue Prüfung'} submitLabel={id ? 'Sichern' : 'Hinzufügen'} submitDisabled={!e.title.trim() || !e.date} onSubmit={save} onClose={onClose}>
      <NameField label="Titel" placeholder="Klausur Analysis I" value={e.title} onChange={(v) => set('title', v)} autoFocus={!id} />
      <label>Kurs<CourseSelect value={e.courseId} onChange={(courseId) => set('courseId', courseId)} /></label>
      <label>Tag<input type="date" value={e.date} onChange={(x) => set('date', x.target.value)} required /></label>
      <label>Uhrzeit<input type="time" value={e.time} onChange={(x) => set('time', x.target.value)} /></label>
      <label>Ort<input value={e.location} placeholder="Audimax" onChange={(x) => set('location', x.target.value)} /></label>
      <label>So viele Stunden lernen<input inputMode="numeric" value={hours} placeholder="kein Plan" onChange={(x) => setHours(x.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
      <p className="note">Daywerk verteilt die Stunden auf freie Lücken im Kalender und plant jeden Tag neu. Es zählt, was du im Fokus für den Kurs lernst.</p>
      {id && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('exams', id, 'Prüfung'); }}>Prüfung löschen</button>}
    </Sheet>
  );
}

const hours = (minutes: number) => (Math.round(minutes / 6) / 10).toLocaleString('de-DE');

/** Lernplan einer Prüfung: wie weit, ob es reicht und die nächsten Blöcke */
function StudyPlan({ exam, blocks, status }: { exam: Exam; blocks: StudyBlock[]; status: StudyStatus }) {
  const t = today();
  const next = blocks.filter((b) => b.examId === exam.id).slice(0, 3);
  const behind = status.behind > 30 && status.done < status.goal;
  return (
    <>
      <ul className="meters">
        <Meter name={<>Gelernt{behind && <i className="dot" aria-label="im Rückstand" />}</>} text={`${hours(status.done)} von ${hours(status.goal)} Std., ${statusLabel(status)}`} share={status.goal ? status.done / status.goal : 0} />
      </ul>
      {status.done < status.goal && (
        <p className="note">
          {next.length > 0 ? `Als Nächstes ${listing(next.map((b) => `${relativeLabel(b.day, t).startsWith('in ') ? parseDate(b.day).toLocaleDateString('de-DE', { weekday: 'long' }) : relativeLabel(b.day, t)} ${b.start} bis ${b.end}`))}.` : 'Bis zur Prüfung ist im Kalender keine Lücke mehr frei.'}
          {status.unplanned > 0 && next.length > 0 && ` ${hours(status.unplanned)} Std. passen nicht mehr in den Kalender.`}
        </p>
      )}
    </>
  );
}

function UpcomingExam({ exam, blocks, status, onEdit }: { exam: Exam; blocks: StudyBlock[]; status?: StudyStatus; onEdit: () => void }) {
  const { data } = useStore();
  const focus = useFocus();
  const del = useDelete();
  const menu = usePressMenu();
  const t = today();
  const course = data.courses.find((c) => c.id === exam.courseId);
  const due = course ? data.cards.filter((x) => x.courseId === course.id && isDue(x, t)).length : 0;
  const open = course ? data.tasks.filter((x) => x.courseId === course.id && x.status !== 'erledigt').length : 0;
  const admission = admissionShort(course, data.sheets);
  const learn = () => {
    // Läuft schon ein Timer, bleibt er unverändert, sonst gingen Zeit und Zuordnung verloren
    if (!focus.timer.active) {
      focus.configure({ mode: 'lernen', courseId: exam.courseId });
      focus.start();
    } else location.hash = '#/fokus';
  };
  return (
    <section className="exam">
      <ul className="list">
        <li {...menu.press(() => ({
          title: exam.title,
          entries: [
            { label: 'Jetzt lernen', icon: <Play size={22} />, run: learn },
            { label: 'Bearbeiten', icon: <Pencil size={22} />, run: onEdit },
            { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('exams', exam.id, 'Prüfung') },
          ],
        }))}>
          <button type="button" className="row-button" onClick={onEdit}>
            <span className="grow">
              <strong>{exam.title}</strong>
              <small>{[`${parseDate(exam.date).toLocaleDateString('de-DE', { weekday: 'long' })}, ${dayMonth(exam.date, t)}`, exam.time, exam.location].filter(Boolean).join(', ')}</small>
            </span>
            <span className="value">{relativeLabel(exam.date, t)}</span>
          </button>
        </li>
      </ul>
      {status && <StudyPlan exam={exam} blocks={blocks} status={status} />}
      <div className="chips">
        <button type="button" onClick={learn}><Play size={16} aria-hidden="true" /> Lernen</button>
        {due > 0 && <a href={`#/lernen/${course!.id}`}>{due} {due === 1 ? 'Karte' : 'Karten'}</a>}
        {open > 0 && <a href={`#/kurse/${course!.id}`}>{open} {open === 1 ? 'Aufgabe' : 'Aufgaben'}</a>}
      </div>
      {admission && <p className="note">{admission}.</p>}
      {menu.element}
    </section>
  );
}

/** Von heute bis zur letzten Prüfung: der Punkt ist heute, jeder Strich eine Prüfung */
function ExamLine({ exams }: { exams: Exam[] }) {
  const marks = examMarks(exams, today());
  if (marks.length < 2) return null;
  return (
    <div className="scale ahead" role="img" aria-label={`${marks.length} Prüfungen bis ${dayMonth(marks[marks.length - 1].exam.date)}`}>
      <b style={{ left: 0 } as CSSProperties} />
      {marks.map((m) => <i key={m.exam.id} style={{ left: `${m.at}%` }} />)}
      {marks.filter((m) => m.label).map((m) => <span key={m.exam.id} style={{ left: `${m.at}%` }}>{m.label}</span>)}
    </div>
  );
}

export function Exams() {
  const { data } = useStore();
  const entries = useCalendarEntries();
  const plan = useMemo(
    () => planStudy(data.exams, data.sessions, entries.filter((x) => x.kind !== 'study'), data.settings.study ?? defaultStudy(), new Date()),
    [data.exams, data.sessions, data.settings.study, entries],
  );
  const [sheet, setSheet] = useState<{ initial: Draft; id?: ID } | null>(null);
  const t = today();
  const sorted = [...data.exams].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const upcoming = sorted.filter((e) => e.date >= t);
  const past = sorted.filter((e) => e.date < t).reverse();
  const open = (e: Exam) => setSheet({ initial: { ...e }, id: e.id });

  return (
    <>
      <PageHeader title="Prüfungen" headline={examsLine(data.exams, t)} actions={<AddButton label="Neue Prüfung" onClick={() => setSheet({ initial: { title: '', courseId: null, date: '', time: '', location: '' } })} />} />
      <ExamLine exams={upcoming} />
      {upcoming.map((e) => <UpcomingExam key={e.id} exam={e} blocks={plan.blocks} status={plan.status.find((s) => s.examId === e.id)} onEdit={() => open(e)} />)}
      {past.length > 0 && (
        <details className="panel">
          <summary>Geschafft <span className="value">{past.length}</span></summary>
          <ul className="list">
            {past.map((e) => <Row key={e.id} title={e.title} sub={dayMonth(e.date, t)} onClick={() => open(e)} />)}
            <Row title="Noten eintragen" href="#/noten" />
          </ul>
        </details>
      )}
      {sheet && <ExamSheet initial={sheet.initial} id={sheet.id} onClose={() => setSheet(null)} />}
    </>
  );
}
