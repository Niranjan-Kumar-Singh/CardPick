import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearDiagnosticErrors,
  getDiagnosticErrors,
} from './diagnostics';
import {
  DriveAuthError,
  DriveUnavailableError,
  GoogleDriveClient,
  mapSyncErrorMessage,
} from './driveClient';
import {
  clearInMemoryAuthSession,
  DRIVE_APPDATA_SCOPE,
  getInMemoryAuthSession,
  GOOGLE_AUTH_MESSAGES,
  GOOGLE_SCOPES,
  GoogleAuthError,
  hasNativeRefreshToken,
  hasRequiredDriveScope,
  isEmbeddedWebView,
  refreshNativeGoogleToken,
  requestGoogleAccessToken,
  revokeGoogleToken,
  type GoogleAccountsOauth2,
  type GoogleTokenResponse,
} from './googleAuth';

function installMockBrowser(oauth2: GoogleAccountsOauth2, origin = 'http://localhost:5173') {
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  const prevDocument = (globalThis as unknown as { document?: unknown }).document;
  const prevNav = (globalThis as unknown as { navigator?: unknown }).navigator;
  (globalThis as unknown as { window: unknown }).window = {
    location: { origin },
    google: { accounts: { oauth2 } },
    localStorage: {
      store: new Map<string, string>(),
      getItem(k: string) {
        return this.store.get(k) ?? null;
      },
      setItem(k: string, v: string) {
        this.store.set(k, v);
      },
      removeItem(k: string) {
        this.store.delete(k);
      },
    },
  };
  (globalThis as unknown as { document: unknown }).document = {
    querySelector: () => null,
    head: { appendChild: () => {} },
    createElement: () => ({}),
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: true },
    configurable: true,
  });
  return () => {
    (globalThis as unknown as { window?: unknown }).window = prevWindow;
    (globalThis as unknown as { document?: unknown }).document = prevDocument;
    Object.defineProperty(globalThis, 'navigator', {
      value: prevNav,
      configurable: true,
    });
  };
}

function makeOauthMock(
  handler: (
    callback: (resp: GoogleTokenResponse) => void,
    errorCallback?: (err: { type?: string; message?: string }) => void
  ) => void,
  hasGrantedAllScopes?: GoogleAccountsOauth2['hasGrantedAllScopes']
): GoogleAccountsOauth2 {
  return {
    initTokenClient: (cfg) => ({
      requestAccessToken: () => handler(cfg.callback, cfg.error_callback),
    }),
    hasGrantedAllScopes,
    revoke: (_token, done) => done?.(),
  };
}

