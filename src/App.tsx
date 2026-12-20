import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { AddCardSheet } from './components/AddCardSheet';
import { BrowseView } from './components/BrowseView';
import { CardDetailView } from './components/CardDetailView';
import { CardsView } from './components/CardsView';
import { HomeView } from './components/HomeView';
import {
  ArrowLeftIcon,
  BrandLogo,
  CardsIcon,
  EyeOffIcon,
  GridIcon,
  MoonIcon,
  PlusIcon,
  SettingsIcon,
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
import { TransactionsView } from './components/TransactionsView';
import { COPY } from './copy/en';
import { rolloverCaps } from './engine/caps';
import { buildRuntimeCardsData, migrateLegacyStateToUserCards } from './engine/cardsModel';
import { getChannelsForMerchant } from './engine/channel';
import { shouldAutoLockOnResume, verifyPin } from './engine/crypto';
import { getStatementCycleForDate, getTodayYmdIST } from './engine/cycles';
import { formatPaise, rupeesToPaise } from './engine/format';
import { computeInsightsSummary, deriveLedgerCapUsage } from './engine/ledger';
import { computeHomePersonalization } from './engine/personalize';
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
import { mixHex, triggerHaptic } from './engine/theme';
import type {
  CapAdjustmentEntry,
  CardDef,
  CardsData,
  CategoryDef,
  Channel,
  MerchantDef,
  SearchData,
  Transaction,
  UserCard,
} from './engine/types';
import {
  deleteTransaction,
  deleteUserCardPermanent,
  isDbInitialized,
  loadDbSnapshot,
  putCapAdjustment,
  putTransaction,
  putUserCard,
  replaceAllDbData,
  saveInitialMigration,
} from './state/db';
import {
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

function isStale(lastVerified: string, staleAfterDays: number): boolean {
  const verifiedMs = Date.parse(lastVerified);
  if (Number.isNaN(verifiedMs)) return false;
  const ageDays = (Date.now() - verifiedMs) / (1000 * 60 * 60 * 24);
  return ageDays > staleAfterDays;
}

export function App() {
  const [catalogData, setCatalogData] = useState<CardsData | null>(null);
  const [userCards, setUserCards] = useState<UserCard[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [capAdjustments, setCapAdjustments] = useState<CapAdjustmentEntry[]>([]);
  const [logInitial, setLogInitial] = useState<LogTransactionInitial | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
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
    delete w.__cardsFetch;
    delete w.__searchDataFetch;

    Promise.all([
      cardsReq.then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<CardsData>;
      }),
      searchReq,
    ])
      .then(async ([loaded, loadedSearchData]) => {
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
        let showOnboarding = false;

        if (dbInitialized) {
          const snap = await loadDbSnapshot();
          resolvedCards = snap.cards;
          resolvedTx = snap.transactions;
          resolvedAdj = snap.capAdjustments;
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

        if (cancelled) return;
        saveState(nextState);
        setCatalogData(loaded);
        setUserCards(resolvedCards);
        setTransactions(resolvedTx);
        setCapAdjustments(resolvedAdj);
        setSearchData(loadedSearchData);
        if (nextState.appLock?.enabled) {
          setIsLocked(true);
        }
        setState(nextState);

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
        const initialRoute = parseInitialRoute(
          window.location.search,
          window.location.hash,
          runtimeData,
          nextState.channelByMerchant,
          initialIndex,
          nextState.customAliases
        );

        if (initialRoute.view !== 'home') {
          showOnboarding = false;
        }
        setOnboardingOpen(showOnboarding);

        if (isStandalone) {
          // Guard entry below Home so standalone Back prompts "Press back again to exit"
          window.history.replaceState({ ...HOME_ROUTE, exitGuard: true }, '', '/');
          window.history.pushState(HOME_ROUTE, '', '/');
          historyDepthRef.current = 1;
          if (initialRoute.view !== 'home') {
            window.history.pushState(initialRoute, '', buildRouteUrl(initialRoute));
            historyDepthRef.current = 2;
            applyRouteState(initialRoute);
          } else {
            applyRouteState(HOME_ROUTE);
          }
        } else if (initialRoute.view !== 'home') {
          // Cold start from deep link: first replaceState Home, then pushState destination
          window.history.replaceState(HOME_ROUTE, '', '/');
          window.history.pushState(initialRoute, '', buildRouteUrl(initialRoute));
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
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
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
    };
  }, []);

  const updateState = (updater: (prev: PersistedState) => PersistedState) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      saveState(next);
      return next;
    });
  };

  const runtimeBundle = useMemo(() => {
    if (!catalogData) return null;
    return buildRuntimeCardsData(catalogData, userCards);
  }, [catalogData, userCards]);

  const data = runtimeBundle?.runtimeData ?? null;
  const enabledCardIds = runtimeBundle?.enabledCardIds;

  const enabledCardsMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const uc of userCards) {
      if (!uc.archivedAt) map[uc.id] = uc.active;
    }
    return map;
  }, [userCards]);

  const resetDaysMap = useMemo(() => {
    const map: Record<string, number> = { ...(state?.resetDays ?? {}) };
    for (const uc of userCards) {
      if (uc.billingDay) map[uc.id] = uc.billingDay;
    }
    return map;
  }, [userCards, state?.resetDays]);

  const activeCapUsage = useMemo(() => {
    if (!data) return {};
    return deriveLedgerCapUsage(
      data.caps,
      data.categories,
      userCards,
      transactions,
      capAdjustments
    );
  }, [data, userCards, transactions, capAdjustments]);

  const insightsSummary = useMemo(() => {
    if (!data) return undefined;
    return computeInsightsSummary(userCards, transactions, data.categories);
  }, [data, userCards, transactions]);

  const homePersonalization = useMemo(
    () =>
      data ? computeHomePersonalization(data, userCards, enabledCardsMap, activeCapUsage) : null,
    [data, userCards, enabledCardsMap, activeCapUsage]
  );

  const searchIndex = useMemo(
    () => (data ? buildSearchIndex(data, searchData) : null),
    [data, searchData]
  );

  const mergedMerchants = useMemo(
    () => (searchIndex ? getMergedMerchants(searchIndex) : data?.merchants ?? []),
    [searchIndex, data]
  );

  const fallbackCategories = useMemo(
    () => (data ? getSuggestedFallbackCategories(data) : []),
    [data]
  );

  const searchFocused = route.overlay === 'search';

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

  const handlePickFallbackCategory = (rawQuery: string, cat: CategoryDef) => {
    const norm = normalizeText(rawQuery);
    if (norm) {
      updateState((prev) => ({
        ...prev,
        customAliases: { ...prev.customAliases, [norm]: cat.id },
      }));
    }
    openDestination({
      label: toTitleLabel(rawQuery),
      categoryId: cat.id,
      channel: 'online',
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

  const staleBannerDate = isStale(data.meta.last_verified, data.meta.stale_after_days)
    ? data.meta.last_verified
    : null;

  const showHomeInstallHint =
    !isStandalone && !state.installHintDismissed && (Boolean(installPrompt) || isIos);

  const goHome = () => {
    if (routeRef.current.view === 'home' && !routeRef.current.overlay) return;
    pushRoute(HOME_ROUTE);
  };

  const navigateTab = (nextView: Exclude<RouteView, 'result'>) => {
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
    setUserCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    putUserCard(updated);
    updateState((prev) => ({
      ...prev,
      enabledCards: { ...prev.enabledCards, [updated.id]: updated.active },
      resetDays: updated.billingDay
        ? { ...prev.resetDays, [updated.id]: updated.billingDay }
        : prev.resetDays,
    }));
  };

  const handleArchiveCard = (cardId: string) => {
    const target = userCards.find((c) => c.id === cardId);
    if (!target) return;
    const archived: UserCard = { ...target, archivedAt: Date.now(), updatedAt: Date.now() };
    setUserCards((prev) => prev.map((c) => (c.id === cardId ? archived : c)));
    putUserCard(archived);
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
    const target = userCards.find((c) => c.id === cardId);
    if (!target) return;
    const restored: UserCard = { ...target, archivedAt: undefined, updatedAt: Date.now() };
    setUserCards((prev) => prev.map((c) => (c.id === cardId ? restored : c)));
    putUserCard(restored);
  };

  const handleDeleteCardPermanent = (cardId: string) => {
    setUserCards((prev) => prev.filter((c) => c.id !== cardId));
    setTransactions((prev) => prev.filter((t) => t.cardId !== cardId));
    deleteUserCardPermanent(cardId);
  };

  const handleChangeCapUsed = (capId: string, desiredRupees: number) => {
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
    setCapAdjustments((prev) => [...prev.filter((a) => a.capId !== capId), nextEntry]);
    putCapAdjustment(nextEntry);
  };

  const selectedDetailCard =
    route.overlay === 'card-detail' && route.cardId
      ? userCards.find((c) => c.id === route.cardId) ?? null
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
                const archived = userCards.find((u) => u.id === undoToast.cardId);
                if (archived) {
                  const restored: UserCard = { ...archived, archivedAt: undefined, updatedAt: Date.now() };
                  setUserCards((prev) => prev.map((c) => (c.id === restored.id ? restored : c)));
                  putUserCard(restored);
                }
              } else if (undoToast.kind === 'delete-tx') {
                setTransactions((prev) => [...prev, undoToast.tx]);
                putTransaction(undoToast.tx);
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
            <button type="button" class="brand-bar__logo" onClick={goHome}>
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
          {route.view === 'home' && (
            <HomeView
              data={data}
              userCards={userCards}
              insightsSummary={insightsSummary}
              showBackupReminder={Boolean(
                (transactions.length > 0 ||
                  userCards.some((c) => !c.archivedAt && c.limit > 0)) &&
                  (!state.lastBackupAt || Date.now() - state.lastBackupAt > 30 * 86400 * 1000)
              )}
              privacyMode={Boolean(state.privacyMode)}
              enabledCards={enabledCardsMap}
              activeCapUsage={activeCapUsage}
              channelByMerchant={state.channelByMerchant}
              staleBannerDate={staleBannerDate}
              pins={state.pins}
              recents={state.recents}
              showInstallHint={showHomeInstallHint}
              isIos={isIos}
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
          )}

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
                <div class="fallback-chips">
                  {fallbackCategories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      class="fallback-chip"
                      onClick={() => handlePickFallbackCategory(route.label!, cat)}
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
              userCards={userCards}
              transactions={transactions}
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
              userCards={userCards}
              runtimeCards={data.cards}
              caps={data.caps}
              transactions={transactions}
              activeCapUsage={activeCapUsage}
              privacyMode={Boolean(state.privacyMode)}
              onOpenCard={(cardId) => openOverlay('card-detail', cardId)}
              onOpenAddCard={() => openOverlay('add-card')}
              onUpdateCard={handleUpdateCard}
              onRestoreCard={handleRestoreCard}
              onDeleteCardPermanent={handleDeleteCardPermanent}
              onChangeCapUsed={handleChangeCapUsed}
            />
          )}

          {route.view === 'insights' && (
            <InsightsView
              userCards={userCards}
              transactions={transactions}
              categories={data.categories}
              privacyMode={Boolean(state.privacyMode)}
              onOpenTransactions={() => pushRoute({ view: 'transactions', overlay: null })}
              onOpenLogNew={() => {
                setLogInitial(null);
                openOverlay('log-tx');
              }}
              onOpenCard={(cardId) => openOverlay('card-detail', cardId)}
            />
          )}

          {route.view === 'transactions' && (
            <TransactionsView
              userCards={userCards}
              transactions={transactions}
              categories={data.categories}
              privacyMode={Boolean(state.privacyMode)}
              onEditTransaction={(tx) => {
                setLogInitial({ editingTx: tx });
                openOverlay('log-tx');
              }}
              onDeleteTransaction={(tx) => {
                setTransactions((prev) => prev.filter((t) => t.id !== tx.id));
                deleteTransaction(tx.id);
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
                  const nextAliases = { ...(prev.customAliases ?? {}) };
                  delete nextAliases[word];
                  return { ...prev, customAliases: nextAliases };
                })
              }
              onImportState={(next) => {
                const rolled = rolloverCaps(data.caps, next.capUsage, next.resetDays);
                const merged: PersistedState = { ...next, capUsage: rolled };
                saveState(merged);
                setState(merged);
              }}
              onImportFullBackup={(payload) => {
                setUserCards(payload.cards);
                setTransactions(payload.transactions);
                setCapAdjustments(payload.capAdjustments ?? []);
                replaceAllDbData({
                  cards: payload.cards,
                  transactions: payload.transactions,
                  capAdjustments: payload.capAdjustments ?? [],
                });
                updateState((prev) => ({
                  ...prev,
                  ...(payload.settings ?? {}),
                  onboardingDone: true,
                }));
              }}
              onBackupCompleted={() =>
                updateState((prev) => ({ ...prev, lastBackupAt: Date.now() }))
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
        onClose={closeOverlayOrGoBack}
      />

      {selectedDetailCard && (
        <CardDetailView
          userCard={selectedDetailCard}
          runtimeCard={selectedDetailRuntime}
          allUserCards={userCards}
          caps={data.caps}
          categories={data.categories}
          perks={data.perks}
          transactions={transactions}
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
            catalogData={catalogData}
            existingCards={userCards}
            onClose={closeOverlayOrGoBack}
            onAddCard={(newCard) => {
              setUserCards((prev) => [...prev, newCard]);
              putUserCard(newCard);
              updateState((prev) => ({
                ...prev,
                enabledCards: { ...prev.enabledCards, [newCard.id]: newCard.active },
                resetDays: newCard.billingDay
                  ? { ...prev.resetDays, [newCard.id]: newCard.billingDay }
                  : prev.resetDays,
              }));
              triggerHaptic(8);
            }}
          />

          <LogTransactionSheet
            open={route.overlay === 'log-tx'}
            initial={logInitial}
            runtimeData={data}
            enabledCardIds={enabledCardIds ?? new Set()}
            userCards={userCards}
            transactions={transactions}
            capAdjustments={capAdjustments}
            onClose={closeOverlayOrGoBack}
            onSave={(tx) => {
              setTransactions((prev) => {
                const idx = prev.findIndex((t) => t.id === tx.id);
                if (idx >= 0) return prev.map((t) => (t.id === tx.id ? tx : t));
                return [...prev, tx];
              });
              putTransaction(tx);
            }}
            onDelete={(tx) => {
              setTransactions((prev) => prev.filter((t) => t.id !== tx.id));
              deleteTransaction(tx.id);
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
              updateState((prev) => ({ ...prev, onboardingDone: true }));
              openOverlay('add-card');
            }}
            onComplete={(initialCards) => {
              setUserCards(initialCards);
              saveInitialMigration(initialCards, []);
              setOnboardingOpen(false);
              updateState((prev) => ({ ...prev, onboardingDone: true }));
            }}
            onSkip={() => {
              setOnboardingOpen(false);
              updateState((prev) => ({ ...prev, onboardingDone: true }));
            }}
          />
        </>
      )}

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
              onCloseSearch={closeOverlayOrGoBack}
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
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
