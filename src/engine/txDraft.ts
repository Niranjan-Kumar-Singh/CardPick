import { formatDisplayPaise, paiseToRupees, rupeesToPaise } from './format';
import { deriveLedgerCapUsage } from './ledger';
import { rankCards } from './rank';
import {
  searchWithIndex,
  type SearchIndex,
} from './search';
import type {
  CapAdjustmentEntry,
  CardsData,
  CategoryDef,
  Channel,
  Transaction,
  TransactionType,
  UserCard,
} from './types';

export const TX_DRAFT_STORAGE_KEY = 'cardpick.tx-draft.v1';
export const TX_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_QUICK_CATEGORY_IDS = [
  'groceries',
  'food_delivery',
  'dining',
  'shopping',
  'apparel',
  'utilities',
];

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
  manualCard?: boolean;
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
      categoryId: typeof parsed.categoryId === 'string' ? parsed.categoryId : '',
      channel,
      note: typeof parsed.note === 'string' ? parsed.note : '',
      manualCategory: Boolean(parsed.manualCategory),
      manualCard: Boolean(parsed.manualCard),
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

/**
 * Resolve the typed merchant text through the search index (merchants, aliases, keywords).
 * Returns null for empty or unknown strings so Quick log leaves the category empty.
 */
export function resolveMerchantForLog(input: {
  query: string;
  searchIndex: SearchIndex | null | undefined;
  categories: CategoryDef[];
  customAliases?: Record<string, string>;
}): MerchantLogSuggestion | null {
  const q = input.query.trim();
  if (!q || q.length < 2 || !input.searchIndex) return null;
  const res = searchWithIndex(input.searchIndex, q, {
    limit: 1,
    customAliases: input.customAliases,
  });
  if (res.unmatched || res.paymentApp || res.hits.length === 0) return null;
  const hit = res.hits[0];
  const cat = input.categories.find((c) => c.id === hit.categoryId);
  let defaultChannel: Channel = 'online';
  if (hit.merchant) {
    if (hit.merchant.channels.includes('online')) defaultChannel = 'online';
    else if (hit.merchant.channels.includes('swipe')) defaultChannel = 'swipe';
    else if (hit.merchant.channels.includes('upi')) defaultChannel = 'upi';
  }
  return {
    label: hit.merchant?.name ?? hit.label,
    categoryId: hit.categoryId,
    categoryLabel: cat?.label ?? hit.category.label,
    defaultChannel,
    isMerchant: Boolean(hit.merchant),
  };
}

/**
 * Return the 6 most relevant category chips for Quick log.
 * If a category is matched or selected, keep it first; fill the rest from everyday defaults.
 */
export function getQuickCategoryChips(input: {
  categories: CategoryDef[];
  matchedCategoryId?: string;
  selectedCategoryId?: string;
  limit?: number;
}): { primary: CategoryDef[]; extra: CategoryDef[] } {
  const limit = input.limit ?? 6;
  const byId = new Map(input.categories.map((c) => [c.id, c]));
  const pickedIds: string[] = [];
  const pushIfValid = (id?: string) => {
    if (!id || pickedIds.includes(id) || !byId.has(id)) return;
    if (pickedIds.length < limit) pickedIds.push(id);
  };

  pushIfValid(input.matchedCategoryId);
  pushIfValid(input.selectedCategoryId);
  for (const id of DEFAULT_QUICK_CATEGORY_IDS) {
    pushIfValid(id);
  }
  for (const cat of input.categories) {
    if (pickedIds.length >= limit) break;
    pushIfValid(cat.id);
  }

  const primary = pickedIds.map((id) => byId.get(id)!).filter(Boolean);
  const primarySet = new Set(pickedIds);
  const extra = input.categories.filter((c) => !primarySet.has(c.id));
  return { primary, extra };
}

export interface QuickLogCardRanking {
  winnerCardId: string | null;
  winnerShort: string | null;
  winnerRewardPaise: number;
  runnerUpCardId: string | null;
  runnerUpShort: string | null;
  runnerUpRewardPaise: number;
  pickedRewardPaise: number;
  pickedShort: string | null;
  status: 'ok' | 'none' | 'avoid' | 'not_found';
  previewText: string | null;
  rewardByCardId: Record<string, number>;
}

/**
 * Rank active cards for the current Quick log merchant/category/amount and build
 * a calm live preview string. Returns null previewText when no card earns.
 */
