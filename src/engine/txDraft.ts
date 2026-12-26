import {
  searchWithIndex,
  type SearchIndex,
} from './search';
import type { CategoryDef, Channel, TransactionType } from './types';

export const TX_DRAFT_STORAGE_KEY = 'cardpick.tx-draft.v1';
export const TX_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export interface TxDraft {
  type: TransactionType;
  cardId: string;
  amountText: string;
  dateYmd: string;
  merchant: string;
  categoryId: string;
  channel: Channel;
  note: string;
  manualCategory?: boolean;
  updatedAt: number;
}

export const CATEGORY_PLAIN_HINTS: Record<string, string> = {
  dining:
    "Best for dine-in, takeaway, or ordering on a restaurant's own app (like Domino's or McDonald's).",
  food_delivery: 'Best for third-party delivery apps like Zomato or Swiggy.',
  groceries: 'Best for Blinkit, Zepto, Instamart, BigBasket, or supermarkets.',
  shopping: 'Best for Amazon, Flipkart, general online sites, or unsure spends.',
  local_shops: 'Best for nearby kirana, general stores, or local QR payments.',
  utilities: 'Best for electricity, gas, water, or broadband bills.',
};

export function hasTxDraftContent(draft: Partial<TxDraft> | null | undefined): boolean {
  if (!draft) return false;
  return Boolean(
    (draft.amountText && draft.amountText.trim().length > 0) ||
      (draft.merchant && draft.merchant.trim().length > 0) ||
      (draft.note && draft.note.trim().length > 0)
  );
}

export function saveTxDraft(draft: TxDraft): void {
  try {
    if (!hasTxDraftContent(draft)) {
      window.localStorage.removeItem(TX_DRAFT_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(TX_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota/unavailable errors
  }
}

export function loadTxDraft(nowMs: number = Date.now()): TxDraft | null {
  try {
    const raw = window.localStorage.getItem(TX_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TxDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (
      typeof parsed.updatedAt !== 'number' ||
      !Number.isFinite(parsed.updatedAt) ||
      nowMs - parsed.updatedAt > TX_DRAFT_TTL_MS
    ) {
      window.localStorage.removeItem(TX_DRAFT_STORAGE_KEY);
      return null;
    }
    if (!hasTxDraftContent(parsed)) return null;
    const type: TransactionType =
      parsed.type === 'payment' || parsed.type === 'refund' ? parsed.type : 'spend';
    const channel: Channel =
      parsed.channel === 'swipe' || parsed.channel === 'upi' ? parsed.channel : 'online';
    return {
      type,
      cardId: typeof parsed.cardId === 'string' ? parsed.cardId : '',
      amountText: typeof parsed.amountText === 'string' ? parsed.amountText : '',
      dateYmd: typeof parsed.dateYmd === 'string' ? parsed.dateYmd : '',
      merchant: typeof parsed.merchant === 'string' ? parsed.merchant : '',
      categoryId: typeof parsed.categoryId === 'string' ? parsed.categoryId : 'shopping',
      channel,
      note: typeof parsed.note === 'string' ? parsed.note : '',
      manualCategory: Boolean(parsed.manualCategory),
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

export function clearTxDraft(): void {
  try {
    window.localStorage.removeItem(TX_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export interface MerchantLogSuggestion {
  label: string;
  categoryId: string;
  categoryLabel: string;
  defaultChannel: Channel;
  isMerchant: boolean;
}

/** Suggest matching merchants & categories while typing in Quick Log. */
export function getMerchantSuggestionsForLog(input: {
  query: string;
  searchIndex: SearchIndex | null | undefined;
  categories: CategoryDef[];
  customAliases?: Record<string, string>;
  limit?: number;
}): MerchantLogSuggestion[] {
  const q = input.query.trim();
  if (!q || q.length < 2 || !input.searchIndex) return [];
  const res = searchWithIndex(input.searchIndex, q, {
    limit: input.limit ?? 4,
    customAliases: input.customAliases,
  });
  const seen = new Set<string>();
  const out: MerchantLogSuggestion[] = [];
  for (const hit of res.hits) {
    const label = hit.merchant?.name ?? hit.label;
    const key = `${label.toLowerCase()}:${hit.categoryId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cat = input.categories.find((c) => c.id === hit.categoryId);
    let defaultChannel: Channel = 'online';
    if (hit.merchant) {
      if (hit.merchant.channels.includes('online')) defaultChannel = 'online';
      else if (hit.merchant.channels.includes('swipe')) defaultChannel = 'swipe';
      else if (hit.merchant.channels.includes('upi')) defaultChannel = 'upi';
    }
    out.push({
      label,
      categoryId: hit.categoryId,
      categoryLabel: cat?.label ?? hit.category.label,
      defaultChannel,
      isMerchant: Boolean(hit.merchant),
    });
  }
  return out;
}
