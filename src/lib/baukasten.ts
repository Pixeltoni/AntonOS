/**
 * Widget-Baukasten: eigene iPhone-Widgets aus Bausteinen (Ring, Zahl, Liste, Countdown, Knopf, Text).
 * Die App rechnet jeden Baustein hier zu fertigen Texten und Werten aus und legt sie mit dem übrigen
 * Stand in die App Group (`WidgetSnapshot.custom`). Das Widget „Baukasten“ (BaukastenWidget.swift)
 * zeichnet nur noch die fertigen Zeilen – neue Widgets brauchen so keinen neuen Build.
 */
import type { BlockKind, CustomWidget, CustomWidgetLook, CustomWidgetSize, Data, DateStr, ID, WidgetBlock } from '../types';
import type { WidgetSnapshot } from './widgets';
import { parseDate } from './dates';
import { startAt } from './calendar';
import { daySummary, defaultNutrition } from './nutrition';
import { listTasks } from './tasks';

export const SIZE_LABELS: Record<CustomWidgetSize, string> = { klein: 'Klein', mittel: 'Mittel', gross: 'Groß' };
/** „hell“ folgt dem iPhone; „gruen“ war früher eine grüne Fläche und ist jetzt immer hell (Kennungen bleiben für alte Daten) */
export const LOOK_LABELS: Record<CustomWidgetLook, string> = { hell: 'Automatisch', gruen: 'Hell', dunkel: 'Dunkel' };
/** Zeilen je Größe (jede Zeile: ein breiter oder zwei halbe Bausteine) */
export const ROWS: Record<CustomWidgetSize, number> = { klein: 2, mittel: 2, gross: 4 };
/** Höhe der Inhaltsfläche in Punkten (iPhone, 12 pt Rand) – für die Zahl der Listenzeilen */
const HEIGHT: Record<CustomWidgetSize, number> = { klein: 134, mittel: 134, gross: 330 };

export const KIND_LABELS: Record<BlockKind, string> = { ring: 'Ring', zahl: 'Zahl', liste: 'Liste', countdown: 'Countdown', knopf: 'Knopf', text: 'Text' };

const BRAND = '#2BB85D';

/** Kennzahlen für Ring und Zahl */
export const METRICS: { id: string; label: string; page: string }[] = [
  { id: 'ring1', label: 'Ring außen', page: 'gewohnheiten' },
  { id: 'ring2', label: 'Ring Mitte', page: 'gewohnheiten' },
  { id: 'ring3', label: 'Ring innen', page: 'gewohnheiten' },
  { id: 'aufgaben', label: 'Aufgaben heute', page: 'aufgaben' },
  { id: 'gewohnheiten', label: 'Gewohnheiten heute', page: 'gewohnheiten' },
  { id: 'kcal', label: 'Kalorien', page: 'essen' },
  { id: 'eiweiss', label: 'Eiweiß', page: 'essen' },
  { id: 'wasser', label: 'Wasser', page: 'essen' },
  { id: 'schritte', label: 'Schritte', page: 'gewohnheiten' },
  { id: 'training', label: 'Trainings der Woche', page: 'training' },
  { id: 'karten', label: 'Fällige Lernkarten', page: 'lernen' },
  { id: 'budget', label: 'Budget übrig', page: 'finanzen' },
  { id: 'einkauf', label: 'Einkaufsliste', page: 'einkauf' },
  { id: 'zigaretten', label: 'Zigaretten heute', page: 'rauchen' },
];

export const LISTS: { id: string; label: string; page: string }[] = [
  { id: 'aufgaben', label: 'Aufgaben heute', page: 'aufgaben' },
  { id: 'termine', label: 'Termine heute und morgen', page: 'kalender' },
  { id: 'einkauf', label: 'Einkaufsliste', page: 'einkauf' },
  { id: 'gewohnheiten', label: 'Gewohnheiten', page: 'gewohnheiten' },
];

