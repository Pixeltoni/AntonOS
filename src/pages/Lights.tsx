import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, KeyRound, Lightbulb, LightbulbOff, Pencil, RefreshCw } from 'lucide-react';
import { useStore, newId } from '../store';
import type { LightGroup, LightSettings, SunriseSettings } from '../types';
import { hhmm } from '../lib/dates';
import { groupDevice, groupKey, groupMembers, groupState, LIGHT_COLORS, lightsLine, makeGroup, orderLights, validKey, type LightCommand, type LightDevice, type LightScene, type LightState } from '../lib/govee';
import { defaultSunrise, EVENING_LEAD, nextSunrise, previewSteps, sunriseBrightness, sunriseColor, sunriseLamps, SUNRISE_KELVIN, SUNRISE_MINUTES } from '../lib/sunrise';
import { moveItem } from '../lib/layout';
import { isNativeApp } from '../lib/native';
import { tap } from '../lib/haptics';
import { useLights } from '../components/lights';
import { useSunriseUpload } from '../components/sunrise';
import { CheckCircle, Choice, Empty, Field, NameField, PageHeader, Panel, Regler, Toggle } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { MoreButton, usePressMenu, type MenuEntry } from '../components/pressmenu';
import { askConfirm } from '../components/dialog';

type Send = (d: LightDevice, cmd: LightCommand) => Promise<void>;
const noScenes = async () => [] as LightScene[];

