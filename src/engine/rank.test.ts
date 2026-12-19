import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { getActiveCapUsage, getCycleKey, rolloverCaps } from './caps';
import { getChannelsForMerchant } from './channel';
import { formatIndianNumber, roundPaisa } from './format';
import { rankCards } from './rank';
import { searchDestinations } from './search';
import type { CardsData, Channel } from './types';

const data = cardsJson as CardsData;

function rankMerchant(
  merchantName: string,
  channel: Channel,
  amount?: number,
  usedByCapGroup: Record<string, number> = {}
) {
  const merchant = data.merchants.find((m) => m.name === merchantName);
  if (!merchant) throw new Error(`Merchant not found: ${merchantName}`);
  return rankCards({
    data,
    categoryId: merchant.category,
    channel,
    amount,
    usedByCapGroup,
    merchantName: merchant.name,
  });
}

describe('Acceptance tests from BUILD_PROMPT.md', () => {
  it('Blinkit | online | 600 | none -> power 30.00, goldx 6.00, millennia 2.25, axis 1.92', () => {
    const res = rankMerchant('Blinkit', 'online', 600);
    expect(res.status).toBe('ok');
    expect(res.ranked.map((r) => [r.card.id, roundPaisa(r.reward)])).toEqual([
      ['power', 30.0],
      ['goldx', 6.0],
      ['millennia', 2.25],
      ['axis', 1.92],
    ]);
    expect(res.ranked[1].alsoVirtualCard?.id).toBe('goldx_upi');
  });

  it('Blinkit | online | 3000 | none -> power 105.00, goldx 30.00', () => {
    const res = rankMerchant('Blinkit', 'online', 3000);
    expect(res.ranked.slice(0, 2).map((r) => [r.card.id, roundPaisa(r.reward)])).toEqual([
      ['power', 105.0],
      ['goldx', 30.0],
    ]);
  });

  it('Blinkit | online | 3000 | power_grocery_utility 2000 -> goldx 30.00, power 15.00', () => {
    const res = rankMerchant('Blinkit', 'online', 3000, {
      power_grocery_utility: 2000,
    });
    expect(res.ranked.slice(0, 2).map((r) => [r.card.id, roundPaisa(r.reward)])).toEqual([
      ['goldx', 30.0],
      ['power', 15.0],
    ]);
  });

  it('Zomato | online | 500 | none -> millennia 6.25 (assumed), goldx 5.00', () => {
    const res = rankMerchant('Zomato', 'online', 500);
    expect(res.ranked.slice(0, 2).map((r) => [r.card.id, roundPaisa(r.reward), r.rule.conf])).toEqual([
      ['millennia', 6.25, 'assumed'],
      ['goldx', 5.0, 'assumed'],
    ]);
  });

  it('Clothing store | swipe | 8000 | none -> axis 227.20, goldx 80.00', () => {
    const res = rankMerchant('Clothing store', 'swipe', 8000);
    expect(res.ranked.slice(0, 2).map((r) => [r.card.id, roundPaisa(r.reward)])).toEqual([
      ['axis', 227.2],
      ['goldx', 80.0],
    ]);
  });

  it('Clothing store | swipe | 9000 | axis_apparel 6000 -> goldx 90.00, axis 57.60', () => {
    const res = rankMerchant('Clothing store', 'swipe', 9000, {
      axis_apparel: 6000,
    });
    expect(res.ranked.slice(0, 2).map((r) => [r.card.id, roundPaisa(r.reward)])).toEqual([
      ['goldx', 90.0],
      ['axis', 57.6],
    ]);
  });

  it('Kirana | upi | 500 | none -> goldx_upi 5.00, power 2.50', () => {
    const res = rankMerchant('Kirana', 'upi', 500);
    expect(res.ranked.map((r) => [r.card.id, roundPaisa(r.reward)])).toEqual([
      ['goldx_upi', 5.0],
      ['power', 2.5],
    ]);
  });

  it('Kirana | upi | 80 | none -> both zero: Below the minimum, pay by bank UPI', () => {
    const res = rankMerchant('Kirana', 'upi', 80);
    expect(res.status).toBe('none');
    expect(res.allBelowMinTxn).toBe(true);
    expect(res.headline).toBe('Below the minimum, pay by bank UPI');
    expect(res.zeroCards.map((z) => z.card.id)).toEqual(['goldx_upi', 'power']);
  });

  it('Kirana | swipe | 400 | none -> goldx 4.00, power 2.00, millennia 1.50, axis 1.28', () => {
    const res = rankMerchant('Kirana', 'swipe', 400);
    expect(res.ranked.map((r) => [r.card.id, roundPaisa(r.reward)])).toEqual([
      ['goldx', 4.0],
      ['power', 2.0],
      ['millennia', 1.5],
      ['axis', 1.28],
    ]);
  });

  it('Electricity bill | online | 1600 | none -> power 80.00, millennia 2.00', () => {
    const res = rankMerchant('Electricity bill', 'online', 1600);
    expect(res.ranked.map((r) => [r.card.id, roundPaisa(r.reward)])).toEqual([
      ['power', 80.0],
      ['millennia', 2.0],
    ]);
  });

  it('Rent | upi | 6000 | none -> stop state (avoid), no winner', () => {
    const res = rankMerchant('Rent', 'upi', 6000);
    expect(res.status).toBe('avoid');
    expect(res.winner).toBeNull();
  });

  it('HPCL pump | swipe | 6000 | none -> power 300.00 and perk about HP Pay', () => {
    const res = rankMerchant('HPCL pump', 'swipe', 6000);
    expect(res.winner?.card.id).toBe('power');
    expect(roundPaisa(res.winner?.reward ?? 0)).toBe(300.0);
    expect(res.perks.some((p) => p.id === 'power_hppay' && p.text.includes('HP Pay'))).toBe(true);
  });

  it('Petrol pump | swipe | 1000 | none -> no card earns', () => {
    const res = rankMerchant('Petrol pump', 'swipe', 1000);
    expect(res.status).toBe('none');
    expect(res.headline).toBe('No card earns here');
  });

  it('MakeMyTrip | online | 8000 | none -> millennia 100.00 (assumed), goldx 80.00', () => {
    const res = rankMerchant('MakeMyTrip', 'online', 8000);
    expect(res.ranked.slice(0, 2).map((r) => [r.card.id, roundPaisa(r.reward), r.rule.conf])).toEqual([
      ['millennia', 100.0, 'assumed'],
      ['goldx', 80.0, 'confirmed'],
    ]);
  });

  it('IRCTC | online | 1000 | none -> goldx 10.00 (assumed), power 5.00', () => {
    const res = rankMerchant('IRCTC', 'online', 1000);
    expect(res.ranked.slice(0, 2).map((r) => [r.card.id, roundPaisa(r.reward), r.rule.conf])).toEqual([
      ['goldx', 10.0, 'assumed'],
      ['power', 5.0, 'assumed'],
    ]);
  });

  it('Amazon | online | 2000 | none -> goldx 20.00, power 10.00, millennia 7.50, axis 6.40', () => {
    const res = rankMerchant('Amazon', 'online', 2000);
    expect(res.ranked.map((r) => [r.card.id, roundPaisa(r.reward)])).toEqual([
      ['goldx', 20.0],
      ['power', 10.0],
      ['millennia', 7.5],
      ['axis', 6.4],
    ]);
  });

  it('Uni Store | online | 1000 | none -> goldx 50.00 (assumed)', () => {
    const res = rankMerchant('Uni Store', 'online', 1000);
    expect(res.ranked.map((r) => [r.card.id, roundPaisa(r.reward), r.rule.conf])).toEqual([
      ['goldx', 50.0, 'assumed'],
    ]);
  });

  it('Abroad purchase | online | 10000 | none -> no card earns; axis shown as Unknown', () => {
    const res = rankMerchant('Abroad purchase', 'online', 10000);
    expect(res.status).toBe('none');
    expect(res.unknownCards.map((u) => u.card.id)).toEqual(['axis']);
  });

  it('Zomato | upi | 500 | none -> goldx_upi 5.00 (assumed), power 2.50', () => {
    const res = rankMerchant('Zomato', 'upi', 500);
    expect(res.ranked.map((r) => [r.card.id, roundPaisa(r.reward), r.rule.conf])).toEqual([
      ['goldx_upi', 5.0, 'assumed'],
      ['power', 2.5, 'confirmed'],
    ]);
  });
});

