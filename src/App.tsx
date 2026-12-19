import { useEffect, useMemo, useState } from 'preact/hooks';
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
import { findDestinationByQuery, searchDestinations, type SearchHit } from './engine/search';
import { triggerHaptic } from './engine/theme';
import type { CardDef, CardsData, CategoryDef, Channel, MerchantDef } from './engine/types';
import { loadState, saveState, type PersistedState, type SavedDestination, type ThemeMode } from './state/storage';

type TabView = 'home' | 'browse' | 'cards' | 'settings';

interface ActiveSelection {
  label: string;
  categoryId: string;
  merchantName?: string;
  cardChannel: 'swipe' | 'online';
  activeChannel: Channel;
}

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

const POPULAR_SEARCH_NAMES = ['Blinkit', 'Zomato', 'Amazon', 'Kirana', 'Electricity bill', 'Clothing store', 'HPCL pump', 'Rent'];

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
  const [tab, setTab] = useState<TabView>('home');
  const [selection, setSelection] = useState<ActiveSelection | null>(null);
  const [amountText, setAmountText] = useState('');
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [focusCardId, setFocusCardId] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dataUpdateReady, setDataUpdateReady] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [prefersLight, setPrefersLight] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: light)').matches
      : false
  );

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

        // Deep links: ?view=, ?ch=, ?q=, ?m=&amt=
        const params = new URLSearchParams(window.location.search);
        const viewParam = params.get('view');
        const chParam = params.get('ch');
        const qParam = params.get('q');
        const mParam = params.get('m');
        const amtParam = params.get('amt');

        if (amtParam) {
          const digits = amtParam.replace(/[^0-9]/g, '');
          if (digits) setAmountText(digits);
        }

        if (viewParam === 'cards') {
          setTab('cards');
        } else if (viewParam === 'browse') {
          setTab('browse');
        } else if (viewParam === 'settings') {
          setTab('settings');
        } else if (mParam || qParam) {
          const match = findDestinationByQuery(loaded, mParam ?? qParam ?? '');
          if (match) {
            const ch = match.merchant
              ? getChannelsForMerchant(match.merchant, nextState.channelByMerchant)
              : { cardChannel: 'online' as const, activeChannel: 'online' as Channel };
            const overrideCh =
              chParam === 'upi' || chParam === 'online' || chParam === 'swipe'
                ? chParam
                : ch.activeChannel;
            setSelection({
              label: match.merchant?.name ?? match.category.label,
              categoryId: match.category.id,
              merchantName: match.merchant?.name,
              cardChannel: ch.cardChannel,
              activeChannel: overrideCh,
            });
          }
        } else if (chParam === 'upi') {
          const kirana = findDestinationByQuery(loaded, 'Kirana');
          if (kirana) {
            setSelection({
              label: kirana.merchant?.name ?? kirana.category.label,
              categoryId: kirana.category.id,
              merchantName: kirana.merchant?.name,
              cardChannel: 'swipe',
              activeChannel: 'upi',
            });
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(String(err));
      });
    return () => {
      cancelled = true;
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

  // Reset scroll when changing screen
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [tab, selection?.categoryId, selection?.merchantName]);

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
    if (!data || !state || !selection) return undefined;
    const parsedAmount = Number(amountText);
    const amount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined;
    const res = rankCards({
      data,
      categoryId: selection.categoryId,
      channel: selection.activeChannel,
      amount,
      usedByCapGroup: activeCapUsage,
      enabledCardIds,
      merchantName: selection.merchantName,
    });
    if (!res.winner) return undefined;
    return {
      '--winner-tint': res.winner.card.theme.to,
    } as Record<string, string>;
  }, [data, state, selection, amountText, activeCapUsage, enabledCardIds]);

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

  const openDestination = (
    dest: Omit<ActiveSelection, 'activeChannel'> & { activeChannel?: Channel }
  ) => {
    const activeChannel = dest.activeChannel ?? dest.cardChannel;
    const nextSel: ActiveSelection = { ...dest, activeChannel };
    triggerHaptic(8);
    setSelection(nextSel);
    setQuery('');
    setSearchFocused(false);
    setTab('home');

    const recentItem: SavedDestination = {
      label: dest.label,
      categoryId: dest.categoryId,
      merchantName: dest.merchantName,
      defaultChannel: activeChannel,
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
      const ch = getChannelsForMerchant(hit.merchant, state.channelByMerchant);
      openDestination({
        label: hit.merchant.name,
        categoryId: hit.categoryId,
        merchantName: hit.merchant.name,
        ...ch,
      });
    } else {
      openDestination({
        label: hit.category.label,
        categoryId: hit.categoryId,
        cardChannel: 'online',
      });
    }
  };

  const handleSelectMerchant = (merchant: MerchantDef) => {
    const ch = getChannelsForMerchant(merchant, state.channelByMerchant);
    openDestination({
      label: merchant.name,
      categoryId: merchant.category,
      merchantName: merchant.name,
      ...ch,
    });
  };

  const handleSelectCategory = (cat: CategoryDef) => {
    openDestination({
      label: cat.label,
      categoryId: cat.id,
      cardChannel: 'online',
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
    selection &&
      state.pins.some(
        (p) => p.categoryId === selection.categoryId && p.merchantName === selection.merchantName
      )
  );

  const staleBannerDate = isStale(data.meta.last_verified, data.meta.stale_after_days)
    ? data.meta.last_verified
    : null;

  const showHomeInstallHint =
    !isStandalone && !state.installHintDismissed && (Boolean(installPrompt) || isIos);

  const goHome = () => {
    setSelection(null);
    setSearchFocused(false);
    setTab('home');
  };

  const navigateTab = (next: TabView) => {
    setSearchFocused(false);
    setTab(next);
  };

  return (
    <div
      class={`app-shell ${selection && tab === 'home' ? 'has-winner-tint' : ''}`}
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
        {/* Clean Header: small wordmark left, Offline pill + Sun/Moon theme toggle right */}
        {!(tab === 'home' && selection) && (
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
          {tab === 'home' && !selection && (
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
                  ? getChannelsForMerchant(found.merchant, state.channelByMerchant)
                  : { cardChannel: 'online' as const, activeChannel: 'online' as Channel };
                openDestination({
                  label: found.merchant?.name ?? found.category.label,
                  categoryId: found.category.id,
                  merchantName: found.merchant?.name,
                  cardChannel: ch.cardChannel,
                  activeChannel: pick.channel ?? ch.activeChannel,
                });
              }}
              onSelectSaved={(item) => {
                const merchant = item.merchantName
                  ? data.merchants.find((m) => m.name === item.merchantName)
                  : undefined;
                const dCh = merchant
                  ? getChannelsForMerchant(merchant, state.channelByMerchant)
                  : { cardChannel: 'online' as const, activeChannel: item.defaultChannel };
                openDestination({
                  label: item.label,
                  categoryId: item.categoryId,
                  merchantName: item.merchantName,
                  cardChannel: dCh.cardChannel,
                  activeChannel: merchant ? dCh.activeChannel : item.defaultChannel,
                });
              }}
              onOpenCardDetails={(card: CardDef) => {
                setFocusCardId(card.id);
                setTab('cards');
              }}
              onInstallClick={handleInstallClick}
              onDismissInstallHint={() =>
                updateState((prev) => ({ ...prev, installHintDismissed: true }))
              }
            />
          )}

          {tab === 'home' && selection && (
            <ResultView
              data={data}
              categoryId={selection.categoryId}
              merchantName={selection.merchantName}
              cardChannel={selection.cardChannel}
              activeChannel={selection.activeChannel}
              amountText={amountText}
              usedByCapGroup={activeCapUsage}
              enabledCards={state.enabledCards}
              isPinned={isPinned}
              onChannelChange={(ch) => {
                setSelection((prev) => (prev ? { ...prev, activeChannel: ch } : prev));
                if (selection?.merchantName) {
                  const mName = selection.merchantName;
                  updateState((prev) => ({
                    ...prev,
                    channelByMerchant: { ...prev.channelByMerchant, [mName]: ch },
                  }));
                }
              }}
              onAmountChange={setAmountText}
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
                  setUndoToast((cur) => (cur?.prevUsed === prevUsed && cur.capGroup === capGroup ? null : cur));
                }, 4500);
              }}
              onTogglePin={() => {
                if (!selection) return;
                updateState((prev) => {
                  const exists = prev.pins.some(
                    (p) =>
                      p.categoryId === selection.categoryId &&
                      p.merchantName === selection.merchantName
                  );
                  if (exists) {
                    return {
                      ...prev,
                      pins: prev.pins.filter(
                        (p) =>
                          !(
                            p.categoryId === selection.categoryId &&
                            p.merchantName === selection.merchantName
                          )
                      ),
                    };
                  }
                  return {
                    ...prev,
                    pins: [
                      {
                        label: selection.label,
                        categoryId: selection.categoryId,
                        merchantName: selection.merchantName,
                        defaultChannel: selection.activeChannel,
                      },
                      ...prev.pins,
                    ],
                  };
                });
              }}
              onBackHome={goHome}
            />
          )}

          {tab === 'browse' && (
            <BrowseView
              data={data}
              enabledCards={state.enabledCards}
              activeCapUsage={activeCapUsage}
              channelByMerchant={state.channelByMerchant}
              onSelectCategory={handleSelectCategory}
              onSelectMerchant={handleSelectMerchant}
            />
          )}

          {tab === 'cards' && (
            <CardsView
              cards={data.cards}
              caps={data.caps}
              enabledCards={state.enabledCards}
              activeCapUsage={activeCapUsage}
              resetDays={state.resetDays}
              initialCardId={focusCardId}
              onClearInitialCard={() => setFocusCardId(null)}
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

          {tab === 'settings' && (
            <SettingsView
              meta={data.meta}
              generalRules={data.general_rules}
              state={state}
              canInstallPrompt={Boolean(installPrompt)}
              isStandalone={isStandalone}
              isIos={isIos}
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
        onClose={() => setSearchFocused(false)}
      />

      {/* Solid single-row bottom dock: Search field + Browse, My cards, Settings icon buttons */}
      <footer class="app-dock">
        <div class="app-dock__row">
          <div class="app-dock__search">
            <SearchInput
              query={query}
              focused={searchFocused}
              suggestions={suggestions}
              onQueryChange={setQuery}
              onFocusChange={setSearchFocused}
              onSubmitTop={() => {
                if (suggestions[0]) handleSelectHit(suggestions[0]);
              }}
            />
          </div>

          <div class="app-dock__actions" role="navigation" aria-label="Views">
            <button
              type="button"
              class={`dock-icon-btn ${tab === 'browse' ? 'is-active' : ''}`}
              aria-label={COPY.nav.browse}
              aria-current={tab === 'browse' ? 'page' : undefined}
              title={COPY.nav.browse}
              onClick={() => navigateTab(tab === 'browse' ? 'home' : 'browse')}
            >
              <GridIcon size={19} />
            </button>
            <button
              type="button"
              class={`dock-icon-btn ${tab === 'cards' ? 'is-active' : ''}`}
              aria-label={COPY.nav.cards}
              aria-current={tab === 'cards' ? 'page' : undefined}
              title={COPY.nav.cards}
              onClick={() => navigateTab(tab === 'cards' ? 'home' : 'cards')}
            >
              <CardsIcon size={19} />
            </button>
            <button
              type="button"
              class={`dock-icon-btn ${tab === 'settings' ? 'is-active' : ''}`}
              aria-label={COPY.nav.settings}
              aria-current={tab === 'settings' ? 'page' : undefined}
              title={COPY.nav.settings}
              onClick={() => navigateTab(tab === 'settings' ? 'home' : 'settings')}
            >
              <SettingsIcon size={19} />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
