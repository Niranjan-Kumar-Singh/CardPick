import type { CardPickBackupPayload } from './backup';
import type {
  CapAdjustmentEntry,
  Channel,
  PreSyncSnapshot,
  SyncTombstone,
  Transaction,
  UserCard,
} from './types';
import {
  sanitizeCapAdjustment,
  sanitizeChannelMap,
  sanitizeCustomAliases,
  sanitizeSavedDestinationList,
  sanitizeStringArray,
  sanitizeTransaction,
  sanitizeUserCard,
} from './validate';
import type { SavedDestination } from '../state/storage';

export interface MergeResult {
  merged: CardPickBackupPayload;
  changed: boolean;
}

export const PRE_SYNC_SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000;

export function makePreSyncSnapshot(
  cards: UserCard[],
  transactions: Transaction[],
  capAdjustments: CapAdjustmentEntry[],
  tombstones: SyncTombstone[],
  nowMs: number = Date.now()
): PreSyncSnapshot {
  return {
    createdAt: nowMs,
    cards: cards.map((c) => ({ ...c })),
    transactions: transactions.map((t) => ({ ...t })),
    capAdjustments: capAdjustments.map((a) => ({ ...a })),
    tombstones: tombstones.map((tb) => ({ ...tb })),
  };
}

function mergeRecordsByUpdatedAt<T>(
  idKey: (item: T) => string,
  updatedKey: (item: T) => number,
  entityType: SyncTombstone['type'],
  localItems: unknown[],
  remoteItems: unknown[],
  sanitize: (raw: unknown) => T | null,
  tombstoneMap: Map<string, SyncTombstone>
): { items: T[]; survivingTombstones: SyncTombstone[] } {
  const byId = new Map<string, T>();

  const consider = (raw: unknown) => {
    const clean = sanitize(raw);
    if (!clean) return;
    const id = idKey(clean);
    const updated = updatedKey(clean);
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, clean);
      return;
    }
    const prevUpdated = updatedKey(prev);
    if (updated > prevUpdated) {
      byId.set(id, clean);
    } else if (updated === prevUpdated) {
      // Deterministic tiebreaker for strict merge idempotence
      const curJson = JSON.stringify(clean);
      const prevJson = JSON.stringify(prev);
      if (curJson > prevJson) {
        byId.set(id, clean);
      }
    }
  };

  for (const r of localItems) consider(r);
  for (const r of remoteItems) consider(r);

  const items: T[] = [];
  const survivingTombstones: SyncTombstone[] = [];

  for (const [id, rec] of byId.entries()) {
    const tb = tombstoneMap.get(`${entityType}:${id}`);
    if (tb && tb.deletedAt >= updatedKey(rec)) {
      // Tombstone beats older or equal-timestamp edits
      survivingTombstones.push(tb);
      continue;
    }
    items.push(rec);
  }

  // Keep tombstones for records absent from both active sets
  for (const tb of tombstoneMap.values()) {
    if (tb.type !== entityType) continue;
    if (!byId.has(tb.id)) {
      survivingTombstones.push(tb);
    }
  }

  items.sort((a, b) => idKey(a).localeCompare(idKey(b)));
  return { items, survivingTombstones };
}

