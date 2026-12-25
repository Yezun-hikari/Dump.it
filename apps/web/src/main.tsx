import './lib/polyfill.ts';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/shell.css';
import { DEMO } from './lib/demo.ts';
import { platform } from './lib/platform.ts';
import { normalizeLocation } from './lib/router.ts';
import { startSession } from './lib/session.ts';
import { applyLook, deviceLook } from './lib/theme.ts';
import { App } from './shell/App.tsx';
import { updateReady } from './shell/status.tsx';

if (!DEMO) normalizeLocation();
applyLook(deviceLook.get());
void startSession();
createRoot(document.getElementById('root')!).render(<App />);

// The shells bring their own files. Without HTTPS browsers have no service worker.
if (import.meta.env.PROD && !DEMO && !platform.native && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then((registration) => {
    const offer = (worker: ServiceWorker | null) => {
      if (!worker || !navigator.serviceWorker.controller) return; // the first installation is no update
      const check = () => { if (worker.state === 'installed') updateReady.set({ apply: () => worker.postMessage('activate') }); };
      worker.addEventListener('statechange', check);
      check();
    };
    offer(registration.waiting);
    registration.addEventListener('updatefound', () => offer(registration.installing));
    setInterval(() => { registration.update().catch(() => {}); }, 3_600_000);
  }, (e: unknown) => console.error('Service worker', e));
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
}
