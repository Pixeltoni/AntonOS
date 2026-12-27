import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Brain, Check, Mic, Square } from 'lucide-react';
import { useStore } from '../store';
import type { Collection, Data, ID } from '../types';
import { today } from '../lib/dates';
import { describeIntent, intentKind, interpret, type Intent } from '../lib/assistant';
import { inline, type Line } from '../lib/headline';
import { dueTaskReminders } from '../lib/calendar';
import { habitSteps } from '../lib/life';
import { categorize } from '../lib/shopping';
import { askNotifications, notify } from '../lib/notify';
import { joinSpeech, MAX_LISTEN_MS, SILENCE_MS, START_TIMEOUT_MS, transcriptOf } from '../lib/speech';
import { useToast } from './toast';
import { Backdrop } from './sheet';
import { GrowArea, Headline, NameField, Row, Toggle } from './ui';

const OPEN_EVENT = 'antonos:assistentin';

/** Öffnet die Assistentin von überall (Knopf, Suche); `prefill` steht dann schon im Eingabefeld (z. B. „Termin: “). */
export const openAssistant = (prefill?: unknown): void => void window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: typeof prefill === 'string' ? prefill : undefined }));
const RUN_EVENT = 'antonos:assistentin-ausfuehren';
/** Öffnet die Assistentin und trägt `text` gleich ein (z. B. von Siri) – mit Widerrufen im Popup */
export const runInAssistant = (text: string) => window.dispatchEvent(new CustomEvent(RUN_EVENT, { detail: text }));

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const ASSISTANT_SHORTCUT = isMac ? '⌘J' : 'Strg+J';

const EXAMPLES = [
  'Erinnere mich morgen um 8, dass ich den Müll mitnehme',
  'Füge Bananen und Milch zu meiner Einkaufsliste hinzu',
  'Termin Zahnarzt Freitag 10 Uhr',
  'Ich habe 12 € für Pizza ausgegeben',
  'Ich habe heute meditiert',
  'Notiz: Idee für die Hausarbeit',
];

