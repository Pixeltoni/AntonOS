import { useEffect } from 'react';
import { useStore } from '../store';
import type { Appearance, ThemeMode } from '../types';
import { backgroundCss, dimOpacity } from '../lib/appearance';
import { extras } from '../lib/native';
import { Choice, Regler } from './ui';
import { ImageInput } from './widgets';

/** Setzt helles oder dunkles Design und das eigene Hintergrundbild für die ganze App. */
export function AppearanceLayer() {
  const { data } = useStore();
  const a = data.settings.appearance;
  const theme = a.theme;
  const bg = backgroundCss(a);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'hell') root.dataset.theme = 'light';
    else if (theme === 'dunkel') root.dataset.theme = 'dark';
    else delete root.dataset.theme;
    // Fest gewählt gilt das auch für die Leiste des Browsers bzw. des iPhones
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
      const dark = theme === 'system' ? m.media.includes('dark') : theme === 'dunkel';
      m.content = dark ? '#000000' : '#ffffff';
    });
    void extras((p) => p.setTheme({ mode: theme }), undefined);
  }, [theme]);

  useEffect(() => {
    document.documentElement.classList.toggle('has-bg', bg !== null);
  }, [bg]);

  if (!bg) return null;
  return (
    <div className="app-bg" aria-hidden>
      <div className="app-bg-image" style={{ background: bg }} />
      {/* Schleier in der Grundfarbe: hell im hellen, dunkel im dunklen Design */}
      <div className="app-bg-dim" style={{ opacity: dimOpacity(a) }} />
    </div>
  );
}

const THEMES: [ThemeMode, string][] = [['system', 'Automatisch'], ['hell', 'Hell'], ['dunkel', 'Dunkel']];

/** Hell oder dunkel und Hintergrundbild – im Dashboard-Bearbeiten und in den Einstellungen. */
export function AppearanceEditor() {
  const { data, updateSettings } = useStore();
  const a = data.settings.appearance;
  const set = (patch: Partial<Appearance>) => updateSettings({ appearance: { ...a, ...patch } });
  const bg = backgroundCss(a);

  return (
    <>
      <Choice label="Hell oder dunkel" value={a.theme} options={THEMES} onChange={(theme) => set({ theme })} />
      <div className="field wrap">
        <div>
          <strong>Eigenes Hintergrundbild</strong>
          <span>liegt leise hinter jeder Seite</span>
        </div>
        <ImageInput value={a.image} onChange={(image) => set({ image })} label="Hintergrundbild" maxSize={1600} />
      </div>
      {a.image && !bg && <p className="danger small">Das Bild ließ sich nicht lesen. Nimm einen Link mit https:// oder ein Foto.</p>}
      {bg && (
        <>
          <div className="bg-preview" aria-hidden>
            <div className="app-bg-image" style={{ background: bg }} />
            <div className="app-bg-dim" style={{ opacity: dimOpacity(a) }} />
            <span>Aa</span>
          </div>
          <div className="field wrap">
            <div>
              <strong>Schleier</strong>
              <span>macht das Bild hinter der Schrift ruhiger</span>
            </div>
            <span className="value">{a.dim} %</span>
            <Regler min={0} max={80} step={5} value={a.dim} onChange={(dim) => set({ dim })} label="Schleier über dem Bild" />
          </div>
        </>
      )}
    </>
  );
}
