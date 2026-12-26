import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { computeCapNudges, pickRotatingTip } from './engagement';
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
