export const GOOGLE_SCOPES = 'openid email https://www.googleapis.com/auth/drive.appdata';
export const GSI_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

export const REGISTERED_GOOGLE_ORIGINS = [
  'https://personalcardpick.vercel.app',
  'http://localhost',
  'http://localhost:5173',
] as const;

export function isRegisteredGoogleOrigin(origin?: string): boolean {
  const target =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return (REGISTERED_GOOGLE_ORIGINS as readonly string[]).includes(target);
}

export function getGoogleClientId(): string {
  try {
    return String(import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();
  } catch {
    return '';
  }
}

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleAccountsOauth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (resp: GoogleTokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }) => GoogleTokenClient;
  revoke: (token: string, done?: () => void) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleAccountsOauth2;
      };
    };
  }
}

export interface MemoryAuthSession {
  accessToken: string;
  expiresAt: number;
  email?: string;
}

let inMemorySession: MemoryAuthSession | null = null;
let gsiLoadPromise: Promise<void> | null = null;

export function getInMemoryAuthSession(nowMs: number = Date.now()): MemoryAuthSession | null {
  if (!inMemorySession) return null;
  if (inMemorySession.expiresAt <= nowMs + 15_000) return null;
  return inMemorySession;
}

export function setInMemoryAuthSession(session: MemoryAuthSession | null): void {
  inMemorySession = session;
}

export function clearInMemoryAuthSession(): void {
  inMemorySession = null;
}

/** Lazy load Google Identity Services only on explicit user sign-in or active-sync silent refresh. */
export function loadGsiScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Browser environment unavailable.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gsiLoadPromise) return gsiLoadPromise;

  gsiLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GSI_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gsiLoadPromise = null;
          reject(new Error('Google Sign-In script could not be loaded.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.oauth2) {
        resolve();
      } else {
        gsiLoadPromise = null;
        reject(new Error('Google Identity Services did not initialize.'));
      }
    };
    script.onerror = () => {
      gsiLoadPromise = null;
      reject(new Error('Google Sign-In could not load offline or is blocked.'));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

export async function requestGoogleAccessToken(options: {
  silent: boolean;
  clientId?: string;
}): Promise<MemoryAuthSession> {
  const clientId = (options.clientId ?? getGoogleClientId()).trim();
  if (!clientId) {
    throw new Error('Google client ID is not configured.');
  }
  if (!isRegisteredGoogleOrigin()) {
    throw new Error('Sign-in is not available on this address');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Offline');
  }

  await loadGsiScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Sign-In unavailable.');
  }

  return new Promise<MemoryAuthSession>((resolve, reject) => {
    let settled = false;
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_SCOPES,
      callback: (resp) => {
        if (settled) return;
        settled = true;
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Sign-in cancelled'));
          return;
        }
        const expiresInSec = typeof resp.expires_in === 'number' ? resp.expires_in : 3500;
        const session: MemoryAuthSession = {
          accessToken: resp.access_token,
          expiresAt: Date.now() + expiresInSec * 1000,
        };
        inMemorySession = session;
        resolve(session);
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;
        reject(new Error(err?.message || err?.type || 'Sign-in popup did not complete'));
      },
    });

    client.requestAccessToken({
      prompt: options.silent ? '' : 'select_account',
    });
  });
}

export async function fetchGoogleUserEmail(accessToken: string): Promise<string | undefined> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { email?: string };
    return typeof data.email === 'string' && data.email.trim() ? data.email.trim() : undefined;
  } catch {
    return undefined;
  }
}

export async function revokeGoogleToken(token?: string): Promise<void> {
  const target = token ?? inMemorySession?.accessToken;
  clearInMemoryAuthSession();
  if (!target || typeof window === 'undefined') return;
  try {
    const oauth2 = window.google?.accounts?.oauth2;
    if (oauth2?.revoke) {
      await new Promise<void>((resolve) => {
        oauth2.revoke(target, () => resolve());
      });
    }
  } catch {
    // Ignore revoke errors offline
  }
}
