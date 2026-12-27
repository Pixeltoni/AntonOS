import type { CapacitorConfig } from '@capacitor/cli';

/** Einstellungen für die iOS-App (Capacitor verpackt den Vite-Build aus `dist/`). */
const config: CapacitorConfig = {
  appId: 'io.github.pixeltoni.antonos',
  appName: 'Daywerk',
  webDir: 'dist',
  ios: {
    // Ohne eigene Farbe nimmt iOS den Systemgrund: weiß bzw. im dunklen Design schwarz
    contentInset: 'never',
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#f56300',
    },
  },
};

export default config;