// Spracheingabe (Web Speech API) – fehlt in den TypeScript-Typen
export interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
export const SpeechCtor = (): (new () => Recognition) | undefined => {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

/** „Termin: Zahnarzt. Morgen um 10:00.“ */
function intentLine(intent: Intent, data: Data, t: string): Line {
  const { title, detail } = describeIntent(intent, data.habits, t);
  return [`${intentKind(intent)}: ${inline(title, 60)}${/[?!…]$/.test(title) ? '' : '.'}`, detail ? `${inline(detail, 90)}.` : undefined];
}

interface Done {
  intent: Intent;
  collection: Collection;
  ids: ID[];
  title: string;
  href: string;
  undo: () => void;
}

export type Applied = Omit<Done, 'intent' | 'title'>;
type StoreOps = Pick<ReturnType<typeof useStore>, 'add' | 'update' | 'remove'>;

/** Legt an, was die Assistentin (oder der Gedanke-Dump) verstanden hat – mit Widerrufen */
export function applyIntent(intent: Intent, raw: string, d: Data, { add, update, remove }: StoreOps): Applied {
  let result: Applied;
  switch (intent.kind) {
    case 'task': {
      const id = add('tasks', {
        title: intent.title || raw, courseId: intent.courseId, kind: 'Aufgabe', status: 'offen', priority: intent.priority ?? 'mittel',
        due: intent.due, dueTime: intent.dueTime, evening: intent.evening || undefined, someday: intent.someday || undefined, remind: intent.remind || undefined,
      });
      if (intent.remind) askNotifications();
      result = { collection: 'tasks', ids: [id], href: '#/aufgaben', undo: () => remove('tasks', id) };
      break;
    }
    case 'shopping': {
      const ids = intent.items.map((i) => add('shopping', { name: i.name, amount: i.amount, aisle: categorize(i.name), done: false, added: today() }));
      result = { collection: 'shopping', ids, href: '#/einkauf', undo: () => ids.forEach((id) => remove('shopping', id)) };
      break;
    }
    case 'event': {
      const e = intent.event;
      const id = add('events', {
        title: e.title, note: '', start: e.start, end: e.end, startTime: e.startTime, endTime: e.endTime, priority: e.priority ?? 'mittel',
        repeat: e.repeat ? { freq: e.repeat, until: null } : null, location: e.location, color: null,
      });
      result = { collection: 'events', ids: [id], href: '#/kalender', undo: () => remove('events', id) };
      break;
    }
    case 'habit': {
      const habit = d.habits.find((h) => h.id === intent.habitId)!;
      const log = d.habitLogs.find((l) => l.habitId === habit.id && l.date === intent.date);
      const amount = habit.target ? (intent.amount ?? habitSteps(habit)[0]) : undefined;
      if (log && amount !== undefined) {
        const before = log.amount;
        update('habitLogs', log.id, { amount: Math.round(((log.amount ?? 0) + amount) * 1000) / 1000 });
        result = { collection: 'habitLogs', ids: [log.id], href: '#/gewohnheiten', undo: () => update('habitLogs', log.id, { amount: before }) };
      } else if (log) {
        result = { collection: 'habitLogs', ids: [log.id], href: '#/gewohnheiten', undo: () => undefined };
      } else {
        const id = add('habitLogs', amount !== undefined ? { habitId: habit.id, date: intent.date, amount } : { habitId: habit.id, date: intent.date });
        result = { collection: 'habitLogs', ids: [id], href: '#/gewohnheiten', undo: () => remove('habitLogs', id) };
      }
      break;
    }
    case 'expense': {
      const id = add('transactions', { type: intent.type, description: intent.description, amount: intent.amount, category: intent.category, account: 'Girokonto', date: intent.date });
      result = { collection: 'transactions', ids: [id], href: '#/finanzen', undo: () => remove('transactions', id) };
      break;
    }
    case 'note': {
      const id = add('notes', { title: intent.title, courseId: null, content: intent.content, updated: new Date().toISOString() });
      result = { collection: 'notes', ids: [id], href: `#/notizen/${id}`, undo: () => remove('notes', id) };
      break;
    }
  }
  return result;
}

export const DONE_TITLES: Record<Intent['kind'], string> = {
  task: 'Aufgabe eingetragen',
  shopping: 'Steht auf der Einkaufsliste',
  event: 'Termin eingetragen',
  habit: 'Abgehakt',
  expense: 'Gebucht',
  note: 'Notiz gesichert',
};

/**
 * Assistentin: versteht Sätze wie „Erinnere mich morgen um 8, dass …“ oder
 * „Füge Bananen zu meiner Einkaufsliste hinzu“ (getippt oder gesprochen),
 * legt den passenden Eintrag an und zeigt ihn zum Prüfen, Ändern oder Widerrufen.
 */
export function Assistant() {
  const { data, add, update, remove } = useStore();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState('');
  const recognition = useRef<Recognition | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const canListen = !!SpeechCtor();
  const t = today();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = (e: Event) => {
      const prefill = (e as CustomEvent).detail;
      if (typeof prefill === 'string') setText(prefill);
      setOpen(true);
    };
    const onRun = (e: Event) => {
      const text = String((e as CustomEvent).detail ?? '').trim();
      setOpen(true);
      if (text) setTimeout(() => runRef.current(text), 0);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    window.addEventListener(RUN_EVENT, onRun);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
      window.removeEventListener(RUN_EVENT, onRun);
    };
  }, []);

  useEffect(() => {
    if (open) requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    else {
      stopListening(true);
      setText('');
      setDone(null);
      setProblem('');
    }
  }, [open]);

  const close = () => setOpen(false);

  const run = (raw: string) => {
    const d = dataRef.current;
    const intent = interpret(raw, new Date(), { habits: d.habits, courses: d.courses });
    if (!intent) {
      setText(raw);
      return;
    }
    const result = applyIntent(intent, raw, d, { add, update, remove });
    const title = intent.kind === 'task' && intent.remind ? 'Erinnerung eingetragen' : DONE_TITLES[intent.kind];
    setDone({ ...result, intent, title });
    setText('');
  };

  const runRef = useRef(run);
  runRef.current = run;

  // Zuhören läuft weiter, bis eine Pause von SILENCE_MS kommt oder „Stopp“ gedrückt wird –
  // auch wenn der Browser die Erkennung zwischendurch selbst beendet (dann neu starten).
  const speech = useRef<{ stopped: boolean; cancelled: boolean; heard: string; timer?: ReturnType<typeof setTimeout>; started: number; pending: string; finish?: () => void } | null>(null);

  const stopListening = (cancel = false) => {
    const s = speech.current;
    if (!s) return;
    s.stopped = true;
    s.cancelled ||= cancel;
    clearTimeout(s.timer);
    recognition.current?.stop();
    // Manche Browser melden das Ende nie – dann selbst abschließen
    setTimeout(() => speech.current === s && s.finish?.(), 1500);
  };

  const listen = () => {
    const Ctor = SpeechCtor();
    if (!Ctor) return;
    if (listening) {
      stopListening();
      return;
    }
    const session = { stopped: false, cancelled: false, heard: '', pending: '', started: Date.now(), timer: undefined as ReturnType<typeof setTimeout> | undefined, finish: undefined as (() => void) | undefined };
    speech.current = session;
    const waitFor = (ms: number) => {
      clearTimeout(session.timer);
      session.timer = setTimeout(() => stopListening(), ms);
    };

    const finish = () => {
      if (speech.current !== session) return;
      clearTimeout(session.timer);
      setListening(false);
      recognition.current = null;
      speech.current = null;
      session.heard = joinSpeech(session.heard, session.pending);
      // Gesprochenes sofort ausführen – im Popup lässt es sich prüfen und widerrufen
      if (!session.cancelled && session.heard) run(session.heard);
    };

    session.finish = finish;

    const startRound = () => {
      const rec = new Ctor();
      rec.lang = 'de-DE';
      rec.interimResults = true;
      rec.continuous = true;
      rec.onresult = (e) => {
        const round = transcriptOf(e.results);
        // Beim Beenden zählt auch, was noch vorläufig war
        session.pending = joinSpeech(round.final, round.interim);
        setText(joinSpeech(session.heard, session.pending));
        waitFor(SILENCE_MS);
      };
      rec.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        session.stopped = true;
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setProblem('Das Mikrofon ist nicht erlaubt. Du kannst es in den Einstellungen des Geräts erlauben.');
        else if (e.error === 'network') setProblem('Die Spracherkennung braucht Internet.');
        else setProblem('Das habe ich nicht verstanden. Versuch es noch einmal oder tipp es ein.');
      };
      rec.onend = () => {
        session.heard = joinSpeech(session.heard, session.pending);
        session.pending = '';
        if (!session.stopped && Date.now() - session.started < MAX_LISTEN_MS) {
          try {
            startRound();
            return;
          } catch {
            // dann eben fertig
          }
        }
        finish();
      };
      recognition.current = rec;
      rec.start();
    };

    setProblem('');
    setDone(null);
    setText('');
    setListening(true);
    waitFor(START_TIMEOUT_MS);
    try {
      startRound();
    } catch {
      finish();
    }
  };

  if (!open) return null;

  const preview = text.trim() ? interpret(text, new Date(), { habits: data.habits, courses: data.courses }) : null;
  const submit = () => text.trim() && run(text);

  return (
    <Backdrop onClose={close}>
      <div className="modal write" role="dialog" aria-modal="true" aria-label="Eintragen">
        <form className="write-field" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <GrowArea
            areaRef={input}
            value={text}
            onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              submit();
            }}
            placeholder={listening ? 'Ich höre zu …' : done ? 'Noch etwas?' : 'Was steht an?'}
            aria-label="Was soll ich eintragen?"
            autoComplete="off"
            enterKeyHint="send"
          />
          {canListen && (
            <button type="button" className={`write-mic ${listening ? 'selected' : ''}`} onClick={listen} aria-label={listening ? 'Zuhören beenden' : 'Sprechen'} title={listening ? 'Zuhören beenden' : 'Sprechen'}>
              {listening ? <Square size={18} fill="currentColor" aria-hidden="true" /> : <Mic size={22} aria-hidden="true" />}
            </button>
          )}
          {(!listening || !canListen) && <button type="submit" className="write-go" disabled={!preview} aria-label="Eintragen"><Check size={24} strokeWidth={2.2} aria-hidden="true" /></button>}
        </form>
        {problem && <p className="note danger" role="alert">{problem}</p>}
        {listening && !text && <div className="loading" role="status" aria-label="Ich höre zu. Eine Pause beendet es." />}
        {preview && <Headline as="p" text={intentLine(preview, data, t)} className="still" />}
        {done && !preview && !listening && <Confirmation done={done} onUndo={() => { done.undo(); setDone(null); }} onOpen={() => { close(); location.hash = done.href; }} onClose={close} />}
        {!preview && !done && !listening && (
          <>
            <ul className="examples">
              {EXAMPLES.map((x) => <li key={x}><button type="button" onClick={() => { setText(x); input.current?.focus({ preventScroll: true }); }}>{x}</button></li>)}
            </ul>
            <ul className="list write-more">
              <Row icon={<Brain size={22} aria-hidden="true" />} title="Mehrere Dinge auf einmal" sub="Red drauflos, Daywerk sortiert es." onClick={() => { close(); window.dispatchEvent(new CustomEvent('antonos:gedanken')); }} />
            </ul>
            {!canListen && <p className="note">Sprechen geht mit dem Mikrofon der Tastatur.</p>}
          </>
        )}
      </div>
    </Backdrop>
  );
}

