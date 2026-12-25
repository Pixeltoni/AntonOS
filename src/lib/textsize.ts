/** iPhone-Textgröße (Einstellungen → Anzeige & Helligkeit → Textgröße) für die ganze App übernehmen. */

/** Schriftgröße von „Body“ in der Standardstufe */
const STANDARD = 17;

/** Faktor zur Standardgröße – begrenzt, damit Kacheln und Leisten ganz bleiben. */
export function textScale(bodyPx: number): number {
  if (!Number.isFinite(bodyPx) || bodyPx <= 0) return 1;
  return Math.round(Math.min(1.35, Math.max(0.85, bodyPx / STANDARD)) * 1000) / 1000;
}

/**
 * Liest die eingestellte Größe aus der Systemschrift und setzt `--text-scale` (styles.css rechnet
 * damit die Grundgröße aus, alles andere hängt über `rem` daran). Beim Zurückkehren erneut.
 */
export function followTextSize() {
  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;visibility:hidden;font:-apple-system-body';
  probe.textContent = 'A';
  document.body.appendChild(probe);
  const apply = () => document.documentElement.style.setProperty('--text-scale', String(textScale(parseFloat(getComputedStyle(probe).fontSize))));
  apply();
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && apply());
  window.addEventListener('focus', apply);
}
