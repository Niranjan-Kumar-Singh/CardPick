import type { CapUsageMap, CardResetDays } from '../engine/caps';
import type { Channel } from '../engine/types';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface SavedDestination {
  label: string;
  categoryId: string;
  merchantName?: string;
  defaultChannel: Channel;
}

export interface PersistedState {
  version: 1;
  enabledCards: Record<string, boolean>;
  capUsage: CapUsageMap;
  resetDays: CardResetDays;
  channelByMerchant: Record<string, Channel>;
  recents: SavedDestination[];
  pins: SavedDestination[];
  customAliases: Record<string, string>;
  unmatchedSearches: string[];
  theme: ThemeMode;
  installHintDismissed: boolean;
}

const STORAGE_KEY = 'cardpick.state.v1';

export function getDefaultState(cardIds: string[]): PersistedState {
  const enabledCards: Record<string, boolean> = {};
  const resetDays: CardResetDays = {};
  for (const id of cardIds) {
    enabledCards[id] = true;
    resetDays[id] = 1;
  }
  return {
    version: 1,
    enabledCards,
    capUsage: {},
    resetDays,
    channelByMerchant: {},
    recents: [],
    pins: [],
    customAliases: {},
    unmatchedSearches: [],
    theme: 'system',
    installHintDismissed: false,
  };
}

export function loadState(cardIds: string[]): PersistedState {
  const fallback = getDefaultState(cardIds);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (parsed.version !== 1) return fallback;

    return {
      version: 1,
      enabledCards: { ...fallback.enabledCards, ...(parsed.enabledCards ?? {}) },
      capUsage: parsed.capUsage ?? {},
      resetDays: { ...fallback.resetDays, ...(parsed.resetDays ?? {}) },
      channelByMerchant:
        parsed.channelByMerchant && typeof parsed.channelByMerchant === 'object'
          ? parsed.channelByMerchant
          : {},
      recents: Array.isArray(parsed.recents) ? parsed.recents.slice(0, 8) : [],
      pins: Array.isArray(parsed.pins) ? parsed.pins : [],
      customAliases:
        parsed.customAliases && typeof parsed.customAliases === 'object'
          ? (parsed.customAliases as Record<string, string>)
          : {},
      unmatchedSearches: Array.isArray(parsed.unmatchedSearches)
        ? parsed.unmatchedSearches.filter((s): s is string => typeof s === 'string').slice(0, 50)
        : [],
      theme:
        parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
          ? parsed.theme
          : 'system',
      installHintDismissed: Boolean(parsed.installHintDismissed),
    };
  } catch {
    return fallback;
  }
}

export function saveState(state: PersistedState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Keep working if storage is unavailable or full.
  }
}
