import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  archiveEndedCycles,
  buildSmsFingerprint,
  deduplicateSmsTransactions,
} from './engine/analytics';
import { buildSmsImportPreview } from './engine/smsBatch';
import { computeTransactionRewardEstimates } from './engine/ledger';
import { AddCardSheet } from './components/AddCardSheet';
import { BrowseView } from './components/BrowseView';
import { CardDetailView } from './components/CardDetailView';
import { CardsView } from './components/CardsView';
import { GeminiAssistantSheet } from './components/GeminiAssistantSheet';
import { NotificationsSheet } from './components/NotificationsSheet';
import { buildAppAlerts, maybeNotifyDailyAlerts } from './engine/notifications';
import { HomeView } from './components/HomeView';
import {
  AlertIcon,
  ArrowLeftIcon,
  BellIcon,
  BrandLogo,
  CardsIcon,
  EyeOffIcon,
  GridIcon,
  MoonIcon,
  PlusIcon,
  SettingsIcon,
  SparkleIcon,
  SunIcon,
  UndoIcon,
  WifiOffIcon,
} from './components/Icons';
import { InsightsView } from './components/InsightsView';
import { LockScreen, PrivacyCurtain } from './components/LockScreen';
import { LogTransactionSheet, type LogTransactionInitial } from './components/LogTransactionSheet';
import { OnboardingFlow } from './components/OnboardingFlow';
import { ResultView } from './components/ResultView';
import { SearchInput, SearchSheet } from './components/SearchBar';
import { SettingsView, type StoragePersistStatus } from './components/SettingsView';
import { SmsImportSheet } from './components/SmsImportSheet';
import {
  CustomCardShareSheet,
  WrongRuleReportSheet,
} from './components/SuggestionSheets';
import {
  DeleteDriveConfirmSheet,
  FirstSyncSheet,
  GoogleTestingGuidanceSheet,
  SignOutConfirmSheet,
  SyncPassphraseSheet,
  type FirstSyncState,
  type FirstSyncStrategy,
  type PassphrasePromptState,
} from './components/SyncComponents';
import { TransactionsView } from './components/TransactionsView';
import { COPY } from './copy/en';
import { buildBackupPayload, parseBackupText, type CardPickBackupPayload } from './engine/backup';
import { rolloverCaps } from './engine/caps';
import {
  getNewestChangelogDate,
  hasUnseenChangelog,
  isDateStale,
  type ChangelogEntry,
} from './engine/changelog';
import { buildDemoCards, buildDemoTransactions, DEMO_BANNER_TEXT } from './engine/demoMode';
import { buildRuntimeCardsData, migrateLegacyStateToUserCards } from './engine/cardsModel';
import { getChannelsForMerchant } from './engine/channel';
import { decryptBackupJson, shouldAutoLockOnResume, verifyPin } from './engine/crypto';
import { getStatementCycleForDate, getTodayYmdIST } from './engine/cycles';
import {
  DriveAuthError,
  DriveNetworkError,
  GoogleDriveClient,
  mapSyncErrorMessage,
} from './engine/driveClient';
import { recordDiagnosticError } from './engine/diagnostics';
import {
  enqueueSuggestion,
  getDefaultSuggestionsState,
  getSuggestFormConfig,
  sendQueuedSuggestions,
} from './engine/suggestions';
import { formatPaise, rupeesToPaise } from './engine/format';
import {
  canUseGoogleSignInInCurrentEnv,
  clearInMemoryAuthSession,
  fetchGoogleUserEmail,
  getGoogleClientId,
  getInMemoryAuthSession,
  GOOGLE_AUTH_MESSAGES,
  hasNativeRefreshToken,
  isEmbeddedWebView,
  isGoogleTestingMode,
  isRegisteredGoogleOrigin,
  refreshNativeGoogleToken,
  requestGoogleAccessToken,
  revokeGoogleToken,
  shouldAutoAttemptSync,
} from './engine/googleAuth';
import { computeInsightsSummary, deriveLedgerCapUsage } from './engine/ledger';
import {
  computeCapNudges,
  getCapCardMissingStatementDate,
  hasUnsyncedSyncChanges,
  pickRotatingTip,
} from './engine/engagement';
import {
  applyUpdateDefaultsForExistingUser,
  computeHomePersonalization,
  resolveHomeHelperBlock,
  shouldShowBackupReminder,
} from './engine/personalize';
import { rankCards } from './engine/rank';
import {
  type AppRouteState,
  type RouteOverlay,
  type RouteView,
  HOME_ROUTE,
  buildRouteUrl,
  getRouteKey,
  parseInitialRoute,
} from './engine/route';
import {
  buildSearchIndex,
  findDestinationByQuery,
  getMergedMerchants,
  getSearchNote,
  getSuggestedFallbackCategories,
  normalizeText,
  searchWithIndex,
  toTitleLabel,
  type SearchHit,
} from './engine/search';
import { makePreSyncSnapshot, mergeSyncPayloads } from './engine/sync';
import {
  SyncPassphraseError,
  pullAndMergeBackup,
  pushBackupWithRetry,
  serializePayloadForDrive,
} from './engine/syncOrchestrator';
import { mixHex, triggerHaptic } from './engine/theme';
import type {
  CapAdjustmentEntry,
  CardDef,
  CardsData,
  CategoryDef,
  Channel,
  MerchantDef,
  SearchData,
  SyncStatus,
  SyncTombstone,
  Transaction,
  UserCard,
} from './engine/types';
import {
  clearPreSyncSnapshot,
  deleteTransaction,
  deleteUserCardPermanent,
  isDbInitialized,
  loadDbSnapshot,
  loadPreSyncSnapshot,
  putCapAdjustment,
  putTransaction,
  putUserCard,
  replaceAllDbData,
  saveInitialMigration,
  savePreSyncSnapshot,
} from './state/db';
import {
  defaultDeviceId,
  hasLegacyOrExistingLocalState,
  loadState,
  saveState,
  type PersistedState,
  type SavedDestination,
  type ThemeMode,
} from './state/storage';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type UndoToastState =
  | {
      kind: 'cap';
      capGroup: string;
      prevUsed: number;
      cycleKey: string;
      message: string;
    }
  | {
      kind: 'archive';
      cardId: string;
      message: string;
    }
  | {
      kind: 'delete-tx';
      tx: Transaction;
      message: string;
    };

const POPULAR_SEARCH_NAMES = [
  'Blinkit',
  'Zomato',
  'Amazon',
  'Kirana',
  'Electricity bill',
  'Clothing store',
  'HPCL pump',
  'Rent',
];

