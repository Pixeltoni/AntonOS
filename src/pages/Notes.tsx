import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import {
  Bold, Brain, CalendarDays, Check, File, GraduationCap, Hash, Heading, Italic, Layers, LayoutGrid, Lightbulb, Link2, List, ListChecks, ListPlus, Pencil, Pin, PinOff, Quote,
  RotateCcw, ShoppingBasket, Smile, SquarePen, Trash2, Users, type LucideIcon,
} from 'lucide-react';
import { useStore } from '../store';
import type { ID, Note, Task } from '../types';
import { relativeLabel, today } from '../lib/dates';
import { START_EASE } from '../lib/srs';
import {
  backlinks, cardsFromText, continueList, dailyContent, dailyTitle, dateGroup, editedLine, extractLinks, extractTags, lineEnd, liveNotes, NOTE_EMOJIS, NOTE_TEMPLATES,
  noteSnippet, noteTime, noteTitle, parseBlocks, parseInline, toggleCheck, togglePrefix, trashDaysLeft, wrapSelection, wrapWith, type Block, type DateGroup, type NoteTemplate,
} from '../lib/notes';
import { amount, inline as tidy, type Line } from '../lib/headline';
import { parseQuickAdd } from '../lib/quickadd';
import { onDay, sortEntries } from '../lib/calendar';
import { CheckCircle, CourseSelect, Empty, Field, GrowArea, PageHeader, Panel, Row, Toggle, Topbar } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { useToast } from '../components/toast';
import { useTaskUI } from '../components/taskui';
import { useCalendarEntries } from '../components/calendar';
import { Sym } from '../components/icons';
import { IconPicker } from '../components/iconpicker';
import { MoreButton, usePressMenu, useShareEntry, type MenuEntry } from '../components/pressmenu';
import { askConfirm } from '../components/dialog';
import { readLocal, useWide, writeLocal } from '../components/nav';

type Folder = 'alle' | 'angeheftet' | 'ohne' | 'tage' | `kurs:${string}`;

/** Gerade aus Vorlage oder als Tagesnotiz angelegt: öffnet direkt zum Schreiben */
let freshNote: ID | null = null;

/** Liste oder Galerie, gemerkt auf diesem Gerät */
const VIEW_KEY = 'antonos:notizen-ansicht';
const TEMPLATE_ICONS: Record<NoteTemplate['icon'], LucideIcon> = { file: File, 'graduation-cap': GraduationCap, users: Users, layers: Layers, smile: Smile, 'shopping-basket': ShoppingBasket };
const GROUPS: DateGroup[] = ['Heute', 'Gestern', 'Letzte 7 Tage', 'Letzte 30 Tage', 'Älter'];

/** Eine Zeile mit **fett**, *kursiv*, #tags, Links und [[Verknüpfungen]] */
function Inline({ text, onTag, resolve }: { text: string; onTag: (t: string) => void; resolve: (title: string) => string | null }) {
  return (
    <>
      {parseInline(text).map((p, i) => {
        if (p.kind === 'bold') return <strong key={i}>{p.text}</strong>;
        if (p.kind === 'italic') return <em key={i}>{p.text}</em>;
        if (p.kind === 'tag') return <button key={i} type="button" className="paper-tag" onClick={() => onTag(p.text.toLowerCase())}>#{p.text}</button>;
        if (p.kind === 'url') return <a key={i} href={p.text} target="_blank" rel="noreferrer noopener">{p.text}</a>;
        if (p.kind === 'link') {
          const href = resolve(p.text);
          return href ? <a key={i} href={href}>{p.text}</a> : <span key={i} className="muted" title="Nicht gefunden">{p.text}</span>;
        }
        return <span key={i}>{p.text}</span>;
      })}
    </>
  );
}