/** Govee-Lampen schalten – dieselben wie in der Govee-App, auch als Widget */
export function Lights() {
  const { data, updateSettings } = useStore();
  const lights = useLights();
  const settings: LightSettings = data.settings.lights ?? { key: '' };
  const [group, setGroup] = useState<LightGroup | null>(null);
  const set = (patch: Partial<LightSettings>) => updateSettings({ lights: { ...settings, ...patch } });

  if (!lights.key) return <KeySetup onSave={(key) => set({ key })} />;

  const visible = orderLights(lights.devices, settings.order, settings.hidden);
  const all = orderLights(lights.devices, settings.order, settings.hidden, true);
  const hidden = all.filter((d) => settings.hidden?.includes(d.id));
  const groups = settings.groups ?? [];
  const sunrise = settings.sunrise ?? defaultSunrise();

  const move = (id: string, dir: -1 | 1) => {
    const ids = all.map((d) => d.id);
    set({ order: moveItem(ids, ids.indexOf(id), dir) });
  };
  const hide = (id: string, on: boolean) => set({ hidden: on ? [...(settings.hidden ?? []), id] : (settings.hidden ?? []).filter((x) => x !== id) });
  const saveGroup = (g: LightGroup) => set({ groups: groups.some((x) => x.id === g.id) ? groups.map((x) => (x.id === g.id ? g : x)) : [...groups, g] });
  const forget = () => void askConfirm({ title: 'Govee-Schlüssel entfernen?', message: 'Die Lampen verschwinden dann aus Daywerk und dem Widget.', action: 'Entfernen', danger: true }).then((ok) => { if (ok) set({ key: '' }); });

  return (
    <>
      <PageHeader
        title="Licht" headline={lightsLine(visible, lights.states, lights.loading)}
        actions={(
          <MoreButton
            label="Mehr"
            entries={[
              { label: lights.loading ? 'Lädt gerade' : 'Neu laden', icon: <RefreshCw size={22} />, run: () => void lights.refresh() },
              { label: 'Govee-Schlüssel entfernen', icon: <KeyRound size={22} />, danger: true, section: true, run: forget },
            ]}
          />
        )}
      />
      {lights.error && <p className="note" role="alert"><i className="dot" aria-hidden /> {lights.error}</p>}
      {visible.length > 0 && (
        <div className="grid-2 fixed">
          <button type="button" className="with-icon" onClick={() => { tap(); void lights.sendAll(visible, true); }}><Lightbulb size={19} aria-hidden />Alle an</button>
          <button type="button" className="with-icon" onClick={() => { tap(); void lights.sendAll(visible, false); }}><LightbulbOff size={19} aria-hidden />Alle aus</button>
        </div>
      )}
      {lights.devices.length === 0 ? (
        lights.loading ? <div className="loading" role="status" aria-label="Lampen werden geladen"><i /><i /><i /></div> : <Empty>Keine Lampen gefunden. Sind sie in der Govee-App eingerichtet?</Empty>
      ) : (
        <>
          <Panel title="Gruppen" actions={<AddButton label="Neue Gruppe" onClick={() => setGroup({ id: newId(), name: '', members: [] })} />}>
            {groups.length === 0 ? <Empty>Fass Lampen zusammen, zum Beispiel zum Wohnzimmer. Dann schaltest, dimmst und färbst du sie gemeinsam, auch im Widget.</Empty> : (
              <ul className="list" style={{ ['--inset' as string]: '38px' }}>
                {groups.map((g, i) => {
                  const n = groupMembers(g, lights.devices).length;
                  return (
                    <LightRow
                      key={g.id} device={groupDevice(g, lights.devices)} state={groupState(g, lights.devices, lights.states)}
                      send={(_, cmd) => lights.sendGroup(g, cmd)} loadScenes={noScenes} note={n === 1 ? 'eine Lampe' : `${n} Lampen`}
                      entries={[
                        { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setGroup(g) },
                        ...(i > 0 ? [{ label: 'Nach oben', icon: <ArrowUp size={22} />, run: () => set({ groups: moveItem(groups, i, -1) }) }] : []),
                      ]}
                    />
                  );
                })}
              </ul>
            )}
          </Panel>
          <Panel title="Lampen">
            <ul className="list" style={{ ['--inset' as string]: '38px' }}>
              {visible.map((d, i) => (
                <LightRow
                  key={d.id} device={d} state={lights.states[d.id]} send={lights.send} loadScenes={lights.loadScenes}
                  entries={[
                    ...(i > 0 ? [{ label: 'Nach oben', icon: <ArrowUp size={22} />, run: () => move(d.id, -1) }] : []),
                    ...(i < visible.length - 1 ? [{ label: 'Nach unten', icon: <ArrowDown size={22} />, run: () => move(d.id, 1) }] : []),
                    { label: 'Ausblenden', icon: <EyeOff size={22} />, section: true, run: () => hide(d.id, true) },
                  ]}
                />
              ))}
            </ul>
            {hidden.length > 0 && (
              <details className="more-below">
                <summary><span className="grow">Ausgeblendet</span><span className="value">{hidden.length}</span></summary>
                <ul className="list">{hidden.map((d) => <li key={d.id}><span className="grow">{d.name}</span><button type="button" className="icon" onClick={() => hide(d.id, false)} aria-label={`${d.name} einblenden`}><Eye size={20} /></button></li>)}</ul>
              </details>
            )}
          </Panel>
          <SunrisePanel sunrise={sunrise} devices={all.filter((d) => d.power && !d.group)} groups={groups} onChange={(patch) => set({ sunrise: { ...sunrise, ...patch } })} send={lights.send} />
          {isNativeApp() && <p className="note">Mit dem Widget „Licht“ und im Kontrollzentrum schaltest du sie, ohne Daywerk zu öffnen.</p>}
        </>
      )}
      {group && (
        <GroupSheet
          group={group} devices={all} isNew={!groups.some((g) => g.id === group.id)}
          onSave={saveGroup} onDelete={() => set({ groups: groups.filter((x) => x.id !== group.id) })} onClose={() => setGroup(null)}
        />
      )}
    </>
  );
}

function KeySetup({ onSave }: { onSave: (key: string) => void }) {
  const [key, setKey] = useState('');
  const ok = validKey(key);
  return (
    <>
      <PageHeader title="Licht" headline={['Deine Lampen in Daywerk.', 'Dafür braucht es einmal den Schlüssel von Govee.']} />
      <ol className="steps">
        <li>Öffne die Govee-Home-App und tipp unten auf „Profil“.</li>
        <li>Tipp oben rechts auf das Zahnrad und dann auf „API-Schlüssel beantragen“, auf Englisch „Apply for API Key“.</li>
        <li>Govee schickt dir den Schlüssel per Mail. Füg ihn hier ein.</li>
      </ol>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(key.trim()); }}>
        <input type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="1a2b3c4d-…" aria-label="Govee-API-Schlüssel" />
        <button type="submit" className="primary wide" disabled={!ok}>Verbinden</button>
      </form>
      <p className="note">Der Schlüssel bleibt in deinen Daywerk-Daten. Mit deinem Konto kommt er auch auf den PC und aufs iPhone.</p>
    </>
  );
}

