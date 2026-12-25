import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ChevronLeft, House, Link2, ListChecks, Luggage, RefreshCw, Share2, ShoppingCart, SlidersHorizontal, Trash2, UserPlus, UsersRound, X, type LucideIcon } from 'lucide-react';
import { useStore } from '../store';
import { SECTION_ORDER } from '../lib/trips';
import {
  KIND_LABELS, KIND_PLACEHOLDER, doneItems, formatCode, groupOpen, initials, inviteLink, itemsFromInput, lastActivity, memberColor, memberName,
  openCount, parseInvite, sharedError, type SharedItem, type SharedKind, type SharedMember,
} from '../lib/sharedlists';
import { CheckCircle, Empty, PageHeader, Panel } from '../components/ui';
import { CloudPanel, useSync } from '../components/sync';
import { useToast } from '../components/toast';
import {
  createSharedList, joinSharedList, previewInvite, rememberInvite, shareLink, useMyName, useOthersNotice, useSharedList, useSharedOverview,
  type InvitePreview,
} from '../components/sharedlists';
import { useWg } from '../components/wg';
import { WgCash, WgChores } from './SharedWg';
import { askConfirm } from '../components/dialog';

type WgTab = 'einkauf' | 'putzen' | 'kasse';
const WG_TABS: { id: WgTab; label: string }[] = [{ id: 'einkauf', label: 'Einkauf' }, { id: 'putzen', label: 'Putzplan' }, { id: 'kasse', label: 'Kasse' }];

export const KIND_ICONS: Record<SharedKind, LucideIcon> = { einkauf: ShoppingCart, packliste: Luggage, liste: ListChecks, wg: House };
const KIND_EXAMPLE: Record<SharedKind, string> = { einkauf: 'Familien-Einkauf', packliste: 'Packliste Italien', liste: 'Geschenkideen', wg: 'WG Bergstraße' };

/** Kleine farbige Kreise mit Anfangsbuchstaben */
export function Avatars({ members, me, max = 4 }: { members: SharedMember[]; me: string | null; max?: number }) {
  const shown = members.slice(0, max);
  return (
    <span className="sl-avatars" aria-label={`${members.length} dabei: ${members.map((m) => memberName(members, m.user_id, me)).join(', ')}`}>
      {shown.map((m) => (
        <Avatar key={m.user_id} name={m.name || '?'} userId={m.user_id} />
      ))}
      {members.length > max && <span className="sl-avatar more">+{members.length - max}</span>}
    </span>
  );
}

export function Avatar({ name, userId, small }: { name: string; userId: string; small?: boolean }) {
  return (
    <span className={`sl-avatar ${small ? 'small' : ''}`} style={{ background: memberColor(userId) }} title={name}>
      {initials(name)}
    </span>
  );
}

/** Ohne Konto geht Teilen nicht: kurz erklären und gleich die Anmeldung zeigen */
function SignInFirst({ text }: { text: string }) {
  return (
    <div className="grid-2">
      <Panel icon={UsersRound} title="Konto nötig">
        <p className="muted small">{text}</p>
      </Panel>
      <Panel title="☁️ Anmelden">
        <CloudPanel />
      </Panel>
    </div>
  );
}

/** Name für die anderen – fehlt er, einmal fragen (und als „Dein Name“ in den Einstellungen merken) */
function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="col sl-name">
      <span className="muted small">Dein Name für die anderen</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="z. B. Anton" maxLength={40} aria-label="Dein Name" />
    </label>
  );
}

function useNameDraft() {
  const myName = useMyName();
  const { updateSettings } = useStore();
  const [draft, setDraft] = useState(myName);
  const commit = () => {
    const name = draft.trim();
    if (name && !myName) updateSettings({ name });
    return name;
  };
  return { needsName: !myName, draft, setDraft, commit };
}

/* ---------- Übersicht ---------- */

