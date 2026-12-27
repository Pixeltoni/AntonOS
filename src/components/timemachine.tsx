import { useEffect, useMemo, useRef, useState } from 'react';
import { normalize, useStore } from '../store';
import type { Collection, Data, DateStr } from '../types';
import { addDays, today } from '../lib/dates';
import { supabase } from '../lib/cloud';
import { compareStates, dayTitle, historySlot, itemTitle, restoreItems, type CollectionDiff } from '../lib/timemachine';
import { LOCAL_DAYS, listDays, loadDay, pruneDays, saveDay } from '../lib/vault';
import { mergeText, useSync } from './sync';
import { useToast } from './toast';
import { askConfirm } from './dialog';
import { Sheet } from './sheet';
import { More, PageHeader, Row } from './ui';
import { amount } from '../lib/headline';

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

/** Ein Bereich im Vergleich: was seitdem fehlt und was damals anders war, jeweils einzeln zurückholbar */
function DiffGroup({ diff, onRestore }: { diff: CollectionDiff; onRestore: (collection: Collection, items: CollectionDiff['removed']) => void }) {
  const [open, setOpen] = useState(false);
  const removed = open ? diff.removed : diff.removed.slice(0, 5);
  const row = (item: CollectionDiff['removed'][number], label: string) => (
    <li key={item.id} className="tm-row">
      <span className="grow">{itemTitle(item)}</span>
      <button type="button" className="small-pill" onClick={() => onRestore(diff.collection, [item])}>{label}</button>
    </li>
  );
  const counts = [diff.removed.length ? `${diff.removed.length} weg` : '', diff.changed.length ? `${diff.changed.length} geändert` : '', diff.added ? `${diff.added} neu` : ''].filter(Boolean).join(', ');
  return (
    <section className="part">
      <h3>{diff.label}, {counts}</h3>
      {diff.removed.length > 0 && <ul className="list">{removed.map((item) => row(item, 'Holen'))}</ul>}
      {diff.removed.length > 5 && !open && <More onClick={() => setOpen(true)}>alle {diff.removed.length} zeigen</More>}
      {diff.removed.length > 1 && <button type="button" className="row-button ruled" onClick={() => onRestore(diff.collection, diff.removed)}>Alle {diff.removed.length} zurückholen</button>}
      {diff.changed.length > 0 && (
        <details className="more-below">
          <summary>{amount(diff.changed.length, 'Eintrag war', 'Einträge waren', '')} damals anders</summary>
          <ul className="list">{diff.changed.slice(0, 30).map((item) => row(item, 'So wie damals'))}</ul>
        </details>
      )}
    </section>
  );
}

/** Zeitmaschine in den Einstellungen: Tag wählen, sehen was anders war, Einzelnes oder alles zurückholen */
export function TimeMachinePanel({ title }: { title: string }) {
  const { user } = useSync();
  const [days, setDays] = useState<DayEntry[] | null>(null);
  const [picked, setPicked] = useState<DayEntry | null>(null);
  const [all, setAll] = useState(false);
  const t = today();
  const y = addDays(t, -1);

  useEffect(() => {
    let alive = true;
    void loadDayList(!!user).then((list) => alive && setDays(list)).catch(() => alive && setDays([]));
    return () => {
      alive = false;
    };
  }, [user]);

  const shown = all ? days : days?.slice(0, 8);
  return (
    <>
      <PageHeader
        title={title}
        headline={days?.length === 0
          ? ['Ab heute merkt sich Daywerk jeden Tag.', `${user ? '60' : '30'} Tage lang.`]
          : ['Zurück zu einem früheren Tag.', 'Hol dir, was seitdem verschwunden ist.']}
      />
      {days === null && <div className="loading" role="status" aria-label="Frühere Tage werden geladen" />}
      <ul className="list">
        {shown?.map((d) => <Row key={d.day} title={dayTitle(d.day, t, y)} value={d.cloud ? '' : 'nur hier'} onClick={() => setPicked(d)} />)}
      </ul>
      {days && !all && days.length > 8 && <More onClick={() => setAll(true)}>alle {days.length} Tage</More>}
      {!!days?.length && <p className="note">Jeder Tag ist so, wie er am Abend war. {user ? 'In der Cloud bleiben 60 Tage, auf diesem Gerät 30.' : 'Auf diesem Gerät bleiben 30 Tage.'}</p>}
      {picked && <DaySheet entry={picked} title={dayTitle(picked.day, t, y)} when={picked.day === y ? 'gestern' : dayTitle(picked.day, t, y)} onClose={() => setPicked(null)} />}
    </>
  );
}

function DaySheet({ entry, title, when, onClose }: { entry: DayEntry; title: string; when: string; onClose: () => void }) {
  const { data, mutate, replaceAll } = useStore();
  const { show } = useToast();
  /** undefined: wird noch geladen */
  const [state, setState] = useState<Data | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void loadState(entry).catch(() => null).then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, [entry]);
  const diffs = useMemo(() => (state ? compareStates(state, data) : []), [state, data]);

  const restore = (collection: Collection, items: CollectionDiff['removed']) => {
    mutate((d) => restoreItems(d, collection, items));
    show(items.length === 1 ? `„${itemTitle(items[0])}“ ist zurück` : `${items.length} Einträge sind zurück`);
  };

  const resetAll = async () => {
    if (!state) return;
    if (!(await askConfirm({ title: `Ganz Daywerk auf den Stand von ${when} zurücksetzen?`, message: 'Alles, was seitdem dazugekommen ist, ist dann weg.', action: 'Zurücksetzen', danger: true }))) return;
    const before = data;
    replaceAll(state);
    show(`Alles ist wieder wie ${when === 'gestern' ? 'gestern' : `am ${when}`}`, { label: 'Widerrufen', run: () => replaceAll(before) }, 10_000);
    onClose();
  };

  return (
    <Sheet title={title} onClose={onClose}>
      {state === undefined && <div className="loading" role="status" aria-label="Der Tag wird geladen" />}
      {state === null && <p className="note danger">Dieser Tag ließ sich nicht laden. Versuch es später noch einmal.</p>}
      {state && diffs.length === 0 && <p className="note">Seitdem hat sich nichts geändert.</p>}
      {diffs.map((diff) => <DiffGroup key={diff.collection} diff={diff} onRestore={restore} />)}
      {state && <button type="button" className="row-button ruled danger tm-reset" onClick={() => void resetAll()}>Alles auf diesen Tag zurücksetzen</button>}
    </Sheet>
  );
}
