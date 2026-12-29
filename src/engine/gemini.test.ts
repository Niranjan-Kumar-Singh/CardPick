import { describe, expect, it, vi } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { buildRuntimeCardsData, createUserCardFromCatalog } from './cardsModel';
import {
  loadGeminiSettings,
  runGeminiAssistant,
  saveGeminiSettings,
  clearGeminiKey,
} from './gemini';
import type { CardsData } from './types';

const catalog = cardsJson as CardsData;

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

describe('Gemini AI Assistant engine', () => {
  it('stores API key locally only and clears cleanly', () => {
    const restore = installStorageMock();
    try {
      saveGeminiSettings({ apiKey: 'test_ai_key_123', model: 'gemini-2.5-flash' });
      expect(loadGeminiSettings()).toEqual({
        apiKey: 'test_ai_key_123',
        model: 'gemini-2.5-flash',
      });
      clearGeminiKey();
      expect(loadGeminiSettings().apiKey).toBe('');
    } finally {
      restore();
    }
  });

  it('executes log_transaction and find_best_card tool calls against real CardPick data', async () => {
    const power = createUserCardFromCatalog(catalog.cards.find((c) => c.id === 'power')!, {
      id: 'power',
      last4: '8821',
      limitPaise: 10000000,
      billingDay: 15,
    });
    const { runtimeData, enabledCardIds } = buildRuntimeCardsData(catalog, [power]);

    const mockLogFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: 'log_transaction',
                      args: {
                        amountRupees: 450,
                        cardId: 'power',
                        merchant: "Domino's",
                        categoryId: 'dining',
                        channel: 'online',
                      },
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const logReply = await runGeminiAssistant({
      prompt: "I spent 450 on Domino's takeaway on Power+",
      apiKey: 'test_key',
      runtimeData,
      enabledCardIds,
      userCards: [power],
      transactions: [],
      capAdjustments: [],
      todayYmd: '2026-12-29',
      fetchImpl: mockLogFetch,
    });
    expect(logReply.proposedTx?.amountRupees).toBe(450);
    expect(logReply.proposedTx?.cardId).toBe('power');
    expect(logReply.proposedTx?.categoryId).toBe('dining');

    const mockRankFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: 'find_best_card',
                      args: { categoryId: 'groceries', amountRupees: 1000, channel: 'online' },
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const rankReply = await runGeminiAssistant({
      prompt: 'Best card for 1000 on Blinkit?',
      apiKey: 'test_key',
      runtimeData,
      enabledCardIds,
      userCards: [power],
      transactions: [],
      capAdjustments: [],
      todayYmd: '2026-12-29',
      fetchImpl: mockRankFetch,
    });
    expect(rankReply.text).toContain('IDFC FIRST Power+');
    expect(rankReply.text).toContain('5%');
  });
});
