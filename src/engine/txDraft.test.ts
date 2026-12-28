import { afterEach, describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { createUserCardFromCatalog } from './cardsModel';
import { buildSearchIndex } from './search';
import {
  clearTxDraft,
  getMerchantSuggestionsForLog,
  getQuickCategoryChips,
  loadTxDraft,
  rankCardsForQuickLog,
  resolveAutoSelectedCardId,
  resolveMerchantForLog,
  saveTxDraft,
  TX_DRAFT_TTL_MS,
} from './txDraft';
import type { CardsData } from './types';

const data = cardsJson as CardsData;
const searchIndex = buildSearchIndex(data);

function installStorageMock() {
  const prev = (globalThis as unknown as { window?: unknown }).window;
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
  };
  return () => {
    (globalThis as unknown as { window?: unknown }).window = prev;
  };
}

describe('Quick Log draft persistence and merchant auto-categorisation', () => {
  afterEach(() => {
    // Cleanup handled per test
  });

  it('persists, restores, expires after 24h, ignores empty drafts, and clears cleanly', () => {
    const restore = installStorageMock();
    try {
      const now = Date.parse('2026-12-26T10:00:00Z');
      // Empty draft should not be stored
      saveTxDraft({
        type: 'spend',
        cardId: 'goldx',
        amountText: '',
        dateYmd: '2026-12-26',
        merchant: '',
        categoryId: 'shopping',
        channel: 'online',
        note: '',
        updatedAt: now,
      });
      expect(loadTxDraft(now)).toBeNull();

      // Filled draft survives reload / minimize
      saveTxDraft({
        type: 'spend',
        cardId: 'power',
        amountText: '450',
        dateYmd: '2026-12-26',
        merchant: "Domino's",
        categoryId: 'dining',
        channel: 'online',
        note: 'Takeaway order',
        updatedAt: now,
      });
      const restored = loadTxDraft(now + 10_000);
      expect(restored?.amountText).toBe('450');
      expect(restored?.merchant).toBe("Domino's");
      expect(restored?.categoryId).toBe('dining');
      expect(restored?.cardId).toBe('power');

      // Expired after 24h
      expect(loadTxDraft(now + TX_DRAFT_TTL_MS + 1000)).toBeNull();

      // Clears cleanly
      saveTxDraft({
        type: 'spend',
        cardId: 'power',
        amountText: '100',
        dateYmd: '2026-12-26',
        merchant: 'Blinkit',
        categoryId: 'groceries',
        channel: 'online',
        note: '',
        updatedAt: now,
      });
      clearTxDraft();
      expect(loadTxDraft(now)).toBeNull();
    } finally {
      restore();
    }
  });

  it("auto-suggests Domino's under dining, Zomato under food_delivery, and Blinkit under groceries", () => {
    const dominos = getMerchantSuggestionsForLog({
      query: 'dominos',
      searchIndex,
      categories: data.categories,
    });
    expect(dominos.length).toBeGreaterThan(0);
    expect(dominos[0].label).toBe("Domino's");
    expect(dominos[0].categoryId).toBe('dining');

    const zomato = getMerchantSuggestionsForLog({
      query: 'zomato',
      searchIndex,
      categories: data.categories,
    });
    expect(zomato[0]?.categoryId).toBe('food_delivery');

    const blinkit = getMerchantSuggestionsForLog({
      query: 'blinkit',
      searchIndex,
      categories: data.categories,
    });
    expect(blinkit[0]?.categoryId).toBe('groceries');
  });

  it('matches Blinkit to groceries, marks Power+ best, and updates live reward preview with amount', () => {
    const userCards = data.cards.map((c) => createUserCardFromCatalog(c, { id: c.id }));
    const enabledCardIds = new Set(userCards.map((c) => c.id));

    const match = resolveMerchantForLog({
      query: 'Blinkit',
      searchIndex,
      categories: data.categories,
    });
    expect(match?.categoryId).toBe('groceries');
    expect(match?.categoryLabel).toBe('Groceries');

    const rank1200 = rankCardsForQuickLog({
      runtimeData: data,
      enabledCardIds,
      userCards,
      existingTransactions: [],
      capAdjustments: [],
      categoryId: match!.categoryId,
      channel: 'online',
      amountPaise: 120000,
      dateYmd: '2026-12-28',
      merchant: 'Blinkit',
      selectedCardId: 'axis',
    });
    expect(rank1200?.winnerCardId).toBe('power');
    expect(rank1200?.winnerRewardPaise).toBe(6000);
    expect(rank1200?.previewText).toBe(
      'Power+ earns about ₹60 here. Axis would earn about ₹3.84.'
    );

    // Changing amount updates preview immediately (respects Power+ ₹2,000 cap -> ₹102.50 => ₹103)
    const rank2500 = rankCardsForQuickLog({
      runtimeData: data,
      enabledCardIds,
      userCards,
      existingTransactions: [],
      capAdjustments: [],
      categoryId: match!.categoryId,
      channel: 'online',
      amountPaise: 250000,
      dateYmd: '2026-12-28',
      merchant: 'Blinkit',
      selectedCardId: 'power',
    });
    expect(rank2500?.previewText).toBe(
      'Power+ earns about ₹103 here. GoldX would earn about ₹25.'
    );

    // Avoid/zero-reward category hides preview
    const avoidRank = rankCardsForQuickLog({
      runtimeData: data,
      enabledCardIds,
      userCards,
      existingTransactions: [],
      capAdjustments: [],
      categoryId: 'avoid_rent',
      channel: 'online',
      amountPaise: 1000000,
      dateYmd: '2026-12-28',
      merchant: 'Rent',
      selectedCardId: 'power',
    });
    expect(avoidRank?.previewText).toBeNull();
  });

  it('never overrides a manual card choice and respects remembered last card per merchant', () => {
    const activeCardIds = ['axis', 'power', 'goldx'];

    // Manual pick stays locked even when winner is Power+
    expect(
      resolveAutoSelectedCardId({
        manualCard: true,
        currentCardId: 'axis',
        activeCardIds,
        rememberedCardId: 'goldx',
        winnerCardId: 'power',
        fallbackCardId: 'axis',
      })
    ).toBe('axis');

    // Without manual pick, remembered card wins over ranked winner
    expect(
      resolveAutoSelectedCardId({
        manualCard: false,
        currentCardId: 'axis',
        activeCardIds,
        rememberedCardId: 'goldx',
        winnerCardId: 'power',
        fallbackCardId: 'axis',
      })
    ).toBe('goldx');

    // Without manual pick or remembered card, ranked winner is pre-selected
    expect(
      resolveAutoSelectedCardId({
        manualCard: false,
        currentCardId: 'axis',
        activeCardIds,
        winnerCardId: 'power',
        fallbackCardId: 'axis',
      })
    ).toBe('power');
  });

  it('leaves unknown merchants unmatched and shows 6 relevant category chips plus extra', () => {
    const unknown = resolveMerchantForLog({
      query: 'Zyxwvut Qwerty',
      searchIndex,
      categories: data.categories,
    });
    expect(unknown).toBeNull();

    const chips = getQuickCategoryChips({
      categories: data.categories,
      limit: 6,
    });
    expect(chips.primary).toHaveLength(6);
    expect(chips.extra.length).toBeGreaterThan(0);

    // Matched category appears first even if it is not in default top 6
    const fuelChips = getQuickCategoryChips({
      categories: data.categories,
      matchedCategoryId: 'fuel_hpcl',
      limit: 6,
    });
    expect(fuelChips.primary).toHaveLength(6);
    expect(fuelChips.primary[0]?.id).toBe('fuel_hpcl');
  });
});
