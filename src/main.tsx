import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { StoreProvider } from './store';
import { App } from './App';
import { SyncProvider } from './components/sync';
import { ToastProvider } from './components/toast';
import { FocusProvider } from './components/focus';
import { RestProvider } from './components/rest';
import { RoutineProvider } from './components/routine';
import { DialogHost } from './components/dialog';
import { TaskUIProvider } from './components/taskui';
import { setupPwa } from './lib/pwa';
import { disableZoom, followKeyboard, lockScrollBehindOverlays } from './lib/mobile';
import { followTextSize } from './lib/textsize';
import { isNativeApp } from './lib/native';
import './styles.css';

setupPwa();
disableZoom();
lockScrollBehindOverlays();
followKeyboard();
if (isNativeApp()) followTextSize();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <SyncProvider>
        <ToastProvider>
          <FocusProvider>
            <RestProvider>
              <RoutineProvider>
                <TaskUIProvider>
                  <App />
                  <DialogHost />
                </TaskUIProvider>
              </RoutineProvider>
            </RestProvider>
          </FocusProvider>
        </ToastProvider>
      </SyncProvider>
    </StoreProvider>
  </StrictMode>,
);
