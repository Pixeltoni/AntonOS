import { useEffect, useState } from 'react';
import { BookOpen, ListTodo, NotebookText, Tv, Utensils, Wrench, type LucideIcon } from 'lucide-react';
import { useStore } from '../store';
import { today } from '../lib/dates';
import { listTasks } from '../lib/tasks';
import { askNotifications, notifyProblemText, showNotice } from '../lib/notify';
import { isNativeApp, nativePermission } from '../lib/native';
import { canPromptInstall, isIOS, isStandalone, onInstallChange, parseShared, promptInstall, setBadge, type SharedContent } from '../lib/pwa';
import { useToast } from './toast';
import { loadRecipe } from './recipeimport';
import { Sheet } from './sheet';
import { Field, NameField, PageHeader, Row } from './ui';
import type { Line } from '../lib/headline';

/** Zahl am App-Symbol: Aufgaben, die heute fällig oder überfällig sind */
export function useAppBadge() {
  const { data } = useStore();
  const t = today();
  const count = listTasks(data.tasks).filter((x) => x.status !== 'erledigt' && x.due !== null && x.due <= t).length;
  useEffect(() => setBadge(count), [count]);
}

/** Hinweis, solange das Gerät offline ist */
export function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  if (online) return null;
  return <p className="alert" role="status">Offline. Alles funktioniert weiter und wird abgeglichen, sobald du wieder Netz hast.</p>;
}

/** Teilen-Menü: Links und Texte aus anderen Apps in Daywerk ablegen */
export function ShareSheet() {
  const { add } = useStore();
  const { show } = useToast();
  const [shared, setShared] = useState<SharedContent | null>(() => parseShared(location.search));
  const [title, setTitle] = useState(shared?.title ?? '');

  const clear = () => {
    setShared(null);
    // Parameter aus der Adresse entfernen, damit beim Neuladen nichts doppelt landet
    history.replaceState(null, '', location.pathname + location.hash);
  };
  if (!shared) return null;

  const name = title.trim() || shared.url || 'Geteilter Inhalt';
  const host = (() => {
    try {
      return shared.url ? new URL(shared.url).hostname.replace(/^www\./, '') : '';
    } catch {
      return '';
    }
  })();
  const done = (label: string, href: string) => {
    show(`In ${label} gespeichert`, { label: 'Ansehen', run: () => (location.hash = href) });
    clear();
  };
  const body = [shared.text, shared.url].filter(Boolean).join('\n\n');
  /** Rezept-Link: Zutaten, Schritte, Zeit und Foto von der Seite lesen – sonst nur mit Link anlegen */
  const saveRecipe = async () => {
    const plain = { title: name, minutes: 0, servings: 2, ingredients: '', steps: shared.text, image: '', url: shared.url, tags: '' };
    if (!shared.url) {
      const id = add('recipes', plain);
      return done('den Rezepten', `#/essen/${id}`);
    }
    const url = shared.url;
    clear();
    show('Rezept wird gelesen …', undefined, 15_000);
    const { result } = await loadRecipe(url);
    const recipe = result ? { ...result.recipe, title: title.trim() && title.trim() !== shared.title ? title.trim() : result.recipe.title } : plain;
    const id = add('recipes', recipe);
    const n = recipe.ingredients ? recipe.ingredients.split('\n').length : 0;
    show(result?.complete ? `${recipe.title} mit ${n} ${n === 1 ? 'Zutat' : 'Zutaten'} gesichert` : 'Rezept gesichert, die Zutaten fehlen noch', { label: 'Ansehen', run: () => (location.hash = `#/essen/${id}`) });
  };
  const media = (kind: 'Serie' | 'Buch') => add('media', { kind, title: name, creator: host, cover: '', status: 'geplant', rating: 0, progress: '' });
  const options: { icon: LucideIcon; label: string; run: () => void }[] = [
    { icon: NotebookText, label: 'Als Notiz', run: () => { const id = add('notes', { title: name, courseId: null, content: body, updated: new Date().toISOString() }); done('den Notizen', `#/notizen/${id}`); } },
    { icon: ListTodo, label: 'Als Aufgabe', run: () => { add('tasks', { title: name, courseId: null, kind: 'Aufgabe', status: 'offen', priority: 'mittel', due: null, note: body }); done('den Aufgaben', '#/aufgaben'); } },
    { icon: Tv, label: 'Zu Filmen und Serien', run: () => { media('Serie'); done('den Filmen und Serien', '#/schauen'); } },
    { icon: BookOpen, label: 'Zu den Büchern', run: () => { media('Buch'); done('den Büchern', '#/lesen'); } },
    { icon: Utensils, label: 'Als Rezept', run: () => void saveRecipe() },
    ...(shared.url ? [{ icon: Wrench, label: 'Zu den Tools', run: () => { add('tools', { name, url: shared.url, category: 'Geteilt' }); done('den Tools', '#/tools'); } }] : []),
  ];

  return (
    <Sheet title="In Daywerk ablegen" onClose={clear}>
      <NameField label="Titel" value={title} onChange={setTitle} placeholder="Titel" />
      {shared.text && <p className="note clamp">{shared.text}</p>}
      {shared.url && <p className="note one-line">{shared.url}</p>}
      <ul className="list" style={{ ['--inset' as string]: '38px' }}>
        {options.map(({ icon: Glyph, label, run }) => <Row key={label} icon={<Glyph size={22} aria-hidden="true" />} title={label} onClick={run} />)}
      </ul>
    </Sheet>
  );
}

