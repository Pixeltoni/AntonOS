import { useState } from 'react';
import { Check, Pencil, Play, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { Media as MediaItem, MediaKind, MediaStatus } from '../types';
import { amount, inline, word, type Line } from '../lib/headline';
import { Cover, ImageInput, Stars } from '../components/widgets';
import { Choice, Empty, Field, NameField, PageHeader, Panel } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { usePressMenu } from '../components/pressmenu';
import { useDelete } from '../components/undo';

const STATUSES: [MediaStatus, string][] = [['läuft', 'Läuft'], ['geplant', 'Geplant'], ['fertig', 'Fertig'], ['abgebrochen', 'Abgebrochen']];
export const WATCH_KINDS: MediaKind[] = ['Serie', 'Film'];
export const READ_KINDS: MediaKind[] = ['Buch', 'Hörbuch'];
const EMOJI: Record<MediaKind, string> = { Serie: '📺', Film: '🎬', Buch: '📖', Hörbuch: '🎧' };
const PROGRESS: Record<MediaKind, string> = { Serie: 'Staffel 2, Folge 5', Film: '45 Minuten', Buch: 'Seite 120', Hörbuch: 'Kapitel 7' };

type Draft = Omit<MediaItem, 'id'>;

function MediaSheet({ item, kind, onClose }: { item?: MediaItem; kind: MediaKind; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const kinds = WATCH_KINDS.includes(kind) ? WATCH_KINDS : READ_KINDS;
  const [m, setM] = useState<Draft>(item ?? { kind, title: '', creator: '', cover: '', status: 'geplant', rating: 0, progress: '' });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setM((x) => ({ ...x, [k]: v }));
  const save = () => {
    const clean = { ...m, title: m.title.trim(), creator: m.creator.trim(), progress: m.progress.trim() };
    if (item) update('media', item.id, clean);
    else add('media', clean);
    onClose();
  };
  return (
    <Sheet title={item ? item.kind : kinds.join(' oder ')} submitLabel={item ? 'Sichern' : 'Hinzufügen'} submitDisabled={!m.title.trim()} onSubmit={save} onClose={onClose}>
      <Choice label="Art" value={m.kind} onChange={(v) => set('kind', v)} options={kinds.map((k) => [k, k] as const)} />
      <NameField label="Titel" value={m.title} onChange={(v) => set('title', v)} placeholder={m.kind === 'Serie' ? 'Dark' : m.kind === 'Film' ? 'Arrival' : 'Die Verwandlung'} autoFocus={!item} />
      <label>{kinds === WATCH_KINDS ? 'Läuft bei' : 'Von'}<input placeholder={kinds === WATCH_KINDS ? 'Netflix' : 'Franz Kafka'} value={m.creator} onChange={(e) => set('creator', e.target.value)} /></label>
      <label>Stand<select value={m.status} onChange={(e) => set('status', e.target.value as MediaStatus)}>{STATUSES.map(([s, name]) => <option key={s} value={s}>{name}</option>)}</select></label>
      <label>So weit bist du<input placeholder={PROGRESS[m.kind]} value={m.progress} onChange={(e) => set('progress', e.target.value)} /></label>
      <Field title="Bewertung"><Stars value={m.rating} onChange={(rating) => set('rating', rating)} /></Field>
      <Field title="Cover" wrap><ImageInput value={m.cover} onChange={(v) => set('cover', v)} label="Cover" /></Field>
      {item && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('media', item.id, `„${item.title}“`); }}>Löschen</button>}
    </Sheet>
  );
}

/** Cover mit Titel; antippen öffnet das Blatt, halten bietet den nächsten Schritt an */
export function MediaCard({ item }: { item: MediaItem }) {
  const { update } = useStore();
  const del = useDelete();
  const menu = usePressMenu();
  const [open, setOpen] = useState(false);
  const text = item.status === 'läuft' ? item.progress || item.creator : item.creator || item.kind;
  return (
    <>
      <button
        type="button" onClick={() => setOpen(true)}
        {...menu.press(() => ({
          title: item.title, hint: [item.creator, item.progress].filter(Boolean).join(', '),
          entries: [
            ...(item.status !== 'läuft' ? [{ label: 'Läuft jetzt', icon: <Play size={22} />, run: () => update('media', item.id, { status: 'läuft' }) }] : []),
            ...(item.status !== 'fertig' ? [{ label: 'Fertig', icon: <Check size={22} />, run: () => update('media', item.id, { status: 'fertig' }) }] : []),
            { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setOpen(true) },
            { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('media', item.id, `„${item.title}“`) },
          ],
        }))}
      >
        <Cover src={item.cover} emoji={EMOJI[item.kind]} className="poster" />
        <strong>{item.title}</strong>
        {text && <small>{text}</small>}
        {item.rating > 0 && item.status !== 'läuft' && <Stars value={item.rating} />}
      </button>
      {menu.element}
      {open && <MediaSheet item={item} kind={item.kind} onClose={() => setOpen(false)} />}
    </>
  );
}

/** „The Office läuft. Drei Serien und Filme warten noch.“ */
function mediaLine(items: MediaItem[], watch: boolean): Line {
  const running = items.filter((m) => m.status === 'läuft');
  const waiting = items.filter((m) => m.status === 'geplant').length;
  if (!items.length) return [watch ? 'Noch nichts zu schauen.' : 'Noch nichts zu lesen.', 'Merk dir, was dir empfohlen wird.'];
  const rest = waiting ? `${word(waiting)} ${waiting === 1 ? 'wartet' : 'warten'} noch.` : 'Danach ist die Liste leer.';
  if (running.length === 1) return [`${inline(running[0].title)} läuft.`, running[0].progress ? `Du bist bei ${running[0].progress}.` : rest];
  if (running.length) return [`${word(running.length)} laufen gerade.`, rest];
  return [waiting ? `${amount(waiting, watch ? 'Titel wartet' : 'Buch wartet', watch ? 'Titel warten' : 'Bücher warten', '')}.` : 'Alles geschaut.', waiting ? 'Such dir eins aus.' : undefined];
}

export function MediaPage({ mode }: { mode: 'schauen' | 'lesen' }) {
  const { data } = useStore();
  const watch = mode === 'schauen';
  const kinds = watch ? WATCH_KINDS : READ_KINDS;
  const [adding, setAdding] = useState(false);
  const items = data.media.filter((m) => kinds.includes(m.kind));
  const groups = STATUSES.map(([s, name]) => ({ name, items: items.filter((m) => m.status === s) })).filter((g) => g.items.length);
  return (
    <>
      <PageHeader title={watch ? 'Watchlist' : 'Leseliste'} headline={mediaLine(items, watch)} actions={<AddButton label={watch ? 'Serie oder Film hinzufügen' : 'Buch hinzufügen'} onClick={() => setAdding(true)} />} />
      {groups.length === 0 && <Empty>Oben rechts legst du den ersten Titel an.</Empty>}
      {groups.map((g) => (
        <Panel key={g.name} title={g.name}><div className="gallery posters">{g.items.map((m) => <MediaCard key={m.id} item={m} />)}</div></Panel>
      ))}
      {adding && <MediaSheet kind={kinds[0]} onClose={() => setAdding(false)} />}
    </>
  );
}