function Overview() {
  const { user } = useSync();
  const { lists, error } = useSharedOverview();
  const { show } = useToast();
  const name = useNameDraft();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<SharedKind>('einkauf');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  if (!user) {
    return (
      <>
        <PageHeader title="Geteilte Listen" subtitle="Gemeinsam mit WG, Freunden oder Familie – live" />
        <SignInFirst text="Zum Teilen brauchst du ein Konto – dasselbe wie für die Synchronisierung. Wer mitmacht, braucht auch eins (kostenlos, nur E-Mail und Passwort). Deine eigenen Daten sehen die anderen nie, nur die geteilte Liste." />
      </>
    );
  }

  const create = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const id = await createSharedList(title.trim(), kind, name.commit());
      setTitle('');
      location.hash = `#/geteilt/${id}`;
    } catch (e) {
      show(sharedError(e));
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    const parsed = parseInvite(code);
    if (!parsed) {
      show('Das ist kein gültiger Code. Er hat 8 Zeichen, z. B. ABCD-EFGH.');
      return;
    }
    setBusy(true);
    try {
      const id = await joinSharedList(parsed, name.commit());
      setCode('');
      location.hash = `#/geteilt/${id}`;
    } catch (e) {
      show(sharedError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Geteilte Listen" subtitle="Gemeinsam mit WG, Freunden oder Familie – live" />
      <div className="grid-2">
        <div className="stack">
          {error && <p className="muted small">{error}</p>}
          {lists === null ? (
            <p className="muted small">Lade Listen …</p>
          ) : lists.length === 0 ? (
            <Panel icon={UsersRound} title="Noch keine geteilten Listen">
              <Empty>Leg rechts eine an und lade jemanden ein – Abhaken erscheint dann sofort bei allen.</Empty>
            </Panel>
          ) : (
            lists.map((l, i) => {
              const Icon = KIND_ICONS[l.kind];
              return (
                <a key={l.id} className="sl-card rise-in" style={{ '--delay': `${i * 40}ms` } as CSSProperties} href={`#/geteilt/${l.id}`}>
                  <span className="sl-card-icon"><Icon size={20} /></span>
                  <span className="grow col">
                    <strong>{l.title}</strong>
                    <span className="muted small">{KIND_LABELS[l.kind]} · {l.open ? `${l.open} offen` : l.total ? 'alles erledigt' : 'leer'}</span>
                  </span>
                  <Avatars members={l.members} me={user.id} max={3} />
                </a>
              );
            })
          )}
        </div>
        <div className="stack">
          {name.needsName && (
            <Panel icon={UserPlus} title="Wie sollen dich die anderen sehen?">
              <NameField value={name.draft} onChange={name.setDraft} />
            </Panel>
          )}
          <Panel icon={UsersRound} title="Neue Liste">
            <form
              className="col"
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <div className="segmented" role="radiogroup" aria-label="Art der Liste">
                {(Object.keys(KIND_LABELS) as SharedKind[]).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'selected' : ''} onClick={() => setKind(k)}>
                    {KIND_LABELS[k]}
                  </button>
                ))}
              </div>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`Name, z. B. „${KIND_EXAMPLE[kind]}“`} maxLength={80} aria-label="Name der Liste" />
              <button type="submit" className="primary" disabled={!title.trim() || busy}>Liste anlegen</button>
            </form>
          </Panel>
          <Panel icon={Link2} title="Einladung annehmen">
            <form
              className="col"
              onSubmit={(e) => {
                e.preventDefault();
                void join();
              }}
            >
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Link oder Code, z. B. ABCD-EFGH" aria-label="Link oder Code" autoCapitalize="characters" />
              <button type="submit" disabled={!code.trim() || busy}>Beitreten</button>
            </form>
          </Panel>
        </div>
      </div>
    </>
  );
}

/* ---------- Einladung ---------- */

