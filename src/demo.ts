import type { Appearance, Data, FinanceSettings, SemesterSettings, Settings } from './types';
import { addDays, addMonths, today } from './lib/dates';
import { START_EASE } from './lib/srs';
import { defaultRingGoals } from './lib/rings';
import { PUSH_PULL_TEMPLATE, SEPARATE_TEMPLATE } from './lib/training';

export const defaultSettings = (): Settings => ({
  name: '',
  cover: '',
  spotifyUrl: '',
  spotifyClientId: '',
  dashboard: [],
  sidebar: [],
  sidebarLayout: 2,
  appearance: defaultAppearance(),
  rings: defaultRingGoals(),
  finance: defaultFinance(),
  shoppingFrequent: [],
  semester: defaultSemester(),
});

export const defaultSemester = (): SemesterSettings => ({ start: '', end: '', remind: 0 });

export const defaultFinance = (): FinanceSettings => ({ budget: 0, categoryBudgets: [], balanceCorrections: [] });

export function defaultAppearance(): Appearance {
  return { theme: 'system', image: '', dim: 35 };
}

/** Beispieldaten für den ersten Start, damit man sofort sieht, wie alles zusammenspielt. */
/** Zwei Monate Zigaretten mit leicht fallendem Trend, morgens und abends mehr */
function demoCigarettes(t: string): Data['cigarettes'] {
  const out: Data['cigarettes'] = [];
  const hours = [7, 8, 10, 12, 13, 15, 17, 18, 19, 20, 21, 22, 23];
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let i = 60; i >= 0; i--) {
    const date = addDays(t, -i);
    const wd = new Date(`${date}T12:00`).getDay();
    const weekend = wd === 0 || wd === 6 ? 3 : 0;
    let n = Math.max(2, Math.round(9 - (60 - i) * 0.06 + weekend + (rnd() - 0.5) * 4));
    if (i === 0) n = Math.min(n, 4);
    const used = new Set<string>();
    for (let k = 0; k < n; k++) {
      const h = hours[Math.floor(Math.pow(rnd(), 0.9) * hours.length)];
      const time = `${String(h).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}`;
      if (used.has(time) || (i === 0 && h >= new Date().getHours())) continue;
      used.add(time);
      out.push({ id: `demo-cg${i}-${k}`, date, time });
    }
  }
  return out;
}

