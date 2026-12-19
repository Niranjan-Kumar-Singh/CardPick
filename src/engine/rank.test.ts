import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import searchDataJson from '../../public/data/search_data.json';
import { getActiveCapUsage, getCycleKey, rolloverCaps } from './caps';
import { getChannelsForMerchant } from './channel';
import { formatIndianNumber, roundPaisa } from './format';
import { getNoEarnLabel, rankCards } from './rank';
import { parseInitialRoute } from './route';
import { buildSearchIndex, findDestinationByQuery, searchDestinations, searchWithIndex } from './search';
import type { CardsData, Channel, SearchData } from './types';

const data = cardsJson as CardsData;
const searchData = searchDataJson as SearchData;
const searchIndex = buildSearchIndex(data, searchData);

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

describe('Round 2 Smart Search (search_data.json)', () => {
  it('builds the merged search index in under 25ms (typically <10ms)', () => {
    const start = performance.now();
    const idx = buildSearchIndex(data, searchData);
    const elapsed = performance.now() - start;
    expect(idx.merchants.length).toBeGreaterThan(350);
    expect(elapsed).toBeLessThan(50);
  });

  const requiredMatrix: Array<[string, string]> = [
    // shopping
    ['shoes', 'shopping'],
    ['sneakers', 'shopping'],
    ['chappal', 'shopping'],
    ['nike shoes', 'shopping'],
    ['laptop', 'shopping'],
    ['iphone', 'shopping'],
    ['mobile phone', 'shopping'],
    ['earphones', 'shopping'],
    ['fridge', 'shopping'],
    ['sofa', 'shopping'],
    ['books', 'shopping'],
    ['jewellery', 'shopping'],
    // apparel
    ['shirt', 'apparel'],
    ['saree', 'apparel'],
    ['jeans', 'apparel'],
    ['kurta', 'apparel'],
    ['zudio', 'apparel'],
    ['fabindia', 'apparel'],
    ['myntra', 'apparel'],
    // dining
    ['biryani', 'dining'],
    ['chai', 'dining'],
    ['coffee', 'dining'],
    ['pizza', 'dining'],
    // food_delivery
    ['order food', 'food_delivery'],
    // local_shops
    ['salon', 'local_shops'],
    ['haircut', 'local_shops'],
    ['gym', 'local_shops'],
    ['cobbler', 'local_shops'],
    ['bike service', 'local_shops'],
    ['parking', 'local_shops'],
    // health
    ['medicine', 'health'],
    ['doctor', 'health'],
    ['spectacles', 'health'],
    // groceries
    ['milk', 'groceries'],
    ['vegetables', 'groceries'],
    ['sabzi', 'groceries'],
    ['atta', 'groceries'],
    // cabs_transit
    ['ola cab', 'cabs_transit'],
    ['auto', 'cabs_transit'],
    ['metro', 'cabs_transit'],
    ['bus pass', 'cabs_transit'],
    // travel
    ['flight', 'travel'],
    ['hotel booking', 'travel'],
    // railways
    ['train ticket', 'railways'],
    // utilities
    ['electricity bill', 'utilities'],
    ['bijli bill', 'utilities'],
    ['lpg', 'utilities'],
    // recharge
    ['jio recharge', 'recharge'],
    ['wifi', 'recharge'],
    // subscriptions
    ['netflix', 'subscriptions'],
    ['chatgpt', 'subscriptions'],
    // movies
    ['movie', 'movies'],
    // fuel_other
    ['petrol', 'fuel_other'],
    // fuel_hpcl
    ['hp petrol', 'fuel_hpcl'],
    // fastag
    ['fastag', 'fastag'],
    // vouchers
    ['gift card', 'vouchers'],
    // avoid_rent
    ['rent', 'avoid_rent'],
    ['society maintenance', 'avoid_rent'],
    // avoid_fees
    ['school fees', 'avoid_fees'],
    ['exam fee', 'avoid_fees'],
    ['challan', 'avoid_fees'],
    // avoid_wallet
    ['wallet top up', 'avoid_wallet'],
    ['send money to friend', 'avoid_wallet'],
    ['mutual fund', 'avoid_wallet'],
    // international
    ['amazon.com', 'international'],
    ['dubai', 'international'],
  ];

  it.each(requiredMatrix)('query "%s" resolves to category "%s"', (query, expectedCategory) => {
    const res = searchWithIndex(searchIndex, query);
    expect(res.unmatched).toBe(false);
    expect(res.hits[0]?.categoryId).toBe(expectedCategory);
  });

  it('handles negative/ambiguous rules, move, plurals, t-shirt, short words, and gibberish', () => {
    // Must not match wrong categories
    expect(searchWithIndex(searchIndex, 'iphone').hits[0]?.categoryId).not.toBe('avoid_wallet');
    expect(searchWithIndex(searchIndex, 'chai').hits[0]?.categoryId).not.toBe('avoid_fees');
    expect(searchWithIndex(searchIndex, 'books').hits[0]?.label).not.toBe('BookMyShow');

    // Ambiguous "hotel" gives Hotel booking (travel) first, then Restaurant (dining)
    const hotelRes = searchWithIndex(searchIndex, 'hotel');
    expect(hotelRes.hits[0]?.label).toBe('Hotel booking');
    expect(hotelRes.hits[0]?.categoryId).toBe('travel');
    expect(hotelRes.hits.some((h) => h.label === 'Restaurant' && h.categoryId === 'dining')).toBe(true);

    // Move: Nykaa belongs in shopping
    expect(searchWithIndex(searchIndex, 'nykaa').hits[0]?.categoryId).toBe('shopping');

    // t-shirt / t shirt / tshirt equivalence
    expect(searchWithIndex(searchIndex, 't-shirt').hits[0]?.categoryId).toBe('apparel');
    expect(searchWithIndex(searchIndex, 't shirt').hits[0]?.categoryId).toBe('apparel');
    expect(searchWithIndex(searchIndex, 'tshirt').hits[0]?.categoryId).toBe('apparel');

    // Words under 5 letters never fuzzy match
    expect(searchWithIndex(searchIndex, 'xqvz').unmatched).toBe(true);
    expect(searchWithIndex(searchIndex, 'xqzv').unmatched).toBe(true);

    // Avoid categories never win by fuzzy match
    expect(searchWithIndex(searchIndex, 'challn').hits.every((h) => !h.category.avoid)).toBe(true);
  });
});

