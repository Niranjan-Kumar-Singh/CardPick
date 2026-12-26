import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { maskLast4 } from '../engine/cardsModel';
import { getTodayYmdIST } from '../engine/cycles';
import { formatPaise, paiseToRupees, rupeesToPaise } from '../engine/format';
import { computeTransactionRewardEstimates } from '../engine/ledger';
import type { SearchIndex } from '../engine/search';
import { triggerHaptic } from '../engine/theme';
import {
  CATEGORY_PLAIN_HINTS,
  clearTxDraft,
  getMerchantSuggestionsForLog,
  loadTxDraft,
  saveTxDraft,
} from '../engine/txDraft';
import type {
  CapAdjustmentEntry,
  CardsData,
  Channel,
  Transaction,
  TransactionType,
  UserCard,
} from '../engine/types';
import { BottomSheet } from './BottomSheet';

export interface LogTransactionInitial {
  editingTx?: Transaction;
  cardId?: string;
  amountRupees?: string;
  merchant?: string;
  categoryId?: string;
  channel?: Channel;
}

interface LogTransactionSheetProps {
  open: boolean;
  initial: LogTransactionInitial | null;
  runtimeData: CardsData;
  enabledCardIds: Set<string>;
  userCards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  lastCardByMerchant?: Record<string, string>;
  searchIndex?: SearchIndex | null;
  customAliases?: Record<string, string>;
  onClose: () => void;
  onSave: (tx: Transaction) => void;
  onDelete?: (tx: Transaction) => void;
}

