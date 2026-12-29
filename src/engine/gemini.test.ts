import { describe, expect, it, vi } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { buildRuntimeCardsData, createUserCardFromCatalog } from './cardsModel';
import {
  loadGeminiSettings,
  runGeminiAssistant,
  saveGeminiSettings,
  clearGeminiKey,
  testGeminiApiKey,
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

  it('falls back cleanly to an active Gemini model when the saved model returns 404 or 503', async () => {
    const restore = installStorageMock();
    try {
      const calls: Array<{ url: string; keyHeader: string | null }> = [];
      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        calls.push({ url, keyHeader: headers.get('x-goog-api-key') });
        if (url.includes('/models/gemini-2.5-flash:generateContent')) {
          return new Response(
            JSON.stringify({ error: { message: 'models/gemini-2.5-flash is not found' } }),
            { status: 404 }
          );
        }
        if (url.includes('/models/gemini-3.5-flash-lite:generateContent')) {
          return new Response(
            JSON.stringify({ error: { message: 'temporarily unavailable' } }),
            { status: 503 }
          );
        }
        if (url.includes('/models/gemini-flash-lite-latest:generateContent')) {
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: 'OK' }] } }],
            }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 500 });
      }) as unknown as typeof fetch;

      const res = await testGeminiApiKey('AIzaTestKey123', 'gemini-2.5-flash', mockFetch);
      expect(res.model).toBe('gemini-flash-lite-latest');
      expect(loadGeminiSettings().model).toBe('gemini-flash-lite-latest');
      expect(calls.every((c) => c.keyHeader === 'AIzaTestKey123')).toBe(true);
    } finally {
      restore();
    }
  });

  it('never triggers browser fetch Illegal invocation when using globalThis.fetch', async () => {
    const restore = installStorageMock();
    const prevFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    // Simulate Chromium Window.fetch which throws TypeError when `this` is not globalThis/window
    const strictFetch = function (this: unknown, input: RequestInfo | URL) {
      if (this !== undefined && this !== globalThis) {
        return Promise.reject(
          new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation")
        );
      }
      requestedUrls.push(String(input));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'OK' }] } }],
          }),
          { status: 200 }
        )
      );
    } as typeof fetch;
    globalThis.fetch = strictFetch;
    try {
      const res = await testGeminiApiKey('AIzaStrictKey', 'gemini-2.5-flash');
      expect(res.model).toBe('gemini-3.5-flash-lite');
      // Retired gemini-2.5-flash must be skipped without an unnecessary 404 call
      expect(requestedUrls.some((u) => u.includes('gemini-2.5-flash'))).toBe(false);
    } finally {
      globalThis.fetch = prevFetch;
      restore();
    }
  });
});