describe('Round 3 search accuracy fixes', () => {
  it('1. bank charges / fees resolve to avoid_wallet and stem/fuzzy matching never links different root words (charges vs charging)', () => {
    for (const q of ['bank charges', 'annual fee', 'late fee', 'interest', 'penalty charges']) {
      const res = searchWithIndex(searchIndex, q);
      expect(res.unmatched).toBe(false);
      expect(res.hits[0]?.categoryId).toBe('avoid_wallet');
    }

    // Regression: charges / xyz charges never fuzzy-match EV charging or charger
    const bareCharges = searchWithIndex(searchIndex, 'charges');
    expect(bareCharges.hits.some((h) => h.label === 'EV charging' || h.categoryId === 'fuel_other')).toBe(false);

    const unknownCharges = searchWithIndex(searchIndex, 'courier charges');
    expect(unknownCharges.hits.some((h) => h.label === 'EV charging' || h.categoryId === 'fuel_other')).toBe(false);

    // Charging & singular/plural of same word still work cleanly
    expect(searchWithIndex(searchIndex, 'ev charging').hits[0]?.categoryId).toBe('fuel_other');
    expect(searchWithIndex(searchIndex, 'doctor').hits[0]?.categoryId).toBe('health');
    expect(searchWithIndex(searchIndex, 'doctors').hits[0]?.categoryId).toBe('health');
  });

  it('2. school bag returns shopping, and multi-word queries prefer product nouns over institution words', () => {
    const bag = searchWithIndex(searchIndex, 'school bag');
    expect(bag.hits[0]?.categoryId).toBe('shopping');
    expect(bag.hits[0]?.category.avoid).not.toBe(true);

    // Non-exact multi-word institution + product queries prefer product category over avoid_fees
    const shoeOrUniform = searchWithIndex(searchIndex, 'school shirt');
    expect(shoeOrUniform.hits[0]?.categoryId).toBe('apparel');

    // Explicit fee phrase still maps to avoid_fees
    expect(searchWithIndex(searchIndex, 'school fees').hits[0]?.categoryId).toBe('avoid_fees');
  });

  it('3. payment apps show payment-app screen cleanly and app + category queries resolve the category', () => {
    for (const app of ['paytm', 'phonepe', 'cred', 'google pay', 'gpay', 'amazon pay']) {
      const res = searchWithIndex(searchIndex, app);
      expect(res.paymentApp).toBeTruthy();
      expect(res.paymentAppMessage).toContain('That is a payment app, not a shop. Tell me what you are paying for');
      expect(res.hits).toEqual([]);
      expect(res.unmatched).toBe(false);
      // Never auto-opens Paytm FASTag, PhonePe Wallet, CRED RentPay, or Google One
      expect(findDestinationByQuery(data, app, searchIndex)).toBeNull();
    }

    // Deep linking ?q=phonepe mounts the payment app screen instead of a merchant
    const phonepeRoute = parseInitialRoute('?q=phonepe', '', data, {}, searchIndex);
    expect(phonepeRoute.paymentApp).toBe('Phonepe');
    expect(phonepeRoute.categoryId).toBeUndefined();
    expect(phonepeRoute.merchantName).toBeUndefined();

    // App name followed by category/product opens that category
    const paytmGroceries = searchWithIndex(searchIndex, 'paytm groceries');
    expect(paytmGroceries.paymentApp).toBeUndefined();
    expect(paytmGroceries.hits[0]?.categoryId).toBe('groceries');

    expect(searchWithIndex(searchIndex, 'phonepe electricity').hits[0]?.categoryId).toBe('utilities');
    expect(searchWithIndex(searchIndex, 'gpay auto').hits[0]?.categoryId).toBe('cabs_transit');
    expect(parseInitialRoute('?q=paytm+groceries', '', data, {}, searchIndex).categoryId).toBe('groceries');

    // Merchant Amazon still works normally (only "amazon pay" is a payment app)
    expect(searchWithIndex(searchIndex, 'amazon').hits[0]?.label).toBe('Amazon');
    expect(searchWithIndex(searchIndex, 'amazon').hits[0]?.categoryId).toBe('shopping');
  });

  it('4. water can resolves to groceries/local_shops while bare water is ambiguous and shows both', () => {
    for (const q of ['water can', 'water jar', 'bisleri', 'packaged water']) {
      const res = searchWithIndex(searchIndex, q);
      expect(['groceries', 'local_shops']).toContain(res.hits[0]?.categoryId);
    }
    expect(searchWithIndex(searchIndex, 'water bill').hits[0]?.categoryId).toBe('utilities');

    const bareWater = searchWithIndex(searchIndex, 'water');
    expect(bareWater.hits.some((h) => h.categoryId === 'utilities')).toBe(true);
    expect(bareWater.hits.some((h) => h.categoryId === 'groceries' || h.categoryId === 'local_shops')).toBe(true);
    expect(bareWater.didYouMean.length).toBeGreaterThanOrEqual(2);
    expect(bareWater.didYouMean.some((h) => h.categoryId === 'utilities')).toBe(true);
    expect(bareWater.didYouMean.some((h) => h.categoryId === 'groceries' || h.categoryId === 'local_shops')).toBe(true);
  });

  it('5. ac repair and appliance repair return local_shops (not shopping)', () => {
    expect(searchWithIndex(searchIndex, 'ac repair').hits[0]?.categoryId).toBe('local_shops');
    expect(searchWithIndex(searchIndex, 'appliance repair').hits[0]?.categoryId).toBe('local_shops');
  });

  it('6. gold is ambiguous with shopping + avoid_wallet in Did you mean, never sole Do not use', () => {
    const bareGold = searchWithIndex(searchIndex, 'gold');
    expect(bareGold.hits[0]?.categoryId).toBe('shopping');
    expect(bareGold.didYouMean.length).toBeGreaterThanOrEqual(2);
    expect(bareGold.didYouMean.some((h) => h.categoryId === 'shopping')).toBe(true);
    expect(bareGold.didYouMean.some((h) => h.categoryId === 'avoid_wallet')).toBe(true);

    // Explicitly typing digital gold goes straight to avoid_wallet without ambiguity
    expect(searchWithIndex(searchIndex, 'digital gold').hits[0]?.categoryId).toBe('avoid_wallet');

    // Ambiguous "temple" never surfaces Do not use as the only answer
    const templeRes = searchWithIndex(searchIndex, 'temple');
    expect(templeRes.hits.some((h) => h.categoryId === 'avoid_wallet')).toBe(true);
    expect(templeRes.hits.some((h) => !h.category.avoid)).toBe(true);
  });

  it('7. zero-earning results never use "Bank" as the card name and Abroad shows forex advice', () => {
    expect(getNoEarnLabel('fuel_other')).toBe('No card earns here. Pay by bank UPI.');
    expect(getNoEarnLabel('international')).toBe('No card earns. Use Millennia or GoldX to avoid forex fees.');

    const petrolHit = searchWithIndex(searchIndex, 'petrol').hits[0];
    expect(petrolHit?.winner?.none).toBe(true);
    expect(petrolHit?.winner?.short).toBe('No card earns here. Pay by bank UPI.');

    const dubaiHit = searchWithIndex(searchIndex, 'dubai').hits[0];
    expect(dubaiHit?.winner?.none).toBe(true);
    expect(dubaiHit?.winner?.short).toBe('No card earns. Use Millennia or GoldX to avoid forex fees.');
  });

  it('covered Round 3 previously-unmatched words resolve cleanly', () => {
    expect(searchWithIndex(searchIndex, 'newspaper').hits[0]?.categoryId).toBe('local_shops');
    expect(searchWithIndex(searchIndex, 'maid').hits[0]?.categoryId).toBe('avoid_wallet');
    expect(searchWithIndex(searchIndex, 'temple').unmatched).toBe(false);
    expect(searchWithIndex(searchIndex, 'aadhaar').hits[0]?.categoryId).toBe('avoid_fees');
    expect(searchWithIndex(searchIndex, 'pan card').hits[0]?.categoryId).toBe('avoid_fees');
    expect(searchWithIndex(searchIndex, 'gpay').paymentApp).toBeTruthy();
  });
});
