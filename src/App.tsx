import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { navDirection, trackHistory, transitionTo } from './lib/navigation';
import { useRingReminder } from './components/rings';
import { FocusOverlay } from './components/focus';
import { openSpotlight, SHORTCUT, Spotlight } from './components/spotlight';
import { ASSISTANT_SHORTCUT, Assistant, openAssistant, useTaskReminders } from './components/assistant';
import { BrainDump } from './components/braindump';
import { useEventReminders } from './components/calendar';
import { OfflineBanner, ShareSheet, useAppBadge } from './components/pwa';
import { Icon, Logo, NavIcon, PAGE_ICONS } from './components/icons';
import { useRecurringBookings } from './pages/Finance';
import { useStore } from './store';
import { today } from './lib/dates';
import { listTasks } from './lib/tasks';
import { isDue } from './lib/srs';
import { isHabitDone } from './lib/life';
import { groupNav } from './lib/layout';
import { NavEditor } from './components/navedit';
import { PlusButton, TabBar, useScrollState, useSheetSwipe } from './components/shell';
import { rememberPage, useNavItems, useTabs } from './components/nav';
import { Today } from './pages/Today';
import { Areas } from './pages/Areas';
import { MiniPlayer, SpotifyProvider } from './components/spotify';
import { AppearanceLayer } from './components/appearance';
import { ConflictBanner, SyncBadge } from './components/sync';
import { UpdateBanner } from './components/update';
import { Dashboard } from './pages/Dashboard';
import { CourseDetail, Courses } from './pages/Courses';
import { Tasks } from './pages/Tasks';
import { Notes } from './pages/Notes';
import { Shopping } from './pages/Shopping';
import { Review, useWeeklyReviewReminder } from './pages/Review';
import { WeekPlanner } from './pages/WeekPlan';
import { Routines } from './pages/Routines';
import { Flashcards } from './pages/Flashcards';
import { Exams } from './pages/Exams';
import { Grades } from './pages/Grades';
import { Goals } from './pages/Goals';
import { Focus } from './pages/Focus';
import { Settings } from './pages/Settings';
import { Habits } from './pages/Habits';
import { ProjectDetail, Projects } from './pages/Projects';
import { Finance } from './pages/Finance';
import { MediaPage } from './pages/Media';
import { Training } from './pages/Training';
import { Albums } from './pages/Albums';
import { Tools } from './pages/Tools';
import { Calendar } from './pages/Calendar';
import { Music } from './pages/Music';
import { Meals, RecipeDetail } from './pages/Meals';
import { Subscriptions } from './pages/Subscriptions';
import { People, PersonDetail } from './pages/People';
import { TripDetail, Trips } from './pages/Trips';
import { Pet } from './pages/Pet';
import { Lights } from './pages/Lights';
import { Belongings } from './pages/Belongings';
import { Smoking } from './pages/Smoking';
import { useLifeReminders } from './components/reminders';
import { useNativeNotifications } from './components/native';
import { useNativeWidgets } from './components/ioswidgets';
import { useSunriseSync } from './components/sunrise';
import { AlarmRinger } from './components/alarm';
import { Alarms } from './pages/Alarms';
import { useCalendarFeeds } from './components/feeds';
import { useIosCalendar } from './components/ioscal';
import { Evening, useDayCloseReminder } from './pages/Evening';
import { Journal } from './pages/Journal';
import { Baukasten } from './pages/Baukasten';
import { SharedLists } from './pages/Shared';
import { usePendingInvite } from './components/sharedlists';
import { useJournalCapture } from './components/journal';
import { useDailySnapshot, useMergeNotice } from './components/timemachine';
import { LockGate, useNativeExtras } from './components/extras';
import { ClaudeConsent } from './components/claude';

