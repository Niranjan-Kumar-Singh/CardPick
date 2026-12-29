/**
 * Cross-platform text file download helper.
 * Uses Android Companion native saveFile() when running inside the APK WebView
 * (where blob: <a download> silently fails), and delayed-revoke blob URLs on web.
 */
export function downloadTextFile(
  filename: string,
  mimeType: string,
  content: string
): { ok: boolean; location: string; error?: string } {
  const nativeBridge =
    typeof window !== 'undefined'
      ? (
          window as unknown as {
            CardPickNative?: {
              saveFile?: (name: string, mime: string, body: string) => string;
            };
          }
        ).CardPickNative
      : undefined;

  if (nativeBridge?.saveFile) {
    try {
      const result = String(nativeBridge.saveFile(filename, mimeType, content) ?? '');
      if (result.startsWith('OK:')) {
        return { ok: true, location: result.slice(3) || `Downloads/${filename}` };
      }
      return {
        ok: false,
        location: '',
        error: result.startsWith('ERR:') ? result.slice(4) : 'Could not save file on this phone.',
      };
    } catch {
      return { ok: false, location: '', error: 'Could not save file on this phone.' };
    }
  }

  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors
      }
    }, 1500);
    return { ok: true, location: filename };
  } catch {
    return { ok: false, location: '', error: 'Could not start download in this browser.' };
  }
}
