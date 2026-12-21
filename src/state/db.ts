import type { CapAdjustmentEntry, Transaction, UserCard } from '../engine/types';
import {
  sanitizeCapAdjustment,
  sanitizeTransaction,
  sanitizeUserCard,
} from '../engine/validate';

export const DB_NAME = 'cardpick-db';
export const DB_SCHEMA_VERSION = 2;

export interface DbMetaRecord {
  key: 'schema';
  schema_version: number;
  migratedAt: number;
}

export interface DbSnapshot {
  schema_version: number;
  cards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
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

// In-memory fallback for environments where IndexedDB is unavailable (e.g. unit tests, strict private mode)
let memoryDb: DbSnapshot = {
  schema_version: DB_SCHEMA_VERSION,
  cards: [],
  transactions: [],
  capAdjustments: [],
};
let memoryInitialized = false;

export function resetMemoryDbForTests(): void {
  memoryDb = {
    schema_version: DB_SCHEMA_VERSION,
    cards: [],
    transactions: [],
    capAdjustments: [],
  };
  memoryInitialized = false;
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
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function isDbInitialized(): Promise<boolean> {
  if (!hasIndexedDb()) return memoryInitialized;
  try {
    const db = await openDb();
    const tx = db.transaction('meta', 'readonly');
    const rec = await reqToPromise<DbMetaRecord | undefined>(tx.objectStore('meta').get('schema'));
    db.close();
    return Boolean(rec && rec.schema_version >= DB_SCHEMA_VERSION);
  } catch {
    return memoryInitialized;
  }
}

function sanitizeDbSnapshot(raw: {
  cards?: unknown[];
  transactions?: unknown[];
  capAdjustments?: unknown[];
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
  return {
    schema_version: DB_SCHEMA_VERSION,
    cards: cleanCards,
    transactions: cleanTx,
    capAdjustments: cleanAdj,
  };
}

export async function loadDbSnapshot(): Promise<DbSnapshot> {
  if (!hasIndexedDb()) {
    return sanitizeDbSnapshot(memoryDb);
  }

  try {
    const db = await openDb();
    const tx = db.transaction(['cards', 'transactions', 'capAdjustments'], 'readonly');
    const [cards, transactions, capAdjustments] = await Promise.all([
      reqToPromise<unknown[]>(tx.objectStore('cards').getAll()),
      reqToPromise<unknown[]>(tx.objectStore('transactions').getAll()),
      reqToPromise<unknown[]>(tx.objectStore('capAdjustments').getAll()),
    ]);
    db.close();
    return sanitizeDbSnapshot({
      cards: cards ?? [],
      transactions: transactions ?? [],
      capAdjustments: capAdjustments ?? [],
    });
  } catch {
    return sanitizeDbSnapshot(memoryDb);
  }
}

export async function saveInitialMigration(
  cards: UserCard[],
  capAdjustments: CapAdjustmentEntry[],
  transactions: Transaction[] = []
): Promise<void> {
  memoryDb = {
    schema_version: DB_SCHEMA_VERSION,
    cards: [...cards],
    transactions: [...transactions],
    capAdjustments: [...capAdjustments],
  };
  memoryInitialized = true;

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(['meta', 'cards', 'transactions', 'capAdjustments'], 'readwrite');
    tx.objectStore('meta').put({
      key: 'schema',
      schema_version: DB_SCHEMA_VERSION,
      migratedAt: Date.now(),
    } satisfies DbMetaRecord);
    for (const c of cards) tx.objectStore('cards').put(c);
    for (const t of transactions) tx.objectStore('transactions').put(t);
    for (const a of capAdjustments) tx.objectStore('capAdjustments').put(a);
    await txDone(tx);
    db.close();
  } catch {
    // Keep memoryDb active if IndexedDB fails in sandboxed origin
  }
}

export async function replaceAllDbData(snapshot: {
  cards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
}): Promise<void> {
  memoryDb = {
    schema_version: DB_SCHEMA_VERSION,
    cards: [...snapshot.cards],
    transactions: [...snapshot.transactions],
    capAdjustments: [...snapshot.capAdjustments],
  };
  memoryInitialized = true;

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(['meta', 'cards', 'transactions', 'capAdjustments'], 'readwrite');
    tx.objectStore('meta').put({
      key: 'schema',
      schema_version: DB_SCHEMA_VERSION,
      migratedAt: Date.now(),
    } satisfies DbMetaRecord);
    tx.objectStore('cards').clear();
    tx.objectStore('transactions').clear();
    tx.objectStore('capAdjustments').clear();
    for (const c of snapshot.cards) tx.objectStore('cards').put(c);
    for (const t of snapshot.transactions) tx.objectStore('transactions').put(t);
    for (const a of snapshot.capAdjustments) tx.objectStore('capAdjustments').put(a);
    await txDone(tx);
    db.close();
  } catch {
    // Keep memory fallback
  }
}

export async function putUserCard(card: UserCard): Promise<void> {
  const idx = memoryDb.cards.findIndex((c) => c.id === card.id);
  if (idx >= 0) memoryDb.cards[idx] = card;
  else memoryDb.cards.push(card);
  memoryInitialized = true;

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(['meta', 'cards'], 'readwrite');
    tx.objectStore('meta').put({
      key: 'schema',
      schema_version: DB_SCHEMA_VERSION,
      migratedAt: Date.now(),
    } satisfies DbMetaRecord);
    tx.objectStore('cards').put(card);
    await txDone(tx);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function deleteUserCardPermanent(cardId: string): Promise<number> {
  const deletedTxCount = memoryDb.transactions.filter((t) => t.cardId === cardId).length;
  memoryDb.cards = memoryDb.cards.filter((c) => c.id !== cardId);
  memoryDb.transactions = memoryDb.transactions.filter((t) => t.cardId !== cardId);

  if (!hasIndexedDb()) return deletedTxCount;
  try {
    const db = await openDb();
    const tx = db.transaction(['cards', 'transactions'], 'readwrite');
    tx.objectStore('cards').delete(cardId);
    const txStore = tx.objectStore('transactions');
    const cardIdx = txStore.index('cardId');
    const matchingKeys = await reqToPromise<IDBValidKey[]>(cardIdx.getAllKeys(IDBKeyRange.only(cardId)));
    for (const k of matchingKeys) {
      txStore.delete(k);
    }
    await txDone(tx);
    db.close();
    return matchingKeys.length;
  } catch {
    return deletedTxCount;
  }
}

export async function putTransaction(txItem: Transaction): Promise<void> {
  const idx = memoryDb.transactions.findIndex((t) => t.id === txItem.id);
  if (idx >= 0) memoryDb.transactions[idx] = txItem;
  else memoryDb.transactions.push(txItem);

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction('transactions', 'readwrite');
    tx.objectStore('transactions').put(txItem);
    await txDone(tx);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function deleteTransaction(txId: string): Promise<void> {
  memoryDb.transactions = memoryDb.transactions.filter((t) => t.id !== txId);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction('transactions', 'readwrite');
    tx.objectStore('transactions').delete(txId);
    await txDone(tx);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function putCapAdjustment(entry: CapAdjustmentEntry): Promise<void> {
  const idx = memoryDb.capAdjustments.findIndex((c) => c.capId === entry.capId);
  if (idx >= 0) memoryDb.capAdjustments[idx] = entry;
  else memoryDb.capAdjustments.push(entry);

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction('capAdjustments', 'readwrite');
    tx.objectStore('capAdjustments').put(entry);
    await txDone(tx);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}