/** Nach dem Anlegen: was eingetragen wurde, gleich hier änderbar */
function Confirmation({ done, onUndo, onOpen, onClose }: { done: Done; onUndo: () => void; onOpen: () => void; onClose: () => void }) {
  const { data, update } = useStore();
  const gone = !(data[done.collection] as { id: ID }[]).some((x) => done.ids.includes(x.id));
  const id = done.ids[0];

  let fields: ReactNode = null;
  let then: string | undefined;
  if (done.collection === 'tasks') {
    const task = data.tasks.find((x) => x.id === id);
    if (task)
      fields = (
        <>
          <NameField label="Titel" value={task.title} onChange={(title) => update('tasks', task.id, { title })} />
          <label>Tag<input type="date" value={task.due ?? ''} onChange={(e) => update('tasks', task.id, { due: e.target.value || null })} /></label>
          <label>Uhrzeit<input type="time" value={task.dueTime ?? ''} onChange={(e) => update('tasks', task.id, { dueTime: e.target.value })} disabled={!task.due} /></label>
          <Toggle title="Erinnern" text={task.due && task.dueTime ? undefined : 'Braucht Tag und Uhrzeit'} on={!!task.remind} disabled={!task.due || !task.dueTime} onChange={(remind) => { update('tasks', task.id, { remind }); if (remind) askNotifications(); }} />
        </>
      );
  } else if (done.collection === 'events') {
    const ev = data.events.find((x) => x.id === id);
    if (ev)
      fields = (
        <>
          <NameField label="Titel" value={ev.title} onChange={(title) => update('events', ev.id, { title })} />
          <label>Tag<input type="date" value={ev.start} onChange={(e) => e.target.value && update('events', ev.id, { start: e.target.value })} /></label>
          <label>Beginn<input type="time" value={ev.startTime} onChange={(e) => update('events', ev.id, { startTime: e.target.value })} /></label>
          <label>Ende<input type="time" value={ev.endTime} onChange={(e) => update('events', ev.id, { endTime: e.target.value })} /></label>
          <label>Ort<input value={ev.location ?? ''} onChange={(e) => update('events', ev.id, { location: e.target.value })} /></label>
        </>
      );
  } else if (done.collection === 'shopping') {
    fields = data.shopping
      .filter((x) => done.ids.includes(x.id))
      .map((item) => (
        <div className="write-item" key={item.id}>
          <input value={item.name} aria-label="Was" onChange={(e) => update('shopping', item.id, { name: e.target.value, aisle: categorize(e.target.value) })} />
          <input value={item.amount} placeholder="Menge" aria-label={`Menge von ${item.name}`} onChange={(e) => update('shopping', item.id, { amount: e.target.value })} />
        </div>
      ));
  } else if (done.collection === 'transactions') {
    const tx = data.transactions.find((x) => x.id === id);
    if (tx)
      fields = (
        <>
          <NameField label="Beschreibung" value={tx.description} placeholder={tx.type === 'Ausgabe' ? 'Wofür?' : 'Woher?'} onChange={(description) => update('transactions', tx.id, { description })} />
          <label>Betrag in Euro<input type="number" inputMode="decimal" step="0.01" min="0" value={tx.amount} onChange={(e) => Number(e.target.value) > 0 && update('transactions', tx.id, { amount: Number(e.target.value) })} /></label>
          <label>Kategorie<input value={tx.category} onChange={(e) => update('transactions', tx.id, { category: e.target.value })} /></label>
          <label>Tag<input type="date" value={tx.date} onChange={(e) => e.target.value && update('transactions', tx.id, { date: e.target.value })} /></label>
        </>
      );
  } else if (done.collection === 'notes') {
    const note = data.notes.find((x) => x.id === id);
    if (note)
      fields = (
        <>
          <NameField label="Titel" value={note.title} onChange={(title) => update('notes', note.id, { title })} />
          <label>Text<GrowArea rows={3} value={note.content} onChange={(e) => update('notes', note.id, { content: e.target.value, updated: new Date().toISOString() })} /></label>
        </>
      );
  } else if (done.collection === 'habitLogs') {
    const log = data.habitLogs.find((x) => x.id === id);
    const habit = data.habits.find((h) => h.id === log?.habitId);
    if (log && habit)
      then = habit.target
        ? `${habit.name}, ${(log.amount ?? 0).toLocaleString('de-DE')} von ${habit.target.toLocaleString('de-DE')} ${habit.unit ?? ''}`.trim() + '.'
        : `${habit.name}.`;
  }

  return (
    <div className="write-done" role="status">
      <Headline as="p" text={[gone ? 'Nicht mehr da.' : `${done.title}.`, gone ? undefined : then]} />
      {!gone && fields && <div className="fields">{fields}</div>}
      {!gone && <button type="button" className="row-button ruled" onClick={onOpen}>Ansehen</button>}
      <div className="grid-2 fixed">
        <button type="button" onClick={onUndo} disabled={gone}>Widerrufen</button>
        <button type="button" className="primary" onClick={onClose}>Fertig</button>
      </div>
    </div>
  );
}

