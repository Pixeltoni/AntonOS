import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject, type TextareaHTMLAttributes } from 'react';
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Minus, Plus, type LucideIcon } from 'lucide-react';
import { useStore } from '../store';
import { initials } from '../lib/people';
import type { Course, ID } from '../types';
import type { Line } from '../lib/headline';
import { bump } from '../lib/haptics';
import { emojiIcon, leadingEmoji } from './icons';
import { useTabs } from './nav';
import { countDuration, tween } from '../lib/motion';
import { goBack } from '../lib/navigation';
import { clockCountdown } from '../lib/countdown';

/**
 * Der Satz: erst was ist, dann leiser, was es heißt. Die Wörter erscheinen nacheinander;
 * ändert sich später nur ein Teil, kommen auch nur die neuen Wörter herein.
 */
export function Headline({ text, as: Tag = 'h1', className = '' }: { text: Line; as?: 'h1' | 'h2' | 'p'; className?: string }) {
  const [first, rest = ''] = text;
  const words = [...first.split(' ').map((w) => ({ w, quiet: false })), ...rest.split(' ').filter(Boolean).map((w) => ({ w, quiet: true }))];
  return (
    <Tag className={`headline ${className}`} aria-label={`${first} ${rest}`.trim()}>
      {words.map(({ w, quiet }, i) => (
        <span key={`${i}-${w}`} aria-hidden="true"><span className={`word ${quiet ? 'quiet' : ''}`} style={{ ['--i' as string]: i } as CSSProperties}>{w}</span>{' '}</span>
      ))}
    </Tag>
  );
}

