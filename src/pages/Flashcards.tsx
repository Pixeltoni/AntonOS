import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Pencil, Trash2, WandSparkles } from 'lucide-react';
import { useStore } from '../store';
import type { Card, ID } from '../types';
import { shortDay, today } from '../lib/dates';
import { amount, word } from '../lib/headline';
import { isDue, review, START_EASE, type Rating } from '../lib/srs';
import { cardsLine, cardStage, intervalLabel } from '../lib/studium';
import { tap } from '../lib/haptics';
import { CourseSelect, Empty, GrowArea, Meter, PageHeader, Panel, ProgressPie, Stat } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { Full, FullDone } from '../components/full';
import { useDecide } from '../components/decide';
import { SlideCardsSheet } from '../components/slidecards';
import { usePressMenu } from '../components/pressmenu';
import { useDelete } from '../components/undo';

const RATINGS: { rating: Rating; label: string }[] = [
  { rating: 'nochmal', label: 'Nochmal' },
  { rating: 'schwer', label: 'Schwer' },
  { rating: 'gut', label: 'Gut' },
  { rating: 'leicht', label: 'Leicht' },
];
const STAGES = { neu: ['Neu', 0], lernen: ['Am Lernen', 0.5], sitzt: ['Sitzt', 1] } as const;

/**
 * Eine Runde: erst die Frage, ein Tipp zeigt die Antwort, dann wie gut es ging.
 * Nach rechts wischen heißt „Gut“, nach links „Nochmal“; am Computer Leertaste und 1 bis 4.
 */
function Session({ queue, onDone }: { queue: Card[]; onDone: () => void }) {
  const { data, update } = useStore();
  const [ids] = useState(() => queue.map((c) => c.id));
  const [index, setIndex] = useState(0);
  const [again, setAgain] = useState<ID[]>([]);
  const [shown, setShown] = useState(false);
  const [leaving, setLeaving] = useState<'heute' | 'spaeter' | null>(null);
  const t = today();
  const order = [...ids, ...again];
  const card = data.cards.find((c) => c.id === order[index]);

  const rate = (rating: Rating) => {
    if (!card || leaving) return;
    tap();
    setLeaving(rating === 'nochmal' ? 'spaeter' : 'heute');
    window.setTimeout(() => {
      update('cards', card.id, review(card, rating, t));
      // Vergessene Karten kommen in dieser Runde noch einmal dran
      if (rating === 'nochmal') setAgain((a) => [...a, card.id]);
      setShown(false);
      setIndex((i) => i + 1);
      setLeaving(null);
    }, 240);
  };
  const { dx, handlers } = useDecide((right) => rate(right ? 'gut' : 'nochmal'), shown);
  const latest = useRef({ rate, shown });
  latest.current = { rate, shown };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return;
      if (!latest.current.shown && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        setShown(true);
      } else if (latest.current.shown && RATINGS[Number(e.key) - 1]) latest.current.rate(RATINGS[Number(e.key) - 1].rating);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Karte inzwischen gelöscht (anderes Gerät): weiter mit der nächsten
  useEffect(() => {
    if (!card && index < order.length) setIndex((i) => i + 1);
  }, [card, index, order.length]);

  if (!card) {
    if (index < order.length) return null;
    return <FullDone label="Lernkarten" onClose={onDone} text={['Geschafft.', `${amount(ids.length, 'Karte', 'Karten')} wiederholt${again.length ? `, ${again.length === 1 ? 'eine' : again.length < 13 ? word(again.length).toLowerCase() : again.length} davon noch einmal` : ''}.`]} />;
  }
  const course = data.courses.find((c) => c.id === card.courseId);
  return (
    <Full label="Lernkarten" onClose={onDone} corner={<span className="travel" style={{ ['--p']: index / order.length } as CSSProperties} role="img" aria-label={`Karte ${index + 1} von ${order.length}`} />}>
      <div className="full-page">
        <p className="note">{course?.name ?? 'Ohne Kurs'}</p>
        <div
          key={index} className={`decide flash ${shown ? 'open' : ''} ${leaving ? `to-${leaving}` : ''} ${dx ? 'grabbed' : ''}`}
          style={{ ['--x']: `${dx}px` } as CSSProperties} {...handlers} onClick={() => setShown(true)}
        >
          <h2 className={card.front.length > 110 ? 'long' : ''}>{card.front}</h2>
          {shown && <p className={card.back.length > 160 ? 'long' : ''}>{card.back}</p>}
          <span className="decide-mark" aria-hidden="true">{dx > 40 ? 'Gut' : dx < -40 ? 'Nochmal' : ''}</span>
        </div>
        <div className="full-foot">
          {shown ? (
            <div className="rates" role="group" aria-label="Wie gut ging es?">
              {RATINGS.map((r, i) => (
                <button key={r.rating} type="button" className={r.rating === 'gut' ? 'primary' : ''} title={`Taste ${i + 1}`} onClick={() => rate(r.rating)}>
                  <strong>{r.label}</strong><small>{r.rating === 'nochmal' ? 'gleich' : intervalLabel(review(card, r.rating, t).interval)}</small>
                </button>
              ))}
            </div>
          ) : <button type="button" className="primary" onClick={() => setShown(true)}>Antwort zeigen</button>}
        </div>
      </div>
    </Full>
  );
}

