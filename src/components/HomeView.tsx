import { COPY } from '../copy/en';
import { getChannelsForMerchant, type MerchantChannelMap } from '../engine/channel';
import { formatShortDate } from '../engine/cycles';
import type { CapNudge, HomeTip } from '../engine/engagement';
import { formatDisplayPaise, formatRate } from '../engine/format';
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
import { NotBackedUpChip } from './SyncComponents';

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
  transactionsCount?: number;
  insightsSummary?: InsightsSummary;
  showBackupReminder?: boolean;
  showSetupChecklist?: boolean;
  showCoachMarks?: boolean;
  capNudges?: CapNudge[];
  capCardMissingStatement?: CardDef | null;
  showNotBackedUp?: boolean;
  syncBusy?: boolean;
  onBackupNow?: () => void;
  rotatingTip?: HomeTip | null;
  onDismissTip?: (tipKey: string) => void;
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
  onOpenLogSpend?: () => void;
  onDismissSetupChecklist?: () => void;
  onDismissCoachMarks?: () => void;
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
  transactionsCount = 0,
  insightsSummary,
  showBackupReminder = false,
  showSetupChecklist = false,
  showCoachMarks = false,
  capNudges = [],
  capCardMissingStatement = null,
  showNotBackedUp = false,
  syncBusy = false,
  onBackupNow,
  rotatingTip = null,
  onDismissTip,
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
  onOpenLogSpend,
  onDismissSetupChecklist,
  onDismissCoachMarks,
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
                  `${a.card.short} (${formatDisplayPaise(a.outstandingPaise)}) on ${formatShortDate(a.dueDate)}`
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

      <div class="home-hero-deck">
        <div class="home-hero-deck__glow" aria-hidden="true" />
        <div class="home-hero-deck__top">
          <div>
            <span class="home-hero-eyebrow">Smart Checkout</span>
            <h1 class="home-headline home-headline--hero">
              {COPY.home.headlineLine1}
              <br />
              {COPY.home.headlineLine2}
            </h1>
          </div>
          {hasActiveCards && onOpenLogSpend && (
            <button
              type="button"
              class="btn btn--primary btn--compact home-hero-cta"
              onClick={onOpenLogSpend}
            >
              + Log spend
            </button>
          )}
        </div>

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
            <div class="home-bento-grid" role="region" aria-label="Cycle snapshot">
              <button type="button" class="home-bento-tile" onClick={onOpenInsights}>
                <span class="home-bento-tile__label">This cycle</span>
                <strong class="home-bento-tile__val tabular">
                  <AnimatedMoney value={insightsSummary.totalCycleSpendPaise} privacyMode={false} />
                </strong>
                <span class="home-bento-tile__sub">
                  {summaryState.mode === 'no-spend'
                    ? 'No spend yet'
                    : `${insightsSummary.activeCardsWithSpend} ${insightsSummary.activeCardsWithSpend === 1 ? 'card' : 'cards'} active`}
                </span>
              </button>

              <button type="button" class="home-bento-tile home-bento-tile--ok" onClick={onOpenInsights}>
                <span class="home-bento-tile__label">Earned</span>
                <strong class="home-bento-tile__val tabular" style={{ color: 'var(--ok-text)' }}>
                  +<AnimatedMoney value={insightsSummary.totalRewardEarnedPaise} concise privacyMode={false} />
                </strong>
                <span class="home-bento-tile__sub">Rewards this cycle</span>
              </button>

              {insightsSummary.nextOverallDue ? (
                <button
                  type="button"
                  class="home-bento-tile"
                  onClick={() => onOpenCardDetails(insightsSummary.nextOverallDue!.card as unknown as CardDef)}
                >
                  <span class="home-bento-tile__label">Next due</span>
                  <strong class="home-bento-tile__val tabular">
                    {formatShortDate(insightsSummary.nextOverallDue.dueDate)}
                  </strong>
                  <span class="home-bento-tile__sub">{insightsSummary.nextOverallDue.card.short}</span>
                </button>
              ) : (
                <button type="button" class="home-bento-tile" onClick={onOpenInsights}>
                  <span class="home-bento-tile__label">Wallet</span>
                  <strong class="home-bento-tile__val tabular">{activeWalletCount}</strong>
                  <span class="home-bento-tile__sub">Active {activeWalletCount === 1 ? 'card' : 'cards'}</span>
                </button>
              )}

              <button
                type="button"
                class={`home-bento-tile ${insightsSummary.totalRewardMissedPaise > 0 ? 'home-bento-tile--warn' : ''}`}
                onClick={onOpenInsights}
              >
                <span class="home-bento-tile__label">Missed</span>
                <strong
                  class="home-bento-tile__val tabular"
                  style={
                    insightsSummary.totalRewardMissedPaise > 0
                      ? { color: 'var(--warn-text)' }
                      : undefined
                  }
                >
                  <AnimatedMoney value={insightsSummary.totalRewardMissedPaise} concise privacyMode={false} />
                </strong>
                <span class="home-bento-tile__sub">
                  {insightsSummary.totalRewardMissedPaise > 0 ? 'Could earn more' : 'Optimal choices'}
                </span>
              </button>
            </div>
          )
        )}
      </div>

      {showSetupChecklist && (
        (() => {
          const activeCards = (userCards ?? []).filter((c) => !c.archivedAt);
          const hasCard = activeCards.length > 0;
          const hasLimitAndStmt = activeCards.some((c) => c.limit > 0 && Boolean(c.billingDay));
          const hasSpend = transactionsCount > 0;
          const doneCount = [hasCard, hasLimitAndStmt, hasSpend].filter(Boolean).length;
          const allDone = doneCount === 3;
          const pct = Math.round((doneCount / 3) * 100);
          const r = 14;
          const circ = 2 * Math.PI * r;
          const dashOffset = circ - (pct / 100) * circ;

          return (
            <section class="setup-checklist-card" aria-label="Setup checklist">
              <div class="setup-checklist__head">
                <div class="setup-checklist__title-wrap">
                  <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
                    <circle cx="18" cy="18" r={r} fill="none" stroke="var(--raised)" stroke-width="3.5" />
                    <circle
                      cx="18"
                      cy="18"
                      r={r}
                      fill="none"
                      stroke="var(--signal)"
                      stroke-width="3.5"
                      stroke-linecap="round"
                      stroke-dasharray={String(circ)}
                      stroke-dashoffset={String(dashOffset)}
                      transform="rotate(-90 18 18)"
                    />
                    <text
                      x="18"
                      y="22"
                      text-anchor="middle"
                      font-size="10"
                      font-weight="700"
                      fill="var(--text)"
                    >
                      {doneCount}/3
                    </text>
                  </svg>
                  <div>
                    <strong class="setup-checklist__title">
                      {allDone ? 'All set!' : 'Finish setting up'}
                    </strong>
                    <p class="field-helper">
                      {allDone
                        ? 'Your wallet, billing cycle, and tracking are ready.'
                        : 'Three quick steps to get accurate advice.'}
                    </p>
                  </div>
                </div>
                {onDismissSetupChecklist && (
                  <button
                    type="button"
                    class="icon-btn icon-btn--ghost"
                    aria-label="Dismiss setup checklist"
                    onClick={onDismissSetupChecklist}
                  >
                    <ClearIcon size={16} />
                  </button>
                )}
              </div>
              {!allDone && (
                <div class="setup-checklist__items">
                  <button
                    type="button"
                    class={`setup-check-item ${hasCard ? 'is-done' : ''}`}
                    onClick={onOpenAddCard}
                  >
                    <span>{hasCard ? '✓' : '1'}</span>
                    <span>Add a card</span>
                  </button>
                  <button
                    type="button"
                    class={`setup-check-item ${hasLimitAndStmt ? 'is-done' : ''}`}
                    onClick={() => {
                      if (activeCards[0]) {
                        const rCard = data.cards.find((c) => c.id === activeCards[0].id);
                        if (rCard) onOpenCardDetails(rCard);
                      } else {
                        onOpenAddCard?.();
                      }
                    }}
                  >
                    <span>{hasLimitAndStmt ? '✓' : '2'}</span>
                    <span>Set a limit and statement date</span>
                  </button>
                  <button
                    type="button"
                    class={`setup-check-item ${hasSpend ? 'is-done' : ''}`}
                    onClick={onOpenLogSpend}
                  >
                    <span>{hasSpend ? '✓' : '3'}</span>
                    <span>Log your first spend</span>
                  </button>
                </div>
              )}
            </section>
          );
        })()
      )}

      {showCoachMarks && (
        <div class="coach-marks-card" role="region" aria-label="Quick tips">
          <div class="setup-checklist__head">
            <strong>Quick tour</strong>
            {onDismissCoachMarks && (
              <button
                type="button"
                class="text-btn"
                onClick={onDismissCoachMarks}
              >
                Got it
              </button>
            )}
          </div>
          <ol class="coach-marks-list">
            <li><strong>Search bar below:</strong> type any shop, app, or item.</li>
            <li><strong>Result card:</strong> see the winning card, rate, and warnings.</li>
            <li><strong>+ button above:</strong> log a spend in seconds.</li>
          </ol>
        </div>
      )}

      {showNotBackedUp && onBackupNow && (
        <div class="home-sync-bar">
          <NotBackedUpChip onBackupNow={onBackupNow} busy={syncBusy} />
        </div>
      )}

      {capNudges.length > 0 && (
        <div class="home-nudges-list" role="region" aria-label="Cap nudges">
          {capNudges.map((nudge) => (
            <div key={nudge.capId} class="callout callout--warn home-nudge-row">
              <AlertIcon size={15} class="callout__icon" />
              <span>{nudge.text}</span>
            </div>
          ))}
        </div>
      )}

      {capCardMissingStatement && (
        <button
          type="button"
          class="home-missing-stmt-line"
          onClick={() => onOpenCardDetails(capCardMissingStatement)}
        >
          <span>Set your statement date to track your caps</span>
          <ChevronRightIcon size={15} />
        </button>
      )}

      {rotatingTip && (
        <div class="home-tip-card" role="region" aria-label="Card tip">
          <span class="home-tip-card__text">{rotatingTip.text}</span>
          {onDismissTip && (
            <button
              type="button"
              class="icon-btn icon-btn--ghost"
              aria-label="Dismiss tip"
              onClick={() => onDismissTip(rotatingTip.key)}
            >
              <ClearIcon size={15} />
            </button>
          )}
        </div>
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
        <div class="quick-grid">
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
                class="quick-tile"
                onClick={() => onSelectQuick(pick)}
              >
                <div class="quick-tile__top">
                  <span
                    class="quick-row__avatar"
                    style={
                      winAccent
                        ? {
                            background: `color-mix(in srgb, ${winAccent} 18%, var(--surface))`,
                            borderColor: `color-mix(in srgb, ${winAccent} 38%, var(--hairline))`,
                            color: `color-mix(in srgb, ${winAccent} 48%, var(--text))`,
                          }
                        : undefined
                    }
                  >
                    <CategoryIcon icon={pick.icon} size={18} />
                  </span>
                  {win && (
                    <span class="quick-tile__rate tabular" style={{ color: winAccent ?? 'var(--ok-text)' }}>
                      {formatRate(win.rate)}
                    </span>
                  )}
                </div>
                <span class="quick-tile__label">{pick.label}</span>
                {win && (
                  <span class="quick-tile__card">
                    <i class="winner-dot" style={{ background: getCardAccent(win.card) }} aria-hidden="true" />
                    <span>{win.card.short}</span>
                  </span>
                )}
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
                  onClick={() => onOpenCardDetails(card)}
                >
                  <CardArt
                    card={card}
                    size="carousel"
                    last4={uCard?.last4}
                    privacyMode={false}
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
