import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import {
  archiveEndedCycles,
  buildSmsFingerprint,
  computePeriodBreakdowns,
  deduplicateSmsTransactions,
  extractTimeHmFromSms,
} from './analytics';
import { createUserCardFromCatalog } from './cardsModel';
import type { CardsData, Transaction } from './types';

const data = cardsJson as CardsData;

function makeTx(partial: Partial<Transaction> & { id: string; cardId: string; date: string; amount: number; merchant: string }): Transaction {
  return {
    type: 'spend',
    categoryId: 'dining',
    note: '',
    channel: 'online',
    rewardEstimate: 100,
    bestCardId: partial.cardId,
    bestReward: 100,
    createdAt: 1000,
    updatedAt: 1000,
    ...partial,
  };
}

describe('Cycle archive summaries & smart SMS duplicate cleanup', () => {
  const power = createUserCardFromCatalog(data.cards.find((c) => c.id === 'power')!, {
    id: 'power',
    last4: '8821',
    billingDay: 15,
    limitPaise: 10000000,
  });
  const axis = createUserCardFromCatalog(data.cards.find((c) => c.id === 'axis')!, {
    id: 'axis',
    last4: '4417',
    billingDay: 10,
    limitPaise: 8000000,
  });

  it('extracts HH:mm IST times from SMS bodies and epoch timestamps', () => {
    expect(extractTimeHmFromSms('Rs.100 spent at Tea Shop at 02:35 PM.')).toBe('14:35');
    expect(extractTimeHmFromSms('Rs.100 spent at Tea Shop at 09:05:12.')).toBe('09:05');
    // 2026-12-29T10:00:00Z = 15:30 IST
    expect(extractTimeHmFromSms('Rs.100 spent at Tea Shop.', Date.UTC(2026, 11, 29, 10, 0))).toBe('15:30');
    expect(extractTimeHmFromSms('Rs.100 spent at Tea Shop.')).toBeUndefined();
  });

  it('auto-removes exact timestamp-matched SMS duplicates while preserving manual logs and flagging different/missing times', () => {
    const fp1015 = buildSmsFingerprint({
      cardId: 'power',
      type: 'spend',
      amountPaise: 10000,
      dateYmd: '2026-12-28',
      txTime: '10:15',
      merchant: 'Tea Shop',
    });

    const list: Transaction[] = [
      // Exact duplicate pair imported twice (same HH:mm 10:15)
      makeTx({ id: 'sms_1', cardId: 'power', date: '2026-12-28', amount: 10000, merchant: 'Tea Shop', source: 'sms', txTime: '10:15', smsFingerprint: fp1015, createdAt: 100 }),
      makeTx({ id: 'sms_2', cardId: 'power', date: '2026-12-28', amount: 10000, merchant: 'Tea Shop', source: 'sms', txTime: '10:15', smsFingerprint: fp1015, createdAt: 200 }),
      // Genuine second payment same shop/amount/day at a DIFFERENT time (17:30) -> MUST NOT auto-delete, surface for confirmation!
      makeTx({ id: 'sms_3', cardId: 'power', date: '2026-12-28', amount: 10000, merchant: 'Tea Shop', source: 'sms', txTime: '17:30', createdAt: 300 }),
      // Manual entries with identical details -> NEVER touched by SMS dedupe!
      makeTx({ id: 'man_1', cardId: 'power', date: '2026-12-28', amount: 10000, merchant: 'Tea Shop', source: 'manual', txTime: '10:15', createdAt: 400 }),
      makeTx({ id: 'man_2', cardId: 'power', date: '2026-12-28', amount: 10000, merchant: 'Tea Shop', source: 'manual', txTime: '10:15', createdAt: 500 }),
    ];

    const res = deduplicateSmsTransactions(list);
    expect(res.removedExact.map((t) => t.id)).toEqual(['sms_2']);
    expect(res.cleaned.map((t) => t.id)).toEqual(['sms_1', 'sms_3', 'man_1', 'man_2']);
    expect(res.possibleDuplicates.length).toBe(1);
    expect(res.possibleDuplicates[0].reason).toBe('different_time');
    expect(res.possibleDuplicates[0].suspect.id).toBe('sms_3');

    // Dismissing the confirmed pair hides it on future scans
    const dismissed = deduplicateSmsTransactions(res.cleaned, [res.possibleDuplicates[0].pairKey]);
    expect(dismissed.possibleDuplicates).toEqual([]);
  });

  it('archives ended billing cycles and preserves exact Day/Week/Month/Year/Card totals', () => {
    const txs: Transaction[] = [
      // Ended cycle for Power+ (billingDay 15 -> as of 2026-12-30, current cycle started 2026-12-16)
      makeTx({ id: 'old_1', cardId: 'power', date: '2026-11-20', amount: 250000, merchant: 'BigBasket', rewardEstimate: 12500, bestReward: 12500 }),
      makeTx({ id: 'old_2', cardId: 'power', date: '2026-12-05', amount: 150000, merchant: 'Swiggy', rewardEstimate: 7500, bestReward: 10000 }),
      // Active cycle for Power+
      makeTx({ id: 'cur_1', cardId: 'power', date: '2026-12-20', amount: 50000, merchant: 'Dominos', rewardEstimate: 2500, bestReward: 2500 }),
      // Ended cycle for Axis (billingDay 10 -> current cycle started 2026-12-11)
      makeTx({ id: 'old_3', cardId: 'axis', date: '2025-12-01', amount: 100000, merchant: 'Zudio', rewardEstimate: 2000, bestReward: 2000 }),
    ];

    const arch = archiveEndedCycles([power, axis], txs, [], '2026-12-30');
    expect(arch.archivedTxCount).toBe(3);
    expect(arch.archivedCyclesCount).toBe(2);
    expect(arch.nextTransactions.map((t) => t.id)).toEqual(['cur_1']);
    expect(arch.nextArchives.length).toBe(2);

    const breakdowns = computePeriodBreakdowns([power, axis], arch.nextTransactions, arch.nextArchives);
    expect(breakdowns.totalLifetimeSpendPaise).toBe(550000);
    expect(breakdowns.totalArchivedSpendPaise).toBe(500000);
    expect(breakdowns.totalArchivedTxCount).toBe(3);

    // Year-wise
    expect(breakdowns.byYear.find((y) => y.key === '2026')?.spendPaise).toBe(450000);
    expect(breakdowns.byYear.find((y) => y.key === '2025')?.spendPaise).toBe(100000);

    // Month-wise
    expect(breakdowns.byMonth.find((m) => m.key === '2026-12')?.spendPaise).toBe(200000);
    expect(breakdowns.byMonth.find((m) => m.key === '2026-11')?.spendPaise).toBe(250000);

    // Card-wise
    expect(breakdowns.byCard.find((c) => c.cardId === 'power')?.totalSpendPaise).toBe(450000);
    expect(breakdowns.byCard.find((c) => c.cardId === 'power')?.archivedSpendPaise).toBe(400000);
    expect(breakdowns.byCard.find((c) => c.cardId === 'power')?.activeSpendPaise).toBe(50000);
    expect(breakdowns.byCard.find((c) => c.cardId === 'axis')?.totalSpendPaise).toBe(100000);
  });
});
