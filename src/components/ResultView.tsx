import { useEffect, useRef, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { copyTextWithFallback } from '../engine/clipboard';
import { computeTimingHint, getTodayYmdIST } from '../engine/cycles';
import { formatRate, formatRupeeCopy, formatRupees } from '../engine/format';
import { getUtilisationForCard } from '../engine/ledger';
import { getNoEarnLabel, rankCards } from '../engine/rank';
import { getCardAccent, triggerHaptic } from '../engine/theme';
import type { CardsData, Channel, Transaction, UserCard } from '../engine/types';
import { AnimatedMoney } from './AnimatedMoney';
import { BottomSheet } from './BottomSheet';
import { CardArt } from './CardArt';
import {
  AlertIcon,
  ArrowLeftIcon,
  CalendarIcon,
  CheckCircleIcon,
  CheckIcon,
  CopyIcon,
  InfoIcon,
  PinIcon,
  SparkleIcon,
} from './Icons';
import type { LogTransactionInitial } from './LogTransactionSheet';

const AMOUNT_CHIPS = [200, 500, 1000, 2000, 5000];

interface ResultViewProps {
  data: CardsData;
  userCards?: UserCard[];
  transactions?: Transaction[];
  privacyMode?: boolean;
  categoryId: string;
  merchantName?: string;
  titleLabel?: string;
  searchNote?: string;
  cardChannel: 'swipe' | 'online';
  activeChannel: Channel;
  amountText: string;
  usedByCapGroup: Record<string, number>;
  enabledCards: Record<string, boolean>;
  isPinned: boolean;
  whyOpen: boolean;
  onOpenWhy: () => void;
  onCloseWhy: () => void;
  onChannelChange: (channel: Channel) => void;
  onAmountChange: (value: string) => void;
  onOpenLogSpend: (initial: LogTransactionInitial) => void;
  onOpenAddCard?: () => void;
  onOpenWrongRule?: (info: {
    merchant: string;
    categoryId: string;
    cardId: string;
    rateShown: string;
  }) => void;
  onTogglePin: () => void;
  onBackHome: () => void;
}

export function ResultView({
  data,
  userCards,
  transactions = [],
  privacyMode = false,
  categoryId,
  merchantName,
  titleLabel,
  searchNote,
  cardChannel,
  activeChannel,
  amountText,
  usedByCapGroup,
  enabledCards,
  isPinned,
  whyOpen,
  onOpenWhy,
  onCloseWhy,
  onChannelChange,
  onAmountChange,
  onOpenLogSpend,
  onOpenAddCard,
  onOpenWrongRule,
  onTogglePin,
  onBackHome,
}: ResultViewProps) {
  const [copied, setCopied] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const parsedAmount = Number(amountText);
  const amount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined;

  const enabledSet = new Set(
    data.cards.filter((c) => enabledCards[c.id] !== false).map((c) => c.id)
  );

  const result = rankCards({
    data,
    categoryId,
    channel: activeChannel,
    amount,
    usedByCapGroup,
    enabledCardIds: enabledSet,
    merchantName,
  });

  const winner = result.winner;
  const title = merchantName ?? titleLabel ?? result.category.label;
  const isUpi = activeChannel === 'upi';

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, [categoryId, merchantName, titleLabel]);

  const rewardSummary =
    winner && amount
      ? `About ${formatRupees(winner.reward)} back on ${formatRupees(amount)}`
      : undefined;

  const noEarnMessage =
    result.status === 'none'
      ? result.allBelowMinTxn
        ? result.headline
        : getNoEarnLabel(result.category.id)
      : '';

  const liveAnnouncement = winner
    ? amount
      ? `${title}: use ${winner.card.name} for ${formatRate(winner.rate)}, about ${formatRupees(winner.reward)} back`
      : `${title}: use ${winner.card.name} for ${formatRate(winner.rate)}`
    : result.noActiveCards
      ? `${title}: Add a card to see which one to use`
      : result.status === 'none'
        ? `${title}: ${noEarnMessage}`
        : `${title}: ${result.headline}`;

  const handleCopy = async () => {
    if (!winner) return;
    const summary = amount
      ? `${title}: ${winner.card.short} ${formatRate(winner.rate)}, about ${formatRupees(winner.reward)} on ${formatRupees(amount)}`
      : `${title}: ${winner.card.short} ${formatRate(winner.rate)}`;
    const ok = await copyTextWithFallback(summary);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const warnings: string[] = [];
  if (winner) {
    const util = userCards ? getUtilisationForCard(winner.card.id, userCards, transactions) : undefined;
    if (util && util.utilisation >= 0.8) {
      warnings.push('Near your limit — using 80% or more can lower your credit score.');
    }
    if (winner.rule.conf !== 'confirmed') {
      warnings.push(COPY.result.unconfirmed);
    }
    if (winner.card.acceptance === 'limited') {
      warnings.push(COPY.result.warnings.amex);
    }
    if (winner.card.notes.some((n) => n.toLowerCase().includes('minimum due'))) {
      warnings.push(COPY.result.warnings.idfcMinDue);
    }
    if (isUpi || winner.card.acceptance === 'upi_only') {
      warnings.push(COPY.result.warnings.upiMerchantOnly);
    }
    const minReq = winner.rule.min_txn ?? winner.card.min_txn;
    if (minReq && !amount) {
      warnings.push(COPY.result.warnings.minTxn(minReq));
    }
  }

  const timingHint =
    userCards && amount && amount >= 5000
      ? computeTimingHint({
          rankResult: result,
          userCards,
          amountRupees: amount,
          todayYmd: getTodayYmdIST(),
        })
      : null;

  const cap = winner?.cap;
  const canLogSpend = Boolean(winner);

  return (
    <div class="result-view">
      {/* 1. Back arrow, merchant name, category + copy/pin */}
      <div class="result-header">
        <button
          type="button"
          class="icon-btn"
          aria-label={COPY.nav.home}
          onClick={onBackHome}
        >
          <ArrowLeftIcon size={18} />
        </button>

        <div class="result-header__title-wrap">
          <h1 ref={titleRef} tabIndex={-1} class="result-title">
            {title}
          </h1>
          {(merchantName || (titleLabel && result.category.label.toLowerCase() !== title.toLowerCase())) && (
            <p class="result-category">{result.category.label}</p>
          )}
        </div>
        <span class="sr-only" aria-live="polite">
          {liveAnnouncement}
        </span>

        <div class="result-header__actions">
          {winner && (
            <button
              type="button"
              class="icon-btn"
              aria-label={copied ? COPY.result.copied : COPY.result.copySummary}
              title={copied ? COPY.result.copied : COPY.result.copySummary}
              onClick={handleCopy}
            >
              {copied ? <CheckIcon size={17} /> : <CopyIcon size={17} />}
            </button>
          )}
          <button
            type="button"
            class={`icon-btn ${isPinned ? 'is-pinned' : ''}`}
            onClick={() => {
              triggerHaptic(8);
              onTogglePin();
            }}
            aria-pressed={isPinned}
            aria-label={isPinned ? COPY.result.pinned : COPY.result.pin}
          >
            <PinIcon size={17} filled={isPinned} />
          </button>
        </div>
      </div>

      {/* 2. Hero card art with attached thin cap meter bar */}
      {result.status === 'not_found' ? (
        <div class="state-card state-card--none" role="status">
          <h2 class="state-card__title">{result.headline}</h2>
          <p class="state-card__body">{result.subline}</p>
          <div class="result-actions" style={{ marginTop: '12px' }}>
            <button type="button" class="btn btn--primary" onClick={onBackHome}>
              Back home
            </button>
          </div>
        </div>
      ) : result.noActiveCards ? (
        <div class="state-card state-card--no-cards" role="status">
          <h2 class="state-card__title">Add a card to see which one to use</h2>
          <p class="state-card__body">
            Add at least one card to compare reward rates for {title}.
          </p>
          {onOpenAddCard && (
            <button type="button" class="btn btn--primary" onClick={onOpenAddCard}>
              Add card
            </button>
          )}
        </div>
      ) : (
        <>
          {result.status === 'avoid' && (
            <div class="state-card state-card--avoid" role="status">
              <h2 class="state-card__title">{result.headline}</h2>
              <p class="state-card__body">{formatRupeeCopy(result.subline)}</p>
            </div>
          )}

          {result.status === 'none' && (
            <div class="state-card state-card--none" role="status">
              <h2 class="state-card__title">{noEarnMessage}</h2>
              <p class="state-card__body">{formatRupeeCopy(result.subline)}</p>
            </div>
          )}
        </>
      )}

      {result.status === 'ok' && winner && (
        <div key={`${winner.card.id}-${activeChannel}`} class="winner-hero-wrap">
          <CardArt
            card={winner.card}
            size="hero"
            last4={userCards?.find((u) => u.id === winner.card.id)?.last4}
            privacyMode={privacyMode}
            rateBadge={formatRate(winner.rate)}
            rewardText={
              amount ? (
                <>
                  {'≈ '}
                  <AnimatedMoney
                    value={winner.reward}
                    unit="rupees"
                    concise
                    privacyMode={privacyMode}
                  />
                  {' back'}
                </>
              ) : (
                rewardSummary
              )
            }
            reasonLine={formatRupeeCopy(winner.reasonLine)}
            capProgress={cap ? { used: cap.used, limit: cap.capSpend } : null}
          />
          <div class="winner-submeta">
            {winner.alsoVirtualCard && (
              <span class="winner-submeta__item">
                {COPY.result.alsoVirtual(winner.alsoVirtualCard.short)}
              </span>
            )}
            {winner.rule.conf === 'confirmed' && (
              <span class="winner-submeta__confirmed">
                <CheckCircleIcon size={14} />
                <span>Confirmed by the bank, checked {data.meta.last_verified}</span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* 3. Card or UPI segmented pill + amount field on one row + scrolling chips */}
      {result.status !== 'not_found' && !result.noActiveCards && (
        <div class="result-controls" aria-label="Payment method and amount">
        <div class="controls-row">
          <div class="segmented" role="group" aria-label="Payment channel">
            <button
              type="button"
              class={`segmented__btn ${!isUpi ? 'is-active' : ''}`}
              aria-pressed={!isUpi}
              onClick={() => {
                triggerHaptic(8);
                onChannelChange(cardChannel);
              }}
            >
              {COPY.result.channelCard}
            </button>
            <button
              type="button"
              class={`segmented__btn ${isUpi ? 'is-active' : ''}`}
              aria-pressed={isUpi}
              onClick={() => {
                triggerHaptic(8);
                onChannelChange('upi');
              }}
            >
              {COPY.result.channelUpi}
            </button>
          </div>

          <div class="amount-box">
            <label class="sr-only" for="amount-input">
              {COPY.result.amountLabel}
            </label>
            <span class="amount-box__prefix" aria-hidden="true">₹</span>
            <input
              id="amount-input"
              name="amount"
              class="amount-box__input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder={COPY.result.amountPlaceholder}
              value={amountText}
              onInput={(e) => {
                const digits = (e.currentTarget.value || '').replace(/[^0-9]/g, '');
                onAmountChange(digits);
              }}
            />
          </div>
        </div>

        <div class="amount-scroll" aria-label="Quick amounts">
          {AMOUNT_CHIPS.map((val) => (
            <button
              key={val}
              type="button"
              class={`amount-chip ${amount === val ? 'is-active' : ''}`}
              onClick={() => onAmountChange(amount === val ? '' : String(val))}
            >
              {formatRupees(val)}
            </button>
          ))}
        </div>
      </div>
      )}

      {/* 4. "Also works" swipeable row of backup mini-cards */}
      {result.backups.length > 0 && (
        <section class="also-works" aria-label={COPY.result.alsoWorksTitle}>
          <h2 class="section-heading">{COPY.result.alsoWorksTitle}</h2>
          <div class="backup-scroll">
            {result.backups.map((b) => (
              <div key={b.card.id} class="backup-mini">
                <div class="backup-mini__top">
                  <i
                    class="winner-dot"
                    style={{ background: getCardAccent(b.card) }}
                    aria-hidden="true"
                  />
                  <span class="backup-mini__name">
                    {b.card.short}
                    {b.alsoVirtualCard ? ` / ${b.alsoVirtualCard.short}` : ''}
                  </span>
                </div>
                <div class="backup-mini__metrics tabular">
                  <span class="backup-mini__rate">{formatRate(b.rate)}</span>
                  {typeof amount === 'number' && amount > 0 && (
                    <span class="backup-mini__reward">{formatRupees(b.reward, true)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Perks, timing hint, search notes, and warnings as small tinted callouts */}
      {(result.perks.length > 0 || warnings.length > 0 || searchNote || timingHint) && (
        <div class="callouts-stack">
          {timingHint && (
            <div class="callout callout--info" role="status">
              <CalendarIcon size={16} class="callout__icon" />
              <span>{timingHint}</span>
            </div>
          )}

          {searchNote && (
            <div class="callout callout--info">
              <InfoIcon size={16} class="callout__icon" />
              <span>{formatRupeeCopy(searchNote)}</span>
            </div>
          )}

          {result.perks.map((perk) => (
            <div key={perk.id} class="callout callout--perk">
              <SparkleIcon size={16} class="callout__icon" />
              <div class="callout__text">
                <span>{formatRupeeCopy(perk.text)}</span>
                {perk.volatile && <span class="callout__sub">{COPY.result.volatilePerk}</span>}
              </div>
            </div>
          ))}

          {warnings.map((w) => (
            <div key={w} class="callout callout--warn">
              <AlertIcon size={16} class="callout__icon" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* 6. "Why this card?" + "Log this spend" */}
      {result.status !== 'not_found' && !result.noActiveCards && (
        <div class="result-actions">
          <button type="button" class="btn btn--surface" onClick={onOpenWhy}>
            {COPY.result.whyButton}
          </button>

          {canLogSpend && winner && (
            <button
              type="button"
              class="btn btn--primary"
              onClick={() => {
                triggerHaptic(8);
                onOpenLogSpend({
                  cardId: winner.card.id,
                  amountRupees: amount ? String(amount) : '',
                  merchant: title,
                  categoryId: result.category.id,
                  channel: activeChannel,
                });
              }}
            >
              {COPY.result.logSpend}
            </button>
          )}
        </div>
      )}

      {result.status !== 'not_found' && !result.noActiveCards && onOpenWrongRule && (
        <div class="result-report-row">
          <button
            type="button"
            class="text-btn result-report-link"
            onClick={() =>
              onOpenWrongRule({
                merchant: title,
                categoryId: result.category.id,
                cardId: winner?.card.id ?? '',
                rateShown: winner ? formatRate(winner.rate) : '0%',
              })
            }
          >
            Wrong or missing? Tell us
          </button>
        </div>
      )}

      <BottomSheet
        open={whyOpen}
        title={COPY.result.whyTitle}
        onClose={onCloseWhy}
      >
        <ul class="why-list">
          {(() => {
            const rows: Array<{
              card: (typeof data.cards)[number];
              isWinner: boolean;
              value: string;
              note: string;
            }> = [];
            const seen = new Set<string>();

            result.ranked.forEach((item, idx) => {
              const value = amount
                ? `${formatRate(item.rate)} (${formatRupees(item.reward, true)})`
                : formatRate(item.rate);
              const note = formatRupeeCopy(item.reasonLine);
              rows.push({ card: item.card, isWinner: idx === 0, value, note });
              seen.add(item.card.id);
              if (item.alsoVirtualCard) {
                rows.push({
                  card: item.alsoVirtualCard,
                  isWinner: false,
                  value,
                  note: `${note} (shares limit with ${item.card.short})`,
                });
                seen.add(item.alsoVirtualCard.id);
              }
            });

            for (const item of result.zeroCards) {
              if (!seen.has(item.card.id)) {
                const value = amount ? formatRupees(0, true) : formatRate(0);
                const note = formatRupeeCopy(item.reasonLine);
                rows.push({ card: item.card, isWinner: false, value, note });
                seen.add(item.card.id);
                if (item.alsoVirtualCard && !seen.has(item.alsoVirtualCard.id)) {
                  rows.push({ card: item.alsoVirtualCard, isWinner: false, value, note });
                  seen.add(item.alsoVirtualCard.id);
                }
              }
            }

            for (const item of result.unknownCards) {
              if (!seen.has(item.card.id)) {
                rows.push({
                  card: item.card,
                  isWinner: false,
                  value: COPY.result.unknownTitle,
                  note: formatRupeeCopy(item.reasonLine),
                });
                seen.add(item.card.id);
              }
            }

            for (const card of data.cards) {
              if (seen.has(card.id)) continue;
              if (enabledCards[card.id] === false) {
                rows.push({
                  card,
                  isWinner: false,
                  value: 'Off',
                  note: 'Switched off in My cards',
                });
              } else if (!card.supports.includes(activeChannel)) {
                rows.push({
                  card,
                  isWinner: false,
                  value: 'N/A',
                  note: `Does not support ${activeChannel}`,
                });
              } else {
                rows.push({
                  card,
                  isWinner: false,
                  value: formatRate(0),
                  note: formatRupeeCopy(result.category.note ?? 'Do not use a card'),
                });
              }
            }

            return rows.map((row) => (
              <li
                key={row.card.id}
                class={`why-item ${row.isWinner ? 'why-item--winner' : ''}`}
              >
                <div class="why-item__top">
                  <span class="why-item__name">
                    <i
                      class="winner-dot"
                      style={{ background: getCardAccent(row.card) }}
                      aria-hidden="true"
                    />
                    {row.card.name}
                    {row.isWinner && <span class="winner-tag">Best</span>}
                  </span>
                  <span class="why-item__value tabular">{row.value}</span>
                </div>
                {row.note && <p class="why-item__note">{row.note}</p>}
              </li>
            ));
          })()}
        </ul>
      </BottomSheet>
    </div>
  );
}
