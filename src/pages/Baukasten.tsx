import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Circle, Hash, Hourglass, List, MousePointerClick, Plus, Trash2, Type, type LucideIcon } from 'lucide-react';
import { newId, useStore } from '../store';
import type { BlockKind, CustomWidget, CustomWidgetLook, CustomWidgetSize, WidgetBlock } from '../types';
import {
  KIND_LABELS, LOOK_LABELS, SIZE_LABELS, layoutRows, newBlock, newWidget, sourcesFor, type WidgetCustom, type WidgetCustomBlock,
} from '../lib/baukasten';
import { widgetSnapshot } from '../lib/widgets';
import { isNativeApp } from '../lib/native';
import { useCalendarEntries } from '../components/calendar';
import { Choice, NameField, PageHeader, Panel, Toggle } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { MoreButton, usePressMenu } from '../components/pressmenu';
import { useUndoable } from '../components/undo';
import { inline, word, type Line } from '../lib/headline';
import { tap } from '../lib/haptics';

const KIND_ICONS: Record<BlockKind, LucideIcon> = { ring: Circle, zahl: Hash, liste: List, countdown: Hourglass, knopf: MousePointerClick, text: Type };
const KINDS: BlockKind[] = ['ring', 'zahl', 'liste', 'countdown', 'knopf', 'text'];

/* ---------- Vorschau (gleiche Anordnung wie BaukastenWidget.swift) ---------- */

