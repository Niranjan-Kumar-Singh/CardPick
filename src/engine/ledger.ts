import {
  addMonths,
  getCardCycleStatus,
  getStatementCycleForDate,
  getTodayYmdIST,
  parseYmd,
} from './cycles';
import { formatDisplayPaise, paiseToRupees, rupeesToPaise } from './format';
import { rankCards } from './rank';
import type {
  CapAdjustmentEntry,
  CapDef,
  CardsData,
  CategoryDef,
  Channel,
  Transaction,
  TransactionType,
  UserCard,
} from './types';

export interface LimitGroupUtilisation {
  groupKey: string;
  label: string;
  cardIds: string[];
  limitPaise: number;
  outstandingPaise: number;
  utilisation: number; // 0..1+
  warningLevel: 'none' | 'soft' | 'strong';
  warningMessage?: string;
}

export interface CycleBucketSummary {
  cycleKey: string;
  label: string;
  spendPaise: number;
  rewardEarnedPaise: number;
  rewardMissedPaise: number;
}

export interface CardInsightsRow {
  card: UserCard;
  cycleSpendPaise: number;
  outstandingPaise: number;
  rewardEarnedPaise: number;
  rewardMissedPaise: number;
  nextDueDate?: string;
  daysUntilDue?: number;
  ytdSpendPaise: number;
  feeWaiverLeftPaise?: number;
  feeWaiverText?: string;
}

export interface InsightsSummary {
  totalCycleSpendPaise: number;
  activeCardsWithSpend: number;
  totalRewardEarnedPaise: number;
  totalRewardMissedPaise: number;
  nextOverallDue?: {
    card: UserCard;
    dueDate: string;
    daysUntilDue: number;
    outstandingPaise: number;
  };
  perCard: CardInsightsRow[];
  byCategory: Array<{ category: CategoryDef; spendPaise: number }>;
  recentCycles: CycleBucketSummary[];
  utilisationGroups: LimitGroupUtilisation[];
  dueSoonAlerts: Array<{ card: UserCard; dueDate: string; daysUntilDue: number; outstandingPaise: number }>;
  dueListSorted: CardInsightsRow[];
}

export function getCardOutstandingPaise(card: UserCard, transactions: Transaction[]): number {
  let bal = card.openingBalance ?? 0;
  for (const tx of transactions) {
    if (tx.cardId !== card.id) continue;
    if (tx.type === 'spend') bal += tx.amount;
    else bal -= tx.amount; // payment or refund
  }
  return bal;
}

/**
 * Compute outstanding balance and credit utilisation grouped by limitGroup.
 * Warnings trigger strictly at >= 30% (soft) and >= 80% (strong).
 */
export function computeLimitGroupUtilisation(
  userCards: UserCard[],
  transactions: Transaction[]
): LimitGroupUtilisation[] {
  const activeCards = userCards.filter((c) => !c.archivedAt);
  const groups = new Map<string, UserCard[]>();

  for (const card of activeCards) {
    const key = card.limitGroup || card.id;
    const list = groups.get(key);
    if (list) list.push(card);
    else groups.set(key, [card]);
  }

  const results: LimitGroupUtilisation[] = [];
  for (const [groupKey, cards] of groups.entries()) {
    const limitPaise = Math.max(...cards.map((c) => c.limit), 0);
    const outstandingPaise = cards.reduce(
      (sum, card) => sum + getCardOutstandingPaise(card, transactions),
      0
    );
    const utilisation = limitPaise > 0 ? Math.max(0, outstandingPaise) / limitPaise : 0;

    let warningLevel: 'none' | 'soft' | 'strong' = 'none';
    let warningMessage: string | undefined;
    if (utilisation >= 0.8) {
      warningLevel = 'strong';
      warningMessage = 'Using this much of your limit can lower your credit score.';
    } else if (utilisation >= 0.3) {
      warningLevel = 'soft';
      warningMessage = 'Using this much of your limit can lower your credit score.';
    }

    results.push({
      groupKey,
      label: cards.map((c) => c.short).join(' + '),
      cardIds: cards.map((c) => c.id),
      limitPaise,
      outstandingPaise,
      utilisation,
      warningLevel,
      warningMessage,
    });
  }

  return results;
}