/** Wert eines Reglers erst nach kurzer Pause schicken, damit Govee nicht bremst */
function useDebounced(send: (v: number) => void, ms = 350) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (v: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => send(v), ms);
  };
}

interface LightProps {
  device: LightDevice;
  state?: LightState;
  send: Send;
  loadScenes: (d: LightDevice) => Promise<LightScene[]>;
}

/** In welcher Farbe die Lampe gerade leuchtet */
const glow = (s?: LightState) => s?.color ?? (s?.colorTemp && s.colorTemp > 4500 ? '#eef4ff' : '#ffcf8a');

/** Zeile einer Lampe: Punkt in ihrer Farbe, Schalter, antippen öffnet Helligkeit, Farbe und Szenen */
function LightRow({ device, state, send, loadScenes, note, entries }: LightProps & { note?: string; entries: MenuEntry[] }) {
  const menu = usePressMenu();
  const [open, setOpen] = useState(false);
  const on = !!state?.on;
  const offline = state?.online === false;
  const power = offline ? 'nicht erreichbar' : on ? (state?.brightness != null && device.brightness ? `an, ${state.brightness} %` : 'an') : state?.on === false ? 'aus' : '';
  const text = [note ?? (device.group ? 'Gruppe' : ''), power].filter(Boolean).join(', ');
  const more = device.brightness || device.color || device.colorTemp || device.scenes;
  const name = <><span className={`lamp ${on ? 'on' : ''}`} style={{ ['--c' as string]: glow(state) }} aria-hidden /><span className="grow"><strong>{device.name}</strong>{text && <small>{text.charAt(0).toUpperCase() + text.slice(1)}</small>}</span></>;
  return (
    <li {...menu.press(() => ({ title: device.name, hint: text, entries }))}>
      {more ? <button type="button" className="row-button" onClick={() => setOpen(true)}>{name}</button> : <span className="row grow">{name}</span>}
      {device.power && <input type="checkbox" className="switch" checked={on} onChange={(e) => { tap(); void send(device, { kind: 'power', on: e.target.checked }); }} aria-label={device.name} />}
      {menu.element}
      {open && <LightSheet device={device} state={state} send={send} loadScenes={loadScenes} onClose={() => setOpen(false)} />}
    </li>
  );
}

