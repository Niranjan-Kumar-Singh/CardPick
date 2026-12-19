import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BrowseView } from './components/BrowseView';
import { CardsView } from './components/CardsView';
import { HomeView } from './components/HomeView';
import {
  BrandLogo,
  CardsIcon,
  GridIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
  UndoIcon,
  WifiOffIcon,
} from './components/Icons';
import { ResultView } from './components/ResultView';
import { SearchInput, SearchSheet } from './components/SearchBar';
import { SettingsView } from './components/SettingsView';
import { COPY } from './copy/en';
import { getActiveCapUsage, getCycleKey, rolloverCaps } from './engine/caps';
import { getChannelsForMerchant } from './engine/channel';
import { formatRupees } from './engine/format';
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
import { findDestinationByQuery, searchDestinations, type SearchHit } from './engine/search';
import { triggerHaptic } from './engine/theme';
import type { CardDef, CardsData, CategoryDef, Channel, MerchantDef } from './engine/types';
import { loadState, saveState, type PersistedState, type SavedDestination, type ThemeMode } from './state/storage';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface UndoToastState {
  capGroup: string;
  prevUsed: number;
  cycleKey: string;
  message: string;
}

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
  const [data, setData] = useState<CardsData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [state, setState] = useState<PersistedState | null>(null);
  const [route, setRoute] = useState<AppRouteState>(HOME_ROUTE);
  const [query, setQuery] = useState('');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dataUpdateReady, setDataUpdateReady] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [exitToast, setExitToast] = useState(false);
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
    const w = window as unknown as { __cardsFetch?: Promise<Response> };
    const req = w.__cardsFetch ?? fetch('/data/cards.json');
    delete w.__cardsFetch;
    req
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<CardsData>;
      })
      .then((loaded) => {
        if (cancelled) return;
        const cardIds = loaded.cards.map((c) => c.id);
        const initial = loadState(cardIds);
        const rolled = rolloverCaps(loaded.caps, initial.capUsage, initial.resetDays);
        const nextState = { ...initial, capUsage: rolled };
        saveState(nextState);
        setData(loaded);
        setState(nextState);

        const initialRoute = parseInitialRoute(
          window.location.search,
          window.location.hash,
          loaded,
          nextState.channelByMerchant
        );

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
      const incoming = (event.state as AppRouteState | null) ?? HOME_ROUTE;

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

  const activeCapUsage = useMemo(() => {
    if (!data || !state) return {};
    return getActiveCapUsage(data.caps, state.capUsage, state.resetDays);
  }, [data, state]);

  const enabledCardIds = useMemo(() => {
    if (!data || !state) return undefined;
    return new Set(data.cards.filter((c) => state.enabledCards[c.id] !== false).map((c) => c.id));
  }, [data, state]);

  const searchFocused = route.overlay === 'search';

  const suggestions = useMemo(() => {
    if (!data || !state || !query.trim()) return [];
    return searchDestinations(data, query, {
      limit: 8,
      enabledCardIds,
      usedByCapGroup: activeCapUsage,
      channelByMerchant: state.channelByMerchant,
    });
  }, [data, state, query, enabledCardIds, activeCapUsage]);

  const popularHits = useMemo(() => {
    if (!data || !state || !searchFocused) return [];
    const hits: SearchHit[] = [];
    for (const name of POPULAR_SEARCH_NAMES) {
      const res = searchDestinations(data, name, {
        limit: 1,
        enabledCardIds,
        usedByCapGroup: activeCapUsage,
        channelByMerchant: state.channelByMerchant,
      });
      if (res[0]) hits.push(res[0]);
    }
    return hits;
  }, [data, state, searchFocused, enabledCardIds, activeCapUsage]);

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
        label: hit.category.label,
        categoryId: hit.categoryId,
        channel: 'online',
      });
    }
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
      ? data.merchants.find((m) => m.name === route.merchantName)
      : undefined;
  const resultCardChannel: 'swipe' | 'online' =
    activeMerchant?.kind === 'shop' && activeMerchant.channels.includes('swipe')
      ? 'swipe'
      : 'online';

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
              setUndoToast(null);
            }}
          >
            <UndoIcon size={15} />
            <span>{COPY.result.undo}</span>
          </button>
        </div>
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
              enabledCards={state.enabledCards}
              activeCapUsage={activeCapUsage}
              channelByMerchant={state.channelByMerchant}
              staleBannerDate={staleBannerDate}
              pins={state.pins}
              recents={state.recents}
              showInstallHint={showHomeInstallHint}
              isIos={isIos}
              onSelectQuick={(pick) => {
                const found = findDestinationByQuery(data, pick.query);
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
                  ? data.merchants.find((m) => m.name === item.merchantName)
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
                pushRoute({ view: 'cards', overlay: 'card-detail', cardId: card.id });
              }}
              onInstallClick={handleInstallClick}
              onDismissInstallHint={() =>
                updateState((prev) => ({ ...prev, installHintDismissed: true }))
              }
            />
          )}

          {route.view === 'result' && route.categoryId && (
            <ResultView
              data={data}
              categoryId={route.categoryId}
              merchantName={route.merchantName}
              cardChannel={resultCardChannel}
              activeChannel={route.channel ?? 'online'}
              amountText={route.amount ?? ''}
              usedByCapGroup={activeCapUsage}
              enabledCards={state.enabledCards}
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
              onLogSpend={(capGroup, amount, destLabel) => {
                const capDef = data.caps.find((c) => c.id === capGroup);
                const resetDay = capDef ? state.resetDays[capDef.card] ?? 1 : 1;
                const cycleKey = getCycleKey(new Date(), resetDay);
                const prevUsed = activeCapUsage[capGroup] ?? 0;

                updateState((prev) => ({
                  ...prev,
                  capUsage: {
                    ...prev.capUsage,
                    [capGroup]: { used: prevUsed + amount, cycleKey },
                  },
                }));

                setUndoToast({
                  capGroup,
                  prevUsed,
                  cycleKey,
                  message: `Logged ${formatRupees(amount)} on ${destLabel}`,
                });
                setTimeout(() => {
                  setUndoToast((cur) =>
                    cur?.prevUsed === prevUsed && cur.capGroup === capGroup ? null : cur
                  );
                }, 4500);
              }}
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
              enabledCards={state.enabledCards}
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
              cards={data.cards}
              caps={data.caps}
              enabledCards={state.enabledCards}
              activeCapUsage={activeCapUsage}
              resetDays={state.resetDays}
              selectedCardId={route.overlay === 'card-detail' ? route.cardId ?? null : null}
              onOpenCard={(cardId) => openOverlay('card-detail', cardId)}
              onCloseCard={closeOverlayOrGoBack}
              onToggleCard={(cardId, enabled) =>
                updateState((prev) => ({
                  ...prev,
                  enabledCards: { ...prev.enabledCards, [cardId]: enabled },
                }))
              }
              onChangeResetDay={(cardId, day) =>
                updateState((prev) => ({
                  ...prev,
                  resetDays: { ...prev.resetDays, [cardId]: day },
                }))
              }
              onChangeCapUsed={(capId, used) => {
                const capDef = data.caps.find((c) => c.id === capId);
                const resetDay = capDef ? state.resetDays[capDef.card] ?? 1 : 1;
                const cycleKey = getCycleKey(new Date(), resetDay);
                updateState((prev) => ({
                  ...prev,
                  capUsage: {
                    ...prev.capUsage,
                    [capId]: { used, cycleKey },
                  },
                }));
              }}
            />
          )}

          {route.view === 'settings' && (
            <SettingsView
              meta={data.meta}
              generalRules={data.general_rules}
              state={state}
              canInstallPrompt={Boolean(installPrompt)}
              isStandalone={isStandalone}
              isIos={isIos}
              rulesOpen={route.overlay === 'good-to-know'}
              onOpenRules={() => openOverlay('good-to-know')}
              onCloseRules={closeOverlayOrGoBack}
              onThemeChange={(theme: ThemeMode) =>
                updateState((prev) => ({ ...prev, theme }))
              }
              onInstallClick={handleInstallClick}
              onImportState={(next) => {
                const rolled = rolloverCaps(data.caps, next.capUsage, next.resetDays);
                const merged: PersistedState = { ...next, capUsage: rolled };
                saveState(merged);
                setState(merged);
              }}
            />
          )}
        </main>
      </div>

      {/* Full-height search suggestions sheet above the bottom dock when focused */}
      <SearchSheet
        open={searchFocused}
        query={query}
        suggestions={suggestions}
        popularHits={popularHits}
        onSelectHit={handleSelectHit}
        onClose={closeOverlayOrGoBack}
      />

      {/* Solid single-row bottom dock */}
      <footer class="app-dock">
        <div class="app-dock__row">
          <div class="app-dock__search">
            <SearchInput
              query={query}
              focused={searchFocused}
              suggestions={suggestions}
              onQueryChange={setQuery}
              onOpenSearch={() => openOverlay('search')}
              onCloseSearch={closeOverlayOrGoBack}
              onSubmitTop={() => {
                if (suggestions[0]) handleSelectHit(suggestions[0]);
              }}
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
