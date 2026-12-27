/**
 * Lernkarten aus Folien: PDF oder Fotos auswählen, von der Supabase-Funktion „lernkarten“ (Claude)
 * Karten, Zusammenfassung und Probeklausur erstellen lassen, prüfen, übernehmen, Klausur schreiben.
 * Logik in lib/slidecards.ts.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { SUPABASE_KEY, SUPABASE_URL, supabase } from '../lib/cloud';
import { clockCountdown } from '../lib/countdown';
import { today } from '../lib/dates';
import { amount } from '../lib/headline';
import {
  checkMaterial, examPoints, examScore, formatGrade, formatPoints, freshCards, grade, IMAGE_EDGE, parseCards, parseExam, slideError, summaryNote,
  type CardsPart, type ExamPart, type Mark,
} from '../lib/slidecards';
import { START_EASE } from '../lib/srs';
import { useStore } from '../store';
import type { ID } from '../types';
import { Sheet } from './sheet';
import { useSync } from './sync';
import { CheckCircle, Choice, CourseSelect, GrowArea, Row, Toggle } from './ui';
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
  const picker = useRef<HTMLInputElement>(null);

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
    return (
      <Sheet title="Aus Folien" onClose={() => { abort.current?.abort(); onClose(); }}>
        <div className="loading" role="status" aria-label="Wird erstellt" />
        <p className="lead">Claude liest {check.pdf ? 'die Folien' : check.images.length === 1 ? 'das Foto' : 'die Fotos'}. <span>Karten, Zusammenfassung und Probeklausur entstehen gleichzeitig, das dauert meist ein bis zwei Minuten.</span></p>
        <p className="note">{clockCountdown(Math.round((now - started) / 1000) * 1000)}</p>
      </Sheet>
    );
  }

  if (step === 'fertig' && saved) {
    const exam = result?.exam?.aufgaben.length ? result.exam : null;
    return (
      <Sheet title="Aus Folien" onClose={onClose} onSubmit={exam ? () => setStep('klausur') : onClose} submitLabel={exam ? 'Probeklausur schreiben' : 'Fertig'}>
        <p className="lead">
          {amount(saved.cards, 'Karte', 'Karten')} {saved.cards === 1 ? 'liegt' : 'liegen'} im Stapel.{' '}
          <span>{exam ? `Die Probeklausur dauert ${exam.minuten} Minuten.` : result?.examError ? `Eine Probeklausur gibt es nicht: ${result.examError}` : ''}</span>
        </p>
        {saved.noteId && <ul className="list"><Row title={data.notes.find((n) => n.id === saved.noteId)?.title ?? 'Notiz'} sub={`Zusammenfassung${exam ? ' und Musterlösungen' : ''}`} href={`#/notizen/${saved.noteId}`} /></ul>}
      </Sheet>
    );
  }

  if (step === 'pruefen' && result) {
    return (
      <Sheet title={result.cards?.titel || 'Aus Folien'} onClose={onClose} onSubmit={take} submitLabel={chosen.length ? `${amount(chosen.length, 'Karte', 'Karten')} übernehmen` : 'Übernehmen'} submitDisabled={!chosen.length && !saveNote}>
        {result.cardsError && <p className="alert">Karten: {result.cardsError}</p>}
        {result.cards && (
          <section>
            <div className="panel-head">
              <h3>{amount(fresh.length, 'neue Karte', 'neue Karten')}{dupes > 0 && <span className="muted">, {dupes} schon im Stapel</span>}</h3>
              {fresh.length > 0 && <button type="button" className="more" onClick={() => setSkip(skip.size ? new Set() : new Set(fresh.map((_, i) => i)))}>{skip.size ? 'Alle' : 'Keine'}</button>}
            </div>
            <ul className="list" style={{ ['--inset']: '42px' } as CSSProperties}>
              {fresh.map((c, i) => {
                const off = skip.has(i);
                return (
                  <li key={i}>
                    <CheckCircle on={!off} label={`„${c.frage}“ übernehmen`} onClick={() => setSkip((s) => { const n = new Set(s); if (off) n.delete(i); else n.add(i); return n; })} />
                    <span className="grow"><strong>{c.frage}</strong><small>{c.antwort}</small></span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {(result.cards?.zusammenfassung.length || result.exam?.aufgaben.length) ? (
          <Toggle title="Als Notiz sichern" text={`Zusammenfassung${result.exam?.aufgaben.length ? ' und Probeklausur mit Lösungen' : ''}${courseName ? `, bei ${courseName}` : ''}.`} on={saveNote} onChange={setSaveNote} />
        ) : null}
        {result.exam && result.exam.aufgaben.length > 0 && <p className="note">Die Probeklausur hat {result.exam.aufgaben.length} Aufgaben und {examPoints(result.exam)} Punkte. Schreiben kannst du sie gleich danach.</p>}
        {result.examError && <p className="alert">Probeklausur: {result.examError}</p>}
      </Sheet>
    );
  }

  const lastError = result && !result.cards && !result.exam ? result.cardsError ?? result.examError : undefined;
  const chosenFiles = [check.pdf && `${check.pdf.name}, ${sizeLabel(check.pdf.size)}`, check.images.length > 0 && `${check.images.length} ${check.images.length === 1 ? 'Foto' : 'Fotos'}`].filter(Boolean).join(' und ');
  return (
    <Sheet title="Aus Folien" onClose={onClose} onSubmit={() => void run()} submitLabel="Erstellen" submitDisabled={!user || (!check.pdf && !check.images.length)}>
      <p className="lead">Aus Folien werden Karten. <span>Dazu kommen eine Zusammenfassung und eine Probeklausur, und du siehst alles, bevor es in den Stapel kommt.</span></p>
      <input ref={picker} type="file" accept="application/pdf,.pdf,image/*" multiple hidden onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
      <ul className="list"><Row title="PDF oder Fotos" sub={chosenFiles || undefined} value={chosenFiles ? 'ändern' : 'wählen'} onClick={() => picker.current?.click()} /></ul>
      {files.length > 0 && check.error && <p className="alert">{check.error}</p>}
      <label>Kurs<CourseSelect value={course} onChange={setCourse} /></label>
      <label>Wunsch<GrowArea placeholder="nur Kapitel 3, mehr Rechenaufgaben, auf Englisch" value={hint} onChange={(e) => setHint(e.target.value.slice(0, 500))} /></label>
      {lastError && <p className="alert" role="alert">{lastError}</p>}
      <p className="note">{user ? 'Das Material geht zum Auswerten an Claude (Anthropic).' : <>Dafür brauchst du ein Konto. <a href="#/einstellungen/sync" onClick={onClose}>Anmelden</a></>}</p>
    </Sheet>
  );
}

/* ---------- Probeklausur schreiben und selbst bewerten ---------- */

