import type { CapUsageMap, CardResetDays } from '../engine/caps';
import {
  getDefaultSuggestionsState,
  sanitizeSuggestionsState,
  type SuggestionsState,
} from '../engine/suggestions';
import type { Channel, CycleArchiveSummary, SyncSettingsMeta } from '../engine/types';
import {
  sanitizeAppLock,
  sanitizeCapUsageMap,
  sanitizeChannelMap,
  sanitizeCustomAliases,
  sanitizeCycleArchives,
  sanitizeEnabledCards,
  sanitizeResetDays,
  sanitizeSavedDestinationList,
  sanitizeStringArray,
} from '../engine/validate';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface SavedDestination {
  label: string;
  categoryId: string;
  merchantName?: string;
  defaultChannel: Channel;
}

export interface AppLockConfig {
  enabled: boolean;
  saltHex: string;
  hashHex: string;
  iterations: number;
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
  onboardingDone?: boolean;
  privacyMode?: boolean;
  lastBackupAt?: number;
  lastOpenedAt?: number;
  firstUsedAt?: number;
  hideGoogleTestingNotice?: boolean;
  lastSeenChangelogDate?: string;
  lastCardByMerchant?: Record<string, string>;
  setupChecklistDismissed?: boolean;
  homeCoachMarksDone?: boolean;
  dismissedTipKeys?: Record<string, number>;
  suggestions?: SuggestionsState;
  appLock?: AppLockConfig;
  sync?: SyncSettingsMeta;
  cycleArchives?: CycleArchiveSummary[];
  autoArchiveEndedCycles?: boolean;
  dismissedDuplicatePairs?: string[];
}

export function defaultDeviceId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return `dev_${globalThis.crypto.randomUUID().slice(0, 12)}`;
    }
  } catch {
    // Ignore
  }
  return `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeSyncMeta(raw: unknown): SyncSettingsMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const deviceId =
    typeof r.deviceId === 'string' && r.deviceId.trim().length > 0
      ? r.deviceId.trim()
      : defaultDeviceId();
  return {
    enabled: Boolean(r.enabled),
    email: typeof r.email === 'string' && r.email.trim().length > 0 ? r.email.trim() : undefined,
    lastSyncedAt:
      typeof r.lastSyncedAt === 'number' && Number.isFinite(r.lastSyncedAt)
        ? r.lastSyncedAt
        : undefined,
    hasUnsyncedChanges: Boolean(r.hasUnsyncedChanges),
    encrypted: Boolean(r.encrypted),
    remoteFileId:
      typeof r.remoteFileId === 'string' && r.remoteFileId.trim().length > 0
        ? r.remoteFileId.trim()
        : undefined,
    remoteModifiedTime:
      typeof r.remoteModifiedTime === 'string' && r.remoteModifiedTime.trim().length > 0
        ? r.remoteModifiedTime.trim()
        : undefined,
    deviceId,
  };
}

export const STORAGE_KEY = 'cardpick.state.v1';

export function hasLegacyOrExistingLocalState(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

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
    onboardingDone: false,
    privacyMode: false,
    suggestions: getDefaultSuggestionsState(),
  };
}

export function loadState(cardIds: string[]): PersistedState {
  const fallback = getDefaultState(cardIds);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return fallback;

    return {
      version: 1,
      enabledCards: sanitizeEnabledCards(parsed.enabledCards, fallback.enabledCards),
      capUsage: sanitizeCapUsageMap(parsed.capUsage),
      resetDays: sanitizeResetDays(parsed.resetDays, fallback.resetDays),
      channelByMerchant: sanitizeChannelMap(parsed.channelByMerchant),
      recents: sanitizeSavedDestinationList(parsed.recents, 8),
      pins: sanitizeSavedDestinationList(parsed.pins),
      customAliases: sanitizeCustomAliases(parsed.customAliases),
      unmatchedSearches: sanitizeStringArray(parsed.unmatchedSearches, 50),
      theme:
        parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
          ? parsed.theme
          : 'system',
      installHintDismissed: Boolean(parsed.installHintDismissed),
      onboardingDone: Boolean(parsed.onboardingDone),
      privacyMode: Boolean(parsed.privacyMode),
      lastBackupAt:
        typeof parsed.lastBackupAt === 'number' && Number.isFinite(parsed.lastBackupAt)
          ? parsed.lastBackupAt
          : undefined,
      lastOpenedAt:
        typeof parsed.lastOpenedAt === 'number' && Number.isFinite(parsed.lastOpenedAt)
          ? parsed.lastOpenedAt
          : undefined,
      firstUsedAt:
        typeof parsed.firstUsedAt === 'number' && Number.isFinite(parsed.firstUsedAt)
          ? parsed.firstUsedAt
          : undefined,
      hideGoogleTestingNotice: Boolean(parsed.hideGoogleTestingNotice),
      lastSeenChangelogDate:
        typeof parsed.lastSeenChangelogDate === 'string' && parsed.lastSeenChangelogDate.trim()
          ? parsed.lastSeenChangelogDate.trim()
          : undefined,
      lastCardByMerchant:
        parsed.lastCardByMerchant && typeof parsed.lastCardByMerchant === 'object'
          ? Object.fromEntries(
              Object.entries(parsed.lastCardByMerchant as Record<string, unknown>).filter(
                (entry): entry is [string, string] =>
                  typeof entry[0] === 'string' && typeof entry[1] === 'string' && entry[1].length > 0
              )
            )
          : {},
      setupChecklistDismissed: Boolean(parsed.setupChecklistDismissed),
      homeCoachMarksDone: Boolean(parsed.homeCoachMarksDone),
      dismissedTipKeys:
        parsed.dismissedTipKeys && typeof parsed.dismissedTipKeys === 'object'
          ? Object.fromEntries(
              Object.entries(parsed.dismissedTipKeys as Record<string, unknown>).filter(
                (entry): entry is [string, number] =>
                  typeof entry[0] === 'string' &&
                  typeof entry[1] === 'number' &&
                  Number.isFinite(entry[1])
              )
            )
          : {},
      suggestions: sanitizeSuggestionsState(parsed.suggestions),
      appLock: sanitizeAppLock(parsed.appLock),
      sync: sanitizeSyncMeta(parsed.sync),
      cycleArchives: sanitizeCycleArchives(parsed.cycleArchives),
      autoArchiveEndedCycles: Boolean(parsed.autoArchiveEndedCycles),
      dismissedDuplicatePairs: sanitizeStringArray(parsed.dismissedDuplicatePairs, 100),
    };
  } catch {
    return fallback;
  }
}

export function resetViewStateOnly(): PersistedState {
  const cur = loadState([]);
  const cleared: PersistedState = {
    ...cur,
    pins: [],
    recents: [],
    customAliases: {},
    unmatchedSearches: [],
    channelByMerchant: {},
  };
  saveState(cleared);
  return cleared;
}

export function saveState(state: PersistedState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Keep working if storage is unavailable or full.
  }
}
