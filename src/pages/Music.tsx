import { useState } from 'react';
import { ExternalLink, ListMusic, LogOut, Settings2 } from 'lucide-react';
import { useStore } from '../store';
import { spotifyEmbedUrl } from '../lib/life';
import { SpotifyPage, useMusicLine, useSpotify } from '../components/spotify';
import { PageHeader } from '../components/ui';
import { Sheet } from '../components/sheet';
import { MoreButton } from '../components/pressmenu';
import { askConfirm } from '../components/dialog';

/** Link zu einer Playlist, die auch ohne Anmeldung im Browser spielt */
function EmbedSheet({ onClose }: { onClose: () => void }) {
  const { data, updateSettings } = useStore();
  const [url, setUrl] = useState(data.settings.spotifyUrl);
  const bad = !!url.trim() && !spotifyEmbedUrl(url);
  return (
    <Sheet title="Eingebettete Playlist" submitLabel="Sichern" submitDisabled={bad} onSubmit={() => { updateSettings({ spotifyUrl: url.trim() }); onClose(); }} onClose={onClose}>
      <label>Link<input type="url" placeholder="open.spotify.com/playlist/…" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus /></label>
      <p className="note" aria-live="polite">{bad ? <><i className="dot" aria-hidden /> Das ist kein Link von Spotify.</> : 'Spielt im Browser auch ohne Anmeldung. Leer lassen blendet sie aus.'}</p>
    </Sheet>
  );
}

export function Music() {
  const { updateSettings } = useStore();
  const s = useSpotify();
  const line = useMusicLine();
  const [embed, setEmbed] = useState(false);
  const forget = async () => {
    if (!(await askConfirm({ title: 'Andere Spotify-App eintragen?', message: 'Die Client ID wird entfernt. Du kannst sie danach neu eintragen.', action: 'Entfernen', danger: true }))) return;
    s.disconnect();
    updateSettings({ spotifyClientId: '' });
  };
  return (
    <>
      <PageHeader
        title="Musik" headline={line}
        actions={(
          <MoreButton
            label="Mehr"
            entries={[
              ...(s.connected ? [{ label: 'In Spotify öffnen', icon: <ExternalLink size={22} />, run: () => s.openApp(s.state?.context?.uri ?? s.state?.item?.uri) }] : []),
              { label: 'Playlist einbetten', icon: <ListMusic size={22} />, run: () => setEmbed(true) },
              ...(s.connected ? [{ label: s.profile?.display_name ? `${s.profile.display_name} abmelden` : 'Abmelden', icon: <LogOut size={22} />, section: true, run: s.disconnect }] : []),
              ...(s.clientId ? [{ label: 'Andere Spotify-App', icon: <Settings2 size={22} />, section: !s.connected, run: () => void forget() }] : []),
            ]}
          />
        )}
      />
      <SpotifyPage />
      {embed && <EmbedSheet onClose={() => setEmbed(false)} />}
    </>
  );
}
