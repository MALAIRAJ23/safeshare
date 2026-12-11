import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

function notifyOfflineReady(): void {
  window.dispatchEvent(new Event('safeshare:offline-ready'));
}

async function registerOfflineServiceWorker(): Promise<void> {
  const rawBase = import.meta.env.BASE_URL || '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

  try {
    navigator.serviceWorker.addEventListener('controllerchange', notifyOfflineReady);
    await navigator.serviceWorker.register(`${base}sw.js`, {
      scope: base,
      updateViaCache: 'none',
    });
    await navigator.serviceWorker.ready;
    notifyOfflineReady();
  } catch {
    // Ignore registration failures in unsupported or restricted environments.
  }
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  if (document.readyState === 'complete') {
    void registerOfflineServiceWorker();
  } else {
    window.addEventListener(
      'load',
      () => {
        void registerOfflineServiceWorker();
      },
      { once: true },
    );
  }
}
