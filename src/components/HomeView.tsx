import { COPY } from '../copy/en';
import { getChannelsForMerchant, type MerchantChannelMap } from '../engine/channel';
import { formatShortDate } from '../engine/cycles';
import { formatPaise, formatRate } from '../engine/format';
import type { InsightsSummary } from '../engine/ledger';
import { computeHomePersonalization, getHomeSummaryState } from '../engine/personalize';
import { rankCards } from '../engine/rank';
import { getCardAccent } from '../engine/theme';
import type { CardDef, CardsData, Channel, UserCard } from '../engine/types';
import type { SavedDestination } from '../state/storage';
import { AnimatedMoney } from './AnimatedMoney';
import { CardArt } from './CardArt';
import {
  AlertIcon,
  CalendarIcon,
  CategoryIcon,
  ChartIcon,
  ChevronRightIcon,
  ClearIcon,
  DownloadIcon,
} from './Icons';

export interface QuickPick {
  label: string;
  query: string;
  icon: string;
  channel?: Channel;
}

const QUICK_PICKS: QuickPick[] = [
  { label: 'Blinkit', query: 'Blinkit', icon: 'basket' },
  { label: 'Zomato', query: 'Zomato', icon: 'fork' },
  { label: 'Amazon', query: 'Amazon', icon: 'cart' },
  { label: 'UPI at a shop', query: 'Kirana', icon: 'store', channel: 'upi' },
  { label: 'Electricity', query: 'Electricity bill', icon: 'bolt' },
  { label: 'Myntra', query: 'Myntra', icon: 'shirt' },
];

interface HomeViewProps {
  data: CardsData;
  userCards?: UserCard[];
  insightsSummary?: InsightsSummary;
  showBackupReminder?: boolean;
  privacyMode?: boolean;
  enabledCards: Record<string, boolean>;
  activeCapUsage: Record<string, number>;
  channelByMerchant: MerchantChannelMap;
  staleBannerDate: string | null;
  pins: SavedDestination[];
  recents: SavedDestination[];
  showInstallHint: boolean;
  isIos: boolean;
  onSelectQuick: (pick: QuickPick) => void;
  onSelectSaved: (item: SavedDestination) => void;
  onOpenCardDetails: (card: CardDef) => void;
  onOpenAddCard?: () => void;
  onTryDemo?: () => void;
  onOpenInsights?: () => void;
  onOpenSettings?: () => void;
  onDismissBackupReminder?: () => void;
  onInstallClick: () => void;
  onDismissInstallHint: () => void;
}

