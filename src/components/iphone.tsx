import { useEffect, useState } from 'react';
import { House, MapPin, ShoppingCart, type LucideIcon } from 'lucide-react';
import { newId, useStore } from '../store';
import type { Place } from '../types';
import { extras, isNativeApp, type NativePermission } from '../lib/native';
import { defaultLock, LOCKABLE } from '../lib/lock';
import { defaultHealth, stepsLabel } from '../lib/health';
import { MAX_PLACES, PLACE_KINDS } from '../lib/places';
import { hhmm, today } from '../lib/dates';
import { amount, listing } from '../lib/headline';
import { useToast } from './toast';
import { AddButton, Sheet } from './sheet';
import { Choice, Field, NameField, PageHeader, Row, Toggle } from './ui';

/** Im Browser gibt es diese Seiten nicht; wer trotzdem hierher findet, erfährt warum */
const OnlyApp = ({ title }: { title: string }) => <PageHeader title={title} headline={[`${title}.`, 'Das geht nur in der iPhone-App.']} />;

/** Face ID für Finanzen, Tagebuch und Co. */
export function LockPanel({ title }: { title: string }) {
  const { data, updateSettings } = useStore();
  const { show } = useToast();
  const lock = data.settings.lock ?? defaultLock();
  const [kind, setKind] = useState<string>('none');
  useEffect(() => void extras((p) => p.biometry(), { kind: 'none' as const }).then((r) => setKind(r.kind)), []);
  if (!isNativeApp()) return <OnlyApp title={title} />;
  const name = kind === 'touchID' ? 'Touch ID' : kind === 'opticID' ? 'Optic ID' : 'Face ID';
  const toggle = async (enabled: boolean) => {
    if (enabled) {
      const { ok } = await extras((p) => p.authenticate({ reason: `${name} für Daywerk einschalten` }), { ok: false });
      if (!ok) return show(kind === 'none' ? 'Auf diesem iPhone ist kein Code eingerichtet.' : `${name} hat nicht geklappt.`);
    }
    updateSettings({ lock: { ...lock, enabled } });
  };
  const locked = LOCKABLE.filter((x) => lock.pages.includes(x.path));
  return (
    <>
      <PageHeader
        title={name}
        headline={lock.enabled && locked.length ? [`${amount(locked.length, 'Bereich ist', 'Bereiche sind', '')} gesperrt.`, `${listing(locked.map((x) => x.label), 6)}.`] : ['Nichts ist gesperrt.', `${name} schützt, was nur dich angeht.`]}
      />
      <div className="fields">
        <Toggle title={`Mit ${name} sperren`} on={lock.enabled} onChange={(on) => void toggle(on)} />
        {lock.enabled && LOCKABLE.map((x) => (
          <Toggle
            key={x.path} title={x.label} on={lock.pages.includes(x.path)}
            onChange={(on) => updateSettings({ lock: { ...lock, pages: on ? [...lock.pages, x.path] : lock.pages.filter((y) => y !== x.path) } })}
          />
        ))}
      </div>
      <p className="note">Einmal entsperrt, bleibt alles offen, bis Daywerk eine Minute im Hintergrund war. Auch die Suche zeigt gesperrte Bereiche erst danach.</p>
    </>
  );
}

const HEALTH: ['workouts' | 'steps' | 'sleep', string, string][] = [
  ['workouts', 'Workouts', 'füllen den Bewegungsring'],
  ['steps', 'Schritte', 'stehen bei den Gewohnheiten'],
  ['sleep', 'Schlaf', 'steht im Tagebuch'],
];