export function App() {
  const [catalogData, setCatalogData] = useState<CardsData | null>(null);
  const [userCards, setUserCards] = useState<UserCard[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [capAdjustments, setCapAdjustments] = useState<CapAdjustmentEntry[]>([]);
  const [tombstones, setTombstones] = useState<SyncTombstone[]>([]);
  const [logInitial, setLogInitial] = useState<LogTransactionInitial | null>(null);
  const [smsImportOpen, setSmsImportOpen] = useState(false);
  const [geminiOpen, setGeminiOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle'
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [firstSyncState, setFirstSyncState] = useState<FirstSyncState | null>(null);
  const [passphrasePrompt, setPassphrasePrompt] = useState<PassphrasePromptState | null>(null);
  const [signOutSheetOpen, setSignOutSheetOpen] = useState(false);
  const [deleteDriveSheetOpen, setDeleteDriveSheetOpen] = useState(false);
  const [testingGuidanceOpen, setTestingGuidanceOpen] = useState(false);
  const [preSyncCreatedAt, setPreSyncCreatedAt] = useState<number | undefined>(undefined);
  const [suggestionsNotice, setSuggestionsNotice] = useState<string | null>(null);
  const [suggestionsBusy, setSuggestionsBusy] = useState(false);
  const [pendingCardShare, setPendingCardShare] = useState<UserCard | null>(null);
  const [wrongRuleReport, setWrongRuleReport] = useState<{
    merchant: string;
    categoryId: string;
    cardId: string;
    rateShown: string;
  } | null>(null);
  const [standaloneShareWord, setStandaloneShareWord] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [demoCards, setDemoCards] = useState<UserCard[]>([]);
  const [demoTransactions, setDemoTransactions] = useState<Transaction[]>([]);
  const [changelogEntries, setChangelogEntries] = useState<ChangelogEntry[]>([]);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [addCardInitialTab, setAddCardInitialTab] = useState<'catalog' | 'custom'>('catalog');
  const [searchData, setSearchData] = useState<SearchData | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [state, setState] = useState<PersistedState | null>(null);
  const [route, setRoute] = useState<AppRouteState>(HOME_ROUTE);
  const [query, setQuery] = useState('');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dataUpdateReady, setDataUpdateReady] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [exitToast, setExitToast] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [appHidden, setAppHidden] = useState(false);
  const [storagePersistStatus, setStoragePersistStatus] =
    useState<StoragePersistStatus>('unknown');
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [prefersLight, setPrefersLight] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: light)').matches
      : false
  );

  const routeRef = useRef<AppRouteState>(HOME_ROUTE);
  const historyDepthRef = useRef(0);
  const scrollMapRef = useRef<Record<string, number>>({});
  const lastExitBackRef = useRef(0);
  const hiddenAtRef = useRef<number | null>(null);
  const stateRef = useRef<PersistedState | null>(null);
  stateRef.current = state;
  const userCardsRef = useRef<UserCard[]>(userCards);
  userCardsRef.current = userCards;
  const transactionsRef = useRef<Transaction[]>(transactions);
  transactionsRef.current = transactions;
  const capAdjustmentsRef = useRef<CapAdjustmentEntry[]>(capAdjustments);
  capAdjustmentsRef.current = capAdjustments;
  const tombstonesRef = useRef<SyncTombstone[]>(tombstones);
  tombstonesRef.current = tombstones;
  const syncPassphraseRef = useRef<string | undefined>(undefined);
  const pushTimerRef = useRef<number | null>(null);
  const lastPullAttemptRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const pendingFirstEncryptRef = useRef<{
    meta: { id: string; modifiedTime: string };
    rawObject: Record<string, unknown>;
    email?: string;
  } | null>(null);

  const isStandalone = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
    );
  }, []);

  const isIos = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return /iPhone|iPad|iPod/i.test(navigator.userAgent);
  }, []);

  // Keep routeRef synced
  const applyRouteState = (next: AppRouteState) => {
    routeRef.current = next;
    setRoute(next);
  };

  const pushRoute = (next: AppRouteState) => {
    const cur = routeRef.current;
    const cleanNext: AppRouteState = { ...next, overlay: next.overlay ?? null, exitGuard: false };
    const curKey = getRouteKey(cur);
    const nextKey = getRouteKey(cleanNext);

    // Avoid pushing a duplicate entry for the exact same route & overlay
    if (
      curKey === nextKey &&
      (cur.overlay ?? null) === (cleanNext.overlay ?? null) &&
      cur.cardId === cleanNext.cardId
    ) {
      return;
    }

    if (curKey !== nextKey) {
      scrollMapRef.current[curKey] = window.scrollY;
    }

    historyDepthRef.current += 1;
    window.history.pushState(cleanNext, '', buildRouteUrl(cleanNext));
    applyRouteState(cleanNext);

    if (curKey !== nextKey) {
      requestAnimationFrame(() => window.scrollTo(0, 0));
    }
  };

  const replaceRoute = (next: AppRouteState) => {
    const cleanNext: AppRouteState = { ...next, overlay: next.overlay ?? null, exitGuard: false };
    window.history.replaceState(cleanNext, '', buildRouteUrl(cleanNext));
    applyRouteState(cleanNext);
  };

  const openOverlay = (overlay: Exclude<RouteOverlay, null>, cardId?: string) => {
    const cur = routeRef.current;
    if (cur.overlay === overlay && (cardId === undefined || cur.cardId === cardId)) return;
    pushRoute({ ...cur, overlay, cardId: cardId ?? cur.cardId });
  };

  const closeOverlayOrGoBack = () => {
    const cur = routeRef.current;
    if (!cur.overlay && cur.view === 'home') return;
    if (historyDepthRef.current > 0) {
      window.history.back();
    } else {
      replaceRoute(HOME_ROUTE);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const w = window as unknown as {
      __cardsFetch?: Promise<Response>;
      __searchDataFetch?: Promise<Response>;
    };
    const cardsReq = w.__cardsFetch ?? fetch('/data/cards.json');
    const searchReq = (w.__searchDataFetch ?? fetch('/data/search_data.json'))
      .then((res) => (res.ok ? (res.json() as Promise<SearchData>) : undefined))
      .catch(() => undefined);
    const changelogReq = fetch('/data/changelog.json')
      .then((res) => (res.ok ? (res.json() as Promise<ChangelogEntry[]>) : []))
      .catch(() => []);
    delete w.__cardsFetch;
    delete w.__searchDataFetch;

    Promise.all([
      cardsReq.then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<CardsData>;
      }),
      searchReq,
      changelogReq,
    ])
      .then(async ([loaded, loadedSearchData, loadedChangelog]) => {
        if (cancelled) return;
        const legacyExists = hasLegacyOrExistingLocalState();
        const cardIds = loaded.cards.map((c) => c.id);
        const initial = loadState(cardIds);
        const rolled = rolloverCaps(loaded.caps, initial.capUsage, initial.resetDays);
        const nextState: PersistedState = { ...initial, capUsage: rolled };

        const dbInitialized = await isDbInitialized();
        if (cancelled) return;

        let resolvedCards: UserCard[] = [];
        let resolvedTx: Transaction[] = [];
        let resolvedAdj: CapAdjustmentEntry[] = [];
        let resolvedTombs: SyncTombstone[] = [];
        let showOnboarding = false;

        if (dbInitialized) {
          const snap = await loadDbSnapshot();
          resolvedCards = snap.cards;
          resolvedTx = snap.transactions;
          resolvedAdj = snap.capAdjustments;
          resolvedTombs = snap.tombstones;
          showOnboarding = !initial.onboardingDone && snap.cards.length === 0 && !legacyExists;
        } else if (legacyExists) {
          const migrated = migrateLegacyStateToUserCards(nextState, loaded);
          resolvedCards = migrated.userCards;
          resolvedAdj = migrated.manualCapAdjustments;
          await saveInitialMigration(resolvedCards, resolvedAdj, []);
          nextState.onboardingDone = true;
        } else {
          showOnboarding = !initial.onboardingDone;
        }

        const earliestRecordAt = (() => {
          const ts: number[] = [];
          for (const c of resolvedCards) {
            if (typeof c.createdAt === 'number' && Number.isFinite(c.createdAt)) ts.push(c.createdAt);
          }
          for (const tx of resolvedTx) {
            if (typeof tx.createdAt === 'number' && Number.isFinite(tx.createdAt)) ts.push(tx.createdAt);
          }
          return ts.length > 0 ? Math.min(...ts) : undefined;
        })();
        const normalizedState = applyUpdateDefaultsForExistingUser(
          nextState,
          resolvedCards,
          legacyExists,
          Date.now(),
          earliestRecordAt
        );
        const existingPreSync = await loadPreSyncSnapshot();
        if (cancelled) return;

        // 1. Automatically remove exact timestamp-matched duplicate SMS imports (never manual logs)
        const dedupeRes = deduplicateSmsTransactions(
          resolvedTx,
          normalizedState.dismissedDuplicatePairs ?? []
        );
        let cleanedTx = dedupeRes.cleaned;
        let nextTombs = resolvedTombs;
        if (dedupeRes.removedExact.length > 0) {
          const now = Date.now();
          const rmIds = new Set(dedupeRes.removedExact.map((t) => t.id));
          nextTombs = [
            ...nextTombs.filter((tb) => !(tb.type === 'transaction' && rmIds.has(tb.id))),
            ...dedupeRes.removedExact.map((t) => ({
              id: t.id,
              type: 'transaction' as const,
              deletedAt: now,
            })),
          ];
          for (const t of dedupeRes.removedExact) {
            void deleteTransaction(t.id, now);
          }
        }

        // 2. If auto-archive is enabled, roll up ended billing cycles into totals automatically
        let nextArchives = normalizedState.cycleArchives ?? [];
        if (normalizedState.autoArchiveEndedCycles) {
          const archRes = archiveEndedCycles(
            resolvedCards,
            cleanedTx,
            nextArchives,
            getTodayYmdIST()
          );
          if (archRes.archivedTxCount > 0) {
            const now = Date.now();
            cleanedTx = archRes.nextTransactions;
            nextArchives = archRes.nextArchives;
            const rmIds = new Set(archRes.removedTransactions.map((t) => t.id));
            nextTombs = [
              ...nextTombs.filter((tb) => !(tb.type === 'transaction' && rmIds.has(tb.id))),
              ...archRes.removedTransactions.map((t) => ({
                id: t.id,
                type: 'transaction' as const,
                deletedAt: now,
              })),
            ];
            for (const t of archRes.removedTransactions) {
              void deleteTransaction(t.id, now);
            }
            normalizedState.cycleArchives = nextArchives;
          }
        }

        saveState(normalizedState);
        setCatalogData(loaded);
        userCardsRef.current = resolvedCards;
        transactionsRef.current = cleanedTx;
        capAdjustmentsRef.current = resolvedAdj;
        tombstonesRef.current = nextTombs;
        setUserCards(resolvedCards);
        setTransactions(cleanedTx);
        setCapAdjustments(resolvedAdj);
        setTombstones(nextTombs);
        if (existingPreSync) {
          setPreSyncCreatedAt(existingPreSync.createdAt);
        }
        setSearchData(loadedSearchData);
        setChangelogEntries(Array.isArray(loadedChangelog) ? loadedChangelog : []);
        if (normalizedState.appLock?.enabled) {
          setIsLocked(true);
        }
        stateRef.current = normalizedState;
        setState(normalizedState);

        if (normalizedState.sync?.enabled) {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setSyncStatus('offline');
          } else if (
            shouldAutoAttemptSync({
              syncEnabled: true,
              isOnline: true,
              hasInMemoryToken: Boolean(getInMemoryAuthSession()),
              isRegisteredOrigin: isRegisteredGoogleOrigin(),
              hasClientId: Boolean(getGoogleClientId()),
            })
          ) {
            void performSync({ interactive: false });
          } else if (isRegisteredGoogleOrigin() && getGoogleClientId()) {
            // Never trigger a Google sign-in popup or alarming error on reload;
            // the access token lives in memory only for security.
            setSyncStatus('idle');
          } else if (normalizedState.sync.lastSyncedAt) {
            setSyncStatus('synced');
          }
        }

        if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
          navigator.storage
            .persist()
            .then((granted) => {
              if (!cancelled) setStoragePersistStatus(granted ? 'granted' : 'denied');
            })
            .catch(() => {
              if (!cancelled) setStoragePersistStatus('denied');
            });
        }

        const { runtimeData } = buildRuntimeCardsData(loaded, resolvedCards);
        const initialIndex = buildSearchIndex(runtimeData, loadedSearchData);
        const startParams = new URLSearchParams(window.location.search);
        const sharedText = startParams.get('text') ?? '';
        const sharedTitle = startParams.get('title') ?? '';
        const hasSharedText = Boolean(sharedText.trim() || sharedTitle.trim());
        const combinedShared = [sharedTitle, sharedText].filter((s) => s.trim()).join(' ').trim();

        const initialRoute = hasSharedText
          ? { view: 'home' as const, overlay: 'log-tx' as const }
          : parseInitialRoute(
              window.location.search,
              window.location.hash,
              runtimeData,
              nextState.channelByMerchant,
              initialIndex,
              nextState.customAliases
            );

        if (hasSharedText) {
          // Immediately clear shared SMS text from URL/history for privacy
          setLogInitial({ sharedBankMessage: combinedShared });
          showOnboarding = false;
        } else if (initialRoute.view !== 'home') {
          showOnboarding = false;
        }
        setOnboardingOpen(showOnboarding);

        if (isStandalone) {
          // Guard entry below Home so standalone Back prompts "Press back again to exit"
          window.history.replaceState({ ...HOME_ROUTE, exitGuard: true }, '', '/');
          window.history.pushState(HOME_ROUTE, '', '/');
          historyDepthRef.current = 1;
          if (initialRoute.view !== 'home' || initialRoute.overlay) {
            window.history.pushState(initialRoute, '', hasSharedText ? '/' : buildRouteUrl(initialRoute));
            historyDepthRef.current = 2;
            applyRouteState(initialRoute);
          } else {
            applyRouteState(HOME_ROUTE);
          }
        } else if (initialRoute.view !== 'home' || initialRoute.overlay) {
          // Cold start from deep link or Web Share Target: first replaceState Home, then pushState destination
          window.history.replaceState(HOME_ROUTE, '', '/');
          window.history.pushState(initialRoute, '', hasSharedText ? '/' : buildRouteUrl(initialRoute));
          historyDepthRef.current = 1;
          applyRouteState(initialRoute);
        } else {
          window.history.replaceState(HOME_ROUTE, '', '/');
          historyDepthRef.current = 0;
          applyRouteState(HOME_ROUTE);
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [isStandalone]);

  // Listen for browser / Android Back button via popstate
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const hashView = window.location.hash.replace(/^#/, '').toLowerCase();
      const hashRoute: AppRouteState =
        hashView === 'cards' ||
        hashView === 'browse' ||
        hashView === 'insights' ||
        hashView === 'transactions' ||
        hashView === 'settings'
          ? { view: hashView as RouteView, overlay: null }
          : HOME_ROUTE;
      const incoming = (event.state as AppRouteState | null) ?? hashRoute;

      if (incoming.exitGuard && isStandalone) {
        const now = Date.now();
        if (now - lastExitBackRef.current < 2000) {
          setExitToast(false);
          window.history.back();
          return;
        }
        lastExitBackRef.current = now;
        setExitToast(true);
        setTimeout(() => setExitToast(false), 2000);
        window.history.pushState(HOME_ROUTE, '', '/');
        applyRouteState(HOME_ROUTE);
        return;
      }

      const prevKey = getRouteKey(routeRef.current);
      const nextKey = getRouteKey(incoming);
      historyDepthRef.current = Math.max(0, historyDepthRef.current - 1);

      const cleanIncoming: AppRouteState = {
        ...incoming,
        overlay: incoming.overlay ?? null,
      };
      applyRouteState(cleanIncoming);

      if (prevKey !== nextKey) {
        const savedY = scrollMapRef.current[nextKey] ?? 0;
        requestAnimationFrame(() => window.scrollTo(0, savedY));
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isStandalone]);

  // Privacy curtain + 1-minute background auto-lock when PIN lock is enabled
  useEffect(() => {
    const onVisibility = () => {
      const lockEnabled = Boolean(stateRef.current?.appLock?.enabled);
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        if (lockEnabled) {
          setAppHidden(true);
        }
      } else {
        setAppHidden(false);
        if (shouldAutoLockOnResume(hiddenAtRef.current, Date.now(), lockEnabled)) {
          setIsLocked(true);
        }
        hiddenAtRef.current = null;
        if (
          shouldAutoAttemptSync({
            syncEnabled: Boolean(stateRef.current?.sync?.enabled),
            isOnline: typeof navigator === 'undefined' || navigator.onLine !== false,
            hasInMemoryToken: Boolean(getInMemoryAuthSession()) || hasNativeRefreshToken(),
            isRegisteredOrigin: isRegisteredGoogleOrigin(),
            hasClientId: Boolean(getGoogleClientId()) || hasNativeRefreshToken(),
          }) &&
          Date.now() - lastPullAttemptRef.current > 15_000
        ) {
          void performSync({ interactive: false });
        }
      }
    };

    const onPageHide = () => {
      const lockEnabled = Boolean(stateRef.current?.appLock?.enabled);
      hiddenAtRef.current = Date.now();
      if (lockEnabled) {
        setAppHidden(true);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  // Theme & OS color-scheme listener
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onMq = (e: MediaQueryListEvent) => setPrefersLight(e.matches);
    mq.addEventListener?.('change', onMq);
    return () => mq.removeEventListener?.('change', onMq);
  }, []);

  useEffect(() => {
    if (!state) return;
    const root = document.documentElement;
    if (state.theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', state.theme);
    }
  }, [state?.theme]);

  // Persistent storage request + mobile soft-keyboard visualViewport dock positioning
  useEffect(() => {
    try {
      navigator.storage?.persist?.().catch(() => {});
    } catch {
      // Ignore unsupported environments.
    }

    const vv = window.visualViewport;
    if (!vv) return;
    const syncViewport = () => {
      const offset = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
      document.documentElement.style.setProperty('--keyboard-offset', `${offset}px`);
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, []);

  // Online/Offline, Install prompt, and SW update listeners
  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      if (
        shouldAutoAttemptSync({
          syncEnabled: Boolean(stateRef.current?.sync?.enabled),
          isOnline: true,
          hasInMemoryToken: Boolean(getInMemoryAuthSession()),
          isRegisteredOrigin: isRegisteredGoogleOrigin(),
          hasClientId: Boolean(getGoogleClientId()),
        })
      ) {
        void performSync({ interactive: false });
      } else if (stateRef.current?.sync?.enabled) {
        setSyncStatus('idle');
      }
      if (
        stateRef.current?.suggestions?.enabled &&
        stateRef.current.suggestions.queue.length > 0 &&
        getSuggestFormConfig()
      ) {
        void flushSuggestionsQueue();
      }
    };
    const onOffline = () => {
      setIsOffline(true);
      if (stateRef.current?.sync?.enabled) {
        setSyncStatus('offline');
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    const onSwMessage = (e: MessageEvent) => {
      if (e.data?.type === 'CARDS_DATA_UPDATED') {
        setDataUpdateReady(true);
      }
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
      }
    };
  }, []);

  const updateStateRaw = (updater: (prev: PersistedState) => PersistedState) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      stateRef.current = next;
      saveState(next);
      return next;
    });
  };

  const applyLocalPayloadToUi = async (payload: CardPickBackupPayload, extraSync?: Partial<NonNullable<PersistedState['sync']>>) => {
    const nextTombs = payload.tombstones ?? [];
    userCardsRef.current = payload.cards;
    transactionsRef.current = payload.transactions;
    capAdjustmentsRef.current = payload.capAdjustments ?? [];
    tombstonesRef.current = nextTombs;
    setUserCards(payload.cards);
    setTransactions(payload.transactions);
    setCapAdjustments(payload.capAdjustments ?? []);
    setTombstones(nextTombs);
    await replaceAllDbData({
      cards: payload.cards,
      transactions: payload.transactions,
      capAdjustments: payload.capAdjustments ?? [],
      tombstones: nextTombs,
    });
    updateStateRaw((prev) => ({
      ...prev,
      ...(payload.settings ?? {}),
      onboardingDone: true,
      sync: prev.sync
        ? { ...prev.sync, ...extraSync }
        : extraSync
          ? { enabled: true, deviceId: defaultDeviceId(), ...extraSync }
          : undefined,
    }));
  };

  const markSyncDirty = () => {
    if (demoMode) return;
    const cur = stateRef.current;
    if (!cur?.sync?.enabled || cur.sync.hasUnsyncedChanges) return;
    updateStateRaw((prev) =>
      prev.sync?.enabled
        ? { ...prev, sync: { ...prev.sync, hasUnsyncedChanges: true } }
        : prev
    );
  };

  const scheduleDebouncedSyncPush = () => {
    if (demoMode) return;
    // Automatically mirror the latest backup JSON to Documents/CardPick/ inside the Android APK
    if (typeof window !== 'undefined' && window.CardPickNative?.autoSaveAppBackup && stateRef.current) {
      try {
        const snapshot = buildBackupPayload({
          cards: userCardsRef.current,
          transactions: transactionsRef.current,
          capAdjustments: capAdjustmentsRef.current,
          settings: stateRef.current,
          tombstones: tombstonesRef.current,
        });
        window.CardPickNative.autoSaveAppBackup(JSON.stringify(snapshot, null, 2));
      } catch {
        // Never disrupt user edits if native mirror fails
      }
    }
    if (!stateRef.current?.sync?.enabled) return;
    markSyncDirty();
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncStatus('offline');
      return;
    }
    if (!getInMemoryAuthSession() && !hasNativeRefreshToken()) {
      setSyncStatus('idle');
      return;
    }
    pushTimerRef.current = window.setTimeout(() => {
      pushTimerRef.current = null;
      void performSync({ interactive: false });
    }, 5000);
  };

  const updateState = (updater: (prev: PersistedState) => PersistedState) => {
    updateStateRaw(updater);
    scheduleDebouncedSyncPush();
  };

  async function performSync(options: { interactive: boolean; overridePassphrase?: string }) {
    if (syncInFlightRef.current) return;
    const curState = stateRef.current;
    if (!curState?.sync?.enabled) return;
    if (!isRegisteredGoogleOrigin() || (!getGoogleClientId() && !hasNativeRefreshToken())) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncStatus('offline');
      return;
    }

    lastPullAttemptRef.current = Date.now();
    syncInFlightRef.current = true;
    setSyncBusy(true);
    setSyncStatus('syncing');
    setSyncError(null);
    setSyncNotice(null);

    try {
      let session = getInMemoryAuthSession();
      if (!session) {
        if (!options.interactive) {
          if (hasNativeRefreshToken()) {
            try {
              session = await refreshNativeGoogleToken();
            } catch {
              setSyncStatus('idle');
              setSyncError(null);
              return;
            }
          } else {
            // Never open Google's sign-in popup automatically on web.
            setSyncStatus('idle');
            setSyncError(null);
            return;
          }
        } else {
          try {
            session = await requestGoogleAccessToken({ silent: false });
          } catch (authErr) {
            const mapped = mapSyncErrorMessage(authErr);
            if (mapped.kind === 'offline') {
              setSyncStatus('offline');
              setSyncError(mapped.message);
            } else if (mapped.kind === 'insufficient_scope') {
              setSyncStatus('error');
              setSyncError(mapped.message);
            } else if (mapped.kind === 'needs_signin') {
              setSyncStatus('needs_signin');
              setSyncError(options.interactive ? mapped.message : null);
            } else {
              recordDiagnosticError('AUTH_REFRESH', mapped.message);
              setSyncStatus('needs_signin');
              setSyncError(options.interactive ? mapped.message : null);
            }
            return;
          }
        }
      }

      const email = curState.sync.email ?? (await fetchGoogleUserEmail(session.accessToken));
      const drive = new GoogleDriveClient(
        () => Promise.resolve(getInMemoryAuthSession()?.accessToken ?? session!.accessToken)
      );

      const localPayload = buildBackupPayload({
        cards: userCardsRef.current,
        transactions: transactionsRef.current,
        capAdjustments: capAdjustmentsRef.current,
        tombstones: tombstonesRef.current,
        deviceId: curState.sync.deviceId,
        settings: curState,
      });

      const effectivePass =
        options.overridePassphrase !== undefined
          ? options.overridePassphrase
          : syncPassphraseRef.current;

      const res = await pullAndMergeBackup(drive, localPayload, {
        passphrase: effectivePass || undefined,
        knownModifiedTime: curState.sync.remoteModifiedTime,
        onBeforeMutateLocal: async () => {
          const snap = makePreSyncSnapshot(
            userCardsRef.current,
            transactionsRef.current,
            capAdjustmentsRef.current,
            tombstonesRef.current
          );
          await savePreSyncSnapshot(snap);
          setPreSyncCreatedAt(snap.createdAt);
        },
      });

      if (options.overridePassphrase !== undefined) {
        syncPassphraseRef.current = options.overridePassphrase || undefined;
      }

      if (res.localChanged) {
        await applyLocalPayloadToUi(res.finalPayload, {
          enabled: true,
          email,
          lastSyncedAt: Date.now(),
          hasUnsyncedChanges: false,
          encrypted: res.remoteWasEncrypted,
          remoteFileId: res.meta.id,
          remoteModifiedTime: res.meta.modifiedTime,
        });
      } else {
        updateStateRaw((prev) => ({
          ...prev,
          sync: {
            enabled: true,
            deviceId: prev.sync?.deviceId ?? defaultDeviceId(),
            email: email ?? prev.sync?.email,
            lastSyncedAt: Date.now(),
            hasUnsyncedChanges: false,
            encrypted: res.remoteWasEncrypted,
            remoteFileId: res.meta.id,
            remoteModifiedTime: res.meta.modifiedTime,
          },
        }));
      }

      setSyncStatus('synced');
      setSyncError(null);
      setPassphrasePrompt(null);
    } catch (err) {
      if (err instanceof SyncPassphraseError) {
        setSyncStatus('error');
        setSyncError(err.message);
        if (options.interactive || err.code === 'WRONG_PASSPHRASE') {
          setPassphrasePrompt({
            mode: 'unlock',
            error: err.code === 'WRONG_PASSPHRASE' ? err.message : undefined,
          });
        }
      } else if (err instanceof DriveAuthError) {
        clearInMemoryAuthSession();
        if (err.code === 'INSUFFICIENT_SCOPE') {
          setSyncStatus('error');
          setSyncError(GOOGLE_AUTH_MESSAGES.missingDriveScope);
        } else {
          setSyncStatus('needs_signin');
          setSyncError(options.interactive ? GOOGLE_AUTH_MESSAGES.tokenExpired : null);
        }
      } else if (err instanceof DriveNetworkError) {
        setSyncStatus('offline');
        setSyncError(GOOGLE_AUTH_MESSAGES.offline);
      } else {
        const mapped = mapSyncErrorMessage(err);
        if (mapped.kind === 'unavailable') {
          setSyncStatus('error');
          setSyncError(mapped.message);
        } else {
          recordDiagnosticError('SYNC_FAILED', err instanceof Error ? err.message : 'Sync failed');
          setSyncStatus('error');
          setSyncError(mapped.message);
        }
      }
    } finally {
      syncInFlightRef.current = false;
      setSyncBusy(false);
    }
  }

  const activeCards = demoMode ? demoCards : userCards;
  const activeTransactions = demoMode ? demoTransactions : transactions;
  const activeCapAdj = demoMode ? [] : capAdjustments;

  const runtimeBundle = useMemo(() => {
    if (!catalogData) return null;
    return buildRuntimeCardsData(catalogData, activeCards);
  }, [catalogData, activeCards]);

  const data = runtimeBundle?.runtimeData ?? null;
  const enabledCardIds = runtimeBundle?.enabledCardIds;

  const possibleSmsDuplicates = useMemo(
    () =>
      deduplicateSmsTransactions(
        activeTransactions,
        state?.dismissedDuplicatePairs ?? []
      ).possibleDuplicates,
    [activeTransactions, state?.dismissedDuplicatePairs]
  );

  const appAlerts = useMemo(() => {
    if (!data || demoMode) return [];
    return buildAppAlerts({
      runtimeData: data,
      userCards: activeCards,
      transactions: activeTransactions,
      capAdjustments: activeCapAdj,
      possibleDuplicatesCount: possibleSmsDuplicates.length,
      lastBackupAt: state?.lastBackupAt,
      todayYmd: getTodayYmdIST(),
    });
  }, [data, demoMode, activeCards, activeTransactions, activeCapAdj, possibleSmsDuplicates.length, state?.lastBackupAt]);

  useEffect(() => {
    if (appAlerts.length === 0 || demoMode) return;
    void maybeNotifyDailyAlerts(appAlerts);
  }, [appAlerts, demoMode]);

  const enabledCardsMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const uc of activeCards) {
      if (!uc.archivedAt) map[uc.id] = uc.active;
    }
    return map;
  }, [activeCards]);

  const resetDaysMap = useMemo(() => {
    const map: Record<string, number> = { ...(state?.resetDays ?? {}) };
    for (const uc of activeCards) {
      if (uc.billingDay) map[uc.id] = uc.billingDay;
    }
    return map;
  }, [activeCards, state?.resetDays]);

  const activeCapUsage = useMemo(() => {
    if (!data) return {};
    return deriveLedgerCapUsage(
      data.caps,
      data.categories,
      activeCards,
      activeTransactions,
      activeCapAdj
    );
  }, [data, activeCards, activeTransactions, activeCapAdj]);

  const insightsSummary = useMemo(() => {
    if (!data) return undefined;
    return computeInsightsSummary(activeCards, activeTransactions, data.categories);
  }, [data, activeCards, activeTransactions]);

  const homePersonalization = useMemo(
    () =>
      data ? computeHomePersonalization(data, activeCards, enabledCardsMap, activeCapUsage) : null,
    [data, activeCards, enabledCardsMap, activeCapUsage]
  );

  const cardsWithStatementDate = useMemo(
    () =>
      new Set(
        activeCards
          .filter((c) => !c.archivedAt && Boolean(c.billingDay))
          .map((c) => c.id)
      ),
    [activeCards]
  );

  const capNudges = useMemo(() => {
    if (!data || !enabledCardIds) return [];
    return computeCapNudges({
      caps: data.caps,
      data,
      enabledCardIds,
      activeCapUsage,
      resetDaysMap,
      todayYmd: getTodayYmdIST(),
      cardsWithStatementDate,
    });
  }, [data, enabledCardIds, activeCapUsage, resetDaysMap, cardsWithStatementDate]);

  const capCardMissingStatement = useMemo(() => {
    if (!data || !enabledCardIds) return null;
    const missingUserCard = getCapCardMissingStatementDate(
      data.caps,
      enabledCardIds,
      activeCards
    );
    if (!missingUserCard) return null;
    return data.cards.find((c) => c.id === missingUserCard.id) ?? null;
  }, [data, enabledCardIds, activeCards]);

  const hasUnsyncedChanges = useMemo(
    () =>
      !demoMode &&
      hasUnsyncedSyncChanges({
        syncEnabled: Boolean(state?.sync?.enabled),
        hasUnsyncedFlag: state?.sync?.hasUnsyncedChanges,
        lastSyncedAt: state?.sync?.lastSyncedAt,
        cards: userCards,
        transactions,
        capAdjustments,
      }),
    [demoMode, state?.sync, userCards, transactions, capAdjustments]
  );

  const rotatingTip = useMemo(() => {
    if (!data) return null;
    return pickRotatingTip({
      data,
      enabledCards: enabledCardsMap,
      activeCapUsage,
      dismissedTipKeys: state?.dismissedTipKeys,
    });
  }, [data, enabledCardsMap, activeCapUsage, state?.dismissedTipKeys]);

  const hasUnseenWhatsNew = useMemo(
    () => hasUnseenChangelog(changelogEntries, state?.lastSeenChangelogDate),
    [changelogEntries, state?.lastSeenChangelogDate]
  );

  const enterDemoMode = () => {
    setDemoCards(buildDemoCards());
    setDemoTransactions(buildDemoTransactions());
    setDemoMode(true);
    setOnboardingOpen(false);
    pushRoute(HOME_ROUTE);
  };

  const exitDemoMode = () => {
    setDemoMode(false);
    setDemoCards([]);
    setDemoTransactions([]);
    pushRoute(HOME_ROUTE);
  };

  const searchIndex = useMemo(
    () => (data ? buildSearchIndex(data, searchData) : null),
    [data, searchData]
  );

  // Automatically ingest buffered SMS & bank push-notification alerts inside the Android APK
  useEffect(() => {
    if (!data || !enabledCardIds || demoMode) return;
    const drainPending = () => {
      const bridge =
        typeof window !== 'undefined' ? window.CardPickNative : undefined;
      if (!bridge?.consumePendingSms) return;
      try {
        const raw = bridge.consumePendingSms();
        if (!raw || raw === '[]') return;
        const parsed = JSON.parse(raw) as Array<{ body?: string; dateMs?: number }>;
        const records = parsed
          .filter((r) => typeof r.body === 'string' && r.body.trim().length > 0)
          .map((r) => {
            let dateYmd: string | undefined;
            if (typeof r.dateMs === 'number' && Number.isFinite(r.dateMs) && r.dateMs > 0) {
              const ist = new Date(r.dateMs + 5.5 * 3600 * 1000);
              dateYmd = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
            }
            return { body: r.body!, dateYmd, dateMs: typeof r.dateMs === 'number' ? r.dateMs : undefined };
          });
        if (records.length === 0) return;
        const preview = buildSmsImportPreview({
          records,
          userCards: userCardsRef.current.filter((c) => !c.archivedAt),
          existingTransactions: transactionsRef.current,
          categories: data.categories,
          searchIndex,
          customAliases: stateRef.current?.customAliases,
        });
        const autoCandidates = preview.candidates.filter(
          (c) => !c.isDuplicate && Boolean(c.matchedCardId)
        );
        if (autoCandidates.length === 0) return;

        const now = Date.now();
        const newTxs: Transaction[] = autoCandidates.map((c, idx) => {
          const cardId = c.matchedCardId!;
          const est = computeTransactionRewardEstimates({
            runtimeData: data,
            enabledCardIds,
            userCards: userCardsRef.current,
            existingTransactions: transactionsRef.current,
            capAdjustments: capAdjustmentsRef.current,
            cardId,
            type: c.type,
            amountPaise: c.amountPaise,
            dateYmd: c.dateYmd,
            merchant: c.merchant,
            categoryId: c.categoryId,
            channel: c.channel,
          });
          return {
            id: `tx_auto_${now.toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
            cardId,
            type: c.type,
            amount: c.amountPaise,
            date: c.dateYmd,
            merchant: c.merchant,
            categoryId: c.categoryId,
            note: 'Imported from SMS',
            channel: c.channel,
            rewardEstimate: est.rewardEstimate,
            bestCardId: est.bestCardId,
            bestReward: est.bestReward,
            source: 'sms',
            txTime: c.txTime,
            smsFingerprint: buildSmsFingerprint({
              cardId,
              type: c.type,
              amountPaise: c.amountPaise,
              dateYmd: c.dateYmd,
              txTime: c.txTime,
              merchant: c.merchant,
            }),
            createdAt: now + idx,
            updatedAt: now + idx,
          };
        });

        const deduped = deduplicateSmsTransactions(
          [...transactionsRef.current, ...newTxs],
          stateRef.current?.dismissedDuplicatePairs ?? []
        );
        const keptIds = new Set(deduped.cleaned.map((t) => t.id));
        const keptNew = newTxs.filter((t) => keptIds.has(t.id));
        if (keptNew.length === 0) return;

        transactionsRef.current = deduped.cleaned;
        setTransactions(deduped.cleaned);
        for (const t of keptNew) {
          void putTransaction(t);
        }
        scheduleDebouncedSyncPush();
      } catch {
        // Ignore malformed native queue JSON safely
      }
    };

    drainPending();
    const onVis = () => {
      if (document.visibilityState === 'visible') drainPending();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [data, enabledCardIds, demoMode, searchIndex]);

  const mergedMerchants = useMemo(
    () => (searchIndex ? getMergedMerchants(searchIndex) : data?.merchants ?? []),
    [searchIndex, data]
  );

  const fallbackCategories = useMemo(
    () => (data ? getSuggestedFallbackCategories(data) : []),
    [data]
  );

  const searchFocused = route.overlay === 'search';
  const prevSearchFocusedRef = useRef(false);

  // Clear query whenever search overlay closes (Done, tab tap, or browser/hardware Back)
  useEffect(() => {
    if (prevSearchFocusedRef.current && !searchFocused && query) {
      setQuery('');
    }
    prevSearchFocusedRef.current = searchFocused;
  }, [searchFocused]);

  const searchResponse = useMemo(() => {
    if (!searchIndex || !state || !query.trim()) {
      return { hits: [], didYouMean: [], unmatched: false };
    }
    return searchWithIndex(searchIndex, query, {
      limit: 8,
      enabledCardIds,
      usedByCapGroup: activeCapUsage,
      channelByMerchant: state.channelByMerchant,
      customAliases: state.customAliases,
    });
  }, [searchIndex, state, query, enabledCardIds, activeCapUsage]);

  const suggestions = searchResponse.hits;
  const didYouMean = searchResponse.didYouMean;

  // Log genuine unmatched queries after a short typing pause
  useEffect(() => {
    if (!searchFocused || !searchIndex || !state) return;
    const trimmed = query.trim();
    const norm = normalizeText(trimmed);
    if (!searchResponse.unmatched || searchResponse.paymentApp || norm.length < 2) return;

    const timer = window.setTimeout(() => {
      setState((prev) => {
        if (!prev) return prev;
        const existing = prev.unmatchedSearches ?? [];
        const filtered = existing.filter((s) => normalizeText(s) !== norm);
        const next = { ...prev, unmatchedSearches: [trimmed, ...filtered].slice(0, 50) };
        saveState(next);
        return next;
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [searchFocused, searchResponse.unmatched, query, searchIndex, state !== null]);

  const popularHits = useMemo(() => {
    if (!searchIndex || !state || !searchFocused) return [];
    const hits: SearchHit[] = [];
    for (const name of POPULAR_SEARCH_NAMES) {
      const res = searchWithIndex(searchIndex, name, {
        limit: 1,
        enabledCardIds,
        usedByCapGroup: activeCapUsage,
        channelByMerchant: state.channelByMerchant,
      });
      if (res.hits[0]) hits.push(res.hits[0]);
    }
    return hits;
  }, [searchIndex, state, searchFocused, enabledCardIds, activeCapUsage]);

  const winnerTintStyle = useMemo(() => {
    if (!data || !state || route.view !== 'result' || !route.categoryId) return undefined;
    const parsedAmount = Number(route.amount ?? '');
    const amount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined;
    const res = rankCards({
      data,
      categoryId: route.categoryId,
      channel: route.channel ?? 'online',
      amount,
      usedByCapGroup: activeCapUsage,
      enabledCardIds,
      merchantName: route.merchantName,
    });
    if (!res.winner) return undefined;
    return {
      '--winner-tint': res.winner.card.theme.to,
    } as Record<string, string>;
  }, [data, state, route, activeCapUsage, enabledCardIds]);

  // Keep <meta name="theme-color"> aligned with active light/dark mode + winner tint
  useEffect(() => {
    const isLight =
      state?.theme === 'light' || ((!state?.theme || state.theme === 'system') && prefersLight);
    const baseHex = isLight ? '#f4f6fb' : '#0a0b10';
    const rawTint = winnerTintStyle?.['--winner-tint'];
    const resolved = rawTint ? mixHex(baseHex, rawTint, 0.16) : baseHex;
    document.querySelectorAll('meta[name="theme-color"]').forEach((el) => {
      el.setAttribute('content', resolved);
    });
  }, [state?.theme, prefersLight, winnerTintStyle]);

  if (loadError) {
    return (
      <main class="app-shell">
        <div class="state-card state-card--avoid">
          <h1>Could not load card data</h1>
          <p>{loadError}</p>
        </div>
      </main>
    );
  }

  if (!data || !state) {
    return <main class="app-shell" aria-busy="true" />;
  }

  const effectiveIsLight =
    state.theme === 'light' || (state.theme === 'system' && prefersLight);

  const openDestination = (dest: {
    label: string;
    categoryId: string;
    merchantName?: string;
    channel: Channel;
    skipRecent?: boolean;
  }) => {
    triggerHaptic(8);
    const nextRoute: AppRouteState = {
      view: 'result',
      label: dest.label,
      categoryId: dest.categoryId,
      merchantName: dest.merchantName,
      channel: dest.channel,
      amount: route.amount,
      overlay: null,
    };

    setQuery('');
    // Replace transient search or cheat-sheet overlay entry so Back lands on the underlying screen
    if (routeRef.current.overlay === 'search' || routeRef.current.overlay === 'cheat-sheet') {
      scrollMapRef.current[getRouteKey(routeRef.current)] = window.scrollY;
      replaceRoute(nextRoute);
      requestAnimationFrame(() => window.scrollTo(0, 0));
    } else {
      pushRoute(nextRoute);
    }

    if (dest.skipRecent) return;

    const recentItem: SavedDestination = {
      label: dest.label,
      categoryId: dest.categoryId,
      merchantName: dest.merchantName,
      defaultChannel: dest.channel,
    };
    updateState((prev) => {
      const filtered = prev.recents.filter(
        (r) => !(r.categoryId === recentItem.categoryId && r.merchantName === recentItem.merchantName)
      );
      return { ...prev, recents: [recentItem, ...filtered].slice(0, 8) };
    });
  };

  const logUnmatchedQuery = (raw: string) => {
    const trimmed = raw.trim();
    const norm = normalizeText(trimmed);
    if (norm.length < 2) return;
    setQuery('');
    updateState((prev) => {
      const existing = prev.unmatchedSearches ?? [];
      const filtered = existing.filter((s) => normalizeText(s) !== norm);
      return { ...prev, unmatchedSearches: [trimmed, ...filtered].slice(0, 50) };
    });
  };

  const handleSelectHit = (hit: SearchHit) => {
    if (hit.merchant) {
      const ch = getChannelsForMerchant(hit.merchant, state.channelByMerchant).activeChannel;
      openDestination({
        label: hit.merchant.name,
        categoryId: hit.categoryId,
        merchantName: hit.merchant.name,
        channel: ch,
      });
    } else {
      openDestination({
        label: hit.label,
        categoryId: hit.categoryId,
        channel: 'online',
      });
    }
  };

  const flushSuggestionsQueue = async () => {
    const cur = stateRef.current;
    const sState = cur?.suggestions ?? getDefaultSuggestionsState();
    const config = getSuggestFormConfig();
    if (!sState.enabled || !config || sState.queue.length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSuggestionsNotice('Offline — queued suggestions will send when back online.');
      return;
    }
    setSuggestionsBusy(true);
    try {
      const res = await sendQueuedSuggestions({
        state: sState,
        config,
        isOnline: true,
      });
      updateStateRaw((prev) => ({
        ...prev,
        suggestions: res.nextState,
      }));
      if (res.sentCount > 0) {
        setSuggestionsNotice(
          `Sent ${res.sentCount} ${res.sentCount === 1 ? 'suggestion' : 'suggestions'}. Thank you!`
        );
      } else if (res.failedCount > 0) {
        setSuggestionsNotice('Could not send right now. Items remain queued.');
      }
    } finally {
      setSuggestionsBusy(false);
    }
  };

  const handlePickFallbackCategory = (
    rawQuery: string,
    cat: CategoryDef,
    shareWord: boolean = false
  ) => {
    const norm = normalizeText(rawQuery);
    if (norm) {
      updateState((prev) => ({
        ...prev,
        customAliases: { ...prev.customAliases, [norm]: cat.id },
      }));
    }
    if (shareWord) {
      const curSug = stateRef.current?.suggestions ?? getDefaultSuggestionsState();
      if (!curSug.enabled) {
        setSuggestionsNotice('Saved locally. Enable "Allow sending suggestions" in Settings to share.');
      } else {
        const res = enqueueSuggestion(curSug, {
          type: 'keyword',
          text: rawQuery,
          categoryId: cat.id,
          appVersion: '1.0.0',
          dataVersion: data.meta.data_version,
        });
        if (res.queued) {
          updateStateRaw((prev) => ({ ...prev, suggestions: res.nextState }));
          setSuggestionsNotice('Queued word suggestion.');
          if (getSuggestFormConfig() && navigator.onLine !== false) {
            void flushSuggestionsQueue();
          }
        } else if (res.reason === 'sensitive') {
          setSuggestionsNotice('Saved locally (skipped sharing: looked like digits/email).');
        } else if (res.reason === 'daily_limit') {
          setSuggestionsNotice('Saved locally (daily limit of 10 suggestions reached).');
        }
      }
    }
    setStandaloneShareWord(false);
    openDestination({
      label: toTitleLabel(rawQuery),
      categoryId: cat.id,
      channel: 'online',
      skipRecent: true,
    });
  };

  const handlePickBestGuess = (rawQuery: string, channel: Channel) => {
    logUnmatchedQuery(rawQuery);
    openDestination({
      label: `${toTitleLabel(rawQuery)} (best guess)`,
      categoryId: 'local_shops',
      channel,
    });
  };

  const handleSelectMerchant = (merchant: MerchantDef) => {
    const ch = getChannelsForMerchant(merchant, state.channelByMerchant).activeChannel;
    openDestination({
      label: merchant.name,
      categoryId: merchant.category,
      merchantName: merchant.name,
      channel: ch,
    });
  };

  const handleSelectCategory = (cat: CategoryDef) => {
    openDestination({
      label: cat.label,
      categoryId: cat.id,
      channel: 'online',
    });
  };

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === 'accepted') {
      setInstallPrompt(null);
      updateState((prev) => ({ ...prev, installHintDismissed: true }));
    }
  };

  const isPinned = Boolean(
    route.view === 'result' &&
      route.categoryId &&
      state.pins.some(
        (p) => p.categoryId === route.categoryId && p.merchantName === route.merchantName
      )
  );

  const staleBannerDate = isDateStale(data.meta.last_verified, data.meta.stale_after_days)
    ? data.meta.last_verified
    : null;

  const showHomeInstallHint =
    !isStandalone && !state.installHintDismissed && (Boolean(installPrompt) || isIos);

  const goHome = () => {
    if (routeRef.current.view === 'home' && !routeRef.current.overlay) return;
    pushRoute(HOME_ROUTE);
  };

  const closeSearch = () => {
    setQuery('');
    closeOverlayOrGoBack();
  };

  const navigateTab = (nextView: Exclude<RouteView, 'result'>) => {
    setQuery('');
    if (routeRef.current.view === nextView) {
      if (routeRef.current.overlay) {
        closeOverlayOrGoBack();
      } else if (nextView !== 'home') {
        pushRoute(HOME_ROUTE);
      }
      return;
    }
    pushRoute({ view: nextView, overlay: null });
  };

  const activeMerchant =
    route.view === 'result' && route.merchantName
      ? mergedMerchants.find((m) => m.name === route.merchantName)
      : undefined;
  const resultCardChannel: 'swipe' | 'online' =
    activeMerchant?.kind === 'shop' && activeMerchant.channels.includes('swipe')
      ? 'swipe'
      : 'online';

  const handleUpdateCard = (updated: UserCard) => {
    if (demoMode) {
      setDemoCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      return;
    }
    const stamped = { ...updated, updatedAt: Date.now() };
    const nextCards = userCardsRef.current.map((c) => (c.id === stamped.id ? stamped : c));
    const nextTombs = tombstonesRef.current.filter(
      (tb) => !(tb.type === 'card' && tb.id === stamped.id)
    );
    userCardsRef.current = nextCards;
    tombstonesRef.current = nextTombs;
    setUserCards(nextCards);
    setTombstones(nextTombs);
    void putUserCard(stamped);
    updateState((prev) => ({
      ...prev,
      enabledCards: { ...prev.enabledCards, [stamped.id]: stamped.active },
      resetDays: stamped.billingDay
        ? { ...prev.resetDays, [stamped.id]: stamped.billingDay }
        : prev.resetDays,
    }));
  };

  const handleArchiveCard = (cardId: string) => {
    if (demoMode) {
      setDemoCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, archivedAt: Date.now() } : c))
      );
      return;
    }
    const target = userCardsRef.current.find((c) => c.id === cardId);
    if (!target) return;
    const archived: UserCard = { ...target, archivedAt: Date.now(), updatedAt: Date.now() };
    const nextCards = userCardsRef.current.map((c) => (c.id === cardId ? archived : c));
    userCardsRef.current = nextCards;
    setUserCards(nextCards);
    void putUserCard(archived);
    scheduleDebouncedSyncPush();
    setUndoToast({
      kind: 'archive',
      cardId,
      message: `Archived ${target.nickname}`,
    });
    setTimeout(() => {
      setUndoToast((cur) => (cur?.kind === 'archive' && cur.cardId === cardId ? null : cur));
    }, 4500);
  };

  const handleRestoreCard = (cardId: string) => {
    if (demoMode) {
      setDemoCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, archivedAt: undefined } : c))
      );
      return;
    }
    const target = userCardsRef.current.find((c) => c.id === cardId);
    if (!target) return;
    const restored: UserCard = { ...target, archivedAt: undefined, updatedAt: Date.now() };
    const nextCards = userCardsRef.current.map((c) => (c.id === cardId ? restored : c));
    userCardsRef.current = nextCards;
    setUserCards(nextCards);
    void putUserCard(restored);
    scheduleDebouncedSyncPush();
  };

  const handleDeleteCardPermanent = (cardId: string) => {
    if (demoMode) {
      setDemoCards((prev) => prev.filter((c) => c.id !== cardId));
      setDemoTransactions((prev) => prev.filter((t) => t.cardId !== cardId));
      return;
    }
    const now = Date.now();
    const deletedTxIds = transactionsRef.current
      .filter((t) => t.cardId === cardId)
      .map((t) => t.id);
    const addedTombs: SyncTombstone[] = [
      { id: cardId, type: 'card', deletedAt: now },
      ...deletedTxIds.map((id): SyncTombstone => ({ id, type: 'transaction', deletedAt: now })),
    ];
    const nextCards = userCardsRef.current.filter((c) => c.id !== cardId);
    const nextTx = transactionsRef.current.filter((t) => t.cardId !== cardId);
    const nextTombs = [
      ...tombstonesRef.current.filter(
        (tb) =>
          !(
            (tb.type === 'card' && tb.id === cardId) ||
            (tb.type === 'transaction' && deletedTxIds.includes(tb.id))
          )
      ),
      ...addedTombs,
    ];
    userCardsRef.current = nextCards;
    transactionsRef.current = nextTx;
    tombstonesRef.current = nextTombs;
    setUserCards(nextCards);
    setTransactions(nextTx);
    setTombstones(nextTombs);
    void deleteUserCardPermanent(cardId, now);
    scheduleDebouncedSyncPush();
  };

  const handleChangeCapUsed = (capId: string, desiredRupees: number) => {
    if (demoMode) return;
    const capDef = data.caps.find((c) => c.id === capId);
    const resetDay = capDef ? resetDaysMap[capDef.card] ?? 1 : 1;
    const todayYmd = getTodayYmdIST();
    const cycle = getStatementCycleForDate(todayYmd, resetDay);
    const pureLedger =
      deriveLedgerCapUsage(
        capDef ? [capDef] : [],
        data.categories,
        userCards,
        transactions,
        [],
        todayYmd
      )[capId] ?? 0;
    const offsetPaise = rupeesToPaise(desiredRupees - pureLedger);
    const nextEntry: CapAdjustmentEntry = {
      capId,
      cycleKey: cycle.cycleKey,
      usedPaise: offsetPaise,
      updatedAt: Date.now(),
    };
    const nextAdj = [...capAdjustmentsRef.current.filter((a) => a.capId !== capId), nextEntry];
    const nextTombs = tombstonesRef.current.filter(
      (tb) => !(tb.type === 'capAdjustment' && tb.id === capId)
    );
    capAdjustmentsRef.current = nextAdj;
    tombstonesRef.current = nextTombs;
    setCapAdjustments(nextAdj);
    setTombstones(nextTombs);
    void putCapAdjustment(nextEntry);
    scheduleDebouncedSyncPush();
  };

  const openFirstSyncDecisionSheet = (
    remotePayload: CardPickBackupPayload,
    wasEncrypted: boolean,
    meta: { id: string; modifiedTime: string },
    email?: string
  ) => {
    const localCardsCount = userCardsRef.current.length;
    const localTxCount = transactionsRef.current.length;
    if (localCardsCount > 0 || localTxCount > 0) {
      setFirstSyncState({
        step: 'choose_both',
        email,
        localCardsCount,
        localTxCount,
        remoteCardsCount: remotePayload.cards.length,
        remoteTxCount: remotePayload.transactions.length,
        remoteWasEncrypted: wasEncrypted,
        remoteFileId: meta.id,
        remoteModifiedTime: meta.modifiedTime,
        remotePayload,
      });
    } else {
      setFirstSyncState({
        step: 'confirm_restore_empty',
        email,
        remoteCardsCount: remotePayload.cards.length,
        remoteTxCount: remotePayload.transactions.length,
        remoteWasEncrypted: wasEncrypted,
        remoteFileId: meta.id,
        remoteModifiedTime: meta.modifiedTime,
        remotePayload,
      });
    }
  };

  const executeGoogleSignIn = async () => {
    if (!isRegisteredGoogleOrigin()) {
      setSyncError(GOOGLE_AUTH_MESSAGES.disallowedOrigin);
      return;
    }
    if (isEmbeddedWebView() && !canUseGoogleSignInInCurrentEnv()) {
      setSyncError(GOOGLE_AUTH_MESSAGES.embeddedWebView);
      return;
    }
    setSyncBusy(true);
    setSyncError(null);
    setSyncNotice(null);
    try {
      const session = await requestGoogleAccessToken({ silent: false });
      const email = await fetchGoogleUserEmail(session.accessToken);
      const drive = new GoogleDriveClient(
        () => Promise.resolve(getInMemoryAuthSession()?.accessToken ?? session.accessToken)
      );
      const fileMeta = await drive.findBackupFile();
      if (!fileMeta) {
        pendingFirstEncryptRef.current = null;
        setFirstSyncState({
          step: 'setup_new',
          email,
          localCardsCount: userCardsRef.current.length,
          localTxCount: transactionsRef.current.length,
        });
      } else {
        const { meta, content } = await drive.readFile(fileMeta.id);
        const preview = parseBackupText(content);
        if (!preview.valid) {
          setSyncError('Drive backup file is damaged or invalid.');
          return;
        }
        if (preview.isEncrypted && preview.rawObject) {
          pendingFirstEncryptRef.current = {
            meta,
            rawObject: preview.rawObject,
            email,
          };
          setFirstSyncState({ step: 'need_unlock', email });
        } else if (preview.payload) {
          openFirstSyncDecisionSheet(preview.payload, false, meta, email);
        }
      }
    } catch (err) {
      const mapped = mapSyncErrorMessage(err);
      if (mapped.kind === 'unknown') {
        recordDiagnosticError('SIGN_IN', err instanceof Error ? err.message : 'Sign-in error');
      }
      setSyncError(mapped.message);
    } finally {
      setSyncBusy(false);
    }
  };

  const handleStartGoogleSignIn = () => {
    if (!isRegisteredGoogleOrigin()) {
      setSyncError(GOOGLE_AUTH_MESSAGES.disallowedOrigin);
      return;
    }
    if (isEmbeddedWebView() && !canUseGoogleSignInInCurrentEnv()) {
      setSyncError(GOOGLE_AUTH_MESSAGES.embeddedWebView);
      return;
    }
    if (isGoogleTestingMode() && !stateRef.current?.hideGoogleTestingNotice) {
      setTestingGuidanceOpen(true);
      return;
    }
    void executeGoogleSignIn();
  };

  const handleUnlockFirstSync = async (passphrase: string) => {
    const pending = pendingFirstEncryptRef.current;
    if (!pending) return;
    setSyncBusy(true);
    try {
      const payload = await decryptBackupJson(pending.rawObject, passphrase);
      syncPassphraseRef.current = passphrase;
      pendingFirstEncryptRef.current = null;
      openFirstSyncDecisionSheet(payload, true, pending.meta, pending.email);
    } catch {
      setFirstSyncState((cur) =>
        cur?.step === 'need_unlock'
          ? {
              ...cur,
              error: 'Wrong passphrase or damaged backup file. Local data was not changed.',
            }
          : cur
      );
    } finally {
      setSyncBusy(false);
    }
  };

  const handleConfirmSetupNew = async (passphrase?: string) => {
    if (firstSyncState?.step !== 'setup_new') return;
    setSyncBusy(true);
    setSyncError(null);
    try {
      let session = getInMemoryAuthSession();
      if (!session) {
        session = await requestGoogleAccessToken({ silent: false });
      }
      const drive = new GoogleDriveClient(() => Promise.resolve(session!.accessToken));
      syncPassphraseRef.current = passphrase;
      const curState = stateRef.current!;
      const devId = curState.sync?.deviceId ?? defaultDeviceId();
      const localPayload = buildBackupPayload({
        cards: userCardsRef.current,
        transactions: transactionsRef.current,
        capAdjustments: capAdjustmentsRef.current,
        tombstones: tombstonesRef.current,
        deviceId: devId,
        settings: curState,
      });
      const text = await serializePayloadForDrive(localPayload, passphrase);
      const meta = await drive.createFile('cardpick-backup.json', text);
      updateStateRaw((prev) => ({
        ...prev,
        sync: {
          enabled: true,
          deviceId: devId,
          email: firstSyncState.email ?? prev.sync?.email,
          lastSyncedAt: Date.now(),
          encrypted: Boolean(passphrase),
          remoteFileId: meta.id,
          remoteModifiedTime: meta.modifiedTime,
        },
      }));
      setSyncStatus('synced');
      setFirstSyncState(null);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Could not create Drive backup.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleConfirmRestoreEmpty = async () => {
    if (firstSyncState?.step !== 'confirm_restore_empty') return;
    setSyncBusy(true);
    try {
      const snap = makePreSyncSnapshot(
        userCardsRef.current,
        transactionsRef.current,
        capAdjustmentsRef.current,
        tombstonesRef.current
      );
      await savePreSyncSnapshot(snap);
      setPreSyncCreatedAt(snap.createdAt);

      const devId = stateRef.current?.sync?.deviceId ?? defaultDeviceId();
      await applyLocalPayloadToUi(firstSyncState.remotePayload, {
        enabled: true,
        deviceId: devId,
        email: firstSyncState.email,
        lastSyncedAt: Date.now(),
        encrypted: firstSyncState.remoteWasEncrypted,
        remoteFileId: firstSyncState.remoteFileId,
        remoteModifiedTime: firstSyncState.remoteModifiedTime,
      });
      setSyncStatus('synced');
      setFirstSyncState(null);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Could not restore Drive backup.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleConfirmFirstSyncStrategy = async (
    strategy: FirstSyncStrategy,
    newPassphrase?: string
  ) => {
    if (firstSyncState?.step !== 'choose_both') return;
    setSyncBusy(true);
    setSyncError(null);
    try {
      let session = getInMemoryAuthSession();
      if (!session) {
        session = await requestGoogleAccessToken({ silent: false });
      }
      const drive = new GoogleDriveClient(() => Promise.resolve(session!.accessToken));
      const curState = stateRef.current!;
      const devId = curState.sync?.deviceId ?? defaultDeviceId();
      const effectivePass = newPassphrase ?? syncPassphraseRef.current;
      if (newPassphrase) syncPassphraseRef.current = newPassphrase;

      if (strategy === 'use_drive' || strategy === 'merge') {
        const snap = makePreSyncSnapshot(
          userCardsRef.current,
          transactionsRef.current,
          capAdjustmentsRef.current,
          tombstonesRef.current
        );
        await savePreSyncSnapshot(snap);
        setPreSyncCreatedAt(snap.createdAt);
      }

      const localPayload = buildBackupPayload({
        cards: userCardsRef.current,
        transactions: transactionsRef.current,
        capAdjustments: capAdjustmentsRef.current,
        tombstones: tombstonesRef.current,
        deviceId: devId,
        settings: curState,
      });

      if (strategy === 'use_drive') {
        await applyLocalPayloadToUi(firstSyncState.remotePayload, {
          enabled: true,
          deviceId: devId,
          email: firstSyncState.email,
          lastSyncedAt: Date.now(),
          encrypted: firstSyncState.remoteWasEncrypted,
          remoteFileId: firstSyncState.remoteFileId,
          remoteModifiedTime: firstSyncState.remoteModifiedTime,
        });
      } else if (strategy === 'keep_phone') {
        const pushed = await drive.updateFile(
          firstSyncState.remoteFileId,
          await serializePayloadForDrive(localPayload, effectivePass)
        );
        updateStateRaw((prev) => ({
          ...prev,
          sync: {
            enabled: true,
            deviceId: devId,
            email: firstSyncState.email,
            lastSyncedAt: Date.now(),
            encrypted: Boolean(effectivePass),
            remoteFileId: pushed.id,
            remoteModifiedTime: pushed.modifiedTime,
          },
        }));
      } else {
        const mergedRes = mergeSyncPayloads(localPayload, firstSyncState.remotePayload);
        const pushed = await pushBackupWithRetry(drive, mergedRes.merged, {
          knownFileId: firstSyncState.remoteFileId,
          knownModifiedTime: firstSyncState.remoteModifiedTime,
          passphrase: effectivePass,
        });
        await applyLocalPayloadToUi(pushed.mergedPayload, {
          enabled: true,
          deviceId: devId,
          email: firstSyncState.email,
          lastSyncedAt: Date.now(),
          encrypted: Boolean(effectivePass) || firstSyncState.remoteWasEncrypted,
          remoteFileId: pushed.meta.id,
          remoteModifiedTime: pushed.meta.modifiedTime,
        });
      }

      setSyncStatus('synced');
      setFirstSyncState(null);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Sync setup failed.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handlePassphraseSubmit = async (pass: string) => {
    if (!passphrasePrompt) return;
    if (passphrasePrompt.mode === 'unlock') {
      await performSync({ interactive: true, overridePassphrase: pass });
      return;
    }

    setSyncBusy(true);
    setSyncError(null);
    try {
      let session = getInMemoryAuthSession();
      if (!session) {
        session = await requestGoogleAccessToken({ silent: false });
      }
      const drive = new GoogleDriveClient(() => Promise.resolve(session!.accessToken));
      const curState = stateRef.current!;
      const localPayload = buildBackupPayload({
        cards: userCardsRef.current,
        transactions: transactionsRef.current,
        capAdjustments: capAdjustmentsRef.current,
        tombstones: tombstonesRef.current,
        deviceId: curState.sync?.deviceId ?? defaultDeviceId(),
        settings: curState,
      });
      const previousPass = syncPassphraseRef.current;
      const nextPass = passphrasePrompt.mode === 'enable_encryption' ? pass : undefined;
      syncPassphraseRef.current = nextPass;
      const pushed = await pushBackupWithRetry(drive, localPayload, {
        knownFileId: curState.sync?.remoteFileId,
        knownModifiedTime: curState.sync?.remoteModifiedTime,
        passphrase: nextPass,
        readPassphrase: previousPass,
      });
      updateStateRaw((prev) => ({
        ...prev,
        sync: {
          enabled: true,
          deviceId: prev.sync?.deviceId ?? defaultDeviceId(),
          email: prev.sync?.email,
          lastSyncedAt: Date.now(),
          encrypted: Boolean(nextPass),
          remoteFileId: pushed.meta.id,
          remoteModifiedTime: pushed.meta.modifiedTime,
        },
      }));
      setSyncStatus('synced');
      setPassphrasePrompt(null);
      setSyncNotice(
        nextPass ? 'Drive backup is now encrypted.' : 'Drive backup encryption turned off.'
      );
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Could not update encryption.');
      setPassphrasePrompt(null);
    } finally {
      setSyncBusy(false);
    }
  };

  const handleUndoLastSync = async () => {
    const snap = await loadPreSyncSnapshot();
    if (!snap) {
      setPreSyncCreatedAt(undefined);
      setSyncNotice('No recent pre-sync snapshot available.');
      return;
    }
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    userCardsRef.current = snap.cards;
    transactionsRef.current = snap.transactions;
    capAdjustmentsRef.current = snap.capAdjustments;
    tombstonesRef.current = snap.tombstones;
    setUserCards(snap.cards);
    setTransactions(snap.transactions);
    setCapAdjustments(snap.capAdjustments);
    setTombstones(snap.tombstones);
    await replaceAllDbData({
      cards: snap.cards,
      transactions: snap.transactions,
      capAdjustments: snap.capAdjustments,
      tombstones: snap.tombstones,
    });
    await clearPreSyncSnapshot();
    setPreSyncCreatedAt(undefined);
    setSyncNotice('Restored phone data from before last sync.');
  };

  const handleConfirmSignOut = async (keepLocalData: boolean) => {
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    setSyncBusy(true);
    try {
      await revokeGoogleToken();
      syncPassphraseRef.current = undefined;
      if (!keepLocalData) {
        userCardsRef.current = [];
        transactionsRef.current = [];
        capAdjustmentsRef.current = [];
        tombstonesRef.current = [];
        setUserCards([]);
        setTransactions([]);
        setCapAdjustments([]);
        setTombstones([]);
        await replaceAllDbData({
          cards: [],
          transactions: [],
          capAdjustments: [],
          tombstones: [],
        });
        await clearPreSyncSnapshot();
        setPreSyncCreatedAt(undefined);
        updateStateRaw((prev) => ({
          ...prev,
          pins: [],
          recents: [],
          customAliases: {},
          unmatchedSearches: [],
          channelByMerchant: {},
          sync: {
            enabled: false,
            deviceId: prev.sync?.deviceId ?? defaultDeviceId(),
          },
        }));
      } else {
        updateStateRaw((prev) => ({
          ...prev,
          sync: {
            enabled: false,
            deviceId: prev.sync?.deviceId ?? defaultDeviceId(),
          },
        }));
      }
      setSyncStatus('idle');
      setSyncError(null);
      setSyncNotice('Signed out of Google sync.');
      setSignOutSheetOpen(false);
    } finally {
      setSyncBusy(false);
    }
  };

  const handleConfirmDeleteDriveBackup = async () => {
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    setSyncBusy(true);
    setSyncError(null);
    try {
      let session = getInMemoryAuthSession();
      if (!session) {
        session = await requestGoogleAccessToken({ silent: false });
      }
      const drive = new GoogleDriveClient(() => Promise.resolve(session!.accessToken));
      const meta = await drive.findBackupFile();
      if (meta) {
        await drive.deleteFile(meta.id);
      }
      syncPassphraseRef.current = undefined;
      updateStateRaw((prev) => ({
        ...prev,
        sync: {
          enabled: false,
          deviceId: prev.sync?.deviceId ?? defaultDeviceId(),
        },
      }));
      setSyncStatus('idle');
      setDeleteDriveSheetOpen(false);
      setSyncNotice('Deleted your Drive backup file.');
    } catch (err) {
      setDeleteDriveSheetOpen(false);
      setSyncError(err instanceof Error ? err.message : 'Could not delete Drive backup.');
    } finally {
      setSyncBusy(false);
    }
  };

  const selectedDetailCard =
    route.overlay === 'card-detail' && route.cardId
      ? activeCards.find((c) => c.id === route.cardId) ?? null
      : null;
  const selectedDetailRuntime =
    selectedDetailCard
      ? data.cards.find((c) => c.id === selectedDetailCard.id) ?? null
      : null;

  return (
    <div
      class={`app-shell ${route.view === 'result' && route.categoryId ? 'has-winner-tint' : ''}`}
      style={winnerTintStyle}
    >
      {dataUpdateReady && (
        <div class="toast" role="status">
          <span>{COPY.pwa.updateReady}</span>
          <button
            type="button"
            class="btn btn--primary btn--compact"
            onClick={() => window.location.reload()}
          >
            {COPY.pwa.reload}
          </button>
        </div>
      )}

      {exitToast && (
        <div class="toast" role="status">
          <span>{COPY.pwa.pressBackAgain}</span>
        </div>
      )}

      {undoToast && (
        <div class="toast" role="status">
          <span>{undoToast.message}</span>
          <button
            type="button"
            class="btn btn--surface btn--compact"
            onClick={() => {
              if (undoToast.kind === 'cap') {
                updateState((prev) => ({
                  ...prev,
                  capUsage: {
                    ...prev.capUsage,
                    [undoToast.capGroup]: {
                      used: undoToast.prevUsed,
                      cycleKey: undoToast.cycleKey,
                    },
                  },
                }));
              } else if (undoToast.kind === 'archive') {
                const archived = userCardsRef.current.find((u) => u.id === undoToast.cardId);
                if (archived) {
                  const restored: UserCard = { ...archived, archivedAt: undefined, updatedAt: Date.now() };
                  const nextCards = userCardsRef.current.map((c) =>
                    c.id === restored.id ? restored : c
                  );
                  userCardsRef.current = nextCards;
                  setUserCards(nextCards);
                  void putUserCard(restored);
                  scheduleDebouncedSyncPush();
                }
              } else if (undoToast.kind === 'delete-tx') {
                const restoredTx = { ...undoToast.tx, updatedAt: Date.now() };
                const nextTx = [...transactionsRef.current, restoredTx];
                const nextTombs = tombstonesRef.current.filter(
                  (tb) => !(tb.type === 'transaction' && tb.id === restoredTx.id)
                );
                transactionsRef.current = nextTx;
                tombstonesRef.current = nextTombs;
                setTransactions(nextTx);
                setTombstones(nextTombs);
                void putTransaction(restoredTx);
                scheduleDebouncedSyncPush();
              }
              setUndoToast(null);
            }}
          >
            <UndoIcon size={15} />
            <span>{COPY.result.undo}</span>
          </button>
        </div>
      )}

      {appHidden && Boolean(state.appLock?.enabled) && !isLocked && <PrivacyCurtain />}

      {isLocked && state.appLock?.enabled && (
        <LockScreen
          onVerify={async (pin) => {
            if (!state.appLock) return true;
            const ok = await verifyPin(pin, state.appLock);
            if (ok) {
              hiddenAtRef.current = null;
              setIsLocked(false);
            }
            return ok;
          }}
        />
      )}

      <div class="app-frame">
        {route.view !== 'result' && (
          <header class="brand-bar">
            <button
              type="button"
              class="brand-bar__logo"
              aria-label="CardPick home"
              onClick={goHome}
            >
              <BrandLogo size={24} />
              <span class="brand-bar__title">{COPY.appName}</span>
            </button>

            <div class="brand-bar__right">
              {isOffline && (
                <span class="offline-pill" role="status">
                  <WifiOffIcon size={13} />
                  <span>{COPY.pwa.offline}</span>
                </span>
              )}
              {userCards.some((c) => !c.archivedAt) && (
                <>
                  <button
                    type="button"
                    class="icon-btn"
                    style={{ position: 'relative' }}
                    aria-label={
                      appAlerts.length > 0
                        ? `Notifications (${appAlerts.length})`
                        : 'Notifications'
                    }
                    title="Notifications"
                    onClick={() => setNotifOpen(true)}
                  >
                    <BellIcon size={18} />
                    {appAlerts.some((a) => a.severity === 'high' || a.severity === 'medium') && (
                      <span
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          top: '8px',
                          right: '8px',
                          width: '7px',
                          height: '7px',
                          borderRadius: '999px',
                          background: appAlerts.some((a) => a.severity === 'high')
                            ? '#F43F5E'
                            : '#F59E0B',
                        }}
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    class="icon-btn"
                    aria-label="Gemini AI assistant"
                    title="Gemini AI assistant"
                    onClick={() => setGeminiOpen(true)}
                  >
                    <SparkleIcon size={18} />
                  </button>
                  <button
                    type="button"
                    class="icon-btn"
                    aria-label="Log transaction"
                    title="Log transaction"
                    onClick={() => {
                      setLogInitial(null);
                      openOverlay('log-tx');
                    }}
                  >
                    <PlusIcon size={18} />
                  </button>
                </>
              )}
              <button
                type="button"
                class={`icon-btn ${state.privacyMode ? 'is-pinned' : ''}`}
                aria-label={state.privacyMode ? 'Show amounts and last 4' : 'Hide amounts and last 4'}
                title={state.privacyMode ? 'Show amounts and last 4' : 'Hide amounts and last 4'}
                aria-pressed={Boolean(state.privacyMode)}
                onClick={() =>
                  updateState((prev) => ({
                    ...prev,
                    privacyMode: !prev.privacyMode,
                  }))
                }
              >
                <EyeOffIcon size={18} />
              </button>
              <button
                type="button"
                class="icon-btn"
                aria-label={effectiveIsLight ? 'Switch to dark theme' : 'Switch to light theme'}
                onClick={() =>
                  updateState((prev) => ({
                    ...prev,
                    theme: effectiveIsLight ? 'dark' : 'light',
                  }))
                }
              >
                {effectiveIsLight ? <MoonIcon size={18} /> : <SunIcon size={18} />}
              </button>
            </div>
          </header>
        )}

        <main class="app-main">
          {demoMode && (
            <div class="callout callout--warn demo-mode-banner" role="status">
              <AlertIcon size={16} class="callout__icon" />
              <span>{DEMO_BANNER_TEXT}</span>
              <button
                type="button"
                class="btn btn--surface btn--compact"
                onClick={exitDemoMode}
              >
                Exit demo
              </button>
            </div>
          )}

          {route.view === 'home' && (() => {
            const checklistComplete =
              activeCards.filter((c) => !c.archivedAt).length > 0 &&
              activeCards.some((c) => !c.archivedAt && c.limit > 0 && Boolean(c.billingDay)) &&
              activeTransactions.length > 0;
            const helperBlock = resolveHomeHelperBlock({
              demoMode,
              onboardingOpen,
              checklistComplete,
              setupChecklistDismissed: Boolean(state.setupChecklistDismissed),
              homeCoachMarksDone: Boolean(state.homeCoachMarksDone),
              hasTip: Boolean(rotatingTip),
            });
            return (
            <HomeView
              data={data}
              userCards={activeCards}
              transactionsCount={activeTransactions.length}
              insightsSummary={insightsSummary}
              showBackupReminder={
                !demoMode &&
                shouldShowBackupReminder(
                  activeTransactions.length,
                  activeCards,
                  state.lastBackupAt,
                  Date.now(),
                  state.firstUsedAt
                )
              }
              showSetupChecklist={helperBlock === 'checklist'}
              showCoachMarks={helperBlock === 'coach'}
              capNudges={capNudges}
              capCardMissingStatement={capCardMissingStatement}
              showNotBackedUp={hasUnsyncedChanges}
              syncBusy={syncBusy}
              onBackupNow={() => void performSync({ interactive: true })}
              rotatingTip={helperBlock === 'tip' ? rotatingTip : null}
              onDismissTip={(tipKey) =>
                updateStateRaw((prev) => ({
                  ...prev,
                  dismissedTipKeys: {
                    ...(prev.dismissedTipKeys ?? {}),
                    [tipKey]: Date.now(),
                  },
                }))
              }
              privacyMode={Boolean(state.privacyMode)}
              enabledCards={enabledCardsMap}
              activeCapUsage={activeCapUsage}
              channelByMerchant={state.channelByMerchant}
              staleBannerDate={staleBannerDate}
              pins={state.pins}
              recents={state.recents}
              showInstallHint={showHomeInstallHint}
              isIos={isIos}
              onOpenLogSpend={() => {
                setLogInitial(null);
                openOverlay('log-tx');
              }}
              onDismissSetupChecklist={() =>
                updateStateRaw((prev) => ({ ...prev, setupChecklistDismissed: true }))
              }
              onDismissCoachMarks={() =>
                updateStateRaw((prev) => ({ ...prev, homeCoachMarksDone: true }))
              }
              onTryDemo={!demoMode ? enterDemoMode : undefined}
              onSelectQuick={(pick) => {
                const found = findDestinationByQuery(
                  data,
                  pick.query,
                  searchIndex ?? undefined,
                  state.customAliases
                );
                if (!found) return;
                const ch = found.merchant
                  ? getChannelsForMerchant(found.merchant, state.channelByMerchant).activeChannel
                  : ('online' as Channel);
                openDestination({
                  label: found.merchant?.name ?? found.category.label,
                  categoryId: found.category.id,
                  merchantName: found.merchant?.name,
                  channel: pick.channel ?? ch,
                });
              }}
              onSelectSaved={(item) => {
                const merchant = item.merchantName
                  ? mergedMerchants.find((m) => m.name === item.merchantName)
                  : undefined;
                const ch = merchant
                  ? getChannelsForMerchant(merchant, state.channelByMerchant).activeChannel
                  : item.defaultChannel;
                openDestination({
                  label: item.label,
                  categoryId: item.categoryId,
                  merchantName: item.merchantName,
                  channel: ch,
                });
              }}
              onOpenCardDetails={(card: CardDef) => {
                openOverlay('card-detail', card.id);
              }}
              onOpenAddCard={() => openOverlay('add-card')}
              onOpenInsights={() => pushRoute({ view: 'insights', overlay: null })}
              onOpenSettings={() => pushRoute({ view: 'settings', overlay: null })}
              onDismissBackupReminder={() =>
                updateState((prev) => ({ ...prev, lastBackupAt: Date.now() }))
              }
              onInstallClick={handleInstallClick}
              onDismissInstallHint={() =>
                updateState((prev) => ({ ...prev, installHintDismissed: true }))
              }
            />
            );
          })()}

          {route.view === 'result' && !route.categoryId && route.paymentApp && (
            <div class="result-view">
              <div class="result-header">
                <button
                  type="button"
                  class="icon-btn"
                  aria-label={COPY.nav.home}
                  onClick={closeOverlayOrGoBack}
                >
                  <ArrowLeftIcon size={18} />
                </button>
                <div class="result-header__title-wrap">
                  <h1 class="result-title">{route.paymentApp}</h1>
                  <p class="result-category">Payment app</p>
                </div>
              </div>
              <div class="fallback-card payment-app-card">
                <p class="fallback-card__msg">
                  {searchIndex?.paymentAppMessage ??
                    'That is a payment app, not a shop. Tell me what you are paying for, for example groceries, a bill or a friend.'}
                </p>
                <div class="fallback-chips">
                  {fallbackCategories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      class="fallback-chip"
                      onClick={() => handleSelectCategory(cat)}
                    >
                      <span>{cat.label}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  class="btn btn--surface btn--small fallback-browse-btn"
                  onClick={() => pushRoute({ view: 'browse', overlay: null })}
                >
                  {COPY.search.browseAll}
                </button>
              </div>
            </div>
          )}

          {route.view === 'result' && !route.categoryId && !route.paymentApp && route.label && (
            <div class="result-view">
              <div class="result-header">
                <button
                  type="button"
                  class="icon-btn"
                  aria-label={COPY.nav.home}
                  onClick={closeOverlayOrGoBack}
                >
                  <ArrowLeftIcon size={18} />
                </button>
                <div class="result-header__title-wrap">
                  <h1 class="result-title">{toTitleLabel(route.label)}</h1>
                  <p class="result-category">Not found</p>
                </div>
              </div>
              <div class="fallback-card">
                <div class="fallback-card__illus" aria-hidden="true">
                  <svg width="48" height="48" viewBox="0 0 64 64" fill="none">
                    <circle cx="29" cy="29" r="16" stroke="currentColor" stroke-opacity="0.4" stroke-width="2.5" />
                    <path d="M41 41l12 12" stroke="var(--signal)" stroke-width="3" stroke-linecap="round" />
                    <path d="M29 22v6M29 33h.01" stroke="currentColor" stroke-opacity="0.65" stroke-width="2.5" stroke-linecap="round" />
                  </svg>
                </div>
                <p class="fallback-card__msg">{searchIndex?.fallbackMessage}</p>
                {homePersonalization && (
                  <button
                    type="button"
                    class="fallback-guess-btn"
                    onClick={() => handlePickBestGuess(route.label!, route.channel ?? 'online')}
                  >
                    <span class="fallback-guess-btn__top">
                      <span class="fallback-guess-btn__badge">{COPY.search.bestGuessLabel}</span>
                      <span class="fallback-guess-btn__rate tabular">
                        <i
                          class="winner-dot"
                          style={{ background: homePersonalization.bestGuess.accent }}
                          aria-hidden="true"
                        />
                        {homePersonalization.bestGuess.title}
                      </span>
                    </span>
                    <span class="fallback-guess-btn__sub">{homePersonalization.bestGuess.subtitle}</span>
                  </button>
                )}
                <p class="fallback-card__hint">{COPY.search.pickCategoryHint}</p>
                <label class="sync-check-row fallback-share-row" for="fallback-share-word-toggle">
                  <input
                    id="fallback-share-word-toggle"
                    type="checkbox"
                    checked={standaloneShareWord}
                    onChange={(e) => setStandaloneShareWord(e.currentTarget.checked)}
                  />
                  <span>Share this word to help improve CardPick</span>
                </label>
                <div class="fallback-chips">
                  {fallbackCategories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      class="fallback-chip"
                      onClick={() =>
                        handlePickFallbackCategory(route.label!, cat, standaloneShareWord)
                      }
                    >
                      <span>{cat.label}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  class="btn btn--surface btn--small fallback-browse-btn"
                  onClick={() => pushRoute({ view: 'browse', overlay: null })}
                >
                  {COPY.search.browseAll}
                </button>
              </div>
            </div>
          )}

          {route.view === 'result' && route.categoryId && (
            <ResultView
              data={data}
              userCards={activeCards}
              transactions={activeTransactions}
              privacyMode={Boolean(state.privacyMode)}
              categoryId={route.categoryId}
              merchantName={route.merchantName}
              titleLabel={route.label}
              searchNote={searchIndex ? getSearchNote(searchIndex, route.merchantName) : undefined}
              cardChannel={resultCardChannel}
              activeChannel={route.channel ?? 'online'}
              amountText={route.amount ?? ''}
              usedByCapGroup={activeCapUsage}
              enabledCards={enabledCardsMap}
              isPinned={isPinned}
              whyOpen={route.overlay === 'why'}
              onOpenWhy={() => openOverlay('why')}
              onCloseWhy={closeOverlayOrGoBack}
              onChannelChange={(ch) => {
                replaceRoute({ ...routeRef.current, channel: ch });
                if (route.merchantName) {
                  const mName = route.merchantName;
                  updateState((prev) => ({
                    ...prev,
                    channelByMerchant: { ...prev.channelByMerchant, [mName]: ch },
                  }));
                }
              }}
              onAmountChange={(amt) => {
                replaceRoute({ ...routeRef.current, amount: amt });
              }}
              onOpenLogSpend={(initial) => {
                setLogInitial(initial);
                openOverlay('log-tx');
              }}
              onOpenAddCard={() => openOverlay('add-card')}
              onOpenWrongRule={(info) => setWrongRuleReport(info)}
              onTogglePin={() => {
                if (!route.categoryId) return;
                updateState((prev) => {
                  const exists = prev.pins.some(
                    (p) =>
                      p.categoryId === route.categoryId &&
                      p.merchantName === route.merchantName
                  );
                  if (exists) {
                    return {
                      ...prev,
                      pins: prev.pins.filter(
                        (p) =>
                          !(
                            p.categoryId === route.categoryId &&
                            p.merchantName === route.merchantName
                          )
                      ),
                    };
                  }
                  return {
                    ...prev,
                    pins: [
                      {
                        label: route.label ?? route.merchantName ?? route.categoryId ?? '',
                        categoryId: route.categoryId!,
                        merchantName: route.merchantName,
                        defaultChannel: route.channel ?? 'online',
                      },
                      ...prev.pins,
                    ],
                  };
                });
              }}
              onBackHome={closeOverlayOrGoBack}
            />
          )}

          {route.view === 'browse' && (
            <BrowseView
              data={data}
              enabledCards={enabledCardsMap}
              activeCapUsage={activeCapUsage}
              channelByMerchant={state.channelByMerchant}
              cheatOpen={route.overlay === 'cheat-sheet'}
              onOpenCheat={() => openOverlay('cheat-sheet')}
              onCloseCheat={closeOverlayOrGoBack}
              onSelectCategory={handleSelectCategory}
              onSelectMerchant={handleSelectMerchant}
            />
          )}

          {route.view === 'cards' && (
            <CardsView
              userCards={activeCards}
              runtimeCards={data.cards}
              caps={data.caps}
              transactions={activeTransactions}
              activeCapUsage={activeCapUsage}
              privacyMode={Boolean(state.privacyMode)}
              syncEnabled={Boolean(state.sync?.enabled)}
              syncStatus={syncStatus}
              lastSyncedAt={state.sync?.lastSyncedAt}
              hasUnsyncedChanges={hasUnsyncedChanges}
              syncBusy={syncBusy}
              onSyncRetry={() => void performSync({ interactive: true })}
              onSyncReconnect={() => void performSync({ interactive: true })}
              onOpenCard={(cardId) => openOverlay('card-detail', cardId)}
              onOpenAddCard={() => openOverlay('add-card')}
              onOpenSmsImport={() => setSmsImportOpen(true)}
              onUpdateCard={handleUpdateCard}
              onRestoreCard={handleRestoreCard}
              onDeleteCardPermanent={handleDeleteCardPermanent}
              onChangeCapUsed={handleChangeCapUsed}
            />
          )}

          {route.view === 'insights' && (
            <InsightsView
              userCards={activeCards}
              transactions={activeTransactions}
              categories={data.categories}
              cycleArchives={state.cycleArchives ?? []}
              autoArchiveEndedCycles={Boolean(state.autoArchiveEndedCycles)}
              privacyMode={Boolean(state.privacyMode)}
              onOpenTransactions={() => pushRoute({ view: 'transactions', overlay: null })}
              onOpenLogNew={() => {
                setLogInitial(null);
                openOverlay('log-tx');
              }}
              onOpenCard={(cardId) => openOverlay('card-detail', cardId)}
              onArchiveEndedCycles={() => {
                const res = archiveEndedCycles(
                  userCardsRef.current,
                  transactionsRef.current,
                  stateRef.current?.cycleArchives ?? [],
                  getTodayYmdIST()
                );
                if (res.archivedTxCount === 0) return;
                const now = Date.now();
                const rmIds = new Set(res.removedTransactions.map((t) => t.id));
                const nextTombs = [
                  ...tombstonesRef.current.filter(
                    (tb) => !(tb.type === 'transaction' && rmIds.has(tb.id))
                  ),
                  ...res.removedTransactions.map((t) => ({
                    id: t.id,
                    type: 'transaction' as const,
                    deletedAt: now,
                  })),
                ];
                transactionsRef.current = res.nextTransactions;
                tombstonesRef.current = nextTombs;
                setTransactions(res.nextTransactions);
                setTombstones(nextTombs);
                for (const t of res.removedTransactions) {
                  void deleteTransaction(t.id, now);
                }
                updateState((prev) => ({ ...prev, cycleArchives: res.nextArchives }));
                scheduleDebouncedSyncPush();
                triggerHaptic(10);
              }}
              onToggleAutoArchive={(enabled) => {
                updateState((prev) => ({ ...prev, autoArchiveEndedCycles: enabled }));
              }}
            />
          )}

          {route.view === 'transactions' && (
            <TransactionsView
              userCards={activeCards}
              transactions={activeTransactions}
              categories={data.categories}
              possibleDuplicates={
                deduplicateSmsTransactions(
                  activeTransactions,
                  state.dismissedDuplicatePairs ?? []
                ).possibleDuplicates
              }
              privacyMode={Boolean(state.privacyMode)}
              onEditTransaction={(tx) => {
                setLogInitial({ editingTx: tx });
                openOverlay('log-tx');
              }}
              onDismissDuplicatePair={(pairKey) => {
                updateState((prev) => ({
                  ...prev,
                  dismissedDuplicatePairs: [
                    ...(prev.dismissedDuplicatePairs ?? []).filter((k) => k !== pairKey),
                    pairKey,
                  ].slice(-100),
                }));
              }}
              onDeleteTransaction={(tx) => {
                const now = Date.now();
                const nextTx = transactionsRef.current.filter((t) => t.id !== tx.id);
                const nextTombs = [
                  ...tombstonesRef.current.filter(
                    (tb) => !(tb.type === 'transaction' && tb.id === tx.id)
                  ),
                  { id: tx.id, type: 'transaction' as const, deletedAt: now },
                ];
                transactionsRef.current = nextTx;
                tombstonesRef.current = nextTombs;
                setTransactions(nextTx);
                setTombstones(nextTombs);
                void deleteTransaction(tx.id, now);
                scheduleDebouncedSyncPush();
                setUndoToast({
                  kind: 'delete-tx',
                  tx,
                  message: `Deleted ${tx.merchant} (${formatPaise(tx.amount)})`,
                });
                setTimeout(() => {
                  setUndoToast((cur) =>
                    cur?.kind === 'delete-tx' && cur.tx.id === tx.id ? null : cur
                  );
                }, 4500);
              }}
              onOpenLogNew={() => {
                setLogInitial(null);
                openOverlay('log-tx');
              }}
              onOpenSmsImport={() => setSmsImportOpen(true)}
            />
          )}

          {route.view === 'settings' && (
            <SettingsView
              meta={data.meta}
              categories={data.categories}
              generalRules={data.general_rules}
              state={state}
              userCards={userCards}
              transactions={transactions}
              capAdjustments={capAdjustments}
              canInstallPrompt={Boolean(installPrompt)}
              isStandalone={isStandalone}
              isIos={isIos}
              storagePersistStatus={storagePersistStatus}
              rulesOpen={route.overlay === 'good-to-know'}
              syncStatus={syncStatus}
              syncError={syncError}
              syncNotice={syncNotice}
              syncBusy={syncBusy}
              hasPreSyncUndo={Boolean(preSyncCreatedAt)}
              preSyncCreatedAt={preSyncCreatedAt}
              onStartGoogleSignIn={() => void handleStartGoogleSignIn()}
              onReconnectGoogle={() => void performSync({ interactive: true })}
              onSyncNow={() => void performSync({ interactive: true })}
              onToggleDriveEncryption={() => {
                setPassphrasePrompt({
                  mode: state.sync?.encrypted ? 'disable_encryption' : 'enable_encryption',
                });
              }}
              onRequestSignOut={() => setSignOutSheetOpen(true)}
              onRequestDeleteDriveBackup={() => setDeleteDriveSheetOpen(true)}
              onUndoLastSync={() => void handleUndoLastSync()}
              suggestionsNotice={suggestionsNotice}
              suggestionsBusy={suggestionsBusy}
              isOffline={isOffline}
              onToggleSuggestions={(enabled) => {
                setSuggestionsNotice(null);
                updateStateRaw((prev) => ({
                  ...prev,
                  suggestions: {
                    ...(prev.suggestions ?? getDefaultSuggestionsState()),
                    enabled,
                  },
                }));
              }}
              onDeleteSuggestion={(id) => {
                updateStateRaw((prev) => {
                  const cur = prev.suggestions ?? getDefaultSuggestionsState();
                  return {
                    ...prev,
                    suggestions: {
                      ...cur,
                      queue: cur.queue.filter((item) => item.id !== id),
                    },
                  };
                });
              }}
              onSendSuggestionsNow={() => void flushSuggestionsQueue()}
              changelogEntries={changelogEntries}
              hasUnseenWhatsNew={hasUnseenWhatsNew}
              onMarkChangelogSeen={() => {
                const newest = getNewestChangelogDate(changelogEntries);
                if (newest) {
                  updateStateRaw((prev) => ({ ...prev, lastSeenChangelogDate: newest }));
                }
              }}
              onOpenRules={() => openOverlay('good-to-know')}
              onCloseRules={closeOverlayOrGoBack}
              onThemeChange={(theme: ThemeMode) =>
                updateState((prev) => ({ ...prev, theme }))
              }
              onTogglePrivacyMode={(enabled) =>
                updateState((prev) => ({ ...prev, privacyMode: enabled }))
              }
              onUpdateAppLock={(appLock) =>
                updateState((prev) => ({ ...prev, appLock }))
              }
              onLockNow={() => {
                if (state.appLock?.enabled) setIsLocked(true);
              }}
              onInstallClick={handleInstallClick}
              onDeleteAlias={(word) =>
                updateState((prev) => {
                  const norm = normalizeText(word);
                  const nextAliases = { ...(prev.customAliases ?? {}) };
                  delete nextAliases[word];
                  const nextRecents = prev.recents.filter(
                    (r) => normalizeText(r.label) !== norm
                  );
                  const nextPins = prev.pins.filter(
                    (p) => normalizeText(p.label) !== norm
                  );
                  const nextUnmatched = (prev.unmatchedSearches ?? []).filter(
                    (s) => normalizeText(s) !== norm
                  );
                  return {
                    ...prev,
                    customAliases: nextAliases,
                    recents: nextRecents,
                    pins: nextPins,
                    unmatchedSearches: nextUnmatched,
                  };
                })
              }
              onDeleteUnmatched={(word) =>
                updateState((prev) => {
                  const norm = normalizeText(word);
                  return {
                    ...prev,
                    unmatchedSearches: (prev.unmatchedSearches ?? []).filter(
                      (s) => normalizeText(s) !== norm
                    ),
                    recents: prev.recents.filter(
                      (r) => normalizeText(r.label) !== norm
                    ),
                    pins: prev.pins.filter(
                      (p) => normalizeText(p.label) !== norm
                    ),
                  };
                })
              }
              onClearUnmatched={() =>
                updateState((prev) => ({ ...prev, unmatchedSearches: [] }))
              }
              onImportState={(next) => {
                const rolled = rolloverCaps(data.caps, next.capUsage, next.resetDays);
                const merged: PersistedState = { ...next, capUsage: rolled };
                saveState(merged);
                setState(merged);
                scheduleDebouncedSyncPush();
              }}
              onImportFullBackup={(payload) => {
                const nextTombs = payload.tombstones ?? [];
                userCardsRef.current = payload.cards;
                transactionsRef.current = payload.transactions;
                capAdjustmentsRef.current = payload.capAdjustments ?? [];
                tombstonesRef.current = nextTombs;
                setUserCards(payload.cards);
                setTransactions(payload.transactions);
                setCapAdjustments(payload.capAdjustments ?? []);
                setTombstones(nextTombs);
                void replaceAllDbData({
                  cards: payload.cards,
                  transactions: payload.transactions,
                  capAdjustments: payload.capAdjustments ?? [],
                  tombstones: nextTombs,
                });
                updateState((prev) => ({
                  ...prev,
                  ...(payload.settings ?? {}),
                  onboardingDone: true,
                }));
              }}
              onBackupCompleted={() =>
                updateStateRaw((prev) => ({ ...prev, lastBackupAt: Date.now() }))
              }
            />
          )}
        </main>
      </div>

      {/* Full-height search suggestions sheet above the bottom dock when focused */}
      <SearchSheet
        open={searchFocused}
        query={query}
        suggestions={suggestions}
        didYouMean={didYouMean}
        popularHits={popularHits}
        paymentApp={searchResponse.paymentApp}
        paymentAppMessage={searchResponse.paymentAppMessage}
        fallbackCategories={fallbackCategories}
        fallbackMessage={
          searchIndex?.fallbackMessage ??
          "I don't know this one yet. Pick what it is and I will remember it."
        }
        bestGuess={homePersonalization?.bestGuess ?? null}
        onSelectHit={handleSelectHit}
        onPickFallbackCategory={handlePickFallbackCategory}
        onPickPaymentAppCategory={(cat) => handleSelectCategory(cat)}
        onPickBestGuess={handlePickBestGuess}
        onBrowseAll={() => {
          setQuery('');
          pushRoute({ view: 'browse', overlay: null });
        }}
        onClose={closeSearch}
      />

      {selectedDetailCard && (
        <CardDetailView
          userCard={selectedDetailCard}
          runtimeCard={selectedDetailRuntime}
          allUserCards={activeCards}
          caps={data.caps}
          categories={data.categories}
          perks={data.perks}
          staleAfterDays={data.meta.stale_after_days}
          transactions={activeTransactions}
          activeCapUsage={activeCapUsage}
          privacyMode={Boolean(state.privacyMode)}
          onClose={closeOverlayOrGoBack}
          onUpdateCard={handleUpdateCard}
          onArchiveCard={handleArchiveCard}
          onRestoreCard={handleRestoreCard}
          onDeleteCardPermanent={handleDeleteCardPermanent}
          onChangeCapUsed={handleChangeCapUsed}
          onLogForCard={(cardId) => {
            setLogInitial({ cardId });
            openOverlay('log-tx');
          }}
          onEditTransaction={(tx) => {
            setLogInitial({ editingTx: tx });
            openOverlay('log-tx');
          }}
        />
      )}

      {catalogData && (
        <>
          <AddCardSheet
            open={route.overlay === 'add-card'}
            initialTab={addCardInitialTab}
            catalogData={catalogData}
            existingCards={userCards}
            onClose={() => {
              setAddCardInitialTab('catalog');
              closeOverlayOrGoBack();
            }}
            onAddCard={(newCard) => {
              const stamped = { ...newCard, updatedAt: Date.now() };
              const nextCards = [...userCardsRef.current, stamped];
              const nextTombs = tombstonesRef.current.filter(
                (tb) => !(tb.type === 'card' && tb.id === stamped.id)
              );
              userCardsRef.current = nextCards;
              tombstonesRef.current = nextTombs;
              setUserCards(nextCards);
              setTombstones(nextTombs);
              void putUserCard(stamped);
              updateState((prev) => ({
                ...prev,
                enabledCards: { ...prev.enabledCards, [stamped.id]: stamped.active },
                resetDays: stamped.billingDay
                  ? { ...prev.resetDays, [stamped.id]: stamped.billingDay }
                  : prev.resetDays,
              }));
              triggerHaptic(8);
              if (stamped.catalogId === null) {
                setPendingCardShare(stamped);
              }
            }}
          />

          <SmsImportSheet
            open={smsImportOpen}
            runtimeData={data}
            enabledCardIds={enabledCardIds ?? new Set()}
            userCards={userCards}
            existingTransactions={transactions}
            capAdjustments={capAdjustments}
            searchIndex={searchIndex}
            customAliases={state.customAliases}
            onImportTransactions={(txs) => {
              if (txs.length === 0) return;
              const now = Date.now();
              const stamped = txs.map((t, i) => ({ ...t, source: t.source ?? ('sms' as const), updatedAt: now + i }));
              const combined = [...transactionsRef.current, ...stamped];
              // Automatically remove exact timestamp-matched SMS duplicates immediately on import
              const deduped = deduplicateSmsTransactions(
                combined,
                stateRef.current?.dismissedDuplicatePairs ?? []
              );
              const nextTx = deduped.cleaned;
              const keptIds = new Set(nextTx.map((t) => t.id));
              const newlyKept = stamped.filter((t) => keptIds.has(t.id));
              const nextTombs = tombstonesRef.current.filter(
                (tb) => !(tb.type === 'transaction' && keptIds.has(tb.id))
              );
              transactionsRef.current = nextTx;
              tombstonesRef.current = nextTombs;
              setTransactions(nextTx);
              setTombstones(nextTombs);
              for (const t of newlyKept) {
                void putTransaction(t);
              }
              scheduleDebouncedSyncPush();
              triggerHaptic(10);
            }}
            onClose={() => setSmsImportOpen(false)}
          />

          <GeminiAssistantSheet
            open={geminiOpen}
            runtimeData={data}
            enabledCardIds={enabledCardIds ?? new Set()}
            userCards={userCards}
            transactions={transactions}
            capAdjustments={capAdjustments}
            onConfirmTransaction={(tx) => {
              const stamped = { ...tx, updatedAt: Date.now() };
              const nextTx = [...transactionsRef.current, stamped];
              const nextTombs = tombstonesRef.current.filter(
                (tb) => !(tb.type === 'transaction' && tb.id === stamped.id)
              );
              transactionsRef.current = nextTx;
              tombstonesRef.current = nextTombs;
              setTransactions(nextTx);
              setTombstones(nextTombs);
              void putTransaction(stamped);
              scheduleDebouncedSyncPush();
              triggerHaptic(8);
            }}
            onOpenSettings={() => pushRoute({ view: 'settings', overlay: null })}
            onClose={() => setGeminiOpen(false)}
          />

          <NotificationsSheet
            open={notifOpen}
            alerts={appAlerts}
            onNavigate={(target) => {
              if (target.view === 'card-detail') {
                openOverlay('card-detail', target.cardId);
              } else {
                pushRoute({ view: target.view, overlay: null });
              }
            }}
            onClose={() => setNotifOpen(false)}
          />

          <LogTransactionSheet
            open={route.overlay === 'log-tx'}
            initial={logInitial}
            runtimeData={data}
            enabledCardIds={enabledCardIds ?? new Set()}
            userCards={userCards}
            transactions={transactions}
            capAdjustments={capAdjustments}
            lastCardByMerchant={state.lastCardByMerchant}
            searchIndex={searchIndex}
            customAliases={state.customAliases}
            onClose={() => {
              setLogInitial(null);
              closeOverlayOrGoBack();
            }}
            onSave={(tx) => {
              if (demoMode) {
                setDemoTransactions((prev) => {
                  const idx = prev.findIndex((t) => t.id === tx.id);
                  if (idx >= 0) return prev.map((t) => (t.id === tx.id ? tx : t));
                  return [...prev, tx];
                });
                return;
              }
              const stamped = { ...tx, updatedAt: Date.now() };
              const cur = transactionsRef.current;
              const idx = cur.findIndex((t) => t.id === stamped.id);
              const nextTx =
                idx >= 0 ? cur.map((t) => (t.id === stamped.id ? stamped : t)) : [...cur, stamped];
              const nextTombs = tombstonesRef.current.filter(
                (tb) => !(tb.type === 'transaction' && tb.id === stamped.id)
              );
              transactionsRef.current = nextTx;
              tombstonesRef.current = nextTombs;
              setTransactions(nextTx);
              setTombstones(nextTombs);
              void putTransaction(stamped);
              const mKey = stamped.merchant.trim().toLowerCase();
              if (mKey) {
                updateStateRaw((prev) => ({
                  ...prev,
                  lastCardByMerchant: {
                    ...(prev.lastCardByMerchant ?? {}),
                    [mKey]: stamped.cardId,
                  },
                }));
              }
              scheduleDebouncedSyncPush();
            }}
            onDelete={(tx) => {
              const now = Date.now();
              const nextTx = transactionsRef.current.filter((t) => t.id !== tx.id);
              const nextTombs = [
                ...tombstonesRef.current.filter(
                  (tb) => !(tb.type === 'transaction' && tb.id === tx.id)
                ),
                { id: tx.id, type: 'transaction' as const, deletedAt: now },
              ];
              transactionsRef.current = nextTx;
              tombstonesRef.current = nextTombs;
              setTransactions(nextTx);
              setTombstones(nextTombs);
              void deleteTransaction(tx.id, now);
              scheduleDebouncedSyncPush();
              setUndoToast({
                kind: 'delete-tx',
                tx,
                message: `Deleted ${tx.merchant} (${formatPaise(tx.amount)})`,
              });
              setTimeout(() => {
                setUndoToast((cur) =>
                  cur?.kind === 'delete-tx' && cur.tx.id === tx.id ? null : cur
                );
              }, 4500);
            }}
          />

          <OnboardingFlow
            open={onboardingOpen}
            catalogData={catalogData}
            onOpenCustomBuilder={() => {
              setOnboardingOpen(false);
              setAddCardInitialTab('custom');
              updateState((prev) => ({ ...prev, onboardingDone: true }));
              openOverlay('add-card');
            }}
            onRequestAddCard={() => {
              setOnboardingOpen(false);
              updateState((prev) => ({ ...prev, onboardingDone: true }));
              setPendingCardShare({
                id: 'req_new',
                catalogId: null,
                nickname: '',
                short: '',
                issuer: '',
                network: 'Visa',
                form: 'physical',
                theme: { from: '#12263a', to: '#1e6091', accent: '#3df2a6' },
                limit: 0,
                annualFee: 0,
                supports: ['online', 'swipe'],
                active: true,
                createdAt: Date.now(),
                updatedAt: Date.now(),
              });
            }}
            onComplete={(initialCards) => {
              userCardsRef.current = initialCards;
              setUserCards(initialCards);
              void saveInitialMigration(initialCards, []);
              setOnboardingOpen(false);
              updateState((prev) => ({ ...prev, onboardingDone: true }));
            }}
            onSkip={() => {
              setOnboardingOpen(false);
              updateState((prev) => ({ ...prev, onboardingDone: true }));
            }}
            onTryDemo={enterDemoMode}
          />
        </>
      )}

      <FirstSyncSheet
        state={firstSyncState}
        busy={syncBusy}
        onUnlock={(pass) => void handleUnlockFirstSync(pass)}
        onConfirmStrategy={(strategy, pass) => void handleConfirmFirstSyncStrategy(strategy, pass)}
        onConfirmRestoreEmpty={() => void handleConfirmRestoreEmpty()}
        onConfirmSetupNew={(pass) => void handleConfirmSetupNew(pass)}
        onCancel={() => {
          pendingFirstEncryptRef.current = null;
          setFirstSyncState(null);
        }}
      />

      <SyncPassphraseSheet
        state={passphrasePrompt}
        busy={syncBusy}
        onSubmit={(pass) => void handlePassphraseSubmit(pass)}
        onCancel={() => setPassphrasePrompt(null)}
      />

      <SignOutConfirmSheet
        open={signOutSheetOpen}
        busy={syncBusy}
        onConfirm={(keepLocal) => void handleConfirmSignOut(keepLocal)}
        onCancel={() => setSignOutSheetOpen(false)}
      />

      <DeleteDriveConfirmSheet
        open={deleteDriveSheetOpen}
        busy={syncBusy}
        onConfirm={() => void handleConfirmDeleteDriveBackup()}
        onCancel={() => setDeleteDriveSheetOpen(false)}
      />

      <GoogleTestingGuidanceSheet
        open={testingGuidanceOpen}
        onContinue={(dontShowAgain) => {
          setTestingGuidanceOpen(false);
          if (dontShowAgain) {
            updateStateRaw((prev) => ({ ...prev, hideGoogleTestingNotice: true }));
          }
          void executeGoogleSignIn();
        }}
        onCancel={() => setTestingGuidanceOpen(false)}
      />

      <CustomCardShareSheet
        card={pendingCardShare}
        appVersion="1.0.0"
        dataVersion={data.meta.data_version}
        suggestionsEnabled={Boolean(state.suggestions?.enabled)}
        onQueueShare={(card, bankCardName) => {
          const curSug = stateRef.current?.suggestions ?? getDefaultSuggestionsState();
          const res = enqueueSuggestion(curSug, {
            type: 'card',
            text: bankCardName,
            card,
            appVersion: '1.0.0',
            dataVersion: data.meta.data_version,
          });
          if (!res.queued) {
            return {
              ok: false,
              message:
                res.reason === 'sensitive'
                  ? "Please don't include personal details (no @, 8+ digits, or PAN)."
                  : res.reason === 'empty'
                    ? 'Please enter the card name as the bank calls it.'
                    : res.reason === 'daily_limit'
                      ? 'Daily limit of 10 suggestions reached.'
                      : 'Turn on Allow sending suggestions in Settings first.',
            };
          }
          updateStateRaw((prev) => ({ ...prev, suggestions: res.nextState }));
          setSuggestionsNotice('Queued card rule suggestion.');
          if (getSuggestFormConfig() && navigator.onLine !== false) {
            void flushSuggestionsQueue();
          }
          return { ok: true, message: 'Queued card suggestion.' };
        }}
        onClose={() => setPendingCardShare(null)}
      />

      <WrongRuleReportSheet
        open={wrongRuleReport !== null}
        merchant={wrongRuleReport?.merchant ?? ''}
        categoryId={wrongRuleReport?.categoryId ?? ''}
        cardId={wrongRuleReport?.cardId ?? ''}
        rateShown={wrongRuleReport?.rateShown ?? ''}
        appVersion="1.0.0"
        dataVersion={data.meta.data_version}
        suggestionsEnabled={Boolean(state.suggestions?.enabled)}
        onSubmitReport={(comment, honeypot) => {
          if (!wrongRuleReport) return { ok: false, message: 'No active result.' };
          const curSug = stateRef.current?.suggestions ?? getDefaultSuggestionsState();
          const res = enqueueSuggestion(curSug, {
            type: 'wrong_rule',
            text: comment.trim() || `${wrongRuleReport.merchant} rule looks wrong`,
            categoryId: wrongRuleReport.categoryId,
            details: `merchant=${wrongRuleReport.merchant}; card=${wrongRuleReport.cardId}; rate=${wrongRuleReport.rateShown}`,
            appVersion: '1.0.0',
            dataVersion: data.meta.data_version,
            honeypot,
          });
          if (!res.queued) {
            return {
              ok: false,
              message:
                res.reason === 'sensitive'
                  ? "Please don't include personal details (no @, 8+ digits, or PAN)."
                  : res.reason === 'daily_limit'
                    ? 'Daily limit of 10 suggestions reached.'
                    : res.reason === 'duplicate'
                      ? 'You already reported this.'
                      : 'Could not queue report.',
            };
          }
          updateStateRaw((prev) => ({ ...prev, suggestions: res.nextState }));
          if (getSuggestFormConfig() && navigator.onLine !== false) {
            void flushSuggestionsQueue();
          }
          return { ok: true, message: 'Report queued. Thank you!' };
        }}
        onClose={() => setWrongRuleReport(null)}
      />

      {/* Solid single-row bottom dock */}
      <footer class="app-dock">
        <div class="app-dock__row">
          <div class="app-dock__search">
            <SearchInput
              query={query}
              focused={searchFocused}
              suggestions={suggestions}
              isPaymentApp={Boolean(searchResponse.paymentApp)}
              onQueryChange={setQuery}
              onOpenSearch={() => openOverlay('search')}
              onCloseSearch={closeSearch}
              onSubmitTop={() => {
                if (suggestions[0]) handleSelectHit(suggestions[0]);
              }}
              onSubmitUnmatched={logUnmatchedQuery}
            />
          </div>

          <div class="app-dock__actions" role="navigation" aria-label="Views">
            <button
              type="button"
              class={`dock-icon-btn ${route.view === 'browse' ? 'is-active' : ''}`}
              aria-label={COPY.nav.browse}
              aria-current={route.view === 'browse' ? 'page' : undefined}
              title={COPY.nav.browse}
              onClick={() => navigateTab('browse')}
            >
              <GridIcon size={19} />
            </button>
            <button
              type="button"
              class={`dock-icon-btn ${route.view === 'cards' ? 'is-active' : ''}`}
              aria-label={COPY.nav.cards}
              aria-current={route.view === 'cards' ? 'page' : undefined}
              title={COPY.nav.cards}
              onClick={() => navigateTab('cards')}
            >
              <CardsIcon size={19} />
            </button>
            <button
              type="button"
              class={`dock-icon-btn ${route.view === 'settings' ? 'is-active' : ''}`}
              aria-label={COPY.nav.settings}
              aria-current={route.view === 'settings' ? 'page' : undefined}
              title={COPY.nav.settings}
              onClick={() => navigateTab('settings')}
            >
              <SettingsIcon size={19} />
              {hasUnseenWhatsNew && (
                <span class="dock-unseen-dot" aria-label="New updates available" />
              )}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
