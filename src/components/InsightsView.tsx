import { useState } from 'preact/hooks';
import { computePeriodBreakdowns, findEndedCycleTransactions } from '../engine/analytics';
import { maskLast4 } from '../engine/cardsModel';
import { formatShortDate, getTodayYmdIST } from '../engine/cycles';
import { formatDisplayPaise } from '../engine/format';
import { computeInsightsSummary } from '../engine/ledger';
import { getCardAccent } from '../engine/theme';
import type { CategoryDef, CycleArchiveSummary, Transaction, UserCard } from '../engine/types';
import { AnimatedMoney } from './AnimatedMoney';
import { ConfirmModal } from './ConfirmModal';
import { PlusIcon, ReceiptIcon } from './Icons';

interface InsightsViewProps {
  userCards: UserCard[];
  transactions: Transaction[];
  categories: CategoryDef[];
  cycleArchives?: CycleArchiveSummary[];
  autoArchiveEndedCycles?: boolean;
  privacyMode?: boolean;
  onOpenTransactions: () => void;
  onOpenLogNew: () => void;
  onOpenCard: (cardId: string) => void;
  onArchiveEndedCycles?: () => void;
  onToggleAutoArchive?: (enabled: boolean) => void;
}

export function InsightsView({
  userCards,
  transactions,
  categories,
  cycleArchives = [],
  autoArchiveEndedCycles = false,
  privacyMode = false,
  onOpenTransactions,
  onOpenLogNew,
  onOpenCard,
  onArchiveEndedCycles,
  onToggleAutoArchive,
}: InsightsViewProps) {
  const [periodTab, setPeriodTab] = useState<'day' | 'week' | 'month' | 'year' | 'card'>('month');
  const [confirmArchive, setConfirmArchive] = useState(false);

  const insights = computeInsightsSummary(userCards, transactions, categories);
  const breakdowns = computePeriodBreakdowns(userCards, transactions, cycleArchives);
  const endedCount = findEndedCycleTransactions(userCards, transactions, getTodayYmdIST()).length;
  const maskedClass = privacyMode ? 'is-masked' : '';
  const maxCardSpend = Math.max(1, ...insights.perCard.map((r) => r.cycleSpendPaise));
  const maxCatSpend = Math.max(1, ...insights.byCategory.map((c) => c.spendPaise));
  const maxCycleBar = Math.max(
    1,
    ...insights.recentCycles.map((b) => Math.max(b.rewardEarnedPaise, b.rewardMissedPaise))
  );
  const activePeriodRows =
    periodTab === 'day'
      ? breakdowns.byDay
      : periodTab === 'week'
        ? breakdowns.byWeek
        : periodTab === 'month'
          ? breakdowns.byMonth
          : periodTab === 'year'
            ? breakdowns.byYear
            : breakdowns.byCard.map((c) => ({
                key: c.cardId,
                label: c.label,
                spendPaise: c.totalSpendPaise,
              }));
  const maxPeriodSpend = Math.max(1, ...activePeriodRows.map((r) => r.spendPaise));

  return (
    <div class="insights-view">
      <div class="page-head-row">
        <h1 class="page-title">Insights</h1>
        <div class="archived-actions">
          <button type="button" class="btn btn--surface btn--small" onClick={onOpenTransactions}>
            <ReceiptIcon size={16} />
            <span>Ledger ({transactions.length})</span>
          </button>
          <button type="button" class="btn btn--primary btn--small" onClick={onOpenLogNew}>
            <PlusIcon size={16} />
            <span>Log</span>
          </button>
        </div>
      </div>

      {/* Top 3 KPI summary cards */}
      <div
        class="kpi-grid"
        role="region"
        aria-label={`This cycle spend ${formatDisplayPaise(insights.totalCycleSpendPaise)}, rewards earned ${formatDisplayPaise(insights.totalRewardEarnedPaise)}, rewards missed ${formatDisplayPaise(insights.totalRewardMissedPaise)}`}
      >
        <div class="kpi-tile">
          <span class="kpi-tile__label">This cycle</span>
          <AnimatedMoney
            value={insights.totalCycleSpendPaise}
            privacyMode={privacyMode}
            class="kpi-tile__value"
          />
        </div>
        <div class="kpi-tile">
          <span class="kpi-tile__label">Rewards earned</span>
          <AnimatedMoney
            value={insights.totalRewardEarnedPaise}
            concise
            privacyMode={privacyMode}
            class="kpi-tile__value kpi-tile__value--ok"
          />
        </div>
        <div class="kpi-tile">
          <span class="kpi-tile__label">Rewards missed</span>
          <AnimatedMoney
            value={insights.totalRewardMissedPaise}
            concise
            privacyMode={privacyMode}
            class={`kpi-tile__value ${insights.totalRewardMissedPaise > 0 ? 'kpi-tile__value--warn' : ''}`}
          />
        </div>
      </div>

      {transactions.length === 0 && (
        <div class="empty-state">
          <svg width="56" height="56" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <rect x="10" y="12" width="44" height="40" rx="8" stroke="currentColor" stroke-opacity="0.32" stroke-width="2.5" />
            <path d="M20 40v-8M32 40V26M44 40V20" stroke="var(--signal)" stroke-width="3" stroke-linecap="round" />
          </svg>
          <p class="empty-state__title">No spend logged this cycle</p>
          <p class="empty-state__sub">Log spends to track utilisation, caps and missed rewards.</p>
          <button type="button" class="btn btn--primary" onClick={onOpenLogNew}>
            Log your first spend
          </button>
        </div>
      )}

      {/* Credit limit utilisation */}
      {insights.utilisationGroups.some((g) => g.limitPaise > 0) && (
        <section class="insights-section">
          <h2 class="section-heading">Limit utilisation</h2>
          <div class="limits-list">
            {insights.utilisationGroups
              .filter((g) => g.limitPaise > 0)
              .map((g) => {
                const pct = Math.min(100, Math.round(g.utilisation * 100));
                const barColor =
                  g.warningLevel === 'strong'
                    ? '#F43F5E'
                    : g.warningLevel === 'soft'
                      ? '#F59E0B'
                      : '#3DF2A6';
                return (
                  <div key={g.groupKey} class="cap-meter">
                    <div class="cap-meter__head">
                      <span>{g.label}</span>
                      <span class={`tabular ${maskedClass}`}>
                        {formatDisplayPaise(g.outstandingPaise)} of {formatDisplayPaise(g.limitPaise)} ({pct}%)
                      </span>
                    </div>
                    <div
                      class="cap-meter__bar"
                      role="img"
                      aria-label={`${g.label} utilisation ${pct} percent`}
                    >
                      <div
                        class="cap-meter__fill"
                        style={{ transform: `scaleX(${pct / 100})`, background: barColor }}
                      />
                    </div>
                    {g.warningMessage && (
                      <p class={`util-warning util-warning--${g.warningLevel}`}>{g.warningMessage}</p>
                    )}
                  </div>
                );
              })}
          </div>
        </section>
      )}

      {/* Spend per card */}
      <section class="insights-section">
        <h2 class="section-heading">Spend per card (this cycle)</h2>
        {insights.perCard.length === 0 ? (
          <p class="settings-note">Add cards to see per-card insights.</p>
        ) : (
          <div class="limits-list">
            {insights.perCard.map((row) => {
              const pct = Math.round((row.cycleSpendPaise / maxCardSpend) * 100);
              return (
                <button
                  key={row.card.id}
                  type="button"
                  class="cap-meter cap-meter--btn"
                  onClick={() => onOpenCard(row.card.id)}
                >
                  <div class="cap-meter__head">
                    <span>
                      {row.card.nickname}
                      {row.card.last4 ? ` (${maskLast4(row.card.last4)})` : ''}
                    </span>
                    <span class={`tabular ${maskedClass}`}>{formatDisplayPaise(row.cycleSpendPaise)}</span>
                  </div>
                  <div
                    class="cap-meter__bar"
                    role="img"
                    aria-label={`${row.card.nickname} spend ${formatDisplayPaise(row.cycleSpendPaise)}`}
                  >
                    <div
                      class="cap-meter__fill"
                      style={{ transform: `scaleX(${pct / 100})`, background: getCardAccent(row.card) }}
                    />
                  </div>
                  {row.feeWaiverText && <span class="fee-waiver-line">{row.feeWaiverText}</span>}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Category breakdown */}
      {insights.byCategory.length > 0 && (
        <section class="insights-section">
          <h2 class="section-heading">Category breakdown</h2>
          <div class="limits-list">
            {insights.byCategory.map((item) => {
              const pct = Math.round((item.spendPaise / maxCatSpend) * 100);
              return (
                <div key={item.category.id} class="cap-meter">
                  <div class="cap-meter__head">
                    <span>{item.category.label}</span>
                    <span class={`tabular ${maskedClass}`}>{formatDisplayPaise(item.spendPaise)}</span>
                  </div>
                  <div
                    class="cap-meter__bar"
                    role="img"
                    aria-label={`${item.category.label} spend ${formatDisplayPaise(item.spendPaise)}`}
                  >
                    <div
                      class="cap-meter__fill"
                      style={{ transform: `scaleX(${pct / 100})`, background: 'var(--signal)' }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Rewards earned vs missed (last 4 cycles) */}
      <section class="insights-section">
        <h2 class="section-heading">Rewards vs missed (this cycle &amp; last 3)</h2>
        <div
          class="cycle-bars-card"
          role="img"
          aria-label={`Rewards summary: ${insights.recentCycles.map((b) => `${b.label} earned ${formatDisplayPaise(b.rewardEarnedPaise)} missed ${formatDisplayPaise(b.rewardMissedPaise)}`).join(', ')}`}
        >
          {insights.recentCycles.map((bucket) => (
            <div key={bucket.cycleKey} class="cycle-bucket-row">
              <span class="cycle-bucket-row__label">{bucket.label}</span>
              <div class="cycle-bucket-row__bars">
                <div
                  class="cycle-bar cycle-bar--earned"
                  style={{
                    transform: `scaleX(${Math.max(0.02, bucket.rewardEarnedPaise / maxCycleBar)})`,
                  }}
                />
                <div
                  class="cycle-bar cycle-bar--missed"
                  style={{
                    transform: `scaleX(${Math.max(0.02, bucket.rewardMissedPaise / maxCycleBar)})`,
                  }}
                />
              </div>
              <span class={`cycle-bucket-row__nums tabular ${maskedClass}`}>
                +{formatDisplayPaise(bucket.rewardEarnedPaise)}
                {bucket.rewardMissedPaise > 0 ? ` / -${formatDisplayPaise(bucket.rewardMissedPaise)}` : ''}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Expense History: Day / Week / Month / Year / Card (active + archived cycles) */}
      <section class="insights-section">
        <div class="onboarding-step2-head" style={{ gap: '8px', flexWrap: 'wrap' }}>
          <h2 class="section-heading" style={{ margin: 0 }}>Expense history</h2>
          <span class={`field-helper tabular ${maskedClass}`} style={{ margin: 0 }}>
            Total: {formatDisplayPaise(breakdowns.totalLifetimeSpendPaise)}
          </span>
        </div>

        <div
          class="segmented"
          role="tablist"
          aria-label="Expense history period"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', width: '100%' }}
        >
          {(['day', 'week', 'month', 'year', 'card'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={periodTab === tab}
              class={`segmented__btn ${periodTab === tab ? 'is-active' : ''}`}
              onClick={() => setPeriodTab(tab)}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        {activePeriodRows.length === 0 ? (
          <p class="field-helper" style={{ margin: 0 }}>
            No expenses recorded yet.
          </p>
        ) : (
          <div class="limits-list">
            {activePeriodRows.map((row) => (
              <div key={row.key} class="cap-meter">
                <div class="cap-meter__head">
                  <span>{row.label}</span>
                  <span class={`tabular ${maskedClass}`}>{formatDisplayPaise(row.spendPaise)}</span>
                </div>
                <div class="cap-meter__track">
                  <div
                    class="cap-meter__fill"
                    style={{
                      transform: `scaleX(${Math.min(1, Math.max(0.02, row.spendPaise / maxPeriodSpend))})`,
                      background: 'var(--signal)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {(onArchiveEndedCycles || onToggleAutoArchive) && (
          <div class="security-card" style={{ gap: '8px' }}>
            <div class="onboarding-step2-head" style={{ gap: '8px', flexWrap: 'wrap' }}>
              <span class="field-helper" style={{ margin: 0 }}>
                <strong>Cycle archive</strong>
                {cycleArchives.length > 0
                  ? ` · ${cycleArchives.length} ${cycleArchives.length === 1 ? 'cycle' : 'cycles'} (${breakdowns.totalArchivedTxCount} logs rolled up)`
                  : ' · Clears old cycle logs, keeps day totals'}
              </span>
              {endedCount > 0 && onArchiveEndedCycles && (
                <button
                  type="button"
                  class="btn btn--surface btn--compact"
                  onClick={() => setConfirmArchive(true)}
                >
                  Archive {endedCount} ended {endedCount === 1 ? 'log' : 'logs'}
                </button>
              )}
            </div>
            {onToggleAutoArchive && (
              <label class="sync-check-row" style={{ gap: '8px' }}>
                <input
                  type="checkbox"
                  checked={autoArchiveEndedCycles}
                  onChange={(e) => onToggleAutoArchive(e.currentTarget.checked)}
                />
                <span class="field-helper" style={{ margin: 0 }}>
                  Auto-archive &amp; clear logs after each billing cycle ends
                </span>
              </label>
            )}
          </div>
        )}

        <ConfirmModal
          open={confirmArchive}
          title="Archive ended billing cycles?"
          message={`Move ${endedCount} ${endedCount === 1 ? 'transaction' : 'transactions'} from finished cycles into compact daily/cycle totals and clear those rows from the active log history? Your Day, Week, Month, Year and Card totals stay completely intact.`}
          confirmLabel="Archive & clear"
          cancelLabel="Cancel"
          onConfirm={() => {
            setConfirmArchive(false);
            onArchiveEndedCycles?.();
          }}
          onCancel={() => setConfirmArchive(false)}
        />
      </section>

      {/* Due dates sorted chronologically */}
      {insights.dueListSorted.length > 0 && (
        <section class="insights-section">
          <h2 class="section-heading">Upcoming due dates</h2>
          <div class="list-group">
            {insights.dueListSorted.map((row) => (
              <button
                key={row.card.id}
                type="button"
                class="list-row"
                onClick={() => onOpenCard(row.card.id)}
              >
                <div class="my-word-row">
                  <span class="list-row__label">
                    {row.card.nickname}
                    {row.card.last4 ? ` · ${maskLast4(row.card.last4)}` : ''}
                  </span>
                  <span class="my-word-row__cat">
                    Due {row.nextDueDate ? formatShortDate(row.nextDueDate) : '—'}
                    {row.daysUntilDue !== undefined ? ` (${row.daysUntilDue}d)` : ''}
                  </span>
                </div>
                <span class={`tabular ${maskedClass}`} style={{ fontWeight: 700 }}>
                  {formatDisplayPaise(row.outstandingPaise)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
