import type { Transaction, UserCard } from './types';

export function shouldShowPersistentStorageWarning(input: {
  storagePersistStatus: 'unknown' | 'granted' | 'denied';
  isStandalone: boolean;
  userCards: UserCard[];
  transactions: Transaction[];
}): boolean {
  if (input.storagePersistStatus !== 'denied') return false;
  if (input.isStandalone) return false;
  const hasDataWorthProtecting =
    input.transactions.length > 0 || input.userCards.some((c) => !c.archivedAt && c.limit > 0);
  return hasDataWorthProtecting;
}

/** Format an integer rupee amount with Indian thousands separators (e.g. 80000 -> "80,000"). */
export function formatLimitInputValue(raw: string | number): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  const n = Number(digits);
  if (!Number.isFinite(n) || n === 0) return '';
  return n.toLocaleString('en-IN');
}

export function parseLimitInputValue(formatted: string): number {
  const digits = String(formatted ?? '').replace(/\D/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/** Suggest typical payment due day (18 days after statement date, wrapping 1-31). */
export function suggestDueDayFromStatement(statementDay: number | undefined): number | undefined {
  if (!statementDay || !Number.isFinite(statementDay) || statementDay < 1 || statementDay > 31) {
    return undefined;
  }
  return ((Math.round(statementDay) - 1 + 18) % 30) + 1;
}

export function validateDay1to31(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 1 || n > 31) {
    return 'Enter a day from 1 to 31';
  }
  return null;
}