function mergeDestinationLists(
  a: SavedDestination[],
  b: SavedDestination[],
  maxLen?: number
): SavedDestination[] {
  const seen = new Set<string>();
  const merged: SavedDestination[] = [];
  for (const item of [...a, ...b]) {
    const k = `${item.categoryId}:${item.merchantName ?? ''}:${item.label.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(item);
    if (maxLen !== undefined && merged.length >= maxLen) break;
  }
  return merged;
}

/**
 * Deterministic CRDT-style LWW merge by record id with tombstones:
 * - Newest `updatedAt` wins per record.
 * - Tombstone `{ id, type, deletedAt }` beats edits with `updatedAt <= deletedAt`.
 * - Edit with `updatedAt > deletedAt` resurrects over an older tombstone.
 * - Strict idempotence: merging twice produces identical cards, transactions, caps & tombstones.
 */
export function mergeSyncPayloads(
  local: CardPickBackupPayload,
  remote: CardPickBackupPayload
): MergeResult {
  const tombMap = new Map<string, SyncTombstone>();
  const addTombstone = (tb: SyncTombstone) => {
    if (!tb.id || !Number.isFinite(tb.deletedAt)) return;
    const k = `${tb.type}:${tb.id}`;
    const prev = tombMap.get(k);
    if (!prev || tb.deletedAt > prev.deletedAt) {
      tombMap.set(k, { ...tb });
    }
  };

  for (const tb of local.tombstones ?? []) addTombstone(tb);
  for (const tb of remote.tombstones ?? []) addTombstone(tb);

  const cardsMerged = mergeRecordsByUpdatedAt<UserCard>(
    (c) => c.id,
    (c) => c.updatedAt || c.createdAt || 0,
    'card',
    local.cards ?? [],
    remote.cards ?? [],
    (r) => sanitizeUserCard(r),
    tombMap
  );

  const txMerged = mergeRecordsByUpdatedAt<Transaction>(
    (t) => t.id,
    (t) => t.updatedAt || t.createdAt || 0,
    'transaction',
    local.transactions ?? [],
    remote.transactions ?? [],
    (r) => sanitizeTransaction(r),
    tombMap
  );

  const adjMerged = mergeRecordsByUpdatedAt<CapAdjustmentEntry>(
    (a) => a.capId,
    (a) => a.updatedAt || 0,
    'capAdjustment',
    local.capAdjustments ?? [],
    remote.capAdjustments ?? [],
    (r) => sanitizeCapAdjustment(r),
    tombMap
  );

  const allTombstones = [
    ...cardsMerged.survivingTombstones,
    ...txMerged.survivingTombstones,
    ...adjMerged.survivingTombstones,
  ].sort((a, b) => `${a.type}:${a.id}`.localeCompare(`${b.type}:${b.id}`));

  const localSettings = local.settings ?? {};
  const remoteSettings = remote.settings ?? {};
  const localPins = sanitizeSavedDestinationList(localSettings.pins);
  const remotePins = sanitizeSavedDestinationList(remoteSettings.pins);
  const localRecents = sanitizeSavedDestinationList(localSettings.recents, 8);
  const remoteRecents = sanitizeSavedDestinationList(remoteSettings.recents, 8);

  const mergedAliases = {
    ...sanitizeCustomAliases(remoteSettings.customAliases),
    ...sanitizeCustomAliases(localSettings.customAliases),
  };

  const mergedChannels: Record<string, Channel> = {
    ...sanitizeChannelMap(remoteSettings.channelByMerchant),
    ...sanitizeChannelMap(localSettings.channelByMerchant),
  };

  const unmatchedSet = new Set<string>([
    ...sanitizeStringArray(localSettings.unmatchedSearches, 50),
    ...sanitizeStringArray(remoteSettings.unmatchedSearches, 50),
  ]);

  const maxTimestamp = Math.max(
    local.updatedAt ?? 0,
    remote.updatedAt ?? 0,
    ...cardsMerged.items.map((c) => c.updatedAt),
    ...txMerged.items.map((t) => t.updatedAt),
    ...adjMerged.items.map((a) => a.updatedAt),
    ...allTombstones.map((tb) => tb.deletedAt)
  );

  const merged: CardPickBackupPayload = {
    schema_version: 2,
    exportedAt: maxTimestamp || Date.now(),
    updatedAt: maxTimestamp || Date.now(),
    deviceId: local.deviceId ?? remote.deviceId,
    cards: cardsMerged.items,
    transactions: txMerged.items,
    capAdjustments: adjMerged.items,
    tombstones: allTombstones,
    settings: {
      theme: localSettings.theme ?? remoteSettings.theme ?? 'system',
      pins: mergeDestinationLists(localPins, remotePins),
      recents: mergeDestinationLists(localRecents, remoteRecents, 8),
      customAliases: mergedAliases,
      unmatchedSearches: [...unmatchedSet].slice(0, 50),
      channelByMerchant: mergedChannels,
      privacyMode: localSettings.privacyMode ?? remoteSettings.privacyMode ?? false,
      onboardingDone: true,
    },
  };

  // Detect whether merged state actually differs from local
  const normalizeForEq = (p: CardPickBackupPayload) =>
    JSON.stringify({
      cards: [...(p.cards ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
      transactions: [...(p.transactions ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
      capAdjustments: [...(p.capAdjustments ?? [])].sort((a, b) => a.capId.localeCompare(b.capId)),
      tombstones: [...(p.tombstones ?? [])].sort((a, b) =>
        `${a.type}:${a.id}`.localeCompare(`${b.type}:${b.id}`)
      ),
      pins: p.settings?.pins ?? [],
      aliases: p.settings?.customAliases ?? {},
    });

  const changed = normalizeForEq(merged) !== normalizeForEq(local);
  return { merged, changed };
}