function InvitePage({ code: raw }: { code: string }) {
  const { user } = useSync();
  const { show } = useToast();
  const name = useNameDraft();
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
    if (!code) return;
    setBusy(true);
    try {
      const id = await joinSharedList(code, name.commit());
      location.hash = `#/geteilt/${id}`;
      show('Du bist jetzt dabei');
    } catch (e) {
      show(sharedError(e));
    } finally {
      setBusy(false);
    }
  };

  const Icon = preview ? KIND_ICONS[preview.art] : UsersRound;
  return (
    <>
      <PageHeader title="Einladung" subtitle="Geteilte Liste in Daywerk" />
      {preview === undefined ? (
        <p className="muted small">Lade Einladung …</p>
      ) : preview === null ? (
        <Panel icon={UsersRound} title="Einladung nicht gefunden">
          <Empty>Diese Einladung gibt es nicht (mehr). Frag nach einem neuen Link.</Empty>
          <a href="#/geteilt">Zu den geteilten Listen</a>
        </Panel>
      ) : (
        <div className="grid-2">
          <section className="sl-invite rise-in">
            <span className="sl-card-icon big"><Icon size={26} /></span>
            <p className="muted small">{preview.von || 'Jemand'} lädt dich ein</p>
            <h2>{preview.titel}</h2>
            <p className="muted small">{KIND_LABELS[preview.art]} · {preview.mitglieder === 1 ? '1 Person dabei' : `${preview.mitglieder} Personen dabei`}</p>
            {user ? (
              <div className="col">
                {name.needsName && <NameField value={name.draft} onChange={name.setDraft} />}
                <button type="button" className="primary" disabled={busy} onClick={() => void join()}>Beitreten</button>
              </div>
            ) : (
              <p className="small">Melde dich an oder leg ein kostenloses Konto an – danach bist du automatisch dabei.</p>
            )}
          </section>
          {!user && (
            <Panel title="☁️ Anmelden">
              <CloudPanel />
            </Panel>
          )}
        </div>
      )}
    </>
  );
}

/* ---------- Eine Liste ---------- */

function ItemRow({ item, members, me, onToggle, onEdit, onRemove }: {
  item: SharedItem;
  members: SharedMember[];
  me: string | null;
  onToggle: () => void;
  onEdit: (text: string, amount: string) => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.text);
  const [amount, setAmount] = useState(item.amount);
  const by = item.done ? item.done_by : item.added_by !== me ? item.added_by : null;
  const byName = by ? memberName(members, by, me) : '';
  return (
    <li className={`sl-row ${item.done ? 'done' : ''}`}>
      <CheckCircle on={item.done} onClick={onToggle} label={`${item.text} ${item.done ? 'wieder offen' : 'abhaken'}`} />
      {editing ? (
        <form
          className="sl-edit grow"
          onSubmit={(e) => {
            e.preventDefault();
            setEditing(false);
            if (text.trim() && (text.trim() !== item.text || amount.trim() !== item.amount)) onEdit(text.trim(), amount.trim());
          }}
        >
          <input className="grow" autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={200} aria-label="Eintrag" />
          <input className="narrow" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Menge" maxLength={40} aria-label="Menge" />
          <button type="submit">Fertig</button>
        </form>
      ) : (
        <button type="button" className="sl-text grow" onClick={() => !item.done && setEditing(true)}>
          {item.text}
          {item.amount && <span className="sl-amount">{item.amount}</span>}
        </button>
      )}
      {!editing && by && (
        <span className="sl-by" title={item.done ? `${byName} hat es abgehakt` : `von ${byName}`}>
          <Avatar name={byName === 'Du' ? members.find((m) => m.user_id === me)?.name || 'Du' : byName} userId={by} small />
        </span>
      )}
      {!editing && (
        <button type="button" className="icon sl-delete" onClick={onRemove} aria-label={`${item.text} entfernen`} title="Entfernen"><X size={15} /></button>
      )}
    </li>
  );
}

