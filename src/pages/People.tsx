import { useState, type CSSProperties } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { useStore, newId } from '../store';
import type { ID, Person, WidgetVariant } from '../types';
import { aheadMarks, dayMonth, daysBetween, parseDate, shortDay, today } from '../lib/dates';
import { birthdayIn, CONTACT_INTERVALS, contactDue, daysLabel, nextBirthday, peopleLine, PERSON_COLORS, PERSON_GROUPS, sinceLabel, upcomingBirthdays, ageOn, birthdayFromDate } from '../lib/people';
import { AddRow, AheadLine, CheckCircle, Empty, GrowArea, NameField, PageHeader, Panel, Row, Toggle, Who } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { MoreButton, usePressMenu } from '../components/pressmenu';
import { PersonLoans } from './Belongings';
import { useDelete } from '../components/undo';

type Draft = Omit<Person, 'id'>;
const blank = (count: number): Draft => ({ name: '', birthday: '', birthYear: null, group: 'Freunde', note: '', color: PERSON_COLORS[count % PERSON_COLORS.length], gifts: [], contactEvery: 0, lastContact: null, meetings: [] });
const inset = (px: number) => ({ ['--inset']: `${px}px` }) as CSSProperties;

const birthdayText = (p: Pick<Person, 'birthday'>) => (p.birthday ? parseDate(birthdayIn(p.birthday, 2000)).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' }) : '');

function PersonSheet({ person, count = 0, onClose }: { person?: Person; count?: number; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const [d, setD] = useState<Draft>(person ?? blank(count));
  const [date, setDate] = useState(d.birthday ? `${d.birthYear ?? 2000}-${d.birthday}` : '');
  const [yearKnown, setYearKnown] = useState(!d.birthday || d.birthYear !== null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  return (
    <Sheet
      title={person ? 'Bearbeiten' : 'Neuer Mensch'}
      submitLabel={person ? 'Sichern' : 'Hinzufügen'}
      submitDisabled={!d.name.trim()}
      onClose={onClose}
      onSubmit={() => {
        const next = { ...d, name: d.name.trim(), ...birthdayFromDate(date, yearKnown) };
        if (person) update('people', person.id, next);
        else location.hash = `#/menschen/${add('people', next)}`;
        onClose();
      }}
    >
      <NameField label="Name" value={d.name} onChange={(v) => set('name', v)} placeholder="Lea Meier" autoFocus={!person} />
      <label>Geburtstag<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      {date && <Toggle title="Jahr unbekannt" text="Dann zeigt Daywerk kein Alter." on={!yearKnown} onChange={(on) => setYearKnown(!on)} />}
      <label>Gruppe<input list="person-groups" value={d.group} onChange={(e) => set('group', e.target.value)} /></label>
      <datalist id="person-groups">{PERSON_GROUPS.map((g) => <option key={g} value={g} />)}</datalist>
      <label>Ans Melden erinnern
        <select value={d.contactEvery} onChange={(e) => set('contactEvery', Number(e.target.value))}>
          {CONTACT_INTERVALS.map((c) => <option key={c.days} value={c.days}>{c.label}</option>)}
        </select>
      </label>
      {person && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('people', person.id, person.name); location.hash = '#/menschen'; }}>{person.name} löschen</button>}
    </Sheet>
  );
}

export function People() {
  const { data, update } = useStore();
  const t = today();
  const [adding, setAdding] = useState(false);
  const soon = upcomingBirthdays(data.people, t, 60);
  const due = data.people.map((p) => ({ p, since: contactDue(p, t) })).filter((x) => x.since !== null).sort((a, b) => (b.since ?? 0) - (a.since ?? 0));
  const groups = [...new Set(data.people.map((p) => p.group || 'Ohne Gruppe'))].sort((a, b) => a.localeCompare(b));
  return (
    <>
      <PageHeader title="Menschen" headline={peopleLine(data.people, t)} actions={<AddButton label="Neuer Mensch" onClick={() => setAdding(true)} />} />
      <AheadLine marks={aheadMarks(soon, t)} label={`${soon.length} Geburtstage in den nächsten zwei Monaten`} />
      <div className="grid-2">
        <div className="stack">
          {soon.length > 0 && (
            <Panel title="Bald Geburtstag">
              <ul className="list" style={inset(44)}>
                {soon.map((b) => {
                  const ideas = b.person.gifts.filter((g) => !g.done).length;
                  return <Row key={b.person.id} icon={<Who name={b.person.name} />} title={<>{b.person.name}{b.days <= 7 && <i className="dot" aria-label="diese Woche" />}</>} sub={[dayMonth(b.date), b.age && `wird ${b.age}`, ideas > 0 && `${ideas} ${ideas === 1 ? 'Idee' : 'Ideen'}`].filter(Boolean).join(', ')} value={daysLabel(b.days)} href={`#/menschen/${b.person.id}`} />;
                })}
              </ul>
            </Panel>
          )}
          {due.length > 0 && (
            <Panel title="Melde dich mal">
              <ul className="list" style={inset(44)}>
                {due.map(({ p }) => (
                  <li key={p.id}>
                    <a className="row-button" href={`#/menschen/${p.id}`}><span className="row-icon"><Who name={p.name} /></span><span className="grow"><strong>{p.name}</strong><small>{p.lastContact ? `zuletzt ${sinceLabel(p.lastContact, t)}` : 'noch kein Kontakt eingetragen'}</small></span></a>
                    <button type="button" className="small-pill" onClick={() => update('people', p.id, { lastContact: t })} aria-label={`Heute bei ${p.name} gemeldet`}>Gemeldet</button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
        <div className="stack">
          {groups.map((g) => (
            <Panel key={g} title={g}>
              <ul className="list" style={inset(44)}>
                {data.people.filter((p) => (p.group || 'Ohne Gruppe') === g).sort((a, b) => a.name.localeCompare(b.name)).map((p) => (
                  <Row key={p.id} icon={<Who name={p.name} />} title={p.name} value={p.birthday ? birthdayText(p) : undefined} href={`#/menschen/${p.id}`} />
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      </div>
      {adding && <PersonSheet count={data.people.length} onClose={() => setAdding(false)} />}
    </>
  );
}

export function PersonDetail({ id }: { id: ID }) {
  const { data, update } = useStore();
  const del = useDelete();
  const menu = usePressMenu();
  const t = today();
  const person = data.people.find((p) => p.id === id);
  const [editing, setEditing] = useState(false);
  const [gift, setGift] = useState('');
  const [meetDate, setMeetDate] = useState(t);
  const [meetNote, setMeetNote] = useState('');
  if (!person) return <Empty>Diesen Menschen gibt es hier nicht mehr. <a href="#/menschen">Zu allen</a></Empty>;

  const next = nextBirthday(person, t);
  const days = next ? daysBetween(t, next) : null;
  const age = next ? ageOn(person, next) : null;
  const set = (patch: Partial<Person>) => update('people', id, patch);
  const gifts = [...person.gifts.filter((g) => !g.done), ...person.gifts.filter((g) => g.done)];
  const meetings = [...person.meetings].sort((a, b) => b.date.localeCompare(a.date));
  const due = contactDue(person, t);
  const then = days === null ? (due !== null ? 'Zeit, dich mal wieder zu melden.' : undefined)
    : days === 0 ? `Heute ist der Geburtstag${age ? `, der ${age}.` : '.'}`
    : `Geburtstag ${days <= 30 ? daysLabel(days) : `am ${dayMonth(next!)}`}${age ? `, das wird der ${age}.` : '.'}`;

  return (
    <>
      <PageHeader
        title={person.name} headline={[`${person.name}.`, then]}
        actions={(
          <MoreButton
            label={person.name}
            entries={[
              { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setEditing(true) },
              { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => { del('people', id, person.name); location.hash = '#/menschen'; } },
            ]}
          />
        )}
        tools={<p className="note">{[person.group, person.birthday && `${birthdayText(person)}${person.birthYear ? ` ${person.birthYear}` : ''}`].filter(Boolean).join(', ')}</p>}
      />
      <div className="grid-2">
        <div className="stack">
          <Panel title="Geschenkideen">
            <AddRow
              value={gift} onChange={setGift} placeholder={gifts.length ? 'Noch eine Idee' : 'Idee merken, z. B. Kletterkurs'} label="Geschenkidee merken"
              onAdd={() => { set({ gifts: [...person.gifts, { id: newId(), title: gift.trim(), done: false, added: t }] }); setGift(''); }}
            />
            {gifts.length > 0 && (
              <ul className="list" style={inset(42)}>
                {gifts.map((g) => (
                  <li key={g.id} className={g.done ? 'done' : ''} {...menu.press(() => ({ title: g.title, hint: `Gemerkt ${sinceLabel(g.added, t)}`, entries: [{ label: 'Löschen', icon: <Trash2 size={22} />, danger: true, run: () => set({ gifts: person.gifts.filter((x) => x.id !== g.id) }) }] }))}>
                    <CheckCircle on={g.done} label={`${g.title} verschenkt`} onClick={() => set({ gifts: person.gifts.map((x) => (x.id === g.id ? { ...x, done: !x.done } : x)) })} />
                    <span className="grow task-title">{g.title}</span>
                    {g.done && <span className="value">verschenkt</span>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Notiz">
            <GrowArea className="plain-area" value={person.note} onChange={(e) => set({ note: e.target.value })} placeholder="Mag keinen Kuchen mit Nüssen" aria-label="Notiz" />
          </Panel>
        </div>
        <div className="stack">
          <Panel title="Kontakt">
            <ul className="list">
              <li>
                <span className="grow"><strong>Zuletzt gemeldet{due !== null && <i className="dot" aria-label="wird Zeit" />}</strong><small>{person.lastContact ? sinceLabel(person.lastContact, t) : 'noch nichts eingetragen'}</small></span>
                {person.lastContact !== t && <button type="button" className="small-pill" onClick={() => set({ lastContact: t })}>Heute</button>}
              </li>
            </ul>
            <div className="fields">
              <label>Ans Melden erinnern
                <select value={person.contactEvery} onChange={(e) => set({ contactEvery: Number(e.target.value) })}>
                  {CONTACT_INTERVALS.map((c) => <option key={c.days} value={c.days}>{c.label}</option>)}
                </select>
              </label>
            </div>
          </Panel>
          <Panel title="Treffen">
            <AddRow
              value={meetNote} onChange={setMeetNote} placeholder="Kaffee in der Mensa" label="Treffen eintragen"
              onAdd={() => {
                const latest = !person.lastContact || meetDate > person.lastContact ? meetDate : person.lastContact;
                set({ meetings: [...person.meetings, { id: newId(), date: meetDate, note: meetNote.trim() }], lastContact: latest });
                setMeetNote('');
              }}
            >
              {meetNote.trim() && <input type="date" value={meetDate} max={t} onChange={(e) => e.target.value && setMeetDate(e.target.value)} aria-label="Datum" />}
            </AddRow>
            {meetings.length > 0 && (
              <ul className="list">
                {meetings.slice(0, 12).map((m) => (
                  <li key={m.id} {...menu.press(() => ({ title: m.note, hint: dayMonth(m.date, t), entries: [{ label: 'Löschen', icon: <Trash2 size={22} />, danger: true, run: () => set({ meetings: person.meetings.filter((x) => x.id !== m.id) }) }] }))}>
                    <span className="grow">{m.note}</span><span className="value">{shortDay(m.date, t)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <PersonLoans personId={person.id} name={person.name} />
        </div>
      </div>
      {menu.element}
      {editing && <PersonSheet person={person} onClose={() => setEditing(false)} />}
    </>
  );
}

/** Auf der Übersicht: die nächsten Geburtstage */
export function BirthdaysWidget({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const { data } = useStore();
  const t = today();
  const soon = upcomingBirthdays(data.people, t, variant === 'detail' ? 90 : 31).slice(0, variant === 'kompakt' ? 1 : variant === 'detail' ? 8 : 3);
  if (data.people.length === 0) return <Empty>Trag Geburtstage unter <a href="#/menschen">Menschen</a> ein.</Empty>;
  if (soon.length === 0) return <Empty>Im nächsten Monat hat niemand Geburtstag.</Empty>;
  return (
    <ul className="list" style={inset(44)}>
      {soon.map((b) => <Row key={b.person.id} icon={<Who name={b.person.name} />} title={b.person.name} sub={b.age ? `wird ${b.age}` : undefined} value={daysLabel(b.days)} href={`#/menschen/${b.person.id}`} />)}
    </ul>
  );
}