describe('Engine extras: formatting, wallet toggle, caps rollover, fuzzy search', () => {
  it('formats Indian grouping correctly', () => {
    expect(formatIndianNumber(100000)).toBe('1,00,000');
    expect(formatIndianNumber(227.2, true)).toBe('227.20');
  });

  it('excludes disabled cards immediately', () => {
    const enabled = new Set(['axis', 'millennia', 'goldx', 'goldx_upi']); // power off
    const res = rankCards({
      data,
      categoryId: 'groceries',
      channel: 'online',
      amount: 600,
      enabledCardIds: enabled,
    });
    expect(res.winner?.card.id).toBe('goldx');
  });

  it('computes billing cycle keys and rolls over stale caps', () => {
    expect(getCycleKey(new Date('2026-12-17'), 1)).toBe('2026-12');
    expect(getCycleKey(new Date('2026-12-10'), 15)).toBe('2026-11');
    expect(getCycleKey(new Date('2026-12-15'), 15)).toBe('2026-12');

    const usage = {
      power_grocery_utility: { used: 1500, cycleKey: '2026-11' },
      axis_apparel: { used: 3000, cycleKey: '2026-12' },
    };
    const active = getActiveCapUsage(data.caps, usage, { power: 1, axis: 1 }, new Date('2026-12-17'));
    expect(active.power_grocery_utility).toBe(0);
    expect(active.axis_apparel).toBe(3000);

    const rolled = rolloverCaps(data.caps, usage, { power: 1, axis: 1 }, new Date('2026-12-17'));
    expect(rolled.power_grocery_utility).toEqual({ used: 0, cycleKey: '2026-12' });
    expect(rolled.axis_apparel).toEqual({ used: 3000, cycleKey: '2026-12' });
  });

  it('finds merchants with typos and partial words', () => {
    const zomtao = searchDestinations(data, 'zomtao');
    expect(zomtao[0]?.label).toBe('Zomato');

    const elec = searchDestinations(data, 'bescom');
    expect(elec[0]?.label).toBe('Electricity bill');

    const limited = searchDestinations(data, 'a');
    expect(limited.length).toBeLessThanOrEqual(6);
  });

  it('defaults shop merchants to upi and remembers chosen channel per merchant', () => {
    const kirana = data.merchants.find((m) => m.name === 'Kirana');
    const blinkit = data.merchants.find((m) => m.name === 'Blinkit');
    expect(kirana).toBeDefined();
    expect(blinkit).toBeDefined();

    // Shop defaults to UPI when upi is supported, with swipe as card fallback
    expect(getChannelsForMerchant(kirana!)).toEqual({
      cardChannel: 'swipe',
      activeChannel: 'upi',
    });

    // App defaults to online
    expect(getChannelsForMerchant(blinkit!)).toEqual({
      cardChannel: 'online',
      activeChannel: 'online',
    });

    // Remembered channel overrides the default for that merchant
    expect(
      getChannelsForMerchant(kirana!, { Kirana: 'swipe' })
    ).toEqual({
      cardChannel: 'swipe',
      activeChannel: 'swipe',
    });
  });

  it('includes winning card short name, rate, and colour accent on search suggestions', () => {
    const hits = searchDestinations(data, 'blinkit');
    expect(hits[0]?.label).toBe('Blinkit');
    expect(hits[0]?.winner).toMatchObject({
      short: 'Power+',
      rate: 5,
      accent: '#3DF2A6',
      avoid: false,
    });

    const shopHits = searchDestinations(data, 'kirana');
    expect(shopHits[0]?.label).toBe('Kirana');
    // Kirana is a shop -> defaults to UPI -> GoldX UPI 1%
    expect(shopHits[0]?.winner).toMatchObject({
      short: 'GoldX UPI',
      rate: 1,
      channel: 'upi',
      accent: '#6BFF8A',
    });
  });
});
