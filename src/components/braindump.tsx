/**
 * Gedanken-Dump (Vorbild Todoist Ramble): eine Minute drauflosreden oder tippen, die
 * Supabase-Funktion „gedanken“ (Claude) zerlegt es in Aufgaben, Termine, Einkauf, Ausgaben,
 * Gewohnheiten und Notizen. Man hakt ab, was übernommen wird; angelegt wird über `applyIntent`
 * der Assistentin. Logik ohne React in lib/braindump.ts.
 */
import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { useStore } from '../store';
import { today } from '../lib/dates';
import { describeIntent, intentKind, type Intent } from '../lib/assistant';
import { amount } from '../lib/headline';
import { dumpError, dumpRequest, MAX_DUMP_CHARS, mergeHabitIntents, parseDump } from '../lib/braindump';
import { joinSpeech, transcriptOf } from '../lib/speech';
import { SUPABASE_KEY, SUPABASE_URL, supabase } from '../lib/cloud';
import { askNotifications } from '../lib/notify';
import { applyIntent, SpeechCtor, type Applied, type Recognition } from './assistant';
import { Sheet } from './sheet';
import { useToast } from './toast';
import { CheckMark, GrowArea } from './ui';

const OPEN_EVENT = 'antonos:gedanken';
/** Öffnet den Gedanken-Dump (optional gleich mit Text, z. B. aus Siri) */
export const openBrainDump = (text?: string) => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: typeof text === 'string' ? text : undefined }));

/** Höchstens so lange am Stück zuhören (ms) */
const MAX_LISTEN_MS = 5 * 60_000;

type Phase = 'eingabe' | 'sortiere' | 'liste';

