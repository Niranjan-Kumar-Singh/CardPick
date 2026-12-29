import { useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { maskLast4, needsLimitOrBillingPrompt } from '../engine/cardsModel';
import { formatDisplayPaise, formatDisplayRupees } from '../engine/format';
import { getFeeWaiverProgress } from '../engine/engagement';
import { getCardOutstandingPaise, computeLimitGroupUtilisation } from '../engine/ledger';
import { getCardCycleStatus, getTodayYmdIST } from '../engine/cycles';
import { getCardAccent, triggerHaptic } from '../engine/theme';
import type { CapDef, CardDef, Transaction, UserCard } from '../engine/types';
import { CardArt } from './CardArt';
import { ConfirmModal } from './ConfirmModal';
import { AlertIcon, PlusIcon } from './Icons';
import { NotBackedUpChip, SyncStatusChip } from './SyncComponents';
import type { SyncStatus } from '../engine/types';

interface CardsViewProps {
  userCards: UserCard[];
  runtimeCards: CardDef[];
  caps: CapDef[];
  transactions: Transaction[];
  activeCapUsage: Record<string, number>;
  privacyMode?: boolean;
  syncEnabled?: boolean;
  syncStatus?: SyncStatus;
  lastSyncedAt?: number;
  hasUnsyncedChanges?: boolean;
  syncBusy?: boolean;
  onSyncRetry?: () => void;
  onSyncReconnect?: () => void;
  onOpenCard: (cardId: string) => void;
  onOpenAddCard: () => void;
  onOpenSmsImport?: () => void;
  onUpdateCard: (card: UserCard) => void;
  onRestoreCard: (cardId: string) => void;
  onDeleteCardPermanent: (cardId: string) => void;
  onChangeCapUsed: (capId: string, used: number) => void;
}

export function CardsView({
  userCards,
  runtimeCards,
  caps,
  transactions,
  activeCapUsage,
  privacyMode = false,
  syncEnabled = false,
  syncStatus = 'idle',
  lastSyncedAt,
  hasUnsyncedChanges = false,
  syncBusy = false,
  onSyncRetry,
  onSyncReconnect,
  onOpenCard,
  onOpenAddCard,
  onOpenSmsImport,
  onUpdateCard,
  onRestoreCard,
  onDeleteCardPermanent,
  onChangeCapUsed,
}: CardsViewProps) {
  const activeWalletCards = userCards.filter((c) => !c.archivedAt);
  const archivedCards = userCards.filter((c) => Boolean(c.archivedAt));
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [risingCardId, setRisingCardId] = useState<string | null>(null);

  const txCountForCard = (cardId: string) =>
    transactions.filter((t) => t.cardId === cardId).length;

  const utilGroups = computeLimitGroupUtilisation(userCards, transactions);
  const todayYmd = getTodayYmdIST();
  const missingMetaCards = activeWalletCards.filter(needsLimitOrBillingPrompt);

  return (
    <div class="cards-view">
      <div class="page-head-row" style={{ flexWrap: 'wrap', gap: '8px' }}>
        <h1 class="page-title" style={{ whiteSpace: 'nowrap' }}>{COPY.cards.title}</h1>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {onOpenSmsImport && activeWalletCards.length > 0 && (
            <button type="button" class="btn btn--surface btn--small" onClick={onOpenSmsImport}>
              Import SMS
            </button>
          )}
          <button type="button" class="btn btn--primary btn--small" onClick={onOpenAddCard}>
            <PlusIcon size={16} />
            <span>{COPY.cards.addCard}</span>
          </button>
        </div>
      </div>

      {syncEnabled && (
        <div class="cards-sync-bar">
          {hasUnsyncedChanges && onSyncReconnect ? (
            <NotBackedUpChip onBackupNow={onSyncReconnect} busy={syncBusy} compact />
          ) : (
            <SyncStatusChip
              status={syncStatus}
              lastSyncedAt={lastSyncedAt}
              compact
              onRetry={onSyncRetry}
              onReconnect={onSyncReconnect}
            />
          )}
        </div>
      )}

      {activeWalletCards.length === 0 ? (
        <div class="empty-state">
          <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <rect x="8" y="16" width="48" height="32" rx="7" stroke="currentColor" stroke-opacity="0.35" stroke-width="2.5" />
            <path d="M8 26h48M18 36h14" stroke="currentColor" stroke-opacity="0.6" stroke-width="2.5" stroke-linecap="round" />
            <circle cx="48" cy="44" r="10" fill="var(--surface)" stroke="var(--signal)" stroke-width="2.2" />
            <path d="M48 40v8M44 44h8" stroke="var(--signal)" stroke-width="2.2" stroke-linecap="round" />
          </svg>
          <p class="empty-state__title">No active cards in your wallet</p>
          <p class="empty-state__sub">Add a card from the catalog or enter your own rules.</p>
          <button type="button" class="btn btn--primary" onClick={onOpenAddCard}>
            {COPY.cards.addCard}
          </button>
        </div>
      ) : (
        <>
          {missingMetaCards.length > 0 && (
            <button
              type="button"
              class="callout callout--warn cards-missing-banner"
              onClick={() => onOpenCard(missingMetaCards[0].id)}
            >
              <AlertIcon size={16} class="callout__icon" />
              <span>
                {missingMetaCards.length}{' '}
                {missingMetaCards.length === 1 ? 'card needs' : 'cards need'} a limit and billing
                date
              </span>
            </button>
          )}

          {/* Vertical Wallet Stack */}
          <div class="wallet-stack" role="list" aria-label="Wallet stack">
            {activeWalletCards.map((card, idx) => {
              const rCard = runtimeCards.find((c) => c.id === card.id);
              const showPrompt = needsLimitOrBillingPrompt(card);
              const util = utilGroups.find((g) => g.cardIds.includes(card.id));
              const cycleStatus = card.billingDay
                ? getCardCycleStatus(todayYmd, card.billingDay, card.dueDay)
                : null;
              const outstanding = getCardOutstandingPaise(card, transactions);
              const feeWaiver = getFeeWaiverProgress(
                card,
                transactions
                  .filter((t) => t.cardId === card.id && t.type === 'spend')
                  .reduce((s, t) => s + t.amount, 0)
              );
              const isDueSoon = Boolean(
                cycleStatus?.nextDueDate &&
                  outstanding > 0 &&
                  cycleStatus.daysUntilDue !== undefined &&
                  cycleStatus.daysUntilDue <= 5
              );
              const isRising = risingCardId === card.id;
              const fallbackCard: CardDef = rCard ?? {
                id: card.id,
                name: card.nickname,
                short: card.short,
                network: card.network,
                form: card.form,
                role: card.role ?? card.issuer,
                theme: card.theme,
                supports: card.supports,
                limit_group: card.limitGroup ?? card.id,
                reward_currency: card.rewardCurrency ?? '₹',
                acceptance: card.acceptance ?? 'wide',
                fees: { joining: 0, annual: card.annualFee, waiver: '', conf: 'unverified' },
                notes: card.notes ?? [],
              };

              return (
                <div
                  key={card.id}
                  role="listitem"
                  class={`wallet-stack__slot ${idx > 0 ? 'wallet-stack__slot--stacked' : ''} ${
                    isRising ? 'is-rising' : ''
                  } ${card.active ? '' : 'is-off'}`}
                  style={{ zIndex: idx + 1 }}
                >
                  <button
                    type="button"
                    class="wallet-stack__card-btn"
                    onPointerDown={() => setRisingCardId(card.id)}
                    onPointerUp={() => setRisingCardId(null)}
                    onPointerLeave={() => setRisingCardId(null)}
                    onPointerCancel={() => setRisingCardId(null)}
                    onClick={() => {
                      triggerHaptic(6);
                      setRisingCardId(null);
                      onOpenCard(card.id);
                    }}
                  >
                    <CardArt
                      card={fallbackCard}
                      size="sheet"
                      last4={card.last4}
                      privacyMode={privacyMode}
                    />
                    <span class="wallet-stack__top-meta">
                      {card.last4 && (
                        <span class={`wallet-stack__pill tabular ${privacyMode ? 'is-masked' : ''}`}>
                          {maskLast4(card.last4)}
                        </span>
                      )}
                      {util && util.limitPaise > 0 && (
                        <span class={`wallet-stack__pill tabular ${privacyMode ? 'is-masked' : ''}`}>
                          {Math.round(util.utilisation * 100)}% used · {formatDisplayPaise(util.outstandingPaise)}
                        </span>
                      )}
                      {isDueSoon && cycleStatus && (
                        <span class="wallet-stack__pill wallet-stack__pill--due">
                          Due in {cycleStatus.daysUntilDue}d
                        </span>
                      )}
                      {feeWaiver && (
                        <span class="wallet-stack__pill">
                          {feeWaiver.label}
                        </span>
                      )}
                      {showPrompt && (
                        <span
                          class="wallet-stack__needs-dot"
                          title="Needs limit and billing date"
                          aria-label="Needs limit and billing date"
                        />
                      )}
                      {!card.active && (
                        <span class="wallet-stack__pill wallet-stack__pill--off">Paused</span>
                      )}
                    </span>
                  </button>
                </div>
              );
            })}

            {/* "+" Add card tile */}
            <div role="listitem" class="wallet-stack__add-slot">
              <button
                type="button"
                class="wallet-stack__add-tile"
                style={{ zIndex: activeWalletCards.length + 2 }}
                onClick={() => {
                  triggerHaptic(6);
                  onOpenAddCard();
                }}
              >
                <span class="wallet-stack__add-plus" aria-hidden="true">
                  <PlusIcon size={20} />
                </span>
                <span class="wallet-stack__add-copy">
                  <strong>+ {COPY.cards.addCard}</strong>
                  <span>Pick from Indian catalog or build custom rules</span>
                </span>
              </button>
            </div>
          </div>

          {/* Quick ranking toggles */}
          <section class="limits-section" aria-label="Ranking switches">
            <h2 class="section-heading">{COPY.cards.inWallet}</h2>
            <div class="cards-quick-switches">
              {activeWalletCards.map((card) => {
                const toggleId = `toggle-card-${card.id}`;
                return (
                  <div key={card.id} class={`quick-switch-row ${card.active ? '' : 'card-row--off'}`}>
                    <button
                      type="button"
                      class="quick-switch-row__label"
                      onClick={() => onOpenCard(card.id)}
                    >
                      <span
                        class="winner-dot"
                        style={{ background: getCardAccent(card) }}
                        aria-hidden="true"
                      />
                      <span>{card.nickname}</span>
                      {card.last4 && (
                        <span class={`card-row__last4 tabular ${privacyMode ? 'is-masked' : ''}`}>
                          {maskLast4(card.last4)}
                        </span>
                      )}
                    </button>
                    <label class="toggle-switch" for={toggleId}>
                      <span class="sr-only">
                        {COPY.cards.inWallet} — {card.nickname}
                      </span>
                      <input
                        id={toggleId}
                        name={toggleId}
                        type="checkbox"
                        class="toggle-switch__input"
                        checked={card.active}
                        onChange={(e) => {
                          triggerHaptic(8);
                          onUpdateCard({
                            ...card,
                            active: e.currentTarget.checked,
                            updatedAt: Date.now(),
                          });
                        }}
                      />
                      <span class="toggle-switch__track" aria-hidden="true">
                        <span class="toggle-switch__thumb" />
                      </span>
                    </label>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      {/* Limits this cycle section */}
      {caps.length > 0 && (
        <section class="limits-section">
          <h2 class="section-heading">{COPY.cards.limitsTitle}</h2>
          <div class="limits-list">
            {caps.map((cap) => {
              const card = activeWalletCards.find((c) => c.id === cap.card);
              const used = activeCapUsage[cap.id] ?? 0;
              const scale = Math.min(1, Math.max(0, used / Math.max(1, cap.limit_spend)));
              const capInputId = `cap-used-${cap.id}`;
              const accent = card ? getCardAccent(card) : '#3DF2A6';

              return (
                <div key={cap.id} class="cap-meter">
                  <div class="cap-meter__head">
                    <span>
                      {card?.short} · {cap.label}
                    </span>
                    <span class={`tabular ${privacyMode ? 'is-masked' : ''}`}>
                      {formatDisplayRupees(used)} {COPY.cards.ofLabel} {formatDisplayRupees(cap.limit_spend)}
                    </span>
                  </div>
                  <div class="cap-meter__bar" aria-hidden="true">
                    <div
                      class="cap-meter__fill"
                      style={{ transform: `scaleX(${scale})`, background: accent }}
                    />
                  </div>
                  <div class="cap-meter__actions">
                    <label class="cap-meter__edit" for={capInputId}>
                      <span>{COPY.cards.editCapLabel}</span>
                      <input
                        id={capInputId}
                        name={capInputId}
                        type="number"
                        min={0}
                        step={50}
                        value={used}
                        onChange={(e) => {
                          const next = Math.max(0, Number(e.currentTarget.value) || 0);
                          onChangeCapUsed(cap.id, next);
                        }}
                      />
                    </label>
                    <div class="cap-meter__steppers">
                      <button
                        type="button"
                        class="step-btn"
                        onClick={() => onChangeCapUsed(cap.id, used + 500)}
                      >
                        +₹500
                      </button>
                      <button
                        type="button"
                        class="step-btn"
                        onClick={() => onChangeCapUsed(cap.id, Math.max(0, used - 500))}
                      >
                        -₹500
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Archived cards */}
      {archivedCards.length > 0 && (
        <section class="limits-section">
          <h2 class="section-heading">{COPY.cards.archivedTitle}</h2>
          <div class="limits-list">
            {archivedCards.map((card) => (
              <div key={card.id} class="archived-card-row">
                <div class="archived-card-row__top">
                  <div>
                    <span class="card-row__name">
                      {card.nickname}
                      {card.last4 ? ` ${maskLast4(card.last4)}` : ''}
                    </span>
                    <span class="card-row__sub">
                      {txCountForCard(card.id)} logged transactions preserved
                    </span>
                  </div>
                  <div class="archived-actions">
                    <button
                      type="button"
                      class="btn btn--surface btn--compact"
                      onClick={() => {
                        triggerHaptic(8);
                        onRestoreCard(card.id);
                      }}
                    >
                      {COPY.cards.restoreCard}
                    </button>
                    <button
                      type="button"
                      class="btn btn--danger btn--compact"
                      onClick={() => setConfirmDeleteId(card.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <ConfirmModal
        open={confirmDeleteId !== null}
        title="Delete card permanently?"
        message={
          confirmDeleteId
            ? COPY.cards.deleteConfirm(txCountForCard(confirmDeleteId))
            : ''
        }
        confirmLabel="Confirm delete"
        cancelLabel="Cancel"
        danger
        onConfirm={() => {
          if (confirmDeleteId) {
            onDeleteCardPermanent(confirmDeleteId);
          }
          setConfirmDeleteId(null);
        }}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </div>
  );
}
