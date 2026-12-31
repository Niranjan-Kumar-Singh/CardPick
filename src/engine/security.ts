export const CARDPICK_ALLOWED_SCHEME = 'https:';
export const CARDPICK_ALLOWED_HOST = 'personalcardpick.vercel.app';

/**
 * Exact-origin validator matching Android MainActivity.isAllowedOrigin().
 * Never uses endsWith() so spoofed domains (e.g. evil-personalcardpick.vercel.app)
 * or downgrade http:// URLs are always rejected.
 */
export function isAllowedCardPickUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const validPort = parsed.port === '' || parsed.port === '443';
    return (
      parsed.protocol.toLowerCase() === CARDPICK_ALLOWED_SCHEME &&
      parsed.hostname.toLowerCase() === CARDPICK_ALLOWED_HOST &&
      validPort
    );
  } catch {
    return false;
  }
}

export function shouldOpenExternally(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (isAllowedCardPickUrl(rawUrl)) return false;
  try {
    const proto = new URL(rawUrl.trim()).protocol.toLowerCase();
    return proto === 'https:' || proto === 'http:' || proto === 'mailto:';
  } catch {
    return false;
  }
}