function useResolver() {
  const { data } = useStore();
  return (title: string): string | null => {
    const t = title.toLowerCase();
    const note = liveNotes(data.notes).find((n) => noteTitle(n).toLowerCase() === t);
    if (note) return `#/notizen/${note.id}`;
    const task = data.tasks.find((x) => x.title.toLowerCase() === t);
    if (task) return '#/aufgaben';
    const course = data.courses.find((c) => c.name.toLowerCase() === t || c.code.toLowerCase() === t);
    if (course) return `#/kurse/${course.id}`;
    return null;
  };
}

/** In „Zuletzt gelöscht“ legen, mit Widerrufen */
function useTrash() {
  const { update } = useStore();
  const { show } = useToast();
  return (note: Note) => {
    update('notes', note.id, { deletedAt: new Date().toISOString() });
    show(`„${tidy(noteTitle(note))}“ gelöscht`, { label: 'Widerrufen', run: () => update('notes', note.id, { deletedAt: undefined }) });
  };
}

/** Punkt einer Checkliste als Aufgabe: anlegen oder zeigen, wann sie dran ist */
function CheckTask({ note, block, task }: { note: Note; block: Extract<Block, { kind: 'check' }>; task: Task | undefined }) {
  const { data, add } = useStore();
  const ui = useTaskUI();
  const { show } = useToast();
  const t = today();
  if (task) {
    return (
      <button type="button" className="paper-task" onClick={() => ui.open(task.id)} title="Aufgabe öffnen">
        {task.status === 'erledigt' ? 'Aufgabe' : task.due ? relativeLabel(task.due, t) : 'Aufgabe'}
      </button>
    );
  }
  if (block.done || !block.text.trim()) return null;
  const create = () => {
    const parsed = parseQuickAdd(block.text, t, data.courses, data.taskLists);
    const id = add('tasks', {
      title: parsed.title || block.text.trim(),
      courseId: parsed.listId ? null : parsed.courseId ?? note.courseId,
      listId: parsed.listId ?? null,
      due: parsed.due ?? null,
      dueTime: parsed.dueTime,
      kind: 'Aufgabe',
      priority: parsed.priority ?? 'mittel',
      status: 'offen',
      note: '',
      subtasks: [],
      plannedFor: parsed.evening ? t : null,
      evening: parsed.evening,
      someday: parsed.someday,
      ...(parsed.tags.length ? { tags: parsed.tags } : {}),
      ...(parsed.estimate ? { estimate: parsed.estimate } : {}),
      noteId: note.id,
      noteLine: block.text.trim(),
    });
    show('Als Aufgabe angelegt', { label: 'Öffnen', run: () => ui.open(id) });
  };
  return <button type="button" className="icon paper-add" onClick={create} aria-label={`„${block.text}“ als Aufgabe anlegen`} title="Als Aufgabe anlegen (erkennt auch „morgen“)"><ListPlus size={18} /></button>;
}