export function HomeView({
  data,
  userCards,
  insightsSummary,
  showBackupReminder = false,
  privacyMode = false,
  enabledCards,
  activeCapUsage,
  channelByMerchant,
  staleBannerDate,
  pins,
  recents,
  showInstallHint,
  isIos,
  onSelectQuick,
  onSelectSaved,
  onOpenCardDetails,
  onOpenAddCard,
  onTryDemo,
  onOpenInsights,
  onOpenSettings,
  onDismissBackupReminder,
  onInstallClick,
  onDismissInstallHint,
}: HomeViewProps) {
  const enabledSet = new Set(
    data.cards.filter((c) => enabledCards[c.id] !== false).map((c) => c.id)
  );
  const activeWalletCount = userCards
    ? userCards.filter((c) => !c.archivedAt).length
    : data.cards.length;
  const hasActiveCards = enabledSet.size > 0;
  const summaryState = getHomeSummaryState(activeWalletCount, insightsSummary);
  const personalization = hasActiveCards
    ? computeHomePersonalization(data, userCards, enabledCards, activeCapUsage)
    : null;

  // Merge pins and recents into one unique pill row
  const savedPills: SavedDestination[] = [];
  const seenKeys = new Set<string>();
  for (const item of [...pins, ...recents]) {
    const key = `${item.categoryId}:${item.merchantName ?? ''}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      savedPills.push(item);
    }
  }

  return (
    <div class="home-view">
      {staleBannerDate && (
        <div class="callout callout--warn" role="status">
          Rules last checked {staleBannerDate}. Compare with your bank app.
        </div>
      )}

      {insightsSummary && insightsSummary.dueSoonAlerts.length > 0 && (
        <div class="callout callout--warn home-alert" role="status">
          <CalendarIcon size={16} class="callout__icon" />
          <span>
            Payment due soon:{' '}
            {insightsSummary.dueSoonAlerts
              .map(
                (a) =>
                  `${a.card.short} (${formatPaise(a.outstandingPaise)}) on ${formatShortDate(a.dueDate)}`
              )
              .join(', ')}
          </span>
        </div>
      )}

      {showBackupReminder && (
        <div class="install-banner home-alert" role="region" aria-label="Backup reminder">
          <div class="install-banner__copy">
            <AlertIcon size={16} />
            <span>Back up your data so browser cleanup cannot erase your cards or ledger.</span>
          </div>
          <div class="install-banner__actions">
            {onOpenSettings && (
              <button type="button" class="btn btn--primary btn--compact" onClick={onOpenSettings}>
                Back up
              </button>
            )}
            {onDismissBackupReminder && (
              <button
                type="button"
                class="icon-btn icon-btn--ghost"
                aria-label="Dismiss backup reminder"
                onClick={onDismissBackupReminder}
              >
                <ClearIcon size={16} />
              </button>
            )}
          </div>
        </div>
      )}

      <h1 class="home-headline">
        {COPY.home.headlineLine1}
        <br />
        {COPY.home.headlineLine2}
      </h1>

      {summaryState.mode === 'no-cards' ? (
        <div class="home-no-cards-group">
          <button
            type="button"
            class="home-summary-strip"
            onClick={onOpenAddCard}
          >
            <span class="home-summary-strip__left">
              <ChartIcon size={16} />
              <span>{summaryState.text}</span>
            </span>
            <ChevronRightIcon size={16} />
          </button>
          {onTryDemo && (
            <button
              type="button"
              class="btn btn--surface btn--small home-demo-btn"
              onClick={onTryDemo}
            >
              Try with sample cards
            </button>
          )}
        </div>
      ) : (
        insightsSummary &&
        onOpenInsights && (
          <button type="button" class="home-summary-strip" onClick={onOpenInsights}>
            <span class="home-summary-strip__left">
              <ChartIcon size={16} />
              {summaryState.mode === 'no-spend' ? (
                <span>
                  {summaryState.text}
                  {insightsSummary.nextOverallDue
                    ? ` · Due ${formatShortDate(insightsSummary.nextOverallDue.dueDate)}`
                    : ''}
                </span>
              ) : (
                <span>
                  This cycle{' '}
                  <AnimatedMoney
                    value={insightsSummary.totalCycleSpendPaise}
                    privacyMode={privacyMode}
                    class="home-summary-strip__amt"
                  />{' '}
                  across {insightsSummary.activeCardsWithSpend}{' '}
                  {insightsSummary.activeCardsWithSpend === 1 ? 'card' : 'cards'}
                  {insightsSummary.nextOverallDue
                    ? ` · Due ${formatShortDate(insightsSummary.nextOverallDue.dueDate)}`
                    : ''}
                </span>
              )}
            </span>
            <ChevronRightIcon size={16} />
          </button>
        )
      )}

      {savedPills.length > 0 && (
        <div class="saved-pills-row" aria-label="Pinned and recent">
          {savedPills.map((item) => {
            const merchant = item.merchantName
              ? data.merchants.find((m) => m.name === item.merchantName)
              : undefined;
            const ch = merchant
              ? getChannelsForMerchant(merchant, channelByMerchant).activeChannel
              : item.defaultChannel;
            const res = hasActiveCards
              ? rankCards({
                  data,
                  categoryId: item.categoryId,
                  channel: ch,
                  usedByCapGroup: activeCapUsage,
                  enabledCardIds: enabledSet,
                  merchantName: item.merchantName,
                })
              : null;
            const win = res?.winner ?? null;
            const dotColor = win ? getCardAccent(win.card) : res?.status === 'avoid' ? '#F43F5E' : '#6B7189';

            return (
              <button
                key={`${item.categoryId}:${item.merchantName ?? ''}`}
                type="button"
                class="saved-pill"
                onClick={() => onSelectSaved(item)}
              >
                {hasActiveCards && (
                  <i class="winner-dot" style={{ background: dotColor }} aria-hidden="true" />
                )}
                <span>
                  {item.label}
                  {hasActiveCards && win ? ` · ${formatRate(win.rate)}` : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <section class="home-section">
        <h2 class="section-heading">{COPY.home.quickTitle}</h2>
        <div class="quick-rows">
          {QUICK_PICKS.map((pick) => {
            const merchant = data.merchants.find(
              (m) => m.name.toLowerCase() === pick.query.toLowerCase()
            );
            const ch =
              pick.channel ??
              (merchant ? getChannelsForMerchant(merchant, channelByMerchant).activeChannel : 'online');
            const res =
              hasActiveCards && merchant
                ? rankCards({
                    data,
                    categoryId: merchant.category,
                    channel: ch,
                    usedByCapGroup: activeCapUsage,
                    enabledCardIds: enabledSet,
                    merchantName: merchant.name,
                  })
                : null;
            const win = res?.winner ?? null;
            const winAccent = win ? getCardAccent(win.card) : undefined;

            return (
              <button
                key={pick.label}
                type="button"
                class="quick-row"
                onClick={() => onSelectQuick(pick)}
              >
                <span
                  class="quick-row__avatar"
                  style={
                    winAccent
                      ? {
                          background: `color-mix(in srgb, ${winAccent} 16%, var(--surface))`,
                          borderColor: `color-mix(in srgb, ${winAccent} 34%, var(--hairline))`,
                          color: `color-mix(in srgb, ${winAccent} 44%, var(--text))`,
                        }
                      : undefined
                  }
                >
                  <CategoryIcon icon={pick.icon} size={18} />
                </span>
                <span class="quick-row__label">{pick.label}</span>
                {win && (
                  <span class="quick-row__win">
                    <i
                      class="winner-dot"
                      style={{ background: getCardAccent(win.card) }}
                      aria-hidden="true"
                    />
                    <span class="tabular">
                      {win.card.short} · {formatRate(win.rate)}
                    </span>
                  </span>
                )}
                <ChevronRightIcon size={16} class="quick-row__chevron" />
              </button>
            );
          })}
        </div>
      </section>

      <section class="home-section">
        <div class="page-head-row" style={{ marginBottom: '12px' }}>
          <h2 class="section-heading" style={{ margin: 0 }}>{COPY.home.walletTitle}</h2>
          {onOpenAddCard && (
            <button type="button" class="text-btn" onClick={onOpenAddCard}>
              + {COPY.cards.addCard}
            </button>
          )}
        </div>
        {data.cards.length === 0 ? (
          <button type="button" class="home-first-card-tile" onClick={onOpenAddCard}>
            <span class="home-first-card-tile__title">+ Add your first card</span>
            <span class="home-first-card-tile__sub">
              Pick from the catalog or enter your own rules
            </span>
          </button>
        ) : (
          <div class="wallet-carousel" role="region" aria-label={COPY.home.walletTitle}>
            {data.cards.map((card) => {
              const isOff = enabledCards[card.id] === false;
              const uCard = userCards?.find((u) => u.id === card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  class={`wallet-carousel__slide ${isOff ? 'is-off' : ''}`}
                  aria-label={`${card.name}, ${card.role}`}
                  onClick={() => onOpenCardDetails(card)}
                >
                  <CardArt
                    card={card}
                    size="carousel"
                    last4={uCard?.last4}
                    privacyMode={privacyMode}
                  />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {personalization && (
        <div class="home-memory-block">
          <p class="home-memory-text">{personalization.memoryLine}</p>
          {personalization.dots.length > 1 && (
            <div class="memory-dots-labeled" aria-label="Active cards best categories">
              {personalization.dots.map((dot) => (
                <span key={dot.cardId} class="memory-dot-chip">
                  <i style={{ background: dot.accent }} aria-hidden="true" />
                  <span>
                    {dot.short}: {dot.bestCategory}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {showInstallHint && (
        <div class="install-banner" role="region" aria-label={COPY.settings.installTitle}>
          <div class="install-banner__copy">
            <DownloadIcon size={16} />
            <span>{isIos ? COPY.settings.iosInstallHint : COPY.pwa.installHint}</span>
          </div>
          <div class="install-banner__actions">
            {!isIos && (
              <button type="button" class="btn btn--primary btn--compact" onClick={onInstallClick}>
                {COPY.settings.installButton}
              </button>
            )}
            <button
              type="button"
              class="icon-btn icon-btn--ghost"
              aria-label={COPY.pwa.dismiss}
              onClick={onDismissInstallHint}
            >
              <ClearIcon size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
