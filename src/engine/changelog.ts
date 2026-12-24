import type { UserCard } from './types';

export interface ChangelogEntry {
  date: string;
  title: string;
  details: string;
  cardIds: string[];
}

export function hasUnseenChangelog(
  entries: ChangelogEntry[],
  lastSeenDate?: string
): boolean {
  if (!entries || entries.length === 0) return false;
  const newest = entries.reduce((max, e) => (e.date > max ? e.date : max), '');
  if (!newest) return false;
  if (!lastSeenDate) return true;
  return newest > lastSeenDate;
}

export function getNewestChangelogDate(entries: ChangelogEntry[]): string | undefined {
  if (!entries || entries.length === 0) return undefined;
  return entries.reduce((max, e) => (e.date > max ? e.date : max), '');
}

export function getAffectedUserCards(
  entry: ChangelogEntry,
  userCards: UserCard[]
): UserCard[] {
  if (!entry.cardIds || entry.cardIds.length === 0) return [];
  const targets = new Set(entry.cardIds);
  return userCards.filter(
    (c) => !c.archivedAt && (targets.has(c.catalogId ?? '') || targets.has(c.id))
  );
}

export function isDateStale(
  verifiedDate: string | undefined,
  staleAfterDays: number,
  nowMs: number = Date.now()
): boolean {
  if (!verifiedDate) return false;
  const verifiedMs = Date.parse(verifiedDate);
  if (Number.isNaN(verifiedMs)) return false;
  const ageDays = (nowMs - verifiedMs) / (1000 * 60 * 60 * 24);
  return ageDays > staleAfterDays;
}
