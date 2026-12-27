import { useEffect, useState } from 'react';
import { Share } from 'lucide-react';
import { useStore } from '../store';
import type { WidgetVariant } from '../types';
import { addDays, isoWeek, parseDate, today } from '../lib/dates';
import { arcPoint } from '../lib/arc';
import type { Line } from '../lib/headline';
import { formatMoney } from '../lib/life';
import { formatMinutes } from '../lib/tasks';
import { moodInsights, weekLine, weekReview, type WeekReview } from '../lib/review';
import { notify } from '../lib/notify';
import { MoodCheckIn, MoodCurve } from '../components/mood';
import { useStoryCards } from '../components/story';
import { useToast } from '../components/toast';
import { Empty, Headline, More, PageHeader, Pair, Panel } from '../components/ui';

/** Die Woche als Bild (1080 × 1350) zum Teilen oder Speichern: Satz, Linie, Punkt, vier Zahlen */
function drawImage(week: WeekReview, title: Line, weekLabel: string): HTMLCanvasElement {
  const style = getComputedStyle(document.documentElement);
  const probe = document.createElement('i');
  document.body.append(probe);
  // light-dark() löst der Browser erst an einem Element auf
  const color = (name: string) => {
    probe.style.color = `var(${name})`;
    return getComputedStyle(probe).color;
  };
  const [bg, ink, faint, line, dot] = ['--bg', '--text', '--faint', '--border', '--dot'].map(color);
  probe.remove();
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1350;
  const g = c.getContext('2d')!;
  const font = (weight: number, size: number) => `${weight} ${size}px ${style.fontFamily}`;
  g.fillStyle = bg;
  g.fillRect(0, 0, 1080, 1350);
  g.fillStyle = faint;
  g.font = font(500, 40);
  g.fillText(weekLabel, 90, 150);
  // Der Satz bricht um, der zweite Teil ist leiser
  g.font = font(600, 92);
  let x = 90;
  let y = 290;
  for (const [text, tone] of [[title[0], ink], [title[1] ?? '', faint]] as const) {
    g.fillStyle = tone;
    for (const w of text.split(' ').filter(Boolean)) {
      const width = g.measureText(w).width;
      if (x > 90 && x + width > 990) {
        x = 90;
        y += 108;
      }
      g.fillText(w, x, y);
      x += width + 26;
    }
  }
  const stats: [string, string][] = [
    ['Gelernt', formatMinutes(week.learnMinutes)],
    ['Erledigt', String(week.tasksDone)],
    ['Alle Ringe zu', `${week.ringsClosed} von ${week.days.length}`],
    ['Ausgegeben', formatMoney(week.spent)],
  ];
  const top = 800;
  const at = (share: number): [number, number] => {
    const [px, py] = arcPoint(share);
    return [90 + ((px - 2) / 96) * 900, top - 250 + (py - 14) * 2.2];
  };
  g.strokeStyle = line;
  g.lineWidth = 4;
  g.beginPath();
  for (let i = 0; i <= 60; i++) g.lineTo(...at(i / 60));
  g.stroke();
  const [px, py] = at(week.days.length / 7);
  g.fillStyle = bg;
  g.beginPath();
  g.arc(px, py, 36, 0, 7);
  g.fill();
  g.fillStyle = dot;
  g.beginPath();
  g.arc(px, py, 26, 0, 7);
  g.fill();
  stats.forEach(([label, value], i) => {
    const row = top + i * 110;
    g.fillStyle = line;
    g.fillRect(90, row, 900, 1.5);
    g.fillStyle = ink;
    g.font = font(500, 44);
    g.fillText(label, 90, row + 72);
    g.font = font(600, 44);
    g.fillText(value, 990 - g.measureText(value).width, row + 72);
  });
  return c;
}