export const COUNTDOWNS: { id: string; label: string; page: string }[] = [
  { id: 'pruefung', label: 'Nächste Prüfung', page: 'pruefungen' },
  { id: 'reise', label: 'Nächste Reise', page: 'reisen' },
  { id: 'termin', label: 'Nächster Termin', page: 'kalender' },
  { id: 'wecker', label: 'Nächster Wecker', page: 'wecker' },
  { id: 'datum', label: 'Eigenes Datum', page: 'kalender' },
];

/** Knöpfe öffnen die App an der richtigen Stelle (Links in parseWidgetLink) */
export const BUTTONS: { id: string; label: string; url: string; icon: string }[] = [
  { id: 'fokus', label: 'Fokus starten', url: 'antonos://fokus-start', icon: 'timer' },
  { id: 'assistent', label: 'Assistent', url: 'antonos://assistent', icon: 'sparkles' },
  { id: 'routine', label: 'Routine weiter', url: 'antonos://routine-weiter', icon: 'checklist' },
];

/** Seiten, die ein Knopf öffnen kann (`seite:<pfad>`) */
export const BUTTON_PAGES: { path: string; label: string; icon: string }[] = [
  { path: 'essen', label: 'Essen', icon: 'fork.knife' },
  { path: 'aufgaben', label: 'Aufgaben', icon: 'checkmark.circle' },
  { path: 'kalender', label: 'Kalender', icon: 'calendar' },
  { path: 'einkauf', label: 'Einkaufsliste', icon: 'cart' },
  { path: 'training', label: 'Training', icon: 'figure.strengthtraining.traditional' },
  { path: 'lernen', label: 'Lernkarten', icon: 'rectangle.on.rectangle' },
  { path: 'notizen', label: 'Notizen', icon: 'note.text' },
  { path: 'tagebuch', label: 'Tagebuch', icon: 'book' },
  { path: 'finanzen', label: 'Finanzen', icon: 'eurosign.circle' },
  { path: 'gewohnheiten', label: 'Gewohnheiten', icon: 'circle.circle' },
  { path: 'licht', label: 'Licht', icon: 'lightbulb' },
  { path: 'wecker', label: 'Wecker', icon: 'alarm' },
];

/** Welche Quellen ein Baustein haben kann (für die Auswahl im Baukasten) */
export function sourcesFor(kind: BlockKind): { id: string; label: string }[] {
  switch (kind) {
    case 'ring':
    case 'zahl':
      return METRICS;
    case 'liste':
      return LISTS;
    case 'countdown':
      return COUNTDOWNS;
    case 'knopf':
      return [...BUTTONS, ...BUTTON_PAGES.map((p) => ({ id: `seite:${p.path}`, label: `${p.label} öffnen` }))];
    case 'text':
      return [];
  }
}

export function newBlock(kind: BlockKind, newId: () => ID): WidgetBlock {
  const first = sourcesFor(kind)[0]?.id ?? '';
  return { id: newId(), kind, source: kind === 'liste' ? 'aufgaben' : kind === 'countdown' ? 'pruefung' : first, label: kind === 'text' ? 'Heute zählt.' : '', wide: kind === 'liste' || kind === 'text' };
}

/** Vorlage für ein neues Widget */
export function newWidget(newId: () => ID, count = 0): CustomWidget {
  return {
    id: newId(),
    name: count ? `Mein Widget ${count + 1}` : 'Mein Widget',
    size: 'mittel',
    look: 'hell',
    blocks: [
      { id: newId(), kind: 'ring', source: 'ring1', label: '' },
      { id: newId(), kind: 'zahl', source: 'aufgaben', label: '' },
      { id: newId(), kind: 'countdown', source: 'pruefung', label: '' },
      { id: newId(), kind: 'knopf', source: 'fokus', label: '' },
    ],
  };
}

/* ---------- Anordnung ---------- */