export function LogTransactionSheet({
  open,
  initial,
  runtimeData,
  enabledCardIds,
  userCards,
  transactions,
  capAdjustments,
  lastCardByMerchant = {},
  searchIndex = null,
  customAliases = {},
  onClose,
  onSave,
  onDelete,
}: LogTransactionSheetProps) {
  const activeWalletCards = useMemo(() => userCards.filter((c) => !c.archivedAt), [userCards]);
  const todayYmd = getTodayYmdIST();

  // Order cards most-recently-used first
  const orderedCards = useMemo(() => {
    const lastUsed = new Map<string, number>();
    for (const tx of transactions) {
      const prev = lastUsed.get(tx.cardId) ?? 0;
      if (tx.createdAt > prev) lastUsed.set(tx.cardId, tx.createdAt);
    }
    return [...activeWalletCards].sort(
      (a, b) => (lastUsed.get(b.id) ?? 0) - (lastUsed.get(a.id) ?? 0)
    );
  }, [activeWalletCards, transactions]);

  const [type, setType] = useState<TransactionType>('spend');
  const [cardId, setCardId] = useState('');
  const [amountText, setAmountText] = useState('');
  const [dateYmd, setDateYmd] = useState(todayYmd);
  const [merchant, setMerchant] = useState('');
  const [categoryId, setCategoryId] = useState('shopping');
  const [channel, setChannel] = useState<Channel>('online');
  const [note, setNote] = useState('');
  const [manualCategory, setManualCategory] = useState(false);
  const [matchedMerchantLabel, setMatchedMerchantLabel] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState<{
    tx: Transaction;
    cardName: string;
  } | null>(null);

  const wasOpenRef = useRef(false);
  const lastEditIdRef = useRef<string | null>(null);
  const [draftReady, setDraftReady] = useState(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setDraftReady(false);
      return;
    }
    const justOpened = open && !wasOpenRef.current;
    const nextEditId = initial?.editingTx?.id ?? null;
    const switchedEditTarget = open && nextEditId !== lastEditIdRef.current;
    wasOpenRef.current = open;
    lastEditIdRef.current = nextEditId;
    if (!justOpened && !switchedEditTarget) return;

    setDraftReady(false);

    setErrorMsg(null);
    setSavedFeedback(null);
    if (initial?.editingTx) {
      const tx = initial.editingTx;
      setType(tx.type);
      setCardId(tx.cardId);
      setAmountText(String(paiseToRupees(tx.amount)));
      setDateYmd(tx.date);
      setMerchant(tx.merchant);
      setCategoryId(tx.categoryId);
      setChannel(tx.channel);
      setNote(tx.note);
      setManualCategory(true);
      setMatchedMerchantLabel(null);
      setDraftRestored(false);
      return;
    }

    // Restore saved draft if user minimized / switched apps / reloaded mid-entry
    const savedDraft = !initial?.merchant && !initial?.amountRupees ? loadTxDraft() : null;
    if (savedDraft) {
      const validCard = activeWalletCards.some((c) => c.id === savedDraft.cardId)
        ? savedDraft.cardId
        : (initial?.cardId ?? orderedCards[0]?.id ?? '');
      setType(savedDraft.type);
      setCardId(validCard);
      setAmountText(savedDraft.amountText);
      setDateYmd(savedDraft.dateYmd && savedDraft.dateYmd <= todayYmd ? savedDraft.dateYmd : todayYmd);
      setMerchant(savedDraft.merchant);
      setCategoryId(savedDraft.categoryId || 'shopping');
      setChannel(savedDraft.channel);
      setNote(savedDraft.note);
      setManualCategory(Boolean(savedDraft.manualCategory));
      setMatchedMerchantLabel(null);
      setDraftRestored(true);
      setDraftReady(true);
      return;
    }

    const initialMerchantKey = (initial?.merchant ?? '').trim().toLowerCase();
    const rememberedCard =
      initialMerchantKey && lastCardByMerchant[initialMerchantKey]
        ? activeWalletCards.find((c) => c.id === lastCardByMerchant[initialMerchantKey])?.id
        : undefined;

    setType('spend');
    setCardId(initial?.cardId ?? rememberedCard ?? orderedCards[0]?.id ?? '');
    setAmountText(initial?.amountRupees ?? '');
    setDateYmd(todayYmd);
    setMerchant(initial?.merchant ?? '');
    setCategoryId(initial?.categoryId ?? 'shopping');
    setChannel(initial?.channel ?? 'online');
    setNote('');
    setManualCategory(Boolean(initial?.categoryId));
    setMatchedMerchantLabel(null);
    setDraftRestored(false);
    setDraftReady(true);
  }, [open, initial, activeWalletCards, orderedCards, lastCardByMerchant, todayYmd]);

  // Persist new-transaction draft on every change so switching apps or reloading never loses work
  useEffect(() => {
    if (!open || !draftReady || initial?.editingTx || savedFeedback) return;
    saveTxDraft({
      type,
      cardId,
      amountText,
      dateYmd,
      merchant,
      categoryId,
      channel,
      note,
      manualCategory,
      updatedAt: Date.now(),
    });
  }, [open, draftReady, initial?.editingTx, savedFeedback, type, cardId, amountText, dateYmd, merchant, categoryId, channel, note, manualCategory]);

  const merchantSuggestions = useMemo(
    () =>
      getMerchantSuggestionsForLog({
        query: merchant,
        searchIndex,
        categories: runtimeData.categories,
        customAliases,
        limit: 4,
      }),
    [merchant, searchIndex, runtimeData.categories, customAliases]
  );

  const parsedRupees = Number(String(amountText).replace(/,/g, ''));
  const amountPaise =
    Number.isFinite(parsedRupees) && parsedRupees > 0 ? rupeesToPaise(parsedRupees) : 0;

  const liveEstimate = useMemo(() => {
    if (!open || !cardId || amountPaise <= 0) return null;
    return computeTransactionRewardEstimates({
      runtimeData,
      enabledCardIds,
      userCards,
      existingTransactions: transactions,
      capAdjustments,
      cardId,
      type,
      amountPaise,
      dateYmd: dateYmd || todayYmd,
      merchant,
      categoryId,
      channel,
      excludeTxId: initial?.editingTx?.id,
    });
  }, [
    open,
    runtimeData,
    enabledCardIds,
    userCards,
    transactions,
    capAdjustments,
    cardId,
    type,
    amountPaise,
    dateYmd,
    todayYmd,
    merchant,
    categoryId,
    channel,
    initial?.editingTx?.id,
  ]);

  const handleMerchantChange = (val: string) => {
    setMerchant(val);
    if (!initial?.editingTx && !initial?.cardId) {
      const remembered = lastCardByMerchant[val.trim().toLowerCase()];
      if (remembered && activeWalletCards.some((c) => c.id === remembered)) {
        setCardId(remembered);
      }
    }
    if (!val.trim()) {
      setMatchedMerchantLabel(null);
      if (!manualCategory && !initial?.categoryId) {
        setCategoryId('shopping');
      }
      return;
    }
    if (!manualCategory && !initial?.editingTx) {
      const matches = getMerchantSuggestionsForLog({
        query: val,
        searchIndex,
        categories: runtimeData.categories,
        customAliases,
        limit: 1,
      });
      if (matches[0]) {
        setCategoryId(matches[0].categoryId);
        setMatchedMerchantLabel(matches[0].categoryLabel);
      } else {
        setMatchedMerchantLabel(null);
      }
    }
  };

  const applyMerchantSuggestion = (sug: {
    label: string;
    categoryId: string;
    categoryLabel: string;
    defaultChannel: Channel;
  }) => {
    setMerchant(sug.label);
    setCategoryId(sug.categoryId);
    setManualCategory(true);
    setMatchedMerchantLabel(sug.categoryLabel);
    if (!initial?.editingTx && !initial?.cardId) {
      const remembered = lastCardByMerchant[sug.label.trim().toLowerCase()];
      if (remembered && activeWalletCards.some((c) => c.id === remembered)) {
        setCardId(remembered);
      }
    }
    triggerHaptic(5);
  };

  const handleClearDraft = () => {
    clearTxDraft();
    setAmountText('');
    setMerchant('');
    setNote('');
    setCategoryId('shopping');
    setChannel('online');
    setDateYmd(todayYmd);
    setManualCategory(false);
    setMatchedMerchantLabel(null);
    setDraftRestored(false);
  };

  const handleSubmit = (e: Event) => {
    e.preventDefault();
    if (!cardId) {
      setErrorMsg('Pick a card first.');
      return;
    }
    if (amountPaise <= 0) {
      setErrorMsg('Enter an amount greater than ₹0.');
      return;
    }
    if (!dateYmd || dateYmd > todayYmd) {
      setErrorMsg('Future dates are not allowed. Choose today or an earlier date.');
      return;
    }

    const now = Date.now();
    const tx: Transaction = {
      id:
        initial?.editingTx?.id ??
        `tx_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      cardId,
      type,
      amount: amountPaise,
      date: dateYmd,
      merchant: merchant.trim() || (type === 'payment' ? 'Bill payment' : 'Quick spend'),
      categoryId,
      note: note.trim(),
      channel,
      rewardEstimate: liveEstimate?.rewardEstimate ?? 0,
      bestCardId: liveEstimate?.bestCardId ?? cardId,
      bestReward: liveEstimate?.bestReward ?? 0,
      createdAt: initial?.editingTx?.createdAt ?? now,
      updatedAt: now,
    };

    const cardLabel =
      activeWalletCards.find((c) => c.id === cardId)?.short ||
      activeWalletCards.find((c) => c.id === cardId)?.nickname ||
      'card';

    onSave(tx);
    clearTxDraft();
    setDraftRestored(false);
    triggerHaptic(8);
    if (initial?.editingTx) {
      onClose();
    } else {
      setSavedFeedback({ tx, cardName: cardLabel });
    }
  };

  const isEditing = Boolean(initial?.editingTx);

  return (
    <BottomSheet
      open={open}
      title={isEditing ? 'Edit transaction' : savedFeedback ? 'Logged' : 'Quick log'}
      onClose={onClose}
    >
      {savedFeedback ? (
        <div class="quick-log-done">
          <p class="quick-log-done__title tabular">
            Logged {formatPaise(savedFeedback.tx.amount)} on {savedFeedback.cardName}
          </p>
          <p class="settings-note" style={{ margin: 0 }}>
            {savedFeedback.tx.merchant} · {savedFeedback.tx.date}
          </p>
          <div class="quick-log-done__actions">
            {onDelete && (
              <button
                type="button"
                class="btn btn--surface"
                onClick={() => {
                  onDelete(savedFeedback.tx);
                  onClose();
                }}
              >
                Undo
              </button>
            )}
            <button
              type="button"
              class="btn btn--surface"
              onClick={() => {
                setSavedFeedback(null);
                handleClearDraft();
              }}
            >
              Add another
            </button>
            <button type="button" class="btn btn--primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form class="form-stack" onSubmit={handleSubmit}>
          {draftRestored && !isEditing && (
            <div class="tx-draft-bar" role="status">
              <span>Draft restored from where you left off.</span>
              <button type="button" class="text-btn" onClick={handleClearDraft}>
                Clear
              </button>
            </div>
          )}
          <div class="segmented segmented--full" role="group" aria-label="Transaction type">
            {(['spend', 'payment', 'refund'] as const).map((t) => (
              <button
                key={t}
                type="button"
                class={`segmented__btn ${type === t ? 'is-active' : ''}`}
                aria-pressed={type === t}
                onClick={() => setType(t)}
              >
                {t === 'spend' ? 'Spend' : t === 'payment' ? 'Bill payment' : 'Refund'}
              </button>
            ))}
          </div>

          <div class="field-row">
            <label class="field-label" for="tx-amount">
              Amount (₹)
            </label>
            <input
              id="tx-amount"
              class="text-input tabular quick-log-amount"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              placeholder="e.g. 500"
              value={amountText}
              onInput={(e) => setAmountText(e.currentTarget.value)}
            />
          </div>

          <div class="field-row">
            <span class="field-label">Card</span>
            <div class="quick-card-chips" role="radiogroup" aria-label="Choose card">
              {orderedCards.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={cardId === c.id}
                  class={`quick-chip ${cardId === c.id ? 'is-active' : ''}`}
                  onClick={() => setCardId(c.id)}
                >
                  {c.short || c.nickname}
                  {c.last4 ? ` ${maskLast4(c.last4)}` : ''}
                </button>
              ))}
            </div>
          </div>

          <div class="field-grid-2">
            <div class="field-row">
              <label class="field-label" for="tx-merchant">
                Merchant (optional)
              </label>
              <input
                id="tx-merchant"
                class="text-input hint-input"
                type="text"
                placeholder="e.g. Domino's, Blinkit"
                value={merchant}
                onInput={(e) => handleMerchantChange(e.currentTarget.value)}
              />
            </div>

            <div class="field-row">
              <label class="field-label" for="tx-date">
                Date
              </label>
              <input
                id="tx-date"
                class="text-input tabular"
                type="date"
                max={todayYmd}
                value={dateYmd}
                onInput={(e) => setDateYmd(e.currentTarget.value)}
              />
            </div>
          </div>

          {merchantSuggestions.length > 0 && type !== 'payment' && (
            <div class="tx-merchant-suggest" role="group" aria-label="Matching merchants">
              {merchantSuggestions.map((sug) => (
                <button
                  key={`${sug.label}:${sug.categoryId}`}
                  type="button"
                  class={`quick-chip ${
                    merchant.toLowerCase() === sug.label.toLowerCase() &&
                    categoryId === sug.categoryId
                      ? 'is-active'
                      : ''
                  }`}
                  onClick={() => applyMerchantSuggestion(sug)}
                >
                  {sug.label} · {sug.categoryLabel}
                </button>
              ))}
            </div>
          )}

          {type !== 'payment' && (
            <>
              <div class="field-grid-2">
                <div class="field-row">
                  <label class="field-label" for="tx-category">
                    Category
                  </label>
                  <select
                    id="tx-category"
                    class="text-input"
                    value={categoryId}
                    onChange={(e) => {
                      setCategoryId(e.currentTarget.value);
                      setManualCategory(true);
                      setMatchedMerchantLabel(null);
                    }}
                  >
                    {runtimeData.categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div class="field-row">
                  <label class="field-label" for="tx-channel">
                    Paid by
                  </label>
                  <select
                    id="tx-channel"
                    class="text-input"
                    value={channel}
                    onChange={(e) => setChannel(e.currentTarget.value as Channel)}
                  >
                    <option value="online">Online / App</option>
                    <option value="swipe">Swipe / Tap</option>
                    <option value="upi">UPI QR</option>
                  </select>
                </div>
              </div>
              {(matchedMerchantLabel || CATEGORY_PLAIN_HINTS[categoryId]) && (
                <p class="field-helper" style={{ marginTop: '-4px' }}>
                  {matchedMerchantLabel
                    ? `Auto-picked: ${matchedMerchantLabel}. `
                    : ''}
                  {CATEGORY_PLAIN_HINTS[categoryId] ?? ''}
                </p>
              )}
            </>
          )}

          <div class="field-row">
            <label class="field-label" for="tx-note">
              Note (optional)
            </label>
            <input
              id="tx-note"
              class="text-input hint-input"
              type="text"
              placeholder="e.g. Weekly groceries"
              value={note}
              onInput={(e) => setNote(e.currentTarget.value)}
            />
          </div>

          {type === 'spend' && liveEstimate && (
            <div class="callout callout--info tabular">
              <span>
                Est. reward: <strong>{formatPaise(liveEstimate.rewardEstimate)}</strong>
                {liveEstimate.bestCardId !== cardId &&
                  liveEstimate.bestReward > liveEstimate.rewardEstimate && (
                    <>
                      {' · '}Best card would earn{' '}
                      <strong>{formatPaise(liveEstimate.bestReward)}</strong>
                    </>
                  )}
              </span>
            </div>
          )}

          {errorMsg && (
            <p class="util-warning util-warning--strong" role="alert">
              {errorMsg}
            </p>
          )}

          <div class="result-actions">
            {isEditing && onDelete && initial?.editingTx && (
              <button
                type="button"
                class="btn btn--danger"
                onClick={() => {
                  onDelete(initial.editingTx!);
                  onClose();
                }}
              >
                Delete
              </button>
            )}
            <button type="submit" class="btn btn--primary">
              {isEditing ? 'Save changes' : 'Save'}
            </button>
          </div>
        </form>
      )}
    </BottomSheet>
  );
}