const TASK_REMINDED_KEY = 'antonos:aufgaben-erinnert';

/** Meldet sich zur Uhrzeit von Aufgaben mit Erinnerung (Mitteilung oder Hinweis in der App). */
export function useTaskReminders() {
  const { data } = useStore();
  const { show } = useToast();
  const ref = useRef(data.tasks);
  ref.current = data.tasks;
  useEffect(() => {
    const check = () => {
      let doneIds: string[] = [];
      try {
        doneIds = JSON.parse(localStorage.getItem(TASK_REMINDED_KEY) ?? '[]');
      } catch {
        doneIds = [];
      }
      const due = dueTaskReminders(ref.current, new Date()).filter((x) => !doneIds.includes(`${x.id}@${x.due}T${x.dueTime}`));
      if (due.length === 0) return;
      for (const task of due) {
        notify(`🔔 ${task.title}`, `Erinnerung · ${task.dueTime} Uhr`, `task-${task.id}`).then((ok) => {
          if (!ok) show(task.title, { label: 'Aufgaben', run: () => (location.hash = '#/aufgaben') }, 10000);
        });
      }
      try {
        localStorage.setItem(TASK_REMINDED_KEY, JSON.stringify([...doneIds, ...due.map((x) => `${x.id}@${x.due}T${x.dueTime}`)].slice(-200)));
      } catch {
        // dann eben ohne Merken
      }
    };
    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, [show]);
}
