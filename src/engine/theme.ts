import type { CardDef } from './types';

/** Card accent colours specified in the design system (Section 2). */
export const CARD_ACCENTS: Record<string, string> = {
  axis: '#FF5FA2',
  millennia: '#FF7A45',
  power: '#3DF2A6',
  goldx: '#C6F432',
  goldx_upi: '#6BFF8A',
};

export function getCardAccent(card: Pick<CardDef, 'id' | 'theme'>): string {
  return CARD_ACCENTS[card.id] ?? card.theme.accent;
}

/** Blend two #rrggbb hex colors in linear sRGB proportions (0..1). */
export function mixHex(baseHex: string, tintHex: string, weight: number): string {
  const parse = (hex: string): [number, number, number] | null => {
    const clean = hex.replace('#', '').trim();
    if (clean.length !== 6) return null;
    const n = Number.parseInt(clean, 16);
    if (Number.isNaN(n)) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const a = parse(baseHex);
  const b = parse(tintHex);
  if (!a || !b) return baseHex;
  const w = Math.max(0, Math.min(1, weight));
  const ch = [0, 1, 2].map((i) => Math.round(a[i] * (1 - w) + b[i] * w));
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Light haptic tick on supported mobile browsers. */
export function triggerHaptic(ms = 8): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore when blocked or unsupported.
  }
}