/** Sonntags ab 18 Uhr: Hinweis auf den neuen Rückblick (einmal pro Woche) */
export function useWeeklyReviewReminder() {
  const { show } = useToast();
  useEffect(() => {
    const KEY = 'antonos:rueckblick-erinnert';
    const check = () => {
      const now = new Date();
      if (now.getDay() !== 0 || now.getHours() < 18) return;
      const t = today();
      try {
        if (localStorage.getItem(KEY) === t) return;
        localStorage.setItem(KEY, t);
      } catch {
        return;
      }
      notify('Dein Wochenrückblick ist da', 'Schau zurück, was du geschafft hast, und plane danach in fünf Schritten die nächste Woche.', 'rueckblick').then((ok) => {
        if (!ok) show('Dein Wochenrückblick ist da', { label: 'Ansehen', run: () => (location.hash = '#/rueckblick') }, 10000);
      });
    };
    check();
    const id = setInterval(check, 5 * 60_000);
    return () => clearInterval(id);
  }, [show]);
}

/** Übersicht: Stimmung eintragen, darunter der Satz zur Woche */
export function ReviewWidget({ variant = 'standard' }: { variant?: WidgetVariant }) {
  const { data } = useStore();
  const t = today();
  const week = weekReview(data, t, t);
  const prev = [1, 2, 3].map((i) => weekReview(data, addDays(t, -7 * i), addDays(t, -7 * i + 6)));
  const line = weekLine(week, prev);
  return (
    <>
      <MoodCheckIn compact />
      {variant !== 'kompakt' && <p><a className="link" href="#/rueckblick">{line[0]}</a> <span className="muted">{line[1]}</span></p>}
    </>
  );
}

export function Review() {
  const { data } = useStore();
  const { show } = useToast();
  const t = today();
  const [offset, setOffset] = useState(0);
  const anchor = addDays(t, -7 * offset);
  const until = offset === 0 ? t : addDays(anchor, 6);
  const week = weekReview(data, anchor, until);
  const prevWeeks = [1, 2, 3, 4].map((i) => weekReview(data, addDays(anchor, -7 * i), addDays(anchor, -7 * i + 6)));
  const title = weekLine(week, prevWeeks);
  const kw = isoWeek(parseDate(anchor));
  const weekLabel = offset === 0 ? 'Diese Woche' : `KW ${kw}`;
  const insights = moodInsights(data, data.moods);
  const [start, ...cards] = useStoryCards(week, prevWeeks[0], title);

  const share = async () => {
    const blob = await new Promise<Blob | null>((r) => drawImage(week, title, `KW ${kw}`).toBlob(r, 'image/png'));
    if (!blob) return;
    const file = new File([blob], `daywerk-rueckblick-kw${kw}.png`, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: 'Mein Wochenrückblick' }).catch(() => undefined);
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(a.href);
    show('Bild gespeichert');
  };

  return (
    <>
      <PageHeader
        title="Rückblick"
        quiet={weekLabel}
        headline={title}
        actions={
          <>
            <Pair prev="Vorige Woche" next="Nächste Woche" onPrev={() => setOffset((o) => o + 1)} onNext={() => setOffset((o) => o - 1)} canNext={offset > 0} />
            <button type="button" className="round" onClick={() => void share()} aria-label="Als Bild teilen"><Share size={20} aria-hidden="true" /></button>
          </>
        }
      />
      {start.body}
      {cards.map((c) => (
        <section key={c.key} className="panel">
          <Headline as="h2" text={c.text} className="part" />
          {c.body}
        </section>
      ))}
      <Panel title="Wie geht es dir heute?"><MoodCheckIn /></Panel>
      <Panel title="Vier Wochen"><MoodCurve until={t} days={28} height={120} /></Panel>
      <Panel title="Was dir guttut" actions={<More href="#/wochenplan">Woche planen</More>}>
        {insights.length === 0
          ? <Empty>Trag ein paar Tage deine Stimmung ein. Dann steht hier, ob Training, Lernen oder Schlaf einen Unterschied machen.</Empty>
          : <ul className="list">{insights.map((i) => <li key={i.text}>{i.text}</li>)}</ul>}
      </Panel>
    </>
  );
}
