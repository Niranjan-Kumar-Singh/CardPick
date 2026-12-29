import { getStatementCycleForDate } from './cycles';
import { formatDisplayPaise, formatDisplayRupees, formatRate } from './format';
import { rankCards } from './rank';
import type { CapDef, CardsData, UserCard } from './types';

export interface CapNudge {
  capId: string;
  text: string;
  ratio: number;
  daysLeft: number;
}

export interface HomeTip {
  key: string;
  text: string;
  categoryId: string;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function daysUntilCycleReset(todayYmd: string, resetDay: number): number {
  const cycle = getStatementCycleForDate(todayYmd, resetDay);
  const endMs = Date.parse(`${cycle.cycleEnd}T00:00:00Z`);
  const todayMs = Date.parse(`${todayYmd}T00:00:00Z`);
  if (Number.isNaN(endMs) || Number.isNaN(todayMs)) return 30;
  return Math.max(0, Math.round((endMs - todayMs) / 86_400_000));
}

/** Return at most 2 nudges for caps > 50% used OR < 5 days from reset.
 * When `cardsWithStatementDate` is provided, cards without a statement date are skipped.
 */
export function computeCapNudges(input: {
  caps: CapDef[];
  data: CardsData;
  enabledCardIds: Set<string>;
  activeCapUsage: Record<string, number>;
  resetDaysMap: Record<string, number>;
  todayYmd: string;
  cardsWithStatementDate?: Set<string>;
}): CapNudge[] {
  const nudges: CapNudge[] = [];

  for (const cap of input.caps) {
    if (!input.enabledCardIds.has(cap.card)) continue;
    if (input.cardsWithStatementDate && !input.cardsWithStatementDate.has(cap.card)) {
      continue;
    }
    if (!cap.limit_spend || cap.limit_spend <= 0) continue;
    const card = input.data.cards.find((c) => c.id === cap.card);
    if (!card) continue;

    const used = Math.max(0, input.activeCapUsage[cap.id] ?? 0);
    const ratio = used / cap.limit_spend;
    const resetDay = input.resetDaysMap[cap.card] ?? 1;
    const daysLeft = daysUntilCycleReset(input.todayYmd, resetDay);

    if (ratio <= 0.5 && daysLeft >= 5) continue;

    const left = Math.max(0, Math.round(cap.limit_spend - used));
    // Find best reward rate linked to this cap_group for readable copy
    const matchingCat = input.data.categories.find(
      (cat) => cat.rates[cap.card]?.cap_group === cap.id
    );
    const rate = matchingCat?.rates[cap.card]?.rate;
    const catLabel = cap.label.toLowerCase();
    const labelHasRate = /\bat\s+\d+(?:\.\d+)?%/.test(catLabel);
    const rateText =
      !labelHasRate && typeof rate === 'number' && rate > 0 ? ` at ${formatRate(rate)}` : '';

    const text =
      left === 0
        ? `${card.short} ${catLabel} cap reached this cycle.`
        : daysLeft < 5
          ? `${formatDisplayRupees(left)} left${rateText} on ${catLabel} with ${card.short} (${daysLeft}d left).`
          : `${formatDisplayRupees(left)} left${rateText} on ${catLabel} with ${card.short} this cycle.`;

    nudges.push({ capId: cap.id, text, ratio, daysLeft });
  }

  return nudges
    .sort((a, b) => b.ratio - a.ratio || a.daysLeft - b.daysLeft)
    .slice(0, 2);
}

/** Return the first active card with a tracked cap that has no statement date set. */
export function getCapCardMissingStatementDate(
  caps: CapDef[],
  enabledCardIds: Set<string>,
  userCards: UserCard[]
): UserCard | null {
  const active = userCards.filter((c) => !c.archivedAt && enabledCardIds.has(c.id));
  const cappedIds = new Set(caps.map((cap) => cap.card));
  return active.find((c) => cappedIds.has(c.id) && !c.billingDay) ?? null;
}

/** Compute whether a sync-enabled user currently has unsynced local changes. */
export function hasUnsyncedSyncChanges(input: {
  syncEnabled: boolean;
  hasUnsyncedFlag?: boolean;
  lastSyncedAt?: number;
  cards: UserCard[];
  transactions: Array<{ updatedAt: number }>;
  capAdjustments: Array<{ updatedAt: number }>;
}): boolean {
  if (!input.syncEnabled) return false;
  if (input.hasUnsyncedFlag) return true;
  if (!input.lastSyncedAt) {
    return input.cards.length > 0 || input.transactions.length > 0 || input.capAdjustments.length > 0;
  }
  const latest = Math.max(
    0,
    ...input.cards.map((c) => c.updatedAt || 0),
    ...input.transactions.map((t) => t.updatedAt || 0),
    ...input.capAdjustments.map((a) => a.updatedAt || 0)
  );
  return latest > input.lastSyncedAt;
}

/** Pick one rotating tip from the user's own cards & categories, avoiding tips dismissed within 7 days. */
export function pickRotatingTip(input: {
  data: CardsData;
  enabledCards: Record<string, boolean>;
  activeCapUsage: Record<string, number>;
  dismissedTipKeys?: Record<string, number>;
  nowMs?: number;
}): HomeTip | null {
  const nowMs = input.nowMs ?? Date.now();
  const enabledSet = new Set(
    input.data.cards.filter((c) => input.enabledCards[c.id] !== false).map((c) => c.id)
  );
  if (enabledSet.size === 0) return null;

  const candidates: HomeTip[] = [];
  for (const cat of input.data.categories) {
    if (cat.avoid) continue;
    const res = rankCards({
      data: input.data,
      categoryId: cat.id,
      channel: cat.id === 'local_shops' ? 'upi' : 'online',
      usedByCapGroup: input.activeCapUsage,
      enabledCardIds: enabledSet,
    });
    if (!res.winner || res.winner.rate <= 0) continue;
    const key = `${cat.id}:${res.winner.card.id}`;
    const dismissedAt = input.dismissedTipKeys?.[key];
    if (dismissedAt && nowMs - dismissedAt < SEVEN_DAYS_MS) continue;
    candidates.push({
      key,
      categoryId: cat.id,
      text: `${cat.label}? Use ${res.winner.card.short} for ${formatRate(res.winner.rate)}.`,
    });
  }

  if (candidates.length === 0) return null;
  const dayBucket = Math.floor(nowMs / 86_400_000);
  return candidates[dayBucket % candidates.length];
}

export function getFeeWaiverProgress(card: UserCard, annualSpendPaise: number): {
  pct: number;
  label: string;
} | null {
  if (!card.feeWaiverSpend || card.feeWaiverSpend <= 0) return null;
  const pct = Math.min(100, Math.round((annualSpendPaise / card.feeWaiverSpend) * 100));
  const label =
    annualSpendPaise >= card.feeWaiverSpend
      ? 'Fee waived'
      : `${formatDisplayPaise(annualSpendPaise)} of ${formatDisplayPaise(card.feeWaiverSpend)} toward fee waiver`;
  return { pct, label };
}