async function sortText(text: string, ctx: Parameters<typeof dumpRequest>[2], signal: AbortSignal): Promise<{ intents?: Intent[]; error?: string }> {
  const { data: auth } = await supabase.auth.getSession();
  const token = auth.session?.access_token;
  if (!token) return { error: dumpError('nicht_angemeldet') };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/gedanken`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(dumpRequest(text, new Date(), ctx)),
      signal,
    });
    const json = (await res.json().catch(() => null)) as { fehler?: string } | null;
    if (!res.ok || !json || json.fehler) return { error: dumpError(json?.fehler, res.status) };
    return { intents: parseDump(json, ctx, today()) };
  } catch {
    if (signal.aborted) return { error: 'Abgebrochen.' };
    return { error: dumpError(undefined) };
  }
}

export function BrainDump() {
  const { data, add, update, remove } = useStore();
  const { show } = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>('eingabe');
  const [items, setItems] = useState<Intent[]>([]);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [problem, setProblem] = useState('');
  const [listening, setListening] = useState(false);
  const rec = useRef<{ r: Recognition | null; stopped: boolean; heard: string; started: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const canListen = !!SpeechCtor();
  const t = today();

  const stopListening = () => {
    const s = rec.current;
    if (!s) return;
    s.stopped = true;
    s.r?.stop();
    rec.current = null;
    setListening(false);
  };

  useEffect(() => {
    const onOpen = (e: Event) => {
      const prefill = (e as CustomEvent).detail;
      setText(typeof prefill === 'string' ? prefill : '');
      setPhase('eingabe');
      setItems([]);
      setProblem('');
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) {
      stopListening();
      abort.current?.abort();
    }
  }, [open]);

  const listen = () => {
    const Ctor = SpeechCtor();
    if (!Ctor) return;
    if (listening) return stopListening();
    const session = { r: null as Recognition | null, stopped: false, heard: text.trim(), started: Date.now() };
    rec.current = session;
    // Weiterhören, auch wenn der Browser die Erkennung zwischendurch selbst beendet
    const round = () => {
      const r = new Ctor();
      r.lang = 'de-DE';
      r.interimResults = true;
      r.continuous = true;
      let pending = '';
      r.onresult = (e) => {
        const res = transcriptOf(e.results);
        pending = joinSpeech(res.final, res.interim);
        setText(joinSpeech(session.heard, pending));
      };
      r.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        session.stopped = true;
        setProblem(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Das Mikrofon ist nicht erlaubt. Du kannst es in den Einstellungen des Geräts erlauben.' : 'Die Spracherkennung hat nicht geklappt. Du kannst auch tippen oder das Diktieren der Tastatur nehmen.');
      };
      r.onend = () => {
        session.heard = joinSpeech(session.heard, pending);
        if (!session.stopped && rec.current === session && Date.now() - session.started < MAX_LISTEN_MS) {
          try {
            round();
            return;
          } catch {
            // dann fertig
          }
        }
        if (rec.current === session) {
          rec.current = null;
          setListening(false);
        }
      };
      session.r = r;
      r.start();
    };
    setProblem('');
    setListening(true);
    try {
      round();
    } catch {
      setListening(false);
      rec.current = null;
    }
  };

  const sort = async () => {
    stopListening();
    const raw = text.trim();
    if (!raw) return;
    setProblem('');
    setPhase('sortiere');
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    const d = dataRef.current;
    const res = await sortText(raw, { habits: d.habits, courses: d.courses }, ctrl.signal);
    if (ctrl.signal.aborted) return;
    if (res.error || !res.intents) {
      setProblem(res.error ?? dumpError(undefined));
      setPhase('eingabe');
      return;
    }
    if (!res.intents.length) {
      setProblem('Darin habe ich nichts zum Eintragen gefunden. Sag es etwas genauer, zum Beispiel „morgen Blatt abgeben“.');
      setPhase('eingabe');
      return;
    }
    setItems(res.intents);
    setPicked(res.intents.map(() => true));
    setPhase('liste');
  };

  const takeOver = () => {
    const d = dataRef.current;
    const done: Applied[] = [];
    // Gleiche Gewohnheit am selben Tag zusammen, sonst ginge jeder Eintrag vom selben Stand aus
    for (const intent of mergeHabitIntents(items.filter((_, i) => picked[i]))) done.push(applyIntent(intent, text, d, { add, update, remove }));
    if (items.some((x, i) => picked[i] && x.kind === 'task' && x.remind)) askNotifications();
    setOpen(false);
    show(`${amount(done.length, 'Eintrag', 'Einträge', '')} übernommen`, { label: 'Widerrufen', run: () => done.forEach((x) => x.undo()) });
  };

  if (!open) return null;
  const count = picked.filter(Boolean).length;

  if (phase === 'liste')
    return (
      <Sheet
        title={`${amount(items.length, 'Eintrag', 'Einträge', '')} gefunden`}
        onClose={() => setOpen(false)}
        onSubmit={takeOver}
        submitLabel={count === items.length ? 'Alles übernehmen' : `${count} übernehmen`}
        submitDisabled={count === 0}
      >
        <ul className="list" style={{ ['--inset' as string]: '42px' }}>
          {items.map((intent, i) => {
            const { title, detail } = describeIntent(intent, data.habits, t);
            return (
              <li key={i}>
                <button type="button" className="row-button" role="checkbox" aria-checked={picked[i]} onClick={() => setPicked((p) => p.map((x, j) => (j === i ? !x : x)))}>
                  <CheckMark on={picked[i]} />
                  <span className="grow"><strong>{title}</strong><small className="clamp">{[intentKind(intent), detail.replace(/^(Heute|Morgen|Gestern|Irgendwann|Ohne|Kommt)(?= |$)/, (w) => w.toLowerCase())].filter(Boolean).join(', ')}</small></span>
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="row-button ruled" onClick={() => setPhase('eingabe')}>Text ändern</button>
      </Sheet>
    );

  const sorting = phase === 'sortiere';
  return (
    <Sheet title="Was geht dir durch den Kopf?" onClose={() => setOpen(false)} onSubmit={sort} submitLabel={sorting ? 'Wird sortiert …' : 'Sortieren'} submitDisabled={!text.trim() || sorting}>
      <GrowArea
        className="dump-text"
        value={text}
        maxLength={MAX_DUMP_CHARS}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        placeholder="Morgen Mathe-Blatt abgeben, Freitag um acht Kino mit Lea, wir brauchen Milch und Eier, gestern zwölf Euro Mensa …"
        aria-label="Was dir durch den Kopf geht"
        disabled={sorting}
      />
      {(listening || sorting) && <div className="loading" role="status" aria-label={sorting ? 'Wird sortiert' : 'Ich höre zu'} />}
      {problem && <p className="note danger" role="alert">{problem}</p>}
      {canListen && !sorting && (
        <button type="button" className={`with-icon dump-mic ${listening ? 'selected' : ''}`} onClick={listen}>
          {listening ? <Square size={16} fill="currentColor" aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}{listening ? 'Fertig geredet' : 'Drauflosreden'}
        </button>
      )}
      <p className="note">
        {canListen ? '' : 'Sprechen geht mit dem Mikrofon der Tastatur. '}
        Daywerk macht daraus Aufgaben, Termine, Einkauf, Ausgaben und Notizen. Das geht nur mit Internet und Anmeldung, bis zu 30 Mal am Tag, zusammen mit den Lernkarten.
      </p>
    </Sheet>
  );
}