/** Bausteine in Zeilen: ein breiter allein, zwei halbe nebeneinander. Was nicht mehr passt, fällt weg. */
export function layoutRows<T extends Pick<WidgetBlock, 'wide'>>(blocks: T[], size: CustomWidgetSize): { rows: T[][]; hidden: number } {
  const rows: T[][] = [];
  let used = 0;
  for (const b of blocks) {
    const last = rows[rows.length - 1];
    if (!b.wide && last && last.length === 1 && !last[0].wide) last.push(b);
    else rows.push([b]);
    if (rows.length <= ROWS[size]) used++;
  }
  return { rows: rows.slice(0, ROWS[size]), hidden: blocks.length - used };
}

/** Wie viele Listeneinträge in eine Zeile passen */
export function listLines(size: CustomWidgetSize, rows: number): number {
  // je Zeile 6 pt Abstand, im Kästchen 16 pt Innenrand und 14 pt Überschrift, je Eintrag 15 pt
  const r = Math.max(1, rows);
  return Math.max(1, Math.min(8, Math.floor(((HEIGHT[size] - 6 * (r - 1)) / r - 30) / 15)));
}

/* ---------- Werte ausrechnen ---------- */

export interface WidgetCustomItem {
  text: string;
  done: boolean;
  color: string;
}

/** Fertig ausgerechneter Baustein – Felder gleich halten mit `WCustomBlock` (BaukastenWidget.swift) */
export interface WidgetCustomBlock {
  kind: BlockKind;
  wide: boolean;
  /** Kleine Überschrift */
  label: string;
  /** Hauptwert (Zahl, Ring-Mitte, Knopf-Text, Text) */
  text: string;
  /** Zusatz unter dem Wert */
  sub: string;
  /** Anteil für Ring bzw. Balken, -1 = keiner */
  share: number;
  color: string;
  items: WidgetCustomItem[];
  /** Countdown-Ziel (ms), 0 = keins */
  at: number;
  url: string;
  /** SF-Symbol für Knöpfe */
  icon: string;
}

/** Ein eigenes Widget im Stand – Felder gleich halten mit `WCustom` */
export interface WidgetCustom {
  id: ID;
  name: string;
  size: CustomWidgetSize;
  look: CustomWidgetLook;
  rows: WidgetCustomBlock[][];
  /** Listenzeilen je Liste */
  lines: number;
}

type Base = Omit<WidgetSnapshot, 'custom'>;

const de = (v: number, digits = 0) => v.toLocaleString('de-DE', { maximumFractionDigits: digits });
const money = (v: number) => `${de(Math.round(v))} €`;
const clamp = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.round(v * 1000) / 1000) : 0);
const link = (page: string) => `antonos://open/${page}`;

interface Value { label: string; text: string; sub: string; share: number; color: string }

