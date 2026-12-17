import { useEffect, useMemo, useState } from 'preact/hooks';
import { BrowseView } from './components/BrowseView';
import { CardsView } from './components/CardsView';
import { HomeView } from './components/HomeView';
import { ResultView } from './components/ResultView';
import { SearchBar } from './components/SearchBar';
import { SettingsView } from './components/SettingsView';
import { COPY } from './copy/en';
import { getActiveCapUsage, getCycleKey, rolloverCaps } from './engine/caps';
import { rankCards } from './engine/rank';
import { findDestinationByQuery, searchDestinations, type SearchHit } from './engine/search';
import type { CardsData, CategoryDef, Channel, MerchantDef } from './engine/types';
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

function defaultChannelsForMerchant(m: MerchantDef): { cardChannel: 'swipe' | 'online'; activeChannel: Channel } {
  const cardChannel = m.kind === 'shop' ? 'swipe' : 'online';
  const activeChannel = m.channels.includes(cardChannel) ? cardChannel : m.channels[0] ?? 'online';
  return { cardChannel, activeChannel };
}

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
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dataUpdateReady, setDataUpdateReady] = useState(false);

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

  // Load cards.json at runtime
  useEffect(() => {
    let cancelled = false;
    fetch('/data/cards.json')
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

        // Handle manifest shortcut query params
        const params = new URLSearchParams(window.location.search);
        const viewParam = params.get('view');
        const chParam = params.get('ch');
        const qParam = params.get('q');

        if (viewParam === 'cards') {
          setTab('cards');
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
        } else if (qParam) {
          const match = findDestinationByQuery(loaded, qParam);
          if (match) {
            const ch = match.merchant
              ? defaultChannelsForMerchant(match.merchant)
              : { cardChannel: 'online' as const, activeChannel: 'online' as Channel };
            setSelection({
              label: match.merchant?.name ?? match.category.label,
              categoryId: match.category.id,
              merchantName: match.merchant?.name,
              ...ch,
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

  // Theme application
  useEffect(() => {
    if (!state) return;
    const root = document.documentElement;
    if (state.theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', state.theme);
    }
  }, [state?.theme]);

  // PWA install prompt & SW update listener
  useEffect(() => {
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

  const suggestions = useMemo(() => {
    if (!data || !query.trim()) return [];
    return searchDestinations(data, query, 6);
  }, [data, query]);

  // Dynamic background tint from winning card
  const winnerTintStyle = useMemo(() => {
    if (!data || !state || !selection) return undefined;
    const parsedAmount = Number(amountText);
    const amount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined;
    const enabledSet = new Set(
      data.cards.filter((c) => state.enabledCards[c.id] !== false).map((c) => c.id)
    );
    const res = rankCards({
      data,
      categoryId: selection.categoryId,
      channel: selection.activeChannel,
      amount,
      usedByCapGroup: activeCapUsage,
      enabledCardIds: enabledSet,
      merchantName: selection.merchantName,
    });
    if (!res.winner) return undefined;
    return {
      '--winner-tint': res.winner.card.theme.to,
      '--signal': res.winner.card.theme.accent,
    } as Record<string, string>;
  }, [data, state, selection, amountText, activeCapUsage]);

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

  const openDestination = (
    dest: Omit<ActiveSelection, 'activeChannel'> & { activeChannel?: Channel }
  ) => {
    const activeChannel = dest.activeChannel ?? dest.cardChannel;
    const nextSel: ActiveSelection = { ...dest, activeChannel };
    setSelection(nextSel);
    setQuery('');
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
      const ch = defaultChannelsForMerchant(hit.merchant);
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

  return (
    <div class={`app-shell ${selection && tab === 'home' ? 'has-winner-tint' : ''}`} style={winnerTintStyle}>
      {dataUpdateReady && (
        <div class="toast" role="status">
          <span>{COPY.pwa.updateReady}</span>
          <button
            type="button"
            class="btn btn--small"
            onClick={() => window.location.reload()}
          >
            {COPY.pwa.reload}
          </button>
        </div>
      )}

      <main class="app-main">
        {tab === 'home' && !selection && (
          <HomeView
            cards={data.cards}
            enabledCards={state.enabledCards}
            staleBannerDate={staleBannerDate}
            pins={state.pins}
            recents={state.recents}
            showInstallHint={showHomeInstallHint}
            isIos={isIos}
            onSelectQuick={(chip) => {
              const found = findDestinationByQuery(data, chip.query);
              if (!found) return;
              const ch = found.merchant
                ? defaultChannelsForMerchant(found.merchant)
                : { cardChannel: 'online' as const, activeChannel: 'online' as Channel };
              openDestination({
                label: found.merchant?.name ?? found.category.label,
                categoryId: found.category.id,
                merchantName: found.merchant?.name,
                cardChannel: ch.cardChannel,
                activeChannel: chip.channel ?? ch.activeChannel,
              });
            }}
            onSelectSaved={(item) => {
              const merchant = item.merchantName
                ? data.merchants.find((m) => m.name === item.merchantName)
                : undefined;
              const cardChannel = merchant?.kind === 'shop' ? 'swipe' : 'online';
              openDestination({
                label: item.label,
                categoryId: item.categoryId,
                merchantName: item.merchantName,
                cardChannel,
                activeChannel: item.defaultChannel,
              });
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
            onChannelChange={(ch) =>
              setSelection((prev) => (prev ? { ...prev, activeChannel: ch } : prev))
            }
            onAmountChange={setAmountText}
            onLogSpend={(capGroup, amount) => {
              const capDef = data.caps.find((c) => c.id === capGroup);
              const resetDay = capDef ? state.resetDays[capDef.card] ?? 1 : 1;
              const cycleKey = getCycleKey(new Date(), resetDay);
              updateState((prev) => {
                const currentUsed = activeCapUsage[capGroup] ?? 0;
                return {
                  ...prev,
                  capUsage: {
                    ...prev.capUsage,
                    [capGroup]: { used: currentUsed + amount, cycleKey },
                  },
                };
              });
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
            onBackHome={() => setSelection(null)}
          />
        )}

        {tab === 'browse' && (
          <BrowseView
            categories={data.categories}
            onSelectCategory={handleSelectCategory}
          />
        )}

        {tab === 'cards' && (
          <CardsView
            cards={data.cards}
            caps={data.caps}
            enabledCards={state.enabledCards}
            activeCapUsage={activeCapUsage}
            resetDays={state.resetDays}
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

      <footer class="app-dock">
        <SearchBar
          query={query}
          suggestions={suggestions}
          onQueryChange={setQuery}
          onSelectHit={handleSelectHit}
        />

        <nav class="bottom-nav" aria-label="Main navigation">
          {(
            [
              { id: 'home', label: COPY.nav.home },
              { id: 'browse', label: COPY.nav.browse },
              { id: 'cards', label: COPY.nav.cards },
              { id: 'settings', label: COPY.nav.settings },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                class={`bottom-nav__btn ${active ? 'is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  if (item.id === 'home' && tab === 'home') {
                    setSelection(null);
                  }
                  setTab(item.id);
                }}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </footer>
    </div>
  );
}