export function getUtilisationForCard(
  cardId: string,
  userCards: UserCard[],
  transactions: Transaction[]
): LimitGroupUtilisation | undefined {
  return computeLimitGroupUtilisation(userCards, transactions).find((g) =>
    g.cardIds.includes(cardId)
  );
}

/**
 * Derive current-cycle rupee usage per cap group from logged ledger transactions,
 * resetting cleanly on each card's own billingDay, plus any manual override adjustment.
 */
export function deriveLedgerCapUsage(
  caps: CapDef[],
  categories: CategoryDef[],
  userCards: UserCard[],
  transactions: Transaction[],
  capAdjustments: CapAdjustmentEntry[],
  referenceDateYmd: string = getTodayYmdIST(),
  excludeTxId?: string
): Record<string, number> {
  const usageRupees: Record<string, number> = {};
  const cardById = new Map(userCards.map((c) => [c.id, c]));
  const adjByCapId = new Map(capAdjustments.map((a) => [a.capId, a]));

  // Map (cardId:categoryId) -> capGroup
  const capGroupForCardCat = new Map<string, string>();
  for (const cat of categories) {
    for (const [cardId, rule] of Object.entries(cat.rates)) {
      if (rule.cap_group) {
        capGroupForCardCat.set(`${cardId}:${cat.id}`, rule.cap_group);
      }
    }
  }

  for (const cap of caps) {
    const uCard = cardById.get(cap.card);
    const billingDay = uCard?.billingDay ?? 1;
    const cycle = getStatementCycleForDate(referenceDateYmd, billingDay);

    let ledgerPaise = 0;
    for (const tx of transactions) {
      if (excludeTxId && tx.id === excludeTxId) continue;
      if (tx.cardId !== cap.card) continue;
      if (tx.type !== 'spend' && tx.type !== 'refund') continue;
      if (tx.date < cycle.cycleStart || tx.date > cycle.cycleEnd) continue;
      if (tx.date > referenceDateYmd) continue;

      const mappedGroup = capGroupForCardCat.get(`${cap.card}:${tx.categoryId}`);
      if (mappedGroup === cap.id) {
        ledgerPaise += tx.type === 'spend' ? tx.amount : -tx.amount;
      }
    }

    const adj = adjByCapId.get(cap.id);
    const adjPaise = adj && adj.cycleKey === cycle.cycleKey ? adj.usedPaise : 0;
    const totalPaise = Math.max(0, ledgerPaise + adjPaise);
    usageRupees[cap.id] = paiseToRupees(totalPaise);
  }

  return usageRupees;
}

/**
 * Compute rewardEstimate, bestCardId, bestReward, and delta warning at transaction save time.
 */
