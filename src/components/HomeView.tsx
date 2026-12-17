import { COPY } from '../copy/en';
import type { CardDef } from '../engine/types';
import type { SavedDestination } from '../state/storage';
import { CardArt } from './CardArt';

interface QuickChip {
  label: string;
  query: string;
  channel?: 'swipe' | 'online' | 'upi';
}

const QUICK_CHIPS: QuickChip[] = [
  { label: 'Blinkit', query: 'Blinkit' },
  { label: 'Zomato', query: 'Zomato' },
  { label: 'Amazon', query: 'Amazon' },
  { label: 'UPI at a shop', query: 'Kirana', channel: 'upi' },
  { label: 'Electricity', query: 'Electricity bill' },
  { label: 'Petrol', query: 'HPCL pump' },
  { label: 'Clothes', query: 'Clothing store' },
  { label: 'Flights', query: 'IndiGo' },
];

const ROLE_LETTER: Record<string, string> = {
  goldx: 'G',
  goldx_upi: 'G',
  power: 'P',
  millennia: 'M',
  axis: 'A',
};

interface HomeViewProps {
  cards: CardDef[];
  enabledCards: Record<string, boolean>;
  staleBannerDate: string | null;
  pins: SavedDestination[];
  recents: SavedDestination[];
  showInstallHint: boolean;
  isIos: boolean;
  onSelectQuick: (chip: QuickChip) => void;
  onSelectSaved: (item: SavedDestination) => void;
  onInstallClick: () => void;
  onDismissInstallHint: () => void;
}

export function HomeView({
  cards,
  enabledCards,
  staleBannerDate,
  pins,
  recents,
  showInstallHint,
  isIos,
  onSelectQuick,
  onSelectSaved,
  onInstallClick,
  onDismissInstallHint,
}: HomeViewProps) {
  return (
    <div class="home-view">
      {staleBannerDate && (
        <div class="banner banner--warn" role="status">
          {COPY.home.staleBanner(staleBannerDate)}
        </div>
      )}

      {showInstallHint && (
        <div class="banner banner--install" role="region" aria-label={COPY.settings.installTitle}>
          <p class="banner__text">
            {isIos ? COPY.settings.iosInstallHint : COPY.pwa.installHint}
          </p>
          <div class="banner__actions">
            {!isIos && (
              <button type="button" class="btn btn--small" onClick={onInstallClick}>
                {COPY.settings.installButton}
              </button>
            )}
            <button type="button" class="btn btn--ghost btn--small" onClick={onDismissInstallHint}>
              {COPY.pwa.dismiss}
            </button>
          </div>
        </div>
      )}

      <section class="wallet-stack" aria-label="Your five cards">
        <div class="wallet-stack__fan">
          {cards.map((card, index) => {
            const isOff = enabledCards[card.id] === false;
            return (
              <div
                key={card.id}
                class={`wallet-stack__item ${isOff ? 'wallet-stack__item--off' : ''}`}
                style={{ '--stack-index': String(index) } as Record<string, string>}
              >
                <CardArt
                  card={card}
                  size="stack"
                  roleLetter={ROLE_LETTER[card.id]}
                />
              </div>
            );
          })}
        </div>
        <div class="memory-rule">
          <p class="memory-rule__lead">{COPY.home.memoryDefault}</p>
          <p class="memory-rule__sub">{COPY.home.memoryTitle}</p>
        </div>
      </section>

      <section class="home-section">
        <h2 class="section-heading">{COPY.home.quickTitle}</h2>
        <div class="chip-grid">
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              class="chip"
              onClick={() => onSelectQuick(chip)}
            >
              {chip.label}
            </button>
          ))}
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
                {item.label}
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
    </div>
  );
}
