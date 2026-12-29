import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { buildBackupPayload, exportTransactionsCsv, parseBackupText } from './backup';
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
import {
  BACKUP_PBKDF2_ITERATIONS,
  BACKGROUND_AUTO_LOCK_MS,
  PIN_PBKDF2_ITERATIONS,
  decryptBackupJson,
  encryptBackupJson,
  hashPin,
  isValidPin,
  shouldAutoLockOnResume,
  verifyPin,
} from './crypto';
import {
  computeTimingHint,
  getCardCycleStatus,
  getDueDateForStatement,
  getInterestFreeDays,
  getStatementCycleForDate,
  getTodayYmdIST,
} from './cycles';
import { formatPaise, paiseToRupees, roundPaisa, rupeesToPaise } from './format';
import { generateCardRemindersIcs } from './ics';
import {
  computeInsightsSummary,
  computeLimitGroupUtilisation,
  computeTransactionRewardEstimates,
  deriveLedgerCapUsage,
} from './ledger';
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

describe('Phase B: Billing cycles, ledger, utilisation, cap meters, timing hint, insights, ICS, and backup', () => {
  it('computes billing cycles for days 1, 15, 28, 29, 30, 31 across leap years and Dec->Jan boundaries', () => {
    // IST midnight edge: 18:45 UTC on Dec 19 is 00:15 IST on Dec 20
    expect(getTodayYmdIST(new Date('2026-12-19T18:45:00Z'))).toBe('2026-12-20');

    // Day 15 with dueDay earlier than billingDay (15 -> due 4 next month) across Dec->Jan
    const decBeforeStmt = getStatementCycleForDate('2026-12-10', 15, 4);
    expect(decBeforeStmt.cycleStart).toBe('2026-11-16');
    expect(decBeforeStmt.cycleEnd).toBe('2026-12-15');
    expect(decBeforeStmt.dueDate).toBe('2027-01-04');

    const decAfterStmt = getStatementCycleForDate('2026-12-20', 15, 4);
    expect(decAfterStmt.cycleStart).toBe('2026-12-16');
    expect(decAfterStmt.cycleEnd).toBe('2027-01-15');
    expect(decAfterStmt.dueDate).toBe('2027-02-04');

    // Billing on 1st with dueDay 20 (same month)
    const day1 = getStatementCycleForDate('2026-12-10', 1, 20);
    expect(day1.cycleStart).toBe('2026-12-02');
    expect(day1.cycleEnd).toBe('2027-01-01');
    expect(day1.dueDate).toBe('2027-01-20');

    // Billing on 28th, 29th, 30th, 31st in leap vs non-leap February
    expect(getStatementCycleForDate('2024-02-15', 31, 20).statementDate).toBe('2024-02-29'); // leap year
    expect(getStatementCycleForDate('2026-02-15', 31, 20).statementDate).toBe('2026-02-28'); // non-leap
    expect(getStatementCycleForDate('2026-02-15', 30, 20).statementDate).toBe('2026-02-28');
    expect(getStatementCycleForDate('2024-02-15', 29, 20).statementDate).toBe('2024-02-29');
    expect(getStatementCycleForDate('2026-02-15', 28, 20).statementDate).toBe('2026-02-28');
    expect(getDueDateForStatement('2026-12-31', 20)).toBe('2027-01-20');

    // Interest-free days: buying on statement day (15th) vs day after (16th)
    expect(getInterestFreeDays('2026-01-15', 15, 4)).toBe(20); // Jan 15 -> Feb 4
    expect(getInterestFreeDays('2026-01-16', 15, 4)).toBe(47); // Jan 16 -> Mar 4
    const status = getCardCycleStatus('2027-01-01', 15, 4);
    expect(status.nextDueDate).toBe('2027-01-04');
    expect(status.daysUntilDue).toBe(3);
  });

  it('derives shared limitGroup utilisation, warns at 30% & 80%, and stays silent below 30%', () => {
    const gx = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'goldx')!,
      { id: 'gx', limitPaise: rupeesToPaise(100000), limitGroup: 'goldx', openingBalancePaise: rupeesToPaise(10000) }
    );
    const gxu = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'goldx_upi')!,
      { id: 'gxu', limitPaise: rupeesToPaise(100000), limitGroup: 'goldx' }
    );

    const makeTx = (id: string, cardId: string, type: Transaction['type'], amountRs: number): Transaction => ({
      id,
      cardId,
      type,
      amount: rupeesToPaise(amountRs),
      date: '2026-12-10',
      merchant: 'Test',
      categoryId: 'shopping',
      note: '',
      channel: 'online',
      rewardEstimate: 0,
      bestCardId: cardId,
      bestReward: 0,
      createdAt: 1,
      updatedAt: 1,
    });

    // Opening 10k + 15k spend = 25k -> 25% -> zero warning
    let util = computeLimitGroupUtilisation([gx, gxu], [makeTx('1', 'gx', 'spend', 15000)]);
    expect(util[0].warningLevel).toBe('none');
    expect(util[0].warningMessage).toBeUndefined();

    // Add 20k on virtual GoldX UPI - 10k payment -> combined = 35k (35% -> soft warning)
    util = computeLimitGroupUtilisation([gx, gxu], [
      makeTx('1', 'gx', 'spend', 15000),
      makeTx('2', 'gxu', 'spend', 20000),
      makeTx('3', 'gx', 'payment', 10000),
    ]);
    // wait: 10k opening + 15k + 20k - 10k = 35k -> 35%
    expect(util[0].outstandingPaise).toBe(rupeesToPaise(35000));
    expect(util[0].warningLevel).toBe('soft');
    expect(util[0].warningMessage).toContain('can lower your credit score');

    // Push above 80% -> strong warning
    util = computeLimitGroupUtilisation([gx, gxu], [
      makeTx('1', 'gx', 'spend', 40000),
      makeTx('2', 'gxu', 'spend', 35000),
    ]);
    expect(util[0].outstandingPaise).toBe(rupeesToPaise(85000));
    expect(util[0].warningLevel).toBe('strong');
  });

  it('fills cap meters from the ledger and resets cleanly on card statement date (incl. custom 31st -> Feb 28/29)', () => {
    const customVisa = createCustomUserCard({
      nickname: 'Dining Visa',
      issuer: 'Test',
      network: 'Visa',
      form: 'physical',
      last4: '4417',
      theme: { from: '#12151C', to: '#232B24', accent: '#C6F432' },
      limitPaise: rupeesToPaise(80000),
      billingDay: 31,
      dueDay: 20,
      annualFeePaise: 0,
      supports: ['swipe', 'online'],
      rules: {
        baseRate: 1.5,
        overrides: [{ categoryId: 'dining', rate: 5, capSpendRupees: 1000 }],
      },
    });
    const rt = buildRuntimeCardsData(catalogData, [customVisa]);
    const capId = rt.runtimeData.caps[0].id;

    const febDining: Transaction = {
      id: 'tx_feb',
      cardId: customVisa.id,
      type: 'spend',
      amount: rupeesToPaise(1000),
      date: '2026-02-20',
      merchant: 'Cafe',
      categoryId: 'dining',
      note: '',
      channel: 'swipe',
      rewardEstimate: 5000,
      bestCardId: customVisa.id,
      bestReward: 5000,
      createdAt: 1,
      updatedAt: 1,
    };

    // On Feb 25 (same Feb 1..28 cycle), cap is ₹1,000 filled
    const febUsage = deriveLedgerCapUsage(
      rt.runtimeData.caps,
      rt.runtimeData.categories,
      [customVisa],
      [febDining],
      [],
      '2026-02-25'
    );
    expect(febUsage[capId]).toBe(1000);

    // On Mar 1 (after Feb 28 statement date), cycle resets to 0
    const marUsage = deriveLedgerCapUsage(
      rt.runtimeData.caps,
      rt.runtimeData.categories,
      [customVisa],
      [febDining],
      [],
      '2026-03-01'
    );
    expect(marUsage[capId]).toBe(0);
  });

  it('computes missed rewards when non-winner is logged and aggregates Insights correctly', () => {
    const power = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'power')!,
      { id: 'power', limitPaise: rupeesToPaise(100000), billingDay: 15, dueDay: 4, feeWaiverSpendPaise: rupeesToPaise(150000) }
    );
    const goldx = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'goldx')!,
      { id: 'goldx', limitPaise: rupeesToPaise(100000), billingDay: 20, dueDay: 10 }
    );
    const rt = buildRuntimeCardsData(catalogData, [power, goldx]);

    const est = computeTransactionRewardEstimates({
      runtimeData: rt.runtimeData,
      enabledCardIds: rt.enabledCardIds,
      userCards: [power, goldx],
      existingTransactions: [],
      capAdjustments: [],
      cardId: 'goldx',
      type: 'spend',
      amountPaise: rupeesToPaise(3000),
      dateYmd: '2026-12-10',
      merchant: 'Blinkit',
      categoryId: 'groceries',
      channel: 'online',
    });

    // Power+: 5% on 2000 (100) + 0.5% on 1000 (5) = ₹105; GoldX: 1% on 3000 = ₹30 -> missed ₹75
    expect(est.bestCardId).toBe('power');
    expect(est.rewardEstimate).toBe(3000);
    expect(est.bestReward).toBe(10500);
    expect(est.missedPaise).toBe(7500);

    const tx: Transaction = {
      id: 'tx_groc',
      cardId: 'goldx',
      type: 'spend',
      amount: rupeesToPaise(3000),
      date: '2026-12-10',
      merchant: 'Blinkit',
      categoryId: 'groceries',
      note: 'Forgot Power+',
      channel: 'online',
      rewardEstimate: est.rewardEstimate,
      bestCardId: est.bestCardId,
      bestReward: est.bestReward,
      createdAt: 1,
      updatedAt: 1,
    };

    const insights = computeInsightsSummary([power, goldx], [tx], catalogData.categories, '2026-12-12');
    expect(insights.totalCycleSpendPaise).toBe(300000);
    expect(insights.totalRewardEarnedPaise).toBe(3000);
    expect(insights.totalRewardMissedPaise).toBe(7500);
    expect(insights.byCategory[0]?.category.id).toBe('groceries');
    expect(insights.perCard.find((r) => r.card.id === 'power')?.feeWaiverText).toBe(
      '₹0 of ₹1,50,000 toward fee waiver'
    );
  });

  it('shows interest-free timing hint only at >= ₹5,000 when a close card benefits after statement reset', () => {
    const goldx = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'goldx')!,
      { id: 'goldx', billingDay: 25, dueDay: 10 }
    );
    const millennia = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'millennia')!,
      { id: 'millennia', billingDay: 15, dueDay: 4 }
    );
    const rt = buildRuntimeCardsData(catalogData, [goldx, millennia]);
    const res = rankCards({
      data: rt.runtimeData,
      categoryId: 'shopping',
      channel: 'online',
      amount: 6000,
      enabledCardIds: rt.enabledCardIds,
    });

    // Winner is GoldX (1%), Millennia is 0.375% (within 1%!), today is Dec 12 (Millennia stmt Dec 15 -> due Feb 4 if bought Dec 16 = 50d vs GoldX 29d = +21d!)
    const hint = computeTimingHint({
      rankResult: res,
      userCards: [goldx, millennia],
      amountRupees: 6000,
      todayYmd: '2026-12-12',
    });
    expect(hint).toContain('Buy after the 15th with Millennia for');
    expect(hint).toContain('more interest-free days');

    // Never triggers under ₹5,000
    expect(
      computeTimingHint({
        rankResult: res,
        userCards: [goldx, millennia],
        amountRupees: 4000,
        todayYmd: '2026-12-12',
      })
    ).toBeNull();
  });

  it('generates valid ICS monthly calendar reminders and exports/imports JSON & CSV cleanly', () => {
    const card = createCustomUserCard({
      nickname: 'Main Visa',
      issuer: 'HDFC',
      network: 'Visa',
      form: 'physical',
      last4: '4417',
      theme: { from: '#12151C', to: '#232B24', accent: '#C6F432' },
      limitPaise: 8000000,
      billingDay: 15,
      dueDay: 4,
      annualFeePaise: 0,
      supports: ['swipe', 'online'],
      rules: { baseRate: 1.5, overrides: [] },
    });

    const ics = generateCardRemindersIcs(card, '2026-12-10');
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('RRULE:FREQ=MONTHLY;INTERVAL=1');
    expect(ics).toContain('TRIGGER:-P2D');
    expect(ics).toContain('Main Visa (•••• 4417)');

    const tx: Transaction = {
      id: 'tx_bkp',
      cardId: card.id,
      type: 'spend',
      amount: 50000,
      date: '2026-12-10',
      merchant: 'Amazon',
      categoryId: 'shopping',
      note: 'Cable',
      channel: 'online',
      rewardEstimate: 750,
      bestCardId: card.id,
      bestReward: 750,
      createdAt: 1,
      updatedAt: 1,
    };

    const payload = buildBackupPayload({
      cards: [card],
      transactions: [tx],
      capAdjustments: [],
      settings: {
        version: 1,
        enabledCards: {},
        capUsage: {},
        resetDays: {},
        channelByMerchant: {},
        recents: [],
        pins: [],
        customAliases: { zuca: 'dining' },
        unmatchedSearches: [],
        theme: 'dark',
        installHintDismissed: true,
      },
    });
    const preview = parseBackupText(JSON.stringify(payload));
    expect(preview.valid).toBe(true);
    expect(preview.cardsCount).toBe(1);
    expect(preview.transactionsCount).toBe(1);

    const csv = exportTransactionsCsv([tx], [card], catalogData.categories);
    expect(csv).toContain('Main Visa,4417,spend,Amazon');
    expect(csv).toContain('500.00,7.50');
  });
});

