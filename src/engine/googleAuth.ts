export const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const GOOGLE_SCOPES = `openid email ${DRIVE_APPDATA_SCOPE}`;
export const GSI_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

export const REGISTERED_GOOGLE_ORIGINS = [
  'https://personalcardpick.vercel.app',
  'http://localhost',
  'http://localhost:5173',
] as const;

export const GOOGLE_AUTH_MESSAGES = {
  missingDriveScope:
    'CardPick needs the Google Drive permission to back up your data. Tap Sign in again and keep the Drive box ticked.',
  accessDenied:
    "This Google account hasn't been added as a tester yet. Ask the owner to add your email.",
  popupClosed: 'The Google window was closed. Tap Sign in to try again.',
  popupBlocked: 'Allow pop-ups for this site, then try again.',
  offline: "You're offline. Your data is safe on this phone and will sync later.",
  tokenExpired: 'Tap to reconnect.',
  driveUnavailable: 'Sync is temporarily unavailable. Try again later.',
  disallowedOrigin: 'Sign-in is not available on this address',
  embeddedWebView:
    'Google blocks sign-in inside the Android app window. Open CardPick in Chrome to use Google Drive sync, or use Export/Import backup file below.',
  notConfigured: 'Google sign-in is not set up on this build yet.',
  unknown:
    'Something went wrong. Your data is safe. Tap Copy diagnostics in Settings and send it to the owner.',
} as const;

export type GoogleAuthErrorCode =
  | 'ACCESS_DENIED'
  | 'POPUP_CLOSED'
  | 'POPUP_BLOCKED'
  | 'OFFLINE'
  | 'TOKEN_EXPIRED'
  | 'INSUFFICIENT_SCOPE'
  | 'DRIVE_UNAVAILABLE'
  | 'NOT_CONFIGURED'
  | 'DISALLOWED_ORIGIN'
  | 'UNKNOWN';

export class GoogleAuthError extends Error {
  public readonly code: GoogleAuthErrorCode;

  constructor(code: GoogleAuthErrorCode, message: string) {
    super(message);
    this.name = 'GoogleAuthError';
    this.code = code;
  }
}

export function isEmbeddedWebView(): boolean {
  if (typeof window === 'undefined') return false;
  const nativeBridge = (
    window as unknown as { CardPickNative?: { isAvailable?: () => boolean } }
  ).CardPickNative;
  if (nativeBridge?.isAvailable?.()) return true;
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/;\s*wv\)/i.test(ua)) return true;
  if (/Android/i.test(ua) && /Version\/\d+\.\d+/i.test(ua) && /Chrome\/\d+/i.test(ua)) return true;
  return false;
}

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

export function isGoogleTestingMode(): boolean {
  try {
    return String(import.meta.env.VITE_GOOGLE_TESTING_MODE ?? '').trim().toLowerCase() === 'true';
  } catch {
    return false;
  }
}

export interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

export interface GoogleAccountsOauth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (resp: GoogleTokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }) => GoogleTokenClient;
  hasGrantedAllScopes?: (
    resp: GoogleTokenResponse,
    firstScope: string,
    ...rest: string[]
  ) => boolean;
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
  scope?: string;
  email?: string;
}

let inMemorySession: MemoryAuthSession | null = null;
let gsiLoadPromise: Promise<void> | null = null;

export function getInMemoryAuthSession(nowMs: number = Date.now()): MemoryAuthSession | null {
  if (!inMemorySession) return null;
  if (inMemorySession.expiresAt <= nowMs + 15_000) return null;
  return inMemorySession;
}

/**
 * Only auto-sync in the background (app open, resume, online, debounced edit)
 * when a valid in-memory access token already exists. Never open a surprise
 * Google sign-in popup automatically.
 */
export function shouldAutoAttemptSync(input: {
  syncEnabled: boolean;
  isOnline: boolean;
  hasInMemoryToken: boolean;
  isRegisteredOrigin: boolean;
  hasClientId: boolean;
}): boolean {
  return (
    input.syncEnabled &&
    input.isOnline &&
    input.hasInMemoryToken &&
    input.isRegisteredOrigin &&
    input.hasClientId
  );
}

export function setInMemoryAuthSession(session: MemoryAuthSession | null): void {
  inMemorySession = session;
}

export function clearInMemoryAuthSession(): void {
  inMemorySession = null;
}