/** Notiz zum Lesen: antippen schreibt an dieser Stelle weiter, Haken lassen sich direkt setzen */
function NoteView({ note, onEdit, onTag }: { note: Note; onEdit: (at?: number) => void; onTag: (t: string) => void }) {
  const { data, update } = useStore();
  const resolve = useResolver();
  const blocks = parseBlocks(note.content);
  const linked = data.tasks.filter((x) => x.noteId === note.id && x.noteLine);
  // Steht derselbe Text mehrmals da, ist nur der erste Punkt mit einer Aufgabe verbunden
  const firstLine = new Map<string, number>();
  for (const b of blocks) if (b.kind === 'check' && !firstLine.has(b.text.trim())) firstLine.set(b.text.trim(), b.line);
  const linkable = (line: number, text: string) => firstLine.get(text.trim()) === line;
  const taskFor = (line: number, text: string) => (linkable(line, text) ? linked.find((x) => x.noteLine === text.trim()) : undefined);
  const toggle = (line: number, text: string, done: boolean) => {
    update('notes', note.id, { content: toggleCheck(note.content, line), updated: new Date().toISOString() });
    // Verbundene Aufgabe mit abhaken bzw. wieder öffnen
    const task = taskFor(line, text);
    if (task && (task.status === 'erledigt') === done) update('tasks', task.id, { status: done ? 'offen' : 'erledigt' });
  };
  const text = (t: string) => <Inline text={t} onTag={onTag} resolve={resolve} />;
  const out: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flush = () => {
    if (list.length) out.push(<ul key={`ul-${out.length}`}>{list}</ul>);
    list = [];
  };
  for (const b of blocks) {
    const at = { key: b.line, 'data-line': b.line };
    if (b.kind === 'li') {
      list.push(<li {...at} key={b.line}>{text(b.text)}</li>);
      continue;
    }
    flush();
    if (b.kind === 'h1') out.push(<h2 {...at} key={b.line}>{text(b.text)}</h2>);
    else if (b.kind === 'h2') out.push(<h3 {...at} key={b.line}>{text(b.text)}</h3>);
    else if (b.kind === 'p') out.push(<p {...at} key={b.line}>{text(b.text)}</p>);
    else if (b.kind === 'quote') out.push(<blockquote {...at} key={b.line}>{text(b.text)}</blockquote>);
    else if (b.kind === 'callout') out.push(<p {...at} key={b.line} className="paper-hint">{text(b.text)}</p>);
    else if (b.kind === 'hr') out.push(<hr {...at} key={b.line} />);
    else if (b.kind === 'empty') out.push(<div {...at} key={b.line} className="paper-gap" />);
    else if (b.kind === 'check') {
      out.push(
        <div {...at} key={b.line} className={`paper-check ${b.done ? 'done' : ''}`}>
          <CheckCircle on={b.done} label={b.text || 'Punkt'} onClick={() => toggle(b.line, b.text, b.done)} />
          <span className="grow">{text(b.text)}</span>
          {linkable(b.line, b.text) && <CheckTask note={note} block={b} task={taskFor(b.line, b.text)} />}
        </div>,
      );
    }
  }
  flush();
  return (
    <div
      className="paper-view"
      onClick={(e) => {
        // Ein Tipp auf den Text (nicht auf Haken oder Links) schreibt dort weiter
        const el = e.target as HTMLElement;
        if (window.getSelection()?.toString() || el.closest('a, button')) return;
        const line = el.closest<HTMLElement>('[data-line]')?.dataset.line;
        onEdit(line === undefined ? undefined : lineEnd(note.content, Number(line)));
      }}
    >
      {note.content.trim() ? out : <p className="muted">Tipp hier, um zu schreiben.</p>}
    </div>
  );
}

/** Kurs, Symbol und Anheften einer Notiz */
function NoteSheet({ note, onClose }: { note: Note; onClose: () => void }) {
  const { update } = useStore();
  const trash = useTrash();
  const set = (patch: Partial<Note>) => update('notes', note.id, patch);
  return (
    <Sheet title="Notiz" onClose={onClose}>
      <label>Kurs<CourseSelect value={note.courseId} onChange={(courseId) => set({ courseId })} /></label>
      <Toggle title="Angeheftet" text="Bleibt oben in der Liste" on={!!note.pinned} onChange={(pinned) => set({ pinned })} />
      <Field title="Symbol" wrap><IconPicker value={note.icon ?? ''} options={NOTE_EMOJIS} onChange={(icon) => set({ icon: icon === note.icon ? undefined : icon })} /></Field>
      <button type="button" className="row-button ruled danger" onClick={() => { onClose(); location.hash = '#/notizen'; trash(note); }}>Notiz löschen</button>
    </Sheet>
  );
}