const MARKS: [Mark, string][] = [['richtig', 'Richtig'], ['halb', 'Halb'], ['falsch', 'Falsch']];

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
  const open = marks.filter((m) => !m).length;
  const close = async () => {
    if (!handedIn && !(await askConfirm({ title: 'Probeklausur abbrechen?', message: 'Die Zeit läuft dann nicht weiter.', action: 'Abbrechen', danger: true }))) return;
    onClose();
  };

  return (
    <Sheet title={title} onClose={() => void close()} onSubmit={handedIn ? undefined : () => setHandedIn(true)} submitLabel="Abgeben">
      <p className="lead">
        {!handedIn ? <>{left > 0 ? `Noch ${clockCountdown(left)}.` : 'Die Zeit ist um.'} <span>Schreib deine Lösungen auf Papier, nach dem Abgeben siehst du die Musterlösungen.</span></>
          : open > 0 ? <>Wie lief es? <span>Vergleich mit der Musterlösung, {open === 1 ? 'eine Aufgabe fehlt' : `${open} Aufgaben fehlen`} noch.</span></>
          : <>{formatPoints(score.points)} von {score.max} Punkten. <span>Das wäre etwa eine {formatGrade(grade(score.share))}.</span></>}
      </p>
      <ol className="paper-tasks">
        {exam.aufgaben.map((a, i) => (
          <li key={i}>
            <p>{a.aufgabe} <span className="muted">{a.punkte} {a.punkte === 1 ? 'Punkt' : 'Punkte'}</span></p>
            {handedIn && (
              <>
                <p className="note">{a.loesung}</p>
                <Choice<Mark | ''> label={`Aufgabe ${i + 1} bewerten`} value={marks[i] ?? ''} options={MARKS} onChange={(m) => setMarks((cur) => cur.map((x, j) => (j === i && m ? m : x)))} />
              </>
            )}
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
