import { useEffect, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import {
  extractLast4,
  formatNetworkDisplay,
  maskLast4,
  needsLimitOrBillingPrompt,
} from '../engine/cardsModel';
import { getCardCycleStatus, getTodayYmdIST } from '../engine/cycles';
import { formatPaise, formatRupeeCopy, formatRupees, paiseToRupees, rupeesToPaise } from '../engine/format';
import { generateCardRemindersIcs } from '../engine/ics';
import { computeLimitGroupUtilisation, getUtilisationForCard } from '../engine/ledger';
import { getCardAccent, triggerHaptic } from '../engine/theme';
import type { CapDef, CardDef, Transaction, UserCard } from '../engine/types';
import { BottomSheet } from './BottomSheet';
import { CardArt } from './CardArt';
import { CalendarIcon } from './Icons';

interface CardsViewProps {
  userCards: UserCard[];
  runtimeCards: CardDef[];
  caps: CapDef[];
  transactions: Transaction[];
  activeCapUsage: Record<string, number>;
  selectedCardId: string | null;
  privacyMode?: boolean;
  onOpenCard: (cardId: string) => void;
  onCloseCard: () => void;
  onOpenAddCard: () => void;
  onUpdateCard: (card: UserCard) => void;
  onArchiveCard: (cardId: string) => void;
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
  selectedCardId,
  privacyMode = false,
  onOpenCard,
  onCloseCard,
  onOpenAddCard,
  onUpdateCard,
  onArchiveCard,
  onRestoreCard,
  onDeleteCardPermanent,
  onChangeCapUsed,
}: CardsViewProps) {
  const activeWalletCards = userCards.filter((c) => !c.archivedAt);
  const archivedCards = userCards.filter((c) => Boolean(c.archivedAt));
  const selectedUserCard = userCards.find((c) => c.id === selectedCardId) ?? null;
  const selectedRuntimeCard =
    selectedUserCard ? runtimeCards.find((c) => c.id === selectedUserCard.id) ?? null : null;
  const selectedCaps = selectedUserCard
    ? caps.filter((c) => c.card === selectedUserCard.id)
    : [];

  // Sheet edit states synced when selectedUserCard changes
  const [editNickname, setEditNickname] = useState('');
  const [editLast4, setEditLast4] = useState('');
  const [editLast4Truncated, setEditLast4Truncated] = useState(false);
  const [editLimitRupees, setEditLimitRupees] = useState('');
  const [editBillingDay, setEditBillingDay] = useState('');
  const [editDueDay, setEditDueDay] = useState('');
  const [editFeeRupees, setEditFeeRupees] = useState('');
  const [editWaiverRupees, setEditWaiverRupees] = useState('');
  const [editOpeningRupees, setEditOpeningRupees] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setConfirmDeleteId(null);
    setEditLast4Truncated(false);
    if (!selectedUserCard) return;
    setEditNickname(selectedUserCard.nickname);
    setEditLast4(selectedUserCard.last4 ?? '');
    setEditLimitRupees(selectedUserCard.limit > 0 ? String(Math.round(selectedUserCard.limit / 100)) : '');
    setEditBillingDay(selectedUserCard.billingDay ? String(selectedUserCard.billingDay) : '');
    setEditDueDay(selectedUserCard.dueDay ? String(selectedUserCard.dueDay) : '');
    setEditFeeRupees(selectedUserCard.annualFee > 0 ? String(Math.round(selectedUserCard.annualFee / 100)) : '0');
    setEditWaiverRupees(
      selectedUserCard.feeWaiverSpend ? String(Math.round(selectedUserCard.feeWaiverSpend / 100)) : ''
    );
    setEditOpeningRupees(
      selectedUserCard.openingBalance ? String(paiseToRupees(selectedUserCard.openingBalance)) : ''
    );
  }, [selectedUserCard?.id]);

  const txCountForCard = (cardId: string) =>
    transactions.filter((t) => t.cardId === cardId).length;

  const utilGroups = computeLimitGroupUtilisation(userCards, transactions);

  const handleSaveCardDetails = () => {
    if (!selectedUserCard) return;
    const limNum = Number(editLimitRupees);
    const bNum = Number(editBillingDay);
    const dNum = Number(editDueDay);
    const feeNum = Number(editFeeRupees);
    const wNum = Number(editWaiverRupees);
    const openNum = Number(editOpeningRupees);
    const cleanLast4 = extractLast4(editLast4).value;

    onUpdateCard({
      ...selectedUserCard,
      nickname: editNickname.trim() || selectedUserCard.nickname,
      last4: cleanLast4.length === 4 ? cleanLast4 : undefined,
      limit: Number.isFinite(limNum) && limNum > 0 ? rupeesToPaise(limNum) : 0,
      openingBalance:
        editOpeningRupees.trim() && Number.isFinite(openNum)
          ? rupeesToPaise(openNum)
          : 0,
      billingDay:
        editBillingDay.trim() && Number.isFinite(bNum)
          ? Math.max(1, Math.min(31, Math.round(bNum)))
          : undefined,
      dueDay:
        editDueDay.trim() && Number.isFinite(dNum)
          ? Math.max(1, Math.min(31, Math.round(dNum)))
          : undefined,
      annualFee: Number.isFinite(feeNum) && feeNum >= 0 ? rupeesToPaise(feeNum) : 0,
      feeWaiverSpend:
        editWaiverRupees.trim() && Number.isFinite(wNum) && wNum > 0
          ? rupeesToPaise(wNum)
          : undefined,
      updatedAt: Date.now(),
    });
    triggerHaptic(8);
  };

  const handleDownloadIcs = (card: UserCard) => {
    const ics = generateCardRemindersIcs(card);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${card.nickname.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-reminders.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div class="cards-view">
      <div class="page-head-row">
        <h1 class="page-title">{COPY.cards.title}</h1>
        <button type="button" class="btn btn--primary btn--small" onClick={onOpenAddCard}>
          + {COPY.cards.addCard}
        </button>
      </div>

      {activeWalletCards.length === 0 ? (
        <div class="empty-state">
          <svg width="56" height="56" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <rect x="8" y="16" width="48" height="32" rx="7" stroke="currentColor" stroke-opacity="0.35" stroke-width="2.5" />
            <path d="M8 26h48M18 36h14" stroke="currentColor" stroke-opacity="0.55" stroke-width="2.5" stroke-linecap="round" />
          </svg>
          <p class="empty-state__title">No active cards in your wallet</p>
          <p class="empty-state__sub">Add a card from the catalog or enter your own rules.</p>
          <button type="button" class="btn btn--primary" onClick={onOpenAddCard}>
            {COPY.cards.addCard}
          </button>
        </div>
      ) : (
        <div class="cards-compact-list">
          {activeWalletCards.map((card) => {
            const isOn = card.active;
            const toggleId = `toggle-card-${card.id}`;
            const accent = getCardAccent(card);
            const showPrompt = needsLimitOrBillingPrompt(card);

            const util = utilGroups.find((g) => g.cardIds.includes(card.id));

            return (
              <div key={card.id} class={`card-row ${isOn ? '' : 'card-row--off'}`}>
                <button
                  type="button"
                  class="card-row__main"
                  onClick={() => onOpenCard(card.id)}
                >
                  <span
                    class="card-row__swatch"
                    style={{
                      background: `linear-gradient(135deg, ${card.theme.from}, ${card.theme.to})`,
                      borderColor: accent,
                    }}
                    aria-hidden="true"
                  />
                  <span class="card-row__text">
                    <span class="card-row__name">
                      {card.nickname}
                      {card.last4 && (
                        <span class={`card-row__last4 tabular ${privacyMode ? 'is-masked' : ''}`}>
                          {maskLast4(card.last4)}
                        </span>
                      )}
                      {card.form === 'virtual' && <span class="card-row__tag">Virtual</span>}
                    </span>
                    <span class="card-row__sub">
                      {formatNetworkDisplay(card.network)} · {card.role ?? card.issuer}
                    </span>
                    {util && util.limitPaise > 0 && (
                      <span class={`card-row__sub tabular ${privacyMode ? 'is-masked' : ''}`}>
                        {formatPaise(util.outstandingPaise)} of {formatPaise(util.limitPaise)} used (
                        {Math.round(util.utilisation * 100)}%)
                      </span>
                    )}
                    {showPrompt && (
                      <span class="card-row__prompt">{COPY.cards.addLimitPrompt}</span>
                    )}
                  </span>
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
                    checked={isOn}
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
      )}

      {/* Limits this cycle section */}
      {caps.length > 0 && (
        <section class="limits-section">
          <h2 class="section-heading">{COPY.cards.limitsTitle}</h2>
          <div class="limits-list">
            {caps.map((cap) => {
              const card = activeWalletCards.find((c) => c.id === cap.card);
              const used = activeCapUsage[cap.id] ?? 0;
              const pct = Math.min(100, Math.round((used / cap.limit_spend) * 100));
              const capInputId = `cap-used-${cap.id}`;
              const accent = card ? getCardAccent(card) : '#3DF2A6';

              return (
                <div key={cap.id} class="cap-meter">
                  <div class="cap-meter__head">
                    <span>
                      {card?.short} · {cap.label}
                    </span>
                    <span class={`tabular ${privacyMode ? 'is-masked' : ''}`}>
                      {formatRupees(used)} {COPY.cards.ofLabel} {formatRupees(cap.limit_spend)}
                    </span>
                  </div>
                  <div class="cap-meter__bar" aria-hidden="true">
                    <div
                      class="cap-meter__fill"
                      style={{ width: `${pct}%`, background: accent }}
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
                        onClick={() => onChangeCapUsed(cap.id, used + 1000)}
                      >
                        +₹1,000
                      </button>
                      {used > 0 && (
                        <button
                          type="button"
                          class="step-btn"
                          onClick={() => onChangeCapUsed(cap.id, 0)}
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Archived cards section */}
      {archivedCards.length > 0 && (
        <section class="limits-section">
          <h2 class="section-heading">{COPY.cards.archivedTitle}</h2>
          <div class="cards-compact-list">
            {archivedCards.map((card) => (
              <div key={card.id} class="card-row--archived-wrap card-row--off">
                <div class="card-row__top">
                  <div class="card-row__main" style={{ cursor: 'default' }}>
                    <span
                      class="card-row__swatch"
                      style={{
                        background: `linear-gradient(135deg, ${card.theme.from}, ${card.theme.to})`,
                        borderColor: getCardAccent(card),
                      }}
                      aria-hidden="true"
                    />
                    <span class="card-row__text">
                      <span class="card-row__name">
                        {card.nickname}
                        {card.last4 && <span class="card-row__last4">{maskLast4(card.last4)}</span>}
                      </span>
                      <span class="card-row__sub">
                        {txCountForCard(card.id)} transaction(s) preserved
                      </span>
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
                {confirmDeleteId === card.id && (
                  <div class="callout callout--warn delete-confirm-box" role="alertdialog">
                    <span>{COPY.cards.deleteConfirm(txCountForCard(card.id))}</span>
                    <div class="archived-actions">
                      <button
                        type="button"
                        class="btn btn--danger btn--compact"
                        onClick={() => {
                          onDeleteCardPermanent(card.id);
                          setConfirmDeleteId(null);
                        }}
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        class="btn btn--surface btn--compact"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Card detail bottom sheet */}
      <BottomSheet
        open={Boolean(selectedUserCard)}
        title={selectedUserCard?.nickname ?? ''}
        onClose={onCloseCard}
      >
        {selectedUserCard && (
          <div class="card-detail-sheet">
            {selectedRuntimeCard && (
              <CardArt
                card={selectedRuntimeCard}
                size="sheet"
                last4={selectedUserCard.last4}
                privacyMode={privacyMode}
              />
            )}

            {/* Cycle dates & Limit Utilisation */}
            {(() => {
              const util = getUtilisationForCard(selectedUserCard.id, userCards, transactions);
              const cycleStatus = selectedUserCard.billingDay
                ? getCardCycleStatus(getTodayYmdIST(), selectedUserCard.billingDay, selectedUserCard.dueDay)
                : null;
              return (
                <>
                  {cycleStatus && (
                    <div class="callout callout--info">
                      <CalendarIcon size={16} class="callout__icon" />
                      <span>
                        Cycle {cycleStatus.cycleStart} to {cycleStatus.cycleEnd}
                        {cycleStatus.nextDueDate
                          ? ` · Due ${cycleStatus.nextDueDate} (${cycleStatus.daysUntilDue}d)`
                          : ''}
                      </span>
                    </div>
                  )}
                  {util && util.limitPaise > 0 && (
                    <div class="cap-meter">
                      <div class="cap-meter__head">
                        <span>Credit utilisation ({util.label})</span>
                        <span class={`tabular ${privacyMode ? 'is-masked' : ''}`}>
                          {formatPaise(util.outstandingPaise)} of {formatPaise(util.limitPaise)} (
                          {Math.round(util.utilisation * 100)}%)
                        </span>
                      </div>
                      <div class="cap-meter__bar" aria-hidden="true">
                        <div
                          class="cap-meter__fill"
                          style={{
                            width: `${Math.min(100, Math.round(util.utilisation * 100))}%`,
                            background:
                              util.warningLevel === 'strong'
                                ? '#F43F5E'
                                : util.warningLevel === 'soft'
                                  ? '#F59E0B'
                                  : '#3DF2A6',
                          }}
                        />
                      </div>
                      {util.warningMessage && (
                        <p class={`util-warning util-warning--${util.warningLevel}`}>
                          {util.warningMessage}
                        </p>
                      )}
                    </div>
                  )}
                </>
              );
            })()}

            <div class="callout callout--info">
              <span>
                {selectedUserCard.catalogId
                  ? COPY.cards.rulesVerifiedOn(selectedUserCard.verifiedDate ?? '2026-12-19')
                  : COPY.cards.customRulesNote}
              </span>
            </div>

            <div class="card-detail-row">
              <span>{COPY.cards.inWallet}</span>
              <label class="toggle-switch" for={`sheet-toggle-${selectedUserCard.id}`}>
                <input
                  id={`sheet-toggle-${selectedUserCard.id}`}
                  type="checkbox"
                  class="toggle-switch__input"
                  checked={selectedUserCard.active}
                  onChange={(e) => {
                    triggerHaptic(8);
                    onUpdateCard({
                      ...selectedUserCard,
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

            {/* Editable Limit, Billing/Due dates & Last 4 */}
            <div class="form-stack">
              <div class="field-row">
                <label class="field-label" for={`sheet-nick-${selectedUserCard.id}`}>
                  {COPY.cards.nicknameLabel}
                </label>
                <input
                  id={`sheet-nick-${selectedUserCard.id}`}
                  class="text-input"
                  type="text"
                  value={editNickname}
                  onInput={(e) => setEditNickname(e.currentTarget.value)}
                />
              </div>

              <div class="field-grid-2">
                <div class="field-row">
                  <label class="field-label" for={`sheet-last4-${selectedUserCard.id}`}>
                    {COPY.cards.last4Label}
                  </label>
                  <input
                    id={`sheet-last4-${selectedUserCard.id}`}
                    class="text-input tabular"
                    type="text"
                    inputMode="numeric"
                    placeholder="4417"
                    value={editLast4}
                    onInput={(e) => {
                      const res = extractLast4(e.currentTarget.value);
                      setEditLast4(res.value);
                      setEditLast4Truncated(res.truncated);
                    }}
                    onPaste={(e) => {
                      const pasted = e.clipboardData?.getData('text') ?? '';
                      if (pasted) {
                        e.preventDefault();
                        const res = extractLast4(pasted);
                        setEditLast4(res.value);
                        setEditLast4Truncated(res.truncated);
                      }
                    }}
                  />
                  {editLast4Truncated && (
                    <p class="field-hint field-hint--warn">{COPY.cards.last4Truncated}</p>
                  )}
                </div>

                <div class="field-row">
                  <label class="field-label" for={`sheet-limit-${selectedUserCard.id}`}>
                    {COPY.cards.limitLabel}
                  </label>
                  <input
                    id={`sheet-limit-${selectedUserCard.id}`}
                    class="text-input tabular"
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder="0"
                    value={editLimitRupees}
                    onInput={(e) => setEditLimitRupees(e.currentTarget.value)}
                  />
                </div>
              </div>

              <div class="field-grid-2">
                <div class="field-row">
                  <label class="field-label" for={`sheet-bill-${selectedUserCard.id}`}>
                    {COPY.cards.cycleResetLabel}
                  </label>
                  <input
                    id={`sheet-bill-${selectedUserCard.id}`}
                    class="text-input tabular"
                    type="number"
                    min={1}
                    max={31}
                    inputMode="numeric"
                    placeholder="15"
                    value={editBillingDay}
                    onInput={(e) => setEditBillingDay(e.currentTarget.value)}
                  />
                </div>

                <div class="field-row">
                  <label class="field-label" for={`sheet-due-${selectedUserCard.id}`}>
                    {COPY.cards.dueDayLabel}
                  </label>
                  <input
                    id={`sheet-due-${selectedUserCard.id}`}
                    class="text-input tabular"
                    type="number"
                    min={1}
                    max={31}
                    inputMode="numeric"
                    placeholder="4"
                    value={editDueDay}
                    onInput={(e) => setEditDueDay(e.currentTarget.value)}
                  />
                </div>
              </div>

              <div class="field-grid-2">
                <div class="field-row">
                  <label class="field-label" for={`sheet-fee-${selectedUserCard.id}`}>
                    Annual fee (₹)
                  </label>
                  <input
                    id={`sheet-fee-${selectedUserCard.id}`}
                    class="text-input tabular"
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={editFeeRupees}
                    onInput={(e) => setEditFeeRupees(e.currentTarget.value)}
                  />
                </div>
                <div class="field-row">
                  <label class="field-label" for={`sheet-waiver-${selectedUserCard.id}`}>
                    {COPY.cards.feeWaiverLabel}
                  </label>
                  <input
                    id={`sheet-waiver-${selectedUserCard.id}`}
                    class="text-input tabular"
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder="Optional"
                    value={editWaiverRupees}
                    onInput={(e) => setEditWaiverRupees(e.currentTarget.value)}
                  />
                </div>
              </div>

              <div class="field-row">
                <label class="field-label" for={`sheet-opening-${selectedUserCard.id}`}>
                  Opening balance (₹, optional)
                </label>
                <input
                  id={`sheet-opening-${selectedUserCard.id}`}
                  class="text-input tabular"
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0"
                  value={editOpeningRupees}
                  onInput={(e) => setEditOpeningRupees(e.currentTarget.value)}
                />
              </div>

              <div class="result-actions">
                <button type="button" class="btn btn--primary" onClick={handleSaveCardDetails}>
                  Save card details
                </button>
                <button
                  type="button"
                  class="btn btn--surface"
                  onClick={() => handleDownloadIcs(selectedUserCard)}
                >
                  <CalendarIcon size={16} />
                  <span>Add reminders to my calendar</span>
                </button>
              </div>
            </div>

            {selectedCaps.length > 0 && (
              <div class="card-detail-caps">
                {selectedCaps.map((cap) => {
                  const used = activeCapUsage[cap.id] ?? 0;
                  const pct = Math.min(100, Math.round((used / cap.limit_spend) * 100));
                  return (
                    <div key={cap.id} class="cap-meter">
                      <div class="cap-meter__head">
                        <span>{cap.label}</span>
                        <span class={`tabular ${privacyMode ? 'is-masked' : ''}`}>
                          {formatRupees(used)} {COPY.cards.ofLabel} {formatRupees(cap.limit_spend)}
                        </span>
                      </div>
                      <div class="cap-meter__bar" aria-hidden="true">
                        <div
                          class="cap-meter__fill"
                          style={{ width: `${pct}%`, background: getCardAccent(selectedUserCard) }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div class="card-detail-meta">
              <p class="card-detail-fees">
                {COPY.cards.feesAnnual}:{' '}
                {selectedUserCard.annualFee === 0
                  ? COPY.cards.free
                  : formatPaise(selectedUserCard.annualFee)}
                {selectedUserCard.feeWaiverSpend
                  ? ` (Waiver at ${formatPaise(selectedUserCard.feeWaiverSpend)})`
                  : ''}
              </p>
              {selectedUserCard.notes && selectedUserCard.notes.length > 0 && (
                <ul class="card-tile__notes">
                  {selectedUserCard.notes.map((note) => (
                    <li key={note}>{formatRupeeCopy(note)}</li>
                  ))}
                </ul>
              )}
            </div>

            {/* Archive or permanent delete */}
            <div class="result-actions">
              {!selectedUserCard.archivedAt ? (
                <button
                  type="button"
                  class="btn btn--surface"
                  onClick={() => {
                    triggerHaptic(8);
                    onArchiveCard(selectedUserCard.id);
                    onCloseCard();
                  }}
                >
                  {COPY.cards.archiveCard}
                </button>
              ) : (
                <button
                  type="button"
                  class="btn btn--surface"
                  onClick={() => {
                    triggerHaptic(8);
                    onRestoreCard(selectedUserCard.id);
                  }}
                >
                  {COPY.cards.restoreCard}
                </button>
              )}

              <button
                type="button"
                class="btn btn--danger"
                onClick={() => setConfirmDeleteId(selectedUserCard.id)}
              >
                {COPY.cards.deleteCard}
              </button>
            </div>

            {confirmDeleteId === selectedUserCard.id && (
              <div class="callout callout--warn delete-confirm-box" role="alertdialog">
                <span>{COPY.cards.deleteConfirm(txCountForCard(selectedUserCard.id))}</span>
                <div class="archived-actions">
                  <button
                    type="button"
                    class="btn btn--danger btn--compact"
                    onClick={() => {
                      onDeleteCardPermanent(selectedUserCard.id);
                      setConfirmDeleteId(null);
                      onCloseCard();
                    }}
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    class="btn btn--surface btn--compact"
                    onClick={() => setConfirmDeleteId(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
