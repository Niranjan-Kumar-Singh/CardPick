import { useMemo, useState } from 'preact/hooks';
import { maskLast4 } from '../engine/cardsModel';
import { getTodayYmdIST } from '../engine/cycles';
import { formatPaise } from '../engine/format';
import { getCardAccent } from '../engine/theme';
import type { CategoryDef, Transaction, UserCard } from '../engine/types';
import { CategoryIcon, PlusIcon, ReceiptIcon } from './Icons';

interface TransactionsViewProps {
  userCards: UserCard[];
  transactions: Transaction[];
  categories: CategoryDef[];
  privacyMode?: boolean;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (tx: Transaction) => void;
  onOpenLogNew: () => void;
}

const WINDOW_LIMIT = 200;

export function TransactionsView({
  userCards,
  transactions,
  categories,
  privacyMode = false,
  onEditTransaction,
  onDeleteTransaction,
  onOpenLogNew,
}: TransactionsViewProps) {
  const [search, setSearch] = useState('');
  const [cardFilter, setCardFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [rangeFilter, setRangeFilter] = useState<'all' | '30d' | 'month'>('all');
  const [visibleLimit, setVisibleLimit] = useState(WINDOW_LIMIT);
  const [swipedTxId, setSwipedTxId] = useState<string | null>(null);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  const cardMap = useMemo(() => new Map(userCards.map((c) => [c.id, c])), [userCards]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const todayYmd = getTodayYmdIST();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const curMonthPrefix = todayYmd.slice(0, 7);
    const cutoff30 = (() => {
      const dt = new Date(`${todayYmd}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() - 30);
      return dt.toISOString().slice(0, 10);
    })();

    return [...transactions]
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
      .filter((tx) => {
        if (cardFilter !== 'all' && tx.cardId !== cardFilter) return false;
        if (catFilter !== 'all' && tx.categoryId !== catFilter) return false;
        if (rangeFilter === 'month' && !tx.date.startsWith(curMonthPrefix)) return false;
        if (rangeFilter === '30d' && tx.date < cutoff30) return false;
        if (q) {
          const card = cardMap.get(tx.cardId);
          const cat = catMap.get(tx.categoryId);
          const hay = `${tx.merchant} ${tx.note} ${card?.nickname ?? ''} ${cat?.label ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [transactions, search, cardFilter, catFilter, rangeFilter, todayYmd, cardMap, catMap]);

  const windowed = filtered.slice(0, visibleLimit);

  // Group by day YYYY-MM-DD cleanly
  const groupedDays = useMemo(() => {
    const groups: Array<{ date: string; items: Transaction[]; daySpendPaise: number }> = [];
    const byDate = new Map<string, { date: string; items: Transaction[]; daySpendPaise: number }>();
    for (const tx of windowed) {
      let bucket = byDate.get(tx.date);
      if (!bucket) {
        bucket = { date: tx.date, items: [], daySpendPaise: 0 };
        byDate.set(tx.date, bucket);
        groups.push(bucket);
      }
      bucket.items.push(tx);
      if (tx.type === 'spend') bucket.daySpendPaise += tx.amount;
    }
    return groups;
  }, [windowed]);

  return (
    <div class="transactions-view">
      <div class="page-head-row">
        <h1 class="page-title">Transactions</h1>
        <button type="button" class="btn btn--primary btn--small" onClick={onOpenLogNew}>
          <PlusIcon size={16} />
          <span>Log</span>
        </button>
      </div>

      {/* Filters bar */}
      <div class="tx-filters">
        <input
          type="search"
          class="text-input"
          placeholder="Search shop, note, card..."
          aria-label="Filter transactions"
          value={search}
          onInput={(e) => setSearch(e.currentTarget.value)}
        />
        <div class="field-grid-3">
          <select
            class="text-input"
            aria-label="Filter by card"
            value={cardFilter}
            onChange={(e) => setCardFilter(e.currentTarget.value)}
          >
            <option value="all">All cards</option>
            {userCards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.short}
                {c.last4 ? ` ${c.last4}` : ''}
              </option>
            ))}
          </select>
          <select
            class="text-input"
            aria-label="Filter by category"
            value={catFilter}
            onChange={(e) => setCatFilter(e.currentTarget.value)}
          >
            <option value="all">Category</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
          <select
            class="text-input"
            aria-label="Filter by date range"
            value={rangeFilter}
            onChange={(e) => setRangeFilter(e.currentTarget.value as 'all' | '30d' | 'month')}
          >
            <option value="all">All time</option>
            <option value="30d">Last 30d</option>
            <option value="month">This month</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div class="empty-state">
          <ReceiptIcon size={40} />
          <p class="empty-state__title">
            {transactions.length === 0 ? 'No transactions logged yet' : 'No matching entries'}
          </p>
          <p class="empty-state__sub">
            {transactions.length === 0
              ? 'Log a spend from a result card or tap + to record payments and purchases.'
              : 'Clear or adjust your filters to see earlier entries.'}
          </p>
          {transactions.length === 0 && (
            <button type="button" class="btn btn--primary" onClick={onOpenLogNew}>
              Log your first spend
            </button>
          )}
        </div>
      ) : (
        <div class="tx-day-groups">
          {groupedDays.map((group) => (
            <section key={group.date} class="tx-day-group">
              <div class="tx-day-header">
                <span class="tabular">{group.date}</span>
                {group.daySpendPaise > 0 && (
                  <span class={`tabular ${privacyMode ? 'is-masked' : ''}`}>
                    {formatPaise(group.daySpendPaise)}
                  </span>
                )}
              </div>

              <div class="tx-day-list">
                {group.items.map((tx) => {
                  const card = cardMap.get(tx.cardId);
                  const cat = catMap.get(tx.categoryId);
                  const accent = card ? getCardAccent(card) : '#3DF2A6';
                  const missed = tx.type === 'spend' ? Math.max(0, tx.bestReward - tx.rewardEstimate) : 0;
                  const isSwiped = swipedTxId === tx.id;

                  return (
                    <div
                      key={tx.id}
                      class={`tx-row-wrap ${isSwiped ? 'is-swiped' : ''}`}
                      onTouchStart={(e) => setTouchStartX(e.touches[0]?.clientX ?? null)}
                      onTouchEnd={(e) => {
                        if (touchStartX === null) return;
                        const endX = e.changedTouches[0]?.clientX ?? touchStartX;
                        if (touchStartX - endX > 48) setSwipedTxId(tx.id);
                        else if (endX - touchStartX > 36) setSwipedTxId(null);
                        setTouchStartX(null);
                      }}
                    >
                      <button
                        type="button"
                        class="tx-row"
                        onClick={() => onEditTransaction(tx)}
                      >
                        <span
                          class="quick-row__avatar"
                          style={{
                            background: `color-mix(in srgb, ${accent} 16%, var(--surface))`,
                            borderColor: `color-mix(in srgb, ${accent} 34%, var(--hairline))`,
                            color: `color-mix(in srgb, ${accent} 44%, var(--text))`,
                          }}
                        >
                          <CategoryIcon icon={cat?.icon ?? 'card'} size={18} />
                        </span>

                        <span class="tx-row__main">
                          <span class="tx-row__merchant">{tx.merchant}</span>
                          <span class="tx-row__meta">
                            {card?.short ?? tx.cardId}
                            {card?.last4 ? ` ${maskLast4(card.last4)}` : ''}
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

                      <div class="tx-row__swipe-actions">
                        <button
                          type="button"
                          class="btn btn--danger btn--compact"
                          aria-label={`Delete ${tx.merchant}`}
                          onClick={() => {
                            onDeleteTransaction(tx);
                            setSwipedTxId(null);
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {filtered.length > visibleLimit && (
            <button
              type="button"
              class="btn btn--surface"
              onClick={() => setVisibleLimit((v) => v + WINDOW_LIMIT)}
            >
              Show more ({filtered.length - visibleLimit} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