function PreviewRing({ b, compact }: { b: WidgetCustomBlock; compact: boolean }) {
  const share = Math.min(Math.max(b.share, 0), 1);
  const ring = (
    <svg viewBox="0 0 40 40" className="bk-ring" aria-hidden>
      <circle cx="20" cy="20" r="16" fill="none" stroke={b.color} strokeOpacity={0.22} strokeWidth="5" />
      {share > 0 && <circle cx="20" cy="20" r="16" fill="none" stroke={b.color} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${share * 100.5} 100.5`} transform="rotate(-90 20 20)" />}
      <text x="20" y="21" textAnchor="middle" dominantBaseline="middle" style={{ fontSize: Math.min(10, 52 / Math.max(4, b.text.length)) }}>{b.text}</text>
    </svg>
  );
  if (compact) return <div className="bk-ring-compact">{ring}<span className="bk-cap">{b.label}</span></div>;
  return (
    <div className="bk-ring-wide">
      {ring}
      <div>
        <span className="bk-cap">{b.label}</span>
        <strong className="bk-num">{b.text}</strong>
        {b.sub && <small>{b.sub}</small>}
      </div>
    </div>
  );
}

/** „40 Tage“ wie im Widget: große Zahl, kleines Wort */
function CountdownValue({ text }: { text: string }) {
  const m = text.match(/^(\d+) (Tage)$/);
  return m ? <strong className="bk-num">{m[1]}<small className="bk-unit"> {m[2]}</small></strong> : <strong className="bk-num">{text}</strong>;
}

function PreviewBlock({ b, lines, compact }: { b: WidgetCustomBlock; lines: number; compact: boolean }) {
  if (b.kind === 'knopf') return <div className="bk-cell bk-button">{b.text}</div>;
  return (
    <div className={`bk-cell bk-${b.kind}`}>
      {b.kind === 'ring' && <PreviewRing b={b} compact={compact} />}
      {b.kind === 'zahl' && (
        <>
          <span className="bk-cap"><i style={{ background: b.color }} />{b.label}</span>
          <strong className="bk-num">{b.text}</strong>
          {b.sub && <small>{b.sub}</small>}
          {b.share >= 0 && <span className="bk-bar" style={{ background: `color-mix(in srgb, ${b.color} 22%, transparent)` }}><span style={{ width: `${Math.min(1, b.share) * 100}%`, background: b.color }} /></span>}
        </>
      )}
      {b.kind === 'liste' && (
        <>
          <span className="bk-cap">{b.label}</span>
          {b.items.length === 0 && <small>{b.text || 'Nichts offen'}</small>}
          {b.items.slice(0, lines).map((it, i) => (
            <span key={i} className={`bk-item ${it.done ? 'done' : ''}`}><i style={{ borderColor: it.done ? undefined : it.color }} />{it.text}</span>
          ))}
        </>
      )}
      {b.kind === 'countdown' && (
        <>
          <span className="bk-cap"><Hourglass size={10} style={{ color: b.color }} />{b.label}</span>
          <CountdownValue text={b.text} />
          {b.at > 0 && <small>{b.sub}</small>}
        </>
      )}
      {b.kind === 'text' && <strong className="bk-text">{b.text}</strong>}
    </div>
  );
}

export function WidgetPreview({ w }: { w: WidgetCustom }) {
  return (
    <div className={`bk-widget ${w.size} ${w.look}`} role="img" aria-label={`Vorschau: ${w.name}`}>
      {w.rows.length === 0 && <span className="bk-cap">Noch keine Bausteine</span>}
      {w.rows.map((row, i) => (
        <div key={i} className="bk-row">
          {row.map((b, j) => <PreviewBlock key={j} b={b} lines={w.lines} compact={w.size === 'klein' || row.length > 1} />)}
        </div>
      ))}
    </div>
  );
}

/* ---------- Bearbeiten ---------- */

/** Was ein Baustein zeigt, seine Beschriftung und Breite; jede Änderung ist oben gleich zu sehen */
function BlockSheet({ block, onChange, onRemove, onClose }: { block: WidgetBlock; onChange: (patch: Partial<WidgetBlock>) => void; onRemove: () => void; onClose: () => void }) {
  const sources = sourcesFor(block.kind);
  return (
    <Sheet title={KIND_LABELS[block.kind]} submitLabel="Fertig" onSubmit={onClose} onClose={onClose}>
      {sources.length > 0 && <label>Zeigt<select value={block.source} onChange={(e) => onChange({ source: e.target.value })}>{sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>}
      {block.kind === 'countdown' && block.source === 'datum' && (
        <>
          <label>Tag<input type="date" value={block.date ?? ''} onChange={(e) => onChange({ date: e.target.value })} /></label>
          <label>Uhrzeit<input type="time" value={block.time ?? ''} onChange={(e) => onChange({ time: e.target.value })} /></label>
        </>
      )}
      <label>{block.kind === 'text' ? 'Text' : 'Beschriftung'}<input value={block.label} onChange={(e) => onChange({ label: e.target.value })} placeholder={block.kind === 'text' ? 'Dein Text' : 'wie vorgeschlagen'} maxLength={60} /></label>
      <Toggle title="Ganze Breite" on={!!block.wide} onChange={(wide) => onChange({ wide })} />
      <button type="button" className="row-button ruled danger" onClick={() => { onClose(); onRemove(); }}>Baustein entfernen</button>
    </Sheet>
  );
}

function BlockRow({ block, hidden, first, last, onOpen, onMove, onRemove }: { block: WidgetBlock; hidden: boolean; first: boolean; last: boolean; onOpen: () => void; onMove: (dir: -1 | 1) => void; onRemove: () => void }) {
  const Icon = KIND_ICONS[block.kind];
  const menu = usePressMenu();
  const source = sourcesFor(block.kind).find((s) => s.id === block.source)?.label;
  const sub = [KIND_LABELS[block.kind], hidden && 'passt nicht mehr drauf'].filter(Boolean).join(', ');
  return (
    <li
      {...menu.press(() => ({
        title: block.label || source || KIND_LABELS[block.kind], hint: sub,
        entries: [
          ...(first ? [] : [{ label: 'Nach oben', icon: <ArrowUp size={22} />, run: () => onMove(-1) }]),
          ...(last ? [] : [{ label: 'Nach unten', icon: <ArrowDown size={22} />, run: () => onMove(1) }]),
          { label: 'Entfernen', icon: <Trash2 size={22} />, danger: true, section: !(first && last), run: onRemove },
        ],
      }))}
    >
      <button type="button" className="row-button" onClick={onOpen}>
        <span className="row-icon"><Icon size={22} aria-hidden /></span>
        <span className="grow"><strong>{block.label || source || KIND_LABELS[block.kind]}{hidden && <i className="dot" aria-hidden />}</strong><small>{sub}</small></span>
        <span className="value">{block.wide ? 'breit' : 'halb'}</span>
      </button>
      {menu.element}
    </li>
  );
}

function Editor({ widget, preview, onChange }: { widget: CustomWidget; preview?: WidgetCustom; onChange: (w: CustomWidget) => void }) {
  const undoable = useUndoable();
  const [open, setOpen] = useState<string | null>(null);
  const set = (patch: Partial<CustomWidget>) => onChange({ ...widget, ...patch });
  const setBlock = (id: string, patch: Partial<WidgetBlock>) => set({ blocks: widget.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const move = (i: number, dir: -1 | 1) => {
    const blocks = [...widget.blocks];
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    set({ blocks });
  };
  const remove = (b: WidgetBlock) => undoable(`${KIND_LABELS[b.kind]} entfernt`, (d) => ({
    ...d, settings: { ...d.settings, customWidgets: (d.settings.customWidgets ?? []).map((w) => (w.id === widget.id ? { ...w, blocks: w.blocks.filter((x) => x.id !== b.id) } : w)) },
  }));
  const add = (k: BlockKind) => {
    tap();
    const b = newBlock(k, newId);
    set({ blocks: [...widget.blocks, b] });
    setOpen(b.id);
  };
  // Welche Bausteine nicht mehr aufs Widget passen
  const { rows } = layoutRows(widget.blocks, widget.size);
  const shown = new Set(rows.flat().map((b) => b.id));
  const block = widget.blocks.find((b) => b.id === open);

  return (
    <>
      <div className="bk-stage">{preview && <WidgetPreview w={preview} />}</div>
      <div className="fields">
        <NameField label="Name des Widgets" value={widget.name} onChange={(name) => set({ name })} placeholder="Mein Widget" />
        <Choice label="Größe" value={widget.size} onChange={(size) => set({ size })} options={(Object.keys(SIZE_LABELS) as CustomWidgetSize[]).map((s) => [s, SIZE_LABELS[s]] as const)} />
        <Choice label="Aussehen" value={widget.look} onChange={(look) => set({ look })} options={(Object.keys(LOOK_LABELS) as CustomWidgetLook[]).map((l) => [l, LOOK_LABELS[l]] as const)} />
      </div>
      <Panel title="Bausteine">
        <ul className="list" style={{ ['--inset' as string]: '38px' }}>
          {widget.blocks.map((b, i) => (
            <BlockRow key={b.id} block={b} hidden={!shown.has(b.id)} first={i === 0} last={i === widget.blocks.length - 1} onOpen={() => setOpen(b.id)} onMove={(dir) => move(i, dir)} onRemove={() => remove(b)} />
          ))}
        </ul>
        <div className="chips" role="group" aria-label="Baustein hinzufügen">
          {KINDS.map((k) => <button key={k} type="button" onClick={() => add(k)}><Plus size={16} aria-hidden />{KIND_LABELS[k]}</button>)}
        </div>
        <p className="note">Halbe Bausteine stehen zu zweit nebeneinander. {SIZE_LABELS[widget.size]} hat Platz für {widget.size === 'gross' ? 'vier' : 'zwei'} Zeilen.</p>
      </Panel>
      {block && <BlockSheet block={block} onChange={(patch) => setBlock(block.id, patch)} onRemove={() => remove(block)} onClose={() => setOpen(null)} />}
    </>
  );
}

const line = (widgets: CustomWidget[], current?: CustomWidget): Line => {
  if (!widgets.length || !current) return ['Bau dir ein Widget.', 'Ring, Zahl, Liste, Countdown, Knopf und Text, wie du willst.'];
  const n = current.blocks.length;
  return [`${inline(current.name.trim() || 'Dein Widget')}.`, `${SIZE_LABELS[current.size]}, ${n === 0 ? 'noch ohne Bausteine' : n === 1 ? 'mit einem Baustein' : `mit ${word(n).toLowerCase()} Bausteinen`}.`];
};

/** Widget-Baukasten: eigene iPhone-Widgets aus Bausteinen */
export function Baukasten() {
  const { data, updateSettings } = useStore();
  const undoable = useUndoable();
  const entries = useCalendarEntries();
  const widgets = data.settings.customWidgets ?? [];
  const [selected, setSelected] = useState<string | null>(widgets[0]?.id ?? null);
  const current = widgets.find((w) => w.id === selected) ?? widgets[0];
  const save = (list: CustomWidget[]) => updateSettings({ customWidgets: list });
  const previews = useMemo(() => widgetSnapshot(data, entries, new Date()).custom, [data, entries]);

  const create = () => {
    const w = newWidget(newId, widgets.length);
    save([...widgets, w]);
    setSelected(w.id);
  };
  const remove = () => {
    undoable(`Widget „${current.name}“ gelöscht`, (d) => ({ ...d, settings: { ...d.settings, customWidgets: (d.settings.customWidgets ?? []).filter((x) => x.id !== current.id) } }));
    setSelected(null);
  };

  return (
    <>
      <PageHeader
        title="Widget-Baukasten" headline={line(widgets, current)}
        actions={widgets.length > 0 && <><MoreButton label="Mehr" entries={[{ label: 'Widget löschen', icon: <Trash2 size={22} />, danger: true, run: remove }]} /><AddButton label="Neues Widget" onClick={create} /></>}
      />
      {widgets.length === 0 && <button type="button" className="primary wide" onClick={create}>Erstes Widget bauen</button>}
      {widgets.length > 1 && (
        <div className="chips scroll-x" role="tablist" aria-label="Eigene Widgets">
          {widgets.map((w) => <button key={w.id} type="button" role="tab" aria-selected={w.id === current?.id} className={w.id === current?.id ? 'selected' : ''} onClick={() => { tap(); setSelected(w.id); }}>{w.name.trim() || 'Ohne Namen'}</button>)}
        </div>
      )}
      {current && <Editor key={current.id} widget={current} preview={previews.find((p) => p.id === current.id)} onChange={(w) => save(widgets.map((x) => (x.id === w.id ? w : x)))} />}
      <details className="panel" open={widgets.length === 0}>
        <summary>So kommt es aufs iPhone</summary>
        <ol className="steps">
          <li>Drück auf dem Homescreen lange, tipp oben auf „Bearbeiten“ und dann auf „Widget hinzufügen“.</li>
          <li>Such Daywerk und wähl „Baukasten“ in der passenden Größe.</li>
          <li>Drück lange auf das Widget, tipp auf „Widget bearbeiten“ und wähl deins aus.</li>
        </ol>
        <p className="note">{isNativeApp() ? 'Änderungen hier erscheinen nach ein paar Sekunden auf dem Homescreen.' : 'Das Widget selbst gibt es nur in der iPhone-App. Was du hier baust, kommt über die Synchronisierung aufs iPhone.'}</p>
      </details>
    </>
  );
}
