import { useEffect, useMemo, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { isDateStale } from '../engine/changelog';
import {
  extractLast4,
  formatNetworkDisplay,
  maskLast4,
} from '../engine/cardsModel';
import {
  formatOrdinal,
  formatShortDate,
  getCardCycleStatus,
  getDueDateForStatement,
  getTodayYmdIST,
} from '../engine/cycles';
import {
  formatPaise,
  formatRate,
  formatRupeeCopy,
  formatRupees,
  paiseToRupees,
  rupeesToPaise,
} from '../engine/format';
import { generateCardRemindersIcs } from '../engine/ics';
import { getCardOutstandingPaise, getUtilisationForCard } from '../engine/ledger';
import { getCardAccent, triggerHaptic } from '../engine/theme';
import type {
  CapDef,
  CardDef,
  CategoryDef,
  PerkDef,
  Transaction,
  UserCard,
} from '../engine/types';
import { AnimatedMoney } from './AnimatedMoney';
import { CardArt } from './CardArt';
import {
  DayChipPicker,
  LimitInputField,
  WhereToFindBillingSheet,
} from './CardFieldInputs';
import { ConfirmModal } from './ConfirmModal';
import { parseLimitInputValue, suggestDueDayFromStatement } from '../engine/round7';
import {
  ArrowLeftIcon,
  CalendarIcon,
  CategoryIcon,
  PlusIcon,
  ReceiptIcon,
} from './Icons';

interface CardDetailViewProps {
  userCard: UserCard;
  runtimeCard: CardDef | null;
  allUserCards: UserCard[];
  caps: CapDef[];
  categories: CategoryDef[];
  perks: PerkDef[];
  staleAfterDays?: number;
  transactions: Transaction[];
  activeCapUsage: Record<string, number>;
  privacyMode?: boolean;
  onClose: () => void;
  onUpdateCard: (card: UserCard) => void;
  onArchiveCard: (cardId: string) => void;
  onRestoreCard: (cardId: string) => void;
  onDeleteCardPermanent: (cardId: string) => void;
  onChangeCapUsed: (capId: string, used: number) => void;
  onLogForCard: (cardId: string) => void;
  onEditTransaction: (tx: Transaction) => void;
}

type DetailTab = 'overview' | 'transactions' | 'rules';

export function CardDetailView({
  userCard,
  runtimeCard,
  allUserCards,
  caps,
  categories,
  perks,
  staleAfterDays = 90,
  transactions,
  activeCapUsage,
  privacyMode = false,
  onClose,
  onUpdateCard,
  onArchiveCard,
  onRestoreCard,
  onDeleteCardPermanent,
  onChangeCapUsed,
  onLogForCard,
  onEditTransaction,
}: CardDetailViewProps) {
  const [tab, setTab] = useState<DetailTab>('overview');
  const [flipped, setFlipped] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Editable details state
  const [editNickname, setEditNickname] = useState(userCard.nickname);
  const [editLast4, setEditLast4] = useState(userCard.last4 ?? '');
  const [editLast4Truncated, setEditLast4Truncated] = useState(false);
  const [editLimitRupees, setEditLimitRupees] = useState('');
  const [editBillingDay, setEditBillingDay] = useState('');
  const [editDueDay, setEditDueDay] = useState('');
  const [editFeeRupees, setEditFeeRupees] = useState('');
  const [editWaiverRupees, setEditWaiverRupees] = useState('');
  const [editOpeningRupees, setEditOpeningRupees] = useState('');
  const [editLimitGroup, setEditLimitGroup] = useState(userCard.limitGroup ?? '');

  useEffect(() => {
    setTab('overview');
    setFlipped(false);
    setEditOpen(false);
    setHelpOpen(false);
    setConfirmDelete(false);
    setSavedNotice(false);
    setEditLast4Truncated(false);
  }, [userCard.id]);

  // Keep form fields synced with the latest card record whenever not actively editing
  useEffect(() => {
    if (editOpen) return;
    setEditNickname(userCard.nickname);
    setEditLast4(userCard.last4 ?? '');
    setEditLimitRupees(userCard.limit > 0 ? String(Math.round(userCard.limit / 100)) : '');
    setEditBillingDay(userCard.billingDay ? String(userCard.billingDay) : '');
    setEditDueDay(userCard.dueDay ? String(userCard.dueDay) : '');
    setEditFeeRupees(userCard.annualFee > 0 ? String(Math.round(userCard.annualFee / 100)) : '0');
    setEditWaiverRupees(
      userCard.feeWaiverSpend ? String(Math.round(userCard.feeWaiverSpend / 100)) : ''
    );
    setEditOpeningRupees(
      userCard.openingBalance ? String(paiseToRupees(userCard.openingBalance)) : ''
    );
    setEditLimitGroup(userCard.limitGroup ?? '');
  }, [userCard, editOpen]);

  const cardCaps = useMemo(
    () => caps.filter((c) => c.card === userCard.id),
    [caps, userCard.id]
  );
  const cardTransactions = useMemo(
    () =>
      transactions
        .filter((t) => t.cardId === userCard.id)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    [transactions, userCard.id]
  );
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const todayYmd = getTodayYmdIST();
  const util = getUtilisationForCard(userCard.id, allUserCards, transactions);
  const cardOwnOutstanding = getCardOutstandingPaise(userCard, transactions);
  const ringLimit = util?.limitPaise ?? userCard.limit;
  const ringUsed = util ? util.outstandingPaise : cardOwnOutstanding;
  const ringAvailable = Math.max(0, ringLimit - ringUsed);
  const ringPctRaw = ringLimit > 0 ? Math.round((ringUsed / ringLimit) * 100) : 0;
  const ringPctCapped = Math.min(100, Math.max(0, ringPctRaw));

  const cycleStatus = userCard.billingDay
    ? getCardCycleStatus(todayYmd, userCard.billingDay, userCard.dueDay)
    : null;
  const cycleDueYmd =
    cycleStatus && userCard.dueDay
      ? getDueDateForStatement(cycleStatus.statementDate, userCard.dueDay)
      : undefined;

  // Fee waiver annualised spend accumulation for this card
  const feeWaiverSpendDone = useMemo(
    () =>
      cardTransactions
        .filter((t) => t.type === 'spend')
        .reduce((acc, t) => acc + t.amount, 0),
    [cardTransactions]
  );

  // SVG Limit Ring geometry
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    ringCircumference - (ringPctCapped / 100) * ringCircumference;
  const ringColor =
    util?.warningLevel === 'strong'
      ? '#F43F5E'
      : util?.warningLevel === 'soft'
        ? '#F59E0B'
        : getCardAccent(userCard);

  const handleSaveDetails = () => {
    const limNum = parseLimitInputValue(editLimitRupees);
    const bNum = Number(editBillingDay);
    const dNum = Number(editDueDay);
    const feeNum = parseLimitInputValue(editFeeRupees);
    const wNum = parseLimitInputValue(editWaiverRupees);
    const openNum = Number(String(editOpeningRupees).replace(/,/g, ''));
    const cleanLast4 = extractLast4(editLast4).value;

    onUpdateCard({
      ...userCard,
      nickname: editNickname.trim() || userCard.nickname,
      last4: cleanLast4.length === 4 ? cleanLast4 : undefined,
      limit: limNum > 0 ? rupeesToPaise(limNum) : 0,
      limitGroup: editLimitGroup.trim() || userCard.id,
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
      annualFee: editFeeRupees.trim() ? rupeesToPaise(Math.max(0, feeNum)) : 0,
      feeWaiverSpend: wNum > 0 ? rupeesToPaise(wNum) : undefined,
      updatedAt: Date.now(),
    });
    triggerHaptic(8);
    setEditOpen(false);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleDownloadIcs = () => {
    const ics = generateCardRemindersIcs(userCard);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${userCard.nickname.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-reminders.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cardPerks = perks.filter((p) => p.card === userCard.id);
  const categoryRulesForCard = useMemo(() => {
    return categories
      .map((cat) => {
        const r = cat.rates[userCard.id];
        return r ? { cat, rule: r } : null;
      })
      .filter((item): item is { cat: CategoryDef; rule: NonNullable<typeof item>['rule'] } =>
        Boolean(item)
      );
  }, [categories, userCard.id]);

  return (
    <div
      class="card-detail-screen"
      role="dialog"
      aria-modal="true"
      aria-label={`${userCard.nickname} details`}
    >
      <div class="card-detail-screen__inner">
        {/* Sticky top header */}
        <header class="detail-topbar">
          <button
            type="button"
            class="icon-btn"
            aria-label="Back"
            onClick={onClose}
          >
            <ArrowLeftIcon size={20} />
          </button>
          <div class="detail-topbar__titles">
            <h1 class="detail-topbar__name">{userCard.nickname}</h1>
            <p class="detail-topbar__sub">
              {formatNetworkDisplay(userCard.network)}
              {userCard.last4 && (
                <span class={privacyMode ? 'is-masked' : ''}> · {maskLast4(userCard.last4)}</span>
              )}
            </p>
          </div>
          <button
            type="button"
            class="btn btn--primary btn--small"
            onClick={() => onLogForCard(userCard.id)}
          >
            <PlusIcon size={16} />
            <span>Log</span>
          </button>
        </header>

        {/* Flip-on-tap 3D Card Art */}
        <div class="card-flip-wrap">
          <button
            type="button"
            class={`card-flip-btn ${flipped ? 'is-flipped' : ''}`}
            aria-pressed={flipped}
            aria-label={flipped ? 'Show front of card' : 'Flip card to show limit and fee details'}
            onClick={() => {
              triggerHaptic(6);
              setFlipped((f) => !f);
            }}
          >
            <div class="card-flip-inner">
              <div class="card-flip-face card-flip-face--front">
                {runtimeCard && (
                  <CardArt
                    card={runtimeCard}
                    size="sheet"
                    last4={userCard.last4}
                    privacyMode={privacyMode}
                  />
                )}
              </div>

              <div
                class="card-flip-face card-flip-face--back"
                style={{
                  '--card-from': userCard.theme.from,
                  '--card-to': userCard.theme.to,
                  '--card-accent': getCardAccent(userCard),
                } as Record<string, string>}
              >
                <div class="card-back-stripe" aria-hidden="true" />
                <div class="card-back-grid">
                  <div>
                    <span class="card-back__label">Credit limit</span>
                    <span class={`card-back__val tabular ${privacyMode ? 'is-masked' : ''}`}>
                      {ringLimit > 0 ? formatPaise(ringLimit) : 'Not set'}
                    </span>
                  </div>
                  <div>
                    <span class="card-back__label">Available</span>
                    <span class={`card-back__val tabular ${privacyMode ? 'is-masked' : ''}`}>
                      {ringLimit > 0 ? formatPaise(ringAvailable) : '—'}
                    </span>
                  </div>
                  <div>
                    <span class="card-back__label">Opening balance</span>
                    <span class={`card-back__val tabular ${privacyMode ? 'is-masked' : ''}`}>
                      {formatPaise(userCard.openingBalance ?? 0)}
                    </span>
                  </div>
                  <div>
                    <span class="card-back__label">Annual fee</span>
                    <span class={`card-back__val tabular ${privacyMode ? 'is-masked' : ''}`}>
                      {userCard.annualFee === 0 ? 'Free' : formatPaise(userCard.annualFee)}
                    </span>
                  </div>
                </div>
                <div class="card-back-foot">
                  <span>
                    {userCard.billingDay ? `Statement ${formatOrdinal(userCard.billingDay)}` : 'Statement date unset'}
                    {userCard.dueDay ? ` · Due ${formatOrdinal(userCard.dueDay)}` : ''}
                  </span>
                  {userCard.feeWaiverSpend ? (
                    <span>Waiver: {formatPaise(userCard.feeWaiverSpend)}</span>
                  ) : null}
                </div>
              </div>
            </div>
          </button>
          <p class="card-flip-hint">
            {flipped ? 'Showing card back · Tap to flip front' : 'Tap card to view limit, available credit & fees'}
          </p>
        </div>

        {/* Limit Ring & Cycle Summary */}
        <section class="detail-ring-card">
          <div class="detail-ring-wrap">
            <svg
              class="limit-ring"
              width="104"
              height="104"
              viewBox="0 0 104 104"
              role="img"
              aria-label={
                ringLimit > 0
                  ? `Credit limit usage ${ringPctRaw} percent: ${formatPaise(ringUsed)} used, ${formatPaise(ringAvailable)} available`
                  : 'Credit limit not set'
              }
            >
              <circle
                class="limit-ring__track"
                cx="52"
                cy="52"
                r={ringRadius}
                stroke-width="9"
                fill="none"
              />
              <circle
                class="limit-ring__progress"
                cx="52"
                cy="52"
                r={ringRadius}
                stroke-width="9"
                fill="none"
                stroke={ringColor}
                stroke-dasharray={ringCircumference}
                stroke-dashoffset={ringLimit > 0 ? ringOffset : ringCircumference}
                stroke-linecap="round"
                transform="rotate(-90 52 52)"
              />
            </svg>
            <div class="limit-ring__center">
              <strong class="limit-ring__pct tabular">
                {ringLimit > 0 ? `${ringPctRaw}%` : '—'}
              </strong>
              <span class="limit-ring__sub">{ringLimit > 0 ? 'used' : 'No limit'}</span>
            </div>
          </div>

          <div class="detail-ring-stats">
            {ringLimit > 0 ? (
              <>
                <div class="detail-ring-stat">
                  <span class="detail-ring-stat__label">Used ({util?.label ?? userCard.short})</span>
                  <strong class="detail-ring-stat__value">
                    <AnimatedMoney value={ringUsed} privacyMode={privacyMode} />
                  </strong>
                </div>
                <div class="detail-ring-stat">
                  <span class="detail-ring-stat__label">Available credit</span>
                  <strong class="detail-ring-stat__value detail-ring-stat__value--ok">
                    <AnimatedMoney value={ringAvailable} privacyMode={privacyMode} />
                  </strong>
                </div>
              </>
            ) : (
              <div class="detail-ring-stat">
                <span class="detail-ring-stat__label">Limit tracking</span>
                <button
                  type="button"
                  class="btn btn--surface btn--small"
                  onClick={() => {
                    setTab('overview');
                    setEditOpen(true);
                  }}
                >
                  {COPY.cards.addLimitPrompt}
                </button>
              </div>
            )}

            {cycleStatus ? (
              <p class="detail-cycle-line">
                <CalendarIcon size={15} />
                <span>
                  Statement {formatShortDate(cycleStatus.statementDate)}
                  {cycleDueYmd ? `, due ${formatShortDate(cycleDueYmd)}` : ''}
                </span>
              </p>
            ) : (
              <p class="detail-cycle-line">
                <CalendarIcon size={15} />
                <span>Add billing date for statement tracking</span>
              </p>
            )}
          </div>
        </section>

        {util?.warningMessage && (
          <p class={`util-warning util-warning--${util.warningLevel}`}>{util.warningMessage}</p>
        )}

        {/* Navigation Tabs: Overview | Transactions | Rules */}
        <div class="segmented segmented--full detail-tabs" role="tablist" aria-label="Card sections">
          {(['overview', 'transactions', 'rules'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              class={`segmented__btn ${tab === t ? 'is-active' : ''}`}
              onClick={() => {
                triggerHaptic(5);
                setTab(t);
              }}
            >
              {t === 'overview'
                ? 'Overview'
                : t === 'transactions'
                  ? `Transactions (${cardTransactions.length})`
                  : 'Rules'}
            </button>
          ))}
        </div>

        {/* Tab Panel: Overview */}
        {tab === 'overview' && (
          <div class="detail-panel" role="tabpanel">
            <div class="card-detail-row">
              <span>{COPY.cards.inWallet}</span>
              <label class="toggle-switch" for={`detail-active-${userCard.id}`}>
                <input
                  id={`detail-active-${userCard.id}`}
                  type="checkbox"
                  class="toggle-switch__input"
                  aria-label={`Include ${userCard.nickname} in ranking`}
                  checked={userCard.active}
                  onChange={(e) => {
                    triggerHaptic(8);
                    onUpdateCard({
                      ...userCard,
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

            {savedNotice && (
              <div class="callout callout--perk" role="status">
                Saved card details.
              </div>
            )}

            {/* Monthly caps */}
            {cardCaps.length > 0 && (
              <section class="detail-subsec">
                <h2 class="section-heading">{COPY.cards.limitsTitle}</h2>
                <div class="limits-list">
                  {cardCaps.map((cap) => {
                    const used = activeCapUsage[cap.id] ?? 0;
                    const scale = Math.min(1, Math.max(0, used / Math.max(1, cap.limit_spend)));
                    const capInputId = `detail-cap-${cap.id}`;
                    const accent = getCardAccent(userCard);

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
                            style={{ transform: `scaleX(${scale})`, background: accent }}
                          />
                        </div>
                        <div class="cap-meter__actions">
                          <label class="cap-meter__edit" for={capInputId}>
                            <span>{COPY.cards.editCapLabel}</span>
                            <input
                              id={capInputId}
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

            {/* Fee waiver progress */}
            {userCard.feeWaiverSpend && userCard.feeWaiverSpend > 0 && (
              <div class="cap-meter">
                <div class="cap-meter__head">
                  <span>Annual fee waiver progress</span>
                  <span class={`tabular ${privacyMode ? 'is-masked' : ''}`}>
                    {formatPaise(feeWaiverSpendDone)} of {formatPaise(userCard.feeWaiverSpend)}
                  </span>
                </div>
                <div class="cap-meter__bar" aria-hidden="true">
                  <div
                    class="cap-meter__fill"
                    style={{
                      transform: `scaleX(${Math.min(1, feeWaiverSpendDone / userCard.feeWaiverSpend)})`,
                      background: getCardAccent(userCard),
                    }}
                  />
                </div>
              </div>
            )}

            {/* Quick actions */}
            <div class="result-actions">
              <button
                type="button"
                class="btn btn--surface"
                onClick={() => setEditOpen((v) => !v)}
              >
                {editOpen ? 'Close editor' : 'Edit limit & dates'}
              </button>
              <button
                type="button"
                class="btn btn--surface"
                onClick={handleDownloadIcs}
              >
                <CalendarIcon size={16} />
                <span>Add reminders to my calendar</span>
              </button>
            </div>

            {editOpen && (
              <div class="form-stack detail-edit-card">
                <div class="field-row">
                  <label class="field-label" for={`detail-nick-${userCard.id}`}>
                    {COPY.cards.nicknameLabel}
                  </label>
                  <input
                    id={`detail-nick-${userCard.id}`}
                    class="text-input"
                    type="text"
                    value={editNickname}
                    onInput={(e) => setEditNickname(e.currentTarget.value)}
                  />
                </div>

                <div class="field-row">
                  <label class="field-label" for={`detail-last4-${userCard.id}`}>
                    {COPY.cards.last4Label}
                  </label>
                  <input
                    id={`detail-last4-${userCard.id}`}
                    class="text-input tabular hint-input"
                    type="text"
                    inputMode="numeric"
                    placeholder="e.g. 4417"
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

                <LimitInputField
                  id={`detail-limit-${userCard.id}`}
                  value={editLimitRupees}
                  onChange={setEditLimitRupees}
                  onOpenHelp={() => setHelpOpen(true)}
                />

                <DayChipPicker
                  id={`detail-bill-${userCard.id}`}
                  label="Statement date"
                  helper="The day your bill is generated each month."
                  value={editBillingDay}
                  onChange={setEditBillingDay}
                />

                <DayChipPicker
                  id={`detail-due-${userCard.id}`}
                  label="Payment due date"
                  helper="The last day to pay without a late fee. Usually 15 to 20 days after the statement."
                  placeholderHint="e.g. day 3 (tap to pick)"
                  value={editDueDay}
                  suggestedDay={suggestDueDayFromStatement(
                    editBillingDay ? Number(editBillingDay) : undefined
                  )}
                  onChange={setEditDueDay}
                />

                <div class="field-grid-2">
                  <div class="field-row">
                    <label class="field-label" for={`detail-fee-${userCard.id}`}>
                      Annual fee (₹)
                    </label>
                    <input
                      id={`detail-fee-${userCard.id}`}
                      class="text-input tabular hint-input"
                      type="text"
                      inputMode="numeric"
                      placeholder="e.g. 0"
                      value={editFeeRupees}
                      onInput={(e) =>
                        setEditFeeRupees(e.currentTarget.value.replace(/[^\d,]/g, ''))
                      }
                    />
                  </div>
                  <div class="field-row">
                    <label class="field-label" for={`detail-waiver-${userCard.id}`}>
                      {COPY.cards.feeWaiverLabel}
                    </label>
                    <input
                      id={`detail-waiver-${userCard.id}`}
                      class="text-input tabular hint-input"
                      type="text"
                      inputMode="numeric"
                      placeholder="e.g. 2,00,000"
                      value={editWaiverRupees}
                      onInput={(e) =>
                        setEditWaiverRupees(e.currentTarget.value.replace(/[^\d,]/g, ''))
                      }
                    />
                  </div>
                </div>

                <div class="field-row">
                  <label class="field-label" for={`detail-opening-${userCard.id}`}>
                    Opening balance (₹, optional)
                  </label>
                  <input
                    id={`detail-opening-${userCard.id}`}
                    class="text-input tabular hint-input"
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 0"
                    value={editOpeningRupees}
                    onInput={(e) =>
                      setEditOpeningRupees(e.currentTarget.value.replace(/[^\d.,]/g, ''))
                    }
                  />
                </div>

                {allUserCards.filter((c) => !c.archivedAt && c.id !== userCard.id).length > 0 && (
                  <div class="field-row">
                    <label class="field-label" for={`detail-limit-group-${userCard.id}`}>
                      Share credit limit with another card
                    </label>
                    <select
                      id={`detail-limit-group-${userCard.id}`}
                      class="text-input"
                      value={editLimitGroup}
                      onChange={(e) => setEditLimitGroup(e.currentTarget.value)}
                    >
                      <option value={userCard.id}>Own separate credit limit</option>
                      {Array.from(
                        new Map(
                          allUserCards
                            .filter((c) => !c.archivedAt && c.id !== userCard.id)
                            .map((c) => [c.limitGroup ?? c.id, c.nickname])
                        ).entries()
                      ).map(([gId, label]) => (
                        <option key={gId} value={gId}>
                          Share with {label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button type="button" class="btn btn--primary" onClick={handleSaveDetails}>
                  Save card details
                </button>
              </div>
            )}

            {/* Archive / Restore / Delete */}
            <div class="result-actions">
              {!userCard.archivedAt ? (
                <button
                  type="button"
                  class="btn btn--surface"
                  onClick={() => {
                    triggerHaptic(8);
                    onArchiveCard(userCard.id);
                    onClose();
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
                    onRestoreCard(userCard.id);
                  }}
                >
                  {COPY.cards.restoreCard}
                </button>
              )}
              <button
                type="button"
                class="btn btn--danger"
                onClick={() => setConfirmDelete(true)}
              >
                {COPY.cards.deleteCard}
              </button>
            </div>

            <ConfirmModal
              open={confirmDelete}
              title={`Delete ${userCard.short}?`}
              message={COPY.cards.deleteConfirm(cardTransactions.length)}
              confirmLabel="Confirm delete"
              cancelLabel="Cancel"
              danger
              onConfirm={() => {
                onDeleteCardPermanent(userCard.id);
                setConfirmDelete(false);
                onClose();
              }}
              onCancel={() => setConfirmDelete(false)}
            />
            <WhereToFindBillingSheet open={helpOpen} onClose={() => setHelpOpen(false)} />
          </div>
        )}

        {/* Tab Panel: Transactions */}
        {tab === 'transactions' && (
          <div class="detail-panel" role="tabpanel">
            {cardTransactions.length === 0 ? (
              <div class="empty-state">
                <ReceiptIcon size={44} />
                <p class="empty-state__title">No spends on {userCard.short} yet</p>
                <p class="empty-state__sub">
                  Log spends on this card to track utilisation and monthly caps automatically.
                </p>
                <button
                  type="button"
                  class="btn btn--primary"
                  onClick={() => onLogForCard(userCard.id)}
                >
                  Log spend
                </button>
              </div>
            ) : (
              <div class="tx-day-list">
                {cardTransactions.map((tx) => {
                  const cat = catMap.get(tx.categoryId);
                  const missed = tx.type === 'spend' ? Math.max(0, tx.bestReward - tx.rewardEstimate) : 0;
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      class="tx-row tx-row--standalone"
                      onClick={() => onEditTransaction(tx)}
                    >
                      <span
                        class="quick-row__avatar"
                        style={{
                          background: `color-mix(in srgb, ${getCardAccent(userCard)} 16%, var(--surface))`,
                          borderColor: `color-mix(in srgb, ${getCardAccent(userCard)} 34%, var(--hairline))`,
                          color: `color-mix(in srgb, ${getCardAccent(userCard)} 44%, var(--text))`,
                        }}
                      >
                        <CategoryIcon icon={cat?.icon ?? 'card'} size={18} />
                      </span>
                      <span class="tx-row__main">
                        <span class="tx-row__merchant">{tx.merchant}</span>
                        <span class="tx-row__meta">
                          {formatShortDate(tx.date)}
                          {tx.note ? ` · ${tx.note}` : ''}
                        </span>
                        {missed > 0 && (
                          <span class={`tx-row__missed ${privacyMode ? 'is-masked' : ''}`}>
                            Missed {formatPaise(missed, true)} rewards
                          </span>
                        )}
                      </span>
                      <span
                        class={`tx-row__amount tabular ${tx.type !== 'spend' ? 'tx-row__amount--credit' : ''} ${privacyMode ? 'is-masked' : ''}`}
                      >
                        {tx.type === 'spend' ? formatPaise(tx.amount) : `-${formatPaise(tx.amount)}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab Panel: Rules */}
        {tab === 'rules' && (
          <div class="detail-panel" role="tabpanel">
            {isDateStale(userCard.verifiedDate, staleAfterDays) && (
              <div class="callout callout--warn" role="status">
                <span>
                  Rules last checked {userCard.verifiedDate}. Compare with your bank app.
                </span>
              </div>
            )}

            <div class="callout callout--info">
              <span>
                {userCard.catalogId
                  ? COPY.cards.rulesVerifiedOn(userCard.verifiedDate ?? '2026-12-19')
                  : COPY.cards.customRulesNote}
              </span>
            </div>

            {userCard.rules ? (
              <div class="limits-list">
                <div class="cap-meter">
                  <div class="cap-meter__head">
                    <span>Base reward rate</span>
                    <span class="tabular">{formatRate(userCard.rules.baseRate)}</span>
                  </div>
                </div>
                {userCard.rules.overrides.map((ov) => {
                  const cat = catMap.get(ov.categoryId);
                  return (
                    <div key={ov.categoryId} class="cap-meter">
                      <div class="cap-meter__head">
                        <span>{cat?.label ?? ov.categoryId}</span>
                        <span class="tabular">
                          {ov.noRewards ? '0% (No rewards)' : formatRate(ov.rate)}
                        </span>
                      </div>
                      {ov.capSpendRupees ? (
                        <p class="fee-waiver-line">
                          Capped at {formatRupees(ov.capSpendRupees)} / cycle
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div class="limits-list">
                {categoryRulesForCard
                  .filter(({ rule }) => (rule.rate ?? 0) > 0)
                  .slice(0, 12)
                  .map(({ cat, rule }) => (
                    <div key={cat.id} class="cap-meter">
                      <div class="cap-meter__head">
                        <span>{cat.label}</span>
                        <span class="tabular">{formatRate(rule.rate ?? 0)}</span>
                      </div>
                      <p class="fee-waiver-line">
                        {rule.conf === 'confirmed'
                          ? `Confirmed by the bank, checked ${userCard.verifiedDate ?? '2026-12-19'}`
                          : 'Check your first statement'}
                      </p>
                      {rule.note && (
                        <p class="fee-waiver-line">{formatRupeeCopy(rule.note)}</p>
                      )}
                      {rule.source && (
                        <a
                          href={rule.source}
                          target="_blank"
                          rel="noopener noreferrer"
                          class="rule-source-link"
                        >
                          Official source
                        </a>
                      )}
                    </div>
                  ))}
              </div>
            )}

            {cardPerks.length > 0 && (
              <section class="detail-subsec">
                <h2 class="section-heading">Perks</h2>
                <ul class="card-tile__notes">
                  {cardPerks.map((p) => (
                    <li key={p.id}>{formatRupeeCopy(p.text)}</li>
                  ))}
                </ul>
              </section>
            )}

            {userCard.notes && userCard.notes.length > 0 && (
              <section class="detail-subsec">
                <h2 class="section-heading">Notes</h2>
                <ul class="card-tile__notes">
                  {userCard.notes.map((n) => (
                    <li key={n}>{formatRupeeCopy(n)}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