describe('Phase D: App lock PBKDF2 PIN, auto-lock timeout, and AES-GCM encrypted backup', () => {
  it('hashes and verifies 4-to-6 digit PINs with salted PBKDF2 and rejects wrong PINs', async () => {
    expect(isValidPin('123')).toBe(false);
    expect(isValidPin('1234')).toBe(true);
    expect(isValidPin('123456')).toBe(true);
    expect(isValidPin('1234567')).toBe(false);
    expect(isValidPin('12ab')).toBe(false);

    const h1 = await hashPin('4417');
    const h2 = await hashPin('4417');
    expect(h1.iterations).toBeGreaterThanOrEqual(PIN_PBKDF2_ITERATIONS);
    expect(h1.saltHex).not.toBe(h2.saltHex);
    expect(h1.hashHex).not.toBe(h2.hashHex);

    expect(await verifyPin('4417', h1)).toBe(true);
    expect(await verifyPin('4418', h1)).toBe(false);
    expect(await verifyPin('abcd', h1)).toBe(false);
  });

  it('auto-locks after 1 minute in the background only when PIN lock is enabled', () => {
    const start = 1_700_000_000_000;
    expect(BACKGROUND_AUTO_LOCK_MS).toBe(60_000);
    expect(shouldAutoLockOnResume(start, start + 59_999, true)).toBe(false);
    expect(shouldAutoLockOnResume(start, start + 60_000, true)).toBe(true);
    expect(shouldAutoLockOnResume(start, start + 120_000, false)).toBe(false);
    expect(shouldAutoLockOnResume(null, start + 120_000, true)).toBe(false);
  });

  it('encrypts and decrypts backup payloads with AES-GCM/PBKDF2 >= 300k iterations and refuses wrong passphrases', async () => {
    const card = createCustomUserCard({
      nickname: 'Secret Visa',
      issuer: 'HDFC',
      network: 'Visa',
      form: 'physical',
      last4: '4417',
      theme: { from: '#12151C', to: '#232B24', accent: '#C6F432' },
      limitPaise: 8000000,
      billingDay: 15,
      dueDay: 4,
      annualFeePaise: 0,
      supports: ['swipe', 'online'],
      rules: { baseRate: 1.5, overrides: [] },
    });

    const payload = buildBackupPayload({
      cards: [card],
      transactions: [],
      capAdjustments: [],
      settings: {
        version: 1,
        enabledCards: {},
        capUsage: {},
        resetDays: {},
        channelByMerchant: {},
        recents: [],
        pins: [],
        customAliases: { chai: 'dining' },
        unmatchedSearches: [],
        theme: 'dark',
        installHintDismissed: true,
        privacyMode: true,
      },
    });

    const encrypted = await encryptBackupJson(payload, 'correct horse 4417', BACKUP_PBKDF2_ITERATIONS);
    expect(encrypted.encrypted).toBe(true);
    expect(encrypted.kdf).toBe('PBKDF2');
    expect(encrypted.iterations).toBeGreaterThanOrEqual(300_000);
    expect(encrypted.ciphertext).not.toContain('Secret Visa');

    const preview = parseBackupText(JSON.stringify(encrypted));
    expect(preview.valid).toBe(true);
    expect(preview.isEncrypted).toBe(true);

    const decrypted = await decryptBackupJson(encrypted as unknown as Record<string, unknown>, 'correct horse 4417');
    expect(decrypted.cards).toHaveLength(1);
    expect(decrypted.cards[0].last4).toBe('4417');
    expect(decrypted.settings.customAliases).toEqual({ chai: 'dining' });

    await expect(
      decryptBackupJson(encrypted as unknown as Record<string, unknown>, 'wrong-passphrase')
    ).rejects.toThrow(/Wrong passphrase/);
  });
});