/** Strictly verify that Google actually granted drive.appdata scope. */
export function hasRequiredDriveScope(
  resp: GoogleTokenResponse,
  oauth2?: Pick<GoogleAccountsOauth2, 'hasGrantedAllScopes'>
): boolean {
  if (oauth2?.hasGrantedAllScopes) {
    return Boolean(oauth2.hasGrantedAllScopes(resp, DRIVE_APPDATA_SCOPE));
  }
  if (typeof resp.scope === 'string') {
    return resp.scope.trim().split(/\s+/).includes(DRIVE_APPDATA_SCOPE);
  }
  return false;
}

function mapTokenCallbackError(resp: GoogleTokenResponse): GoogleAuthError {
  const errCode = String(resp.error ?? '').toLowerCase();
  const desc = String(resp.error_description ?? '').trim();
  const descLower = desc.toLowerCase();
  if (errCode === 'access_denied' || descLower.includes('access_denied')) {
    return new GoogleAuthError('ACCESS_DENIED', GOOGLE_AUTH_MESSAGES.accessDenied);
  }
  if (errCode === 'interaction_required' || errCode === 'login_required' || errCode === 'invalid_grant') {
    return new GoogleAuthError('TOKEN_EXPIRED', GOOGLE_AUTH_MESSAGES.tokenExpired);
  }
  if (errCode === 'popup_closed_by_user' || errCode === 'popup_closed') {
    return new GoogleAuthError('POPUP_CLOSED', GOOGLE_AUTH_MESSAGES.popupClosed);
  }
  if (desc) {
    return new GoogleAuthError('UNKNOWN', `Google sign-in error (${errCode || 'failed'}): ${desc.slice(0, 140)}`);
  }
  if (errCode && errCode !== 'unknown') {
    return new GoogleAuthError('UNKNOWN', `Google sign-in error: ${errCode}`);
  }
  return new GoogleAuthError('UNKNOWN', GOOGLE_AUTH_MESSAGES.unknown);
}

function mapPopupErrorCallback(err?: { type?: string; message?: string }): GoogleAuthError {
  const t = String(err?.type ?? '').toLowerCase();
  const m = String(err?.message ?? '').toLowerCase();
  if (t.includes('popup_closed') || m.includes('popup closed') || m.includes('window closed')) {
    return new GoogleAuthError('POPUP_CLOSED', GOOGLE_AUTH_MESSAGES.popupClosed);
  }
  if (
    t.includes('popup_failed_to_open') ||
    m.includes('popup blocked') ||
    m.includes('failed to open')
  ) {
    return new GoogleAuthError('POPUP_BLOCKED', GOOGLE_AUTH_MESSAGES.popupBlocked);
  }
  return new GoogleAuthError('UNKNOWN', GOOGLE_AUTH_MESSAGES.unknown);
}

/** Lazy load Google Identity Services only on explicit user sign-in or active-sync silent refresh. */
export function loadGsiScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new GoogleAuthError('UNKNOWN', GOOGLE_AUTH_MESSAGES.unknown));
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
          reject(new GoogleAuthError('OFFLINE', GOOGLE_AUTH_MESSAGES.offline));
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
        reject(new GoogleAuthError('UNKNOWN', GOOGLE_AUTH_MESSAGES.unknown));
      }
    };
    script.onerror = () => {
      gsiLoadPromise = null;
      reject(new GoogleAuthError('OFFLINE', GOOGLE_AUTH_MESSAGES.offline));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

export function hasNativeGoogleAuthBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const nativeBridge = (
    window as unknown as {
      CardPickNative?: {
        isAvailable?: () => boolean;
        supportsNativeGoogleAuth?: () => boolean;
        startNativeGoogleSignIn?: (clientId: string) => string;
      };
    }
  ).CardPickNative;
  return Boolean(
    nativeBridge?.isAvailable?.() &&
      nativeBridge.supportsNativeGoogleAuth?.() &&
      typeof nativeBridge.startNativeGoogleSignIn === 'function'
  );
}

export const ANDROID_CLIENT_ID_STORAGE_KEY = 'cardpick.android-oauth-client-id.v1';

