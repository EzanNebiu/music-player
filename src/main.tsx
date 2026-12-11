import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { init } from './lib/store';
import { applyTheme } from './lib/settings';
import { IS_ANDROID } from './lib/platform';
import { player } from './lib/player';
import './index.css';
import { autoCheckForUpdates } from './lib/updates';
import { syncOnStart } from './lib/playlistSync';
import { installAutoDeepSync } from './lib/autoDeepSync';
import { installHistory } from './lib/history';
import { offerBackgroundOnce } from './lib/background';
import { isUnlocked, latestWrappedYear, openWrapped, wrappedShowing } from './lib/wrapped';
import { confirmDialog } from './lib/ui';

async function start() {
  let Root: React.ComponentType = App;
  if (IS_ANDROID) {
    // Phone: the same app on Android's music library, with a touch layout.
    window.music = (await import('./platform/android')).androidApi;
    (await import('./platform/media')).installMediaBridge();
    Root = (await import('./mobile/MobileApp')).default;
    document.documentElement.classList.add('mobile');
  }
  (window as any).player = player; // for remote debugging
  applyTheme();
  const ready = init();
  void ready.then(() => setTimeout(() => void autoCheckForUpdates(), 8000));
  void ready.then(() => syncOnStart());
  void ready.then(() => installAutoDeepSync());
  void ready.then(() => {
    installHistory();
    // The first time a new Wrapped is out, say so (once).
    const year = latestWrappedYear();
    const wrappedNow = isUnlocked(year) && wrappedShowing() && localStorage.getItem('wrappedAnnounced') !== String(year);
    // Phone: ask about background downloads once (not at the same moment as the Wrapped note).
    if (!wrappedNow) setTimeout(() => void offerBackgroundOnce(), 3500);
    if (wrappedNow) {
      setTimeout(() => {
        localStorage.setItem('wrappedAnnounced', String(year));
        void confirmDialog(`Your ${year} Wrapped is here`, 'Your year in music: top songs, top artists, minutes listened and more.', 'Open Wrapped').then(
          (ok) => ok && openWrapped(year),
        );
      }, 2500);
    }
  });
  if (IS_ANDROID) void ready.then(async () => (await import('./platform/phoneExtras')).installPhoneExtras());
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <Root />
    </React.StrictMode>,
  );
}

void start();