export function computeTransactionRewardEstimates(input: {
  runtimeData: CardsData;
  enabledCardIds: Set<string>;
  userCards: UserCard[];
  existingTransactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  cardId: string;
  type: TransactionType;
  amountPaise: number;
  dateYmd: string;
  merchant: string;
  categoryId: string;
  channel: Channel;
  excludeTxId?: string;
}): {
  rewardEstimate: number;
  bestCardId: string;
  bestReward: number;
  winnerShort?: string;
  pickedShort?: string;
  missedPaise: number;
} {
  const {
    runtimeData,
    enabledCardIds,
    userCards,
    existingTransactions,
    capAdjustments,
    cardId,
    type,
    amountPaise,
    dateYmd,
    merchant,
    categoryId,
    channel,
    excludeTxId,
  } = input;

  if (type !== 'spend' || amountPaise <= 0) {
    return {
      rewardEstimate: 0,
      bestCardId: cardId,
      bestReward: 0,
      missedPaise: 0,
    };
  }

  const usedAtDate = deriveLedgerCapUsage(
    runtimeData.caps,
    runtimeData.categories,
    userCards,
    existingTransactions,
    capAdjustments,
    dateYmd,
    excludeTxId
  );

  const ranked = rankCards({
    data: runtimeData,
    categoryId,
    channel,
    amount: paiseToRupees(amountPaise),
    usedByCapGroup: usedAtDate,
    enabledCardIds,
    merchantName: merchant || undefined,
  });

  const bestCardId = ranked.winner?.card.id ?? cardId;
  const bestReward = ranked.winner ? rupeesToPaise(ranked.winner.reward) : 0;
  const pickedMatch =
    ranked.ranked.find((r) => r.card.id === cardId) ??
    ranked.zeroCards.find((r) => r.card.id === cardId);
  const rewardEstimate = pickedMatch ? rupeesToPaise(pickedMatch.reward) : 0;
  const missedPaise = bestReward > rewardEstimate ? bestReward - rewardEstimate : 0;
  const pickedCard = userCards.find((c) => c.id === cardId);

  return {
    rewardEstimate,
    bestCardId,
    bestReward,
    winnerShort: ranked.winner?.card.short,
    pickedShort: pickedCard?.short,
    missedPaise,
  };
}

/**
 * Aggregate full Insights data for active cards: current cycle spend, category breakdown,
 * rewards earned & missed (current + last 3 cycles), fee waiver progress, and sorted due dates.
 */