export function saveAndroidGoogleClientId(rawClientId: string): string {
  const clean = rawClientId.trim();
  if (typeof window !== 'undefined') {
    try {
      (
        window as unknown as {
          CardPickNative?: { setAndroidGoogleClientId?: (id: string) => void };
        }
      ).CardPickNative?.setAndroidGoogleClientId?.(clean);
    } catch {
      // Ignore bridge write errors
    }
    try {
      if (clean) {
        window.localStorage.setItem(ANDROID_CLIENT_ID_STORAGE_KEY, clean);
      } else {
        window.localStorage.removeItem(ANDROID_CLIENT_ID_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
  return clean;
}

export function getEffectiveAndroidGoogleClientId(): string {
  try {
    const fromNative =
      typeof window !== 'undefined'
        ? (
            window as unknown as {
              CardPickNative?: { getAndroidGoogleClientId?: () => string };
            }
          ).CardPickNative?.getAndroidGoogleClientId?.()?.trim() ?? ''
        : '';
    if (fromNative) return fromNative;
  } catch {
    // Ignore bridge read errors
  }
  try {
    const fromStorage =
      typeof window !== 'undefined'
        ? window.localStorage.getItem(ANDROID_CLIENT_ID_STORAGE_KEY)?.trim() ?? ''
        : '';
    if (fromStorage) return fromStorage;
  } catch {
    // Ignore storage read errors
  }
  try {
    return String(import.meta.env.VITE_GOOGLE_ANDROID_CLIENT_ID ?? '').trim();
  } catch {
    return '';
  }
}

export function hasNativeRefreshToken(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(
      (
        window as unknown as {
          CardPickNative?: { hasNativeRefreshToken?: () => boolean };
        }
      ).CardPickNative?.hasNativeRefreshToken?.()
    );
  } catch {
    return false;
  }
}

export function clearNativeGoogleSession(): void {
  if (typeof window === 'undefined') return;
  try {
    (
      window as unknown as {
        CardPickNative?: { clearNativeGoogleSession?: () => void };
      }
    ).CardPickNative?.clearNativeGoogleSession?.();
  } catch {
    // Ignore
  }
}

function awaitNativeAuthCallback(
  trigger: () => string,
  timeoutMs: number
): Promise<MemoryAuthSession> {
  return new Promise<MemoryAuthSession>((resolve, reject) => {
    let settled = false;
    const win = window as unknown as { __onCardPickNativeAuth?: (json: string) => void };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      delete win.__onCardPickNativeAuth;
      clearInMemoryAuthSession();
      reject(
        new GoogleAuthError('POPUP_CLOSED', 'Google sign-in timed out. Tap Sign in to try again.')
      );
    }, timeoutMs);
    win.__onCardPickNativeAuth = (rawJson: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      delete win.__onCardPickNativeAuth;
      try {
        const resp = JSON.parse(rawJson) as GoogleTokenResponse;
        if (resp.error || !resp.access_token) {
          clearInMemoryAuthSession();
          reject(
            resp.error === 'invalid_grant'
              ? new GoogleAuthError('TOKEN_EXPIRED', GOOGLE_AUTH_MESSAGES.tokenExpired)
              : mapTokenCallbackError(resp)
          );
          return;
        }
        if (!hasRequiredDriveScope(resp)) {
          clearInMemoryAuthSession();
          reject(
            new GoogleAuthError('INSUFFICIENT_SCOPE', GOOGLE_AUTH_MESSAGES.missingDriveScope)
          );
          return;
        }
        const expiresInSec = typeof resp.expires_in === 'number' ? resp.expires_in : 3500;
        const session: MemoryAuthSession = {
          accessToken: resp.access_token,
          expiresAt: Date.now() + expiresInSec * 1000,
          scope: resp.scope,
        };
        inMemorySession = session;
        resolve(session);
      } catch {
        clearInMemoryAuthSession();
        reject(new GoogleAuthError('UNKNOWN', GOOGLE_AUTH_MESSAGES.unknown));
      }
    };
    const startRes = trigger();
    if (startRes !== 'OK') {
      settled = true;
      clearTimeout(timer);
      delete win.__onCardPickNativeAuth;
      reject(
        new GoogleAuthError(
          startRes === 'ERR:no_refresh_token' ? 'TOKEN_EXPIRED' : 'UNKNOWN',
          startRes.startsWith('ERR:') ? startRes.slice(4) : GOOGLE_AUTH_MESSAGES.unknown
        )
      );
    }
  });
}

export function refreshNativeGoogleToken(): Promise<MemoryAuthSession> {
  if (!hasNativeGoogleAuthBridge() || !hasNativeRefreshToken()) {
    return Promise.reject(
      new GoogleAuthError('TOKEN_EXPIRED', GOOGLE_AUTH_MESSAGES.tokenExpired)
    );
  }
  const bridge = (
    window as unknown as {
      CardPickNative: { refreshNativeGoogleToken: () => string };
    }
  ).CardPickNative;
  return awaitNativeAuthCallback(() => bridge.refreshNativeGoogleToken(), 20_000);
}

export function canUseGoogleSignInInCurrentEnv(): boolean {
  if (!isRegisteredGoogleOrigin()) return false;
  if (isEmbeddedWebView()) {
    return hasNativeGoogleAuthBridge();
  }
  return true;
}

export async function requestGoogleAccessToken(options: {
  silent: boolean;
  clientId?: string;
}): Promise<MemoryAuthSession> {
  if (!isRegisteredGoogleOrigin()) {
    throw new GoogleAuthError('DISALLOWED_ORIGIN', GOOGLE_AUTH_MESSAGES.disallowedOrigin);
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new GoogleAuthError('OFFLINE', GOOGLE_AUTH_MESSAGES.offline);
  }

  // Native Android PKCE Google Sign-In path (opens system Chrome, avoiding WebView disallowed_useragent)
  if (isEmbeddedWebView()) {
    if (!hasNativeGoogleAuthBridge()) {
      throw new GoogleAuthError(
        'DISALLOWED_ORIGIN',
        'Update CardPick.apk to v1.3.3 to enable direct Google Sign-In inside the app.'
      );
    }
    const androidClientId = (options.clientId ?? getEffectiveAndroidGoogleClientId()).trim();
    if (!androidClientId) {
      throw new GoogleAuthError(
        'NOT_CONFIGURED',
        'Paste your Android OAuth Client ID in Settings and tap Save first.'
      );
    }
    if (options.silent) {
      if (hasNativeRefreshToken()) {
        return refreshNativeGoogleToken();
      }
      throw new GoogleAuthError('TOKEN_EXPIRED', GOOGLE_AUTH_MESSAGES.tokenExpired);
    }
    const bridge = (
      window as unknown as {
        CardPickNative: { startNativeGoogleSignIn: (id: string) => string };
      }
    ).CardPickNative;
    return awaitNativeAuthCallback(() => bridge.startNativeGoogleSignIn(androidClientId), 120_000);
  }

  const clientId = (options.clientId ?? getGoogleClientId()).trim();
  if (!clientId) {
    throw new GoogleAuthError('NOT_CONFIGURED', GOOGLE_AUTH_MESSAGES.notConfigured);
  }

  await loadGsiScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new GoogleAuthError('UNKNOWN', GOOGLE_AUTH_MESSAGES.unknown);
  }

  return new Promise<MemoryAuthSession>((resolve, reject) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      clearInMemoryAuthSession();
      reject(
        new GoogleAuthError(
          'POPUP_BLOCKED',
          'Google sign-in timed out. Allow pop-ups or open CardPick in Chrome and try again.'
        )
      );
    }, 60_000);
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      fn();
    };
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_SCOPES,
      callback: (resp) => {
        finish(() => {
          if (resp.error || !resp.access_token) {
            clearInMemoryAuthSession();
            reject(mapTokenCallbackError(resp));
            return;
          }
          if (!hasRequiredDriveScope(resp, oauth2)) {
            clearInMemoryAuthSession();
            reject(
              new GoogleAuthError('INSUFFICIENT_SCOPE', GOOGLE_AUTH_MESSAGES.missingDriveScope)
            );
            return;
          }
          const expiresInSec = typeof resp.expires_in === 'number' ? resp.expires_in : 3500;
          const session: MemoryAuthSession = {
            accessToken: resp.access_token,
            expiresAt: Date.now() + expiresInSec * 1000,
            scope: resp.scope,
          };
          inMemorySession = session;
          resolve(session);
        });
      },
      error_callback: (err) => {
        finish(() => {
          clearInMemoryAuthSession();
          reject(mapPopupErrorCallback(err));
        });
      },
    });

    try {
      client.requestAccessToken({
        prompt: options.silent ? '' : 'select_account',
      });
    } catch {
      finish(() => {
        clearInMemoryAuthSession();
        reject(new GoogleAuthError('POPUP_BLOCKED', GOOGLE_AUTH_MESSAGES.popupBlocked));
      });
    }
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
  clearNativeGoogleSession();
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