/** Zurück oder leise der Seitenname, rechts Aktionen; beim Scrollen wandert der Name in die Mitte (`data-titled`, components/shell.tsx) */
export function Topbar({ title, quiet, actions }: { title: string; quiet?: string; actions?: ReactNode }) {
  const tabs = useTabs();
  const [page = '', param] = location.hash.replace(/^#\/?/, '').split('/');
  const isTab = !param && (page === '' || page === 'bereiche' || page === 'heute' || page === 'dashboard' || tabs.includes(page));
  return (
    <div className="topbar">
      {!isTab && (
        <button type="button" className={`round topbar-back ${param ? '' : 'area'}`} onClick={() => goBack(param ? `#/${page}` : '#/bereiche')} aria-label="Zurück">
          <ChevronLeft size={22} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
      <span className="topbar-quiet">{quiet ?? title}</span>
      <b className="topbar-title" aria-hidden="true">{title}</b>
      {actions && <div className="topbar-actions">{actions}</div>}
    </div>
  );
}

/**
 * Kopf jeder Seite: Kopfzeile und darunter der Satz (`headline`, lib/headline.ts).
 * Ohne Satz steht dort der Seitenname und dahinter leiser der Untertitel.
 */
export function PageHeader({ title, headline, subtitle, quiet, actions, tools }: { title: string; headline?: Line; subtitle?: string; quiet?: string; actions?: ReactNode; tools?: ReactNode }) {
  return (
    <>
      <Topbar title={title} quiet={quiet ?? (headline ? title : '')} actions={actions} />
      <header className="page-head">
        <Headline text={headline ?? [`${title}${/[.!?]$/.test(title) || !subtitle ? '' : '.'}`, subtitle]} />
        {tools && <div className="page-tools">{tools}</div>}
      </header>
    </>
  );
}

/** Zwei Pfeile in einer Pille: vorige und nächste Woche, Monat, Tag … */
export function Pair({ prev, next, onPrev, onNext, canPrev = true, canNext = true }: { prev: string; next: string; onPrev: () => void; onNext: () => void; canPrev?: boolean; canNext?: boolean }) {
  return (
    <span className="pair">
      <button type="button" onClick={onPrev} disabled={!canPrev} aria-label={prev}><ChevronLeft size={21} aria-hidden="true" /></button>
      <button type="button" onClick={onNext} disabled={!canNext} aria-label={next}><ChevronRight size={21} aria-hidden="true" /></button>
    </span>
  );
}

/** Abschnitt einer Seite: Überschrift, rechts höchstens eine Aktion, darunter der Inhalt */
export function Panel({ title: rawTitle, icon: _icon, actions, className = '', children }: { title?: string; icon?: LucideIcon; actions?: ReactNode; className?: string; children: ReactNode }) {
  // Titel wie „🎨 Design“ stehen ohne ihr Emoji da (nur bekannte – eigene in Namen bleiben stehen)
  const emoji = rawTitle ? leadingEmoji(rawTitle) : '';
  const title = emoji && emojiIcon(emoji) ? rawTitle!.slice(emoji.length).trim() : rawTitle;
  return (
    <section className={`panel ${className}`}>
      {(title || actions) && (
        <div className="panel-head">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Leiser Weg weiter neben einer Überschrift: „alle vier ›“ */
export function More({ href, onClick, children }: { href?: string; onClick?: () => void; children: ReactNode }) {
  const body = <>{children}<ChevronRight size={17} aria-hidden="true" /></>;
  return href ? <a className="more" href={href}>{body}</a> : <button type="button" className="more" onClick={onClick}>{body}</button>;
}

/** Zeile, die weiterführt: Symbol, Titel, leiser Stand, Winkel. Steht in `<ul className="list">`. */
export function Row({ icon, title, value, sub, dot, href, external, onClick, ...rest }: {
  icon?: ReactNode; title: ReactNode; value?: ReactNode; sub?: ReactNode;
  /** Oranger Punkt: hier wartet etwas Neues */
  dot?: boolean; href?: string;
  /** Führt aus Daywerk hinaus */
  external?: boolean; onClick?: () => void;
} & Omit<HTMLAttributes<HTMLElement>, 'title' | 'onClick'>) {
  const body = (
    <>
      {icon && <span className="row-icon">{icon}</span>}
      <span className="grow"><strong>{title}</strong>{sub && <small>{sub}</small>}</span>
      {value !== undefined && value !== '' && <span className="value">{value}</span>}
      {dot && <i className="dot" aria-label="neu" />}
      {external ? <ArrowUpRight size={18} className="chevron" aria-hidden="true" /> : <ChevronRight size={17} className="chevron" aria-hidden="true" />}
    </>
  );
  const away = external ? { target: '_blank', rel: 'noopener noreferrer' } : {};
  return <li>{href ? <a className="row-button" href={href} {...away} {...rest}>{body}</a> : <button type="button" className="row-button" onClick={onClick} {...rest}>{body}</button>}</li>;
}

/** Von heute bis zum letzten Tag: der Punkt ist heute, jeder Strich ein Termin */
export function AheadLine({ marks, label }: { marks: { at: number; label: string }[]; label: string }) {
  if (marks.length < 2) return null;
  return (
    <div className="scale ahead" role="img" aria-label={label}>
      <b style={{ left: 0 }} />
      {marks.map((m, i) => <i key={i} style={{ left: `${m.at}%` }} />)}
      {marks.map((m, i) => m.label && <span key={i} style={{ left: `${m.at}%` }}>{m.label}</span>)}
    </div>
  );
}

/** Mensch als Kreis mit Anfangsbuchstaben */
export function Who({ name }: { name: string }) {
  return <span className="who" title={name} aria-hidden="true">{initials(name)}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function useCourse(id: ID | null): Course | undefined {
  const { data } = useStore();
  return id ? data.courses.find((c) => c.id === id) : undefined;
}

export function CourseBadge({ id }: { id: ID | null }) {
  const course = useCourse(id);
  if (!course) return null;
  return (
    <a className="badge" href={`#/kurse/${course.id}`} style={{ ['--c' as string]: course.color }}>
      {course.code || course.name}
    </a>
  );
}

export function CourseSelect({
  value,
  onChange,
  allowNone = true,
  noneLabel = 'Kein Kurs',
}: {
  value: ID | null;
  onChange: (id: ID | null) => void;
  allowNone?: boolean;
  noneLabel?: string;
}) {
  const { data } = useStore();
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-label="Kurs">
      {allowNone && <option value="">{noneLabel}</option>}
      {data.courses.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

export function Progress({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="progress" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${v}%` }} />
    </div>
  );
}

/** Zeile mit Balken: Kurs, Topf, Ziel … Links der Name, rechts der Stand, darunter wie weit es ist. Steht in `<ul className="meters">`. */
export function Meter({ name, text, share, href, onClick, children }: { name: ReactNode; text?: ReactNode; share: number; href?: string; onClick?: () => void; children?: ReactNode }) {
  const body = <><strong>{name}</strong>{text !== undefined && <span>{text}</span>}<Progress value={share * 100} /></>;
  return (
    <li>
      {href ? <a className="meter" href={href}>{body}</a> : onClick ? <button type="button" className="meter" onClick={onClick}>{body}</button> : <div className="meter">{body}</div>}
      {children}
    </li>
  );
}

export interface Bar { key: string; text: string; value: number; now?: boolean; /** Ziel erreicht: Punkt darunter */ done?: boolean; label?: string }

/** Balken nebeneinander, z. B. die Tage der Woche. Der laufende ist schwarz, der Rest grau. Mit `onPick` lassen sie sich antippen. */
export function Bars({ bars, label, max, onPick }: { bars: Bar[]; label: string; max?: number; onPick?: (key: string) => void }) {
  const top = Math.max(max ?? 0, ...bars.map((b) => b.value)) || 1;
  const body = (b: Bar) => <><i style={{ height: `${(Math.max(0, b.value) / top) * 100}%` }} />{b.text}{b.done !== undefined && <u className={b.done ? 'on' : ''} />}</>;
  if (onPick) {
    return (
      <div className="bars" role="group" aria-label={label}>
        {bars.map((b) => <button key={b.key} type="button" className={b.now ? 'now' : ''} aria-pressed={!!b.now} aria-label={b.label ?? b.text} onClick={() => onPick(b.key)}>{body(b)}</button>)}
      </div>
    );
  }
  return <div className="bars" role="img" aria-label={label}>{bars.map((b) => <span key={b.key} className={b.now ? 'now' : ''}>{body(b)}</span>)}</div>;
}

/** Auswahl aus wenigen Wörtern; die Pille gleitet zum gewählten */
export function Choice<T extends string | number>({ label, value, options, onChange, disabled }: { label: string; value: T; options: readonly (readonly [value: T, text: ReactNode])[]; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} className={v === value ? 'selected' : ''} disabled={disabled} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

/** Mehrzeiliges Feld, das mit dem Text wächst (ältere iPhones können `field-sizing` nicht, dort setzt es die Höhe selbst) */
export function GrowArea({ value, areaRef, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & { value: string; areaRef?: RefObject<HTMLTextAreaElement | null> }) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = areaRef ?? own;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || CSS.supports('field-sizing', 'content')) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, ref]);
  return <textarea rows={1} {...rest} ref={ref} value={value} />;
}

/** Name eines Eintrags, groß oben im Blatt: lange Namen brechen um, Enter sichert */
export function NameField({ label, value, onChange, placeholder, autoFocus, select }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; select?: boolean }) {
  return (
    <label className="name-field">
      <span>{label}</span>
      <GrowArea
        value={value} placeholder={placeholder} autoFocus={autoFocus} enterKeyHint="done"
        onFocus={select ? (e) => e.target.select() : undefined}
        onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (e.currentTarget.form) e.currentTarget.form.requestSubmit();
          else e.currentTarget.blur();
        }}
      />
    </label>
  );
}

/** Zeile in Blättern und Einstellungen: links Name und Erklärung, rechts Stepper, Knopf … */
export function Field({ title, text, wrap, children }: { title: ReactNode; text?: ReactNode; wrap?: boolean; children?: ReactNode }) {
  return <div className={`field ${wrap ? 'wrap' : ''}`}><div><strong>{title}</strong>{text && <span>{text}</span>}</div>{children}</div>;
}

/** Zeile mit Schalter; die ganze Zeile schaltet */
export function Toggle({ title, text, on, onChange, disabled }: { title: string; text?: ReactNode; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <label className="field toggle">
      <span><strong>{title}</strong>{text && <span>{text}</span>}</span>
      <input type="checkbox" className="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={title} />
    </label>
  );
}

export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: string; href?: string }) {
  const body = (
    <>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{typeof value === 'number' ? <CountUp value={value} /> : value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </>
  );
  return href ? (
    <a className="stat" href={href}>
      {body}
    </a>
  ) : (
    <div className="stat">{body}</div>
  );
}

/** Stepper „− Wert +“: Wasser, Schlafziel, Wiederholungen … Der neue Wert rückt weich nach. */
export function Stepper({ value, label, onStep, canDown = true, canUp = true, big = false }: {
  value: ReactNode; label: string; onStep: (dir: -1 | 1) => void; canDown?: boolean; canUp?: boolean; big?: boolean;
}) {
  return (
    <div className={`stepper ${big ? 'big' : ''}`} role="group" aria-label={label}>
      <button type="button" onClick={() => onStep(-1)} disabled={!canDown} aria-label={`${label} weniger`}><Minus size={20} aria-hidden="true" /></button>
      <output><span key={typeof value === 'object' ? undefined : String(value)}>{value}</span></output>
      <button type="button" onClick={() => onStep(1)} disabled={!canUp} aria-label={`${label} mehr`}><Plus size={20} aria-hidden="true" /></button>
    </div>
  );
}

/** Schieberegler aus Strichen mit dem Punkt darauf */
export function Regler({ value, min, max, step = 1, onChange, label, ...rest }: {
  value: number; min: number; max: number; step?: number; onChange: (value: number) => void; label: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'min' | 'max' | 'step' | 'onChange' | 'type'>) {
  const parts = Math.round((max - min) / step);
  // Mehr als 24 Striche verschwimmen am Handy zu einer Fläche
  const n = parts <= 24 ? parts : [20, 24, 18, 16, 15, 12, 10].find((x) => parts % x === 0) ?? 20;
  return (
    <span className="regler" style={{ ['--p' as string]: (value - min) / (max - min || 1), ['--n' as string]: n } as CSSProperties}>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} {...rest} />
    </span>
  );
}

const HOLD_MS = 1150;

/** Knopf für Endgültiges: füllt sich beim Halten und löst erst am Ende aus. Tastatur und VoiceOver drücken ihn normal. */
export function HoldButton({ children, onDone }: { children: string; onDone: () => void }) {
  const [state, setState] = useState<'ruhe' | 'haelt' | 'kurz'>('ruhe');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const start = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    window.clearTimeout(timer.current);
    setState('haelt');
    timer.current = window.setTimeout(() => {
      bump();
      onDone();
    }, HOLD_MS);
  };
  const stop = () => {
    window.clearTimeout(timer.current);
    setState((s) => (s === 'haelt' ? 'kurz' : s));
  };
  const label = state === 'haelt' ? 'Weiter halten' : state === 'kurz' ? 'Etwas länger halten' : `Halten: ${children}`;
  return (
    <button
      type="button" className={`hold ${state === 'haelt' ? 'holding' : ''}`} aria-label={children}
      onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop} onContextMenu={(e) => e.preventDefault()}
      // Tastatur und Sprachsteuerung klicken ohne Zeiger (detail 0)
      onClick={(e) => e.detail === 0 && onDone()}
    >
      <i aria-hidden="true" /><span>{label}</span>
    </button>
  );
}

/** Läuft sekundengenau bis zu einem Zeitpunkt herunter (Wecker, Satzpause). */
export function Countdown({ to, className }: { to: Date; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return <span className={`countdown ${className ?? ''}`}>{clockCountdown(to.getTime() - now)}</span>;
}

/** Der Kreis, der sich füllt, und der Haken, der sich zeichnet */
export function CheckMark({ on, plus, className = '' }: { on?: boolean; /** Plus statt Haken: hier kommt etwas dazu */ plus?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={`check-mark ${on ? 'on' : ''} ${plus ? 'plus' : ''} ${className}`} aria-hidden="true">
      <circle cx="14" cy="14" r="12" />
      <path pathLength={100} d={plus ? 'M14 8.600v10.800M8.600 14h10.800' : 'M8.5 14.5l3.8 3.8 7.4-8'} />
    </svg>
  );
}

/** Runder Haken zum Abhaken */
export function CheckCircle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" className={`check-circle ${on ? 'on' : ''}`} onClick={onClick} aria-pressed={on} aria-label={label}>
      <CheckMark on={on} />
    </button>
  );
}

/** Neuer Eintrag direkt in der Liste: Plus an der Stelle des Hakens, was erkannt wurde, steht leise darunter */
export function AddRow({ value, onChange, onAdd, placeholder, label, disabled = !value.trim(), hint, children }: {
  value: string; onChange: (value: string) => void; onAdd: () => void; placeholder: string;
  /** Beschriftung des Knopfs, z. B. „Aufgabe hinzufügen“ */
  label: string; disabled?: boolean; hint?: ReactNode; children?: ReactNode;
}) {
  return (
    <form className="add-row" onSubmit={(e) => { e.preventDefault(); if (!disabled) onAdd(); }}>
      <button type="submit" className={`check-circle ${disabled ? '' : 'on'}`} aria-label={label} disabled={disabled}>
        <CheckMark plus />
      </button>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} enterKeyHint="done" />
      {children}
      {hint && <p className="note" aria-live="polite">{hint}</p>}
    </form>
  );
}

/** Ring, der sich füllt: angefangen als Bogen, geschafft als voller Kreis mit Haken */
export function Ring({ share, icon, size }: { share: number; icon?: ReactNode; size?: number }) {
  const p = Math.min(1, Math.max(0, share));
  return (
    <span className={`ring ${p >= 1 ? 'closed' : ''}`} style={{ ['--p' as string]: p, ['--s' as string]: size ? `${size}px` : undefined } as CSSProperties} aria-hidden="true">
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="29" />
        {p > 0 && <circle className="ring-part" pathLength={100} cx="32" cy="32" r="29" />}
      </svg>
      <i className="ring-fill" />
      {icon && <span className="ring-icon">{icon}</span>}
      <span className="ring-check"><Check strokeWidth={2.2} /></span>
    </span>
  );
}

/** Kleiner Kuchen für den Projektfortschritt wie in Things */
export function ProgressPie({ share, size = 18 }: { share: number; size?: number }) {
  const r = size / 2 - 1;
  const c = size / 2;
  const a = Math.min(0.9999, Math.max(0, share)) * 2 * Math.PI;
  const x = c + (r - 2) * Math.sin(a);
  const y = c - (r - 2) * Math.cos(a);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="pie">
      <circle cx={c} cy={c} r={r} />
      {share > 0 && <path d={`M${c} ${c} L${c} ${c - r + 2} A${r - 2} ${r - 2} 0 ${a > Math.PI ? 1 : 0} 1 ${x} ${y} Z`} />}
    </svg>
  );
}

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Zahl, die beim ersten Anzeigen und bei jeder Änderung weich hochzählt
 * (wie auf den modernen Websites). Mit „Bewegung reduzieren“ steht sie sofort da.
 */
export function CountUp({ value, format = (v) => String(Math.round(v)) }: { value: number; format?: (v: number) => string }) {
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0));
  const from = useRef(shown);
  useEffect(() => {
    const start = from.current;
    const duration = reducedMotion() ? 0 : countDuration(start, value);
    if (duration === 0) {
      from.current = value;
      setShown(value);
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const v = tween(start, value, now - t0, duration);
      from.current = v;
      setShown(v);
      if (v !== value) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span className="count-up">{format(shown)}</span>;
}
