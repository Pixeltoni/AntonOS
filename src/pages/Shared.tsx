import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Eraser, House, Link2, ListChecks, Luggage, Pencil, RefreshCw, RotateCcw, ShoppingCart, SlidersHorizontal, Trash2, UserPlus, X, type LucideIcon } from 'lucide-react';
import { useStore } from '../store';
import { amount, word, type Line } from '../lib/headline';
import { SECTION_ORDER } from '../lib/trips';
import {
  KIND_LABELS, KIND_PLACEHOLDER, doneItems, formatCode, groupOpen, initials, inviteLink, itemsFromInput, lastActivity, memberName,
  openCount, parseInvite, sharedError, type SharedItem, type SharedKind, type SharedList, type SharedMember,
} from '../lib/sharedlists';
import { AddRow, CheckCircle, Choice, Empty, Field, NameField, PageHeader, Panel, Row } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { MoreButton, usePressMenu } from '../components/pressmenu';
import { CloudPanel, useSync } from '../components/sync';
import { useToast } from '../components/toast';
import {
  createSharedList, joinSharedList, previewInvite, rememberInvite, shareLink, useMyName, useOthersNotice, useSharedList, useSharedOverview,
  type InvitePreview,
} from '../components/sharedlists';
import { useWg } from '../components/wg';
import { cashLine, choresLine, WgCash, WgChores } from './SharedWg';
import { askConfirm, askText } from '../components/dialog';

type WgTab = 'einkauf' | 'putzen' | 'kasse';

const KIND_ICONS: Record<SharedKind, LucideIcon> = { einkauf: ShoppingCart, packliste: Luggage, liste: ListChecks, wg: House };
const KIND_EXAMPLE: Record<SharedKind, string> = { einkauf: 'Familien-Einkauf', packliste: 'Packliste Italien', liste: 'Geschenkideen', wg: 'WG Bergstraße' };
const checks = { ['--inset']: '42px' } as CSSProperties;

/** Kleiner Kreis mit Anfangsbuchstaben */
export function Who({ name }: { name: string }) {
  return <span className="who" title={name}>{initials(name)}</span>;
}

function Whos({ members, me, max = 3 }: { members: SharedMember[]; me: string | null; max?: number }) {
  return (
    <span className="whos" role="img" aria-label={`Dabei: ${members.map((m) => memberName(members, m.user_id, me)).join(', ')}`}>
      {members.slice(0, max).map((m) => <Who key={m.user_id} name={(m.name || '?').slice(0, 1)} />)}
      {members.length > max && <span className="who">+{members.length - max}</span>}
    </span>
  );
}

/** Dein Name für die anderen; fehlt er, einmal fragen und als „Dein Name“ in den Einstellungen merken */
function useNameForOthers() {
  const mine = useMyName();
  const { updateSettings } = useStore();
  return async (): Promise<string | null> => {
    if (mine) return mine;
    const name = await askText({ title: 'Wie sollen dich die anderen sehen?', label: 'Dein Name', placeholder: 'Anton', submit: 'Weiter' });
    if (name) updateSettings({ name: name.slice(0, 40) });
    return name;
  };
}

/* ---------- Übersicht ---------- */

function NewList({ onClose }: { onClose: () => void }) {
  const { show } = useToast();
  const askName = useNameForOthers();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<SharedKind>('einkauf');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    const name = await askName();
    if (!name) return;
    setBusy(true);
    try {
      const id = await createSharedList(title.trim(), kind, name);
      onClose();
      location.hash = `#/geteilt/${id}`;
    } catch (e) {
      show(sharedError(e));
      setBusy(false);
    }
  };
  return (
    <Sheet title="Neue Liste" onClose={onClose} submitLabel="Anlegen" submitDisabled={!title.trim() || busy} onSubmit={() => void create()}>
      <NameField label="Name der Liste" autoFocus value={title} placeholder={KIND_EXAMPLE[kind]} onChange={(v) => setTitle(v.slice(0, 80))} />
      <Choice label="Art der Liste" value={kind} options={Object.entries(KIND_LABELS)} onChange={(k) => setKind(k as SharedKind)} />
      <p className="note">{kind === 'wg' ? 'Eine Einkaufsliste, dazu Putzplan und Kasse für alle in der WG.' : kind === 'packliste' ? 'Nach Kleidung, Technik und Dokumenten sortiert.' : kind === 'einkauf' ? 'Sortiert sich nach den Abteilungen im Supermarkt.' : 'Eine einfache Liste zum Abhaken.'}</p>
    </Sheet>
  );
}

