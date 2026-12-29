import { addDaysYmd, getStatementCycleForDate, parseYmd } from './cycles';
import type { CycleArchiveSummary, Transaction, UserCard } from './types';

function normalizeMerchantForSig(merchant: string): string {
  return merchant
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 40);
}

/**
 * Extract 24-hour HH:mm IST time from an SMS body or epoch timestamp.
 * Never returns raw message text.
 */
export function extractTimeHmFromSms(rawBody: string, dateMs?: number): string | undefined {
  const text = rawBody ?? '';

  // 12-hour format: e.g. "02:35 PM", "2:05pm"
  const m12 = text.match(/\b(0?[1-9]|1[0-2]):([0-5]\d)(?::[0-5]\d)?\s*(am|pm)\b/i);
  if (m12) {
    let h = Number(m12[1]);
    const min = m12[2];
    const isPm = m12[3].toLowerCase() === 'pm';
    if (isPm && h !== 12) h += 12;
    if (!isPm && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${min}`;
  }

  // 24-hour format: e.g. "14:35", "at 09:12:45"
  const m24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\b/);
  if (m24) {
    return `${String(Number(m24[1])).padStart(2, '0')}:${m24[2]}`;
  }

  // Fallback to Android / XML SMS timestamp in IST (+05:30)
  if (typeof dateMs === 'number' && Number.isFinite(dateMs) && dateMs > 0) {
    const ist = new Date(dateMs + 5.5 * 3600 * 1000);
    return `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`;
  }

  return undefined;
}

/**
 * Privacy-safe exact fingerprint for SMS-imported transactions.
 * Distinguishes two genuine payments of the same amount at the same shop on the same day
 * whenever they occur at different times (HH:mm).
 */
export function buildSmsFingerprint(input: {
  cardId: string;
  type: Transaction['type'];
  amountPaise: number;
  dateYmd: string;
  txTime?: string;
  merchant: string;
}): string {
  const m = normalizeMerchantForSig(input.merchant);
  const t = input.txTime && /^\d{2}:\d{2}$/.test(input.txTime) ? input.txTime : 'notime';
  return `${input.cardId}|${input.type}|${Math.round(input.amountPaise)}|${input.dateYmd}|${t}|${m}`;
}

export function isSmsTransaction(tx: Transaction): boolean {
  return tx.source === 'sms' || tx.note === 'Imported from SMS';
}

export interface PossibleSmsDuplicatePair {
  pairKey: string;
  keep: Transaction;
  suspect: Transaction;
  reason: 'missing_time' | 'different_time';
}

export interface SmsDedupeResult {
  cleaned: Transaction[];
  removedExact: Transaction[];
  possibleDuplicates: PossibleSmsDuplicatePair[];
}

function makeLooseSmsKey(tx: Transaction): string {
  return `${tx.cardId}|${tx.type}|${tx.amount}|${tx.date}|${normalizeMerchantForSig(tx.merchant)}`;
}

/**
 * Automatically remove EXACT duplicate SMS imports ONLY (never manual/AI logs):
 * - Same exact smsFingerprint AND has a real HH:mm timestamp (or exact same stored smsFingerprint)
 * - Same amount + same shop + same card + same day with DIFFERENT or MISSING times
 *   are NEVER auto-deleted; they are returned in `possibleDuplicates` for user confirmation!
 */
export function deduplicateSmsTransactions(
  transactions: Transaction[],
  dismissedPairKeys: string[] = []
): SmsDedupeResult {
  const dismissed = new Set(dismissedPairKeys);
  const sorted = [...transactions].sort((a, b) => a.createdAt - b.createdAt);

  const exactSeen = new Set<string>();
  const kept: Transaction[] = [];
  const removedExact: Transaction[] = [];

  for (const tx of sorted) {
    if (!isSmsTransaction(tx)) {
      kept.push(tx);
      continue;
    }

    const hasExactTime = Boolean(tx.txTime && /^\d{2}:\d{2}$/.test(tx.txTime));
    const fp =
      tx.smsFingerprint ??
      buildSmsFingerprint({
        cardId: tx.cardId,
        type: tx.type,
        amountPaise: tx.amount,
        dateYmd: tx.date,
        txTime: tx.txTime,
        merchant: tx.merchant,
      });

    // Strictly auto-remove ONLY when we have a real timestamp match (or identical explicit smsFingerprint
    // from repeated import of the exact same SMS).
    if (hasExactTime && exactSeen.has(fp)) {
      removedExact.push(tx);
      continue;
    }
    if (hasExactTime) {
      exactSeen.add(fp);
    }
    kept.push(tx);
  }

  // Detect possible duplicates (same card/amount/date/merchant, missing or different times)
  const possibleDuplicates: PossibleSmsDuplicatePair[] = [];
  const byLoose = new Map<string, Transaction[]>();
  for (const tx of kept) {
    if (!isSmsTransaction(tx)) continue;
    const key = makeLooseSmsKey(tx);
    const list = byLoose.get(key) ?? [];
    list.push(tx);
    byLoose.set(key, list);
  }

  for (const group of byLoose.values()) {
    if (group.length < 2) continue;
    for (let i = 1; i < group.length; i += 1) {
      const keep = group[0];
      const suspect = group[i];
      const pairKey = [keep.id, suspect.id].sort().join('::');
      if (dismissed.has(pairKey)) continue;
      const bothTimed = Boolean(keep.txTime && suspect.txTime);
      possibleDuplicates.push({
        pairKey,
        keep,
        suspect,
        reason: bothTimed && keep.txTime !== suspect.txTime ? 'different_time' : 'missing_time',
      });
    }
  }

  // Preserve newest-first ordering expectation of the caller by matching original ids order
  const removedIds = new Set(removedExact.map((t) => t.id));
  const cleaned = transactions.filter((t) => !removedIds.has(t.id));

  return { cleaned, removedExact, possibleDuplicates };
}

/**
 * Identify transactions that belong to billing cycles which have already ended as of `todayYmd`.
 */
export function findEndedCycleTransactions(
  userCards: UserCard[],
  transactions: Transaction[],
  todayYmd: string
): Transaction[] {
  const cardMap = new Map(userCards.map((c) => [c.id, c]));
  const currentStartByCard = new Map<string, string>();
  for (const c of userCards) {
    const win = getStatementCycleForDate(todayYmd, c.billingDay ?? 1, c.dueDay);
    currentStartByCard.set(c.id, win.cycleStart);
  }

  return transactions.filter((tx) => {
    const card = cardMap.get(tx.cardId);
    const curStart =
      currentStartByCard.get(tx.cardId) ??
      getStatementCycleForDate(todayYmd, card?.billingDay ?? 1).cycleStart;
    return tx.date < curStart;
  });
}

/**
 * Roll up finished billing cycles into compact CycleArchiveSummary records (preserving day-level
 * totals for day/week/month/year/card analytics) and remove the verbose rows from active logs.
 */
export function archiveEndedCycles(
  userCards: UserCard[],
  transactions: Transaction[],
  existingArchives: CycleArchiveSummary[],
  todayYmd: string,
  nowMs: number = Date.now()
): {
  nextTransactions: Transaction[];
  nextArchives: CycleArchiveSummary[];
  archivedTxCount: number;
  archivedCyclesCount: number;
  removedTransactions: Transaction[];
} {
  const ended = findEndedCycleTransactions(userCards, transactions, todayYmd);
  if (ended.length === 0) {
    return {
      nextTransactions: transactions,
      nextArchives: existingArchives,
      archivedTxCount: 0,
      archivedCyclesCount: 0,
      removedTransactions: [],
    };
  }

  const cardMap = new Map(userCards.map((c) => [c.id, c]));
  const archiveMap = new Map<string, CycleArchiveSummary>();
  for (const a of existingArchives) {
    archiveMap.set(a.id, { ...a, byDay: { ...a.byDay } });
  }

  const touchedCycles = new Set<string>();
  const endedIds = new Set<string>();

  for (const tx of ended) {
    endedIds.add(tx.id);
    const card = cardMap.get(tx.cardId);
    const win = getStatementCycleForDate(tx.date, card?.billingDay ?? 1, card?.dueDay);
    const id = `${tx.cardId}:${win.cycleKey}`;
    touchedCycles.add(id);

    let sum = archiveMap.get(id);
    if (!sum) {
      sum = {
        id,
        cardId: tx.cardId,
        cycleKey: win.cycleKey,
        cycleStart: win.cycleStart,
        cycleEnd: win.cycleEnd,
        totalSpendPaise: 0,
        totalRefundPaise: 0,
        totalPaymentPaise: 0,
        netSpendPaise: 0,
        rewardEarnedPaise: 0,
        rewardMissedPaise: 0,
        txCount: 0,
        byDay: {},
        archivedAt: nowMs,
      };
      archiveMap.set(id, sum);
    }

    if (tx.type === 'spend') {
      sum.totalSpendPaise += tx.amount;
      sum.rewardEarnedPaise += tx.rewardEstimate;
      sum.rewardMissedPaise += Math.max(0, tx.bestReward - tx.rewardEstimate);
      sum.byDay[tx.date] = (sum.byDay[tx.date] ?? 0) + tx.amount;
    } else if (tx.type === 'refund') {
      sum.totalRefundPaise += tx.amount;
    } else {
      sum.totalPaymentPaise += tx.amount;
    }
    sum.netSpendPaise = Math.max(0, sum.totalSpendPaise - sum.totalRefundPaise);
    sum.txCount += 1;
    sum.archivedAt = nowMs;
  }

  const nextArchives = [...archiveMap.values()].sort((a, b) =>
    b.cycleEnd.localeCompare(a.cycleEnd)
  );
  const nextTransactions = transactions.filter((t) => !endedIds.has(t.id));

  return {
    nextTransactions,
    nextArchives,
    archivedTxCount: ended.length,
    archivedCyclesCount: touchedCycles.size,
    removedTransactions: ended,
  };
}

export interface PeriodBucketRow {
  key: string;
  label: string;
  spendPaise: number;
}

export interface CardLifetimeRow {
  cardId: string;
  label: string;
  activeSpendPaise: number;
  archivedSpendPaise: number;
  totalSpendPaise: number;
}

function getWeekStartMonday(ymd: string): string {
  const { year, month, day } = parseYmd(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDaysYmd(ymd, offset);
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortYmd(ymd: string): string {
  const { year, month, day } = parseYmd(ymd);
  void year;
  return `${day} ${MONTH_NAMES[month - 1] ?? ''}`;
}

function formatMonthKey(ym: string): string {
  const [y, m] = ym.split('-');
  return `${MONTH_NAMES[Number(m) - 1] ?? m} ${y}`;
}

/**
 * Combine active transactions AND archived cycle day-level totals so Year / Month / Week / Day / Card
 * expense tracking stays 100% intact even after finished cycles' raw logs are cleared.
 */
export function computePeriodBreakdowns(
  userCards: UserCard[],
  transactions: Transaction[],
  archives: CycleArchiveSummary[]
): {
  byDay: PeriodBucketRow[];
  byWeek: PeriodBucketRow[];
  byMonth: PeriodBucketRow[];
  byYear: PeriodBucketRow[];
  byCard: CardLifetimeRow[];
  totalLifetimeSpendPaise: number;
  totalArchivedSpendPaise: number;
  totalArchivedTxCount: number;
} {
  const dayTotals = new Map<string, number>();
  const cardActive = new Map<string, number>();
  const cardArchived = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.type !== 'spend') continue;
    dayTotals.set(tx.date, (dayTotals.get(tx.date) ?? 0) + tx.amount);
    cardActive.set(tx.cardId, (cardActive.get(tx.cardId) ?? 0) + tx.amount);
  }

  let totalArchivedSpendPaise = 0;
  let totalArchivedTxCount = 0;
  for (const arch of archives) {
    totalArchivedSpendPaise += arch.totalSpendPaise;
    totalArchivedTxCount += arch.txCount;
    cardArchived.set(arch.cardId, (cardArchived.get(arch.cardId) ?? 0) + arch.totalSpendPaise);
    for (const [d, amt] of Object.entries(arch.byDay)) {
      if (amt > 0) {
        dayTotals.set(d, (dayTotals.get(d) ?? 0) + amt);
      }
    }
  }

  const weekTotals = new Map<string, number>();
  const monthTotals = new Map<string, number>();
  const yearTotals = new Map<string, number>();
  let totalLifetimeSpendPaise = 0;

  for (const [date, amt] of dayTotals.entries()) {
    totalLifetimeSpendPaise += amt;
    const wk = getWeekStartMonday(date);
    weekTotals.set(wk, (weekTotals.get(wk) ?? 0) + amt);
    const mo = date.slice(0, 7);
    monthTotals.set(mo, (monthTotals.get(mo) ?? 0) + amt);
    const yr = date.slice(0, 4);
    yearTotals.set(yr, (yearTotals.get(yr) ?? 0) + amt);
  }

  const byDay: PeriodBucketRow[] = [...dayTotals.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 14)
    .map(([key, spendPaise]) => ({ key, label: formatShortYmd(key), spendPaise }));

  const byWeek: PeriodBucketRow[] = [...weekTotals.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 12)
    .map(([wk, spendPaise]) => ({
      key: wk,
      label: `${formatShortYmd(wk)} – ${formatShortYmd(addDaysYmd(wk, 6))}`,
      spendPaise,
    }));

  const byMonth: PeriodBucketRow[] = [...monthTotals.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 12)
    .map(([mo, spendPaise]) => ({ key: mo, label: formatMonthKey(mo), spendPaise }));

  const byYear: PeriodBucketRow[] = [...yearTotals.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([yr, spendPaise]) => ({ key: yr, label: yr, spendPaise }));

  const cardMap = new Map(userCards.map((c) => [c.id, c]));
  const allCardIds = new Set<string>([
    ...userCards.map((c) => c.id),
    ...cardActive.keys(),
    ...cardArchived.keys(),
  ]);
  const byCard: CardLifetimeRow[] = [...allCardIds]
    .map((cardId) => {
      const activeSpendPaise = cardActive.get(cardId) ?? 0;
      const archivedSpendPaise = cardArchived.get(cardId) ?? 0;
      const card = cardMap.get(cardId);
      return {
        cardId,
        label: card?.nickname ?? cardId,
        activeSpendPaise,
        archivedSpendPaise,
        totalSpendPaise: activeSpendPaise + archivedSpendPaise,
      };
    })
    .filter((r) => r.totalSpendPaise > 0)
    .sort((a, b) => b.totalSpendPaise - a.totalSpendPaise);

  return {
    byDay,
    byWeek,
    byMonth,
    byYear,
    byCard,
    totalLifetimeSpendPaise,
    totalArchivedSpendPaise,
    totalArchivedTxCount,
  };
}
