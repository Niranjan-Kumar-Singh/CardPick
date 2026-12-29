import '@fontsource/bricolage-grotesque/latin-600.css';
import '@fontsource/bricolage-grotesque/latin-700.css';
import '@fontsource/figtree/latin-400.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/figtree/latin-700.css';
import { render } from 'preact';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';

const RELOAD_GUARD_KEY = 'cardpick.auto-reload-ts';
const RELOAD_COOLDOWN_MS = 30_000;
const AUTO_CHECK_INTERVAL_MS = 5 * 60 * 1000;

let updateInProgress = false;

function canAutoReload(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) ?? '0');
    if (Number.isFinite(last) && Date.now() - last < RELOAD_COOLDOWN_MS) return false;
    return true;
  } catch {
    return true;
  }
}

async function safeReloadForUpdate(): Promise<void> {
  if (updateInProgress || !canAutoReload()) return;
  updateInProgress = true;

  try {
    // Verify the live app shell responds 200 OK before reloading — prevents blank pages!
    const htmlRes = await globalThis.fetch(`/?t=${Date.now()}`, { cache: 'no-store' });
    if (!htmlRes.ok) {
      updateInProgress = false;
      return;
    }

    try {
      window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
    } catch {
      // Ignore storage restriction
    }

    // Clear HTTP shell/data caches only (NEVER touch localStorage or IndexedDB user data)
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }

    window.location.reload();
  } catch {
    // Stay cleanly on the currently loaded working screen if network dropped mid-check
    updateInProgress = false;
  }
}

async function checkLiveVersionAndAutoUpdate(reg?: ServiceWorkerRegistration | null): Promise<void> {
  if (updateInProgress || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return;
  }
  const currentId = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : '';
  if (!currentId) return;

  try {
    if (reg) {
      await reg.update().catch(() => {});
    }
    const res = await globalThis.fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json()) as { version?: string };
    const latest = typeof data.version === 'string' ? data.version.trim() : '';
    if (latest && latest !== currentId) {
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      await safeReloadForUpdate();
    }
  } catch {
    // Ignore transient network failures — never disrupt the running app
  }
}

// Recover cleanly if a stale HTML page ever requests a deleted Vite chunk after a deploy
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  void safeReloadForUpdate();
});

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    void safeReloadForUpdate();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        // Auto-check immediately, on resume, when back online, and every 5 minutes
        void checkLiveVersionAndAutoUpdate(reg);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            void checkLiveVersionAndAutoUpdate(reg);
          }
        });
        window.addEventListener('online', () => {
          void checkLiveVersionAndAutoUpdate(reg);
        });
        window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            void checkLiveVersionAndAutoUpdate(reg);
          }
        }, AUTO_CHECK_INTERVAL_MS);
      })
      .catch(() => {
        // Service worker registration failed; app still works online.
      });
  });
}

render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
  document.getElementById('app')!
);