function Overview() {
  const { user } = useSync();
  const { lists, error } = useSharedOverview();
  const { show } = useToast();
  const askName = useNameForOthers();
  const [adding, setAdding] = useState(false);

  if (!user) {
    return (
      <>
        <PageHeader title="Geteilte Listen" headline={['Gemeinsam abhaken.', 'Mit WG, Familie oder Freunden, sofort bei allen.']} />
        <p className="note">Dafür brauchst du ein Konto, dasselbe wie für die Synchronisierung. Wer mitmacht, braucht auch eins. Deine eigenen Daten sehen die anderen nie, nur die geteilte Liste.</p>
        <Panel title="Anmelden"><CloudPanel /></Panel>
      </>
    );
  }

  const join = async () => {
    const code = await askText({ title: 'Einladung annehmen', label: 'Link oder Code', placeholder: 'ABCD-EFGH', submit: 'Beitreten' });
    if (!code) return;
    const parsed = parseInvite(code);
    if (!parsed) return show('Das ist kein gültiger Code. Er hat acht Zeichen, zum Beispiel ABCD-EFGH.');
    const name = await askName();
    if (!name) return;
    try {
      location.hash = `#/geteilt/${await joinSharedList(parsed, name)}`;
    } catch (e) {
      show(sharedError(e));
    }
  };
  const open = (lists ?? []).reduce((s, l) => s + l.open, 0);
  const line: Line = !lists ? ['Geteilte Listen.', 'Lade …']
    : !lists.length ? ['Gemeinsam abhaken.', 'Leg eine Liste an und lade jemanden ein.']
    : [`${amount(lists.length, 'gemeinsame Liste', 'gemeinsame Listen')}.`, open ? `${amount(open, 'Sache ist', 'Sachen sind')} offen.` : 'Alles erledigt.'];

  return (
    <>
      <PageHeader title="Geteilte Listen" headline={line} actions={<AddButton label="Neue Liste" onClick={() => setAdding(true)} />} />
      {error && <p className="alert">{error}</p>}
      {!!lists?.length && (
        <ul className="list" style={{ ['--inset']: '38px' } as CSSProperties}>
          {lists.map((l) => {
            const Icon = KIND_ICONS[l.kind];
            return (
              <Row
                key={l.id} href={`#/geteilt/${l.id}`} icon={<Icon size={22} strokeWidth={1.7} />} title={l.title}
                sub={l.open ? `${l.open} offen` : l.total ? 'Alles erledigt' : 'Noch leer'} value={<Whos members={l.members} me={user.id} />}
              />
            );
          })}
        </ul>
      )}
      <div className="row wrap">
        {lists?.length === 0 && <button type="button" onClick={() => setAdding(true)}>Liste anlegen</button>}
        <button type="button" onClick={() => void join()}>Einladung annehmen</button>
      </div>
      {adding && <NewList onClose={() => setAdding(false)} />}
    </>
  );
}

/* ---------- Einladung ---------- */

function InvitePage({ code: raw }: { code: string }) {
  const { user } = useSync();
  const { show } = useToast();
  const askName = useNameForOthers();
  const code = parseInvite(raw);
  const [preview, setPreview] = useState<InvitePreview | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!code) {
      setPreview(null);
      return;
    }
    let alive = true;
    previewInvite(code).then((p) => alive && setPreview(p)).catch(() => alive && setPreview(null));
    return () => {
      alive = false;
    };
  }, [code]);

  // Ohne Anmeldung merken: nach dem Anmelden (auch nach der Bestätigungsmail) tritt Daywerk selbst bei
  useEffect(() => {
    if (code && !user && preview) rememberInvite(code);
  }, [code, user, preview]);

  const join = async () => {
    const name = code && (await askName());
    if (!name) return;
    setBusy(true);
    try {
      location.hash = `#/geteilt/${await joinSharedList(code, name)}`;
      show('Du bist jetzt dabei');
    } catch (e) {
      show(sharedError(e));
    } finally {
      setBusy(false);
    }
  };

  const line: Line = preview === undefined ? ['Einladung.', 'Lade …']
    : preview === null ? ['Diese Einladung gibt es nicht mehr.', 'Frag nach einem neuen Link.']
    : [`${preview.von || 'Jemand'} lädt dich ein.`, `Bei „${preview.titel}“ ${preview.mitglieder === 1 ? 'ist schon eine Person' : `sind schon ${word(preview.mitglieder).toLowerCase()} Personen`} dabei.`];
  return (
    <>
      <PageHeader title="Geteilte Listen" headline={line} />
      {preview && (user ? (
        <button type="button" className="primary wide" disabled={busy} onClick={() => void join()}>Beitreten</button>
      ) : (
        <>
          <p className="note">Melde dich an oder leg ein kostenloses Konto an, danach bist du automatisch dabei.</p>
          <Panel title="Anmelden"><CloudPanel /></Panel>
        </>
      ))}
    </>
  );
}

