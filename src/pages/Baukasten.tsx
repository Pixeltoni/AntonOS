import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Circle, Hash, Hourglass, List, MousePointerClick, Trash2, Type, X, type LucideIcon } from 'lucide-react';
import { newId, useStore } from '../store';
import type { BlockKind, CustomWidget, CustomWidgetLook, CustomWidgetSize, WidgetBlock } from '../types';
import {
  KIND_LABELS, LOOK_LABELS, SIZE_LABELS, layoutRows, newBlock, newWidget, sourcesFor, type WidgetCustom, type WidgetCustomBlock,
} from '../lib/baukasten';
import { widgetSnapshot } from '../lib/widgets';
import { isNativeApp } from '../lib/native';
import { useCalendarEntries } from '../components/calendar';
import { Empty, PageHeader, Panel } from '../components/ui';
import { useUndoable } from '../components/undo';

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

function BlockRow({ block, index, count, hidden, onChange, onMove, onRemove }: {
  block: WidgetBlock; index: number; count: number; hidden: boolean;
  onChange: (patch: Partial<WidgetBlock>) => void; onMove: (dir: -1 | 1) => void; onRemove: () => void;
}) {
  const Icon = KIND_ICONS[block.kind];
  const sources = sourcesFor(block.kind);
  return (
    <li className={`bk-block ${hidden ? 'hidden' : ''}`}>
      <div className="bk-block-head">
        <span className="bk-kind"><Icon size={15} />{KIND_LABELS[block.kind]}</span>
        {hidden && <span className="small muted">passt nicht mehr</span>}
        <span className="grow" />
        <button type="button" className="icon" onClick={() => onMove(-1)} disabled={index === 0} aria-label="Nach oben"><ArrowUp size={15} /></button>
        <button type="button" className="icon" onClick={() => onMove(1)} disabled={index === count - 1} aria-label="Nach unten"><ArrowDown size={15} /></button>
        <button type="button" className="icon" onClick={onRemove} aria-label={`${KIND_LABELS[block.kind]} entfernen`}><X size={15} /></button>
      </div>
      <div className="bk-block-body">
        {sources.length > 0 && (
          <select value={block.source} onChange={(e) => onChange({ source: e.target.value })} aria-label="Was der Baustein zeigt">
            {sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        )}
        {block.kind === 'countdown' && block.source === 'datum' && (
          <div className="row">
            <input type="date" value={block.date ?? ''} onChange={(e) => onChange({ date: e.target.value })} aria-label="Datum" />
            <input type="time" value={block.time ?? ''} onChange={(e) => onChange({ time: e.target.value })} aria-label="Uhrzeit" />
          </div>
        )}
        <input
          value={block.label}
          onChange={(e) => onChange({ label: e.target.value })}
          placeholder={block.kind === 'text' ? 'Dein Text' : block.kind === 'knopf' ? 'Eigene Beschriftung (optional)' : 'Eigene Überschrift (optional)'}
          aria-label={block.kind === 'text' ? 'Text' : 'Beschriftung'}
          maxLength={60}
        />
        <label className="bk-wide">
          <input type="checkbox" className="switch" checked={!!block.wide} onChange={(e) => onChange({ wide: e.target.checked })} />
          <span>Ganze Breite</span>
        </label>
      </div>
    </li>
  );
}

function Editor({ widget, preview, onChange, onDelete }: { widget: CustomWidget; preview?: WidgetCustom; onChange: (w: CustomWidget) => void; onDelete: () => void }) {
  const set = (patch: Partial<CustomWidget>) => onChange({ ...widget, ...patch });
  const setBlock = (id: string, patch: Partial<WidgetBlock>) => set({ blocks: widget.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const move = (i: number, dir: -1 | 1) => {
    const blocks = [...widget.blocks];
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    set({ blocks });
  };
  // Welche Bausteine nicht mehr aufs Widget passen
  const { rows } = layoutRows(widget.blocks, widget.size);
  const shown = new Set(rows.flat().map((b) => b.id));

  return (
    <>
      <div className="bk-stage">
        {preview && <WidgetPreview w={preview} />}
      </div>
      <Panel title="Widget">
        <div className="bk-form">
          <input value={widget.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name" aria-label="Name des Widgets" maxLength={40} />
          <div className="segmented" role="radiogroup" aria-label="Größe">
            {(Object.keys(SIZE_LABELS) as CustomWidgetSize[]).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={widget.size === s} className={widget.size === s ? 'selected' : ''} onClick={() => set({ size: s })}>{SIZE_LABELS[s]}</button>
            ))}
          </div>
          <div className="segmented" role="radiogroup" aria-label="Aussehen">
            {(Object.keys(LOOK_LABELS) as CustomWidgetLook[]).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={widget.look === l} className={widget.look === l ? 'selected' : ''} onClick={() => set({ look: l })}>{LOOK_LABELS[l]}</button>
            ))}
          </div>
        </div>
      </Panel>
      <Panel title="Bausteine">
        {widget.blocks.length === 0 && <p className="muted small">Füg unten den ersten Baustein hinzu.</p>}
        <ul className="bk-blocks">
          {widget.blocks.map((b, i) => (
            <BlockRow
              key={b.id}
              block={b}
              index={i}
              count={widget.blocks.length}
              hidden={!shown.has(b.id)}
              onChange={(patch) => setBlock(b.id, patch)}
              onMove={(dir) => move(i, dir)}
              onRemove={() => set({ blocks: widget.blocks.filter((x) => x.id !== b.id) })}
            />
          ))}
        </ul>
        <p className="muted small">Halbe Bausteine stehen zu zweit nebeneinander. {SIZE_LABELS[widget.size]} hat Platz für {widget.size === 'gross' ? 'vier' : 'zwei'} Zeilen.</p>
        <div className="bk-add">
          {KINDS.map((k) => {
            const Icon = KIND_ICONS[k];
            return <button key={k} type="button" onClick={() => set({ blocks: [...widget.blocks, newBlock(k, newId)] })}><Icon size={15} /> {KIND_LABELS[k]}</button>;
          })}
        </div>
      </Panel>
      <div className="row between bk-footer">
        <button type="button" className="danger" onClick={onDelete}><Trash2 size={15} /> Widget löschen</button>
      </div>
    </>
  );
}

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

  return (
    <div className="baukasten">
      <PageHeader title="Widget-Baukasten" subtitle="Bau dir eigene Widgets für den iPhone-Homescreen – ganz ohne Update." />
      {widgets.length === 0 ? (
        <Panel>
          <Empty>Noch kein eigenes Widget. Ring, Zahl, Liste, Countdown, Knopf und Text lassen sich frei kombinieren.</Empty>
          <div className="row"><button type="button" className="primary" onClick={create}>Erstes Widget bauen</button></div>
        </Panel>
      ) : (
        <>
          <div className="bk-tabs" role="tablist" aria-label="Eigene Widgets">
            {widgets.map((w) => (
              <button key={w.id} type="button" role="tab" aria-selected={w.id === current?.id} className={w.id === current?.id ? 'selected' : ''} onClick={() => setSelected(w.id)}>{w.name.trim() || 'Ohne Namen'}</button>
            ))}
            <button type="button" className="bk-new" onClick={create} aria-label="Neues Widget">+ Neu</button>
          </div>
          {current && (
            <Editor
              key={current.id}
              widget={current}
              preview={previews.find((p) => p.id === current.id)}
              onChange={(w) => save(widgets.map((x) => (x.id === w.id ? w : x)))}
              onDelete={() => { undoable(`Widget „${current.name}“ gelöscht`, (d) => ({ ...d, settings: { ...d.settings, customWidgets: (d.settings.customWidgets ?? []).filter((x) => x.id !== current.id) } })); setSelected(null); }}
            />
          )}
        </>
      )}
      <Panel title="So kommt es aufs iPhone">
        <ol className="bk-steps">
          <li>Auf dem Homescreen lange drücken und oben auf „Bearbeiten“ › „Widget hinzufügen“ tippen.</li>
          <li>Daywerk suchen und „Baukasten“ in der passenden Größe wählen.</li>
          <li>Das Widget lange drücken › „Widget bearbeiten“ und dein Widget auswählen.</li>
        </ol>
        <p className="muted small">{isNativeApp() ? 'Änderungen hier erscheinen nach ein paar Sekunden auf dem Homescreen.' : 'Das Widget selbst gibt es nur in der iPhone-App. Was du hier baust, kommt über den Cloud-Sync mit aufs iPhone.'}</p>
      </Panel>
    </div>
  );
}
