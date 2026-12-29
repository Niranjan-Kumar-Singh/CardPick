import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkForAppUpdate } from './appUpdate';
import { downloadTextFile } from './download';

describe('App update checker & cross-platform file download', () => {
  const prevNav = globalThis.navigator;
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true });
    (globalThis as unknown as { window?: unknown }).window = prevWindow;
    vi.restoreAllMocks();
  });

  it('reports up_to_date when remote version matches current build', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
    });
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ version: '202612292330' }), { status: 200 })
    ) as unknown as typeof fetch;

    const res = await checkForAppUpdate({
      fetchImpl: fetchMock,
      currentVersion: '202612292330',
    });
    expect(res.status).toBe('up_to_date');
  });

  it('reports update_available when remote version differs from current build', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
    });
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ version: '202612292359' }), { status: 200 })
    ) as unknown as typeof fetch;

    const res = await checkForAppUpdate({
      fetchImpl: fetchMock,
      currentVersion: '202612292330',
    });
    expect(res.status).toBe('update_available');
    expect(res.latestVersion).toBe('202612292359');
  });

  it('reports offline cleanly when navigator.onLine is false', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
    });
    const res = await checkForAppUpdate({ currentVersion: '202612292330' });
    expect(res.status).toBe('offline');
  });

  it('uses CardPickNative.saveFile inside Android APK WebView and reports path or error', () => {
    const saveFile = vi.fn(() => 'OK:Downloads/CardPick/cardpick-backup.json');
    (globalThis as unknown as { window: unknown }).window = {
      CardPickNative: { saveFile },
    };
    const ok = downloadTextFile('cardpick-backup.json', 'application/json', '{}');
    expect(ok).toEqual({ ok: true, location: 'Downloads/CardPick/cardpick-backup.json' });
    expect(saveFile).toHaveBeenCalledWith('cardpick-backup.json', 'application/json', '{}');

    saveFile.mockReturnValueOnce('ERR:Storage unavailable.');
    const fail = downloadTextFile('cardpick-backup.json', 'application/json', '{}');
    expect(fail.ok).toBe(false);
    expect(fail.error).toContain('Storage unavailable');
  });
});
