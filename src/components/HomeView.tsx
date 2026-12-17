import { useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { formatRate, formatRupees } from '../engine/format';
import { rankCards } from '../engine/rank';
import type { CapDef, CardDef, CardsData, Channel } from '../engine/types';
import type { SavedDestination } from '../state/storage';
import { CardArt } from './CardArt';
import { CategoryIcon, ChevronRightIcon, ClearIcon, DownloadIcon, PinIcon, SparkleIcon } from './Icons';

export interface QuickChip {
  label: string;
  query: string;
  icon: string;
  channel?: Channel;
}

const QUICK_CHIPS: QuickChip[] = [
  { label: 'Blinkit', query: 'Blinkit', icon: 'basket' },
  { label: 'Zomato', query: 'Zomato', icon: 'bag' },
  { label: 'Amazon', query: 'Amazon', icon: 'cart' },
  { label: 'UPI at a shop', query: 'Kirana', icon: 'store', channel: 'upi' },
  { label: 'Electricity', query: 'Electricity bill', icon: 'bolt' },
  { label: 'HPCL Fuel', query: 'HPCL pump', icon: 'fuel' },
  { label: 'Clothes', query: 'Clothing store', icon: 'shirt' },
  { label: 'Flights', query: 'IndiGo', icon: 'plane' },
];

const ROLE_LETTER: Record<string, string> = {
  goldx: 'G',
  goldx_upi: 'G',
  power: 'P',
  millennia: 'M',
  axis: 'A',
};

const CARD_HIGHLIGHTS: Record<string, { summary: string; sampleQuery: string; sampleLabel: string }> = {
  axis: {
    summary: '3.2% on apparel & department stores (up to ₹7,000/mo)',
    sampleQuery: 'Clothing store',
    sampleLabel: 'Test Clothes',
  },
  millennia: {
    summary: '1.25% on dining, flights & hotels; zero forex markup',
    sampleQuery: 'MakeMyTrip',
    sampleLabel: 'Test Travel',
  },
  power: {
    summary: '5% on groceries, utility bills, HPCL fuel & FASTag',
    sampleQuery: 'Blinkit',
    sampleLabel: 'Test Blinkit',
  },
  goldx: {
    summary: '1% flat default everywhere · 5% on Uni Store vouchers',
    sampleQuery: 'Amazon',
    sampleLabel: 'Test Amazon',
  },
  goldx_upi: {
    summary: '1% on merchant UPI QR payments (₹100+ per txn)',
    sampleQuery: 'Kirana',
    sampleLabel: 'Test Shop UPI',
  },
};

interface WalletDeckProps {
  cards: CardDef[];
  enabledCards: Record<string, boolean>;
  caps: CapDef[];
  activeCapUsage: Record<string, number>;
  onQuickTestCard: (query: string, channel?: Channel) => void;
}

export function WalletDeck({
  cards,
  enabledCards,
  caps,
  activeCapUsage,
  onQuickTestCard,
}: WalletDeckProps) {
  const [selectedCardId, setSelectedCardId] = useState<string>('goldx_upi');

  const selectedCard = cards.find((c) => c.id === selectedCardId) ?? cards[cards.length - 1];
  const highlight = CARD_HIGHLIGHTS[selectedCard.id];
  const cardCaps = caps.filter((c) => c.card === selectedCard.id);

  return (
    <section class="wallet-stack" aria-label="Your five cards">
      <div class="wallet-stack__fan">
        {cards.map((card, index) => {
          const isOff = enabledCards[card.id] === false;
          const isSelected = card.id === selectedCard.id;
          return (
            <button
              key={card.id}
              type="button"
              aria-expanded={isSelected}
              class={`wallet-stack__item ${isSelected ? 'is-selected' : 'is-collapsed'} ${isOff ? 'wallet-stack__item--off' : ''}`}
              style={{ '--stack-index': String(index) } as Record<string, string>}
              onClick={() => setSelectedCardId(card.id)}
            >
              <CardArt
                card={card}
                size="stack"
                roleLetter={ROLE_LETTER[card.id]}
                compactStack={!isSelected}
              />
            </button>
          );
        })}
      </div>

      {highlight && (
        <div
          class="card-spotlight glass-panel"
          style={{ '--spot-accent': selectedCard.theme.accent } as Record<string, string>}
        >
          <div class="card-spotlight__copy">
            <span class="card-spotlight__title">{selectedCard.short} spotlight</span>
            <p class="card-spotlight__desc">{highlight.summary}</p>
            {cardCaps.length > 0 && (
              <div class="card-spotlight__caps">
                {cardCaps.map((cap) => {
                  const used = activeCapUsage[cap.id] ?? 0;
                  const left = Math.max(0, cap.limit_spend - used);
                  return (
                    <span key={cap.id} class="mini-cap-pill">
                      {cap.label}: {formatRupees(left)} left
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            class="btn btn--small btn--glass"
            onClick={() =>
              onQuickTestCard(
                highlight.sampleQuery,
                selectedCard.id === 'goldx_upi' ? 'upi' : undefined
              )
            }
          >
            {highlight.sampleLabel}
          </button>
        </div>
      )}

      <div class="memory-rule glass-panel">
        <p class="memory-rule__lead">{COPY.home.memoryDefault}</p>
        <div class="memory-badges">
          <span class="mem-badge"><i style={{ background: '#c8f23a' }} /> G · GoldX</span>
          <span class="mem-badge"><i style={{ background: '#5df2b0' }} /> P · Power+</span>
          <span class="mem-badge"><i style={{ background: '#ffd2b8' }} /> M · Millennia</span>
          <span class="mem-badge"><i style={{ background: '#ff8fc4' }} /> A · Axis</span>
        </div>
      </div>
    </section>
  );
}

interface HomeViewProps {
  data: CardsData;
  enabledCards: Record<string, boolean>;
  activeCapUsage: Record<string, number>;
  staleBannerDate: string | null;
  pins: SavedDestination[];
  recents: SavedDestination[];
  showInstallHint: boolean;
  isIos: boolean;
  showInlineDeck: boolean;
  onSelectQuick: (chip: QuickChip) => void;
  onSelectSaved: (item: SavedDestination) => void;
  onInstallClick: () => void;
  onDismissInstallHint: () => void;
}

export function HomeView({
  data,
  enabledCards,
  activeCapUsage,
  staleBannerDate,
  pins,
  recents,
  showInstallHint,
  isIos,
  showInlineDeck,
  onSelectQuick,
  onSelectSaved,
  onInstallClick,
  onDismissInstallHint,
}: HomeViewProps) {
  const enabledSet = new Set(
    data.cards.filter((c) => enabledCards[c.id] !== false).map((c) => c.id)
  );

  return (
    <div class="home-view">
      {staleBannerDate && (
        <div class="banner banner--warn" role="status">
          {COPY.home.staleBanner(staleBannerDate)}
        </div>
      )}

      {showInstallHint && (
        <div class="install-pill glass-panel" role="region" aria-label={COPY.settings.installTitle}>
          <div class="install-pill__left">
            <DownloadIcon size={16} />
            <span>{isIos ? COPY.settings.iosInstallHint : COPY.pwa.installHint}</span>
          </div>
          <div class="install-pill__actions">
            {!isIos && (
              <button type="button" class="btn btn--primary btn--compact" onClick={onInstallClick}>
                Install
              </button>
            )}
            <button
              type="button"
              class="icon-btn"
              aria-label={COPY.pwa.dismiss}
              onClick={onDismissInstallHint}
            >
              <ClearIcon size={16} />
            </button>
          </div>
        </div>
      )}

      {showInlineDeck && (
        <WalletDeck
          cards={data.cards}
          enabledCards={enabledCards}
          caps={data.caps}
          activeCapUsage={activeCapUsage}
          onQuickTestCard={(query, channel) =>
            onSelectQuick({ label: query, query, icon: 'cart', channel })
          }
        />
      )}

      <section class="home-section">
        <h2 class="section-heading">{COPY.home.quickTitle}</h2>
        <div class="quick-grid">
          {QUICK_CHIPS.map((chip) => {
            const merchant = data.merchants.find(
              (m) => m.name.toLowerCase() === chip.query.toLowerCase()
            );
            const ch = chip.channel ?? (merchant?.kind === 'shop' ? 'swipe' : 'online');
            const preview = merchant
              ? rankCards({
                  data,
                  categoryId: merchant.category,
                  channel: ch,
                  usedByCapGroup: activeCapUsage,
                  enabledCardIds: enabledSet,
                  merchantName: merchant.name,
                })
              : null;
            const win = preview?.winner;

            return (
              <button
                key={chip.label}
                type="button"
                class="quick-tile glass-panel"
                onClick={() => onSelectQuick(chip)}
              >
                <span class="quick-tile__icon">
                  <CategoryIcon icon={chip.icon} size={18} />
                </span>
                <span class="quick-tile__body">
                  <span class="quick-tile__label">{chip.label}</span>
                  {win && (
                    <span class="quick-tile__hint">
                      <i
                        class="swatch-dot"
                        style={{
                          '--dot-color': win.card.theme.to,
                          '--dot-ring': win.card.theme.accent,
                        } as Record<string, string>}
                      />
                      {win.card.short} · {formatRate(win.rate)}
                    </span>
                  )}
                </span>
                <ChevronRightIcon size={16} class="quick-tile__arrow" />
              </button>
            );
          })}
        </div>
      </section>

      {pins.length > 0 && (
        <section class="home-section">
          <h2 class="section-heading">{COPY.home.pinnedTitle}</h2>
          <div class="chip-grid">
            {pins.map((item) => (
              <button
                key={`${item.categoryId}:${item.merchantName ?? ''}`}
                type="button"
                class="chip chip--pinned"
                onClick={() => onSelectSaved(item)}
              >
                <PinIcon size={14} filled />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {recents.length > 0 && (
        <section class="home-section">
          <h2 class="section-heading">{COPY.home.recentTitle}</h2>
          <div class="chip-grid">
            {recents.map((item) => (
              <button
                key={`${item.categoryId}:${item.merchantName ?? ''}:${item.defaultChannel}`}
                type="button"
                class="chip chip--quiet"
                onClick={() => onSelectSaved(item)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>
      )}

      <section class="home-section">
        <div class="section-head-row">
          <h2 class="section-heading">{COPY.home.capPulseTitle}</h2>
          <span class="section-sub">
            <SparkleIcon size={14} /> Monthly cycle
          </span>
        </div>
        <div class="cap-pulse-grid">
          {data.caps.map((cap) => {
            const card = data.cards.find((c) => c.id === cap.card);
            const used = activeCapUsage[cap.id] ?? 0;
            const left = Math.max(0, cap.limit_spend - used);
            const pct = Math.min(100, Math.round((used / cap.limit_spend) * 100));
            return (
              <div key={cap.id} class="cap-pulse-card glass-panel">
                <div class="cap-pulse-card__top">
                  <span class="cap-pulse-card__name">{card?.short} · {cap.label}</span>
                  <span class="cap-pulse-card__left">{formatRupees(left)} left</span>
                </div>
                <div class="cap-meter__bar" aria-hidden="true">
                  <div
                    class="cap-meter__fill"
                    style={{
                      width: `${pct}%`,
                      background: card?.theme.accent ?? 'var(--signal)',
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
