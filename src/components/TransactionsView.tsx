import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PossibleSmsDuplicatePair } from '../engine/analytics';
import { maskLast4 } from '../engine/cardsModel';
import { getTodayYmdIST } from '../engine/cycles';
import { formatPaise } from '../engine/format';
import { getCardAccent, triggerHaptic } from '../engine/theme';
import type { CategoryDef, Transaction, UserCard } from '../engine/types';
import { CategoryIcon, PlusIcon } from './Icons';

interface TransactionsViewProps {
  userCards: UserCard[];
  transactions: Transaction[];
  categories: CategoryDef[];
  possibleDuplicates?: PossibleSmsDuplicatePair[];
  privacyMode?: boolean;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (tx: Transaction) => void;
  onDismissDuplicatePair?: (pairKey: string) => void;
  onOpenLogNew: () => void;
  onOpenSmsImport?: () => void;
}

const VIRTUAL_THRESHOLD = 200;
const DAY_ROW_HEIGHT = 32;
const TX_ROW_HEIGHT = 70;
const TX_ROW_MISSED_HEIGHT = 86;

type VirtualItem =
  | { kind: 'day'; key: string; date: string; daySpendPaise: number; top: number; height: number }
  | { kind: 'tx'; key: string; tx: Transaction; top: number; height: number };

