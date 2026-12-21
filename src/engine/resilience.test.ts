import { afterEach, describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import searchJson from '../../public/data/search_data.json';
import { createCustomUserCard } from './cardsModel';
import { rankCards } from './rank';
import { buildSearchIndex, searchWithIndex } from './search';
import type { CardsData, SearchData } from './types';
import {
  sanitizeCapAdjustment,
  sanitizeCustomAliases,
  sanitizeSavedDestinationList,
  sanitizeTransaction,
  sanitizeUserCard,
} from './validate';
import { ErrorBoundary } from '../components/ErrorBoundary';
import {
  loadDbSnapshot,
  putCapAdjustment,
  putTransaction,
  putUserCard,
  resetMemoryDbForTests,
  saveInitialMigration,
} from '../state/db';
import { loadState, STORAGE_KEY } from '../state/storage';

const catalogData = cardsJson as CardsData;
const searchData = searchJson as SearchData;

function installMockLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  (globalThis as unknown as { window?: { localStorage: typeof mockStorage } }).window = {
    localStorage: mockStorage,
  };
  return store;
}

describe('Part 0: State validation, missing categories & error recovery', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
    resetMemoryDbForTests();
  });

  it('drops malformed pins, recents, aliases, capUsage, and appLock from localStorage while keeping valid entries', () => {
    const store = installMockLocalStorage({
      [STORAGE_KEY]: JSON.stringify({
        version: 1,
        enabledCards: { goldx: true, badBool: 'yes', '': true },
        capUsage: {
          valid_cap: { used: 500, cycleKey: '2026-12' },
          bad_neg: { used: -10, cycleKey: '2026-12' },
          bad_shape: null,
        },
        resetDays: { goldx: 15, badDay: 99 },
        channelByMerchant: { Kirana: 'upi', Corrupt: 'crypto' },
        recents: [
          { label: 'Blinkit', categoryId: 'groceries', defaultChannel: 'online' },
          { label: '', categoryId: 'groceries', defaultChannel: 'online' },
          null,
          42,
        ],
        pins: [
          { label: 'Zomato', categoryId: 'food_delivery', defaultChannel: 'weird' },
          { label: 'Broken' },
        ],
        customAliases: { chai: 'dining', '': 'bad', num: 123 },
        unmatchedSearches: ['shop1', '', null, 55, 'shop2'],
        theme: 'invalid_theme',
        appLock: { enabled: true, saltHex: 'abc', hashHex: '', iterations: 10 },
      }),
    });

    const loaded = loadState(['axis', 'goldx']);
    expect(loaded.enabledCards).toEqual({ axis: true, goldx: true });
    expect(loaded.capUsage).toEqual({ valid_cap: { used: 500, cycleKey: '2026-12' } });
    expect(loaded.resetDays).toEqual({ axis: 1, goldx: 15 });
    expect(loaded.channelByMerchant).toEqual({ Kirana: 'upi' });
    expect(loaded.recents).toHaveLength(1);
    expect(loaded.recents[0].label).toBe('Blinkit');
    expect(loaded.pins).toHaveLength(1);
    expect(loaded.pins[0].defaultChannel).toBe('online');
    expect(loaded.customAliases).toEqual({ chai: 'dining' });
    expect(loaded.unmatchedSearches).toEqual(['shop1', 'shop2']);
    expect(loaded.theme).toBe('system');
    expect(loaded.appLock).toBeUndefined();

    // Corrupt JSON does not throw
    store.set(STORAGE_KEY, '{corrupt json!!!');
    expect(loadState(['goldx']).pins).toEqual([]);
  });

  it('drops invalid IndexedDB cards, transactions and capAdjustments cleanly and stamps missing updatedAt', async () => {
    expect(sanitizeUserCard(null)).toBeNull();
    expect(sanitizeUserCard({ id: '', nickname: 'X', limit: 0, annualFee: 0, active: true })).toBeNull();
    expect(
      sanitizeUserCard({ id: 'c1', nickname: 'BadLimit', limit: Number.NaN, annualFee: 0, active: true })
    ).toBeNull();
    expect(
      sanitizeTransaction({
        id: 't1',
        cardId: 'c1',
        type: 'spend',
        amount: -50,
        date: '2026-12-20',
        merchant: 'Shop',
        categoryId: 'groceries',
        channel: 'online',
      })
    ).toBeNull();
    expect(sanitizeCapAdjustment({ capId: 'c1', cycleKey: '', usedPaise: 100 })).toBeNull();

    const validCard = createCustomUserCard({
      id: 'c_valid',
      nickname: 'Valid Card',
      issuer: 'HDFC',
      network: 'Visa',
      form: 'physical',
      theme: { from: '#111111', to: '#222222', accent: '#3DF2A6' },
      limitPaise: 500000,
      annualFeePaise: 0,
      supports: ['swipe', 'online'],
      rules: { baseRate: 1, overrides: [] },
    });
    // Strip updatedAt on a copy to verify createdAt backfill
    const withoutUpdated = { ...validCard } as Record<string, unknown>;
    delete withoutUpdated.updatedAt;
    const repaired = sanitizeUserCard(withoutUpdated);
    expect(repaired?.updatedAt).toBe(validCard.createdAt);

    resetMemoryDbForTests();
    await saveInitialMigration([validCard], [], []);
    // Inject corrupt records directly into memoryDb via cast tests + valid tx
    await putUserCard({ id: 'corrupt_card' } as unknown as typeof validCard);
    await putTransaction({
      id: 'tx_valid',
      cardId: 'c_valid',
      type: 'spend',
      amount: 10000,
      date: '2026-12-20',
      merchant: 'Blinkit',
      categoryId: 'groceries',
      note: '',
      channel: 'online',
      rewardEstimate: 100,
      bestCardId: 'c_valid',
      bestReward: 100,
      createdAt: 1000,
      updatedAt: 1000,
    });
    await putTransaction({ id: 'tx_bad', amount: 'not-a-number' } as unknown as Parameters<
      typeof putTransaction
    >[0]);
    await putCapAdjustment({ capId: 'cap_bad', usedPaise: Number.NaN } as unknown as Parameters<
      typeof putCapAdjustment
    >[0]);

    const snap = await loadDbSnapshot();
    expect(snap.cards.map((c) => c.id)).toEqual(['c_valid']);
    expect(snap.transactions.map((t) => t.id)).toEqual(['tx_valid']);
    expect(snap.capAdjustments).toEqual([]);
  });

  it('resetViewStateOnly clears pins, recents, aliases and search history without touching cards or transactions', async () => {
    installMockLocalStorage();
    const card = createCustomUserCard({
      id: 'keep_me',
      nickname: 'Keep Visa',
      issuer: 'ICICI',
      network: 'Visa',
      form: 'physical',
      theme: { from: '#111111', to: '#222222', accent: '#3DF2A6' },
      limitPaise: 500000,
      annualFeePaise: 0,
      supports: ['online'],
      rules: { baseRate: 1.5, overrides: [] },
    });
    await saveInitialMigration([card], [], [
      {
        id: 'keep_tx',
        cardId: 'keep_me',
        type: 'spend',
        amount: 25000,
        date: '2026-12-20',
        merchant: 'Zomato',
        categoryId: 'food_delivery',
        note: '',
        channel: 'online',
        rewardEstimate: 375,
        bestCardId: 'keep_me',
        bestReward: 375,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ]);

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        enabledCards: { keep_me: true },
        capUsage: {},
        resetDays: { keep_me: 15 },
        channelByMerchant: { Kirana: 'upi' },
        recents: [{ label: 'Blinkit', categoryId: 'groceries', defaultChannel: 'online' }],
        pins: [{ label: 'Zomato', categoryId: 'food_delivery', defaultChannel: 'online' }],
        customAliases: { chai: 'dining' },
        unmatchedSearches: ['unknownshop'],
        theme: 'dark',
        privacyMode: true,
        installHintDismissed: true,
      })
    );

    const boundary = new ErrorBoundary({ children: null });
    boundary.setState({ hasError: true });
    boundary.handleResetViewData();

    const afterState = loadState(['keep_me']);
    expect(afterState.pins).toEqual([]);
    expect(afterState.recents).toEqual([]);
    expect(afterState.customAliases).toEqual({});
    expect(afterState.unmatchedSearches).toEqual([]);
    expect(afterState.channelByMerchant).toEqual({});
    expect(afterState.theme).toBe('dark');
    expect(afterState.privacyMode).toBe(true);

    const snap = await loadDbSnapshot();
    expect(snap.cards.map((c) => c.id)).toEqual(['keep_me']);
    expect(snap.transactions.map((t) => t.id)).toEqual(['keep_tx']);
  });

  it('handles missing or unknown categories safely in rankCards and searchWithIndex instead of throwing', () => {
    const res = rankCards({
      data: catalogData,
      categoryId: 'nonexistent_category_xyz',
      channel: 'online',
    });
    expect(res.status).toBe('not_found');
    expect(res.winner).toBeNull();
    expect(res.headline).toBe('Not found');

    const idx = buildSearchIndex(catalogData, searchData);
    const searchRes = searchWithIndex(idx, 'brokenword', {
      customAliases: { brokenword: 'nonexistent_category_xyz' },
    });
    expect(searchRes.hits).toEqual([]);
    expect(searchRes.unmatched).toBe(true);

    expect(sanitizeSavedDestinationList([{ label: 'OK', categoryId: 'dining' }, null])).toHaveLength(1);
    expect(sanitizeCustomAliases({ ok: 'dining', bad: null })).toEqual({ ok: 'dining' });
  });
});
