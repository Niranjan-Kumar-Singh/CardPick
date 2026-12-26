import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import searchJson from '../../public/data/search_data.json';
import {
  buildRuntimeCardsData,
  createUserCardFromCatalog,
  migrateLegacyStateToUserCards,
  needsLimitOrBillingPrompt,
} from './cardsModel';
import { computeInsightsSummary } from './ledger';
import {
  computeHomePersonalization,
  getHomeSummaryState,
  shouldShowBackupReminder,
} from './personalize';
import { getNoEarnLabel, rankCards } from './rank';
import { buildSearchIndex, searchWithIndex } from './search';
import type { CardsData, SearchData } from './types';
import type { PersistedState } from '../state/storage';

const catalogData = cardsJson as CardsData;
const searchData = searchJson as SearchData;

describe('Round 5: Multi-user defaults, zero-card UX, personalization & catalog fees', () => {
  it('shows add-card guidance with zero cards and strips rates/card names from search & summary', () => {
    const rt = buildRuntimeCardsData(catalogData, []);
    expect(rt.runtimeData.cards).toHaveLength(0);
    expect(rt.enabledCardIds.size).toBe(0);

    // Every result screen with zero cards tells user to add a card, never "No card earns here"
    for (const categoryId of ['groceries', 'dining', 'fuel_other', 'avoid_rent', 'international']) {
      const res = rankCards({
        data: rt.runtimeData,
        categoryId,
        channel: 'online',
        enabledCardIds: rt.enabledCardIds,
      });
      expect(res.noActiveCards).toBe(true);
      expect(res.winner).toBeNull();
      expect(res.headline).toBe('Add a card to see which one to use');
      expect(res.headline).not.toContain('No card earns');
    }

    // Search suggestions carry names/categories only with no winner card or rate
    const idx = buildSearchIndex(rt.runtimeData, searchData);
    const blinkit = searchWithIndex(idx, 'blinkit', { enabledCardIds: rt.enabledCardIds });
    expect(blinkit.hits[0]?.label).toBe('Blinkit');
    expect(blinkit.hits[0]?.winner).toBeUndefined();

    // Home personalization is null when zero active cards
    expect(computeHomePersonalization(rt.runtimeData, [], {})).toBeNull();

    // Summary strip differentiates 0 cards vs cards with 0 spend vs spend > 0
    expect(getHomeSummaryState(0, undefined)).toEqual({
      mode: 'no-cards',
      text: 'Add a card to start tracking',
    });

    const oneCard = createUserCardFromCatalog(catalogData.cards[0]!);
    const emptyInsights = computeInsightsSummary([oneCard], [], catalogData.categories);
    expect(getHomeSummaryState(1, emptyInsights)).toEqual({
      mode: 'no-spend',
      text: 'No spend yet this cycle',
    });
  });

  it('personalizes Home line, dots, Quick picks & UPI correctly for a RuPay-only user', () => {
    const power = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'power')!,
      { id: 'power' }
    );
    const rt = buildRuntimeCardsData(catalogData, [power]);
    const p = computeHomePersonalization(rt.runtimeData, [power], { power: true })!;

    expect(p.memoryLine).toBe('Unsure? Use Power+. Shop QR? Use Power+.');
    expect(p.dots).toHaveLength(1); // Only 1 card -> Home hides dot row
    expect(p.memoryLine).not.toMatch(/GoldX|Millennia|Axis/);

    const idx = buildSearchIndex(rt.runtimeData, searchData);
    const kirana = searchWithIndex(idx, 'kirana', { enabledCardIds: rt.enabledCardIds });
    expect(kirana.hits[0]?.winner?.short).toBe('Power+');
    expect(kirana.hits[0]?.winner?.rate).toBe(0.5);

    const upiRes = rankCards({
      data: rt.runtimeData,
      categoryId: 'local_shops',
      channel: 'upi',
      enabledCardIds: rt.enabledCardIds,
    });
    expect(upiRes.winner?.card.id).toBe('power');
    expect(upiRes.ranked.every((r) => r.card.id === 'power')).toBe(true);
  });

  it('personalizes Home line, dots, Quick picks & UPI correctly for a Visa-only user without UPI', () => {
    const millennia = createUserCardFromCatalog(
      catalogData.cards.find((c) => c.id === 'millennia')!,
      { id: 'millennia' }
    );
    const rt = buildRuntimeCardsData(catalogData, [millennia]);
    const p = computeHomePersonalization(rt.runtimeData, [millennia], { millennia: true })!;

    expect(p.memoryLine).toBe('Unsure? Use Millennia.');
    expect(p.memoryLine).not.toContain('Shop QR');
    expect(p.memoryLine).not.toMatch(/GoldX|Power\+|Axis/);
    expect(p.dots).toHaveLength(1);
    expect(p.dots[0]).toMatchObject({ short: 'Millennia', bestCategory: 'dining' });

    const idx = buildSearchIndex(rt.runtimeData, searchData);
    const zomato = searchWithIndex(idx, 'zomato', { enabledCardIds: rt.enabledCardIds });
    expect(zomato.hits[0]?.winner?.short).toBe('Millennia');
    expect(zomato.hits[0]?.winner?.rate).toBe(1.25);

    // Kirana defaults to UPI -> no UPI card owned -> No card earns cleanly without mentioning GoldX/Power+
    const kirana = searchWithIndex(idx, 'kirana', { enabledCardIds: rt.enabledCardIds });
    expect(kirana.hits[0]?.winner?.none).toBe(true);
    expect(kirana.hits[0]?.winner?.short).toBe('No card earns here. Pay by bank UPI.');
  });

  it('shows multi-card labeled dots (including Millennia: dining) and generic fallback copy', () => {
    const allUserCards = catalogData.cards.map((c) =>
      createUserCardFromCatalog(c, { id: c.id })
    );
    const rt = buildRuntimeCardsData(catalogData, allUserCards);
    const enabledMap = Object.fromEntries(allUserCards.map((c) => [c.id, true]));
    const p = computeHomePersonalization(rt.runtimeData, allUserCards, enabledMap)!;

    expect(p.dots).toHaveLength(5);
    expect(p.dots.find((d) => d.cardId === 'millennia')).toMatchObject({
      short: 'Millennia',
      bestCategory: 'dining',
    });
    expect(p.memoryLine).toBe('Unsure? Use GoldX. Shop QR? Use GoldX UPI.');
    expect(getNoEarnLabel('international')).toBe('No card earns here. Check forex fees before paying.');
    expect(getNoEarnLabel('international')).not.toMatch(/GoldX|Millennia/);
  });

  it('restores Axis REWARDS catalog fee to ₹1,000 unverified and keeps catalog unchanged when editing owned card', () => {
    const axisCatalog = catalogData.cards.find((c) => c.id === 'axis')!;
    expect(axisCatalog.fees.joining).toBe(1000);
    expect(axisCatalog.fees.annual).toBe(1000);
    expect(axisCatalog.fees.conf).toBe('unverified');
    expect(axisCatalog.notes.join(' ').toLowerCase()).not.toContain('currently waived');

    // New user adding from catalog gets ₹1,000 prefilled and can override to ₹0 without touching catalog
    const added = createUserCardFromCatalog(axisCatalog);
    expect(added.annualFee).toBe(100000);
    const edited = { ...added, annualFee: 0 };
    const rt = buildRuntimeCardsData(catalogData, [edited]);
    expect(rt.runtimeData.cards[0].fees.annual).toBe(0);
    expect(catalogData.cards.find((c) => c.id === 'axis')?.fees.annual).toBe(1000);

    // Original owner legacy migration keeps annualFee 0 + anniversary note
    const legacyState: PersistedState = {
      version: 1,
      enabledCards: { axis: true },
      capUsage: {},
      resetDays: { axis: 1 },
      channelByMerchant: {},
      recents: [],
      pins: [],
      customAliases: {},
      unmatchedSearches: [],
      theme: 'dark',
      installHintDismissed: false,
    };
    const migrated = migrateLegacyStateToUserCards(legacyState, catalogData);
    const ownerAxis = migrated.userCards.find((c) => c.id === 'axis')!;
    expect(ownerAxis.annualFee).toBe(0);
    expect(ownerAxis.notes).toContain('Waived. Check at your card anniversary.');
    expect(catalogData.cards.find((c) => c.id === 'axis')?.fees.annual).toBe(1000);
  });

  it('gates backup reminder banner until tx >= 1 and 3+ days of use, respecting 30-day cooldown', () => {
    const day = 86400 * 1000;
    const t0 = 1_000_000;
    const noLimitCard = createUserCardFromCatalog(catalogData.cards[0]!, { limitPaise: 0 });
    expect(needsLimitOrBillingPrompt(noLimitCard)).toBe(true);
    expect(shouldShowBackupReminder(0, [noLimitCard], undefined, t0 + 5 * day, t0)).toBe(false);

    const withLimitCard = createUserCardFromCatalog(catalogData.cards[0]!, {
      limitPaise: 5000000,
      billingDay: 15,
    });
    expect(needsLimitOrBillingPrompt(withLimitCard)).toBe(false);
    // Limit alone without a transaction never shows the banner
    expect(shouldShowBackupReminder(0, [withLimitCard], undefined, t0 + 5 * day, t0)).toBe(false);
    // Logged transaction but under 3 days of use never shows the banner
    expect(shouldShowBackupReminder(1, [withLimitCard], undefined, t0 + 2 * day, t0)).toBe(false);
    // Logged transaction and 3+ days of use shows the banner
    expect(shouldShowBackupReminder(1, [withLimitCard], undefined, t0 + 3 * day, t0)).toBe(true);
    // Respects 30-day cooldown after backup/dismiss
    expect(shouldShowBackupReminder(1, [noLimitCard], t0 + 3 * day, t0 + 10 * day, t0)).toBe(false);
    expect(shouldShowBackupReminder(1, [noLimitCard], t0 + 3 * day, t0 + 34 * day, t0)).toBe(true);
  });
});
