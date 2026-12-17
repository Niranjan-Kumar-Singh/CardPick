import type { CapDef } from './types';

export interface CapUsageEntry {
  used: number;
  cycleKey: string;
}

export type CapUsageMap = Record<string, CapUsageEntry>;
export type CardResetDays = Record<string, number>;

/**
 * Compute a stable billing-cycle key (YYYY-MM) for `date` given a card's
 * monthly `resetDay` (1..28/31). If today's day-of-month is before the
 * effective reset day in this month, the active cycle started last month.
 */
export function getCycleKey(date: Date, resetDay = 1): string {
  const clampedReset = Math.max(1, Math.min(31, Math.floor(resetDay)));
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-indexed
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const effectiveReset = Math.min(clampedReset, daysInMonth);

  if (date.getDate() >= effectiveReset) {
    return `${year}-${String(month + 1).padStart(2, '0')}`;
  }

  const prevMonthDate = new Date(year, month - 1, 1);
  return `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Return a flat map of `{ [capGroupId]: usedAmount }` for the current cycle,
 * automatically treating any stale cycle entries as 0.
 */
export function getActiveCapUsage(
  caps: CapDef[],
  usageMap: CapUsageMap,
  resetDays: CardResetDays,
  now: Date = new Date()
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const cap of caps) {
    const resetDay = resetDays[cap.card] ?? 1;
    const currentKey = getCycleKey(now, resetDay);
    const entry = usageMap[cap.id];
    result[cap.id] = entry && entry.cycleKey === currentKey ? Math.max(0, entry.used) : 0;
  }
  return result;
}

/**
 * Return an updated `CapUsageMap` with stale cycles rolled over to 0.
 */
export function rolloverCaps(
  caps: CapDef[],
  usageMap: CapUsageMap,
  resetDays: CardResetDays,
  now: Date = new Date()
): CapUsageMap {
  const next: CapUsageMap = {};
  for (const cap of caps) {
    const resetDay = resetDays[cap.card] ?? 1;
    const currentKey = getCycleKey(now, resetDay);
    const entry = usageMap[cap.id];
    next[cap.id] = {
      used: entry && entry.cycleKey === currentKey ? Math.max(0, entry.used) : 0,
      cycleKey: currentKey,
    };
  }
  return next;
}
