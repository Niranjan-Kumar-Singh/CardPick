import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import {
  buildMergedCatalog,
  buildRuntimeCardsData,
  createCustomUserCard,
  createUserCardFromCatalog,
  extractLast4,
  maskLast4,
  migrateLegacyStateToUserCards,
  needsLimitOrBillingPrompt,
} from './cardsModel';
import { formatPaise, paiseToRupees, roundPaisa, rupeesToPaise } from './format';
import { rankCards } from './rank';
import type { CardsData, CatalogExtraCard, Transaction } from './types';
import {
  deleteUserCardPermanent,
  loadDbSnapshot,
  putUserCard,
  resetMemoryDbForTests,
  saveInitialMigration,
} from '../state/db';
import type { PersistedState } from '../state/storage';

const catalogData = cardsJson as CardsData;

describe('Phase A: Card manager, migration, custom rules, last 4, and archive', () => {
  it('stores integer paise and formats rupees with Indian grouping cleanly', () => {
    expect(rupeesToPaise(80000)).toBe(8000000);
    expect(paiseToRupees(8000000)).toBe(80000);
    expect(formatPaise(1840000)).toBe('₹18,400');
    expect(formatPaise(12550, true)).toBe('₹125.50');
  });

  it('truncates pasted 16-digit card numbers down to only the last 4 digits', () => {
    expect(extractLast4('4532 1234 5678 4417')).toEqual({
      value: '4417',
      truncated: true,
    });
    expect(extractLast4('4532123456784417')).toEqual({
      value: '4417',
      truncated: true,
    });
    expect(extractLast4('4417')).toEqual({
      value: '4417',
      truncated: false,
    });
    expect(maskLast4('4417')).toBe('•••• 4417');
    expect(maskLast4('4532123456784417')).toBe('•••• 4417');
  });

  it('migrates legacy v1 localStorage state preserving disabled cards, caps, pins, and setting limit = 0', () => {
    const legacy: PersistedState = {
      version: 1,
      enabledCards: { axis: false, millennia: true, power: true, goldx: true, goldx_upi: true },
      capUsage: {
        power_grocery_utility: { used: 1200, cycleKey: '2026-12' },
      },
      resetDays: { axis: 1, millennia: 1, power: 1, goldx: 1, goldx_upi: 1 },
      channelByMerchant: { Kirana: 'swipe' },
      recents: [{ label: 'Blinkit', categoryId: 'groceries', merchantName: 'Blinkit', defaultChannel: 'online' }],
      pins: [{ label: 'Zomato', categoryId: 'food_delivery', merchantName: 'Zomato', defaultChannel: 'online' }],
      customAliases: { zuca: 'dining' },
      unmatchedSearches: ['xqzv'],
      theme: 'dark',
      installHintDismissed: true,
    };

    const migrated = migrateLegacyStateToUserCards(legacy, catalogData, 1000);
    expect(migrated.needsOnboarding).toBe(false);
    expect(migrated.userCards).toHaveLength(5);
    expect(migrated.userCards.find((c) => c.id === 'axis')?.active).toBe(false);
    expect(migrated.userCards.every((c) => c.limit === 0)).toBe(true);
    expect(migrated.userCards.every((c) => needsLimitOrBillingPrompt(c))).toBe(true);
    expect(migrated.manualCapAdjustments).toEqual([
      {
        capId: 'power_grocery_utility',
        cycleKey: '2026-12',
        usedPaise: 120000,
        updatedAt: 1000,
      },
    ]);

    const brandNew = migrateLegacyStateToUserCards(null, catalogData);
    expect(brandNew.needsOnboarding).toBe(true);
    expect(brandNew.userCards).toEqual([]);
  });

  it('builds custom card rules, enforces monthly caps, and gives parity with catalog cards', () => {
    const customVisa = createCustomUserCard({
      nickname: 'My Custom Visa',
      issuer: 'HDFC Bank',
      network: 'Visa',
      form: 'physical',
      last4: '4417',
      theme: { from: '#12151C', to: '#232B24', accent: '#C6F432' },
      limitPaise: rupeesToPaise(80000),
      billingDay: 31,
      dueDay: 20,
      annualFeePaise: rupeesToPaise(500),
      feeWaiverSpendPaise: rupeesToPaise(100000),
      supports: ['swipe', 'online'],
      rules: {
        baseRate: 1.5,
        minTxn: 100,
        pointValueRupees: 0.25,
        overrides: [
          { categoryId: 'dining', rate: 5, capSpendRupees: 1000 },
          { categoryId: 'utilities', rate: 0, noRewards: true },
        ],
      },
    });

    const { runtimeData, enabledCardIds } = buildRuntimeCardsData(catalogData, [customVisa]);

    // 5% dining up to ₹1,000
    const diningFresh = rankCards({
      data: runtimeData,
      categoryId: 'dining',
      channel: 'swipe',
      amount: 1000,
      enabledCardIds,
    });
    expect(diningFresh.winner?.card.id).toBe(customVisa.id);
    expect(roundPaisa(diningFresh.winner?.reward ?? 0)).toBe(50.0);
    expect(diningFresh.winner?.rule.conf).toBe('unverified');
    expect(diningFresh.winner?.rule.note).toContain('Entered by you, not verified');

    // Once cap of ₹1,000 is filled, drops to 1.5% base rate (₹15 on ₹1,000)
    const diningCapGroup = diningFresh.winner?.cap?.capGroup!;
    const diningCapped = rankCards({
      data: runtimeData,
      categoryId: 'dining',
      channel: 'swipe',
      amount: 1000,
      usedByCapGroup: { [diningCapGroup]: 1000 },
      enabledCardIds,
    });
    expect(roundPaisa(diningCapped.winner?.reward ?? 0)).toBe(15.0);

    // No-rewards override gives 0 reward
    const utilitiesRes = rankCards({
      data: runtimeData,
      categoryId: 'utilities',
      channel: 'online',
      amount: 1000,
      enabledCardIds,
    });
    expect(utilitiesRes.status).toBe('none');

    // Parity with catalog Millennia when entered as custom card
    const customMillennia = createCustomUserCard({
      nickname: 'Manual Millennia',
      issuer: 'IDFC FIRST',
      network: 'Visa',
      form: 'physical',
      theme: { from: '#9c2f14', to: '#e0603a', accent: '#ffd2b8' },
      limitPaise: 5000000,
      annualFeePaise: 0,
      supports: ['swipe', 'online'],
      rules: {
        baseRate: 0.375,
        overrides: [
          { categoryId: 'dining', rate: 1.25 },
          { categoryId: 'food_delivery', rate: 1.25 },
          { categoryId: 'travel', rate: 1.25 },
          { categoryId: 'railways', rate: 0.125 },
        ],
      },
    });
    const catalogMillennia = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'millennia')!,
      { id: 'cat_millennia' }
    );
    const pairRuntime = buildRuntimeCardsData(catalogData, [catalogMillennia, customMillennia]);
    const catDining = rankCards({
      data: pairRuntime.runtimeData,
      categoryId: 'dining',
      channel: 'online',
      amount: 2000,
      enabledCardIds: pairRuntime.enabledCardIds,
    });
    const rewards = catDining.ranked.map((r) => roundPaisa(r.reward));
    expect(rewards).toEqual([25, 25]);
  });

  it('archives without losing transactions, restores seamlessly, and counts deleted transactions on permanent delete', async () => {
    resetMemoryDbForTests();
    const goldx = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'goldx')!,
      { id: 'goldx_1', last4: '4417', limitPaise: 10000000 }
    );
    const tx: Transaction = {
      id: 'tx_1',
      cardId: 'goldx_1',
      type: 'spend',
      amount: 50000,
      date: '2026-12-20',
      merchant: 'Amazon',
      categoryId: 'shopping',
      note: 'Cable',
      channel: 'online',
      rewardEstimate: 500,
      bestCardId: 'goldx_1',
      bestReward: 500,
      createdAt: 1000,
      updatedAt: 1000,
    };

    await saveInitialMigration([goldx], [], [tx]);

    // Archive removes from ranking while preserving transaction
    const archived = { ...goldx, archivedAt: 2000, updatedAt: 2000 };
    await putUserCard(archived);
    let snap = await loadDbSnapshot();
    let rt = buildRuntimeCardsData(catalogData, snap.cards);
    expect(rt.runtimeData.cards).toHaveLength(0);
    expect(snap.transactions).toHaveLength(1);

    // Restore brings card and ranking back
    await putUserCard({ ...archived, archivedAt: undefined, updatedAt: 3000 });
    snap = await loadDbSnapshot();
    rt = buildRuntimeCardsData(catalogData, snap.cards);
    expect(rt.runtimeData.cards).toHaveLength(1);

    // Permanent delete removes card and reports 1 transaction deleted
    const deletedCount = await deleteUserCardPermanent('goldx_1');
    expect(deletedCount).toBe(1);
    snap = await loadDbSnapshot();
    expect(snap.cards).toHaveLength(0);
    expect(snap.transactions).toHaveLength(0);
  });

  it('merges extra catalog cards loaded from public/data without altering cards.json rates', () => {
    const extra: CatalogExtraCard = {
      id: 'sbi_cashback',
      name: 'SBI Cashback',
      short: 'SBI CB',
      network: 'Visa',
      form: 'physical',
      role: '5% online shopping',
      theme: { from: '#0b1736', to: '#1d4ed8', accent: '#93c5fd' },
      supports: ['swipe', 'online'],
      limit_group: 'sbi_cb',
      reward_currency: 'Statement cashback',
      acceptance: 'wide',
      fees: { joining: 999, annual: 999, waiver: 'Rs2 lakh spend', conf: 'confirmed' },
      notes: ['5% online cashback'],
      rates: {
        shopping: { rate: 5, conf: 'confirmed' },
      },
    };
    const merged = buildMergedCatalog(catalogData, [extra]);
    expect(merged.cards.some((c) => c.id === 'sbi_cashback')).toBe(true);
    expect(merged.categories.find((c) => c.id === 'shopping')?.rates['sbi_cashback']?.rate).toBe(5);
    // Original cards.json untouched
    expect(catalogData.cards).toHaveLength(5);
  });
});