function LightSheet({ device, state, send, loadScenes, onClose }: LightProps & { onClose: () => void }) {
  const [bright, setBright] = useState(state?.brightness ?? 100);
  const [temp, setTemp] = useState(state?.colorTemp ?? 3000);
  const [scenes, setScenes] = useState<LightScene[] | null>(null);
  const [scene, setScene] = useState('');
  const sendBright = useDebounced((v) => void send(device, { kind: 'brightness', value: v }));
  const sendTemp = useDebounced((v) => void send(device, { kind: 'colorTemp', kelvin: v }));

  useEffect(() => { if (state?.brightness != null) setBright(state.brightness); }, [state?.brightness]);
  useEffect(() => { if (state?.colorTemp != null) setTemp(state.colorTemp); }, [state?.colorTemp]);
  useEffect(() => { if (device.scenes) void loadScenes(device).then(setScenes); }, [device, loadScenes]);

  return (
    <Sheet title={device.name} onClose={onClose}>
      {device.power && <Toggle title={state?.on ? 'An' : 'Aus'} on={!!state?.on} onChange={(on) => { tap(); void send(device, { kind: 'power', on }); }} />}
      {device.brightness && (
        <Field title="Helligkeit" wrap>
          <span className="value">{bright} %</span>
          <Regler min={device.brightness.min} max={device.brightness.max} value={bright} onChange={(v) => { setBright(v); sendBright(v); }} label="Helligkeit" />
        </Field>
      )}
      {device.colorTemp && (
        <Field title="Weiß" wrap>
          <span className="value">{temp <= 3000 ? 'warm' : temp <= 4500 ? 'neutral' : 'kalt'}</span>
          <Regler min={device.colorTemp.min} max={device.colorTemp.max} step={100} value={temp} onChange={(v) => { setTemp(v); sendTemp(v); }} label="Weißton" aria-valuetext={`${temp} Kelvin`} />
        </Field>
      )}
      {device.color && (
        <Field title="Farbe" wrap>
          <div className="color-dots" role="radiogroup" aria-label="Farbe">
            {LIGHT_COLORS.map((c) => (
              <button key={c.hex} type="button" role="radio" aria-checked={state?.color === c.hex} aria-label={c.name} style={{ ['--c' as string]: c.hex }} onClick={() => { tap(); void send(device, { kind: 'color', hex: c.hex }); }}><i /></button>
            ))}
            <label className="own-color"><i /><input type="color" value={state?.color ?? '#ffffff'} onChange={(e) => void send(device, { kind: 'color', hex: e.target.value })} aria-label="Eigene Farbe" /></label>
          </div>
        </Field>
      )}
      {device.scenes && scenes !== null && scenes.length > 0 && (
        <Field title="Szenen" wrap>
          <div className="chips">{scenes.map((s) => <button key={s.name} type="button" className={scene === s.name ? 'selected' : ''} onClick={() => { tap(); setScene(s.name); void send(device, { kind: 'scene', value: s.value }); }}>{s.name}</button>)}</div>
        </Field>
      )}
    </Sheet>
  );
}

const DAY_NAMES = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const DAWN = Array.from({ length: 9 }, (_, i) => `color-mix(in srgb, ${sunriseColor(i / 8)} ${Math.round(35 + sunriseBrightness(i / 8) * 0.65)}%, #000)`).join(', ');
const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