export function demoData(): Data {
  const t = today();
  const ana = 'demo-ana';
  const prog = 'demo-prog';
  const card = (id: string, courseId: string, front: string, back: string) => ({
    id, courseId, front, back, interval: 0, ease: START_EASE, reps: 0, lapses: 0, due: t,
  });

  return {
    courses: [
      { id: ana, name: 'Analysis I', code: 'MA-101', semester: 'WiSe 26/27', lecturer: 'Prof. Weber', room: 'H 1', ects: 9, color: '#6366f1', target: 2, admission: { sheets: 12, maxPerSheet: 20, required: 50, unit: 'prozent' }, slots: [
        { id: 'demo-sl1', day: 1, start: '08:15', end: '09:45', room: 'H 1', kind: 'Vorlesung', every: 1 },
        { id: 'demo-sl2', day: 3, start: '08:15', end: '09:45', room: 'H 1', kind: 'Vorlesung', every: 1 },
        { id: 'demo-sl3', day: 4, start: '12:15', end: '13:45', room: 'S 3', kind: 'Übung', every: 1 },
      ] },
      { id: prog, name: 'Einführung in die Programmierung', code: 'INF-110', semester: 'WiSe 26/27', lecturer: 'Dr. Yilmaz', room: 'PC-Pool 2', ects: 6, color: '#10b981', slots: [
        { id: 'demo-sl4', day: 2, start: '10:15', end: '11:45', room: 'PC-Pool 2', kind: 'Vorlesung', every: 1 },
        { id: 'demo-sl5', day: 5, start: '10:15', end: '11:45', room: 'PC-Pool 2', kind: 'Tutorium', every: 1 },
      ] },
    ],
    tasks: [
      { id: 'demo-t1', title: 'Übungsblatt 3', courseId: ana, kind: 'Aufgabe', status: 'offen', priority: 'hoch', due: addDays(t, 2) },
      { id: 'demo-t2', title: 'Kapitel 4 lesen', courseId: ana, kind: 'Lektüre', status: 'in Arbeit', priority: 'mittel', due: addDays(t, 5) },
      { id: 'demo-t3', title: 'Projekt: Taschenrechner', courseId: prog, kind: 'Projekt', status: 'offen', priority: 'mittel', due: addDays(t, 14) },
      { id: 'demo-t4', title: 'Bewerbung Werkstudentenstelle', courseId: null, kind: 'Bewerbung', status: 'offen', priority: 'niedrig', due: addDays(t, 9) },
      { id: 'demo-t5', title: 'Wäsche waschen', courseId: null, listId: 'demo-l1', kind: 'Aufgabe', status: 'offen', priority: 'mittel', due: null, plannedFor: t, repeat: { freq: 'woechentlich' }, tags: ['zuhause'], estimate: 30 },
    ],
    taskLists: [
      { id: 'demo-l1', name: 'Haushalt', color: '#34C759' },
    ],
    notes: [
      {
        id: 'demo-n1', title: 'Folgen und Grenzwerte', courseId: ana, updated: new Date().toISOString(), pinned: true,
        content: '**Konvergenz**: Eine Folge (aₙ) konvergiert gegen a, wenn es zu jedem ε > 0 ein N gibt, sodass |aₙ − a| < ε für alle n ≥ N.\n\n## Zum Üben #klausur\n- [x] Beispiele aus VL 3\n- [ ] Monotoniekriterium üben\n- [ ] [[Übungsblatt 3]], Aufgabe 2',
      },
    ],
    cards: [
      card('demo-c1', ana, 'Wann heißt eine Folge beschränkt?', 'Wenn es ein M gibt mit |aₙ| ≤ M für alle n.'),
      card('demo-c2', ana, 'Was besagt der Satz von Bolzano-Weierstraß?', 'Jede beschränkte Folge in ℝ besitzt eine konvergente Teilfolge.'),
      card('demo-c3', prog, 'Was ist eine Schleifeninvariante?', 'Eine Aussage, die vor und nach jedem Schleifendurchlauf gilt.'),
    ],
    exams: [
      { id: 'demo-e1', title: 'Klausur Analysis I', courseId: ana, date: addDays(t, 40), time: '09:00', location: 'Audimax' },
    ],
    grades: [
      { id: 'demo-g1', courseId: prog, title: 'Klausur', value: 1.7, weight: 80 },
      { id: 'demo-g2', courseId: prog, title: 'Projekt', value: 1.3, weight: 20 },
    ],
    sheets: [
      { id: 'demo-sh1', courseId: ana, number: 1, due: addDays(t, -12), points: 14, max: 20 },
      { id: 'demo-sh2', courseId: ana, number: 2, due: addDays(t, -5), points: 12, max: 20 },
      { id: 'demo-sh3', courseId: ana, number: 3, due: addDays(t, 2), points: null, max: 20, taskId: 'demo-t1' },
    ],
    goals: [
      {
        id: 'demo-z1', title: 'Analysis-Klausur mit 2,0 oder besser', area: 'Studium', why: 'Grundlage für alle weiteren Mathe-Module', deadline: addDays(t, 40), progress: 30,
        results: [{ id: 'demo-kr1', kind: 'note', refId: ana, target: 2 }, { id: 'demo-kr2', kind: 'karten', refId: ana }],
      },
      { id: 'demo-z2', title: '3× pro Woche Sport', area: 'Gesundheit', why: 'Mehr Energie beim Lernen', deadline: null, progress: 50, results: [{ id: 'demo-kr3', kind: 'training', target: 3 }] },
      { id: 'demo-z3', title: 'Auslandssemester in Lissabon', area: 'Persönlich', why: 'Einmal woanders leben', deadline: addDays(t, 280), progress: 0, results: [{ id: 'demo-kr4', kind: 'spartopf', refId: 'demo-pot1' }, { id: 'demo-kr5', kind: 'projekt', refId: 'demo-p1' }] },
    ],
    weekPlans: [],
    sessions: [
      { id: 'demo-s1', date: addDays(t, -1), minutes: 50, courseId: ana, distractions: 2 },
    ],
    projects: [
      { id: 'demo-p1', title: 'Auslandssemester planen', area: 'Studium', status: 'aktiv', due: addDays(t, 60), cover: '', description: 'Bewerbung, Learning Agreement, Wohnung, Finanzierung.' },
      { id: 'demo-p2', title: 'Finanzen ordnen', area: 'Finanzen', status: 'aktiv', due: addDays(t, 20), cover: '', description: 'Abos prüfen, Budget aufstellen, Notgroschen anlegen.' },
    ],
    habits: [
      { id: 'demo-h1', name: '10 Minuten meditieren', icon: '🧘' },
      { id: 'demo-h2', name: '10 Seiten lesen', icon: '📖' },
      { id: 'demo-h3', name: '2 Liter Wasser', icon: '💧', target: 2, unit: 'l', step: 0.25 },
      { id: 'demo-h4', name: 'Tagesrückblick', icon: '📝' },
    ],
    habitLogs: [1, 2, 3].flatMap((d) => [
      { id: `demo-hl1-${d}`, habitId: 'demo-h1', date: addDays(t, -d) },
      { id: `demo-hl3-${d}`, habitId: 'demo-h3', date: addDays(t, -d), amount: 2 },
    ]),
    routines: [
      {
        id: 'demo-r1', name: 'Morgenroutine', icon: '🌅', color: '#FF9500', when: 'morgen',
        steps: [
          { id: 'demo-r1-1', title: 'Wasser trinken', icon: '💧', minutes: 1, habitId: 'demo-h3' },
          { id: 'demo-r1-2', title: 'Meditieren', icon: '🧘', minutes: 10, habitId: 'demo-h1' },
          { id: 'demo-r1-3', title: 'Duschen', icon: '🚿', minutes: 10 },
          { id: 'demo-r1-4', title: 'Plan ansehen', icon: '🗓️', minutes: 2 },
        ],
        runs: [1, 2, 3].map((d) => ({ date: addDays(t, -d), minutes: 24, done: 4, skipped: 0 })),
      },
      {
        id: 'demo-r2', name: 'Abendroutine', icon: '🌙', color: '#5856D6', when: 'abend',
        steps: [
          { id: 'demo-r2-1', title: 'Aufräumen', icon: '🧺', minutes: 5 },
          { id: 'demo-r2-2', title: 'Tagesrückblick', icon: '📝', minutes: 3, habitId: 'demo-h4' },
          { id: 'demo-r2-3', title: 'Lesen', icon: '📖', minutes: 15, habitId: 'demo-h2' },
          { id: 'demo-r2-4', title: 'Zähne putzen', icon: '🪥', minutes: 3 },
        ],
        runs: [],
      },
    ],
    transactions: [
      { id: 'demo-x1', type: 'Einnahme', description: 'Werkstudentenjob', amount: 620, category: 'Gehalt', account: 'Girokonto', date: addDays(t, -6) },
      { id: 'demo-x2', type: 'Ausgabe', description: 'WG-Zimmer', amount: 390, category: 'Miete', account: 'Girokonto', date: addDays(t, -5) },
      { id: 'demo-x3', type: 'Ausgabe', description: 'Wocheneinkauf', amount: 42.8, category: 'Lebensmittel', account: 'Girokonto', date: addDays(t, -2) },
      { id: 'demo-x4', type: 'Ausgabe', description: 'Mensa', amount: 4.5, category: 'Lebensmittel', account: 'Bar', date: addDays(t, -1) },
      { id: 'demo-x5', type: 'Ausgabe', description: 'Lehrbuch Analysis', amount: 29.99, category: 'Studium', account: 'Kreditkarte', date: addDays(t, -1) },
    ],
    recurring: [
      { id: 'demo-r1', type: 'Ausgabe', description: 'WG-Zimmer', amount: 390, category: 'Miete', account: 'Girokonto', day: 1, start: t.slice(0, 7), lastBooked: t.slice(0, 7) },
      { id: 'demo-r2', type: 'Ausgabe', description: 'Spotify', amount: 6.99, category: 'Abos', account: 'Kreditkarte', day: 15, start: t.slice(0, 7), lastBooked: null },
      { id: 'demo-r3', type: 'Ausgabe', description: 'Fitnessstudio', amount: 19.9, category: 'Sport', account: 'Girokonto', day: 1, start: t.slice(0, 7), lastBooked: t.slice(0, 7), termEnd: addDays(t, 45), noticeDays: 30, renewMonths: 12 },
    ],
    pots: [
      { id: 'demo-pot1', name: 'Auslandssemester', icon: '✈️', target: 3000, saved: 1150, color: '#007AFF' },
    ],
    moods: [
      { id: 'demo-mo1', date: addDays(t, -3), mood: 3, note: '', sleep: 6.5 },
      { id: 'demo-mo2', date: addDays(t, -2), mood: 4, note: 'Lauf am Morgen 🏃', sleep: 7.5 },
      { id: 'demo-mo3', date: addDays(t, -1), mood: 5, note: 'Übungsblatt geschafft', sleep: 8 },
    ],
    journal: [
      { id: 'demo-j1', date: addDays(t, -1), text: '', photos: [], weather: { code: 2, max: 9, min: 3 }, places: ['Bibliothek'] },
      { id: 'demo-j2', date: addDays(t, -2), text: '', photos: [], weather: { code: 61, max: 7, min: 4 }, starred: true },
    ],
    shopping: [
      { id: 'demo-sh1', name: 'Hafermilch', amount: '2', aisle: 'kuehl', done: false, added: t },
      { id: 'demo-sh2', name: 'Bananen', amount: '', aisle: 'obst', done: false, added: t },
      { id: 'demo-sh3', name: 'Vollkornbrot', amount: '', aisle: 'backwaren', done: false, added: t },
      { id: 'demo-sh4', name: 'Spaghetti', amount: '500 g', aisle: 'vorrat', done: false, added: t },
    ],
    recipes: [
      {
        id: 'demo-rz1', title: 'Ofengemüse mit Feta', minutes: 40, servings: 2, image: '', url: '', tags: 'vegetarisch', favorite: true,
        ingredients: '2 Paprika\n1 Zucchini\n400 g Kartoffeln\n200 g Feta\n2 EL Olivenöl\nSalz und Pfeffer',
        steps: 'Ofen auf 200 °C vorheizen.\nGemüse und Kartoffeln in Stücke schneiden, mit Öl, Salz und Pfeffer mischen.\nAuf dem Blech 25 Minuten backen.\nFeta darüberbröseln und weitere 10 Minuten backen.',
      },
      {
        id: 'demo-rz2', title: 'Pasta Arrabbiata', minutes: 20, servings: 2, image: '', url: '', tags: 'schnell',
        ingredients: '250 g Spaghetti\n1 Dose Tomaten\n2 Knoblauchzehen\n1 Chili\n2 EL Olivenöl',
        steps: 'Nudeln in Salzwasser kochen.\nKnoblauch und Chili im Öl anbraten, Tomaten dazu und 10 Minuten köcheln.\nNudeln untermischen.',
      },
    ],
    meals: [
      { id: 'demo-me1', date: t, slot: 'abend', recipeId: 'demo-rz1', title: '' },
      { id: 'demo-me2', date: addDays(t, 1), slot: 'mittag', recipeId: null, title: 'Mensa' },
      { id: 'demo-me3', date: addDays(t, 2), slot: 'abend', recipeId: 'demo-rz2', title: '' },
    ],
    foods: [
      { id: 'demo-fd1', name: 'Skyr Natur', brand: 'Milbona', barcode: '', per100: { kcal: 63, protein: 11, carbs: 4, fat: 0.2 }, unit: 'g', portion: 150, pack: 500, image: '', favorite: true },
      { id: 'demo-fd2', name: 'Proteinriegel Erdnuss', brand: '', barcode: '', per100: { kcal: 390, protein: 33, carbs: 32, fat: 13 }, unit: 'g', portion: 45, pack: 45, image: '' },
    ],
    foodLog: [
      { id: 'demo-fl1', date: t, slot: 'fruehstueck', name: 'Haferflocken', amount: 60, unit: 'g', foodId: null, recipeId: null, kcal: 223, protein: 8.1, carbs: 35.4, fat: 4.2 },
      { id: 'demo-fl2', date: t, slot: 'fruehstueck', name: 'Skyr Natur (Milbona)', amount: 150, unit: 'g', foodId: 'demo-fd1', recipeId: null, kcal: 95, protein: 16.5, carbs: 6, fat: 0.3 },
      { id: 'demo-fl3', date: t, slot: 'mittag', name: 'Mensa: Hähnchen mit Reis', amount: 1, unit: 'Portion', foodId: null, recipeId: null, kcal: 720, protein: 42, carbs: 85, fat: 18 },
      { id: 'demo-fl4', date: addDays(t, -1), slot: 'mittag', name: 'Pasta Arrabbiata', amount: 1, unit: 'Portion', foodId: null, recipeId: 'demo-rz2', kcal: 610, protein: 17, carbs: 98, fat: 13 },
      { id: 'demo-fl5', date: addDays(t, -1), slot: 'snack', name: 'Proteinriegel Erdnuss', amount: 45, unit: 'g', foodId: 'demo-fd2', recipeId: null, kcal: 176, protein: 14.9, carbs: 14.4, fat: 5.9 },
      { id: 'demo-fl6', date: addDays(t, -1), slot: 'abend', name: 'Ofengemüse mit Feta', amount: 1.5, unit: 'Portion', foodId: null, recipeId: 'demo-rz1', kcal: 870, protein: 36, carbs: 70, fat: 48 },
    ],
    water: [
      { id: 'demo-wa-1', date: t, ml: 750 },
      { id: 'demo-wa-2', date: addDays(t, -1), ml: 1750 },
    ],
    people: [
      { id: 'demo-pe1', name: 'Lea Meier', birthday: addDays(t, 5).slice(5), birthYear: Number(addDays(t, 5).slice(0, 4)) - 22, group: 'Freunde', note: 'Mag keinen Kuchen mit Nüssen', color: '#FF2D55', gifts: [{ id: 'demo-gi1', title: 'Kletterkurs-Gutschein', done: false, added: addDays(t, -90) }], contactEvery: 28, lastContact: addDays(t, -16), meetings: [{ id: 'demo-mt1', date: addDays(t, -16), note: 'Kaffee in der Mensa' }] },
      { id: 'demo-pe2', name: 'Max Huber', birthday: addDays(t, 60).slice(5), birthYear: null, group: 'Uni', note: '', color: '#AF52DE', gifts: [], contactEvery: 28, lastContact: addDays(t, -42), meetings: [] },
    ],
    loans: [
      { id: 'demo-ln1', title: 'Buch: Die 1%-Methode', direction: 'verliehen', personId: 'demo-pe1', who: '', date: addDays(t, -20), due: addDays(t, 10), returned: null, note: '' },
      { id: 'demo-ln2', title: 'Taschenrechner TI-30', direction: 'geliehen', personId: 'demo-pe2', who: '', date: addDays(t, -5), due: null, returned: null, note: 'Für die Analysis-Klausur' },
    ],
    warranties: [
      { id: 'demo-wa1', title: 'Kopfhörer', store: 'MediaMarkt', bought: addDays(t, -300), months: 24, until: addMonths(addDays(t, -300), 24), price: 129, photo: '', note: '' },
    ],
    cigarettes: demoCigarettes(t),
    trips: [
      {
        id: 'demo-tr1', title: 'Hamburg', start: addDays(t, 11), end: addDays(t, 13), cover: '', budget: 200, note: '',
        legs: [
          { id: 'demo-lg1', kind: 'zug', title: 'ICE nach Hamburg', date: addDays(t, 11), time: '08:12', detail: 'Wagen 7, Platz 42' },
          { id: 'demo-lg2', kind: 'unterkunft', title: 'Hostel St. Pauli', date: addDays(t, 11), time: '15:00', detail: '2 Nächte' },
          { id: 'demo-lg3', kind: 'zug', title: 'ICE zurück', date: addDays(t, 13), time: '17:46', detail: '' },
        ],
        packing: [
          { id: 'demo-pk1', title: 'Personalausweis', section: 'Dokumente', done: true },
          { id: 'demo-pk2', title: 'Tickets aufs Handy', section: 'Dokumente', done: false },
          { id: 'demo-pk3', title: 'Regenjacke', section: 'Kleidung', done: false },
          { id: 'demo-pk4', title: 'Ladekabel', section: 'Technik', done: false },
        ],
      },
    ],
    media: [
      { id: 'demo-m1', kind: 'Serie', title: 'The Office', creator: 'Netflix', cover: '', status: 'läuft', rating: 4, progress: 'S3 E7' },
      { id: 'demo-m2', kind: 'Buch', title: 'Die 1%-Methode', creator: 'James Clear', cover: '', status: 'läuft', rating: 5, progress: 'S. 120' },
      { id: 'demo-m3', kind: 'Film', title: 'Interstellar', creator: '', cover: '', status: 'geplant', rating: 0, progress: '' },
    ],
    workouts: [
      { id: 'demo-w1', title: '5 km Lauf', type: 'Laufen', date: addDays(t, -2), done: true, notes: '28:40 min', minutes: 29 },
      { id: 'demo-w2', title: 'Ganzkörper', type: 'Krafttraining', date: addDays(t, -1), done: true, notes: '', minutes: 45 },
      { id: 'demo-w3', title: 'Dehnen & Mobility', type: 'Dehnen', date: addDays(t, 1), done: false, notes: '' },
    ],
    trainingPlan: [
      ...PUSH_PULL_TEMPLATE.map((d, i) => ({ id: `demo-tp${i}`, name: d.name, exercises: d.exercises.map((e, k) => ({ id: `demo-tp${i}-${k}`, ...e })) })),
      { id: 'demo-tpk', name: SEPARATE_TEMPLATE.name, separate: true, exercises: SEPARATE_TEMPLATE.exercises.map((e, k) => ({ id: `demo-tpk-${k}`, ...e })) },
    ],
    events: [
      { id: 'demo-ev1', title: 'Lerngruppe Analysis', note: '', location: 'Bibliothek, Raum 2.14', start: addDays(t, 1), end: null, startTime: '14:00', endTime: '16:00', priority: 'mittel', repeat: { freq: 'woechentlich', until: null, except: [] }, remind: 15, color: 'lila' },
      { id: 'demo-ev2', title: 'Zahnarzt', note: '', start: addDays(t, 3), end: null, startTime: '09:30', endTime: '', priority: 'hoch' },
    ],
    albums: [
      { id: 'demo-a1', title: 'Ersti-Woche', date: addDays(t, -30), cover: '', tags: 'Uni, Freunde', description: '' },
    ],
    alarms: [],
    wakeLogs: [],
    healthDays: [],
    tools: [
      { id: 'demo-tl1', name: 'Moodle', url: 'https://moodle.org/', category: 'Studium' },
      { id: 'demo-tl2', name: 'Google Scholar', url: 'https://scholar.google.com/', category: 'Studium' },
      { id: 'demo-tl3', name: 'DeepL', url: 'https://www.deepl.com/', category: 'Produktivität' },
      { id: 'demo-tl4', name: 'Claude', url: 'https://claude.ai/', category: 'KI' },
    ],
    settings: { ...defaultSettings(), finance: { budget: 1200, categoryBudgets: [{ category: 'Lebensmittel', amount: 200 }, { category: 'Freizeit', amount: 80 }] } },
  };
}