function SharedListPage({ id }: { id: string }) {
  const { user } = useSync();
  const { show } = useToast();
  const s = useSharedList(id);
  const { list, members, items, me } = s;
  const [input, setInput] = useState('');
  const [section, setSection] = useState('Sonstiges');
  const [title, setTitle] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [tab, setTab] = useState<WgTab>('einkauf');
  const isWg = list?.kind === 'wg';
  const wg = useWg(id, isWg && !!user, me);
  const mine = members.find((m) => m.user_id === me);
  const [myName, setMyName] = useState('');
  useEffect(() => setMyName(mine?.name ?? ''), [mine?.name]);
  useEffect(() => setTitle(list?.title ?? ''), [list?.title]);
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

  if (!user) return <SignInFirst text="Diese Liste ist geteilt. Melde dich an, um sie zu sehen." />;
  if (!list) {
    return (
      <>
        <a className="sl-back" href="#/geteilt"><ChevronLeft size={18} /> Geteilte Listen</a>
        {s.state === 'weg' ? (
          <Empty>Diese Liste gibt es nicht mehr oder du bist nicht mehr dabei.</Empty>
        ) : s.state === 'fehler' ? (
          <p className="muted small">Die Liste ließ sich nicht laden. <button type="button" className="link" onClick={() => void s.reload()}>Nochmal</button></p>
        ) : (
          <p className="muted small">Lade Liste …</p>
        )}
      </>
    );
  }

  const owner = list.owner === me;
  const open = openCount(items);
  // In der App (capacitor://) oder lokal gibt es keinen Link für andere: dann die Web-App
  const link = inviteLink(list.invite_code, location.protocol === 'https:' ? location.origin + location.pathname : undefined);
  const add = () => {
    const rows = itemsFromInput(input, list.kind, section);
    if (!rows.length) return;
    setInput('');
    void run(s.add(rows));
  };
  const invite = async () => {
    const res = await shareLink(list.title, `Komm in meine Liste „${list.title}“ in Daywerk (Code ${formatCode(list.invite_code)}):`, link);
    if (res === 'kopiert') show('Einladungslink kopiert');
  };

  return (
    <>
      <a className="sl-back" href="#/geteilt"><ChevronLeft size={18} /> Geteilte Listen</a>
      <PageHeader
        title={list.title}
        subtitle={`${KIND_LABELS[list.kind]} · ${open ? `${open} offen` : items.length ? 'alles erledigt' : 'noch leer'}`}
        actions={<span className={`sl-live ${s.live ? 'on' : ''}`}>{s.live ? 'Live' : navigator.onLine ? 'Verbinde …' : 'Offline'}</span>}
      />
      {s.state === 'weg' && <p className="muted small">Du bist nicht mehr in dieser Liste.</p>}
      {isWg && (
        <div className="segmented wg-tabs" role="tablist" aria-label="WG">
          {WG_TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'selected' : ''} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div className="grid-2">
        {isWg && tab === 'putzen' ? (
          <WgChores wg={wg} members={members} me={me} />
        ) : isWg && tab === 'kasse' ? (
          <WgCash wg={wg} members={members} me={me} />
        ) : (
        <section className="panel sl-main">
          <div className="row between sl-head">
            <Avatars members={members} me={me} />
            <button type="button" className="small" onClick={() => void invite()}><UserPlus size={15} /> Mitglied einladen</button>
          </div>
          <form
            className="quick-add sl-add"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <div className="quick-add-row">
              <button type="submit" className="qa-plus" aria-label="Hinzufügen" disabled={!input.trim()}>+</button>
              <input className="grow" value={input} onChange={(e) => setInput(e.target.value)} placeholder={KIND_PLACEHOLDER[list.kind]} aria-label="Eintrag hinzufügen" />
              {list.kind === 'packliste' && (
                <select value={section} onChange={(e) => setSection(e.target.value)} aria-label="Abschnitt">
                  {SECTION_ORDER.map((x) => <option key={x}>{x}</option>)}
                </select>
              )}
            </div>
          </form>
          {groups.length === 0 ? (
            <Empty>{items.length ? 'Alles erledigt.' : 'Noch leer – schreib oben den ersten Eintrag dazu.'}</Empty>
          ) : (
            groups.map((g) => (
              <section key={g.section || 'alle'} className="sl-group">
                {g.label && <h3>{g.label}</h3>}
                <ul className="sl-list">
                  {g.items.map((x) => (
                    <ItemRow
                      key={x.id}
                      item={x}
                      members={members}
                      me={me}
                      onToggle={() => void run(s.toggle(x))}
                      onEdit={(text, amount) => void run(s.edit(x, { text, amount }))}
                      onRemove={() => void run(s.remove(x))}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
          {activity && <p className="sl-activity muted small">{activity}</p>}
          {done.length > 0 && (
            <details className="sl-done">
              <summary>{done.length} erledigt</summary>
              <ul className="sl-list">
                {done.map((x) => (
                  <ItemRow
                    key={x.id}
                    item={x}
                    members={members}
                    me={me}
                    onToggle={() => void run(s.toggle(x))}
                    onEdit={() => undefined}
                    onRemove={() => void run(s.remove(x))}
                  />
                ))}
              </ul>
              <button type="button" className="small" onClick={() => void run(s.clearDone())}>Erledigte entfernen</button>
            </details>
          )}
        </section>
        )}
        <div className="stack">
          {isWg && tab === 'putzen' && <WgChores wg={wg} members={members} me={me} side />}
          {isWg && tab === 'kasse' && <WgCash wg={wg} members={members} me={me} side />}
          <Panel icon={UsersRound} title={`Dabei (${members.length})`}>
            <ul className="list dense sl-members">
              {members.map((m) => (
                <li key={m.user_id} className="row">
                  <Avatar name={m.name || '?'} userId={m.user_id} />
                  <span className="grow">
                    {m.name || 'Ohne Namen'}
                    {m.user_id === me && <span className="muted small"> (du)</span>}
                    {m.user_id === list.owner && <span className="muted small"> · hat die Liste angelegt</span>}
                  </span>
                  {owner && m.user_id !== me && (
                    <button type="button" className="icon" aria-label={`${m.name || 'Mitglied'} entfernen`} onClick={() => void askConfirm({ title: `${m.name || 'Dieses Mitglied'} aus der Liste entfernen?`, action: 'Entfernen', danger: true }).then((ok) => ok && run(s.removeMember(m.user_id)))}>
                      <X size={15} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <div className="sl-code">
              <span className="muted small">Code zum Beitreten</span>
              <strong>{formatCode(list.invite_code)}</strong>
            </div>
            <div className="row wrap">
              <button type="button" className="primary" onClick={() => void invite()}><Share2 size={15} /> Einladen</button>
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(link).then(() => show('Link kopiert'), () => show(link))}
              >
                <Link2 size={15} /> Link kopieren
              </button>
            </div>
            {owner && (
              <button type="button" className="small link-button" onClick={() => void askConfirm({ title: 'Neuen Code erzeugen?', message: 'Der alte Link funktioniert dann nicht mehr. Wer schon dabei ist, bleibt dabei.', action: 'Neuer Code' }).then((ok) => ok && run(s.newCode()))}>
                <RefreshCw size={13} /> Neuen Code erzeugen
              </button>
            )}
          </Panel>
          <Panel icon={SlidersHorizontal} title="Liste">
            <form
              className="col"
              onSubmit={(e) => {
                e.preventDefault();
                if (owner && title.trim() && title.trim() !== list.title) void run(s.rename(title));
                if (myName.trim() !== (mine?.name ?? '')) void run(s.setMyName(myName));
                show('Gespeichert');
              }}
            >
              {owner && (
                <label className="col">
                  <span className="muted small">Name der Liste</span>
                  <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
                </label>
              )}
              <label className="col">
                <span className="muted small">Dein Name in dieser Liste</span>
                <input value={myName} onChange={(e) => setMyName(e.target.value)} maxLength={40} />
              </label>
              <button type="submit">Speichern</button>
            </form>
            {owner ? (
              <button
                type="button"
                className="danger"
                onClick={async () => {
                  if (!(await askConfirm({ title: `„${list.title}“ für alle löschen?`, message: 'Das lässt sich nicht rückgängig machen.', action: 'Für alle löschen', danger: true }))) return;
                  void s.deleteList().then(() => (location.hash = '#/geteilt'), (e) => show(sharedError(e)));
                }}
              >
                <Trash2 size={15} /> Liste für alle löschen
              </button>
            ) : (
              <button
                type="button"
                className="danger"
                onClick={async () => {
                  if (!(await askConfirm({ title: `„${list.title}“ verlassen?`, message: 'Du kannst später mit dem Code wieder beitreten.', action: 'Verlassen', danger: true }))) return;
                  void s.leave().then(() => (location.hash = '#/geteilt'), (e) => show(sharedError(e)));
                }}
              >
                Liste verlassen
              </button>
            )}
          </Panel>
        </div>
      </div>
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
  const mine = (lists ?? []).filter((l) => l.kind === kind || (kind === 'einkauf' && l.kind === 'wg'));
  return (
    <Panel icon={UsersRound} title="Geteilt">
      {!user || mine.length === 0 ? (
        <p className="muted small">
          {kind === 'einkauf' ? 'Mit WG oder Familie gemeinsam einkaufen' : 'Gemeinsam mit anderen'} – abhaken erscheint sofort bei allen. <a href="#/geteilt">Geteilte Liste anlegen</a>
        </p>
      ) : (
        <ul className="list dense">
          {mine.map((l) => (
            <li key={l.id} className="row">
              <a className="grow" href={`#/geteilt/${l.id}`}>{l.title}</a>
              <span className="muted small">{l.open ? `${l.open} offen` : 'erledigt'}</span>
              <Avatars members={l.members} me={user.id} max={3} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
