import { useState } from 'react';
import { ArrowUpRight, Pencil, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { Tool } from '../types';
import { safeHttpUrl } from '../lib/life';
import { amount } from '../lib/headline';
import { usePressMenu } from '../components/pressmenu';
import { AddButton, Sheet } from '../components/sheet';
import { Empty, PageHeader, Panel } from '../components/ui';
import { useDelete } from '../components/undo';

const CATEGORIES = ['Studium', 'Produktivität', 'Design', 'KI', 'Finanzen', 'Sonstiges'];

type Draft = Omit<Tool, 'id'>;

const hostOf = (tool: Tool) => {
  const url = safeHttpUrl(tool.url);
  return url ? new URL(url).hostname.replace(/^www\./, '') : '';
};

/** Links als Zeilen; Halten öffnet Bearbeiten und Löschen */
function LinkList({ tools, onEdit }: { tools: Tool[]; onEdit?: (tool: Tool) => void }) {
  const del = useDelete();
  const menu = usePressMenu();
  return (
    <ul className="list" style={{ ['--inset' as string]: '52px' }}>
      {tools.map((t) => {
        const press = onEdit && menu.press(() => ({
          title: t.name, hint: hostOf(t),
          entries: [
            { label: 'Bearbeiten', icon: <Pencil size={20} />, run: () => onEdit(t) },
            { label: 'Löschen', icon: <Trash2 size={20} />, danger: true, run: () => del('tools', t.id, `„${t.name}“`) },
          ],
        }));
        return (
          <li key={t.id}>
            <a className="row-button" href={safeHttpUrl(t.url) ?? undefined} target="_blank" rel="noopener noreferrer" {...press}>
              <span className="letter" aria-hidden="true">{t.name.trim()[0]?.toUpperCase() ?? '?'}</span>
              <span className="grow"><strong>{t.name}</strong><small>{hostOf(t)}</small></span>
              <ArrowUpRight size={18} className="chevron" aria-hidden="true" />
            </a>
          </li>
        );
      })}
      {menu.element}
    </ul>
  );
}

/** Für die Übersicht */
export function ToolLinks({ tools }: { tools: Tool[] }) {
  if (tools.length === 0) return <Empty>Noch keine Links. <a href="#/tools">Hinzufügen</a></Empty>;
  return <LinkList tools={tools} />;
}

function ToolSheet({ tool, onClose }: { tool?: Tool; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const [t, setT] = useState<Draft>(() => (tool ? { name: tool.name, url: tool.url, category: tool.category } : { name: '', url: '', category: CATEGORIES[0] }));
  const [error, setError] = useState('');
  return (
    <Sheet
      title={tool ? 'Link' : 'Neuer Link'}
      submitLabel={tool ? 'Sichern' : 'Hinzufügen'}
      submitDisabled={!t.name.trim() || !t.url.trim()}
      onClose={onClose}
      onSubmit={() => {
        const safe = safeHttpUrl(t.url);
        if (!safe) return setError('Das ist keine gültige Webadresse.');
        const final = { name: t.name.trim(), url: safe, category: t.category.trim() || 'Sonstiges' };
        if (tool) update('tools', tool.id, final);
        else add('tools', final);
        onClose();
      }}
    >
      <label className="name-field"><span>Name</span><input autoFocus={!tool} value={t.name} placeholder="z. B. Moodle" onChange={(e) => setT({ ...t, name: e.target.value })} /></label>
      <label>Webadresse<input value={t.url} placeholder="https://…" inputMode="url" onChange={(e) => setT({ ...t, url: e.target.value })} />{error && <small className="danger" role="alert">{error}</small>}</label>
      <label>
        Kategorie
        <input list="tool-categories" value={t.category} onChange={(e) => setT({ ...t, category: e.target.value })} />
        <datalist id="tool-categories">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
      </label>
      {tool && <button type="button" className="row-button ruled danger" onClick={() => { del('tools', tool.id, `„${tool.name}“`); onClose(); }}>Link löschen</button>}
    </Sheet>
  );
}

export function Tools() {
  const { data } = useStore();
  const [sheet, setSheet] = useState<{ tool?: Tool } | null>(null);
  const groups = [...new Set(data.tools.map((t) => t.category))];
  const n = data.tools.length;
  return (
    <>
      <PageHeader
        title="Tools"
        headline={n ? [`${amount(n, 'Link', 'Links', '')}.`, 'Halt einen gedrückt, um ihn zu ändern.'] : ['Noch keine Links.', 'Sammle hier, was du oft öffnest.']}
        actions={<AddButton label="Neuer Link" onClick={() => setSheet({})} />}
      />
      {groups.map((g) => <Panel key={g} title={g}><LinkList tools={data.tools.filter((t) => t.category === g)} onEdit={(tool) => setSheet({ tool })} /></Panel>)}
      {sheet && <ToolSheet tool={sheet.tool} onClose={() => setSheet(null)} />}
    </>
  );
}