/* ---------- Eine Liste ---------- */

type Shared = ReturnType<typeof useSharedList>;

function ItemRow({ item, members, me, onToggle, onEdit, onRemove }: { item: SharedItem; members: SharedMember[]; me: string | null; onToggle: () => void; onEdit: () => void; onRemove: () => void }) {
  const menu = usePressMenu();
  const by = item.done ? item.done_by : item.added_by !== me ? item.added_by : null;
  const name = by ? memberName(members, by, me) : '';
  return (
    <li
      className={item.done ? 'done' : ''}
      {...menu.press(() => ({
        title: item.text, hint: [item.amount, by && `${item.done ? 'abgehakt' : 'aufgeschrieben'} von ${name === 'Du' ? 'dir' : name}`].filter(Boolean).join(', ') || undefined,
        entries: [
          { label: item.done ? 'Wieder offen' : 'Abhaken', icon: <RotateCcw size={22} />, run: onToggle },
          { label: 'Bearbeiten', icon: <Pencil size={22} />, run: onEdit },
          { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: onRemove },
        ],
      }))}
    >
      <CheckCircle on={item.done} onClick={onToggle} label={item.text} />
      <button type="button" className="row-button" onClick={onEdit}>
        <span className="grow task-title">{item.text}</span>
        {item.amount && <span className="value">{item.amount}</span>}
        {by && <Who name={name === 'Du' ? members.find((m) => m.user_id === me)?.name || 'Du' : name} />}
      </button>
      {menu.element}
    </li>
  );
}

function ItemSheet({ item, onSave, onRemove, onClose }: { item: SharedItem; onSave: (text: string, amount: string) => void; onRemove: () => void; onClose: () => void }) {
  const [text, setText] = useState(item.text);
  const [menge, setMenge] = useState(item.amount);
  return (
    <Sheet
      title="Eintrag" onClose={onClose} submitLabel="Sichern" submitDisabled={!text.trim()}
      onSubmit={() => {
        if (text.trim() !== item.text || menge.trim() !== item.amount) onSave(text.trim().slice(0, 200), menge.trim());
        onClose();
      }}
    >
      <NameField label="Eintrag" value={text} onChange={setText} />
      <label>Menge<input value={menge} maxLength={40} placeholder="500 g" onChange={(e) => setMenge(e.target.value)} /></label>
      <button type="button" className="row-button ruled danger" onClick={() => { onClose(); onRemove(); }}>Für alle löschen</button>
    </Sheet>
  );
}

/** Wer dabei ist, Code, Namen, Liste löschen oder verlassen */
function ListSheet({ s, list, onInvite, onClose }: { s: Shared; list: SharedList; onInvite: () => void; onClose: () => void }) {
  const { show } = useToast();
  const { members, me } = s;
  const owner = list.owner === me;
  const mine = members.find((m) => m.user_id === me)?.name ?? '';
  const [title, setTitle] = useState(list.title);
  const [name, setName] = useState(mine);
  const run = (p: Promise<unknown>) => p.catch((e) => show(sharedError(e)));
  const away = (p: Promise<unknown>) => void p.then(() => (location.hash = '#/geteilt'), (e) => show(sharedError(e)));
  return (
    <Sheet
      title="Liste" onClose={onClose} submitLabel="Sichern"
      onSubmit={() => {
        if (owner && title.trim() && title.trim() !== list.title) void run(s.rename(title));
        if (name.trim() !== mine) void run(s.setMyName(name));
        onClose();
      }}
    >
      {owner && <NameField label="Name der Liste" value={title} onChange={(v) => setTitle(v.slice(0, 80))} />}
      <label>Dein Name hier<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      <Field title="Code zum Beitreten" text={formatCode(list.invite_code)}><button type="button" className="small-pill" onClick={onInvite}>Einladen</button></Field>
      <ul className="list" style={{ ['--inset']: '44px' } as CSSProperties}>
        {members.map((m) => (
          <li key={m.user_id}>
            <Who name={m.name || '?'} />
            <span className="grow"><strong>{m.name || 'Ohne Namen'}{m.user_id === me && ' (du)'}</strong>{m.user_id === list.owner && <small>hat die Liste angelegt</small>}</span>
            {owner && m.user_id !== me && (
              <button type="button" className="icon" aria-label={`${m.name || 'Mitglied'} entfernen`} onClick={() => void askConfirm({ title: `${m.name || 'Dieses Mitglied'} aus der Liste entfernen?`, action: 'Entfernen', danger: true }).then((ok) => ok && run(s.removeMember(m.user_id)))}><X size={18} /></button>
            )}
          </li>
        ))}
      </ul>
      {owner && (
        <button type="button" className="row-button ruled" onClick={() => void askConfirm({ title: 'Neuen Code erzeugen?', message: 'Der alte Link funktioniert dann nicht mehr. Wer schon dabei ist, bleibt dabei.', action: 'Neuer Code' }).then((ok) => ok && run(s.newCode()))}>Neuen Code erzeugen</button>
      )}
      <button
        type="button" className="row-button ruled danger"
        onClick={async () => {
          const ok = await askConfirm(owner
            ? { title: `„${list.title}“ für alle löschen?`, message: 'Das lässt sich nicht widerrufen.', action: 'Für alle löschen', danger: true }
            : { title: `„${list.title}“ verlassen?`, message: 'Mit dem Code kannst du später wieder beitreten.', action: 'Verlassen', danger: true });
          if (ok) away(owner ? s.deleteList() : s.leave());
        }}
      >{owner ? 'Liste für alle löschen' : 'Liste verlassen'}</button>
    </Sheet>
  );
}

