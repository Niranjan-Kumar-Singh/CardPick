import { describe, expect, it, vi } from 'vitest';
import geminiSheetRaw from '../components/GeminiAssistantSheet.tsx?raw';
import settingsViewRaw from '../components/SettingsView.tsx?raw';
import cardsJson from '../../public/data/cards.json';
import { buildRuntimeCardsData, createUserCardFromCatalog } from './cardsModel';
import {
  anonymizePromptForGemini,
  buildGenericCardAliases,
  hasGeminiConsent,
  runGeminiAssistant,
  setGeminiConsent,
} from './gemini';
import { isAllowedCardPickUrl, shouldOpenExternally } from './security';
import { classifyMerchantCategory } from './txDraft';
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

describe('Round 9: Security, Gemini Privacy, Generic Copy & Smart Categorization', () => {
  it('allows ONLY exact https://personalcardpick.vercel.app origin (no endsWith spoofing)', () => {
    expect(isAllowedCardPickUrl('https://personalcardpick.vercel.app/')).toBe(true);
    expect(isAllowedCardPickUrl('https://personalcardpick.vercel.app/privacy.html')).toBe(true);
    expect(isAllowedCardPickUrl('https://personalcardpick.vercel.app:443/')).toBe(true);

    // Must REJECT downgrade, prefix/suffix spoofing, subdomains, ports, dangerous schemes
    expect(isAllowedCardPickUrl('http://personalcardpick.vercel.app/')).toBe(false);
    expect(isAllowedCardPickUrl('https://evil-personalcardpick.vercel.app/')).toBe(false);
    expect(isAllowedCardPickUrl('https://personalcardpick.vercel.app.evil.com/')).toBe(false);
    expect(isAllowedCardPickUrl('https://sub.personalcardpick.vercel.app/')).toBe(false);
    expect(isAllowedCardPickUrl('https://personalcardpick.vercel.app:8443/')).toBe(false);
    expect(isAllowedCardPickUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedCardPickUrl('file:///etc/passwd')).toBe(false);

    expect(shouldOpenExternally('https://aistudio.google.com/apikey')).toBe(true);
    expect(shouldOpenExternally('https://evil-personalcardpick.vercel.app/')).toBe(true);
    expect(shouldOpenExternally('https://personalcardpick.vercel.app/')).toBe(false);
    expect(shouldOpenExternally('javascript:alert(1)')).toBe(false);
  });

  it('never sends real card nicknames, issuers, or last-4 digits to Gemini and maps generic Card N back locally', async () => {
    const restore = installStorageMock();
    try {
      const power = createUserCardFromCatalog(catalog.cards.find((c) => c.id === 'power')!, {
        id: 'power',
        nickname: 'IDFC FIRST Power+',
        last4: '8821',
        limitPaise: 10000000,
        billingDay: 15,
      });
      const axis = createUserCardFromCatalog(catalog.cards.find((c) => c.id === 'axis')!, {
        id: 'axis',
        nickname: 'Axis Bank REWARDS',
        last4: '4417',
        limitPaise: 8000000,
        billingDay: 10,
      });
      const { runtimeData, enabledCardIds } = buildRuntimeCardsData(catalog, [power, axis]);

      const aliases = buildGenericCardAliases([power, axis]);
      expect(aliases.map((a) => a.aliasLabel)).toEqual(['Card 1', 'Card 2']);

      const scrubbed = anonymizePromptForGemini(
        "Spent 750 at Domino's on Axis Bank REWARDS ending 4417",
        aliases
      );
      expect(scrubbed.sanitizedPrompt).not.toContain('4417');
      expect(scrubbed.sanitizedPrompt).not.toContain('Axis Bank REWARDS');
      expect(scrubbed.sanitizedPrompt).toContain('Card 2');
      expect(scrubbed.matchedCard?.id).toBe('axis');

      const sentBodies: string[] = [];
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        sentBodies.push(String(init?.body ?? ''));
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: 'log_transaction',
                        args: {
                          amountRupees: 750,
                          cardId: 'card_2',
                          merchant: "Domino's",
                          categoryId: 'dining',
                        },
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }) as unknown as typeof fetch;

      const reply = await runGeminiAssistant({
        prompt: "Spent 750 at Domino's on 4417",
        apiKey: 'AIzaTestKey',
        runtimeData,
        enabledCardIds,
        userCards: [power, axis],
        transactions: [],
        capAdjustments: [],
        todayYmd: '2026-12-31',
        fetchImpl: mockFetch,
      });

      // Outgoing JSON must contain generic Card 1 / Card 2 and NEVER real card names or last4
      expect(sentBodies[0]).toContain('Card 1');
      expect(sentBodies[0]).toContain('Card 2');
      expect(sentBodies[0]).not.toContain('4417');
      expect(sentBodies[0]).not.toContain('8821');
      expect(sentBodies[0]).not.toContain('Power+');
      expect(sentBodies[0]).not.toContain('Axis Bank REWARDS');

      // Mapped back to real card locally
      expect(reply.exactCardMatched).toBe(true);
      expect(reply.proposedTx?.cardId).toBe('axis');
      expect(reply.proposedTx?.cardName).toBe('Axis Bank REWARDS');

      // One-time consent gate
      expect(hasGeminiConsent()).toBe(false);
      setGeminiConsent(true);
      expect(hasGeminiConsent()).toBe(true);
      setGeminiConsent(false);
      expect(hasGeminiConsent()).toBe(false);
    } finally {
      restore();
    }
  });

  it('removes owner-specific Jio subscription copy from GeminiAssistantSheet and SettingsView', () => {
    expect(geminiSheetRaw.toLowerCase()).not.toContain('jio');
    expect(settingsViewRaw.toLowerCase()).not.toContain('jio');
    expect(settingsViewRaw).toContain('Export or import to move data');
    expect(geminiSheetRaw).toContain('Before using Gemini Assistant');
  });

  it('accurately categorizes noisy Indian bank SMS merchant strings', () => {
    const cases: Array<[string, string]> = [
      ['POS RZP*SWIGGY INSTAMART BLR IN', 'groceries'],
      ['UPI-BLINKIT GROFERS INDIA', 'groceries'],
      ['ZEPTO MARKETPLACE PVT LTD', 'groceries'],
      ['DMART AVENUE SUPERMARTS', 'groceries'],
      ['SWIGGY BANGALORE', 'food_delivery'],
      ['ZOMATO LIMITED GURGAON', 'food_delivery'],
      ['UPI-DOMINOS PIZZA', 'dining'],
      ['KFC INDIA MUMBAI', 'dining'],
      ['HPCL PETROL PUMP', 'fuel_hpcl'],
      ['IOCL INDIAN OIL STATION', 'fuel_other'],
      ['NHAI FASTAG RECHARGE', 'fastag'],
      ['IRCTC ONLINE RAILWAYS', 'railways'],
      ['UBER INDIA SYSTEMS', 'cabs_transit'],
      ['INDIGO AIRLINES', 'travel'],
      ['BOOKMYSHOW MOVIES', 'movies'],
      ['NETFLIX.COM MUMBAI', 'subscriptions'],
      ['APOLLO PHARMACY CHENNAI', 'health'],
      ['BESCOM ELECTRICITY BILL', 'utilities'],
      ['AIRTEL BROADBAND', 'recharge'],
      ['MAX FASHION MUMBAI', 'apparel'],
      ['ZUDIO WESTSIDE PUNE', 'apparel'],
      ['POLICYBAZAAR INSURANCE', 'insurance'],
      ['AMAZON PAY INDIA', 'shopping'],
      ['NOBROKER RENT', 'avoid_rent'],
    ];
    for (const [merchant, expectedCat] of cases) {
      const hit = classifyMerchantCategory(merchant, catalog.categories);
      expect(hit?.categoryId, `Merchant: ${merchant}`).toBe(expectedCat);
    }
  });
});
