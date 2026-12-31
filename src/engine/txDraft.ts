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

/**
 * Strip Indian bank/gateway prefixes and trailing noise (city codes, Pvt Ltd, digits)
 * so messy SMS strings like "POS RZP*SWIGGY INSTAMART BLR IN" match cleanly.
 */
export function cleanMerchantNoiseForMatch(raw: string): string {
  return (raw ?? '')
    .replace(/^(?:upi|pos|pur|imps|neft|rtgs|ach|ecs|txn|bil|pay|rzp|pytm|ind|razorpay|billdesk|ccavenue|payu)[\s*:/_-]+/gi, '')
    .replace(/^(?:upi|pos|pur|rzp|pytm|ind|razorpay|billdesk|ccavenue|payu)[\s*:/_-]+/gi, '')
    .replace(/\b(?:pvt\.?\s*ltd\.?|private\s+limited|limited|ltd\.?|india|online|com|in|blr|bangalore|bengaluru|mum|mumbai|del|delhi|ncr|hyd|hyderabad|ggn|gurgaon|gurugram|noida|pune|chn|chennai|kol|kolkata|ahm|ahmedabad)\b/gi, ' ')
    .replace(/[*_#@/\\]+/g, ' ')
    .replace(/\b\d{4,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const INDIAN_MERCHANT_RULES: Array<{
  pattern: RegExp;
  categoryId: string;
  channel: Channel;
  label?: string;
}> = [
  // Groceries BEFORE food_delivery so "Swiggy Instamart" never lands in food_delivery
  { pattern: /\b(?:instamart|blinkit|grofers|zepto|bigbasket|bbnow|dmart|d[\s-]?mart|jiomart|reliance\s+smart|more\s+retail|spencers|nature'?s?\s+basket|star\s+bazaar|ratnadeep|spar)\b/i, categoryId: 'groceries', channel: 'online' },
  // Food delivery
  { pattern: /\b(?:swiggy|zomato|eatsure|magicpin\s*food)\b/i, categoryId: 'food_delivery', channel: 'online' },
  // Restaurants / cafes / takeaway
  { pattern: /\b(?:domino'?s?|pizza\s*hut|mcdonald'?s?|kfc|burger\s*king|subway|starbucks|cafe\s*coffee\s*day|ccd|blue\s*tokai|third\s*wave|haldiram'?s?|barbeque\s*nation|bikanervala|chai\s*point|chaayos|wow\s*momo|behrouz|oven\s*story|baskin\s*robbins|restaurant|cafe|bakery|bistro|dhaba|biryani)\b/i, categoryId: 'dining', channel: 'online' },
  // Fuel (HPCL distinct from other pumps)
  { pattern: /\b(?:hpcl|hp\s*pay|hp\s*petrol|hindustan\s*petroleum|hp\s*fuel)\b/i, categoryId: 'fuel_hpcl', channel: 'swipe' },
  { pattern: /\b(?:bpcl|iocl|indian\s*oil|bharat\s*petroleum|shell|nayara|jio[\s-]?bp|essar|petrol|fuel\s*station|filling\s*station)\b/i, categoryId: 'fuel_other', channel: 'swipe' },
  // FASTag
  { pattern: /\b(?:fastag|nhai|ihmcl|toll\s*plaza)\b/i, categoryId: 'fastag', channel: 'online' },
  // Trains & transit
  { pattern: /\b(?:irctc|confirmtkt|ixigo\s*train|railways?)\b/i, categoryId: 'railways', channel: 'online' },
  { pattern: /\b(?:uber|ola\s*cabs?|ola\b|rapido|namma\s*yatri|redbus|abhibus|dmrc|metro\s*rail|bmtc|best\s*bus)\b/i, categoryId: 'cabs_transit', channel: 'online' },
  // Flights & hotels
  { pattern: /\b(?:indigo|air\s*india|vistara|akasa|spicejet|makemytrip|mmt|goibibo|cleartrip|easemytrip|agoda|booking\.?com|airbnb|oyo|marriott|taj\s*hotel|lemon\s*tree)\b/i, categoryId: 'travel', channel: 'online' },
  // Movies & events
  { pattern: /\b(?:bookmyshow|bms|pvr|inox|cinepolis|district\s*by\s*zomato|paytm\s*insider)\b/i, categoryId: 'movies', channel: 'online' },
  // Subscriptions & app stores
  { pattern: /\b(?:netflix|spotify|youtube|hotstar|jiohotstar|disney|sonyliv|zee5|apple\s*(?:media|services|bill)|google\s*play|play\s*store|prime\s*video|chatgpt|openai|microsoft\s*365|adobe|icloud)\b/i, categoryId: 'subscriptions', channel: 'online' },
  // Pharmacy & health
  { pattern: /\b(?:apollo\s*(?:pharm|clinic|hosp)|1mg|tata\s*1mg|pharmeasy|netmeds|medplus|truemeds|practo|lenskart|hospital|clinic|diagnostic|pathology|pharmacy|medical)\b/i, categoryId: 'health', channel: 'online' },
  // Insurance
  { pattern: /\b(?:lic\b|policybazaar|acko|hdfc\s*(?:life|ergo)|icici\s*(?:pru|lombard)|max\s*life|sbi\s*life|star\s*health|digit\s*ins|niva\s*bupa|care\s*health|insurance)\b/i, categoryId: 'insurance', channel: 'online' },
  // Utilities (electricity, gas, water)
  { pattern: /\b(?:bescom|msedcl|tata\s*power|adani\s*elec|cesc|bses|tpddl|tneb|uppcl|kseb|uhbvn|electricity|igl\b|mgl\b|mahanagar\s*gas|indane|hp\s*gas|bharat\s*gas|water\s*board|billdesk.*power)\b/i, categoryId: 'utilities', channel: 'online' },
  // Mobile & broadband recharge
  { pattern: /\b(?:airtel|jio\s*(?:fiber|recharge|prepaid|postpaid)?|vodafone|vi\s*recharge|bsnl|act\s*fibernet|hathway|excitel|tata\s*play|dish\s*tv|recharge|broadband)\b/i, categoryId: 'recharge', channel: 'online' },
  // Apparel & department stores
  { pattern: /\b(?:max\s*fashion|\bmax\b|zudio|westside|myntra|ajio|pantaloons|lifestyle|shoppers\s*stop|reliance\s*trends|\btrends\b|h\s*&\s*m|zara|uniqlo|marks\s*&\s*spencer|bata|nike|adidas|puma|skechers|snitch|bewakoof|souled\s*store|allen\s*solly|peter\s*england|van\s*heusen|levi'?s)\b/i, categoryId: 'apparel', channel: 'swipe' },
  // Online & general shopping
  { pattern: /\b(?:amazon|flipkart|meesho|nykaa|croma|vijay\s*sales|reliance\s*digital|ikea|decathlon|apple\s*store|pepperfry|urban\s*company|firstcry|tatacliq|tata\s*cliq|snapdeal)\b/i, categoryId: 'shopping', channel: 'online' },
  // Local shops & kirana
  { pattern: /\b(?:kirana|general\s*store|super\s*mart|provision|dairy|milk\s*booth|stationary|hardware|salon|barber)\b/i, categoryId: 'local_shops', channel: 'upi' },
  // Avoid categories
  { pattern: /\b(?:nobroker|rent|housing\.?com|cred\s*rent|redgiraffe)\b/i, categoryId: 'avoid_rent', channel: 'online' },
  { pattern: /\b(?:school\s*fee|tuition|college\s*fee|university|exam\s*fee|govt|income\s*tax|challan)\b/i, categoryId: 'avoid_fees', channel: 'online' },
  { pattern: /\b(?:paytm\s*wallet|mobikwik\s*wallet|wallet\s*load|add\s*money|groww|zerodha|upstox|angel\s*one)\b/i, categoryId: 'avoid_wallet', channel: 'online' },
];

export function classifyMerchantCategory(
  rawMerchant: string,
  categories: CategoryDef[]
): MerchantLogSuggestion | null {
  const cleaned = cleanMerchantNoiseForMatch(rawMerchant);
  if (!cleaned || cleaned.length < 2) return null;
  const byId = new Map(categories.map((c) => [c.id, c]));
  for (const rule of INDIAN_MERCHANT_RULES) {
    if (!rule.pattern.test(cleaned) && !rule.pattern.test(rawMerchant)) continue;
    const cat = byId.get(rule.categoryId);
    if (!cat) continue;
    return {
      label: cleaned,
      categoryId: cat.id,
      categoryLabel: cat.label,
      defaultChannel: rule.channel,
      isMerchant: true,
    };
  }
  return null;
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
  if (!q || q.length < 2) return [];
  const cleaned = cleanMerchantNoiseForMatch(q);
  const out: MerchantLogSuggestion[] = [];
  const seen = new Set<string>();

  // 1. Respect canonical cards.json / search_data.json match first (preserves MCC rules & display names)
  if (input.searchIndex) {
    const queryForIndex = cleaned.length >= 2 ? cleaned : q;
    const res = searchWithIndex(input.searchIndex, queryForIndex, {
      limit: input.limit ?? 4,
      customAliases: input.customAliases,
    });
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
  }

  // 2. Fallback to high-precision Indian SMS/brand rule classifier for unmatched/noisy strings
  if (out.length === 0) {
    const ruleHit = classifyMerchantCategory(q, input.categories);
    if (ruleHit) out.push(ruleHit);
  }
  return out.slice(0, input.limit ?? 4);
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
  if (!q || q.length < 2) return null;
  const cleaned = cleanMerchantNoiseForMatch(q);

  if (input.searchIndex) {
    const res = searchWithIndex(input.searchIndex, cleaned.length >= 2 ? cleaned : q, {
      limit: 1,
      customAliases: input.customAliases,
    });
    if (!res.unmatched && !res.paymentApp && res.hits.length > 0) {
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
  }

  return classifyMerchantCategory(q, input.categories);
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
