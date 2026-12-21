import type {
  CapAdjustmentEntry,
  PreSyncSnapshot,
  SyncTombstone,
  Transaction,
  UserCard,
} from '../engine/types';
import {
  sanitizeCapAdjustment,
  sanitizeTransaction,
  sanitizeUserCard,
} from '../engine/validate';

export const DB_NAME = 'cardpick-db';
export const DB_SCHEMA_VERSION = 3;

export interface DbMetaRecord {
  key: 'schema' | 'pre_sync_snapshot';
  schema_version?: number;
  migratedAt?: number;
  snapshot?: PreSyncSnapshot;
}

export interface StoredTombstoneRecord extends SyncTombstone {
  key: string; // `${type}:${id}`
}

export interface DbSnapshot {
  schema_version: number;
  cards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  tombstones: SyncTombstone[];
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

let memoryDb: DbSnapshot = {
  schema_version: DB_SCHEMA_VERSION,
  cards: [],
  transactions: [],
  capAdjustments: [],
  tombstones: [],
};
let memoryInitialized = false;
let memoryPreSyncSnapshot: PreSyncSnapshot | null = null;

export function resetMemoryDbForTests(): void {
  memoryDb = {
    schema_version: DB_SCHEMA_VERSION,
    cards: [],
    transactions: [],
    capAdjustments: [],
    tombstones: [],
  };
  memoryInitialized = false;
  memoryPreSyncSnapshot = null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_SCHEMA_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('cards')) {
        const store = db.createObjectStore('cards', { keyPath: 'id' });
        store.createIndex('catalogId', 'catalogId', { unique: false });
        store.createIndex('active', 'active', { unique: false });
      }
      if (!db.objectStoreNames.contains('transactions')) {
        const store = db.createObjectStore('transactions', { keyPath: 'id' });
        store.createIndex('cardId', 'cardId', { unique: false });
        store.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('capAdjustments')) {
        db.createObjectStore('capAdjustments', { keyPath: 'capId' });
      }
      if (!db.objectStoreNames.contains('tombstones')) {
        db.createObjectStore('tombstones', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function sanitizeTombstone(raw: unknown): SyncTombstone | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (r.type !== 'card' && r.type !== 'transaction' && r.type !== 'capAdjustment') return null;
  if (typeof r.deletedAt !== 'number' || !Number.isFinite(r.deletedAt)) return null;
  return { id: r.id.trim(), type: r.type, deletedAt: r.deletedAt };
}

function sanitizeDbSnapshot(raw: {
  cards?: unknown[];
  transactions?: unknown[];
  capAdjustments?: unknown[];
  tombstones?: unknown[];
}): DbSnapshot {
  const cleanCards: UserCard[] = [];
  for (const c of raw.cards ?? []) {
    const valid = sanitizeUserCard(c);
    if (valid) cleanCards.push(valid);
  }
  const cleanTx: Transaction[] = [];
  for (const t of raw.transactions ?? []) {
    const valid = sanitizeTransaction(t);
    if (valid) cleanTx.push(valid);
  }
  const cleanAdj: CapAdjustmentEntry[] = [];
  for (const a of raw.capAdjustments ?? []) {
    const valid = sanitizeCapAdjustment(a);
    if (valid) cleanAdj.push(valid);
  }
  const cleanTombs: SyncTombstone[] = [];
  for (const tb of raw.tombstones ?? []) {
    const valid = sanitizeTombstone(tb);
    if (valid) cleanTombs.push(valid);
  }
  return {
    schema_version: DB_SCHEMA_VERSION,
    cards: cleanCards,
    transactions: cleanTx,
    capAdjustments: cleanAdj,
    tombstones: cleanTombs,
  };
}

export async function isDbInitialized(): Promise<boolean> {
  if (!hasIndexedDb()) return memoryInitialized;
  try {
    const db = await openDb();
    const tx = db.transaction('meta', 'readonly');
    const rec = await reqToPromise<DbMetaRecord | undefined>(tx.objectStore('meta').get('schema'));
    db.close();
    return Boolean(rec && typeof rec.schema_version === 'number' && rec.schema_version >= 2);
  } catch {
    return memoryInitialized;
  }
}

export async function loadDbSnapshot(): Promise<DbSnapshot> {
  if (!hasIndexedDb()) {
    return sanitizeDbSnapshot(memoryDb);
  }

  try {
    const db = await openDb();
    const tx = db.transaction(['cards', 'transactions', 'capAdjustments', 'tombstones'], 'readonly');
    const [cards, transactions, capAdjustments, tombstones] = await Promise.all([
      reqToPromise<unknown[]>(tx.objectStore('cards').getAll()),
      reqToPromise<unknown[]>(tx.objectStore('transactions').getAll()),
      reqToPromise<unknown[]>(tx.objectStore('capAdjustments').getAll()),
      reqToPromise<unknown[]>(tx.objectStore('tombstones').getAll()),
    ]);
    db.close();
    return sanitizeDbSnapshot({
      cards: cards ?? [],
      transactions: transactions ?? [],
      capAdjustments: capAdjustments ?? [],
      tombstones: tombstones ?? [],
    });
  } catch {
    return sanitizeDbSnapshot(memoryDb);
  }
}

export async function saveInitialMigration(
  cards: UserCard[],
  capAdjustments: CapAdjustmentEntry[],
  transactions: Transaction[] = [],
  tombstones: SyncTombstone[] = []
): Promise<void> {
  memoryDb = {
    schema_version: DB_SCHEMA_VERSION,
    cards: [...cards],
    transactions: [...transactions],
    capAdjustments: [...capAdjustments],
    tombstones: [...tombstones],
  };
  memoryInitialized = true;

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(
      ['meta', 'cards', 'transactions', 'capAdjustments', 'tombstones'],
      'readwrite'
    );
    tx.objectStore('meta').put({
      key: 'schema',
      schema_version: DB_SCHEMA_VERSION,
      migratedAt: Date.now(),
    } satisfies DbMetaRecord);
    for (const c of cards) tx.objectStore('cards').put(c);
    for (const t of transactions) tx.objectStore('transactions').put(t);
    for (const a of capAdjustments) tx.objectStore('capAdjustments').put(a);
    for (const tb of tombstones) {
      tx.objectStore('tombstones').put({ ...tb, key: `${tb.type}:${tb.id}` });
    }
    await txDone(tx);
    db.close();
  } catch {
    // Keep memoryDb active if IndexedDB fails
  }
}

export async function replaceAllDbData(snapshot: {
  cards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  tombstones?: SyncTombstone[];
}): Promise<void> {
  const tombs = snapshot.tombstones ?? [];
  memoryDb = {
    schema_version: DB_SCHEMA_VERSION,
    cards: [...snapshot.cards],
    transactions: [...snapshot.transactions],
    capAdjustments: [...snapshot.capAdjustments],
    tombstones: [...tombs],
  };
  memoryInitialized = true;

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(
      ['meta', 'cards', 'transactions', 'capAdjustments', 'tombstones'],
      'readwrite'
    );
    tx.objectStore('meta').put({
      key: 'schema',
      schema_version: DB_SCHEMA_VERSION,
      migratedAt: Date.now(),
    } satisfies DbMetaRecord);
    tx.objectStore('cards').clear();
    tx.objectStore('transactions').clear();
    tx.objectStore('capAdjustments').clear();
    tx.objectStore('tombstones').clear();
    for (const c of snapshot.cards) tx.objectStore('cards').put(c);
    for (const t of snapshot.transactions) tx.objectStore('transactions').put(t);
    for (const a of snapshot.capAdjustments) tx.objectStore('capAdjustments').put(a);
    for (const tb of tombs) {
      tx.objectStore('tombstones').put({ ...tb, key: `${tb.type}:${tb.id}` });
    }
    await txDone(tx);
    db.close();
  } catch {
    // Keep memory fallback
  }
}

