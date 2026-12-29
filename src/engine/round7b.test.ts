import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { createUserCardFromCatalog } from './cardsModel';
import {
  computeCapNudges,
  getCapCardMissingStatementDate,
  getFeeWaiverProgress,
  hasUnsyncedSyncChanges,
  pickRotatingTip,
} from './engagement';
import { formatDisplayPaise, formatDisplayRupees } from './format';
import type { CardsData } from './types';

const data = cardsJson as CardsData;

describe('Round 7 Part B: Cap nudges and rotating tips', () => {
  it('shows cap nudge only when a cap is over 50% used or fewer than 5 days from reset, max 2 nudges', () => {
    const enabledAll = new Set(['power', 'axis', 'goldx']);

    // Low usage (10%) and far from reset (billing day 1, today Dec 10) -> no nudge
    const quiet = computeCapNudges({
      caps: data.caps,
      data,
      enabledCardIds: enabledAll,
      activeCapUsage: { power_grocery_utility: 250, axis_apparel: 500 },
      resetDaysMap: { power: 1, axis: 1 },
      todayYmd: '2026-12-10',
    });
    expect(quiet).toEqual([]);

    // Over 50% used -> nudge shown with exact remaining amount & rate
    const overHalf = computeCapNudges({
      caps: data.caps,
      data,
      enabledCardIds: enabledAll,
      activeCapUsage: { power_grocery_utility: 1500 },
      resetDaysMap: { power: 1, axis: 1 },
      todayYmd: '2026-12-10',
    });
    expect(overHalf.length).toBeGreaterThanOrEqual(1);
    expect(overHalf[0].text).toContain('left');
    expect(overHalf[0].text).toContain('Power+');
    // Must not duplicate "at 5%" when the cap label already includes it
    expect(overHalf[0].text.match(/at 5%/g)?.length ?? 0).toBeLessThanOrEqual(1);

    // Low usage (0%) but < 5 days from reset (billing day 1, today Dec 29) -> nudge appears, max 2
    const nearReset = computeCapNudges({
      caps: data.caps,
      data,
      enabledCardIds: enabledAll,
      activeCapUsage: {},
      resetDaysMap: { power: 1, axis: 1, goldx: 1 },
      todayYmd: '2026-12-29',
    });
    expect(nearReset.length).toBeLessThanOrEqual(2);
    expect(nearReset.length).toBeGreaterThan(0);
  });

  it('picks rotating tips from active cards and respects 7-day dismissal window', () => {
    const enabled = { power: true, goldx: false, goldx_upi: false, millennia: false, axis: false };
    const nowMs = Date.parse('2026-12-25T10:00:00Z');
    const tip1 = pickRotatingTip({
      data,
      enabledCards: enabled,
      activeCapUsage: {},
      nowMs,
    });
    expect(tip1).not.toBeNull();
    expect(tip1!.text).toContain('Power+');

    // Dismissing tip1 suppresses it for 7 days
    const tip2 = pickRotatingTip({
      data,
      enabledCards: enabled,
      activeCapUsage: {},
      dismissedTipKeys: { [tip1!.key]: nowMs },
      nowMs: nowMs + 86_400_000,
    });
    expect(tip2?.key).not.toBe(tip1!.key);
  });
});

