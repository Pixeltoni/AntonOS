import { useState } from 'react';
import { ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { Album } from '../types';
import { dayMonth, parseDate, today } from '../lib/dates';
import { amount, inline } from '../lib/headline';
import { safeHttpUrl } from '../lib/life';
import { Cover, ImageInput } from '../components/widgets';
import { Field, GrowArea, NameField, PageHeader, Panel, Row } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { usePressMenu } from '../components/pressmenu';
import { useDelete } from '../components/undo';

const linkOf = (a: Pick<Album, 'description'>) => (/^https?:\/\//.test(a.description.trim()) ? safeHttpUrl(a.description.trim()) : null);

/** Album als Bild mit Titel und Tag; antippen öffnet es */
export function AlbumCard({ album }: { album: Album }) {
  const del = useDelete();
  const menu = usePressMenu();
  const [open, setOpen] = useState(false);
  const link = linkOf(album);
  return (
    <>
      <button
        type="button" onClick={() => setOpen(true)}
        {...menu.press(() => ({
          title: album.title, hint: dayMonth(album.date, today()), detail: link ? undefined : album.description || undefined,
          entries: [
            ...(link ? [{ label: 'Fotos öffnen', icon: <ExternalLink size={22} />, run: () => void window.open(link, '_blank', 'noopener') }] : []),
            { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setOpen(true) },
            { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => del('albums', album.id, `„${album.title}“`) },
          ],
        }))}
      >
        <Cover src={album.cover} emoji="📸" />
        <strong>{album.title}</strong>
        <small>{dayMonth(album.date)}</small>
      </button>
      {menu.element}
      {open && <AlbumSheet album={album} onClose={() => setOpen(false)} />}
    </>
  );
}

type Draft = Omit<Album, 'id'>;

function AlbumSheet({ album, onClose }: { album?: Album; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const [a, setA] = useState<Draft>(album ?? { title: '', date: today(), cover: '', tags: '', description: '' });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setA((x) => ({ ...x, [k]: v }));
  const link = linkOf(a);
  return (
    <Sheet
      title={album ? 'Album' : 'Neues Album'}
      submitLabel={album ? 'Sichern' : 'Hinzufügen'}
      onClose={onClose}
      submitDisabled={!a.title.trim()}
      onSubmit={() => {
        const final = { ...a, title: a.title.trim(), description: a.description.trim() };
        if (album) update('albums', album.id, final);
        else add('albums', final);
        onClose();
      }}
    >
      <NameField label="Titel" autoFocus={!album} value={a.title} placeholder="Silvester in Berlin" onChange={(v) => set('title', v)} />
      {link && <ul className="list"><Row title="Fotos öffnen" href={link} external /></ul>}
      <label>Datum<input type="date" value={a.date} onChange={(e) => e.target.value && set('date', e.target.value)} /></label>
      <label>Schlagworte<input value={a.tags} placeholder="mit Komma getrennt" onChange={(e) => set('tags', e.target.value)} /></label>
      <label>Link zu den Fotos oder Text<GrowArea value={a.description} placeholder="Link aus iCloud-Fotos oder Google Fotos" onChange={(e) => set('description', e.target.value)} /></label>
      <Field title="Titelbild" wrap><ImageInput value={a.cover} onChange={(cover) => set('cover', cover)} label="Titelbild" /></Field>
      {album && <button type="button" className="row-button ruled danger" onClick={() => { del('albums', album.id, `„${album.title}“`); onClose(); }}>Album löschen</button>}
    </Sheet>
  );
}

export function Albums() {
  const { data } = useStore();
  const [adding, setAdding] = useState(false);
  const sorted = [...data.albums].sort((a, b) => b.date.localeCompare(a.date));
  const years = [...new Set(sorted.map((a) => a.date.slice(0, 4)))];
  const last = sorted[0];
  return (
    <>
      <PageHeader
        title="Alben"
        headline={last ? [`${amount(sorted.length, 'Album', 'Alben', '')}.`, `Zuletzt ${inline(last.title)}, ${parseDate(last.date).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}.`] : ['Noch kein Album.', 'Halte eine Reise oder einen Abend fest, mit Bild und Link zu den Fotos.']}
        actions={<AddButton label="Neues Album" onClick={() => setAdding(true)} />}
      />
      {years.map((y) => (
        <Panel key={y} title={y}><div className="gallery">{sorted.filter((a) => a.date.startsWith(y)).map((a) => <AlbumCard key={a.id} album={a} />)}</div></Panel>
      ))}
      {adding && <AlbumSheet onClose={() => setAdding(false)} />}
    </>
  );
}
