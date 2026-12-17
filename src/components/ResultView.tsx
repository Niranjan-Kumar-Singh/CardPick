import { useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { formatRate, formatRupees } from '../engine/format';
import { rankCards } from '../engine/rank';
import type { CardsData, Channel } from '../engine/types';
import { BottomSheet } from './BottomSheet';
import { CardArt } from './CardArt';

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

  const canLogSpend = Boolean(winner?.cap && amount && amount > 0);
  const currentLogKey = winner?.cap && amount ? `${winner.cap.capGroup}:${amount}` : null;
  const wasLogged = currentLogKey !== null && loggedKey === currentLogKey;

  const handleLog = () => {
    if (!winner?.cap || !amount) return;
    onLogSpend(winner.cap.capGroup, amount);
    setLoggedKey(`${winner.cap.capGroup}:${amount}`);
  };

  return (
    <div class="result-view">
      <div class="result-header">
        <div>
          <button type="button" class="back-link" onClick={onBackHome}>
            {COPY.nav.home}
          </button>
          <h1 class="result-title">{title}</h1>
          {merchantName && <p class="result-category">{result.category.label}</p>}
        </div>
        <button
          type="button"
          class={`chip chip--small ${isPinned ? 'chip--pinned' : ''}`}
          onClick={onTogglePin}
          aria-pressed={isPinned}
        >
          {isPinned ? COPY.result.pinned : COPY.result.pin}
        </button>
      </div>

      <div class="result-body">
        {result.status === 'avoid' && (
          <div class="state-card state-card--avoid" role="status">
            <h2 class="state-card__title">{result.headline}</h2>
            <p class="state-card__body">{result.subline}</p>
          </div>
        )}

        {result.status === 'none' && (
          <div class="state-card state-card--none" role="status">
            <h2 class="state-card__title">{result.headline}</h2>
            <p class="state-card__body">{result.subline}</p>
          </div>
        )}

        {result.status === 'ok' && winner && (
          <div class="winner-block">
            <CardArt
              card={winner.card}
              size="hero"
              rateBadge={formatRate(winner.rate)}
              rewardText={amount ? `${formatRupees(winner.reward, true)} back` : undefined}
            />

            <div class="winner-meta">
              <p class="winner-reason">{winner.reasonLine}</p>
              {winner.alsoVirtualCard && (
                <p class="winner-virtual-note">
                  {COPY.result.alsoVirtual(winner.alsoVirtualCard.short)}
                </p>
              )}
              <span class={`conf-pill conf-pill--${winner.rule.conf}`}>
                {winner.rule.conf === 'confirmed'
                  ? COPY.result.confirmed
                  : COPY.result.unconfirmed}
              </span>
            </div>

            {canLogSpend && (
              <div class="log-row">
                <button
                  type="button"
                  class="btn btn--primary"
                  onClick={handleLog}
                  disabled={wasLogged}
                >
                  {wasLogged ? COPY.result.spendLogged : COPY.result.logSpend}
                </button>
              </div>
            )}
          </div>
        )}

        {result.backups.length > 0 && (
          <section class="backups" aria-label={COPY.result.backupsTitle}>
            <h2 class="section-heading">{COPY.result.backupsTitle}</h2>
            <ul class="backup-list">
              {result.backups.map((b) => (
                <li key={b.card.id} class="backup-row">
                  <span
                    class="backup-dot"
                    style={{ background: b.card.theme.to }}
                    aria-hidden="true"
                  />
                  <span class="backup-name">
                    {b.card.short}
                    {b.alsoVirtualCard ? ` / ${b.alsoVirtualCard.short}` : ''}
                  </span>
                  <span class="backup-rate">{formatRate(b.rate)}</span>
                  {amount && (
                    <span class="backup-reward">{formatRupees(b.reward, true)}</span>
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
                <li key={perk.id} class="note-item">
                  <span>{perk.text}</span>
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
                {w}
              </li>
            ))}
          </ul>
        )}

        <div class="why-row">
          <button
            type="button"
            class="btn btn--ghost"
            onClick={() => setWhyOpen(true)}
          >
            {COPY.result.whyButton}
          </button>
        </div>
      </div>

      <div class="result-controls" aria-label="Payment method and amount">
        <div class="controls-top">
          <div class="segmented" role="group" aria-label="Payment channel">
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
            <span class="amount-box__prefix" aria-hidden="true">Rs</span>
            <input
              id="amount-input"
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

      <BottomSheet
        open={whyOpen}
        title={COPY.result.whyTitle}
        onClose={() => setWhyOpen(false)}
      >
        <ul class="why-list">
          {data.cards.map((card) => {
            const isOff = enabledCards[card.id] === false;
            const supports = card.supports.includes(activeChannel);
            const rankedItem = result.ranked.find(
              (r) => r.card.id === card.id || r.alsoVirtualCard?.id === card.id
            );
            const zeroItem = result.zeroCards.find(
              (r) => r.card.id === card.id || r.alsoVirtualCard?.id === card.id
            );
            const unknownItem = result.unknownCards.find((u) => u.card.id === card.id);
            const rule = result.category.rates[card.id];

            let statusText = '';
            let valueText = '';

            if (isOff) {
              statusText = 'Switched off in My cards';
              valueText = 'Off';
            } else if (!supports) {
              statusText = `Does not support ${activeChannel}`;
              valueText = 'N/A';
            } else if (unknownItem) {
              statusText = unknownItem.reasonLine;
              valueText = COPY.result.unknownTitle;
            } else if (rankedItem) {
              statusText = rankedItem.reasonLine;
              valueText = amount
                ? `${formatRate(rankedItem.rate)}, ${formatRupees(rankedItem.reward, true)}`
                : formatRate(rankedItem.rate);
            } else if (zeroItem) {
              statusText = zeroItem.reasonLine;
              valueText = amount ? formatRupees(0, true) : formatRate(0);
            } else if (result.status === 'avoid') {
              statusText = result.category.note ?? 'Do not use a card';
              valueText = formatRate(0);
            } else if (rule) {
              statusText = rule.note ?? '';
              valueText = rule.rate === null ? 'Unknown' : formatRate(rule.rate);
            }

            return (
              <li key={card.id} class="why-item">
                <div class="why-item__top">
                  <span class="why-item__name">{card.name}</span>
                  <span class="why-item__value">{valueText}</span>
                </div>
                {statusText && <p class="why-item__note">{statusText}</p>}
              </li>
            );
          })}
        </ul>
      </BottomSheet>
    </div>
  );
}
