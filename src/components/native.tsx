import { useEffect, useRef } from 'react';
import { App as NativeApp } from '@capacitor/app';
import { useStore } from '../store';
import { extras, isNativeApp, onNoticeTap, replacePlanned } from '../lib/native';
import { MAX_PLANNED, plannedNotices, type PlannedNotice } from '../lib/schedule';
import { reminderKey } from '../lib/pushreminders';
import { supabase } from '../lib/cloud';
import { bedtimeNotices, defaultSleep } from '../lib/alarm';
import { dayCloseNotices, defaultDayClose } from '../lib/dayclose';
import { useCalendarEntries } from './calendar';
import type { CalendarEntry } from '../lib/calendar';
import type { Data } from '../types';

/** Alle Mitteilungen samt Erinnerung zur Schlafenszeit */
function allPlanned(entries: (CalendarEntry & { remind?: number | null })[], data: Data) {
  const now = new Date();
  return [...plannedNotices(entries, data, now), ...bedtimeNotices(data.alarms, data.settings.sleep ?? defaultSleep(), now), ...dayCloseNotices(data.settings.dayClose ?? defaultDayClose(), now)].sort((a, b) => a.at - b.at).slice(0, MAX_PLANNED);
}

/**
 * Meldet dem Server Push-Kennung und das selbst Geplante (supabase/functions/erinnerungen):
 * Er schickt dann nur, was dieses Gerät noch nicht kannte – z. B. über Claude oder am PC Eingetragenes.
 */
async function reportPlanned(planned: PlannedNotice[]) {
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) return;
  const { token } = await extras((p) => p.pushToken(), { token: null });
  if (!token) return;
  await supabase.rpc('push_geraet_melden', {
    p_token: token,
    p_zeitzone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
    p_geplant: planned.map((p) => reminderKey(p.tag, p.at)),
  });
}

const plan = (entries: CalendarEntry[], data: Data) => {
  const planned = allPlanned(entries, data);
  void replacePlanned(planned, data.tasks.filter((t) => t.status !== 'erledigt').map((t) => t.id))
    .then((ok) => (ok ? reportPlanned(planned) : undefined))
    .catch(() => undefined);
};

/**
 * Nur in der iOS-App: meldet Erinnerungen der nächsten zwei Wochen beim System an,
 * damit sie auch kommen, wenn Daywerk ganz geschlossen ist.
 */
export function useNativeNotifications() {
  const { data } = useStore();
  const entries = useCalendarEntries();
  const latest = useRef({ entries, data });
  latest.current = { entries, data };

  useEffect(() => {
    if (!isNativeApp()) return;
    const timer = setTimeout(() => {
      const { entries, data } = latest.current;
      plan(entries, data);
    }, 1500);
    return () => clearTimeout(timer);
  }, [data]);

  useEffect(() => {
    if (!isNativeApp()) return;
    const offTap = onNoticeTap((href) => (location.hash = href));
    // Beim Zurückkehren in die App neu planen (das Zeitfenster rückt weiter)
    const resume = NativeApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      const { entries, data } = latest.current;
      plan(entries, data);
    });
    return () => {
      offTap();
      void resume.then((h) => h.remove());
    };
  }, []);
}
