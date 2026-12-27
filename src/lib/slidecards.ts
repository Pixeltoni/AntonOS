/**
 * Lernkarten aus Folien: prüft Dateien, liest die Antwort der Supabase-Funktion „lernkarten“
 * (Claude) und bewertet die Probeklausur. Laden und Oberfläche in components/slidecards.tsx.
 */

/** Teil „karten“ der Antwort – gleich halten mit CARDS_SCHEMA in supabase/functions/lernkarten */
export interface CardsPart {
  titel: string;
  zusammenfassung: string[];
  karten: { frage: string; antwort: string }[];
}

export interface ExamTask {
  aufgabe: string;
  loesung: string;
  punkte: number;
}

/** Teil „klausur“ der Antwort – gleich halten mit EXAM_SCHEMA */
export interface ExamPart {
  minuten: number;
  aufgaben: ExamTask[];
}

/** PDF bis 20 MB (Base64 ≈ 27 MB, die Funktion nimmt bis 28 MB) */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGES = 20;
/** Fotos werden vor dem Senden auf diese Kantenlänge verkleinert */
export const IMAGE_EDGE = 1600;

export interface PickedFile {
  name: string;
  type: string;
  size: number;
}

export type MaterialCheck<F extends PickedFile> = { pdf: F | null; images: F[]; error?: string };

const isPdf = (f: PickedFile) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImage = (f: PickedFile) => f.type.startsWith('image/') || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(f.name);

/** Ein PDF oder bis zu 20 Fotos (beides zusammen geht auch) */
export function checkMaterial<F extends PickedFile>(files: F[]): MaterialCheck<F> {
  const pdfs = files.filter(isPdf);
  const images = files.filter((f) => !isPdf(f) && isImage(f));
  const others = files.length - pdfs.length - images.length;
  if (!files.length) return { pdf: null, images: [], error: 'Wähle ein PDF mit Folien oder Fotos vom Skript.' };
  if (pdfs.length > 1) return { pdf: null, images: [], error: 'Bitte nur ein PDF auf einmal.' };
  if (pdfs[0] && pdfs[0].size > MAX_PDF_BYTES) return { pdf: null, images: [], error: 'Das PDF ist größer als 20 MB. Teile es auf oder exportiere es kleiner.' };
  if (images.length > MAX_IMAGES) return { pdf: null, images: [], error: `Höchstens ${MAX_IMAGES} Fotos auf einmal.` };
  if (!pdfs.length && !images.length) return { pdf: null, images: [], error: 'Das sind weder PDF noch Fotos.' };
  return { pdf: pdfs[0] ?? null, images, error: others ? `${others} ${others === 1 ? 'Datei passt' : 'Dateien passen'} nicht und ${others === 1 ? 'bleibt' : 'bleiben'} weg.` : undefined };
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Liest Teil „karten“ vorsichtig (leere Einträge fallen weg) */
export function parseCards(raw: unknown): CardsPart | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.karten)) return null;
  return {
    titel: str(r.titel),
    zusammenfassung: Array.isArray(r.zusammenfassung) ? r.zusammenfassung.map(str).filter(Boolean) : [],
    karten: r.karten
      .map((k) => ({ frage: str((k as Record<string, unknown>)?.frage), antwort: str((k as Record<string, unknown>)?.antwort) }))
      .filter((k) => k.frage && k.antwort),
  };
}

/** Liest Teil „klausur“ vorsichtig */
export function parseExam(raw: unknown): ExamPart | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.aufgaben)) return null;
  const aufgaben = r.aufgaben
    .map((a) => {
      const x = a as Record<string, unknown>;
      const punkte = typeof x?.punkte === 'number' && Number.isFinite(x.punkte) ? Math.max(1, Math.round(x.punkte)) : 1;
      return { aufgabe: str(x?.aufgabe), loesung: str(x?.loesung), punkte };
    })
    .filter((a) => a.aufgabe);
  const minuten = typeof r.minuten === 'number' && Number.isFinite(r.minuten) ? Math.min(240, Math.max(10, Math.round(r.minuten))) : 60;
  return { minuten, aufgaben };
}

