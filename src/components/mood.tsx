import { useEffect, useState, type CSSProperties } from 'react';
import { useStore } from '../store';
import type { DateStr } from '../types';
import { parseDate, today } from '../lib/dates';
import { arcPoint, moodShape } from '../lib/arc';
import { bump, tick } from '../lib/haptics';
import { lastDays, MOODS, moodOf } from '../lib/review';
import { Arc, Curve } from './line';
import { Stepper } from './ui';

/** Stimmung auf der Linie: von „Schwer“ bis „Richtig gut“. Mit `shape` zeichnet sich die Form dazu, je schwerer, desto unruhiger. */
export function MoodLine({ mood, onPick, shape }: { mood: number | null; onPick: (mood: number) => void; shape?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const level = at ?? (mood ?? 3) - 1;
  const near = Math.round(level);
  const set = (next: number) => {
    if (Math.round(next) !== near) tick();
    setAt(next);
  };
  return (
    <div className="mood">
      {shape && <svg className="mood-shape" viewBox="0 0 200 200" aria-hidden="true"><path d={moodShape(level)} /></svg>}
      <strong className={at === null && mood === null ? 'muted' : ''}>{at === null && mood === null ? 'Zieh den Punkt' : MOODS[near].label}</strong>
      <Arc
        className="mood-line" share={level / 4} label="Wie war dein Tag?" min={1} max={5} value={near + 1} valueText={MOODS[near].label} step={1}
        onShare={(f) => set(f * 4)}
        onStep={(d) => onPick(Math.max(1, Math.min(5, near + 1 + d)))}
        onEnd={() => {
          bump();
          setAt((l) => {
            if (l !== null) onPick(Math.round(l) + 1);
            return null;
          });
        }}
      >
        {MOODS.map((_, i) => {
          const [x, y] = arcPoint(i / 4);
          return <u key={i} style={{ left: `${x}%`, top: y } as CSSProperties} />;
        })}
      </Arc>
    </div>
  );
}

/** Stimmung von heute eintragen, dazu auf Wunsch ein Satz und der Schlaf */
export function MoodCheckIn({ compact, shape }: { compact?: boolean; shape?: boolean }) {
  const { data, add, update } = useStore();
  const t = today();
  const entry = data.moods.find((m) => m.date === t);
  const [note, setNote] = useState(entry?.note ?? '');
  useEffect(() => setNote(entry?.note ?? ''), [entry?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const setMood = (mood: number) => {
    if (entry) update('moods', entry.id, { mood });
    else add('moods', { date: t, mood, note: note.trim(), sleep: null });
  };
  const setSleep = (hours: number) => entry && update('moods', entry.id, { sleep: Math.min(16, Math.max(0, hours)) });
  return (
    <>
      <MoodLine mood={entry?.mood ?? null} onPick={setMood} shape={shape} />
      {entry && !compact && (
        <div className="fields">
          <label>Ein Satz zum Tag<input value={note} placeholder="wenn du magst" onChange={(e) => setNote(e.target.value)} onBlur={() => note.trim() !== entry.note && update('moods', entry.id, { note: note.trim() })} /></label>
          <div className="field">
            <div><strong>Schlaf</strong><span>Stunden in der letzten Nacht</span></div>
            <Stepper label="Schlaf" value={entry.sleep === null || entry.sleep === undefined ? 'offen' : String(entry.sleep).replace('.', ',')} onStep={(d) => setSleep((entry.sleep ?? 7) + (entry.sleep ? d * 0.5 : 0))} />
          </div>
        </div>
      )}
    </>
  );
}

/** Stimmung der letzten Tage als Linie. Ziehen liest jeden Tag vor. */
export function MoodCurve({ until, days: count, height = 96 }: { until: DateStr; days: number; height?: number }) {
  const { data } = useStore();
  const [at, setAt] = useState<number | null>(null);
  const days = lastDays(until, count);
  const entries = days.map((d) => data.moods.find((m) => m.date === d));
  if (entries.filter(Boolean).length < 2) return null;
  const last = entries.reduce((l, e, i) => (e ? i : l), 0);
  const i = at ?? last;
  const day = (d: DateStr) => parseDate(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  const text = `${parseDate(days[i]).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}: ${moodOf(entries[i]!.mood).label.toLowerCase()}${entries[i]!.sleep ? `, ${String(entries[i]!.sleep).replace('.', ',')} Stunden Schlaf` : ''}${entries[i]!.note ? `. „${entries[i]!.note}“` : '.'}`;
  return (
    <>
      <Curve values={entries.map((e) => e?.mood ?? null)} min={1} max={5} at={at} onAt={setAt} label="Stimmung im Verlauf" text={text} ends={[day(days[0]), day(days[days.length - 1])]} height={height} />
      <p className="note">{text}</p>
    </>
  );
}