function SharedListPage({ id }: { id: string }) {
  const { user } = useSync();
  const { show } = useToast();
  const s = useSharedList(id);
  const { list, members, items, me } = s;
  const [input, setInput] = useState('');
  const [section, setSection] = useState('Sonstiges');
  const [now, setNow] = useState(() => new Date());
  const [tab, setTab] = useState<WgTab>('einkauf');
  const [editing, setEditing] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const isWg = list?.kind === 'wg';
  const wg = useWg(id, isWg && !!user, me);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const describe = useCallback((x: SharedItem) => `${memberName(members, x.done_by, me)} hat „${x.text}“ abgehakt`, [members, me]);
  useOthersNotice(items, me, describe);

  const groups = useMemo(() => (list ? groupOpen(items, list.kind) : []), [items, list]);
  const done = useMemo(() => doneItems(items), [items]);
  const activity = useMemo(() => lastActivity(items, members, me, now), [items, members, me, now]);
  const run = (p: Promise<unknown>) => p.catch((e) => show(sharedError(e)));

  if (!user) {
    return (
      <>
        <PageHeader title="Geteilte Listen" headline={['Diese Liste ist geteilt.', 'Melde dich an, um sie zu sehen.']} />
        <CloudPanel />
      </>
    );
  }
  if (!list || s.state === 'weg') {
    return (
      <>
        <PageHeader
          title="Geteilte Listen"
          headline={s.state === 'weg' ? ['Diese Liste ist weg.', 'Es gibt sie nicht mehr, oder du bist nicht mehr dabei.'] : s.state === 'fehler' ? ['Das hat nicht geklappt.', 'Die Liste ließ sich nicht laden.'] : ['Geteilte Liste.', 'Lade …']}
        />
        {s.state === 'fehler' && <div className="row"><button type="button" onClick={() => void s.reload()}>Nochmal</button></div>}
      </>
    );
  }

  const open = openCount(items);
  // In der App (capacitor://) oder lokal gibt es keinen Link für andere: dann die Web-App
  const link = inviteLink(list.invite_code, location.protocol === 'https:' ? location.origin + location.pathname : undefined);
  const invite = async () => {
    const res = await shareLink(list.title, `Komm in meine Liste „${list.title}“ in Daywerk (Code ${formatCode(list.invite_code)}):`, link);
    if (res === 'kopiert') show('Einladungslink kopiert');
  };
  const add = () => {
    const rows = itemsFromInput(input, list.kind, section);
    if (!rows.length) return;
    setInput('');
    void run(s.add(rows));
  };
  const edited = items.find((x) => x.id === editing);
  const row = (x: SharedItem) => <ItemRow key={x.id} item={x} members={members} me={me} onToggle={() => void run(s.toggle(x))} onEdit={() => setEditing(x.id)} onRemove={() => void run(s.remove(x))} />;
  const line: Line = isWg && tab === 'putzen' ? choresLine(wg, members, me) : isWg && tab === 'kasse' ? cashLine(wg, members, me)
    : open ? [`${amount(open, list.kind === 'liste' ? 'Eintrag ist offen' : 'Sache fehlt', list.kind === 'liste' ? 'Einträge sind offen' : 'Sachen fehlen', list.kind === 'liste' ? '' : 'e')}.`, activity ?? undefined]
    : items.length ? ['Alles erledigt.', activity ?? undefined] : ['Noch leer.', 'Schreib den ersten Eintrag dazu.'];

  return (
    <>
      <PageHeader
        title={list.title} quiet={s.live ? list.title : navigator.onLine ? 'Verbinde …' : 'Offline'} headline={line}
        actions={(
          <>
            <button type="button" className="round" onClick={() => void invite()} aria-label="Jemanden einladen" title="Einladen"><UserPlus size={20} /></button>
            <MoreButton
              label="Liste"
              entries={[
                { label: 'Mitglieder und Name', icon: <SlidersHorizontal size={22} />, run: () => setSheet(true) },
                { label: 'Link kopieren', icon: <Link2 size={22} />, run: () => void navigator.clipboard?.writeText(link).then(() => show('Link kopiert'), () => show(link)) },
                { label: 'Neu laden', icon: <RefreshCw size={22} />, run: () => void s.reload() },
                ...(done.length ? [{ label: 'Erledigte entfernen', icon: <Eraser size={22} />, section: true, run: () => void run(s.clearDone()) }] : []),
              ]}
            />
          </>
        )}
      />
      {isWg && <Choice label="WG" value={tab} options={[['einkauf', 'Einkauf'], ['putzen', 'Putzplan'], ['kasse', 'Kasse']]} onChange={(v) => setTab(v as WgTab)} />}
      {isWg && tab === 'putzen' ? <WgChores wg={wg} members={members} me={me} /> : isWg && tab === 'kasse' ? <WgCash wg={wg} members={members} me={me} /> : (
        <>
          <div>
            <AddRow value={input} onChange={setInput} onAdd={add} label="Eintrag hinzufügen" placeholder={KIND_PLACEHOLDER[list.kind]}>
              {list.kind === 'packliste' && <select className="plain" value={section} onChange={(e) => setSection(e.target.value)} aria-label="Abschnitt">{SECTION_ORDER.map((x) => <option key={x}>{x}</option>)}</select>}
            </AddRow>
            <div className="aisles">
              {groups.map((g) => <section key={g.section || 'alle'}>{g.label && <h3>{g.label}</h3>}<ul className="list" style={checks}>{g.items.map(row)}</ul></section>)}
            </div>
          </div>
          {done.length > 0 && <Panel title="Erledigt"><ul className="list" style={checks}>{done.map(row)}</ul></Panel>}
        </>
      )}
      {edited && <ItemSheet key={edited.id} item={edited} onSave={(text, menge) => void run(s.edit(edited, { text, amount: menge }))} onRemove={() => void run(s.remove(edited))} onClose={() => setEditing(null)} />}
      {sheet && <ListSheet s={s} list={list} onInvite={() => void invite()} onClose={() => setSheet(false)} />}
    </>
  );
}