describe('Round 8 Part C: honest cap nudges, consistent currency formatting, fee waiver, and unsynced chip', () => {
  it('hides cap nudges and (Nd left) for cards without a statement date set', () => {
    const enabledAll = new Set(['power', 'axis', 'goldx']);
    const powerCard = createUserCardFromCatalog(
      data.cards.find((c) => c.id === 'power')!,
      { id: 'power' }
    );
    const axisCard = createUserCardFromCatalog(
      data.cards.find((c) => c.id === 'axis')!,
      { id: 'axis', billingDay: 15 }
    );

    // Only axis has a statement date -> power cap nudge is suppressed even near reset
    const nudges = computeCapNudges({
      caps: data.caps,
      data,
      enabledCardIds: enabledAll,
      activeCapUsage: { power_grocery_utility: 1900, axis_apparel: 4500 },
      resetDaysMap: { power: 1, axis: 15 },
      todayYmd: '2026-12-29',
      cardsWithStatementDate: new Set(['axis']),
    });
    expect(nudges.every((n) => !n.capId.startsWith('power'))).toBe(true);
    expect(nudges.some((n) => n.capId === 'axis_apparel')).toBe(true);

    // No card with statement date -> zero nudges, no "(Nd left)"
    const none = computeCapNudges({
      caps: data.caps,
      data,
      enabledCardIds: enabledAll,
      activeCapUsage: { power_grocery_utility: 1900, axis_apparel: 4500 },
      resetDaysMap: { power: 1, axis: 1 },
      todayYmd: '2026-12-29',
      cardsWithStatementDate: new Set(),
    });
    expect(none).toEqual([]);

    const missing = getCapCardMissingStatementDate(data.caps, enabledAll, [powerCard, axisCard]);
    expect(missing?.id).toBe('power');
  });

  it('formats >= ₹100 as whole Indian-grouped rupees and < ₹100 with two decimals when fractional', () => {
    expect(formatDisplayRupees(102.4)).toBe('₹102');
    expect(formatDisplayRupees(102.6)).toBe('₹103');
    expect(formatDisplayRupees(6000)).toBe('₹6,000');
    expect(formatDisplayRupees(200000)).toBe('₹2,00,000');
    expect(formatDisplayRupees(3.84)).toBe('₹3.84');
    expect(formatDisplayRupees(3.8)).toBe('₹3.80');
    expect(formatDisplayRupees(60)).toBe('₹60');
    expect(formatDisplayPaise(10240)).toBe('₹102');
    expect(formatDisplayPaise(384)).toBe('₹3.84');
  });

  it('uses clear rupee progress wording for fee waiver and Fee waived when reached', () => {
    const axisCard = createUserCardFromCatalog(
      data.cards.find((c) => c.id === 'axis')!,
      { id: 'axis' }
    );
    const withWaiver = { ...axisCard, feeWaiverSpend: 20000000 }; // ₹2,00,000

    expect(getFeeWaiverProgress(withWaiver, 600000)).toEqual({
      pct: 3,
      label: '₹6,000 of ₹2,00,000 toward fee waiver',
    });
    expect(getFeeWaiverProgress(withWaiver, 20000000)).toEqual({
      pct: 100,
      label: 'Fee waived',
    });
  });

  it('shows Not backed up only when sync is enabled and there are unsynced changes', () => {
    const card = createUserCardFromCatalog(data.cards[0]!, { id: 'goldx' });
    const oldCard = { ...card, updatedAt: 1000 };
    const newCard = { ...card, updatedAt: 5000 };

    // Sync disabled -> never show
    expect(
      hasUnsyncedSyncChanges({
        syncEnabled: false,
        hasUnsyncedFlag: true,
        lastSyncedAt: 1000,
        cards: [newCard],
        transactions: [],
        capAdjustments: [],
      })
    ).toBe(false);

    // Sync enabled and all records older than lastSyncedAt -> hidden
    expect(
      hasUnsyncedSyncChanges({
        syncEnabled: true,
        hasUnsyncedFlag: false,
        lastSyncedAt: 2000,
        cards: [oldCard],
        transactions: [],
        capAdjustments: [],
      })
    ).toBe(false);

    // Sync enabled and record newer than lastSyncedAt -> show
    expect(
      hasUnsyncedSyncChanges({
        syncEnabled: true,
        hasUnsyncedFlag: false,
        lastSyncedAt: 2000,
        cards: [newCard],
        transactions: [],
        capAdjustments: [],
      })
    ).toBe(true);
  });
});
