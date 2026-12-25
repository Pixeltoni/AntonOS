import { useEffect, useMemo, useRef, useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { normalize, useStore } from '../store';
import type { Collection, Data, DateStr } from '../types';
import { addDays, today } from '../lib/dates';
import { supabase } from '../lib/cloud';
import { compareStates, dayTitle, historySlot, itemTitle, restoreItems, type CollectionDiff } from '../lib/timemachine';
import { LOCAL_DAYS, listDays, loadDay, pruneDays, saveDay } from '../lib/vault';
import { mergeText, useSync } from './sync';
import { useToast } from './toast';
import { askConfirm } from './dialog';

/** Hält auf dem Gerät einen Stand je Tag fest (der letzte des Tages bleibt) und räumt alte weg */
export function useDailySnapshot() {
  const { data } = useStore();
  const pruned = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      const day = today();
      void saveDay(day, data);
      if (!pruned.current) {
        pruned.current = true;
        void pruneDays(addDays(day, -LOCAL_DAYS));
      }
    }, 20_000);
    return () => clearTimeout(timer);
  }, [data]);
}

/** Kurzer Hinweis, wenn der Abgleich Änderungen zweier Geräte zusammengeführt hat */
export function useMergeNotice() {
  const { merged } = useSync();
  const { show } = useToast();
  const seen = useRef(0);
  useEffect(() => {
    if (!merged || merged.at === seen.current) return;
    seen.current = merged.at;
    show(mergeText(merged), undefined, 5000);
  }, [merged, show]);
}

interface DayEntry {
  day: DateStr;
  cloud: boolean;
  local: boolean;
}

/** So lange hält die Cloud Tagesstände (Plätze im Ring-Speicher, siehe historySlot) */
const CLOUD_DAYS = 60;

/** Tage aus der Cloud (falls angemeldet) und vom Gerät */
async function loadDayList(signedIn: boolean): Promise<DayEntry[]> {
  const map = new Map<DateStr, DayEntry>();
  for (const day of await listDays()) map.set(day, { day, cloud: false, local: true });
  if (signedIn) {
    // Der Ring-Speicher überschreibt alte Plätze erst, wenn wieder gespeichert wird: Älteres als 60 Tage nicht zeigen
    const { data: rows } = await supabase.from('user_data_history').select('day').gte('day', addDays(today(), -CLOUD_DAYS)).order('day', { ascending: false });
    for (const r of (rows ?? []) as { day: string }[]) {
      const cur = map.get(r.day);
      map.set(r.day, { day: r.day, cloud: true, local: cur?.local ?? false });
    }
  }
  const t = today();
  return [...map.values()].filter((d) => d.day < t).sort((a, b) => b.day.localeCompare(a.day));
}

async function loadState(entry: DayEntry): Promise<Data | null> {
  if (entry.cloud) {
    const { data: row } = await supabase.from('user_data_history').select('data').eq('slot', historySlot(entry.day)).eq('day', entry.day).maybeSingle();
    if (row?.data) return normalize(row.data);
  }
  if (entry.local) {
    const d = await loadDay(entry.day);
    if (d) return normalize(d);
  }
  return null;
}

