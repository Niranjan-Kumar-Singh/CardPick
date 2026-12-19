import { useEffect, useMemo, useState } from 'preact/hooks';
import { BrowseView } from './components/BrowseView';
import { CardsView } from './components/CardsView';
import { HomeView, WalletDeck } from './components/HomeView';
import {
  BrandLogo,
  CardsIcon,
  GridIcon,
  HomeIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from './components/Icons';
import { ResultView } from './components/ResultView';
import { SearchBar } from './components/SearchBar';
import { SettingsView } from './components/SettingsView';
import { COPY } from './copy/en';
import { getActiveCapUsage, getCycleKey, rolloverCaps } from './engine/caps';
import { getChannelsForMerchant } from './engine/channel';
import { rankCards } from './engine/rank';
import { findDestinationByQuery, searchDestinations, type SearchHit } from './engine/search';
import type { CardsData, CategoryDef, Channel } from './engine/types';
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

function isStale(lastVerified: string, staleAfterDays: number): boolean {
  const verifiedMs = Date.parse(lastVerified);
  if (Number.isNaN(verifiedMs)) return false;
  const ageDays = (Date.now() - verifiedMs) / (1000 * 60 * 60 * 24);
  return ageDays > staleAfterDays;
}

const NEXT_THEME: Record<ThemeMode, ThemeMode> = {
  system: 'dark',
  dark: 'light',
  light: 'system',
};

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
              ? getChannelsForMerchant(match.merchant, nextState.channelByMerchant)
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

  // Reset scroll position when switching views or opening a destination
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [tab, selection?.categoryId, selection?.merchantName]);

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
      '--winner-from': res.winner.card.theme.from,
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

  const activeThemeLabel =
    state.theme === 'system'
      ? 'Theme: System'
      : state.theme === 'dark'
        ? 'Theme: Dark'
        : 'Theme: Light';

  return (
    <div
      class={`app-shell ${selection && tab === 'home' ? 'has-winner-tint' : ''}`}
      style={winnerTintStyle}
    >
      <div class="ambient-aurora" aria-hidden="true" />

      {dataUpdateReady && (
        <div class="toast glass-panel" role="status">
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

      <div class="app-frame">
        {/* Desktop left cockpit rail (also shows top brand header on mobile) */}
        <aside class="desktop-rail">
          <header class="brand-bar">
            <button
              type="button"
              class="brand-bar__logo"
              onClick={() => {
                setSelection(null);
                setTab('home');
              }}
            >
              <BrandLogo size={28} />
              <div class="brand-bar__text">
                <span class="brand-bar__title">{COPY.appName}</span>
                <span class="brand-bar__sub">{COPY.tagline}</span>
              </div>
            </button>

            <button
              type="button"
              class="icon-btn glass-panel"
              aria-label={activeThemeLabel}
              title={activeThemeLabel}
              onClick={() =>
                updateState((prev) => ({ ...prev, theme: NEXT_THEME[prev.theme] }))
              }
            >
              {state.theme === 'system' ? (
                <MonitorIcon size={17} />
              ) : state.theme === 'dark' ? (
                <MoonIcon size={17} />
              ) : (
                <SunIcon size={17} />
              )}
            </button>
          </header>

          <div class="desktop-only-deck">
            <WalletDeck
              cards={data.cards}
              enabledCards={state.enabledCards}
              caps={data.caps}
              activeCapUsage={activeCapUsage}
              onQuickTestCard={(q, ch) => {
                const found = findDestinationByQuery(data, q);
                if (!found) return;
                const dCh = found.merchant
                  ? getChannelsForMerchant(found.merchant, state.channelByMerchant)
                  : { cardChannel: 'online' as const, activeChannel: 'online' as Channel };
                openDestination({
                  label: found.merchant?.name ?? found.category.label,
                  categoryId: found.category.id,
                  merchantName: found.merchant?.name,
                  cardChannel: dCh.cardChannel,
                  activeChannel: ch ?? dCh.activeChannel,
                });
              }}
            />
          </div>
        </aside>

        <main class="app-main">
          {tab === 'home' && !selection && (
            <HomeView
              data={data}
              enabledCards={state.enabledCards}
              activeCapUsage={activeCapUsage}
              staleBannerDate={staleBannerDate}
              pins={state.pins}
              recents={state.recents}
              showInstallHint={showHomeInstallHint}
              isIos={isIos}
              showInlineDeck={true}
              onSelectQuick={(chip) => {
                const found = findDestinationByQuery(data, chip.query);
                if (!found) return;
                const ch = found.merchant
                  ? getChannelsForMerchant(found.merchant, state.channelByMerchant)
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
              data={data}
              enabledCards={state.enabledCards}
              activeCapUsage={activeCapUsage}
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
      </div>

      <footer class="app-dock">
        <div class="app-dock__inner">
          <SearchBar
            query={query}
            suggestions={suggestions}
            onQueryChange={setQuery}
            onSelectHit={handleSelectHit}
          />

          <nav class="bottom-nav" aria-label="Main navigation">
            {(
              [
                { id: 'home', label: COPY.nav.home, Icon: HomeIcon },
                { id: 'browse', label: COPY.nav.browse, Icon: GridIcon },
                { id: 'cards', label: COPY.nav.cards, Icon: CardsIcon },
                { id: 'settings', label: COPY.nav.settings, Icon: SettingsIcon },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  class={`bottom-nav__btn ${active ? 'is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    if (id === 'home' && tab === 'home') {
                      setSelection(null);
                    }
                    setTab(id);
                  }}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </footer>
    </div>
  );
}
