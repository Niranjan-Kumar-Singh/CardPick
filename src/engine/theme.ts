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