function useRoute(isTab: (page: string) => boolean): string[] {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [route, setRoute] = useState(read);
  const last = useRef(route);
  const tab = useRef(isTab);
  tab.current = isTab;
  useEffect(() => {
    trackHistory();
    // Zurück landet man dort, wo man war; das übernimmt `spots` statt des Browsers
    const spots = new Map<string, number>();
    history.scrollRestoration = 'manual';
    // Wischt man in Safari am Rand zurück, animiert schon der Browser
    let swiped = false;
    const onPop = (e: PopStateEvent) => {
      swiped = (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true;
    };
    const onChange = () => {
      const from = last.current;
      const to = read();
      const back = trackHistory();
      spots.set(from.join('/'), window.scrollY);
      last.current = to;
      const show = () => {
        flushSync(() => setRoute(read()));
        window.scrollTo(0, (back && spots.get(to.join('/'))) || 0);
      };
      if (swiped) show();
      else transitionTo(navDirection(from.length ? from : [START], to.length ? to : [START], tab.current, back), show);
      swiped = false;
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  return route;
}

const isPhone = () => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 800px)').matches;

/** Startseite: am iPhone „Heute“, am großen Bildschirm die Übersicht mit Widgets */
const START = isPhone() ? 'heute' : 'dashboard';

function Page({ route }: { route: string[] }) {
  const [page = START, param = null] = route;
  switch (page) {
    case 'heute':
      return <Today param={param} />;
    case 'bereiche':
      return <Areas />;
    case 'kurse':
      return param ? <CourseDetail id={param} /> : <Courses />;
    case 'aufgaben':
      return <Tasks key={param ?? ''} param={param} />;
    case 'notizen':
      return <Notes selected={param} />;
    case 'lernen':
      return <Flashcards key={param ?? ''} courseId={param} />;
    case 'pruefungen':
      return <Exams />;
    case 'noten':
      return <Grades />;
    case 'ziele':
      return <Goals />;
    case 'fokus':
      return <Focus />;
    case 'einstellungen':
      return <Settings key={param ?? ''} id={param} />;
    case 'kalender':
      return <Calendar key={param ?? ''} param={param ?? undefined} />;
    case 'musik':
      return <Music />;
    case 'projekte':
      return param ? <ProjectDetail id={param} /> : <Projects />;
    case 'gewohnheiten':
      return <Habits />;
    case 'routinen':
      return <Routines key={route.join('/')} start={param === 'start' ? route[2] ?? null : null} />;
    case 'wecker':
      return <Alarms />;
    case 'finanzen':
      return <Finance />;
    case 'einkauf':
      return <Shopping />;
    case 'rueckblick':
      return <Review />;
    case 'wochenplan':
      return <WeekPlanner key={param ?? ''} param={param} />;
    case 'abend':
      return <>{START === 'heute' ? <Today /> : <Dashboard editing={false} />}<Evening /></>;
    case 'tagebuch':
      return <Journal key={param ?? ''} day={param ?? undefined} />;
    case 'geteilt':
      return <SharedLists route={route} />;
    case 'baukasten':
      return <Baukasten />;
    case 'schauen':
      return <MediaPage key="schauen" mode="schauen" />;
    case 'lesen':
      return <MediaPage key="lesen" mode="lesen" />;
    case 'training':
      return <Training />;
    case 'alben':
      return <Albums />;
    case 'tools':
      return <Tools />;
    case 'essen':
      return param ? <RecipeDetail key={param} id={param} /> : <Meals />;
    case 'abos':
      return <Subscriptions />;
    case 'menschen':
      return param ? <PersonDetail key={param} id={param} /> : <People />;
    case 'reisen':
      return param ? <TripDetail key={param} id={param} /> : <Trips />;
    case 'sachen':
      return <Belongings />;
    case 'rauchen':
      return <Smoking />;
    case 'knubbel':
      return <Pet />;
    case 'licht':
      return <Lights />;
    case 'claude-freigabe':
      return <ClaudeConsent id={param} />;
    default:
      return <Dashboard editing={param === 'bearbeiten'} />;
  }
}

function Shell() {
  const tabs = useTabs();
  // Am PC steht alles gleichrangig in der Leiste links
  const route = useRoute((page) => !isPhone() || page === 'bereiche' || page === START || tabs.includes(page));
  const { saveFailed } = useStore();
  const current = route[0] ?? START;
  const routeKey = route.join('/');
  useRingReminder();
  useRecurringBookings();
  useEventReminders();
  useTaskReminders();
  useAppBadge();
  useWeeklyReviewReminder();
  useLifeReminders();
  useNativeNotifications();
  useNativeWidgets();
  useSunriseSync();
  useCalendarFeeds();
  useIosCalendar();
  useJournalCapture();
  useDailySnapshot();
  usePendingInvite();
  useMergeNotice();
  useDayCloseReminder();
  useNativeExtras();
  useSheetSwipe();
  useScrollState(routeKey);

  // Für die Vorschläge in der Suche
  useEffect(() => rememberPage(current), [current]);

  return (
    <div className="layout">
      <AppearanceLayer />
      <Sidebar current={current} />
      <main className={current === 'dashboard' ? 'wide' : ''}>
        {saveFailed && (
          <p className="alert" role="alert">
            Daywerk konnte nicht speichern, wahrscheinlich ist der Speicher voll. Lade zuerst ein <a href="#/einstellungen/daten">Backup</a> herunter
            und entferne dann große Bilder.
          </p>
        )}
        <OfflineBanner />
        <UpdateBanner />
        <ConflictBanner />
        <LockGate key={current} page={current}>
          <Page route={route} />
        </LockGate>
      </main>
      <TabBar current={current} />
      <PlusButton />
      <MiniPlayer hidden={current === 'musik' || current === 'dashboard'} />
      <FocusOverlay />
      <Spotlight />
      <Assistant />
      <BrainDump />
      <ShareSheet />
      <AlarmRinger />
    </div>
  );
}

/** Leiste links am PC: alle Seiten in ihren Gruppen, darunter Suche, Assistentin und Abgleich */
function Sidebar({ current }: { current: string }) {
  const { data, updateSettings } = useStore();
  const [editing, setEditing] = useState(false);
  const items = useNavItems();
  const t = today();
  const counts: Record<string, number> = {
    aufgaben: listTasks(data.tasks).filter((x) => x.status !== 'erledigt' && x.due !== null && x.due <= t).length,
    lernen: data.cards.filter((c) => isDue(c, t)).length,
    gewohnheiten: data.habits.filter((h) => !isHabitDone(data.habitLogs, h, t)).length,
  };
  return (
    <aside className={`sidebar ${editing ? 'editing' : ''}`}>
      <a className="brand" href="#/dashboard"><Logo /><b>Daywerk</b></a>
      {editing ? (
        <>
          <button type="button" className="primary" onClick={() => setEditing(false)}>Fertig</button>
          <NavEditor items={items} onChange={(sidebar) => updateSettings({ sidebar })} />
        </>
      ) : (
        <nav aria-label="Seiten">
          {groupNav(items.filter((i) => !i.hidden)).map((section, i) => (
            <div key={i} className="nav-group">
              {section.group && <span className="nav-label">{section.group}</span>}
              {section.items.map((n) => (
                <a key={n.path} href={`#/${n.path}`} className={`nav-link ${current === n.path ? 'on' : ''}`} aria-current={current === n.path ? 'page' : undefined}>
                  <NavIcon item={n} size={20} />
                  <span>{n.label}</span>
                  {counts[n.path] > 0 && <small>{counts[n.path]}</small>}
                </a>
              ))}
            </div>
          ))}
          <div className="nav-group nav-footer">
            <button type="button" className="nav-link" onClick={openSpotlight}><Icon icon={PAGE_ICONS.suche} size={20} /><span>Suchen</span><kbd>{SHORTCUT}</kbd></button>
            <button type="button" className="nav-link" onClick={() => openAssistant()}><Icon icon={PAGE_ICONS.assistentin} size={20} /><span>Eintragen</span><kbd>{ASSISTANT_SHORTCUT}</kbd></button>
            <SyncBadge />
            <button type="button" className="nav-link" onClick={() => setEditing(true)}><Icon icon={PAGE_ICONS.bearbeiten} size={20} /><span>Leiste bearbeiten</span></button>
          </div>
        </nav>
      )}
    </aside>
  );
}

export function App() {
  return (
    <SpotifyProvider>
      <Shell />
    </SpotifyProvider>
  );
}
