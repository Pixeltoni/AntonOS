/**
 * Lernkarten aus Folien: PDF oder Fotos auswählen, von der Supabase-Funktion „lernkarten“ (Claude)
 * Karten, Zusammenfassung und Probeklausur erstellen lassen, prüfen, übernehmen, Klausur schreiben.
 * Logik in lib/slidecards.ts.
 */
import { useEffect, useRef, useState } from 'react';
import { FileText, Images, WandSparkles } from 'lucide-react';
import { SUPABASE_KEY, SUPABASE_URL, supabase } from '../lib/cloud';
import { clockCountdown } from '../lib/countdown';
import { today } from '../lib/dates';
import {
  checkMaterial, examPoints, examScore, formatGrade, formatPoints, freshCards, grade, IMAGE_EDGE, parseCards, parseExam, slideError, summaryNote,
  type CardsPart, type ExamPart, type Mark,
} from '../lib/slidecards';
import { START_EASE } from '../lib/srs';
import { useStore } from '../store';
import type { ID } from '../types';
import { Icon } from './icons';
import { Sheet } from './sheet';
import { useSync } from './sync';
import { CourseSelect } from './ui';
import { askConfirm } from './dialog';

/* ---------- Material vorbereiten ---------- */

function readBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Foto auf höchstens 1600 px Kantenlänge als JPEG – spart Upload und reicht zum Lesen */
async function shrinkImage(file: File): Promise<{ media_type: 'image/jpeg'; data: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('bild'));
      el.src = url;
    });
    const scale = Math.min(1, IMAGE_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('bild');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error('bild');
    return { media_type: 'image/jpeg', data: await readBase64(blob) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface Generated {
  cards: CardsPart | null;
  exam: ExamPart | null;
  cardsError?: string;
  examError?: string;
}

async function callPart(teil: 'karten' | 'klausur', body: string, token: string, signal: AbortSignal): Promise<{ data?: unknown; error?: string }> {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/lernkarten`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      // Material nur einmal in JSON wandeln (kann über 20 MB sein), Teil vorne einsetzen
      body: `{"teil":"${teil}",${body.slice(1)}`,
      signal,
    });
    const json = (await res.json().catch(() => null)) as { fehler?: string } | null;
    if (!res.ok || !json || json.fehler) return { error: slideError(json?.fehler, res.status) };
    return { data: json };
  } catch {
    if (signal.aborted) return { error: 'Abgebrochen.' };
    return { error: slideError(undefined) };
  }
}

/** Fragt Karten und Klausur gleichzeitig an (jede Antwort muss unter 150 s bleiben) */
async function generate(files: File[], kurs: string, hinweis: string, signal: AbortSignal): Promise<Generated> {
  const { pdf, images } = checkMaterial(files);
  const { data: auth } = await supabase.auth.getSession();
  const token = auth.session?.access_token;
  if (!token) return { cards: null, exam: null, cardsError: slideError('nicht_angemeldet') };
  let bilder: { media_type: string; data: string }[] = [];
  try {
    bilder = await Promise.all(images.map(shrinkImage));
  } catch {
    return { cards: null, exam: null, cardsError: 'Ein Foto ließ sich nicht öffnen. Nimm JPEG oder PNG.' };
  }
  const body = JSON.stringify({ kurs, hinweis, pdf: pdf ? await readBase64(pdf) : undefined, bilder });
  const [c, e] = await Promise.all([callPart('karten', body, token, signal), callPart('klausur', body, token, signal)]);
  const cards = c.data ? parseCards(c.data) : null;
  const exam = e.data ? parseExam(e.data) : null;
  return {
    cards,
    exam,
    cardsError: c.error ?? (c.data && !cards ? slideError('keine_antwort') : undefined),
    examError: e.error ?? (e.data && !exam ? slideError('keine_antwort') : undefined),
  };
}

const sizeLabel = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/* ---------- Ablauf im Fenster ---------- */

type Step = 'auswahl' | 'laedt' | 'pruefen' | 'fertig' | 'klausur';

export function SlideCardsSheet({ courseId, onClose }: { courseId: ID | null; onClose: () => void }) {
  const { data, add } = useStore();
  const { user } = useSync();
  const [step, setStep] = useState<Step>('auswahl');
  const [files, setFiles] = useState<File[]>([]);
  const [course, setCourse] = useState<ID | null>(courseId);
  const [hint, setHint] = useState('');
  const [result, setResult] = useState<Generated | null>(null);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [saveNote, setSaveNote] = useState(true);
  const [saved, setSaved] = useState<{ cards: number; noteId: ID | null } | null>(null);
  const [started, setStarted] = useState(0);
  const [now, setNow] = useState(Date.now());
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (step !== 'laedt') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);

  const check = checkMaterial(files);
  const courseName = data.courses.find((c) => c.id === course)?.name ?? '';
  const existing = data.cards.filter((c) => c.courseId === course).map((c) => c.front);
  const fresh = result?.cards ? freshCards(result.cards.karten, existing) : [];
  const dupes = (result?.cards?.karten.length ?? 0) - fresh.length;
  const chosen = fresh.filter((_, i) => !skip.has(i));

  const run = async () => {
    if (check.pdf === null && !check.images.length) return;
    abort.current = new AbortController();
    setStarted(Date.now());
    setNow(Date.now());
    setStep('laedt');
    const r = await generate(files, courseName, hint.trim(), abort.current.signal);
    if (abort.current.signal.aborted) return;
    setResult(r);
    setSkip(new Set());
    setStep(r.cards || r.exam ? 'pruefen' : 'auswahl');
  };

  const take = () => {
    const t = today();
    for (const c of chosen) add('cards', { courseId: course, front: c.frage, back: c.antwort, interval: 0, ease: START_EASE, reps: 0, lapses: 0, due: t });
    let noteId: ID | null = null;
    if (saveNote && result && (result.cards?.zusammenfassung.length || result.exam?.aufgaben.length)) {
      const fallback = (check.pdf?.name ?? 'Folien').replace(/\.pdf$/i, '');
      const note = summaryNote(result.cards, result.exam, fallback);
      noteId = add('notes', { title: note.title, courseId: course, content: note.content, updated: new Date().toISOString() });
    }
    setSaved({ cards: chosen.length, noteId });
    setStep('fertig');
  };

  if (step === 'klausur' && result?.exam) return <ExamSheet exam={result.exam} title={result.cards?.titel || 'Probeklausur'} onClose={onClose} />;

  if (step === 'laedt') {
    const secs = Math.round((now - started) / 1000);
    return (
      <Sheet title="Aus Folien" onClose={() => { abort.current?.abort(); onClose(); }} onSubmit={() => undefined} submitLabel="Erstellen" submitDisabled>
        <div className="slide-wait">
          <span className="slide-wait-icon" aria-hidden><Icon icon={WandSparkles} size={26} /></span>
          <strong>Claude liest {check.pdf ? 'die Folien' : check.images.length === 1 ? 'das Foto' : 'die Fotos'} …</strong>
          <p className="muted small">Karten, Zusammenfassung und Probeklausur entstehen gleichzeitig. Das dauert meist ein bis zwei Minuten.</p>
          <span className="slide-clock">{clockCountdown(secs * 1000)}</span>
        </div>
      </Sheet>
    );
  }

  if (step === 'fertig' && saved) {
    return (
      <Sheet title="Aus Folien" onClose={onClose}>
        <div className="slide-done">
          <strong>{saved.cards} {saved.cards === 1 ? 'Karte' : 'Karten'} im Stapel{courseName ? ` „${courseName}“` : ''}</strong>
          {saved.noteId && <p className="muted small">Zusammenfassung{result?.exam?.aufgaben.length ? ' und Probeklausur mit Musterlösungen' : ''} stehen in der Notiz <a href={`#/notizen/${saved.noteId}`} onClick={onClose}>„{data.notes.find((n) => n.id === saved.noteId)?.title ?? 'Notiz'}“</a>.</p>}
          {result?.exam?.aufgaben.length ? (
            <button type="button" className="primary" onClick={() => setStep('klausur')}>Probeklausur schreiben · {result.exam.minuten} Min.</button>
          ) : result?.examError ? <p className="muted small">Probeklausur: {result.examError}</p> : null}
        </div>
      </Sheet>
    );
  }

  if (step === 'pruefen' && result) {
    return (
      <Sheet title={result.cards?.titel || 'Aus Folien'} onClose={onClose} onSubmit={take} submitLabel={chosen.length ? `${chosen.length} übernehmen` : 'Übernehmen'} submitDisabled={!chosen.length && !saveNote}>
        {result.cardsError && <p className="slide-error">Karten: {result.cardsError}</p>}
        {result.cards && (
          <>
            <div className="slide-summary">
              <span><b>{fresh.length}</b> {fresh.length === 1 ? 'Karte' : 'Karten'}{dupes > 0 ? ` · ${dupes} schon im Stapel` : ''}</span>
              {fresh.length > 0 && (
                <button type="button" className="link" onClick={() => setSkip(skip.size ? new Set() : new Set(fresh.map((_, i) => i)))}>
                  {skip.size ? 'Alle übernehmen' : 'Keine übernehmen'}
                </button>
              )}
            </div>
            <ul className="slide-cards">
              {fresh.map((c, i) => {
                const off = skip.has(i);
                return (
                  <li key={i} className={off ? 'off' : ''}>
                    <div className="grow">
                      <div className="task-title">{c.frage}</div>
                      <div className="muted small">{c.antwort}</div>
                    </div>
                    <button type="button" className={off ? '' : 'slide-keep'} onClick={() => setSkip((s) => { const n = new Set(s); if (off) n.delete(i); else n.add(i); return n; })} aria-pressed={!off}>
                      {off ? 'Weg' : 'Dabei'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {result.exam && result.exam.aufgaben.length > 0 && (
          <p className="muted small">Probeklausur: {result.exam.aufgaben.length} Aufgaben, {examPoints(result.exam)} Punkte, {result.exam.minuten} Min. – schreiben kannst du sie gleich nach dem Übernehmen.</p>
        )}
        {result.examError && <p className="slide-error">Probeklausur: {result.examError}</p>}
        {(result.cards?.zusammenfassung.length || result.exam?.aufgaben.length) ? (
          <label className="row slide-switch">
            <span className="grow">Zusammenfassung{result.exam?.aufgaben.length ? ' und Klausur' : ''} als Notiz{courseName ? ` in „${courseName}“` : ''} speichern</span>
            <input type="checkbox" className="switch" checked={saveNote} onChange={(e) => setSaveNote(e.target.checked)} />
          </label>
        ) : null}
      </Sheet>
    );
  }

  const lastError = result && !result.cards && !result.exam ? result.cardsError ?? result.examError : undefined;
  return (
    <Sheet title="Aus Folien" onClose={onClose} onSubmit={() => void run()} submitLabel="Erstellen" submitDisabled={!user || (!check.pdf && !check.images.length)}>
      <label>
        Folien oder Skript
        <input type="file" accept="application/pdf,.pdf,image/*" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
      </label>
      {files.length > 0 && !check.error && (
        <p className="muted small slide-files">
          <Icon icon={check.pdf ? FileText : Images} size={14} />
          {check.pdf ? `${check.pdf.name} · ${sizeLabel(check.pdf.size)}` : ''}
          {check.pdf && check.images.length ? ' + ' : ''}
          {check.images.length ? `${check.images.length} ${check.images.length === 1 ? 'Foto' : 'Fotos'}` : ''}
        </p>
      )}
      {files.length > 0 && check.error && <p className="slide-error">{check.error}</p>}
      <label>Kurs<CourseSelect value={course} onChange={setCourse} /></label>
      <label>Wunsch (optional)<textarea rows={2} placeholder="z. B. nur Kapitel 3, mehr Rechenaufgaben, auf Englisch" value={hint} onChange={(e) => setHint(e.target.value.slice(0, 500))} /></label>
      {lastError && <p className="slide-error">{lastError}</p>}
      <p className="muted small">
        {user
          ? 'Das Material geht zum Auswerten an Claude (Anthropic). Daraus entstehen Lernkarten, eine Zusammenfassung und eine Probeklausur – du siehst alles, bevor es in den Stapel kommt.'
          : 'Dafür brauchst du ein Konto: Melde dich unter Einstellungen → Synchronisierung an.'}
      </p>
    </Sheet>
  );
}

/* ---------- Probeklausur schreiben und selbst bewerten ---------- */

const MARKS: { id: Mark; label: string }[] = [
  { id: 'richtig', label: 'Richtig' },
  { id: 'halb', label: 'Halb' },
  { id: 'falsch', label: 'Falsch' },
];

function ExamSheet({ exam, title, onClose }: { exam: ExamPart; title: string; onClose: () => void }) {
  const [end] = useState(() => Date.now() + exam.minuten * 60_000);
  const [now, setNow] = useState(Date.now());
  const [handedIn, setHandedIn] = useState(false);
  const [marks, setMarks] = useState<(Mark | undefined)[]>(() => exam.aufgaben.map(() => undefined));

  useEffect(() => {
    if (handedIn) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [handedIn]);

  const left = end - now;
  const score = examScore(exam, marks);
  const marked = marks.filter(Boolean).length;
  const close = async () => {
    if (!handedIn && !(await askConfirm({ title: 'Probeklausur abbrechen?', message: 'Deine Antworten gehen dabei verloren.', action: 'Abbrechen und schließen', danger: true }))) return;
    onClose();
  };

  return (
    <Sheet title={title} onClose={() => void close()} onSubmit={handedIn ? undefined : () => setHandedIn(true)} submitLabel="Abgeben">
      <div className="exam-head">
        <span className={`slide-clock ${left <= 0 && !handedIn ? 'over' : ''}`}>{handedIn ? 'Abgegeben' : left > 0 ? clockCountdown(left) : 'Zeit um'}</span>
        <span className="muted small">{exam.aufgaben.length} Aufgaben · {examPoints(exam)} Punkte</span>
      </div>
      {!handedIn && <p className="muted small">Schreib deine Lösungen auf Papier. Nach „Abgeben“ siehst du die Musterlösungen und bewertest dich selbst.</p>}
      <ol className="exam-tasks">
        {exam.aufgaben.map((a, i) => (
          <li key={i}>
            <div className="exam-task"><span className="grow">{a.aufgabe}</span><span className="muted small">{a.punkte} P.</span></div>
            {handedIn && (
              <>
                <div className="exam-solution">{a.loesung}</div>
                <div className="segmented" role="group" aria-label={`Aufgabe ${i + 1} bewerten`}>
                  {MARKS.map((m) => (
                    <button type="button" key={m.id} className={marks[i] === m.id ? 'selected' : ''} onClick={() => setMarks((cur) => cur.map((x, j) => (j === i ? m.id : x)))}>
                      {m.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
      {handedIn && (
        <div className="exam-result">
          <strong>{formatPoints(score.points)} von {score.max} Punkten · {Math.round(score.share * 100)} %</strong>
          <span>{marked < exam.aufgaben.length ? `Noch ${exam.aufgaben.length - marked} zu bewerten` : `Geschätzte Note ${formatGrade(grade(score.share))}`}</span>
        </div>
      )}
    </Sheet>
  );
}
