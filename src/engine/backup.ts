import { paiseToRupees } from './format';
import type { CapAdjustmentEntry, CategoryDef, SyncTombstone, Transaction, UserCard } from './types';
import type { PersistedState } from '../state/storage';

export interface CardPickBackupPayload {
  schema_version: 2;
  exportedAt: number;
  updatedAt?: number;
  deviceId?: string;
  cards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  tombstones?: SyncTombstone[];
  settings: Partial<PersistedState>;
}

export interface BackupPreview {
  valid: boolean;
  cardsCount: number;
  transactionsCount: number;
  isEncrypted?: boolean;
  payload?: CardPickBackupPayload;
  rawObject?: Record<string, unknown>;
}

export function buildBackupPayload(input: {
  cards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  tombstones?: SyncTombstone[];
  deviceId?: string;
  settings: PersistedState;
}): CardPickBackupPayload {
  const now = Date.now();
  return {
    schema_version: 2,
    exportedAt: now,
    updatedAt: now,
    deviceId: input.deviceId ?? input.settings.sync?.deviceId,
    cards: input.cards.map((c) => ({ ...c, updatedAt: c.updatedAt || c.createdAt || now })),
    transactions: input.transactions.map((t) => ({
      ...t,
      updatedAt: t.updatedAt || t.createdAt || now,
    })),
    capAdjustments: input.capAdjustments.map((a) => ({
      ...a,
      updatedAt: a.updatedAt || now,
    })),
    tombstones: input.tombstones ?? [],
    settings: {
      theme: input.settings.theme,
      pins: input.settings.pins,
      recents: input.settings.recents,
      customAliases: input.settings.customAliases,
      unmatchedSearches: input.settings.unmatchedSearches,
      channelByMerchant: input.settings.channelByMerchant,
      privacyMode: input.settings.privacyMode,
      onboardingDone: true,
    },
  };
}

export function parseBackupText(rawText: string): BackupPreview {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (parsed.encrypted === true && typeof parsed.ciphertext === 'string') {
      return {
        valid: true,
        isEncrypted: true,
        cardsCount: 0,
        transactionsCount: 0,
        rawObject: parsed,
      };
    }

    if (parsed.schema_version === 2 && Array.isArray(parsed.cards) && Array.isArray(parsed.transactions)) {
      const payload = parsed as unknown as CardPickBackupPayload;
      return {
        valid: true,
        cardsCount: payload.cards.length,
        transactionsCount: payload.transactions.length,
        payload,
      };
    }

    // Also accept legacy v1 export gracefully
    if (parsed.version === 1 && typeof parsed.enabledCards === 'object') {
      return {
        valid: true,
        cardsCount: Object.keys(parsed.enabledCards as Record<string, unknown>).length,
        transactionsCount: 0,
        rawObject: parsed,
      };
    }

    return { valid: false, cardsCount: 0, transactionsCount: 0 };
  } catch {
    return { valid: false, cardsCount: 0, transactionsCount: 0 };
  }
}

function escapeCsvCell(val: string): string {
  if (/[",\n\r]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function exportTransactionsCsv(
  transactions: Transaction[],
  userCards: UserCard[],
  categories: CategoryDef[]
): string {
  const cardById = new Map(userCards.map((c) => [c.id, c]));
  const catById = new Map(categories.map((c) => [c.id, c]));

  const headers = [
    'Date',
    'Card',
    'Last4',
    'Type',
    'Merchant',
    'Category',
    'Channel',
    'Amount (INR)',
    'Estimated Reward (INR)',
    'Best Card',
    'Best Reward (INR)',
    'Note',
  ];

  const rows = [headers.join(',')];
  const sorted = [...transactions].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

  for (const tx of sorted) {
    const card = cardById.get(tx.cardId);
    const best = cardById.get(tx.bestCardId);
    const cat = catById.get(tx.categoryId);
    rows.push(
      [
        tx.date,
        card?.nickname ?? tx.cardId,
        card?.last4 ?? '',
        tx.type,
        tx.merchant,
        cat?.label ?? tx.categoryId,
        tx.channel,
        paiseToRupees(tx.amount).toFixed(2),
        paiseToRupees(tx.rewardEstimate).toFixed(2),
        best?.nickname ?? tx.bestCardId,
        paiseToRupees(tx.bestReward).toFixed(2),
        tx.note ?? '',
      ]
        .map((c) => escapeCsvCell(String(c)))
        .join(',')
    );
  }

  return `${rows.join('\r\n')}\r\n`;
}