export function rankCardsForQuickLog(input: {
  runtimeData: CardsData;
  enabledCardIds: Set<string>;
  userCards: UserCard[];
  existingTransactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  categoryId: string;
  channel: Channel;
  amountPaise: number;
  dateYmd: string;
  merchant: string;
  selectedCardId: string;
  excludeTxId?: string;
}): QuickLogCardRanking | null {
  if (!input.categoryId) return null;

  const usedAtDate = deriveLedgerCapUsage(
    input.runtimeData.caps,
    input.runtimeData.categories,
    input.userCards,
    input.existingTransactions,
    input.capAdjustments,
    input.dateYmd,
    input.excludeTxId
  );

  const hasAmount = input.amountPaise > 0;
  const ranked = rankCards({
    data: input.runtimeData,
    categoryId: input.categoryId,
    channel: input.channel,
    amount: hasAmount ? paiseToRupees(input.amountPaise) : undefined,
    usedByCapGroup: usedAtDate,
    enabledCardIds: input.enabledCardIds,
    merchantName: input.merchant.trim() || undefined,
  });

  const rewardByCardId: Record<string, number> = {};
  for (const r of ranked.ranked) {
    rewardByCardId[r.card.id] = hasAmount ? rupeesToPaise(r.reward) : 0;
  }
  for (const z of ranked.zeroCards) {
    rewardByCardId[z.card.id] = 0;
  }

  const winner = ranked.winner;
  const winnerCardId = winner?.card.id ?? null;
  const winnerShort = winner?.card.short ?? null;
  const winnerRewardPaise = winner && hasAmount ? rupeesToPaise(winner.reward) : 0;

  const runnerUp = ranked.ranked.find((r) => r.card.id !== winnerCardId) ?? null;
  const runnerUpCardId = runnerUp?.card.id ?? null;
  const runnerUpShort = runnerUp?.card.short ?? null;
  const runnerUpRewardPaise = runnerUp && hasAmount ? rupeesToPaise(runnerUp.reward) : 0;

  const selectedCard = input.userCards.find((c) => c.id === input.selectedCardId);
  const pickedShort =
    selectedCard?.short ??
    input.runtimeData.cards.find((c) => c.id === input.selectedCardId)?.short ??
    null;
  const pickedRewardPaise = rewardByCardId[input.selectedCardId] ?? 0;

  let previewText: string | null = null;
  if (
    hasAmount &&
    ranked.status === 'ok' &&
    winnerShort &&
    winnerRewardPaise > 0
  ) {
    const winFmt = formatDisplayPaise(winnerRewardPaise);
    if (input.selectedCardId && input.selectedCardId !== winnerCardId && pickedShort) {
      const pickedFmt = formatDisplayPaise(pickedRewardPaise);
      previewText = `${winnerShort} earns about ${winFmt} here. ${pickedShort} would earn about ${pickedFmt}.`;
    } else if (runnerUpShort && runnerUpCardId && runnerUpCardId !== winnerCardId) {
      const otherFmt = formatDisplayPaise(runnerUpRewardPaise);
      previewText = `${winnerShort} earns about ${winFmt} here. ${runnerUpShort} would earn about ${otherFmt}.`;
    } else {
      previewText = `${winnerShort} earns about ${winFmt} here.`;
    }
  }

  return {
    winnerCardId,
    winnerShort,
    winnerRewardPaise,
    runnerUpCardId,
    runnerUpShort,
    runnerUpRewardPaise,
    pickedRewardPaise,
    pickedShort,
    status: ranked.status,
    previewText,
    rewardByCardId,
  };
}

/**
 * Determine which card should be selected automatically in Quick log.
 * Never overrides a user's manual card choice or a pre-filled result-screen card.
 * Respects remembered last card per merchant over the ranked winner.
 */
export function resolveAutoSelectedCardId(input: {
  manualCard: boolean;
  currentCardId: string;
  activeCardIds: string[];
  rememberedCardId?: string;
  winnerCardId?: string | null;
  fallbackCardId?: string;
}): string {
  const validSet = new Set(input.activeCardIds);
  if (input.manualCard && validSet.has(input.currentCardId)) {
    return input.currentCardId;
  }
  if (input.rememberedCardId && validSet.has(input.rememberedCardId)) {
    return input.rememberedCardId;
  }
  if (input.winnerCardId && validSet.has(input.winnerCardId)) {
    return input.winnerCardId;
  }
  if (input.currentCardId && validSet.has(input.currentCardId)) {
    return input.currentCardId;
  }
  return input.fallbackCardId && validSet.has(input.fallbackCardId)
    ? input.fallbackCardId
    : (input.activeCardIds[0] ?? '');
}