export function TransactionsView({
  userCards,
  transactions,
  categories,
  possibleDuplicates = [],
  privacyMode = false,
  onEditTransaction,
  onDeleteTransaction,
  onDismissDuplicatePair,
  onOpenLogNew,
  onOpenSmsImport,
}: TransactionsViewProps) {
  const [search, setSearch] = useState('');
  const [cardFilter, setCardFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [rangeFilter, setRangeFilter] = useState<'all' | '30d' | 'month'>('all');
  const [swipedTxId, setSwipedTxId] = useState<string | null>(null);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [scrollWindow, setScrollWindow] = useState({ offset: 0, viewport: 800 });
  const listRef = useRef<HTMLDivElement>(null);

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

  const useVirtual = filtered.length > VIRTUAL_THRESHOLD;

  // Grouped days for <= 200 items (sticky day headers)
  const groupedDays = useMemo(() => {
    if (useVirtual) return [];
    const groups: Array<{ date: string; items: Transaction[]; daySpendPaise: number }> = [];
    const byDate = new Map<string, { date: string; items: Transaction[]; daySpendPaise: number }>();
    for (const tx of filtered) {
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
  }, [filtered, useVirtual]);

  // Flat virtual layout for > 200 (incl. 500+) items
  const virtualLayout = useMemo(() => {
    if (!useVirtual) return { items: [] as VirtualItem[], totalHeight: 0 };
    const dayTotals = new Map<string, number>();
    for (const tx of filtered) {
      if (tx.type === 'spend') {
        dayTotals.set(tx.date, (dayTotals.get(tx.date) ?? 0) + tx.amount);
      }
    }
    const items: VirtualItem[] = [];
    let top = 0;
    let lastDate = '';
    for (const tx of filtered) {
      if (tx.date !== lastDate) {
        lastDate = tx.date;
        items.push({
          kind: 'day',
          key: `day-${tx.date}`,
          date: tx.date,
          daySpendPaise: dayTotals.get(tx.date) ?? 0,
          top,
          height: DAY_ROW_HEIGHT,
        });
        top += DAY_ROW_HEIGHT;
      }
      const missed = tx.type === 'spend' ? Math.max(0, tx.bestReward - tx.rewardEstimate) : 0;
      const height = missed > 0 ? TX_ROW_MISSED_HEIGHT : TX_ROW_HEIGHT;
      items.push({ kind: 'tx', key: tx.id, tx, top, height });
      top += height;
    }
    return { items, totalHeight: top };
  }, [filtered, useVirtual]);

  useEffect(() => {
    if (!useVirtual) return;
    const measure = () => {
      const el = listRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const offset = Math.max(0, -rect.top);
      setScrollWindow({ offset, viewport: window.innerHeight || 800 });
    };
    measure();
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [useVirtual, filtered.length]);

  const virtualSlice = useMemo(() => {
    if (!useVirtual || virtualLayout.items.length === 0) return null;
    const minTop = Math.max(0, scrollWindow.offset - 360);
    const maxBottom = scrollWindow.offset + scrollWindow.viewport + 480;
    const items = virtualLayout.items;

    let startIdx = 0;
    let lo = 0;
    let hi = items.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid].top + items[mid].height < minTop) {
        lo = mid + 1;
      } else {
        startIdx = mid;
        hi = mid - 1;
      }
    }

    let endIdx = items.length;
    for (let i = startIdx; i < items.length; i++) {
      if (items[i].top > maxBottom) {
        endIdx = i;
        break;
      }
    }

    const visible = items.slice(startIdx, endIdx);
    const topPad = visible[0]?.top ?? 0;
    const last = visible[visible.length - 1];
    const bottomPad = last
      ? Math.max(0, virtualLayout.totalHeight - (last.top + last.height))
      : 0;
    return { visible, topPad, bottomPad };
  }, [useVirtual, virtualLayout, scrollWindow]);

  const renderTxRow = (tx: Transaction) => {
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
              {tx.txTime ? ` · ${tx.txTime}` : ''}
              {tx.note ? ` · ${tx.note}` : ''}
            </span>
            {missed > 0 && (
              <span class={`tx-row__missed ${privacyMode ? 'is-masked' : ''}`}>
                Missed {formatPaise(missed, true)} rewards
              </span>
            )}
          </span>

          <span class="tx-row__right">
            <span
              class={`tx-row__amount tabular ${tx.type !== 'spend' ? 'tx-row__amount--credit' : ''} ${privacyMode ? 'is-masked' : ''}`}
            >
              {tx.type === 'spend' ? formatPaise(tx.amount) : `-${formatPaise(tx.amount)}`}
            </span>
            {tx.type === 'spend' && tx.rewardEstimate > 0 && (
              <span class={`tx-row__reward tabular ${privacyMode ? 'is-masked' : ''}`}>
                +{formatPaise(tx.rewardEstimate, true)}
              </span>
            )}
          </span>
        </button>

        <div class="tx-row__swipe-actions">
          <button
            type="button"
            class="btn btn--danger btn--compact"
            aria-label={`Delete ${tx.merchant}`}
            onClick={() => {
              triggerHaptic(8);
              onDeleteTransaction(tx);
              setSwipedTxId(null);
            }}
          >
            Delete
          </button>
        </div>
      </div>
    );
  };

  return (
    <div class="transactions-view">
      <div class="page-head-row" style={{ flexWrap: 'wrap', gap: '8px' }}>
        <h1 class="page-title" style={{ whiteSpace: 'nowrap' }}>Transactions</h1>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {onOpenSmsImport && userCards.some((c) => !c.archivedAt) && (
            <button type="button" class="btn btn--surface btn--small" onClick={onOpenSmsImport}>
              Import SMS
            </button>
          )}
          <button type="button" class="btn btn--primary btn--small" onClick={onOpenLogNew}>
            <PlusIcon size={16} />
            <span>Log</span>
          </button>
        </div>
      </div>

      {possibleDuplicates.length > 0 && (
        <div class="security-card" role="status" style={{ gap: '8px' }}>
          <strong style={{ fontSize: '0.875rem' }}>
            {possibleDuplicates.length} possible SMS{' '}
            {possibleDuplicates.length === 1 ? 'duplicate' : 'duplicates'} to confirm
          </strong>
          <p class="field-helper" style={{ margin: 0 }}>
            Same amount, shop, card and date — kept safely because time is missing or different.
          </p>
          {possibleDuplicates.slice(0, 5).map((pair) => (
            <div key={pair.pairKey} class="override-card" style={{ gap: '6px' }}>
              <span class="tabular" style={{ fontSize: '0.8125rem' }}>
                <strong>{formatPaise(pair.suspect.amount)}</strong> · {pair.suspect.merchant} ·{' '}
                {pair.suspect.date}
                {pair.suspect.txTime ? ` (${pair.suspect.txTime})` : ''}
                {pair.reason === 'different_time' && pair.keep.txTime
                  ? ` vs ${pair.keep.txTime}`
                  : ''}
              </span>
              <div class="result-actions">
                <button
                  type="button"
                  class="btn btn--surface btn--compact"
                  onClick={() => onDismissDuplicatePair?.(pair.pairKey)}
                >
                  Keep both
                </button>
                <button
                  type="button"
                  class="btn btn--danger btn--compact"
                  onClick={() => onDeleteTransaction(pair.suspect)}
                >
                  Remove duplicate
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Filtered summary strip */}
      {filtered.length > 0 && (
        <div class="tx-summary-strip" role="region" aria-label="Filtered transactions summary">
          <div class="tx-summary-tile">
            <span class="tx-summary-tile__label">Spent</span>
            <span class={`tx-summary-tile__val tabular ${privacyMode ? 'is-masked' : ''}`}>
              {formatPaise(
                filtered.reduce((acc, t) => (t.type === 'spend' ? acc + t.amount : acc), 0)
              )}
            </span>
          </div>
          <div class="tx-summary-tile">
            <span class="tx-summary-tile__label">Rewards</span>
            <span
              class={`tx-summary-tile__val tabular ${privacyMode ? 'is-masked' : ''}`}
              style={{ color: 'var(--ok-text)' }}
            >
              +{formatPaise(
                filtered.reduce((acc, t) => (t.type === 'spend' ? acc + t.rewardEstimate : acc), 0),
                true
              )}
            </span>
          </div>
          <div class="tx-summary-tile">
            <span class="tx-summary-tile__label">Entries</span>
            <span class="tx-summary-tile__val tabular">{filtered.length}</span>
          </div>
        </div>
      )}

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
          <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <path d="M16 12h32v40l-6-4-6 4-4-4-4 4-6-4-6 4V12z" stroke="currentColor" stroke-opacity="0.38" stroke-width="2.5" stroke-linejoin="round" />
            <path d="M23 24h18M23 32h12" stroke="var(--signal)" stroke-width="2.5" stroke-linecap="round" />
          </svg>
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
      ) : useVirtual && virtualSlice ? (
        <div ref={listRef} class="tx-virtual-list" data-windowed="true">
          <div style={{ paddingTop: `${virtualSlice.topPad}px`, paddingBottom: `${virtualSlice.bottomPad}px` }}>
            {virtualSlice.visible.map((item) =>
              item.kind === 'day' ? (
                <div key={item.key} class="tx-day-header tx-day-header--virtual">
                  <span class="tabular">{item.date}</span>
                  {item.daySpendPaise > 0 && (
                    <span class={`tabular ${privacyMode ? 'is-masked' : ''}`}>
                      {formatPaise(item.daySpendPaise)}
                    </span>
                  )}
                </div>
              ) : (
                <div key={item.key} class="tx-virtual-row-slot">
                  {renderTxRow(item.tx)}
                </div>
              )
            )}
          </div>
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

              <div class="tx-day-list">{group.items.map(renderTxRow)}</div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