function Editor({ note, passive, onTag }: { note: Note; /** Von selbst gezeigt (PC): nicht gleich losschreiben */ passive?: boolean; onTag: (t: string) => void }) {
  const { data, add, update } = useStore();
  const { show } = useToast();
  const ui = useTaskUI();
  const trash = useTrash();
  const share = useShareEntry();
  const [editing, setEditing] = useState(() => !passive && (!note.content || freshNote === note.id));
  const [sheet, setSheet] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<{ from: number; to: number } | null>(null);
  const resolve = useResolver();
  const course = data.courses.find((c) => c.id === note.courseId);

  useEffect(() => {
    if (editing) area.current?.focus({ preventScroll: true });
  }, [editing]);
  useEffect(() => {
    // Cursor bzw. Auswahl nach dem Öffnen und nach Formatierungen setzen
    if (pending.current && area.current) {
      area.current.setSelectionRange(pending.current.from, pending.current.to);
      pending.current = null;
    }
  });

  const edit = (at = note.content.length) => {
    pending.current = { from: at, to: at };
    setEditing(true);
  };
  const save = (patch: Partial<Note>) => update('notes', note.id, { ...patch, updated: new Date().toISOString() });
  const apply = (fn: (c: string, from: number, to: number) => { content: string; from: number; to: number }) => {
    const el = area.current;
    if (!el) return edit();
    const r = fn(note.content, el.selectionStart, el.selectionEnd);
    pending.current = { from: r.from, to: r.to };
    save({ content: r.content });
    el.focus();
  };
  const prefix = (p: string) => apply((c, f, t) => togglePrefix(c, f, t, p));
  const mark = (m: string) => apply((c, f, t) => wrapSelection(c, f, t, m));

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const shortcut = !mod ? undefined : e.shiftKey ? { l: () => prefix('- [ ] '), t: () => prefix('# '), h: () => prefix('## ') }[key] : { b: () => mark('**'), i: () => mark('*') }[key];
    if (shortcut) {
      e.preventDefault();
      shortcut();
    } else if (key === 'escape') setEditing(false);
    else if (key === 'enter' && !e.shiftKey && !mod) {
      const next = continueList(note.content, e.currentTarget.selectionStart, e.currentTarget.selectionEnd);
      if (!next) return;
      e.preventDefault();
      pending.current = { from: next.at, to: next.at };
      save({ content: next.content });
    }
  };

  const makeCards = () => {
    const el = area.current;
    const selected = editing && el && el.selectionEnd > el.selectionStart ? note.content.slice(el.selectionStart, el.selectionEnd) : window.getSelection()?.toString() ?? '';
    const cards = cardsFromText(selected.trim() || note.content);
    if (cards.length === 0) return show('Keine Karten gefunden. Schreib „Begriff: Erklärung“ oder „Frage? Antwort“.', undefined, 6000);
    const existing = new Set(data.cards.filter((c) => c.noteId === note.id).map((c) => c.front));
    const fresh = cards.filter((c) => !existing.has(c.front));
    for (const c of fresh) add('cards', { ...c, courseId: note.courseId, interval: 0, ease: START_EASE, reps: 0, lapses: 0, due: today(), noteId: note.id });
    show(
      fresh.length ? `${amount(fresh.length, 'Lernkarte', 'Lernkarten')} angelegt` : 'Diese Karten gibt es schon.',
      fresh.length ? { label: 'Lernen', run: () => (location.hash = note.courseId ? `#/lernen/${note.courseId}` : '#/lernen') } : undefined,
    );
  };

  const links = extractLinks(note.content);
  const cardCount = data.cards.filter((c) => c.noteId === note.id).length;
  const mentions = backlinks(note, data.notes);
  const tasks = data.tasks.filter((x) => x.noteId === note.id);
  const menu: MenuEntry[] = [
    { label: note.pinned ? 'Loslösen' : 'Anheften', icon: note.pinned ? <PinOff size={22} /> : <Pin size={22} />, run: () => update('notes', note.id, { pinned: !note.pinned }) },
    { label: 'Kurs und Symbol', icon: <Pencil size={22} />, run: () => setSheet(true) },
    { label: 'Lernkarten machen', icon: <Brain size={22} />, run: makeCards },
    share(`${noteTitle(note)}\n\n${note.content}`),
    { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => { location.hash = '#/notizen'; trash(note); } },
  ];
  const tools: [string, LucideIcon, () => void][] = [
    ['Überschrift', Heading, () => prefix('## ')],
    ['Fett', Bold, () => mark('**')],
    ['Kursiv', Italic, () => mark('*')],
    ['Liste', List, () => prefix('- ')],
    ['Checkliste', ListChecks, () => prefix('- [ ] ')],
    ['Zitat', Quote, () => prefix('> ')],
    ['Hinweis', Lightbulb, () => prefix('! ')],
    ['Verknüpfen', Link2, () => apply((c, f, t) => wrapWith(c, f, t, '[[', ']]'))],
    ['Tag', Hash, () => apply((c, f, t) => wrapWith(c, f, t, '#', ''))],
    ['Lernkarten', Brain, makeCards],
  ];
  // Knöpfe der Formatleiste dürfen den Cursor im Text nicht wegnehmen
  const keep = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();

  return (
    <article className="paper">
      <Topbar
        title={noteTitle(note)} quiet="Notizen"
        actions={(
          <>
            {editing && <button type="button" className="round" onClick={() => setEditing(false)} aria-label="Fertig" title="Fertig"><Check size={21} /></button>}
            <MoreButton label="Notiz" entries={menu} />
          </>
        )}
      />
      <GrowArea
        className="paper-title" placeholder="Titel" value={note.title} aria-label="Titel" enterKeyHint="next"
        onChange={(e) => save({ title: e.target.value.replace(/\n/g, ' ') })}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), edit(0))}
      />
      <p className="note">{editedLine(note.updated, new Date())}{course ? `, ${course.name}` : ''}</p>
      {editing ? (
        <GrowArea
          areaRef={area} className="paper-text" value={note.content} aria-label="Text" onChange={(e) => save({ content: e.target.value })} onKeyDown={onKey}
          placeholder={'Schreib los.\n\nMit „- [ ] “ beginnt eine Checkliste, mit „## “ eine Überschrift. **fett**, #tag und [[Verknüpfung]] gehen auch.'}
        />
      ) : <NoteView note={note} onEdit={edit} onTag={onTag} />}

      {(links.length > 0 || cardCount > 0 || mentions.length > 0 || tasks.length > 0) && !editing && (
        <Panel title="Gehört dazu">
          <ul className="list">
            {cardCount > 0 && <Row title="Lernkarten" value={cardCount} href={note.courseId ? `#/lernen/${note.courseId}` : '#/lernen'} />}
            {tasks.map((x) => <Row key={x.id} title={x.title} value={x.status === 'erledigt' ? 'erledigt' : x.due ? relativeLabel(x.due, today()) : 'Aufgabe'} onClick={() => ui.open(x.id)} />)}
            {links.map((l) => ({ l, href: resolve(l) })).map(({ l, href }) => (href ? <Row key={l} title={l} href={href} /> : <li key={l}><span className="grow">{l}</span><span className="value">nicht gefunden</span></li>))}
            {mentions.map((n) => <Row key={n.id} title={noteTitle(n)} sub={noteSnippet(n)} href={`#/notizen/${n.id}`} />)}
          </ul>
        </Panel>
      )}

      {editing && (
        <div className="format-bar" role="toolbar" aria-label="Format" onPointerDown={keep} onMouseDown={keep}>
          <div>{tools.map(([label, Icon, run]) => <button key={label} type="button" aria-label={label} title={label} onClick={run}><Icon size={20} strokeWidth={1.8} /></button>)}</div>
        </div>
      )}
      {sheet && <NoteSheet note={note} onClose={() => setSheet(false)} />}
    </article>
  );
}

