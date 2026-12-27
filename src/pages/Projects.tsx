import { useState } from 'react';
import { ArrowUp, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { ID, Project, ProjectStatus } from '../types';
import { relativeLabel, shortDay, today } from '../lib/dates';
import { amount, inline, onDate, word, type Line } from '../lib/headline';
import { TaskForm, TaskList } from '../components/TaskList';
import { Cover, ImageInput } from '../components/widgets';
import { Empty, Field, GrowArea, Meter, NameField, PageHeader, Panel, Progress } from '../components/ui';
import { AddButton, Sheet } from '../components/sheet';
import { MoreButton } from '../components/pressmenu';
import { useDelete, useUndoable } from '../components/undo';
import { askText } from '../components/dialog';

export const PROJECT_STATUSES: ProjectStatus[] = ['geplant', 'aktiv', 'pausiert', 'abgeschlossen'];
const AREAS = ['Studium', 'Privat', 'Arbeit', 'Finanzen', 'Reisen'];
const GROUPS: [ProjectStatus, string][] = [['aktiv', 'Läuft'], ['geplant', 'Geplant'], ['pausiert', 'Pausiert'], ['abgeschlossen', 'Abgeschlossen']];

type Draft = Omit<Project, 'id'>;
const blank = (): Draft => ({ title: '', area: 'Privat', status: 'aktiv', due: null, cover: '', description: '' });

function ProjectSheet({ project, onClose }: { project?: Project; onClose: () => void }) {
  const { add, update } = useStore();
  const del = useDelete();
  const [p, setP] = useState<Draft>(project ?? blank());
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setP((x) => ({ ...x, [k]: v }));
  const save = () => {
    const clean = { ...p, title: p.title.trim() };
    if (project) update('projects', project.id, clean);
    else location.hash = `#/projekte/${add('projects', clean)}`;
    onClose();
  };
  return (
    <Sheet title={project ? 'Projekt' : 'Neues Projekt'} submitLabel={project ? 'Sichern' : 'Anlegen'} submitDisabled={!p.title.trim()} onSubmit={save} onClose={onClose}>
      <NameField label="Titel" placeholder="Bachelorarbeit" value={p.title} onChange={(v) => set('title', v)} autoFocus={!project} />
      <label>Stand
        <select value={p.status} onChange={(e) => set('status', e.target.value as ProjectStatus)}>
          {GROUPS.map(([s, name]) => <option key={s} value={s}>{name}</option>)}
        </select>
      </label>
      <label>Bereich<input list="project-areas" value={p.area} onChange={(e) => set('area', e.target.value)} /></label>
      <datalist id="project-areas">{AREAS.map((a) => <option key={a} value={a} />)}</datalist>
      <label>Fertig bis<input type="date" value={p.due ?? ''} onChange={(e) => set('due', e.target.value || null)} /></label>
      <label>Worum es geht<GrowArea value={p.description} placeholder="Ziel, Links, Ideen" onChange={(e) => set('description', e.target.value)} /></label>
      <Field title="Titelbild" wrap><ImageInput value={p.cover} onChange={(v) => set('cover', v)} /></Field>
      {project && <button type="button" className="row-button ruled danger" onClick={() => { onClose(); del('projects', project.id, `„${project.title}“`); location.hash = '#/projekte'; }}>Projekt löschen</button>}
    </Sheet>
  );
}

/** Fortschritt eines Projekts aus seinen Aufgaben, in Prozent (oder null ohne Aufgaben). */
export function useProjectProgress(id: ID): number | null {
  const { data } = useStore();
  const tasks = data.tasks.filter((t) => t.projectId === id);
  if (tasks.length === 0) return null;
  return (tasks.filter((t) => t.status === 'erledigt').length / tasks.length) * 100;
}

/** Projekt als Zeile mit Balken, steht in `ul.meters` */
export function ProjectRow({ project }: { project: Project }) {
  const { data } = useStore();
  const t = today();
  const tasks = data.tasks.filter((x) => x.projectId === project.id);
  const done = tasks.filter((x) => x.status === 'erledigt').length;
  const late = !!project.due && project.due < t && project.status !== 'abgeschlossen';
  return (
    <Meter
      href={`#/projekte/${project.id}`} share={project.status === 'abgeschlossen' ? 1 : tasks.length ? done / tasks.length : 0}
      name={<>{project.title}{late && <i className="dot" aria-label="überfällig" />}</>}
      text={[tasks.length > 0 && `${done} von ${tasks.length}`, project.due && project.status !== 'abgeschlossen' && `bis ${shortDay(project.due, t)}`].filter(Boolean).join(', ')}
    />
  );
}

/** „Zwei Projekte laufen. Bachelorarbeit soll am 14. Januar fertig sein.“ */
function projectsLine(projects: Project[], day: string): Line {
  const active = projects.filter((p) => p.status === 'aktiv');
  if (!projects.length) return ['Noch kein Projekt.', 'Für alles, was mehr als eine Aufgabe braucht.'];
  const next = active.filter((p) => p.due).sort((a, b) => a.due!.localeCompare(b.due!))[0];
  const lead = active.length ? `${amount(active.length, 'Projekt läuft', 'Projekte laufen', '')}.` : 'Gerade läuft keins.';
  if (!next) return [lead, active.length ? undefined : `${projects.length === 1 ? 'Eins wartet' : `${word(projects.length)} warten`}.`];
  return [lead, next.due! < day ? `${inline(next.title)} ist seit ${relativeLabel(next.due!, day).replace('vor ', '')} überfällig.` : `${inline(next.title)} soll ${onDate(next.due!, day)} fertig sein.`];
}

export function Projects() {
  const { data } = useStore();
  const [adding, setAdding] = useState(false);
  const groups = GROUPS.map(([s, name]) => ({ s, name, list: data.projects.filter((p) => p.status === s) })).filter((g) => g.list.length);
  const one = groups.length === 1 && groups[0].s === 'aktiv';
  return (
    <>
      <PageHeader title="Projekte" headline={projectsLine(data.projects, today())} actions={<AddButton label="Neues Projekt" onClick={() => setAdding(true)} />} />
      {groups.map((g) => (
        <Panel key={g.s} title={one ? undefined : g.name}><ul className="meters">{g.list.map((p) => <ProjectRow key={p.id} project={p} />)}</ul></Panel>
      ))}
      {adding && <ProjectSheet onClose={() => setAdding(false)} />}
    </>
  );
}

export function ProjectDetail({ id }: { id: ID }) {
  const { data, update, mutate } = useStore();
  const del = useDelete();
  const undoable = useUndoable();
  const [editing, setEditing] = useState(false);
  const project = data.projects.find((p) => p.id === id);
  if (!project) return <Empty>Das Projekt gibt es nicht mehr. <a href="#/projekte">Zu den Projekten</a></Empty>;

  const t = today();
  const sections = project.sections ?? [];
  const tasks = data.tasks.filter((x) => x.projectId === id);
  const done = tasks.filter((x) => x.status === 'erledigt').length;
  const loose = tasks.filter((x) => !x.section || !sections.includes(x.section));
  const status = GROUPS.find(([s]) => s === project.status)![1];
  const end = project.status === 'abgeschlossen' ? 'Abgeschlossen' : !project.due ? '' : project.due < t ? `seit ${relativeLabel(project.due, t).replace('vor ', '')} überfällig` : `fertig ${project.due === t ? 'bis heute' : `bis ${onDate(project.due, t).replace(/^am /, 'zum ')}`}`;
  const count = !tasks.length ? '' : done === tasks.length ? 'Alles erledigt' : `${done === 0 ? 'Noch nichts' : done === 1 ? 'Eine' : word(done)}${done === 0 ? ` von ${tasks.length}` : ` von ${tasks.length}`} geschafft`;
  const then = [count, end].filter(Boolean).join(', ');

  const addSection = async () => {
    const name = await askText({ title: 'Neuer Abschnitt', label: 'Name', placeholder: 'Recherche', submit: 'Hinzufügen' });
    if (name && !sections.includes(name)) update('projects', id, { sections: [...sections, name] });
  };
  const rename = async (sec: string) => {
    const name = await askText({ title: 'Abschnitt umbenennen', label: 'Name', value: sec });
    if (!name || name === sec || sections.includes(name)) return;
    mutate((d) => ({
      ...d,
      projects: d.projects.map((p) => (p.id === id ? { ...p, sections: sections.map((s) => (s === sec ? name : s)) } : p)),
      tasks: d.tasks.map((x) => (x.projectId === id && x.section === sec ? { ...x, section: name } : x)),
    }));
  };
  const up = (i: number) => {
    const next = [...sections];
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    update('projects', id, { sections: next });
  };
  const drop = (sec: string) => undoable(`Abschnitt „${sec}“ gelöscht`, (d) => ({
    ...d,
    projects: d.projects.map((p) => (p.id === id ? { ...p, sections: sections.filter((s) => s !== sec) } : p)),
    tasks: d.tasks.map((x) => (x.projectId === id && x.section === sec ? { ...x, section: undefined } : x)),
  }));

  return (
    <>
      <PageHeader
        title={project.title} headline={[`${project.title}.`, then ? `${then.charAt(0).toUpperCase()}${then.slice(1)}.` : undefined]}
        actions={(
          <MoreButton
            label={project.title}
            entries={[
              { label: 'Bearbeiten', icon: <Pencil size={22} />, run: () => setEditing(true) },
              { label: 'Abschnitt hinzufügen', icon: <FolderPlus size={22} />, run: () => void addSection() },
              { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => { del('projects', id, `„${project.title}“`); location.hash = '#/projekte'; } },
            ]}
          />
        )}
        tools={<p className="note">{[project.area, project.area ? status.toLowerCase() : status].filter(Boolean).join(', ')}</p>}
      />
      {project.cover && <Cover src={project.cover} className="banner" />}
      {tasks.length > 0 && <Progress value={(done / tasks.length) * 100} />}
      {project.description && <p className="prose">{project.description}</p>}
      <Panel title="Aufgaben">
        <TaskForm projectId={id} />
        {(loose.length > 0 || !tasks.length) && <TaskList tasks={loose} showCourse={false} />}
      </Panel>
      {sections.map((sec, i) => (
        <Panel
          key={sec} title={sec}
          actions={(
            <MoreButton
              label={sec}
              entries={[
                { label: 'Umbenennen', icon: <Pencil size={22} />, run: () => void rename(sec) },
                ...(i > 0 ? [{ label: 'Nach oben', icon: <ArrowUp size={22} />, run: () => up(i) }] : []),
                { label: 'Löschen', icon: <Trash2 size={22} />, danger: true, section: true, run: () => drop(sec) },
              ]}
            />
          )}
        >
          <TaskForm projectId={id} defaults={{ section: sec }} placeholder={`Aufgabe in „${sec}“`} />
          <TaskList tasks={tasks.filter((x) => x.section === sec)} showCourse={false} />
        </Panel>
      ))}
      {editing && <ProjectSheet project={project} onClose={() => setEditing(false)} />}
    </>
  );
}