/** Karte schreiben oder ändern. Neue: das Blatt bleibt offen für die nächste. */
function CardSheet({ card, courseId, onClose }: { card?: Card; courseId: ID | null; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const first = useRef<HTMLTextAreaElement>(null);
  const [course, setCourse] = useState<ID | null>(card ? card.courseId : courseId);
  const [front, setFront] = useState(card?.front ?? '');
  const [back, setBack] = useState(card?.back ?? '');
  const [made, setMade] = useState(0);
  const save = () => {
    const text = { courseId: course, front: front.trim(), back: back.trim() };
    if (card) {
      update('cards', card.id, text);
      return onClose();
    }
    add('cards', { ...text, interval: 0, ease: START_EASE, reps: 0, lapses: 0, due: today() });
    setFront('');
    setBack('');
    setMade((n) => n + 1);
    first.current?.focus({ preventScroll: true });
  };
  return (
    <Sheet title={card ? 'Karte' : 'Neue Karte'} submitLabel={card ? 'Sichern' : 'Hinzufügen'} submitDisabled={!front.trim() || !back.trim()} onSubmit={save} onClose={onClose}>
      <label className="name-field"><span>Frage</span><GrowArea areaRef={first} autoFocus={!card} placeholder="Frage oder Begriff" value={front} onChange={(e) => setFront(e.target.value)} /></label>
      <label>Antwort<GrowArea placeholder="So würdest du es erklären" value={back} onChange={(e) => setBack(e.target.value)} /></label>
      <label>Kurs<CourseSelect value={course} onChange={setCourse} /></label>
      {!card && <p className="note" aria-live="polite">{made > 0 ? `${amount(made, 'Karte', 'Karten')} angelegt. Du kannst gleich die nächste schreiben.` : 'Tipp: In Notizen werden Zeilen wie „Begriff: Erklärung“ auf Wunsch von selbst zu Karten.'}</p>}
      {card && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('cards', card.id, 'Karte'); }}>Karte löschen</button>}
    </Sheet>
  );
}

