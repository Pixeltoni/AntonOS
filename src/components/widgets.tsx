import { useEffect, useRef, useState } from 'react';
import { Star, X } from 'lucide-react';
import type { WidgetVariant } from '../types';
import { addDays, isoWeek, longDate, relativeLabel, today } from '../lib/dates';
import { onDay, sortEntries } from '../lib/calendar';
import { useCalendarEntries } from './calendar';
import { periodProgress, safeImageSrc } from '../lib/life';
import { Sym } from './icons';
import { Empty, Meter } from './ui';

/** Liest ein Bild ein und verkleinert es, damit der Browser-Speicher nicht überläuft. */
export function resizeImage(file: File, maxSize = 900): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Bild konnte nicht gelesen werden'));
    };
    img.src = url;
  });
}

/** Bild aus der Mediathek oder per Link */
export function ImageInput({ value, onChange, label = 'Bild', maxSize = 900 }: { value: string; onChange: (v: string) => void; label?: string; maxSize?: number }) {
  const file = useRef<HTMLInputElement>(null);
  const safe = safeImageSrc(value);
  return (
    <div className="image-input">
      {safe && <img src={safe} alt="" />}
      <button type="button" onClick={() => file.current?.click()}>{value ? 'Anderes wählen' : `${label} wählen`}</button>
      {!value.startsWith('data:') && <input inputMode="url" placeholder="oder Link" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`Link zum ${label}`} />}
      {value && <button type="button" className="icon" onClick={() => onChange('')} aria-label={`${label} entfernen`}><X size={20} aria-hidden="true" /></button>}
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onChange(await resizeImage(f, maxSize).catch(() => ''));
        }}
      />
    </div>
  );
}

/** Titelbild; ohne Bild eine ruhige Fläche mit Symbol */
export function Cover({ src, emoji, className = '' }: { src?: string; emoji?: string; className?: string }) {
  const safe = safeImageSrc(src);
  if (safe) return <img className={`cover ${className}`} src={safe} alt="" loading="lazy" />;
  return <div className={`cover placeholder ${className}`} aria-hidden="true">{emoji && <Sym emoji={emoji} size={26} />}</div>;
}

export function Stars({ value, onChange }: { value: number; onChange?: (v: number) => void }) {
  const star = (n: number) => <Star size={onChange ? 24 : 15} strokeWidth={1.6} fill={n <= value ? 'currentColor' : 'none'} aria-hidden="true" />;
  return (
    <span className="stars" role={onChange ? 'group' : 'img'} aria-label={`${value} von 5 Sternen`}>
      {[1, 2, 3, 4, 5].map((n) =>
        onChange
          ? <button key={n} type="button" className={n <= value ? 'on' : ''} onClick={() => onChange(n === value ? 0 : n)} aria-label={n === 1 ? 'Ein Stern' : `${n} Sterne`} aria-pressed={n <= value}>{star(n)}</button>
          : <i key={n} className={n <= value ? 'on' : ''}>{star(n)}</i>,
      )}
    </span>
  );
}

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Uhr für die Übersicht: Zeit groß, Datum leise; ausführlich mit Zifferblatt aus Strichen */
export function Clock({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const now = useNow(1000);
  const m = now.getMinutes() + now.getSeconds() / 60;
  const h = (now.getHours() % 12) + m / 60;
  const at = (deg: number, r: number) => [50 + r * Math.sin((deg * Math.PI) / 180), 50 - r * Math.cos((deg * Math.PI) / 180)];
  const line = (deg: number, from: number, to: number, key?: number) => {
    const [x1, y1] = at(deg, from);
    const [x2, y2] = at(deg, to);
    return <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} />;
  };
  const [dx, dy] = at(now.getSeconds() * 6, 40);
  return (
    <div className="face">
      {variant === 'detail' && (
        <svg viewBox="0 0 100 100" className="sketch" aria-hidden="true">
          <g className="thin">{Array.from({ length: 12 }, (_, i) => line(i * 30, 44, 47, i))}</g>
          {line(h * 30, 0, 22)}{line(m * 6, 0, 34)}
          <circle className="dot" cx={dx} cy={dy} r="2.6" />
        </svg>
      )}
      <span className="grow">
        <strong>{now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</strong>
        <small>{now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}{variant === 'detail' && `, KW ${isoWeek(now)}`}</small>
      </span>
    </div>
  );
}

export function PeriodBars({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const now = useNow(60_000);
  const p = periodProgress(now);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysInYear = new Date(now.getFullYear(), 1, 29).getMonth() === 1 ? 366 : 365;
  const rest = (share: number, total: number, unit: string) => {
    const left = ((100 - share) / 100) * total;
    return `noch ${left < 10 ? left.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : Math.round(left)} ${unit}`;
  };
  const all: [string, number, string][] = [
    ['Tag', p.day, rest(p.day, 24, 'Std.')],
    ['Woche', p.week, rest(p.week, 7, 'Tage')],
    ['Monat', p.month, rest(p.month, daysInMonth, 'Tage')],
    ['Jahr', p.year, rest(p.year, daysInYear, 'Tage')],
  ];
  const rows = variant === 'kompakt' ? [all[0], all[3]] : all;
  return <ul className="meters">{rows.map(([label, v, left]) => <Meter key={label} name={label} text={variant === 'detail' ? left : `${Math.floor(v)} %`} share={v / 100} />)}</ul>;
}

/** Terminliste für die nächsten Tage – die kompakte Variante des Kalenders. */
export function Agenda({ days }: { days: number }) {
  const entries = useCalendarEntries();
  const t = today();
  const list = Array.from({ length: days }, (_, i) => addDays(t, i))
    .map((d) => ({ d, items: sortEntries(entries.filter((e) => onDay(e, d) && !e.done)) }))
    .filter((x) => x.items.length > 0);
  if (list.length === 0) return <Empty>Keine Termine in den nächsten {days} Tagen.</Empty>;
  return (
    <>
      {list.map(({ d, items }) => (
        <section key={d}>
          <h3>{d === t ? 'Heute' : relativeLabel(d, t) === 'morgen' ? 'Morgen' : longDate(d)}</h3>
          <ul className="list day-list">
            {items.map((e) => <li key={e.key}><a className="grow" href={e.href ?? '#/kalender'}><time>{e.time || 'Tag'}</time><span className="grow"><strong>{e.label}</strong>{e.location && <small>{e.location}</small>}</span></a></li>)}
          </ul>
        </section>
      ))}
    </>
  );
}
