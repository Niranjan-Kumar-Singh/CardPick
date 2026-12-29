export interface UpdateCheckResult {
  status: 'up_to_date' | 'update_available' | 'offline' | 'error';
  currentVersion: string;
  latestVersion?: string;
  builtAt?: string;
  message: string;
}

export function getCurrentAppBuildId(): string {
  try {
    return typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : 'dev';
  } catch {
    return 'dev';
  }
}

export async function checkForAppUpdate(options?: {
  fetchImpl?: typeof fetch;
  currentVersion?: string;
}): Promise<UpdateCheckResult> {
  const currentVersion = options?.currentVersion ?? getCurrentAppBuildId();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'offline',
      currentVersion,
      message: "You're offline. Connect to the internet to check for updates.",
    };
  }

  try {
    const url = `/version.json?t=${Date.now()}`;
    const res = options?.fetchImpl
      ? await options.fetchImpl(url, { cache: 'no-store' })
      : await globalThis.fetch(url, { cache: 'no-store' });

    if (!res.ok) {
      return {
        status: 'error',
        currentVersion,
        message: 'Could not reach the update server. Try again in a moment.',
      };
    }

    const data = (await res.json()) as { version?: string; builtAt?: string };
    const latestVersion = typeof data.version === 'string' ? data.version.trim() : '';

    // Also ask the Service Worker to check in parallel
    let swHasWaiting = false;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update().catch(() => {});
          swHasWaiting = Boolean(reg.waiting || reg.installing);
        }
      } catch {
        // Ignore SW errors in browsers that restrict SW
      }
    }

    if (swHasWaiting || (latestVersion && currentVersion !== 'dev' && latestVersion !== currentVersion)) {
      return {
        status: 'update_available',
        currentVersion,
        latestVersion: latestVersion || currentVersion,
        builtAt: data.builtAt,
        message: 'A new version is ready. Tap Update now to refresh smoothly.',
      };
    }

    return {
      status: 'up_to_date',
      currentVersion,
      latestVersion: latestVersion || currentVersion,
      builtAt: data.builtAt,
      message: "You're on the latest version.",
    };
  } catch {
    return {
      status: 'error',
      currentVersion,
      message: 'Could not check for updates right now. Check your connection and try again.',
    };
  }
}

/**
 * Safely clears only app-shell caches (never localStorage or IndexedDB user data),
 * activates any waiting service worker, clears Android WebView HTTP cache if present,
 * and reloads cleanly to the latest deployed build.
 */
export async function applyAppUpdate(): Promise<void> {
  // Clear only CardPick HTTP caches — NEVER touch localStorage or IndexedDB
  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch {
      // Ignore cache API errors
    }
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      await reg?.update().catch(() => {});
    } catch {
      // Ignore
    }
  }

  const nativeBridge =
    typeof window !== 'undefined'
      ? (
          window as unknown as {
            CardPickNative?: { clearWebCache?: () => void };
          }
        ).CardPickNative
      : undefined;
  try {
    nativeBridge?.clearWebCache?.();
  } catch {
    // Ignore
  }

  if (typeof window !== 'undefined') {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('v', Date.now().toString(36));
    window.location.replace(nextUrl.toString());
  }
}