/** Seite „Geteilte Listen“: Übersicht, eine Liste (`#/geteilt/<id>`) oder Einladung (`#/geteilt/einladung/<code>`) */
export function SharedLists({ route }: { route: string[] }) {
  const [, param, sub] = route;
  if (param === 'einladung') return <InvitePage code={sub ?? ''} />;
  if (param) return <SharedListPage key={param} id={param} />;
  return <Overview />;
}

/** Kleiner Block für andere Seiten (z. B. Einkaufsliste): eigene geteilte Listen einer Art */
export function SharedListsPanel({ kind }: { kind: SharedKind }) {
  const { user } = useSync();
  const { lists } = useSharedOverview();
  const mine = user ? (lists ?? []).filter((l) => l.kind === kind || (kind === 'einkauf' && l.kind === 'wg')) : [];
  return (
    <Panel title="Gemeinsam">
      {mine.length === 0 && <Empty>{kind === 'einkauf' ? 'Mit WG oder Familie einkaufen: Was jemand abhakt, ist sofort bei allen weg.' : 'Gemeinsam mit anderen abhaken, sofort bei allen.'}</Empty>}
      <ul className="list">
        {mine.map((l) => <Row key={l.id} href={`#/geteilt/${l.id}`} title={l.title} sub={l.open ? `${l.open} offen` : 'Alles erledigt'} value={<Whos members={l.members} me={user!.id} />} />)}
        {mine.length === 0 && <Row href="#/geteilt" title="Liste teilen" />}
      </ul>
    </Panel>
  );
}