/** Apple Health: Workouts, Schritte, Schlaf */
export function HealthPanel({ title }: { title: string }) {
  const { data, updateSettings } = useStore();
  const { show } = useToast();
  const health = { ...defaultHealth(), ...data.settings.health };
  const [state, setState] = useState<NativePermission>('unavailable');
  useEffect(() => void extras((p) => p.healthStatus(), { state: 'unavailable' as NativePermission }).then((r) => setState(r.state)), []);
  if (!isNativeApp()) return <OnlyApp title={title} />;
  const connect = async () => {
    const r = await extras((p) => p.healthAuthorize(), { state: 'unavailable' as NativePermission });
    setState(r.state);
    if (r.state === 'unavailable') return show('Apple Health gibt es auf diesem Gerät nicht.');
    updateSettings({ health: { ...health, enabled: true } });
  };
  if (!health.enabled)
    return (
      <>
        <PageHeader title={title} headline={['Was dein iPhone schon weiß.', 'Workouts, Schritte und Schlaf kommen von selbst.']} />
        <button type="button" className="primary wide" onClick={() => void connect()} disabled={state === 'unavailable'}>Mit Apple Health verbinden</button>
        {state === 'unavailable' && <p className="note">Health gibt es auf diesem Gerät nicht, zum Beispiel auf dem iPad, oder die App ist zu alt.</p>}
      </>
    );
  const steps = data.healthDays.find((d) => d.date === today())?.steps;
  return (
    <>
      <PageHeader
        title={title}
        headline={[steps ? `Heute ${stepsLabel(steps)} Schritte.` : 'Apple Health ist verbunden.', health.lastSync ? `Um ${hhmm(new Date(health.lastSync))} abgeglichen.` : 'Abgeglichen wird beim nächsten Öffnen.']}
      />
      <div className="fields">
        {HEALTH.map(([key, name, text]) => <Toggle key={key} title={name} text={text} on={!!health[key]} onChange={(on) => updateSettings({ health: { ...health, [key]: on } })} />)}
        <button type="button" className="row-button ruled danger" onClick={() => updateSettings({ health: { ...health, enabled: false } })}>Trennen</button>
      </div>
      <p className="note">Was Daywerk lesen darf, legst du in der Health-App unter „Teilen“, „Apps“ und „Daywerk“ fest. Daywerk schreibt dort nichts hinein.</p>
    </>
  );
}

const PLACE_ICONS: Record<Place['kind'], LucideIcon> = { einkauf: ShoppingCart, ort: MapPin, zuhause: House };
const placeKind = (kind: Place['kind']) => PLACE_KINDS.find((k) => k.id === kind)!;

/** Orte für Erinnerungen beim Ankommen */
export function PlacesPanel({ title }: { title: string }) {
  const { data } = useStore();
  const [open, setOpen] = useState<Place | 'neu' | null>(null);
  if (!isNativeApp()) return <OnlyApp title={title} />;
  const places = data.settings.places ?? [];
  return (
    <>
      <PageHeader
        title={title}
        headline={places.length ? [`${amount(places.length, 'Ort', 'Orte', '')}.`, 'Daywerk meldet sich, sobald du ankommst.'] : ['Noch kein Ort.', 'Im Supermarkt kommt dann zum Beispiel die Einkaufsliste.']}
        actions={places.length > 0 && places.length < MAX_PLACES && <AddButton label="Neuer Ort" onClick={() => setOpen('neu')} />}
      />
      {places.length === 0 && <button type="button" className="primary wide" onClick={() => setOpen('neu')}>Ersten Ort anlegen</button>}
      <ul className="list" style={{ ['--inset' as string]: '38px' }}>
        {places.map((p) => {
          const Glyph = PLACE_ICONS[p.kind];
          return <Row key={p.id} icon={<Glyph size={22} aria-hidden="true" />} title={p.name} sub={placeKind(p.kind).label === p.name ? undefined : placeKind(p.kind).label} value={`${p.radius} m`} onClick={() => setOpen(p)} />;
        })}
      </ul>
      <p className="note">Dein Standort bleibt auf dem iPhone. Daywerk erfährt nur, dass du angekommen bist.</p>
      {open && <PlaceSheet place={open === 'neu' ? null : open} onClose={() => setOpen(null)} />}
    </>
  );
}

