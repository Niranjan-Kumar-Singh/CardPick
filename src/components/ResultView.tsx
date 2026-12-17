import { useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { formatRate, formatRupeeCopy, formatRupees } from '../engine/format';
import { rankCards } from '../engine/rank';
import type { CardsData, Channel } from '../engine/types';
import { BottomSheet } from './BottomSheet';
import { CardArt } from './CardArt';
import {
  AlertIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  CheckIcon,
  PinIcon,
  SparkleIcon,
} from './Icons';

const AMOUNT_CHIPS = [500, 1000, 2000, 5000];

interface ResultViewProps {
  data: CardsData;
  categoryId: string;
  merchantName?: string;
  cardChannel: 'swipe' | 'online';
  activeChannel: Channel;
  amountText: string;
  usedByCapGroup: Record<string, number>;
  enabledCards: Record<string, boolean>;
  isPinned: boolean;
  onChannelChange: (channel: Channel) => void;
  onAmountChange: (value: string) => void;
  onLogSpend: (capGroup: string, amount: number) => void;
  onTogglePin: () => void;
  onBackHome: () => void;
}

export function ResultView({
  data,
  categoryId,
  merchantName,
  cardChannel,
  activeChannel,
  amountText,
  usedByCapGroup,
  enabledCards,
  isPinned,
  onChannelChange,
  onAmountChange,
  onLogSpend,
  onTogglePin,
  onBackHome,
}: ResultViewProps) {
  const [whyOpen, setWhyOpen] = useState(false);
  const [loggedKey, setLoggedKey] = useState<string | null>(null);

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
  const title = merchantName ?? result.category.label;
  const isUpi = activeChannel === 'upi';

  // Compute extra savings compared to the default everyday card or next best backup
  let savingsNote: string | undefined;
  if (winner && amount) {
    const goldxItem = result.ranked.find(
      (r) => r.card.id === 'goldx' || r.card.id === 'goldx_upi'
    );
    const baseline =
      goldxItem && goldxItem.card.id !== winner.card.id
        ? goldxItem
        : result.backups[0];
    if (baseline && winner.reward > baseline.reward + 0.01) {
      const diff = winner.reward - baseline.reward;
      savingsNote = `${formatRupees(diff, true)} more than ${baseline.card.short} here`;
    }
  }

  const warnings: string[] = [];
  if (winner) {
    if (winner.card.acceptance === 'limited') {
      warnings.push(COPY.result.warnings.amex);
    }
    if (winner.card.id === 'millennia' || winner.card.id === 'power') {
      warnings.push(COPY.result.warnings.idfcMinDue);
    }
    if (isUpi || winner.card.id === 'goldx_upi') {
      warnings.push(COPY.result.warnings.upiMerchantOnly);
    }
    const minReq = winner.rule.min_txn ?? winner.card.min_txn;
    if (minReq && !amount) {
      warnings.push(COPY.result.warnings.minTxn(minReq));
    }
  }

  const currentLogKey = winner?.cap && amount ? `${winner.cap.capGroup}:${amount}` : null;
  const wasLogged = currentLogKey !== null && loggedKey === currentLogKey;

  const handleLog = () => {
    if (!winner?.cap || !amount) return;
    onLogSpend(winner.cap.capGroup, amount);
    setLoggedKey(`${winner.cap.capGroup}:${amount}`);
  };

  // Cap bar math
  const cap = winner?.cap;
  const capUsedPct = cap ? Math.min(100, Math.round((cap.used / cap.capSpend) * 100)) : 0;
  const capPreviewPct =
    cap && amount
      ? Math.min(100 - capUsedPct, Math.round((Math.min(amount, cap.left) / cap.capSpend) * 100))
      : 0;
  const capOverflowAmount = cap && amount && amount > cap.left ? amount - cap.left : 0;

  return (
    <div class="result-view">
      <div class="result-header">
        <div class="result-header__left">
          <button type="button" class="back-btn" onClick={onBackHome}>
            <ArrowLeftIcon size={17} />
            <span>{COPY.nav.home}</span>
          </button>
          <div class="result-heading-block">
            <h1 class="result-title">{title}</h1>
            {merchantName && <p class="result-category">{result.category.label}</p>}
          </div>
        </div>
        <button
          type="button"
          class={`pin-btn ${isPinned ? 'is-pinned' : ''}`}
          onClick={onTogglePin}
          aria-pressed={isPinned}
          aria-label={isPinned ? COPY.result.pinned : COPY.result.pin}
        >
          <PinIcon size={16} filled={isPinned} />
          <span>{isPinned ? COPY.result.pinned : COPY.result.pin}</span>
        </button>
      </div>

      <div class="result-controls glass-panel" aria-label="Payment method and amount">
        <div class="controls-top">
          <div class="segmented segmented--compact" role="group" aria-label="Payment channel">
            <button
              type="button"
              class={`segmented__btn ${!isUpi ? 'is-active' : ''}`}
              aria-pressed={!isUpi}
              onClick={() => onChannelChange(cardChannel)}
            >
              {COPY.result.channelCard}
            </button>
            <button
              type="button"
              class={`segmented__btn ${isUpi ? 'is-active' : ''}`}
              aria-pressed={isUpi}
              onClick={() => onChannelChange('upi')}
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

        <div class="amount-chips">
          {AMOUNT_CHIPS.map((val) => (
            <button
              key={val}
              type="button"
              class={`chip chip--small ${amount === val ? 'is-active' : ''}`}
              onClick={() => onAmountChange(amount === val ? '' : String(val))}
            >
              {formatRupees(val)}
            </button>
          ))}
        </div>
      </div>

      <div class="result-body">
        {result.status === 'avoid' && (
          <div class="state-card state-card--avoid" role="status">
            <h2 class="state-card__title">{result.headline}</h2>
            <p class="state-card__body">{formatRupeeCopy(result.subline)}</p>
          </div>
        )}

        {result.status === 'none' && (
          <div class="state-card state-card--none glass-panel" role="status">
            <h2 class="state-card__title">{result.headline}</h2>
            <p class="state-card__body">{formatRupeeCopy(result.subline)}</p>
          </div>
        )}

        {result.status === 'ok' && winner && (
          <div class="winner-block">
            <CardArt
              card={winner.card}
              size="hero"
              rateBadge={formatRate(winner.rate)}
              rewardText={amount ? `${formatRupees(winner.reward, true)} back` : undefined}
              savingsNote={savingsNote}
            />

            <div class="winner-summary glass-panel">
              <p class="winner-reason">{formatRupeeCopy(winner.reasonLine)}</p>
              {winner.alsoVirtualCard && (
                <p class="winner-virtual-note">
                  {COPY.result.alsoVirtual(winner.alsoVirtualCard.short)}
                </p>
              )}
              <div class={`conf-status conf-status--${winner.rule.conf}`}>
                {winner.rule.conf === 'confirmed' ? (
                  <CheckCircleIcon size={15} />
                ) : (
                  <AlertIcon size={15} />
                )}
                <span>
                  {winner.rule.conf === 'confirmed'
                    ? COPY.result.confirmed
                    : COPY.result.unconfirmed}
                </span>
              </div>
            </div>

            {cap && (
              <div class="cap-simulator glass-panel">
                <div class="cap-simulator__head">
                  <span>Monthly cap usage</span>
                  <span class="tabular">
                    {formatRupees(cap.used)} / {formatRupees(cap.capSpend)}
                  </span>
                </div>
                <div class="cap-meter__bar cap-meter__bar--dual" aria-hidden="true">
                  <div
                    class="cap-meter__fill"
                    style={{
                      width: `${capUsedPct}%`,
                      background: winner.card.theme.accent,
                    }}
                  />
                  {capPreviewPct > 0 && (
                    <div
                      class="cap-meter__preview"
                      style={{
                        width: `${capPreviewPct}%`,
                        background: winner.card.theme.accent,
                      }}
                    />
                  )}
                </div>
                {capOverflowAmount > 0 && (
                  <p class="cap-simulator__split">
                    {formatRupees(cap.left)} earns {formatRate(winner.rate)}, remaining{' '}
                    {formatRupees(capOverflowAmount)} earns {formatRate(cap.afterRate)}.
                  </p>
                )}
                {amount && amount > 0 && (
                  <button
                    type="button"
                    class="btn btn--primary cap-simulator__btn"
                    onClick={handleLog}
                    disabled={wasLogged}
                  >
                    {wasLogged ? (
                      <>
                        <CheckIcon size={16} />
                        <span>{COPY.result.spendLogged}</span>
                      </>
                    ) : (
                      <span>Log {formatRupees(amount)} spend</span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {result.backups.length > 0 && (
          <section class="backups" aria-label={COPY.result.backupsTitle}>
            <h2 class="section-heading">{COPY.result.backupsTitle}</h2>
            <ul class="backup-list">
              {result.backups.map((b) => (
                <li key={b.card.id} class="backup-row glass-panel">
                  <span
                    class="swatch-dot swatch-dot--lg"
                    style={{
                      '--dot-color': b.card.theme.to,
                      '--dot-ring': b.card.theme.accent,
                    } as Record<string, string>}
                    aria-hidden="true"
                  />
                  <span class="backup-name">
                    {b.card.short}
                    {b.alsoVirtualCard ? ` / ${b.alsoVirtualCard.short}` : ''}
                  </span>
                  <span class="backup-rate tabular">{formatRate(b.rate)}</span>
                  {amount && (
                    <span class="backup-reward tabular">{formatRupees(b.reward, true)}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {result.perks.length > 0 && (
          <section class="perks" aria-label={COPY.result.perksTitle}>
            <h2 class="section-heading">{COPY.result.perksTitle}</h2>
            <ul class="note-list">
              {result.perks.map((perk) => (
                <li key={perk.id} class="note-item glass-panel">
                  <div class="note-item__row">
                    <SparkleIcon size={16} class="note-item__icon" />
                    <span>{formatRupeeCopy(perk.text)}</span>
                  </div>
                  {perk.volatile && (
                    <span class="note-sub">{COPY.result.volatilePerk}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {warnings.length > 0 && (
          <ul class="warning-list" aria-label="Warnings">
            {warnings.map((w) => (
              <li key={w} class="warning-item">
                <AlertIcon size={16} class="warning-item__icon" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        )}

        <div class="why-row">
          <button
            type="button"
            class="btn btn--glass"
            onClick={() => setWhyOpen(true)}
          >
            {COPY.result.whyButton}
          </button>
        </div>
      </div>

      <BottomSheet
        open={whyOpen}
        title={COPY.result.whyTitle}
        onClose={() => setWhyOpen(false)}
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
                  rows.push({
                    card: item.alsoVirtualCard,
                    isWinner: false,
                    value,
                    note,
                  });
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
                      class="swatch-dot"
                      style={{
                        '--dot-color': row.card.theme.to,
                        '--dot-ring': row.card.theme.accent,
                      } as Record<string, string>}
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