/** Lichtwecker: Sonnenaufgang vor dem Wecker und Abendlicht, geplant in der Cloud */
function SunrisePanel({ sunrise, devices, groups, onChange, send }: {
  sunrise: SunriseSettings;
  devices: LightDevice[];
  groups: LightGroup[];
  onChange: (patch: Partial<SunriseSettings>) => void;
  send: Send;
}) {
  const { data } = useStore();
  const upload = useSunriseUpload();
  const [testing, setTesting] = useState(false);
  const lamps = sunriseLamps(sunrise.targets, devices, groups);
  const next = nextSunrise(data.alarms, sunrise, new Date());
  const toggle = (id: string) => onChange({ targets: sunrise.targets.includes(id) ? sunrise.targets.filter((t) => t !== id) : [...sunrise.targets, id] });
  const targets = [...groups.map((g) => ({ id: groupKey(g.id), name: g.name })), ...devices.map((d) => ({ id: d.id, name: d.name }))];

  // Im Schnelldurchlauf: vier Schritte in gut zehn Sekunden (Govee verträgt nur wenige Befehle pro Minute)
  const preview = async () => {
    setTesting(true);
    try {
      const steps = previewSteps();
      for (const [i, t] of steps.entries()) {
        await Promise.all(lamps.map(async (d) => {
          if (i === 0) await send(d, { kind: 'power', on: true });
          if (t >= 1 && d.colorTemp) await send(d, { kind: 'colorTemp', kelvin: SUNRISE_KELVIN });
          else if (d.color) await send(d, { kind: 'color', hex: sunriseColor(t) });
          if (d.brightness) await send(d, { kind: 'brightness', value: sunriseBrightness(t) });
        }));
        if (i < steps.length - 1) await sleep(3500);
      }
    } finally {
      setTesting(false);
    }
  };

  const problem = !upload.signedIn
    ? <>Damit die Lampen auch bei gesperrtem iPhone hochfahren, plant Daywerk den Sonnenaufgang in der Cloud. <a href="#/einstellungen/sync">Melde dich dafür an.</a></>
    : upload.state.error || null;
  const planned = upload.state.inputs && upload.state.inputs !== 'aus';

  return (
    <Panel title="Lichtwecker" actions={<input type="checkbox" className="switch" checked={sunrise.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} aria-label="Lichtwecker" />}>
      {!sunrise.enabled ? <p className="lead muted">Vor dem Wecker fahren deine Lampen wie ein Sonnenaufgang hoch, von dunklem Rot über Orange bis Warmweiß.</p> : (
        <div className="fields">
          <div className="dawn">
            <i style={{ background: `linear-gradient(90deg, ${DAWN})` }} aria-hidden />
            {lamps.length === 0 ? <span>Wähl unten mindestens eine Lampe.</span> : next ? <><span>{DAY_NAMES[next.ring.getDay()]} {hhmm(next.start)}</span><span>Wecker {hhmm(next.ring)}</span></> : <span>In den nächsten Tagen klingelt kein Wecker.</span>}
          </div>
          <Field title="So lange vorher" wrap><Choice label="Dauer des Sonnenaufgangs" value={String(sunrise.minutes)} onChange={(m) => onChange({ minutes: Number(m) })} options={SUNRISE_MINUTES.map((m) => [String(m), `${m} Min.`] as const)} /></Field>
          <Field title="Lampen" wrap><div className="chips">{targets.map((t) => <button key={t.id} type="button" className={sunrise.targets.includes(t.id) ? 'selected' : ''} aria-pressed={sunrise.targets.includes(t.id)} onClick={() => toggle(t.id)}>{t.name}</button>)}</div></Field>
          <Toggle title="Abendlicht" text={`${EVENING_LEAD} Minuten vor dem Schlafen gehen die Lampen warm gedimmt an.`} on={!!sunrise.evening} onChange={(evening) => onChange({ evening })} />
          <p className="note" role={problem ? 'alert' : undefined}>
            {problem ? <><i className="dot" aria-hidden /> {problem}</> : planned ? 'Geplant. Läuft auch, wenn das iPhone gesperrt ist.' : 'Wird gleich geplant.'} Einzelne Wecker nimmst du im Wecker selbst aus.
          </p>
          <div className="row wrap">
            <button type="button" onClick={() => void preview()} disabled={testing || lamps.length === 0}>{testing ? 'Geht gerade auf' : 'Ausprobieren'}</button>
            {upload.signedIn && upload.state.error && <button type="button" onClick={upload.retry}>Noch einmal planen</button>}
          </div>
        </div>
      )}
    </Panel>
  );
}

/** Eigene Gruppe anlegen, ändern oder löschen */
function GroupSheet({ group, devices, isNew, onSave, onDelete, onClose }: { group: LightGroup; devices: LightDevice[]; isNew: boolean; onSave: (g: LightGroup) => void; onDelete: () => void; onClose: () => void }) {
  const [name, setName] = useState(group.name);
  const [members, setMembers] = useState<string[]>(group.members);
  const toggle = (id: string) => setMembers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  // Govee-eigene Gruppen nicht verschachteln
  const lamps = devices.filter((d) => d.power && !d.group);
  const remove = () => void askConfirm({ title: `Gruppe „${group.name}“ löschen?`, message: 'Die Lampen bleiben.', action: 'Löschen', danger: true }).then((ok) => {
    if (!ok) return;
    onDelete();
    onClose();
  });
  return (
    <Sheet title={isNew ? 'Neue Gruppe' : 'Gruppe'} submitLabel={isNew ? 'Anlegen' : 'Sichern'} submitDisabled={!members.length} onSubmit={() => { onSave(makeGroup(name, members, group.id)); onClose(); }} onClose={onClose}>
      <NameField label="Name" value={name} onChange={setName} placeholder="Wohnzimmer" autoFocus={isNew} />
      <ul className="list" style={{ ['--inset' as string]: '42px' }}>
        {lamps.map((d) => <li key={d.id}><CheckCircle on={members.includes(d.id)} onClick={() => toggle(d.id)} label={d.name} /><span className="grow">{d.name}</span></li>)}
      </ul>
      {!isNew && <button type="button" className="row-button ruled danger" onClick={remove}>Gruppe löschen</button>}
    </Sheet>
  );
}