describe('Part C: Google Sign-In Robustness & Friendly Errors', () => {
  afterEach(() => {
    clearInMemoryAuthSession();
    clearDiagnosticErrors();
    vi.restoreAllMocks();
  });

  it('stores token in memory only when all required scopes including drive.appdata are granted', async () => {
    const restore = installMockBrowser(
      makeOauthMock((cb) =>
        cb({ access_token: 'tok_ok_123', expires_in: 3600, scope: GOOGLE_SCOPES })
      )
    );
    try {
      const session = await requestGoogleAccessToken({ silent: false, clientId: 'test-client' });
      expect(session.accessToken).toBe('tok_ok_123');
      expect(getInMemoryAuthSession()?.accessToken).toBe('tok_ok_123');
      expect(hasRequiredDriveScope({ scope: `openid email ${DRIVE_APPDATA_SCOPE}` })).toBe(true);
    } finally {
      restore();
    }
  });

  it('discards token and shows C1 message when drive.appdata scope is missing (resp.scope & hasGrantedAllScopes)', async () => {
    const restore1 = installMockBrowser(
      makeOauthMock((cb) => cb({ access_token: 'tok_partial', scope: 'openid email' }))
    );
    try {
      await expect(
        requestGoogleAccessToken({ silent: false, clientId: 'test-client' })
      ).rejects.toMatchObject({
        code: 'INSUFFICIENT_SCOPE',
        message: GOOGLE_AUTH_MESSAGES.missingDriveScope,
      });
      expect(getInMemoryAuthSession()).toBeNull();
    } finally {
      restore1();
    }

    const restore2 = installMockBrowser(
      makeOauthMock(
        (cb) => cb({ access_token: 'tok_partial2', scope: GOOGLE_SCOPES }),
        () => false
      )
    );
    try {
      await expect(
        requestGoogleAccessToken({ silent: false, clientId: 'test-client' })
      ).rejects.toMatchObject({
        code: 'INSUFFICIENT_SCOPE',
        message: GOOGLE_AUTH_MESSAGES.missingDriveScope,
      });
      expect(getInMemoryAuthSession()).toBeNull();
    } finally {
      restore2();
    }
  });

  it('maps access_denied, popup closed, and popup blocked to friendly messages without storing a token', async () => {
    const restoreDenied = installMockBrowser(
      makeOauthMock((cb) => cb({ error: 'access_denied' }))
    );
    try {
      await expect(
        requestGoogleAccessToken({ silent: false, clientId: 'test-client' })
      ).rejects.toMatchObject({
        code: 'ACCESS_DENIED',
        message: GOOGLE_AUTH_MESSAGES.accessDenied,
      });
      expect(getInMemoryAuthSession()).toBeNull();
    } finally {
      restoreDenied();
    }

    const restoreClosed = installMockBrowser(
      makeOauthMock((_cb, errCb) => errCb?.({ type: 'popup_closed' }))
    );
    try {
      await expect(
        requestGoogleAccessToken({ silent: false, clientId: 'test-client' })
      ).rejects.toMatchObject({
        code: 'POPUP_CLOSED',
        message: GOOGLE_AUTH_MESSAGES.popupClosed,
      });
      expect(getInMemoryAuthSession()).toBeNull();
    } finally {
      restoreClosed();
    }

    const restoreBlocked = installMockBrowser(
      makeOauthMock((_cb, errCb) => errCb?.({ type: 'popup_failed_to_open' }))
    );
    try {
      await expect(
        requestGoogleAccessToken({ silent: false, clientId: 'test-client' })
      ).rejects.toMatchObject({
        code: 'POPUP_BLOCKED',
        message: GOOGLE_AUTH_MESSAGES.popupBlocked,
      });
      expect(getInMemoryAuthSession()).toBeNull();
    } finally {
      restoreBlocked();
    }
  });

  it('distinguishes Drive 401 expired token, 403 insufficient scope, and 403 unavailable/quota', async () => {
    const restore = installMockBrowser(
      makeOauthMock((cb) => cb({ access_token: 'tok', scope: GOOGLE_SCOPES }))
    );
    try {
      const client = new GoogleDriveClient(async () => 'tok');

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('{}', { status: 401 }))
      );
      await expect(client.findBackupFile()).rejects.toMatchObject({
        name: 'DriveAuthError',
        code: 'TOKEN_EXPIRED',
        message: GOOGLE_AUTH_MESSAGES.tokenExpired,
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({ error: { errors: [{ reason: 'insufficientPermissions' }] } }),
              { status: 403 }
            )
        )
      );
      await expect(client.findBackupFile()).rejects.toMatchObject({
        name: 'DriveAuthError',
        code: 'INSUFFICIENT_SCOPE',
        message: GOOGLE_AUTH_MESSAGES.missingDriveScope,
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({ error: { errors: [{ reason: 'accessNotConfigured' }] } }),
              { status: 403 }
            )
        )
      );
      await expect(client.findBackupFile()).rejects.toBeInstanceOf(DriveUnavailableError);
      expect(getDiagnosticErrors().length).toBeGreaterThanOrEqual(2);
      expect(getDiagnosticErrors()[0].code).toBe('DRIVE_403_UNAVAILABLE');

      expect(mapSyncErrorMessage(new DriveAuthError(GOOGLE_AUTH_MESSAGES.tokenExpired, 'TOKEN_EXPIRED')).message).toBe(
        GOOGLE_AUTH_MESSAGES.tokenExpired
      );
      expect(mapSyncErrorMessage(new GoogleAuthError('UNKNOWN', GOOGLE_AUTH_MESSAGES.unknown)).message).toBe(
        GOOGLE_AUTH_MESSAGES.unknown
      );
      expect(mapSyncErrorMessage(new Error('raw internal stack')).message).toBe(
        GOOGLE_AUTH_MESSAGES.unknown
      );
    } finally {
      restore();
    }
  });

  it('detects Android WebView and fails fast instead of hanging on Google Sign-In', async () => {
    const restore = installMockBrowser(
      makeOauthMock(() => {
        // Deliberately never calls callback to simulate blocked popup in Android WebView
      }),
      'https://personalcardpick.vercel.app'
    );
    (globalThis as unknown as { window: { CardPickNative?: { isAvailable: () => boolean } } }).window.CardPickNative = {
      isAvailable: () => true,
    };
    try {
      expect(isEmbeddedWebView()).toBe(true);
      await expect(
        requestGoogleAccessToken({ silent: false, clientId: 'test-client' })
      ).rejects.toMatchObject({
        code: 'DISALLOWED_ORIGIN',
        message: 'Update CardPick.apk to v1.3.3 to enable direct Google Sign-In inside the app.',
      });
    } finally {
      restore();
    }
  });

  it('silently refreshes access token via native Android bridge and wipes refresh token on sign-out', async () => {
    const clearSpy = vi.fn();
    let hasRefresh = true;
    const restore = installMockBrowser(
      makeOauthMock(() => {}),
      'https://personalcardpick.vercel.app'
    );
    const w = (globalThis as unknown as {
      window: {
        CardPickNative?: Record<string, unknown>;
        __onCardPickNativeAuth?: (json: string) => void;
      };
    }).window;
    w.CardPickNative = {
      isAvailable: () => true,
      supportsNativeGoogleAuth: () => true,
      getAndroidGoogleClientId: () => 'android-client-id.apps.googleusercontent.com',
      startNativeGoogleSignIn: () => 'OK',
      hasNativeRefreshToken: () => hasRefresh,
      refreshNativeGoogleToken: () => {
        setTimeout(() => {
          w.__onCardPickNativeAuth?.(
            JSON.stringify({
              access_token: 'fresh_tok_456',
              expires_in: 3600,
              scope: GOOGLE_SCOPES,
            })
          );
        }, 5);
        return 'OK';
      },
      clearNativeGoogleSession: () => {
        hasRefresh = false;
        clearSpy();
      },
    };
    try {
      expect(hasNativeRefreshToken()).toBe(true);
      const session = await refreshNativeGoogleToken();
      expect(session.accessToken).toBe('fresh_tok_456');
      expect(getInMemoryAuthSession()?.accessToken).toBe('fresh_tok_456');
      await revokeGoogleToken(session.accessToken);
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(hasNativeRefreshToken()).toBe(false);
    } finally {
      restore();
    }
  });
});
