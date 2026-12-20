import type { RankResult } from './rank';
import type { UserCard } from './types';

export interface CycleWindow {
  cycleStart: string; // YYYY-MM-DD inclusive
  cycleEnd: string; // YYYY-MM-DD inclusive (statement date)
  statementDate: string; // YYYY-MM-DD
  dueDate?: string; // YYYY-MM-DD (for this statement)
  cycleKey: string; // YYYY-MM of statementDate
}

export interface CardCycleStatus {
  cycleStart: string;
  cycleEnd: string;
  cycleKey: string;
  statementDate: string;
  daysUntilStatement: number;
  nextDueDate?: string;
  daysUntilDue?: number;
}

const MS_PER_DAY = 86400000;

/** Current YYYY-MM-DD date string in Asia/Kolkata without UTC/midnight drift. */
export function getTodayYmdIST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function parseYmd(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split('-').map((n) => Number.parseInt(n, 10));
  return {
    year: Number.isFinite(y) ? y : 2026,
    month: Number.isFinite(m) ? Math.max(1, Math.min(12, m)) : 1,
    day: Number.isFinite(d) ? Math.max(1, Math.min(31, d)) : 1,
  };
}

export function formatYmd(year: number, month1to12: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month1to12).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

export function addMonths(year: number, month1to12: number, deltaMonths: number): { year: number; month: number } {
  const idx = year * 12 + (month1to12 - 1) + deltaMonths;
  const nextYear = Math.floor(idx / 12);
  const nextMonth = ((idx % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

export function ymdToDayNumber(ymd: string): number {
  const { year, month, day } = parseYmd(ymd);
  return Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

export function diffDaysYmd(fromYmd: string, toYmd: string): number {
  return ymdToDayNumber(toYmd) - ymdToDayNumber(fromYmd);
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const { year, month, day } = parseYmd(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Format YYYY-MM-DD cleanly as e.g. "15 Jan" or "4 Feb". */
export function formatShortDate(ymd: string): string {
  const { year, month, day } = parseYmd(ymd);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  void year;
  return `${day} ${months[month - 1] ?? ''}`;
}

export function formatOrdinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

/** Clamped statement date in a given year and 1-indexed month (e.g. 31 in Feb -> 28/29). */
export function getStatementDateForMonth(year: number, month1to12: number, billingDay: number): string {
  const clamped = Math.max(1, Math.min(31, Math.floor(billingDay)));
  const effective = Math.min(clamped, daysInMonth(year, month1to12));
  return formatYmd(year, month1to12, effective);
}

/**
 * Compute the first occurrence of `dueDay` strictly after `statementDateYmd`.
 */
export function getDueDateForStatement(statementDateYmd: string, dueDay: number): string {
  const clampedDue = Math.max(1, Math.min(31, Math.floor(dueDay)));
  const { year, month } = parseYmd(statementDateYmd);
  const sameMonthDue = formatYmd(year, month, Math.min(clampedDue, daysInMonth(year, month)));
  if (sameMonthDue > statementDateYmd) {
    return sameMonthDue;
  }
  const next = addMonths(year, month, 1);
  return formatYmd(next.year, next.month, Math.min(clampedDue, daysInMonth(next.year, next.month)));
}

/**
 * Given a spend or reference date YYYY-MM-DD and a card's billingDay (1-31):
 * - Spends up to and including `billingDay` belong to that month's statement.
 * - Spends after `billingDay` belong to the next month's statement.
 * - Cycle runs from (previous statement date + 1 day) through this statement date inclusive.
 */
export function getStatementCycleForDate(
  dateYmd: string,
  billingDay: number,
  dueDay?: number
): CycleWindow {
  const { year, month } = parseYmd(dateYmd);
  const thisMonthStmt = getStatementDateForMonth(year, month, billingDay);

  let stmtYmd: string;
  let prevStmtYmd: string;

  if (dateYmd <= thisMonthStmt) {
    stmtYmd = thisMonthStmt;
    const prev = addMonths(year, month, -1);
    prevStmtYmd = getStatementDateForMonth(prev.year, prev.month, billingDay);
  } else {
    const next = addMonths(year, month, 1);
    stmtYmd = getStatementDateForMonth(next.year, next.month, billingDay);
    prevStmtYmd = thisMonthStmt;
  }

  const cycleStart = addDaysYmd(prevStmtYmd, 1);
  const cycleEnd = stmtYmd;
  const dueDate =
    dueDay !== undefined && dueDay >= 1 && dueDay <= 31
      ? getDueDateForStatement(stmtYmd, dueDay)
      : undefined;

  return {
    cycleStart,
    cycleEnd,
    statementDate: stmtYmd,
    dueDate,
    cycleKey: stmtYmd.slice(0, 7),
  };
}

/** Interest-free days from `spendDateYmd` until the payment due date for that spend's statement. */
export function getInterestFreeDays(spendDateYmd: string, billingDay: number, dueDay: number): number {
  const win = getStatementCycleForDate(spendDateYmd, billingDay, dueDay);
  if (!win.dueDate) return 0;
  return Math.max(0, diffDaysYmd(spendDateYmd, win.dueDate));
}

/** Current cycle status, days until statement, and nearest upcoming due date as of `todayYmd`. */
export function getCardCycleStatus(
  todayYmd: string,
  billingDay: number,
  dueDay?: number
): CardCycleStatus {
  const cur = getStatementCycleForDate(todayYmd, billingDay, dueDay);
  const prevStmtDate = addDaysYmd(cur.cycleStart, -1);

  let nextDueDate: string | undefined;
  let daysUntilDue: number | undefined;
  if (dueDay !== undefined && dueDay >= 1 && dueDay <= 31) {
    const prevDue = getDueDateForStatement(prevStmtDate, dueDay);
    nextDueDate = prevDue >= todayYmd ? prevDue : cur.dueDate;
    daysUntilDue = nextDueDate ? diffDaysYmd(todayYmd, nextDueDate) : undefined;
  }

  return {
    cycleStart: cur.cycleStart,
    cycleEnd: cur.cycleEnd,
    cycleKey: cur.cycleKey,
    statementDate: cur.statementDate,
    daysUntilStatement: diffDaysYmd(todayYmd, cur.statementDate),
    nextDueDate,
    daysUntilDue,
  };
}

/**
 * For spends >= ₹5,000, check if another card within 1% of the best reward rate has a clearly
 * longer interest-free period if purchased after its upcoming statement date.
 * Returns a gentle timing hint; never changes the winning card.
 */
export function computeTimingHint(input: {
  rankResult: RankResult;
  userCards: UserCard[];
  amountRupees?: number;
  todayYmd: string;
}): string | null {
  const { rankResult, userCards, amountRupees, todayYmd } = input;
  if (!amountRupees || amountRupees < 5000 || !rankResult.winner) return null;

  const winner = rankResult.winner;
  const winnerCard = userCards.find((u) => u.id === winner.card.id);
  const winnerDays =
    winnerCard?.billingDay && winnerCard?.dueDay
      ? getInterestFreeDays(todayYmd, winnerCard.billingDay, winnerCard.dueDay)
      : 20;

  let bestHint: { delta: number; message: string } | null = null;

  for (const cand of rankResult.ranked) {
    if (cand.card.id === winner.card.id) continue;
    // Within 1% rate difference (or 1% of spend)
    if (winner.rate - cand.rate > 1.0) continue;

    const uCard = userCards.find((u) => u.id === cand.card.id);
    if (!uCard?.billingDay || !uCard?.dueDay) continue;

    const status = getCardCycleStatus(todayYmd, uCard.billingDay, uCard.dueDay);
    if (status.daysUntilStatement > 12 || status.daysUntilStatement < 0) continue;

    const afterStmtDate = addDaysYmd(status.statementDate, 1);
    const nextStmtCycle = getStatementCycleForDate(afterStmtDate, uCard.billingDay, uCard.dueDay);
    if (!nextStmtCycle.dueDate) continue;

    const daysAfterReset = diffDaysYmd(afterStmtDate, nextStmtCycle.dueDate);
    const gain = daysAfterReset - winnerDays;

    if (gain >= 10 && (!bestHint || gain > bestHint.delta)) {
      const effectiveDay = parseYmd(status.statementDate).day;
      bestHint = {
        delta: gain,
        message: `Buy after the ${formatOrdinal(effectiveDay)} with ${uCard.short} for ${gain} more interest-free days`,
      };
    }
  }

  return bestHint?.message ?? null;
}