/** Kennzahl für Ring und Zahl */
export function metricValue(id: string, data: Data, base: Base): Value {
  const day = base.day;
  switch (id) {
    case 'ring1':
    case 'ring2':
    case 'ring3': {
      const r = base.rings[Number(id.slice(4)) - 1];
      return r ? { label: r.label, text: r.text, sub: '', share: clamp(r.share), color: r.color } : { label: 'Ring', text: '–', sub: '', share: 0, color: BRAND };
    }
    case 'aufgaben': {
      // Alle heute erledigten zählen (base.tasks ist fürs Widget auf 8 gekürzt)
      const done = listTasks(data.tasks).filter((t) => t.status === 'erledigt' && t.completedAt === day).length;
      const total = done + base.tasksOpen;
      return { label: 'Aufgaben', text: String(base.tasksOpen), sub: 'offen', share: total ? clamp(done / total) : 1, color: BRAND };
    }
    case 'gewohnheiten': {
      const done = base.habits.filter((h) => h.done).length;
      return { label: 'Gewohnheiten', text: `${done}/${base.habits.length}`, sub: 'erledigt', share: base.habits.length ? clamp(done / base.habits.length) : 0, color: '#5EE6C8' };
    }
    case 'kcal':
    case 'eiweiss':
    case 'wasser': {
      const settings = { ...defaultNutrition(), ...(data.settings.nutrition ?? {}) };
      const d = daySummary(data, settings, day);
      if (id === 'kcal') return { label: 'Kalorien', text: de(d.kcal), sub: `von ${de(settings.kcal)} kcal`, share: clamp(d.kcal / settings.kcal), color: '#3FD674' };
      if (id === 'eiweiss') return { label: 'Eiweiß', text: `${de(d.protein)} g`, sub: `von ${d.proteinGoal} g`, share: clamp(d.protein / d.proteinGoal), color: '#9BD62F' };
      return { label: 'Wasser', text: `${de(d.water / 1000, 2)} l`, sub: `von ${de(settings.water / 1000, 2)} l`, share: clamp(d.water / settings.water), color: '#37C8B4' };
    }
    case 'schritte': {
      const steps = (data.healthDays ?? []).find((h) => h.date === day)?.steps ?? 0;
      return { label: 'Schritte', text: de(steps), sub: 'von 10.000', share: clamp(steps / 10_000), color: BRAND };
    }
    case 'training': {
      const t = base.training;
      return t ? { label: 'Training', text: `${t.weekDone}/${t.weekGoal}`, sub: 'diese Woche', share: t.weekGoal ? clamp(t.weekDone / t.weekGoal) : 0, color: BRAND } : { label: 'Training', text: '0', sub: 'diese Woche', share: 0, color: BRAND };
    }
    case 'karten':
      return { label: 'Lernkarten', text: String(base.cardsDue), sub: 'fällig', share: -1, color: '#AF52DE' };
    case 'budget': {
      const b = base.budget;
      if (!b) return { label: 'Budget', text: '–', sub: 'kein Budget', share: -1, color: '#FF9500' };
      return { label: `Budget ${b.month}`, text: money(b.available), sub: b.budget > 0 ? `von ${money(b.budget)}` : 'Saldo', share: b.budget > 0 ? clamp(Math.max(0, b.available) / b.budget) : -1, color: '#FF9500' };
    }
    case 'einkauf':
      return { label: 'Einkauf', text: String(base.shoppingOpen), sub: 'offen', share: -1, color: BRAND };
    case 'zigaretten': {
      const s = base.smoking;
      return { label: 'Zigaretten', text: String(s?.today ?? 0), sub: s?.limit ? `von ${s.limit}` : 'heute', share: s?.limit ? clamp((s.today ?? 0) / s.limit) : -1, color: '#8E8E93' };
    }
    default:
      return { label: '', text: '–', sub: '', share: -1, color: BRAND };
  }
}

function listItems(id: string, base: Base): WidgetCustomItem[] {
  switch (id) {
    case 'aufgaben':
      return base.tasks.map((t) => ({ text: t.title, done: t.done, color: t.overdue ? '#FF3B30' : BRAND }));
    case 'termine':
      return base.agenda.map((a) => ({ text: `${a.day !== base.day ? 'Morgen ' : ''}${a.time ? `${a.time} ` : ''}${a.title}`, done: false, color: a.color }));
    case 'einkauf':
      return base.shopping.map((s) => ({ text: s.amount ? `${s.amount} ${s.name}` : s.name, done: s.done, color: BRAND }));
    case 'gewohnheiten':
      return base.habits.map((h) => ({ text: h.name, done: h.done, color: '#5EE6C8' }));
    default:
      return [];
  }
}

const dayLabel = (at: number) => new Date(at).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });

/** Zeitpunkt und Titel des Countdowns */
function countdownTarget(block: WidgetBlock, base: Base, now: Date): { at: number; title: string; color: string } | null {
  switch (block.source) {
    case 'pruefung':
      return base.exam ? { at: startAt(base.exam.date, base.exam.time || '00:00'), title: base.exam.title, color: base.exam.color } : null;
    case 'reise':
      return base.trip ? { at: startAt(base.trip.date, '00:00'), title: base.trip.title, color: base.trip.color } : null;
    case 'termin': {
      const next = base.agenda.find((a) => a.time && startAt(a.day, a.time) > now.getTime());
      return next ? { at: startAt(next.day, next.time), title: next.title, color: next.color } : null;
    }
    case 'wecker': {
      const r = base.alarm?.rings.find((x) => x.at > now.getTime());
      return r ? { at: r.at, title: r.title || 'Wecker', color: '#FF9500' } : null;
    }
    case 'datum':
      return block.date ? { at: startAt(block.date, block.time || '00:00'), title: block.label || 'Countdown', color: BRAND } : null;
    default:
      return null;
  }
}

/** „in 12 Tagen“, „morgen“, „in 3 Std.“ – das Widget zählt selbst weiter, das hier ist nur der Startwert */
export function countdownText(at: number, now: Date): string {
  const ms = at - now.getTime();
  if (ms <= 0) return 'jetzt';
  const days = Math.round((parseDate(toDay(new Date(at))).getTime() - parseDate(toDay(now)).getTime()) / 86_400_000);
  if (days >= 2) return `${days} Tage`;
  if (days === 1) return 'morgen';
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h > 0 ? `${h} Std. ${m} Min.` : `${m} Min.`;
}

const toDay = (d: Date): DateStr => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const empty = (kind: BlockKind, wide: boolean): WidgetCustomBlock => ({ kind, wide, label: '', text: '', sub: '', share: -1, color: BRAND, items: [], at: 0, url: '', icon: '' });

/** Einen Baustein ausrechnen */
export function resolveBlock(block: WidgetBlock, data: Data, base: Base, now: Date): WidgetCustomBlock {
  const out = empty(block.kind, !!block.wide);
  const own = block.label.trim();
  switch (block.kind) {
    case 'ring':
    case 'zahl': {
      const v = metricValue(block.source, data, base);
      const page = METRICS.find((m) => m.id === block.source)?.page ?? 'heute';
      return { ...out, label: own || v.label, text: v.text, sub: v.sub, share: v.share, color: v.color, url: link(page) };
    }
    case 'liste': {
      const def = LISTS.find((l) => l.id === block.source);
      const items = listItems(block.source, base).slice(0, 8);
      return { ...out, label: own || def?.label || 'Liste', items, text: items.length ? '' : 'Nichts offen', url: link(def?.page ?? 'heute') };
    }
    case 'countdown': {
      const def = COUNTDOWNS.find((c) => c.id === block.source);
      const target = countdownTarget(block, base, now);
      if (!target) return { ...out, label: own || def?.label || 'Countdown', text: 'Nichts geplant', url: link(def?.page ?? 'kalender') };
      return { ...out, label: own || target.title, text: countdownText(target.at, now), sub: dayLabel(target.at), at: target.at, color: target.color, url: link(def?.page ?? 'kalender') };
    }
    case 'knopf': {
      const button = BUTTONS.find((b) => b.id === block.source);
      if (button) return { ...out, text: own || button.label, url: button.url, icon: button.icon };
      const page = BUTTON_PAGES.find((p) => `seite:${p.path}` === block.source) ?? BUTTON_PAGES[0];
      return { ...out, text: own || page.label, url: link(page.path), icon: page.icon };
    }
    case 'text':
      return { ...out, text: own };
  }
}

/** Alle eigenen Widgets für den Stand */
export function customWidgets(data: Data, base: Base, now: Date): WidgetCustom[] {
  return (data.settings.customWidgets ?? []).map((w) => {
    const { rows } = layoutRows(w.blocks, w.size);
    return {
      id: w.id,
      name: w.name.trim() || 'Mein Widget',
      size: w.size,
      look: w.look,
      rows: rows.map((row) => row.map((b) => resolveBlock(b, data, base, now))),
      lines: listLines(w.size, rows.length),
    };
  });
}