/** Zum Vergleichen: klein, ohne Satzzeichen und doppelte Leerzeichen */
export function cardKey(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Karten, die es im Stapel noch nicht gibt (und keine doppelten untereinander) */
export function freshCards(cards: CardsPart['karten'], existingFronts: string[]): CardsPart['karten'] {
  const seen = new Set(existingFronts.map(cardKey));
  const out: CardsPart['karten'] = [];
  for (const c of cards) {
    const key = cardKey(c.frage);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

export const examPoints = (exam: ExamPart) => exam.aufgaben.reduce((sum, a) => sum + a.punkte, 0);

/** Notiz zum Kurs: Zusammenfassung, darunter die Probeklausur mit Musterlösungen */
export function summaryNote(cards: CardsPart | null, exam: ExamPart | null, fallbackTitle: string): { title: string; content: string } {
  const title = cards?.titel || fallbackTitle;
  const parts: string[] = [];
  if (cards?.zusammenfassung.length) parts.push(`## Zusammenfassung\n${cards.zusammenfassung.map((s) => `- ${s}`).join('\n')}`);
  if (exam?.aufgaben.length) {
    parts.push(`## Probeklausur, ${exam.minuten} Min., ${examPoints(exam)} Punkte\n${exam.aufgaben.map((a, i) => `${i + 1}. ${a.aufgabe} (${a.punkte} P.)`).join('\n')}`);
    parts.push(`## Musterlösungen\n${exam.aufgaben.map((a, i) => `${i + 1}. ${a.loesung}`).join('\n')}`);
  }
  return { title, content: parts.join('\n\n') };
}

/* ---------- Probeklausur bewerten ---------- */

export type Mark = 'richtig' | 'halb' | 'falsch';
const MARK_SHARE: Record<Mark, number> = { richtig: 1, halb: 0.5, falsch: 0 };

/** Erreichte Punkte nach eigener Bewertung (nicht bewertete Aufgaben zählen 0) */
export function examScore(exam: ExamPart, marks: (Mark | undefined)[]): { points: number; max: number; share: number } {
  const max = examPoints(exam);
  const points = exam.aufgaben.reduce((sum, a, i) => sum + (marks[i] ? MARK_SHARE[marks[i]!] * a.punkte : 0), 0);
  return { points, max, share: max ? points / max : 0 };
}

const GRADES = [4.0, 3.7, 3.3, 3.0, 2.7, 2.3, 2.0, 1.7, 1.3, 1.0];

/** Übliche Uni-Skala: ab 50 % eine 4,0, dann alle 5 % eine Stufe besser, ab 95 % eine 1,0 */
export function grade(share: number): number {
  if (!(share >= 0.5)) return 5.0;
  const step = Math.min(GRADES.length - 1, Math.floor((share - 0.5 + 1e-9) / 0.05));
  return GRADES[step];
}

export const formatGrade = (g: number) => g.toFixed(1).replace('.', ',');

/** Halbe Punkte mit Komma, ganze ohne */
export const formatPoints = (p: number) => (Number.isInteger(p) ? String(p) : p.toFixed(1).replace('.', ','));

/* ---------- Fehler der Funktion ---------- */

const ERRORS: Record<string, string> = {
  schluessel_fehlt: 'Die KI ist noch nicht eingerichtet: In Supabase fehlt der Schlüssel ANTHROPIC_API_KEY.',
  schluessel_falsch: 'Der KI-Schlüssel in Supabase stimmt nicht.',
  nicht_angemeldet: 'Melde dich zuerst in den Einstellungen unter „Synchronisierung“ an.',
  kontingent_aufgebraucht: 'Für heute sind alle KI-Durchgänge aufgebraucht. Morgen geht es weiter.',
  kontingent_unbekannt: 'Das Tageskontingent ließ sich nicht prüfen. Versuch es gleich noch mal.',
  kein_material: 'Im Material war nichts Lesbares.',
  zu_gross: 'Das Material ist zu groß. Teile es auf (z. B. halbe Vorlesung).',
  abgelehnt: 'Die KI hat dieses Material abgelehnt.',
  zu_lang: 'Die Antwort wurde zu lang. Teile das Material auf.',
  zeit: 'Das hat zu lange gedauert. Teile das Material auf (z. B. halbe Vorlesung).',
  keine_antwort: 'Die KI hat nichts zurückgegeben. Versuch es noch mal.',
  ueberlastet: 'Die KI ist gerade ausgelastet. Versuch es in einer Minute noch mal.',
  ungueltig: 'Das Material ließ sich nicht lesen (z. B. zu viele Seiten oder geschütztes PDF).',
  dienst: 'Die KI ist gerade nicht erreichbar. Versuch es später noch mal.',
};

export function slideError(code: string | undefined, status?: number): string {
  if (code && ERRORS[code]) return ERRORS[code];
  if (status === 404) return 'Die Funktion „lernkarten“ ist in Supabase noch nicht veröffentlicht.';
  if (status === 504 || status === 546) return ERRORS.zeit;
  if (status === 413) return ERRORS.zu_gross;
  return 'Das hat nicht geklappt. Bist du online?';
}