function PlaceSheet({ place, onClose }: { place: Place | null; onClose: () => void }) {
  const { data, updateSettings } = useStore();
  const { show } = useToast();
  const places = data.settings.places ?? [];
  const [name, setName] = useState(place?.name ?? '');
  const [address, setAddress] = useState('');
  const [kind, setKind] = useState<Place['kind']>(place?.kind ?? 'einkauf');
  const [radius, setRadius] = useState(place?.radius ?? 150);
  const [busy, setBusy] = useState(false);

  const create = (lat: number, lon: number, fallback: string) => {
    const next: Place = { id: newId(), name: name.trim() || fallback || placeKind(kind).label, lat, lon, radius, kind };
    updateSettings({ places: [...places, next] });
    show(`„${next.name}“ gesichert`);
    onClose();
  };

  const locate = async () => {
    const { state } = await extras((p) => p.locationStatus({ ask: true }), { state: 'unavailable' as NativePermission });
    if (state !== 'granted') return show('Daywerk darf deinen Standort nicht nutzen. Das änderst du in den iPhone-Einstellungen unter Daywerk.', undefined, 8000);
    setBusy(true);
    try {
      if (!address.trim()) {
        const pos = await extras((p) => p.currentLocation(), null);
        if (!pos) return show('Der Standort ließ sich gerade nicht bestimmen.');
        create(pos.lat, pos.lon, '');
      } else {
        const hit = await extras((p) => p.geocode({ address: address.trim() }), null);
        if (!hit) return show('Diese Adresse habe ich nicht gefunden.');
        create(hit.lat, hit.lon, hit.name);
      }
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!place) return void locate();
    updateSettings({ places: places.map((x) => (x.id === place.id ? { ...x, name: name.trim() || x.name, kind, radius } : x)) });
    onClose();
  };

  return (
    <Sheet title={place ? 'Ort bearbeiten' : 'Neuer Ort'} onClose={onClose} onSubmit={save} submitDisabled={busy} submitLabel={place ? 'Sichern' : busy ? 'Wird gesucht …' : address.trim() ? 'Hinzufügen' : 'Hier, wo ich gerade bin'}>
      <NameField label="Name" placeholder="Wie heißt der Ort?" value={name} onChange={setName} />
      <Choice label="Art" value={kind} options={PLACE_KINDS.map((k) => [k.id, k.label])} onChange={setKind} />
      <p className="note">{placeKind(kind).hint}</p>
      {!place && <label>Adresse<input value={address} placeholder="oder leer lassen" onChange={(e) => setAddress(e.target.value)} /></label>}
      <Field title="Umkreis" wrap><Choice label="Umkreis" value={String(radius)} options={[['100', '100 m'], ['150', '150 m'], ['250', '250 m'], ['500', '500 m']]} onChange={(r) => setRadius(Number(r))} /></Field>
      {place && <button type="button" className="row-button ruled danger" onClick={() => { updateSettings({ places: places.filter((x) => x.id !== place.id) }); onClose(); }}>Ort löschen</button>}
    </Sheet>
  );
}

const PHRASES: [string, string][] = [
  ['Daywerk eintragen', 'Danach ein Satz wie „Zahnarzt Freitag 10 Uhr“ oder „12 Euro für Pizza“.'],
  ['Daywerk Einkaufsliste', 'Danach „Milch und Eier“, ohne die App zu öffnen.'],
  ['Daywerk Fokus starten', 'Startet die Uhr sofort.'],
  ['Tag abschließen mit Daywerk', 'Öffnet den Tagesabschluss.'],
];

/** Was Siri und die Aktionstaste können */
export function SiriPanel({ title }: { title: string }) {
  if (!isNativeApp()) return <OnlyApp title={title} />;
  return (
    <>
      <PageHeader title={title} headline={['„Hey Siri …“', 'Diese Sätze versteht sie schon.']} />
      <ul className="list">
        {PHRASES.map(([say, text]) => <li key={say} className="said"><strong>{say}</strong><small>{text}</small></li>)}
      </ul>
      <p className="note">Alles davon liegt auch in der Kurzbefehle-App. Von dort kommt es auf die Aktionstaste: in den iPhone-Einstellungen unter „Aktionstaste“ und „Kurzbefehl“.</p>
    </>
  );
}
