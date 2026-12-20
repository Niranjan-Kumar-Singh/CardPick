import { useEffect, useMemo, useState } from 'preact/hooks';
import { maskLast4 } from '../engine/cardsModel';
import { getTodayYmdIST } from '../engine/cycles';
import { formatPaise, paiseToRupees, rupeesToPaise } from '../engine/format';
import { computeTransactionRewardEstimates } from '../engine/ledger';
import { triggerHaptic } from '../engine/theme';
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
  onClose,
  onSave,
  onDelete,
}: LogTransactionSheetProps) {
  const activeWalletCards = useMemo(() => userCards.filter((c) => !c.archivedAt), [userCards]);
  const todayYmd = getTodayYmdIST();

  const [type, setType] = useState<TransactionType>('spend');
  const [cardId, setCardId] = useState('');
  const [amountText, setAmountText] = useState('');
  const [dateYmd, setDateYmd] = useState(todayYmd);
  const [merchant, setMerchant] = useState('');
  const [categoryId, setCategoryId] = useState('shopping');
  const [channel, setChannel] = useState<Channel>('online');
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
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
      return;
    }

    setType('spend');
    setCardId(initial?.cardId ?? activeWalletCards[0]?.id ?? '');
    setAmountText(initial?.amountRupees ?? '');
    setDateYmd(todayYmd);
    setMerchant(initial?.merchant ?? '');
    setCategoryId(initial?.categoryId ?? 'shopping');
    setChannel(initial?.channel ?? 'online');
    setNote('');
  }, [open, initial, activeWalletCards, todayYmd]);

  const parsedRupees = Number(amountText);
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
      id: initial?.editingTx?.id ?? `tx_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      cardId,
      type,
      amount: amountPaise,
      date: dateYmd,
      merchant: merchant.trim() || (type === 'payment' ? 'Bill payment' : runtimeData.categories.find((c) => c.id === categoryId)?.label ?? 'Spend'),
      categoryId,
      note: note.trim(),
      channel,
      rewardEstimate: liveEstimate?.rewardEstimate ?? 0,
      bestCardId: liveEstimate?.bestCardId ?? cardId,
      bestReward: liveEstimate?.bestReward ?? 0,
      createdAt: initial?.editingTx?.createdAt ?? now,
      updatedAt: now,
    };

    triggerHaptic(8);
    onSave(tx);
    onClose();
  };

  const title = initial?.editingTx ? 'Edit entry' : 'Log transaction';

  return (
    <BottomSheet open={open} title={title} onClose={onClose}>
      <form class="form-stack" onSubmit={handleSubmit}>
        <div class="segmented segmented--full" role="group" aria-label="Entry type">
          {(['spend', 'payment', 'refund'] as const).map((t) => (
            <button
              key={t}
              type="button"
              class={`segmented__btn ${type === t ? 'is-active' : ''}`}
              aria-pressed={type === t}
              onClick={() => setType(t)}
            >
              {t === 'spend' ? 'Spend' : t === 'payment' ? 'Payment' : 'Refund'}
            </button>
          ))}
        </div>

        <div class="field-grid-2">
          <div class="field-row">
            <label class="field-label" for="tx-amount-input">
              Amount (₹)
            </label>
            <input
              id="tx-amount-input"
              class="text-input tabular"
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              placeholder="600"
              value={amountText}
              onInput={(e) => setAmountText(e.currentTarget.value)}
            />
          </div>

          <div class="field-row">
            <label class="field-label" for="tx-date-input">
              Date
            </label>
            <input
              id="tx-date-input"
              class="text-input tabular"
              type="date"
              max={todayYmd}
              value={dateYmd}
              onInput={(e) => setDateYmd(e.currentTarget.value)}
            />
          </div>
        </div>

        <div class="field-row">
          <label class="field-label" for="tx-card-select">
            Card
          </label>
          <select
            id="tx-card-select"
            class="text-input"
            value={cardId}
            onChange={(e) => setCardId(e.currentTarget.value)}
          >
            {activeWalletCards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nickname}
                {c.last4 ? ` (${maskLast4(c.last4)})` : ''}
              </option>
            ))}
          </select>
        </div>

        {type === 'spend' && liveEstimate && liveEstimate.missedPaise > 0 && liveEstimate.winnerShort && liveEstimate.pickedShort && (
          <div class="callout callout--warn" role="status">
            <span>
              Using {liveEstimate.pickedShort} instead of {liveEstimate.winnerShort} costs about{' '}
              {formatPaise(liveEstimate.missedPaise)} in rewards
            </span>
          </div>
        )}

        {type === 'spend' && liveEstimate && liveEstimate.missedPaise === 0 && liveEstimate.rewardEstimate > 0 && (
          <div class="callout callout--perk">
            <span>Estimated reward: {formatPaise(liveEstimate.rewardEstimate, true)}</span>
          </div>
        )}

        <div class="field-grid-2">
          <div class="field-row">
            <label class="field-label" for="tx-merchant-input">
              Merchant / Shop
            </label>
            <input
              id="tx-merchant-input"
              class="text-input"
              type="text"
              placeholder={type === 'payment' ? 'e.g. Bill payment' : 'e.g. Blinkit'}
              value={merchant}
              onInput={(e) => setMerchant(e.currentTarget.value)}
            />
          </div>

          {type !== 'payment' && (
            <div class="field-row">
              <label class="field-label" for="tx-category-select">
                Category
              </label>
              <select
                id="tx-category-select"
                class="text-input"
                value={categoryId}
                onChange={(e) => setCategoryId(e.currentTarget.value)}
              >
                {runtimeData.categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {type === 'spend' && (
          <div class="field-row">
            <span class="field-label">Channel</span>
            <div class="segmented segmented--full">
              {(['online', 'swipe', 'upi'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  class={`segmented__btn ${channel === ch ? 'is-active' : ''}`}
                  onClick={() => setChannel(ch)}
                >
                  {ch === 'online' ? 'Online' : ch === 'swipe' ? 'Swipe' : 'UPI'}
                </button>
              ))}
            </div>
          </div>
        )}

        <div class="field-row">
          <label class="field-label" for="tx-note-input">
            Note (optional)
          </label>
          <input
            id="tx-note-input"
            class="text-input"
            type="text"
            placeholder="e.g. Weekly groceries"
            value={note}
            onInput={(e) => setNote(e.currentTarget.value)}
          />
        </div>

        {errorMsg && (
          <div class="callout callout--warn" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}

        <div class="result-actions">
          {initial?.editingTx && onDelete && (
            <button
              type="button"
              class="btn btn--danger"
              onClick={() => {
                triggerHaptic(8);
                onDelete(initial.editingTx!);
                onClose();
              }}
            >
              Delete entry
            </button>
          )}
          <button type="submit" class="btn btn--primary">
            {initial?.editingTx ? 'Save changes' : 'Save transaction'}
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}