export function computeInsightsSummary(
  userCards: UserCard[],
  transactions: Transaction[],
  categories: CategoryDef[],
  todayYmd: string = getTodayYmdIST()
): InsightsSummary {
  const activeCards = userCards.filter((c) => !c.archivedAt);
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const catTotals = new Map<string, number>();

  const perCard: CardInsightsRow[] = [];
  let totalCycleSpendPaise = 0;
  let activeCardsWithSpend = 0;
  let totalRewardEarnedPaise = 0;
  let totalRewardMissedPaise = 0;

  const { year: curYear, month: curMonth } = parseYmd(todayYmd);
  const trailingYearStart = (() => {
    const start = addMonths(curYear, curMonth, -11);
    return `${String(start.year).padStart(4, '0')}-${String(start.month).padStart(2, '0')}-01`;
  })();

  for (const card of activeCards) {
    const billingDay = card.billingDay ?? 1;
    const status = getCardCycleStatus(todayYmd, billingDay, card.dueDay);

    let cycleSpendPaise = 0;
    let rewardEarnedPaise = 0;
    let rewardMissedPaise = 0;
    let ytdSpendPaise = 0;

    for (const tx of transactions) {
      if (tx.cardId !== card.id) continue;
      if (tx.type === 'spend' && tx.date >= trailingYearStart && tx.date <= todayYmd) {
        ytdSpendPaise += tx.amount;
      }
      if (tx.date >= status.cycleStart && tx.date <= status.cycleEnd) {
        if (tx.type === 'spend') {
          cycleSpendPaise += tx.amount;
          rewardEarnedPaise += tx.rewardEstimate;
          if (tx.bestReward > tx.rewardEstimate) {
            rewardMissedPaise += tx.bestReward - tx.rewardEstimate;
          }
          catTotals.set(tx.categoryId, (catTotals.get(tx.categoryId) ?? 0) + tx.amount);
        } else if (tx.type === 'refund') {
          cycleSpendPaise = Math.max(0, cycleSpendPaise - tx.amount);
        }
      }
    }

    if (cycleSpendPaise > 0) activeCardsWithSpend += 1;
    totalCycleSpendPaise += cycleSpendPaise;
    totalRewardEarnedPaise += rewardEarnedPaise;
    totalRewardMissedPaise += rewardMissedPaise;

    const outstandingPaise = getCardOutstandingPaise(card, transactions);

    let feeWaiverLeftPaise: number | undefined;
    let feeWaiverText: string | undefined;
    if (card.feeWaiverSpend && card.feeWaiverSpend > 0) {
      feeWaiverLeftPaise = Math.max(0, card.feeWaiverSpend - ytdSpendPaise);
      feeWaiverText =
        feeWaiverLeftPaise === 0
          ? 'Fee waived'
          : `${formatDisplayPaise(ytdSpendPaise)} of ${formatDisplayPaise(card.feeWaiverSpend)} toward fee waiver`;
    }

    perCard.push({
      card,
      cycleSpendPaise,
      outstandingPaise,
      rewardEarnedPaise,
      rewardMissedPaise,
      nextDueDate: status.nextDueDate,
      daysUntilDue: status.daysUntilDue,
      ytdSpendPaise,
      feeWaiverLeftPaise,
      feeWaiverText,
    });
  }

  // Last 4 monthly cycle buckets (current + last 3)
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const recentCycles: CycleBucketSummary[] = [];
  for (let offset = 0; offset >= -3; offset--) {
    const m = addMonths(curYear, curMonth, offset);
    const key = `${String(m.year).padStart(4, '0')}-${String(m.month).padStart(2, '0')}`;
    let spendPaise = 0;
    let rewardEarnedPaise = 0;
    let rewardMissedPaise = 0;
    for (const tx of transactions) {
      if (tx.type !== 'spend') continue;
      if (tx.date.startsWith(key)) {
        spendPaise += tx.amount;
        rewardEarnedPaise += tx.rewardEstimate;
        if (tx.bestReward > tx.rewardEstimate) {
          rewardMissedPaise += tx.bestReward - tx.rewardEstimate;
        }
      }
    }
    recentCycles.push({
      cycleKey: key,
      label: offset === 0 ? 'This month' : `${monthNames[m.month - 1]} ${String(m.year).slice(-2)}`,
      spendPaise,
      rewardEarnedPaise,
      rewardMissedPaise,
    });
  }

  const byCategory = [...catTotals.entries()]
    .map(([categoryId, spendPaise]) => {
      const category = catMap.get(categoryId) ?? {
        id: categoryId,
        label: categoryId,
        group: 'Other',
        icon: 'card',
        rates: {},
      };
      return { category, spendPaise };
    })
    .sort((a, b) => b.spendPaise - a.spendPaise);

  const dueListSorted = perCard
    .filter((r) => r.nextDueDate !== undefined)
    .sort((a, b) => (a.nextDueDate ?? '').localeCompare(b.nextDueDate ?? ''));

  const dueSoonAlerts = dueListSorted
    .filter(
      (r) =>
        r.daysUntilDue !== undefined &&
        r.daysUntilDue >= 0 &&
        r.daysUntilDue <= 5 &&
        r.outstandingPaise > 0
    )
    .map((r) => ({
      card: r.card,
      dueDate: r.nextDueDate!,
      daysUntilDue: r.daysUntilDue!,
      outstandingPaise: r.outstandingPaise,
    }));

  const nextOverallRow = dueListSorted[0];
  const nextOverallDue = nextOverallRow?.nextDueDate
    ? {
        card: nextOverallRow.card,
        dueDate: nextOverallRow.nextDueDate,
        daysUntilDue: nextOverallRow.daysUntilDue ?? 0,
        outstandingPaise: nextOverallRow.outstandingPaise,
      }
    : undefined;

  return {
    totalCycleSpendPaise,
    activeCardsWithSpend,
    totalRewardEarnedPaise,
    totalRewardMissedPaise,
    nextOverallDue,
    perCard,
    byCategory,
    recentCycles,
    utilisationGroups: computeLimitGroupUtilisation(activeCards, transactions),
    dueSoonAlerts,
    dueListSorted,
  };
}
