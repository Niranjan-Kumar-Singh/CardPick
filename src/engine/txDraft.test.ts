import { afterEach, describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { buildSearchIndex } from './search';
import {
  clearTxDraft,
  getMerchantSuggestionsForLog,
  loadTxDraft,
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
});