/** Verkleinerte Notiz für die Galerie */
function Preview({ note }: { note: Note }) {
  const blocks = parseBlocks(note.content).filter((b) => b.kind !== 'empty' && b.kind !== 'hr').slice(0, 12);
  return (
    <span className="cover paper-preview" aria-hidden="true">
      {blocks.map((b) => 'text' in b && <span key={b.line} className={b.kind === 'h1' || b.kind === 'h2' ? 'head' : b.kind === 'check' ? (b.done ? 'check done' : 'check') : ''}>{b.text.replace(/\*\*|\[\[|\]\]/g, '')}</span>)}
      {!blocks.length && <span className="muted">Leer</span>}
    </span>
  );
}

/** „Zuletzt gelöscht“ (`#/notizen/geloescht`) */
function Trash() {
  const { data, update, remove, mutate } = useStore();
  const { show } = useToast();
  const now = new Date();
  const notes = data.notes.filter((n) => n.deletedAt).sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!));
  const restore = (n: Note) => {
    update('notes', n.id, { deletedAt: undefined });
    show(`„${tidy(noteTitle(n))}“ wiederhergestellt`, { label: 'Öffnen', run: () => (location.hash = `#/notizen/${n.id}`) });
  };
  const purge = async (n: Note) => {
    if (await askConfirm({ title: `„${tidy(noteTitle(n))}“ endgültig löschen?`, message: 'Das lässt sich nicht widerrufen.', action: 'Endgültig löschen', danger: true })) remove('notes', n.id);
  };
  const empty = async () => {
    if (!(await askConfirm({ title: `${amount(notes.length, 'Notiz', 'Notizen')} endgültig löschen?`, message: 'Das lässt sich nicht widerrufen.', action: 'Endgültig löschen', danger: true }))) return;
    const ids = new Set(notes.map((n) => n.id));
    mutate((d) => ({
      ...d,
      notes: d.notes.filter((n) => !ids.has(n.id)),
      tasks: d.tasks.map((x) => (x.noteId && ids.has(x.noteId) ? { ...x, noteId: null, noteLine: undefined } : x)),
    }));
  };
  return (
    <>
      <PageHeader
        title="Zuletzt gelöscht" quiet="Notizen"
        headline={notes.length ? ['Zuletzt gelöscht.', 'Nach 30 Tagen sind sie endgültig weg.'] : ['Nichts gelöscht.', 'Gelöschte Notizen bleiben hier 30 Tage.']}
        actions={notes.length > 0 && <MoreButton label="Zuletzt gelöscht" entries={[{ label: 'Alle endgültig löschen', icon: <Trash2 size={22} />, danger: true, run: empty }]} />}
      />
      <ul className="list">
        {notes.map((n) => (
          <li key={n.id}>
            <span className="grow"><strong>{noteTitle(n)}</strong><small>noch {trashDaysLeft(n.deletedAt!, now)} {trashDaysLeft(n.deletedAt!, now) === 1 ? 'Tag' : 'Tage'}</small></span>
            <button type="button" className="icon" onClick={() => restore(n)} aria-label="Wiederherstellen" title="Wiederherstellen"><RotateCcw size={19} /></button>
            <button type="button" className="icon danger" onClick={() => purge(n)} aria-label="Endgültig löschen" title="Endgültig löschen"><Trash2 size={19} /></button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Notes({ selected }: { selected: ID | null }) {
  const { data, add, update } = useStore();
  const entries = useCalendarEntries();
  const wide = useWide();
  const trash = useTrash();
  const share = useShareEntry();
  const menu = usePressMenu();
  const [folder, setFolder] = useState<Folder>('alle');
  const [tag, setTag] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [templates, setTemplates] = useState(false);
  const [gallery, setGallery] = useState(() => readLocal(VIEW_KEY) === 'galerie');
  const now = new Date();
  const t = today();
  const live = liveNotes(data.notes);

  if (selected === 'geloescht') return <Trash />;

  const folders: { id: Folder; label: string; has: (n: Note) => boolean }[] = [
    { id: 'alle' as Folder, label: 'Alle', has: () => true },
    { id: 'angeheftet' as Folder, label: 'Angeheftet', has: (n: Note) => !!n.pinned },
    { id: 'tage' as Folder, label: 'Tagesnotizen', has: (n: Note) => !!n.daily },
    ...data.courses.map((c) => ({ id: `kurs:${c.id}` as Folder, label: c.name, has: (n: Note) => n.courseId === c.id })),
    { id: 'ohne' as Folder, label: 'Persönlich', has: (n: Note) => n.courseId === null },
  ].filter((f) => f.id === 'alle' || f.id === folder || live.some(f.has));
  const active = folders.find((f) => f.id === folder) ?? folders[0];
  const tags = [...new Set(live.flatMap((n) => extractTags(n.content)))].sort();
  const q = query.trim().toLowerCase();
  const notes = live.filter((n) => active.has(n) && (!tag || extractTags(n.content).includes(tag)) && (!q || `${n.title}\n${n.content}`.toLowerCase().includes(q))).sort((a, b) => b.updated.localeCompare(a.updated));
  const pinned = active.id === 'angeheftet' ? [] : notes.filter((n) => n.pinned);
  const rest = notes.filter((n) => !pinned.includes(n));
  const chosen = live.find((n) => n.id === selected);
  const shown = chosen ?? (wide ? pinned[0] ?? rest[0] : undefined);
  const latest = [...live].sort((a, b) => b.updated.localeCompare(a.updated))[0];
  const line: Line = latest ? [`${amount(live.length, 'Notiz', 'Notizen')}.`, `Zuletzt „${tidy(noteTitle(latest))}“.`] : ['Noch keine Notiz.', 'Halte den ersten Gedanken fest.'];

  const open = (id: ID) => {
    freshNote = id;
    location.hash = `#/notizen/${id}`;
  };
  const createFrom = (tpl: NoteTemplate) => {
    setTemplates(false);
    open(add('notes', {
      title: tpl.title(t),
      courseId: folder.startsWith('kurs:') ? folder.slice(5) : null,
      content: tpl.content(t) + (tag ? `\n\n#${tag}` : ''),
      updated: new Date().toISOString(),
      pinned: folder === 'angeheftet',
      ...(tpl.emoji ? { icon: tpl.emoji, color: tpl.color } : {}),
    }));
  };
  const openDaily = () => {
    setTemplates(false);
    const existing = live.find((n) => n.daily === t);
    if (existing) return void (location.hash = `#/notizen/${existing.id}`);
    const events = sortEntries(entries.filter((e) => e.kind !== 'task' && e.kind !== 'project' && onDay(e, t))).map((e) => ({ time: e.time, label: e.label }));
    open(add('notes', { title: dailyTitle(t), courseId: null, content: dailyContent(events), updated: new Date().toISOString(), daily: t, icon: '☀️', color: '#FF9500' }));
  };
  const press = (n: Note) => menu.press(() => ({
    title: noteTitle(n), hint: editedLine(n.updated, now), detail: noteSnippet(n),
    entries: [
      { label: n.pinned ? 'Loslösen' : 'Anheften', icon: n.pinned ? <PinOff size={22} /> : <Pin size={22} />, run: () => update('notes', n.id, { pinned: !n.pinned }) },
      share(`${noteTitle(n)}\n\n${n.content}`),
      { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => trash(n) },
    ],
  }));
  const group = (list: Note[]) => (gallery ? (
    <div className="gallery">
      {list.map((n) => <a key={n.id} href={`#/notizen/${n.id}`} aria-current={wide && n === shown ? 'page' : undefined} {...press(n)}><Preview note={n} /><strong>{noteTitle(n)}</strong><small>{noteTime(n.updated, now)}</small></a>)}
    </div>
  ) : (
    <ul className="list">
      {list.map((n) => (
        <li key={n.id} {...press(n)}>
          <a className="row-button" href={`#/notizen/${n.id}`} aria-current={wide && n === shown ? 'page' : undefined}>
            <span className="grow"><strong>{n.icon && <Sym emoji={n.icon} size={17} />}{noteTitle(n)}</strong><small className="one-line">{noteSnippet(n)}</small></span>
            <span className="value">{noteTime(n.updated, now)}</span>
          </a>
        </li>
      ))}
    </ul>
  ));

  const editor = shown && <Editor key={shown.id} note={shown} passive={!chosen} onTag={(x) => { setTag(x); setFolder('alle'); if (!wide) location.hash = '#/notizen'; }} />;
  if (!wide && editor) return editor;
  const list = (
    <div className="stack">
      <PageHeader
        title="Notizen" headline={line}
        actions={(
          <>
            <MoreButton
              label="Notizen"
              entries={[
                { label: 'Tagesnotiz von heute', icon: <CalendarDays size={22} />, run: openDaily },
                { label: gallery ? 'Als Liste' : 'Als Galerie', icon: gallery ? <List size={22} /> : <LayoutGrid size={22} />, run: () => { setGallery(!gallery); writeLocal(VIEW_KEY, gallery ? 'liste' : 'galerie'); } },
                { label: 'Zuletzt gelöscht', icon: <Trash2 size={22} />, section: true, run: () => (location.hash = '#/notizen/geloescht') },
              ]}
            />
            <AddButton label="Neue Notiz" onClick={() => setTemplates(true)} />
          </>
        )}
      />
      {live.length > 0 && (
        <>
          <div className="search-field"><input type="search" placeholder="Suchen" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Notizen durchsuchen" /></div>
          {(folders.length > 2 || tags.length > 0) && (
            <div className="chips scroll-x" role="group" aria-label="Ordner und Tags">
              {folders.map((f) => <button key={f.id} type="button" className={folder === f.id && !tag ? 'selected' : ''} aria-pressed={folder === f.id && !tag} onClick={() => { setFolder(f.id); setTag(null); }}>{f.label}</button>)}
              {tags.map((x) => <button key={x} type="button" className={tag === x ? 'selected' : ''} aria-pressed={tag === x} onClick={() => setTag(tag === x ? null : x)}>#{x}</button>)}
            </div>
          )}
        </>
      )}
      {!live.length ? <div className="row"><button type="button" onClick={() => setTemplates(true)}><SquarePen size={18} /> Notiz schreiben</button></div> : !notes.length && <Empty>Dazu gibt es keine Notiz.</Empty>}
      {pinned.length > 0 && <Panel title="Angeheftet">{group(pinned)}</Panel>}
      {GROUPS.map((g) => {
        const own = rest.filter((n) => dateGroup(n.updated, now) === g);
        return own.length > 0 && <Panel key={g} title={g}>{group(own)}</Panel>;
      })}
      {menu.element}
      {templates && (
        <Sheet title="Neue Notiz" onClose={() => setTemplates(false)}>
          <ul className="list" style={{ ['--inset']: '38px' } as CSSProperties}>
            {NOTE_TEMPLATES.map((tpl) => {
              const Icon = TEMPLATE_ICONS[tpl.icon];
              return <Row key={tpl.id} icon={<Icon size={21} strokeWidth={1.8} />} title={tpl.label} onClick={() => createFrom(tpl)} />;
            })}
            <Row icon={<CalendarDays size={21} strokeWidth={1.8} />} title="Tagesnotiz von heute" onClick={openDaily} />
          </ul>
        </Sheet>
      )}
    </div>
  );
  if (!wide) return list;
  return <div className="notes">{list}{editor}</div>;
}
