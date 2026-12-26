import { formatRate } from './format';
import type { InsightsSummary } from './ledger';
import { rankCards } from './rank';
import { getCardAccent } from './theme';
import type { Acceptance, CardDef, CardsData, UserCard } from './types';

export type HomeSummaryMode = 'no-cards' | 'no-spend' | 'has-spend';

export interface HomeSummaryState {
  mode: HomeSummaryMode;
  text: string;
}

export function getHomeSummaryState(
  activeWalletCount: number,
  insightsSummary?: InsightsSummary
): HomeSummaryState {
  if (activeWalletCount === 0) {
    return { mode: 'no-cards', text: 'Add a card to start tracking' };
  }
  if (!insightsSummary || insightsSummary.totalCycleSpendPaise === 0) {
    return { mode: 'no-spend', text: 'No spend yet this cycle' };
  }
  return { mode: 'has-spend', text: '' };
}

export const BACKUP_REMINDER_MIN_AGE_MS = 3 * 86400 * 1000;
export const BACKUP_REMINDER_COOLDOWN_MS = 30 * 86400 * 1000;

export function shouldShowBackupReminder(
  transactionsCount: number,
  _activeUserCards: UserCard[],
  lastBackupAt?: number,
  nowMs: number = Date.now(),
  firstUsedAt?: number
): boolean {
  // Never show without at least one logged transaction and 3+ days of use
  if (transactionsCount < 1) return false;
  if (!firstUsedAt || nowMs - firstUsedAt < BACKUP_REMINDER_MIN_AGE_MS) return false;
  if (lastBackupAt && nowMs - lastBackupAt <= BACKUP_REMINDER_COOLDOWN_MS) return false;
  return true;
}

export type HomeHelperBlock = 'checklist' | 'coach' | 'tip' | 'none';

/**
 * Show only one helper block on Home at a time, in strict priority order:
 * 1. Setup checklist (when incomplete and not dismissed)
 * 2. Quick tour (when onboarding is closed and tour not dismissed)
 * 3. Rotating tip (only after the setup checklist is finished)
 */
export function resolveHomeHelperBlock(input: {
  demoMode: boolean;
  onboardingOpen: boolean;
  checklistComplete: boolean;
  setupChecklistDismissed: boolean;
  homeCoachMarksDone: boolean;
  hasTip: boolean;
}): HomeHelperBlock {
  if (input.demoMode) return 'none';
  if (!input.setupChecklistDismissed && !input.checklistComplete) {
    return 'checklist';
  }
  if (!input.onboardingOpen && !input.homeCoachMarksDone) {
    return 'coach';
  }
  if (input.checklistComplete && input.hasTip) {
    return 'tip';
  }
  return 'none';
}

/**
 * Suppress the Quick tour for users who already have cards when updating from an older version,
 * and initialize firstUsedAt without resetting history for existing users.
 */
export function applyUpdateDefaultsForExistingUser<
  T extends { homeCoachMarksDone?: boolean; firstUsedAt?: number },
>(
  state: T,
  existingCards: UserCard[],
  legacyExists: boolean,
  nowMs: number = Date.now(),
  earliestRecordAt?: number
): T {
  const hasExistingData = existingCards.length > 0 || legacyExists;
  const next: T = { ...state };
  if (hasExistingData && !next.homeCoachMarksDone) {
    next.homeCoachMarksDone = true;
  }
  if (!next.firstUsedAt) {
    next.firstUsedAt =
      hasExistingData && earliestRecordAt && earliestRecordAt < nowMs
        ? earliestRecordAt
        : nowMs;
  }
  return next;
}

export interface HomeCardDot {
  cardId: string;
  short: string;
  accent: string;
  bestCategory: string;
}

export interface HomeBestGuess {
  title: string;
  subtitle: string;
  accent: string;
}

export interface HomePersonalization {
  bestBaseCard: CardDef;
  bestBaseRate: number;
  bestUpiCard: CardDef | null;
  bestUpiRate: number;
  memoryLine: string;
  dots: HomeCardDot[];
  bestGuess: HomeBestGuess;
}

const ACCEPTANCE_PREF: Record<Acceptance, number> = {
  wide: 0,
  limited: 1,
  upi_only: 2,
};

const SHORT_CATEGORY_LABELS: Record<string, string> = {
  dining: 'dining',
  food_delivery: 'food delivery',
  groceries: 'groceries',
  apparel: 'apparel',
  fuel_hpcl: 'HPCL fuel',
  fuel_other: 'fuel',
  travel: 'travel',
  shopping: 'shopping',
  utilities: 'bills',
  local_shops: 'everyday',
  health: 'health',
  railways: 'trains',
  cabs_transit: 'cabs',
  recharge: 'recharge',
  subscriptions: 'subscriptions',
  movies: 'movies',
  fastag: 'FASTag',
  uni_store: 'Uni Store',
  vouchers: 'vouchers',
};

const CATEGORY_PRIORITY: string[] = [
  'dining',
  'groceries',
  'apparel',
  'fuel_hpcl',
  'travel',
  'shopping',
  'utilities',
  'food_delivery',
  'health',
  'movies',
  'railways',
  'cabs_transit',
  'recharge',
  'subscriptions',
  'uni_store',
  'local_shops',
];