/** Einstellungen: installieren, Mitteilungen, Offline */
export function AppPanel({ title }: { title: string }) {
  const { show } = useToast();
  const [, rerender] = useState(0);
  const [permission, setPermission] = useState<string>(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  useEffect(() => onInstallChange(() => rerender((x) => x + 1)) as () => void, []);
  const native = isNativeApp();
  useEffect(() => {
    if (native) void nativePermission(false).then(setPermission);
  }, [native]);
  const standalone = isStandalone();
  const ios = isIOS();

  const allow = async () => {
    const result = await askNotifications();
    setPermission(result);
    if (result === 'granted') {
      const result = await showNotice('Daywerk', 'Mitteilungen sind eingeschaltet.');
      if (result !== 'ok') show(`Mitteilungen sind erlaubt, die erste kam aber nicht an. ${notifyProblemText(result)}`, undefined, 8000);
    } else if (result === 'denied') {
      show('Mitteilungen sind blockiert. Du kannst sie in den Einstellungen des Geräts erlauben.', undefined, 7000);
    }
  };

  const test = async () => {
    const result = await showNotice('Daywerk', 'So sieht eine Mitteilung aus.', 'test');
    if (result === 'ok') show('Test-Mitteilung gesendet. Nichts zu sehen? Dann sind Mitteilungen in den Geräte-Einstellungen aus.', undefined, 6000);
    else show(`Test fehlgeschlagen. ${notifyProblemText(result)}`, undefined, 8000);
    if (native) setPermission(await nativePermission(false));
    else if (typeof Notification !== 'undefined') setPermission(Notification.permission);
  };

  const line: Line =
    permission === 'granted' ? ['Mitteilungen sind an.', 'Für Termine, Vorlesungen, Ringe und den Fokus.']
      : permission === 'denied' ? ['Mitteilungen sind aus.', native ? 'Erlaub sie in den iPhone-Einstellungen unter Daywerk.' : 'Erlaub sie in den Einstellungen des Geräts.']
        : permission === 'unsupported' ? ['Hier geht es ohne Mitteilungen.', ios && !standalone ? 'Leg Daywerk zuerst auf den Home-Bildschirm.' : 'Dieser Browser kann sie nicht zeigen.']
          : ['Mitteilungen sind noch aus.', 'Ein Tipp, und Daywerk meldet sich rechtzeitig.'];

  return (
    <>
      <PageHeader title={title} headline={line} />
      <div className="stack">
        {permission === 'default' && <button type="button" className="primary wide" onClick={allow}>Mitteilungen erlauben</button>}
        {permission === 'granted' && <div className="fields"><Field title="Kommt etwas an?" text="Schickt gleich eine Mitteilung"><button type="button" className="small-pill" onClick={test}>Testen</button></Field></div>}
        {permission !== 'denied' && <p className="note">
          {native
            ? 'Termine, Aufgaben, Geburtstage, Kündigungsfristen und Reisen der nächsten zwei Wochen liegen schon beim iPhone. Sie kommen auch, wenn Daywerk geschlossen ist.'
            : 'Mitteilungen kommen, solange Daywerk offen ist oder als App im Hintergrund läuft. Bei geschlossener App braucht es die iPhone-App.'}
        </p>}
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Als App</h2></div>
        {native || standalone ? (
          <p className="note">Daywerk läuft als App und braucht kein Internet. Die Zahl am Symbol sagt, wie viele Aufgaben heute dran sind.</p>
        ) : ios ? (
          <ol className="steps">
            <li>Öffne diese Seite in Safari.</li>
            <li>Tipp unten auf das Teilen-Symbol.</li>
            <li>Wähl „Zum Home-Bildschirm“ und dann „Hinzufügen“.</li>
            <li>Starte Daywerk über das neue Symbol und erlaub hier die Mitteilungen.</li>
          </ol>
        ) : canPromptInstall() ? (
          <>
            <button type="button" className="wide" onClick={() => promptInstall()}>Als App installieren</button>
            <p className="note">Mit eigenem Fenster und Symbol, auch ohne Internet.</p>
          </>
        ) : (
          <p className="note">Im Menü des Browsers steht „App installieren“ oder „Zum Startbildschirm hinzufügen“. Danach läuft Daywerk in einem eigenen Fenster, auch ohne Internet.</p>
        )}
      </section>
    </>
  );
}