function DiffGroup({ diff, onRestore }: { diff: CollectionDiff; onRestore: (collection: Collection, items: CollectionDiff['removed']) => void }) {
  const [open, setOpen] = useState(false);
  const removed = open ? diff.removed : diff.removed.slice(0, 5);
  return (
    <div className="tm-group">
      <div className="row between tm-group-head">
        <strong>{diff.label}</strong>
        <span className="muted small">
          {[diff.removed.length ? `${diff.removed.length} weg` : '', diff.changed.length ? `${diff.changed.length} geändert` : '', diff.added ? `${diff.added} neu` : ''].filter(Boolean).join(' · ')}
        </span>
      </div>
      {diff.removed.length > 0 && (
        <ul className="list dense tm-list">
          {removed.map((item) => (
            <li key={item.id} className="row">
              <span className="grow">{itemTitle(item)}</span>
              <button type="button" className="small" onClick={() => onRestore(diff.collection, [item])}>Holen</button>
            </li>
          ))}
          {diff.removed.length > 5 && !open && <li><button type="button" className="link small" onClick={() => setOpen(true)}>Alle {diff.removed.length} zeigen</button></li>}
        </ul>
      )}
      {diff.removed.length > 1 && <button type="button" className="small tm-all" onClick={() => onRestore(diff.collection, diff.removed)}>Alle {diff.removed.length} zurückholen</button>}
      {diff.changed.length > 0 && (
        <details className="tm-changed">
          <summary className="small">Damals anders ({diff.changed.length})</summary>
          <ul className="list dense tm-list">
            {diff.changed.slice(0, 30).map((item) => (
              <li key={item.id} className="row">
                <span className="grow">{itemTitle(item)}</span>
                <button type="button" className="small" onClick={() => onRestore(diff.collection, [item])}>Alten Stand holen</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Zeitmaschine in den Einstellungen: Tag wählen, sehen was anders war, Einzelnes oder alles zurückholen */
export function TimeMachinePanel() {
  const { data, mutate, replaceAll } = useStore();
  const { user } = useSync();
  const { show } = useToast();
  const [days, setDays] = useState<DayEntry[] | null>(null);
  const [picked, setPicked] = useState<DayEntry | null>(null);
  const [state, setState] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const t = today();
  const y = addDays(t, -1);

  useEffect(() => {
    let alive = true;
    void loadDayList(!!user).then((list) => alive && setDays(list)).catch(() => alive && setDays([]));
    return () => {
      alive = false;
    };
  }, [user]);

  const pick = async (entry: DayEntry) => {
    setPicked(entry);
    setState(null);
    setBusy(true);
    const loaded = await loadState(entry).catch(() => null);
    setBusy(false);
    setState(loaded);
    if (!loaded) show('Dieser Stand ließ sich nicht laden.');
  };

  const diffs = useMemo(() => (state ? compareStates(state, data) : []), [state, data]);

  const restore = (collection: Collection, items: CollectionDiff['removed']) => {
    mutate((d) => restoreItems(d, collection, items));
    show(items.length === 1 ? `„${itemTitle(items[0])}“ ist zurück` : `${items.length} Einträge sind zurück`);
  };

  const resetAll = async () => {
    if (!state || !picked) return;
    const when = picked.day === y ? 'gestern' : dayTitle(picked.day, t, y);
    if (!(await askConfirm({ title: `Ganz Daywerk auf den Stand von ${when} zurücksetzen?`, message: 'Alles, was seitdem dazugekommen ist, ist dann weg.', action: 'Zurücksetzen', danger: true }))) return;
    const before = data;
    replaceAll(state);
    show(`Stand von ${when} wiederhergestellt`, { label: 'Rückgängig', run: () => replaceAll(before) }, 10_000);
  };

  if (days === null) return <p className="muted small">Lade frühere Stände …</p>;
  if (days.length === 0) {
    return <p className="muted small">Noch keine früheren Stände. Daywerk hält ab heute jeden Tag einen Stand fest{user ? ' – in der Cloud 60 Tage, auf diesem Gerät 30' : ' (auf diesem Gerät, 30 Tage)'}.</p>;
  }

  return (
    <div className="tm">
      <p className="muted small">Jeder Tag als Stand vom Abend{user ? ', in der Cloud 60 Tage lang' : ', auf diesem Gerät 30 Tage lang'}. Wähle einen Tag und hol dir zurück, was seitdem verschwunden ist.</p>
      <div className="tm-days" role="listbox" aria-label="Tag wählen">
        {days.map((d) => (
          <button key={d.day} type="button" role="option" aria-selected={picked?.day === d.day} className={picked?.day === d.day ? 'selected' : ''} onClick={() => void pick(d)}>
            <History size={13} /> {dayTitle(d.day, t, y)}
          </button>
        ))}
      </div>
      {busy && <p className="muted small">Lade Stand …</p>}
      {picked && state && (
        <div className="tm-result">
          <h3>{picked.day === y ? 'Stand von gestern' : `Stand vom ${dayTitle(picked.day, t, y)}`}</h3>
          {diffs.length === 0 ? <p className="muted small">Seitdem hat sich nichts geändert.</p> : diffs.map((diff) => <DiffGroup key={diff.collection} diff={diff} onRestore={restore} />)}
          <button type="button" className="danger tm-reset" onClick={() => void resetAll()}><RotateCcw size={15} /> Alles auf diesen Stand zurücksetzen</button>
        </div>
      )}
    </div>
  );
}