function getCardBaseRate(data: CardsData, card: CardDef, userCard?: UserCard): number {
  if (userCard?.rules?.baseRate !== undefined) {
    return userCard.rules.baseRate;
  }
  const localRule = data.categories.find((c) => c.id === 'local_shops')?.rates[card.id]?.rate ?? 0;
  const shopRule = data.categories.find((c) => c.id === 'shopping')?.rates[card.id]?.rate ?? 0;
  const base = Math.max(localRule, shopRule);
  if (base > 0) return base;

  // Fall back to minimum positive rate across non-avoid categories for niche cards
  const positives: number[] = [];
  for (const cat of data.categories) {
    if (cat.avoid) continue;
    const r = cat.rates[card.id]?.rate;
    if (typeof r === 'number' && r > 0) positives.push(r);
  }
  return positives.length > 0 ? Math.min(...positives) : 0;
}

function getBestCategoryLabelForCard(data: CardsData, card: CardDef, userCard?: UserCard): string {
  const baseRate = getCardBaseRate(data, card, userCard);
  const nonAvoid = data.categories.filter((c) => !c.avoid);

  let maxRate = 0;
  const topCats: string[] = [];
  const allRatesEqualBase =
    baseRate > 0 &&
    nonAvoid.every((cat) => {
      const r = cat.rates[card.id]?.rate ?? 0;
      return r === baseRate;
    });

  if (allRatesEqualBase) {
    return card.acceptance === 'upi_only' ? 'UPI & shops' : 'everyday';
  }

  for (const cat of nonAvoid) {
    const r = cat.rates[card.id]?.rate ?? 0;
    if (r > maxRate) {
      maxRate = r;
      topCats.length = 0;
      topCats.push(cat.id);
    } else if (r === maxRate && r > 0) {
      topCats.push(cat.id);
    }
  }

  if (maxRate <= 0) {
    return 'general';
  }

  // Prefer higher-priority named categories on ties (e.g. dining over travel/food_delivery)
  for (const preferredId of CATEGORY_PRIORITY) {
    if (topCats.includes(preferredId)) {
      return SHORT_CATEGORY_LABELS[preferredId] ?? preferredId;
    }
  }

  const chosen = data.categories.find((c) => c.id === topCats[0]);
  return chosen ? SHORT_CATEGORY_LABELS[chosen.id] ?? chosen.label.toLowerCase() : 'everyday';
}

export function computeHomePersonalization(
  data: CardsData,
  userCards: UserCard[] | undefined,
  enabledCards: Record<string, boolean>,
  usedByCapGroup: Record<string, number> = {}
): HomePersonalization | null {
  const activeCards = data.cards.filter((c) => enabledCards[c.id] !== false);
  if (activeCards.length === 0) return null;

  const userById = new Map((userCards ?? []).map((u) => [u.id, u]));

  // 1. Highest base-rate card (prefer physical & non-UPI-only on ties)
  const scoredBase = activeCards.map((card) => ({
    card,
    rate: getCardBaseRate(data, card, userById.get(card.id)),
  }));
  scoredBase.sort((a, b) => {
    if (b.rate !== a.rate) return b.rate - a.rate;
    const accDiff = ACCEPTANCE_PREF[a.card.acceptance] - ACCEPTANCE_PREF[b.card.acceptance];
    if (accDiff !== 0) return accDiff;
    if (a.card.form !== b.card.form) return a.card.form === 'physical' ? -1 : 1;
    return 0;
  });

  const bestBase = scoredBase[0];

  // 2. Best UPI-capable card (only when user has at least one active UPI-capable card)
  const upiCards = activeCards.filter((c) => c.supports.includes('upi'));
  let bestUpiCard: CardDef | null = null;
  let bestUpiRate = 0;

  if (upiCards.length > 0) {
    const upiIds = new Set(upiCards.map((c) => c.id));
    const localUpiRank = rankCards({
      data,
      categoryId: 'local_shops',
      channel: 'upi',
      enabledCardIds: upiIds,
      usedByCapGroup,
    });
    if (localUpiRank.winner) {
      bestUpiCard = localUpiRank.winner.card;
      bestUpiRate = localUpiRank.winner.rate;
    } else {
      // Fall back across non-avoid categories if local_shops was min-txn zeroed or 0%
      const bestByUpiCard = upiCards
        .map((card) => {
          let maxR = 0;
          for (const cat of data.categories) {
            if (cat.avoid) continue;
            const r = cat.rates[card.id]?.rate ?? 0;
            if (r > maxR) maxR = r;
          }
          return { card, maxR };
        })
        .sort((a, b) => b.maxR - a.maxR || (a.card.form === 'virtual' ? -1 : 1));
      bestUpiCard = bestByUpiCard[0]?.card ?? upiCards[0];
      bestUpiRate = bestByUpiCard[0]?.maxR ?? 0;
    }
  }

  const memoryLine = bestUpiCard
    ? `Unsure? Use ${bestBase.card.short}. Shop QR? Use ${bestUpiCard.short}.`
    : `Unsure? Use ${bestBase.card.short}.`;

  // 3. Labeled dot per active card
  const dots: HomeCardDot[] = activeCards.map((card) => ({
    cardId: card.id,
    short: card.short,
    accent: getCardAccent(card),
    bestCategory: getBestCategoryLabelForCard(data, card, userById.get(card.id)),
  }));

  const bestGuessTitle =
    bestBase.rate > 0
      ? `${bestBase.card.short} ${formatRate(bestBase.rate)}`
      : bestBase.card.short;
  const bestGuessSub = bestUpiCard
    ? `Everyday default; tap to open or choose ${bestUpiCard.short} for a QR code`
    : 'Everyday card default; tap to check reward rate';

  return {
    bestBaseCard: bestBase.card,
    bestBaseRate: bestBase.rate,
    bestUpiCard,
    bestUpiRate,
    memoryLine,
    dots,
    bestGuess: {
      title: bestGuessTitle,
      subtitle: bestGuessSub,
      accent: getCardAccent(bestBase.card),
    },
  };
}