function upsertMemoryTombstone(tb: SyncTombstone) {
  const idx = memoryDb.tombstones.findIndex((x) => x.id === tb.id && x.type === tb.type);
  if (idx >= 0) {
    if (tb.deletedAt >= memoryDb.tombstones[idx].deletedAt) {
      memoryDb.tombstones[idx] = tb;
    }
  } else {
    memoryDb.tombstones.push(tb);
  }
}

function removeMemoryTombstone(id: string, type: SyncTombstone['type']) {
  memoryDb.tombstones = memoryDb.tombstones.filter((x) => !(x.id === id && x.type === type));
}

export async function putUserCard(card: UserCard): Promise<void> {
  const idx = memoryDb.cards.findIndex((c) => c.id === card.id);
  if (idx >= 0) memoryDb.cards[idx] = card;
  else memoryDb.cards.push(card);
  removeMemoryTombstone(card.id, 'card');
  memoryInitialized = true;

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(['meta', 'cards', 'tombstones'], 'readwrite');
    tx.objectStore('meta').put({
      key: 'schema',
      schema_version: DB_SCHEMA_VERSION,
      migratedAt: Date.now(),
    } satisfies DbMetaRecord);
    tx.objectStore('cards').put(card);
    tx.objectStore('tombstones').delete(`card:${card.id}`);
    await txDone(tx);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function deleteUserCardPermanent(
  cardId: string,
  deletedAt: number = Date.now()
): Promise<number> {
  const matchingTx = memoryDb.transactions.filter((t) => t.cardId === cardId);
  const deletedTxIds = matchingTx.map((t) => t.id);
  const tombstonesAdded: SyncTombstone[] = [
    { id: cardId, type: 'card', deletedAt },
    ...deletedTxIds.map((id): SyncTombstone => ({ id, type: 'transaction', deletedAt })),
  ];

  memoryDb.cards = memoryDb.cards.filter((c) => c.id !== cardId);
  memoryDb.transactions = memoryDb.transactions.filter((t) => t.cardId !== cardId);
  for (const tb of tombstonesAdded) upsertMemoryTombstone(tb);

  if (!hasIndexedDb()) return deletedTxIds.length;
  try {
    const db = await openDb();
    const tx = db.transaction(['cards', 'transactions', 'tombstones'], 'readwrite');
    tx.objectStore('cards').delete(cardId);
    tx.objectStore('tombstones').put({ id: cardId, type: 'card', deletedAt, key: `card:${cardId}` });
    const txStore = tx.objectStore('transactions');
    const cardIdx = txStore.index('cardId');
    const matchingKeys = await reqToPromise<IDBValidKey[]>(cardIdx.getAllKeys(IDBKeyRange.only(cardId)));
    for (const k of matchingKeys) {
      const idStr = String(k);
      txStore.delete(k);
      tx.objectStore('tombstones').put({
        id: idStr,
        type: 'transaction',
        deletedAt,
        key: `transaction:${idStr}`,
      });
    }
    await txDone(tx);
    db.close();
    return matchingKeys.length;
  } catch {
    return deletedTxIds.length;
  }
}

export async function putTransaction(txItem: Transaction): Promise<void> {
  const idx = memoryDb.transactions.findIndex((t) => t.id === txItem.id);
  if (idx >= 0) memoryDb.transactions[idx] = txItem;
  else memoryDb.transactions.push(txItem);
  removeMemoryTombstone(txItem.id, 'transaction');

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(['transactions', 'tombstones'], 'readwrite');
    tx.objectStore('transactions').put(txItem);
    tx.objectStore('tombstones').delete(`transaction:${txItem.id}`);
    await txDone(tx);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function deleteTransaction(
  txId: string,
  deletedAt: number = Date.now()
): Promise<SyncTombstone> {
  const tb: SyncTombstone = { id: txId, type: 'transaction', deletedAt };
  memoryDb.transactions = memoryDb.transactions.filter((t) => t.id !== txId);
  upsertMemoryTombstone(tb);

  if (!hasIndexedDb()) return tb;
  try {
    const db = await openDb();
    const tx = db.transaction(['transactions', 'tombstones'], 'readwrite');
    tx.objectStore('transactions').delete(txId);
    tx.objectStore('tombstones').put({ ...tb, key: `transaction:${txId}` });
    await txDone(tx);
    db.close();
  } catch {
    // Ignore IDB errors
  }
  return tb;
}

export async function putCapAdjustment(entry: CapAdjustmentEntry): Promise<void> {
  const idx = memoryDb.capAdjustments.findIndex((c) => c.capId === entry.capId);
  if (idx >= 0) memoryDb.capAdjustments[idx] = entry;
  else memoryDb.capAdjustments.push(entry);
  removeMemoryTombstone(entry.capId, 'capAdjustment');

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(['capAdjustments', 'tombstones'], 'readwrite');
    tx.objectStore('capAdjustments').put(entry);
    tx.objectStore('tombstones').delete(`capAdjustment:${entry.capId}`);
    await txDone(tx);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function savePreSyncSnapshot(snapshot: PreSyncSnapshot): Promise<void> {
  memoryPreSyncSnapshot = snapshot;
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key: 'pre_sync_snapshot', snapshot } satisfies DbMetaRecord);
    await txDone(tx);
    db.close();
  } catch {
    // Keep memory copy
  }
}

export async function loadPreSyncSnapshot(nowMs: number = Date.now()): Promise<PreSyncSnapshot | null> {
  const isFresh = (s: PreSyncSnapshot | undefined | null) =>
    Boolean(s && nowMs - s.createdAt <= 24 * 60 * 60 * 1000);

  if (!hasIndexedDb()) {
    return isFresh(memoryPreSyncSnapshot) ? memoryPreSyncSnapshot : null;
  }
  try {
    const db = await openDb();
    const tx = db.transaction('meta', 'readonly');
    const rec = await reqToPromise<DbMetaRecord | undefined>(
      tx.objectStore('meta').get('pre_sync_snapshot')
    );
    db.close();
    if (rec?.snapshot && isFresh(rec.snapshot)) {
      return rec.snapshot;
    }
    return null;
  } catch {
    return isFresh(memoryPreSyncSnapshot) ? memoryPreSyncSnapshot : null;
  }
}

export async function clearPreSyncSnapshot(): Promise<void> {
  memoryPreSyncSnapshot = null;
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').delete('pre_sync_snapshot');
    await txDone(tx);
    db.close();
  } catch {
    // Ignore
  }
}