function CardList({ cards }: { cards: Card[] }) {
  const { data } = useStore();
  const del = useDelete();
  const menu = usePressMenu();
  const [open, setOpen] = useState<ID | null>(null);
  const t = today();
  const edited = data.cards.find((c) => c.id === open);
  return (
    <>
      <ul className="list" style={{ ['--inset']: '32px' } as CSSProperties}>
        {cards.map((c) => {
          const [stage, share] = STAGES[cardStage(c)];
          return (
            <li key={c.id} {...menu.press(() => ({
              title: c.front, detail: c.back,
              entries: [
                { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setOpen(c.id) },
                { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('cards', c.id, 'Karte') },
              ],
            }))}>
              <button type="button" className="row-button" onClick={() => setOpen(c.id)}>
                <span title={stage}><ProgressPie share={share} /></span>
                <span className="grow"><strong>{c.front}</strong><small className="one-line">{c.back}</small></span>
                <span className="value">{isDue(c, t) ? 'fällig' : shortDay(c.due, t)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {menu.element}
      {edited && <CardSheet key={edited.id} card={edited} courseId={edited.courseId} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Alle Stapel, oder einer davon (`courseId`, „ohne“ für Karten ohne Kurs) */
export function Flashcards({ courseId }: { courseId: ID | 'ohne' | null }) {
  const { data } = useStore();
  const [session, setSession] = useState<Card[] | null>(null);
  const [sheet, setSheet] = useState<'neu' | 'folien' | null>(null);
  const [query, setQuery] = useState('');
  const t = today();
  const deck = courseId ? data.courses.find((c) => c.id === courseId) : undefined;
  const known = !courseId || courseId === 'ohne' || deck;
  if (!known) return <Empty>Den Kurs gibt es nicht mehr. <a href="#/lernen">Zu allen Karten</a></Empty>;

  const inDeck = courseId ? data.cards.filter((c) => (courseId === 'ohne' ? c.courseId === null : c.courseId === courseId)) : data.cards;
  const due = inDeck.filter((c) => isDue(c, t));
  const name = deck?.name ?? (courseId ? 'Ohne Kurs' : undefined);
  const decks = [...data.courses.map((c) => ({ id: c.id, name: c.name })), ...(data.cards.some((c) => c.courseId === null) ? [{ id: 'ohne', name: 'Ohne Kurs' }] : [])]
    .map((d) => {
      const cards = data.cards.filter((c) => (d.id === 'ohne' ? c.courseId === null : c.courseId === d.id));
      return { ...d, total: cards.length, due: cards.filter((c) => isDue(c, t)).length, firm: cards.filter((c) => cardStage(c) === 'sitzt').length };
    });
  const q = query.trim().toLowerCase();
  const list = inDeck.filter((c) => !q || `${c.front} ${c.back}`.toLowerCase().includes(q)).sort((a, b) => a.due.localeCompare(b.due));
  const stage = (s: keyof typeof STAGES) => inDeck.filter((c) => cardStage(c) === s).length;

  return (
    <>
      <PageHeader
        title={name ?? 'Lernkarten'} headline={cardsLine(inDeck, t, name)}
        actions={(
          <>
            <button type="button" className="round" onClick={() => setSheet('folien')} aria-label="Karten aus Folien erstellen" title="Karten aus Folien erstellen"><WandSparkles size={20} aria-hidden="true" /></button>
            <AddButton label="Neue Karte" onClick={() => setSheet('neu')} />
          </>
        )}
      />
      {due.length > 0 && <button type="button" className="primary wide" onClick={() => setSession([...due].sort(() => Math.random() - 0.5))}>Lernen</button>}
      {!courseId && decks.some((d) => d.total > 0) && (
        <ul className="meters">
          {decks.map((d) => <Meter key={d.id} name={d.name} text={d.due ? `${d.due} fällig` : d.total ? `${d.firm} von ${d.total} sitzen` : 'noch keine'} share={d.total ? d.firm / d.total : 0} href={`#/lernen/${d.id}`} />)}
        </ul>
      )}
      {courseId && inDeck.length > 0 && (
        <div className="stats three">
          <Stat label="Neu" value={stage('neu')} />
          <Stat label="Am Lernen" value={stage('lernen')} />
          <Stat label="Sitzt" value={stage('sitzt')} />
        </div>
      )}
      {inDeck.length > 0 && (
        <Panel title={courseId ? 'Karten' : 'Suchen'}>
          <label className="search-field"><input type="search" placeholder="Frage oder Antwort" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Karten durchsuchen" /></label>
          {(courseId || q) && (list.length ? <CardList cards={list} /> : <Empty>Dazu gibt es keine Karte.</Empty>)}
        </Panel>
      )}
      {session && <Session queue={session} onDone={() => setSession(null)} />}
      {sheet === 'folien' && <SlideCardsSheet courseId={deck?.id ?? null} onClose={() => setSheet(null)} />}
      {sheet === 'neu' && <CardSheet courseId={deck?.id ?? null} onClose={() => setSheet(null)} />}
    </>
  );
}
