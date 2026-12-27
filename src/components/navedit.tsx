import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Eye, EyeOff, GripVertical } from 'lucide-react';
import type { NavItem } from '../types';
import { moveNavItem } from '../lib/areas';
import { bump, tap } from '../lib/haptics';
import { moveItem } from '../lib/layout';
import { askConfirm } from './dialog';
import { NavIcon } from './icons';

/**
 * Bereiche bzw. die Leiste am PC anpassen: am Griff ziehen (auch in eine andere Gruppe), Namen und Gruppen antippen
 * und umbenennen, Seiten ausblenden. Ein eigenes Zeichen ersetzt das Symbol.
 */
export function NavEditor({ items, onChange }: { items: NavItem[]; onChange: (items: NavItem[]) => void }) {
  const [draft, setDraft] = useState<NavItem[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [extra, setExtra] = useState<string[]>([]);
  const list = draft ?? items;
  const current = useRef(list);
  current.current = list;
  const names = [...new Set([...list.map((i) => i.group), ...extra])];

  const set = (path: string, patch: Partial<NavItem>) => onChange(items.map((x) => (x.path === path ? { ...x, ...patch } : x)));
  const renameGroup = (from: string, to: string) => {
    if (to === from) return;
    setExtra((x) => x.filter((g) => g !== from));
    onChange(items.map((x) => (x.group === from ? { ...x, group: to } : x)));
  };

  const startDrag = (path: string) => (e: ReactPointerEvent) => {
    e.preventDefault();
    bump();
    setDragging(path);
    setDraft(items);
    // Am Rand mitscrollen, solange gezogen wird
    let edge = 0;
    const scroller = window.setInterval(() => edge && window.scrollBy(0, edge), 16);
    const place = (next: NavItem[]) => {
      if (next === current.current) return;
      tap();
      current.current = next;
      setDraft(next);
    };
    const move = (ev: PointerEvent) => {
      edge = ev.clientY < 90 ? -10 : ev.clientY > window.innerHeight - 140 ? 10 : 0;
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const now = current.current;
      const over = el?.closest<HTMLElement>('[data-nav-item]')?.dataset.navItem;
      if (over) {
        if (over === path) return;
        const at = (p: string) => now.findIndex((i) => i.path === p);
        const group = now[at(over)]?.group ?? '';
        place(moveNavItem(now, path, at(path) < at(over) ? { after: over, group } : { before: over, group }));
        return;
      }
      const zone = el?.closest<HTMLElement>('[data-nav-group]')?.dataset.navGroup;
      if (zone !== undefined && now.find((i) => i.path === path)?.group !== zone) place(moveNavItem(now, path, { group: zone }));
    };
    const end = () => {
      window.clearInterval(scroller);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      onChange(current.current);
      setDragging(null);
      setDraft(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  return (
    <div className="nav-editor">
      {names.map((group) => (
        <section key={group} data-nav-group={group}>
          <input
            className="nav-editor-group" defaultValue={group} placeholder="Ohne Gruppe" aria-label={group ? `Gruppe ${group} umbenennen` : 'Gruppe benennen'}
            onBlur={(e) => renameGroup(group, e.target.value.trim())} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          <ul className="list">
            {list.map((item, i) => item.group === group && (
              <li key={item.path} data-nav-item={item.path} className={`${dragging === item.path ? 'dragging' : ''} ${item.hidden ? 'is-hidden' : ''}`}>
                <label className="nav-editor-icon" title="Eigenes Zeichen">
                  <NavIcon item={item} size={22} />
                  <input value={item.icon} onChange={(e) => set(item.path, { icon: e.target.value })} aria-label={`Eigenes Zeichen für ${item.label} (leer = normales Symbol)`} maxLength={4} />
                </label>
                <input className="grow" value={item.label} onChange={(e) => set(item.path, { label: e.target.value })} aria-label={`Name für ${item.label || item.path}`} />
                {item.path !== 'einstellungen' && (
                  <button type="button" className="icon" onClick={() => set(item.path, { hidden: !item.hidden })} aria-pressed={!item.hidden} aria-label={`${item.label} zeigen`}>
                    {item.hidden ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                )}
                <button
                  type="button" className="icon grip" onPointerDown={startDrag(item.path)} aria-label={`${item.label} verschieben (Pfeiltasten)`}
                  onKeyDown={(e) => {
                    const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                    if (!dir) return;
                    e.preventDefault();
                    const next = moveItem(items, i, dir);
                    onChange(next.map((x) => (x.path === item.path ? { ...x, group: items[i + dir]?.group ?? x.group } : x)));
                  }}
                >
                  <GripVertical size={20} />
                </button>
              </li>
            ))}
            {!list.some((i) => i.group === group) && <li className="muted">Zieh Seiten am Griff hierher.</li>}
          </ul>
        </section>
      ))}
      <div className="row wrap">
        <button type="button" onClick={() => setExtra((x) => [...x, `Neue Gruppe${x.length ? ` ${x.length + 1}` : ''}`])}>Neue Gruppe</button>
        <button type="button" className="danger" onClick={() => void askConfirm({ title: 'Alles auf den Standard zurücksetzen?', message: 'Namen, Gruppen und Reihenfolge sind dann wieder wie am Anfang.', action: 'Zurücksetzen', danger: true }).then((ok) => ok && onChange([]))}>Zurücksetzen</button>
      </div>
    </div>
  );
}
