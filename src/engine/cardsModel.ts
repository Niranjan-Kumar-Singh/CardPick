import type { CapAdjustmentEntry, CapDef, CardDef, CardNetwork, CardsData, CatalogExtraCard, CategoryDef, CustomCardRules, RateRule, UserCard } from './types';
import type { PersistedState } from '../state/storage';

export interface CardPalette {
  id: string;
  name: string;
  from: string;
  to: string;
  accent: string;
}

export const CARD_PALETTES: CardPalette[] = [
  { id: 'obsidian', name: 'Graphite Gold', from: '#12151C', to: '#232B24', accent: '#C6F432' },
  { id: 'emerald', name: 'Emerald', from: '#07140F', to: '#0F6B4A', accent: '#5DF2B0' },
  { id: 'cobalt', name: 'Cobalt', from: '#0B1736', to: '#1D4ED8', accent: '#93C5FD' },
  { id: 'crimson', name: 'Crimson', from: '#3B1117', to: '#9F2B23', accent: '#FFB49A' },
  { id: 'plum', name: 'Plum', from: '#260E2C', to: '#7B1FA2', accent: '#F48FB1' },
  { id: 'amber', name: 'Bronze', from: '#24180B', to: '#8A5218', accent: '#FCD34D' },
];

export const ALL_NETWORKS: CardNetwork[] = ['Visa', 'Mastercard', 'RuPay', 'Amex', 'Diners'];

/** Normalize network strings (e.g. "American Express" from cards.json) into CardNetwork. */
export function normalizeNetwork(network: string): CardNetwork {
  const n = network.toLowerCase();
  if (n.includes('american') || n.includes('amex')) return 'Amex';
  if (n.includes('master')) return 'Mastercard';
  if (n.includes('rupay')) return 'RuPay';
  if (n.includes('diners')) return 'Diners';
  return 'Visa';
}

/** Display friendly network name on card art and forms. */
export function formatNetworkDisplay(network: CardNetwork): string {
  return network === 'Amex' ? 'American Express' : network;
}

/** Infer card issuer name from catalog card title when not explicitly provided. */
export function inferIssuer(cardName: string): string {
  const n = cardName.toLowerCase();
  if (n.includes('axis')) return 'Axis Bank';
  if (n.includes('idfc')) return 'IDFC FIRST Bank';
  if (n.includes('bob') || n.includes('uni')) return 'BOB / Uni';
  if (n.includes('hdfc')) return 'HDFC Bank';
  if (n.includes('sbi')) return 'SBI Card';
  if (n.includes('icici')) return 'ICICI Bank';
  if (n.includes('amex') || n.includes('american express')) return 'American Express';
  return cardName.split(' ')[0] || 'Custom Bank';
}

/** Extract at most the last 4 digits from user input; flags truncation if > 4 digits pasted. */
export function extractLast4(raw: string): { value: string; truncated: boolean } {
  const digits = raw.replace(/\D/g, '');
  if (digits.length > 4) {
    return { value: digits.slice(-4), truncated: true };
  }
  return { value: digits, truncated: false };
}

/** Mask last4 cleanly on UI (e.g. "•••• 4417"). Never shows more than 4 digits. */
export function maskLast4(last4?: string): string {
  if (!last4) return '';
  const digits = last4.replace(/\D/g, '').slice(-4);
  return digits.length === 4 ? `•••• ${digits}` : digits;
}

/** Whether a card still needs a credit limit or billing day configured. */
export function needsLimitOrBillingPrompt(card: UserCard): boolean {
  return card.limit <= 0 || !card.billingDay;
}

/** Parse annual waiver rupees out of catalog waiver text when converting to initial UserCard metadata. */
export function parseWaiverSpendPaise(waiverText?: string): number | undefined {
  if (!waiverText) return undefined;
  const lakhMatch = waiverText.match(/([\d.]+)\s*lakh/i);
  if (lakhMatch) {
    const val = Number(lakhMatch[1]);
    if (Number.isFinite(val) && val > 0) return Math.round(val * 100000 * 100);
  }
  const rsMatch = waiverText.match(/(?:Rs|₹)\s?([\d,]+)/i);
  if (rsMatch) {
    const val = Number(rsMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) return Math.round(val * 100);
  }
  return undefined;
}

/** Create a UserCard from a catalog entry in cards.json / catalog.json. */
export function createUserCardFromCatalog(
  catalogCard: CardDef,
  options: {
    id?: string;
    nickname?: string;
    last4?: string;
    limitPaise?: number;
    openingBalancePaise?: number;
    billingDay?: number;
    dueDay?: number;
    annualFeePaise?: number;
    feeWaiverSpendPaise?: number;
    limitGroup?: string;
    active?: boolean;
    verifiedDate?: string;
    issuer?: string;
    notes?: string[];
  } = {},
  nowMs: number = Date.now()
): UserCard {
  const id = options.id ?? `${catalogCard.id}_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const last4Clean = options.last4 ? extractLast4(options.last4).value : undefined;
  const feeWaiverFromCatalog = parseWaiverSpendPaise(catalogCard.fees.waiver);

  return {
    id,
    catalogId: catalogCard.id,
    nickname: options.nickname?.trim() || catalogCard.name,
    short: catalogCard.short,
    issuer: options.issuer ?? inferIssuer(catalogCard.name),
    network: normalizeNetwork(catalogCard.network),
    form: catalogCard.form,
    last4: last4Clean && last4Clean.length === 4 ? last4Clean : undefined,
    theme: { ...catalogCard.theme },
    role: catalogCard.role,
    limit: Math.max(0, Math.round(options.limitPaise ?? 0)),
    openingBalance: Math.max(0, Math.round(options.openingBalancePaise ?? 0)),
    limitGroup: options.limitGroup ?? catalogCard.limit_group,
    billingDay: options.billingDay,
    dueDay: options.dueDay,
    annualFee:
      options.annualFeePaise !== undefined
        ? Math.max(0, Math.round(options.annualFeePaise))
        : Math.max(0, Math.round((catalogCard.fees.annual ?? 0) * 100)),
    feeWaiverSpend:
      options.feeWaiverSpendPaise !== undefined
        ? Math.max(0, Math.round(options.feeWaiverSpendPaise))
        : feeWaiverFromCatalog,
    supports: [...catalogCard.supports],
    acceptance: catalogCard.acceptance,
    rewardCurrency: catalogCard.reward_currency,
    verifiedDate: options.verifiedDate,
    notes: options.notes ? [...options.notes] : [...catalogCard.notes],
    active: options.active ?? true,
    createdAt: nowMs,
    updatedAt: nowMs,
  };
}

/** Create a custom UserCard with user-entered reward rules. */
export function createCustomUserCard(
  input: {
    id?: string;
    nickname: string;
    issuer: string;
    network: CardNetwork;
    form: 'physical' | 'virtual';
    last4?: string;
    theme: CardPalette | { from: string; to: string; accent: string };
    limitPaise: number;
    openingBalancePaise?: number;
    limitGroup?: string;
    billingDay?: number;
    dueDay?: number;
    annualFeePaise: number;
    feeWaiverSpendPaise?: number;
    supports: ('swipe' | 'online' | 'upi')[];
    rules: CustomCardRules;
  },
  nowMs: number = Date.now()
): UserCard {
  const id = input.id ?? `custom_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanName = input.nickname.trim() || 'Custom Card';
  const short = cleanName.split(/\s+/).slice(0, 2).join(' ').slice(0, 14) || 'Custom';
  const last4Digits = input.last4 ? extractLast4(input.last4).value : '';
  const sanitizedOverrides = input.rules.overrides.slice(0, 12).map((o) => ({
    ...o,
    rate: o.noRewards ? 0 : Math.max(0, Number(o.rate) || 0),
    capSpendRupees:
      o.capSpendRupees !== undefined && o.capSpendRupees > 0
        ? Math.round(o.capSpendRupees)
        : undefined,
  }));

  const acceptance =
    input.network === 'Amex'
      ? 'limited'
      : input.supports.includes('swipe') || input.supports.includes('online')
        ? 'wide'
        : 'upi_only';

  const ruleNotes: string[] = ['Entered by you, not verified.'];
  if (input.rules.pointValueRupees && input.rules.pointValueRupees > 0) {
    ruleNotes.push(`Point value set to ₹${input.rules.pointValueRupees} each.`);
  }
  if (input.rules.minTxn && input.rules.minTxn > 0) {
    ruleNotes.push(`Minimum transaction ₹${input.rules.minTxn}.`);
  }

  return {
    id,
    catalogId: null,
    nickname: cleanName,
    short,
    issuer: input.issuer.trim() || 'Custom Bank',
    network: input.network,
    form: input.form,
    last4: last4Digits.length === 4 ? last4Digits : undefined,
    theme: {
      from: input.theme.from,
      to: input.theme.to,
      accent: input.theme.accent,
    },
    role: `${Number(input.rules.baseRate.toFixed(2))}% base`,
    limit: Math.max(0, Math.round(input.limitPaise)),
    openingBalance: Math.max(0, Math.round(input.openingBalancePaise ?? 0)),
    limitGroup: input.limitGroup || id,
    billingDay: input.billingDay,
    dueDay: input.dueDay,
    annualFee: Math.max(0, Math.round(input.annualFeePaise)),
    feeWaiverSpend:
      input.feeWaiverSpendPaise !== undefined && input.feeWaiverSpendPaise > 0
        ? Math.round(input.feeWaiverSpendPaise)
        : undefined,
    supports: input.supports.length > 0 ? [...input.supports] : ['swipe', 'online'],
    acceptance,
    rewardCurrency:
      input.rules.pointValueRupees && input.rules.pointValueRupees > 0
        ? `Points, ₹${input.rules.pointValueRupees} each`
        : 'Percent cashback / value',
    notes: ruleNotes,
    rules: {
      baseRate: Math.max(0, Number(input.rules.baseRate) || 0),
      minTxn: input.rules.minTxn && input.rules.minTxn > 0 ? Math.round(input.rules.minTxn) : undefined,
      pointValueRupees:
        input.rules.pointValueRupees && input.rules.pointValueRupees > 0
          ? input.rules.pointValueRupees
          : undefined,
      overrides: sanitizedOverrides,
    },
    active: true,
    createdAt: nowMs,
    updatedAt: nowMs,
  };
}

/**
 * Convert a custom card's rules into the exact Category rate rules + monthly CapDefs
 * consumed unchanged by rankCards().
 */
export function buildCustomCardRateMap(
  rules: CustomCardRules,
  categories: CategoryDef[],
  cardId: string,
  cardShort: string
): { ratesByCategory: Record<string, RateRule>; caps: CapDef[] } {
  const ratesByCategory: Record<string, RateRule> = {};
  const caps: CapDef[] = [];
  const overrideMap = new Map(rules.overrides.slice(0, 12).map((o) => [o.categoryId, o]));

  for (const cat of categories) {
    if (cat.avoid) {
      ratesByCategory[cat.id] = { rate: 0, conf: 'unverified' };
      continue;
    }

    const ov = overrideMap.get(cat.id);
    if (ov) {
      if (ov.noRewards) {
        ratesByCategory[cat.id] = {
          rate: 0,
          conf: 'unverified',
          note: 'No rewards (entered by you, not verified)',
        };
      } else if (ov.capSpendRupees && ov.capSpendRupees > 0) {
        const capId = `custom_cap_${cardId}_${cat.id}`;
        const label = `${cardShort} · ${cat.label}`;
        caps.push({
          id: capId,
          card: cardId,
          label,
          limit_spend: ov.capSpendRupees,
          period: 'monthly',
        });
        ratesByCategory[cat.id] = {
          rate: ov.rate,
          conf: 'unverified',
          note: `${ov.rate}% up to Rs${ov.capSpendRupees.toLocaleString('en-IN')} a month (Entered by you, not verified)`,
          min_txn: ov.minTxn ?? rules.minTxn,
          cap_spend: ov.capSpendRupees,
          cap_group: capId,
          after_rate: rules.baseRate,
        };
      } else {
        ratesByCategory[cat.id] = {
          rate: ov.rate,
          conf: 'unverified',
          note: 'Entered by you, not verified',
          min_txn: ov.minTxn ?? rules.minTxn,
        };
      }
    } else {
      ratesByCategory[cat.id] = {
        rate: rules.baseRate,
        conf: 'unverified',
        note: 'Base rate (entered by you, not verified)',
        min_txn: rules.minTxn,
      };
    }
  }

  return { ratesByCategory, caps };
}

/**
 * Merge optional extra catalog entries with cards.json without mutating cards.json rates.
 */
export function buildMergedCatalog(
  baseCatalog: CardsData,
  extraCards: CatalogExtraCard[] = []
): CardsData {
  if (extraCards.length === 0) return baseCatalog;
  const existingIds = new Set(baseCatalog.cards.map((c) => c.id));
  const nextCards = [...baseCatalog.cards];
  const nextCaps = [...baseCatalog.caps];
  const nextCategories = baseCatalog.categories.map((cat) => ({
    ...cat,
    rates: { ...cat.rates },
  }));

  for (const extra of extraCards) {
    if (existingIds.has(extra.id)) continue;
    existingIds.add(extra.id);
    nextCards.push(extra);
    if (extra.caps) nextCaps.push(...extra.caps);
    if (extra.rates) {
      for (const cat of nextCategories) {
        if (extra.rates[cat.id]) {
          cat.rates[extra.id] = extra.rates[cat.id];
        }
      }
    }
  }

  return {
    ...baseCatalog,
    cards: nextCards,
    categories: nextCategories,
    caps: nextCaps,
  };
}

/**
 * Build a runtime CardsData representation from the active (non-archived) UserCard list
 * so rankCards, search, Browse, and Why sheet work identically across catalog & custom cards.
 */
export function buildRuntimeCardsData(
  catalogData: CardsData,
  userCards: UserCard[]
): { runtimeData: CardsData; enabledCardIds: Set<string>; capSourceToUserCapId: Record<string, string> } {
  const activeWalletCards = userCards.filter((c) => !c.archivedAt);
  const catalogCardById = new Map(catalogData.cards.map((c) => [c.id, c]));
  const customRulesByCardId = new Map<string, ReturnType<typeof buildCustomCardRateMap>>();

  const runtimeCards: CardDef[] = [];
  const runtimeCaps: CapDef[] = [];
  const runtimePerks = [...catalogData.perks].filter(() => false);
  const capSourceToUserCapId: Record<string, string> = {};
  const enabledCardIds = new Set<string>();

  // Count how many instances share a catalogId so default singletons keep exact catalog cap IDs
  const catalogCounts = new Map<string, number>();
  for (const uc of activeWalletCards) {
    if (uc.catalogId) {
      catalogCounts.set(uc.catalogId, (catalogCounts.get(uc.catalogId) ?? 0) + 1);
    }
  }

  for (const uc of activeWalletCards) {
    if (uc.active) enabledCardIds.add(uc.id);

    const baseCatCard = uc.catalogId ? catalogCardById.get(uc.catalogId) : undefined;
    const isDuplicateCatalog = Boolean(uc.catalogId && (catalogCounts.get(uc.catalogId) ?? 0) > 1);
    const shortDisplay = uc.last4 ? `${uc.short} ··${uc.last4}` : uc.short;

    if (baseCatCard) {
      runtimeCards.push({
        ...baseCatCard,
        id: uc.id,
        name: uc.nickname,
        short: uc.short,
        network: formatNetworkDisplay(uc.network),
        form: uc.form,
        theme: uc.theme,
        limit_group: uc.limitGroup ?? baseCatCard.limit_group,
        supports: uc.supports,
        fees: {
          ...baseCatCard.fees,
          annual: Math.round(uc.annualFee / 100),
        },
        notes: uc.notes ?? baseCatCard.notes,
      });

      for (const cap of catalogData.caps) {
        if (cap.card === baseCatCard.id) {
          const capId = isDuplicateCatalog && uc.id !== baseCatCard.id ? `${cap.id}__${uc.id}` : cap.id;
          capSourceToUserCapId[`${uc.id}:${cap.id}`] = capId;
          runtimeCaps.push({
            ...cap,
            id: capId,
            card: uc.id,
            label: uc.last4 ? `${cap.label} (${maskLast4(uc.last4)})` : cap.label,
          });
        }
      }

      for (const perk of catalogData.perks) {
        if (perk.card === baseCatCard.id) {
          runtimePerks.push({
            ...perk,
            id: `${perk.id}__${uc.id}`,
            card: uc.id,
          });
        }
      }
    } else {
      const rules = uc.rules ?? { baseRate: 1, overrides: [] };
      const built = buildCustomCardRateMap(rules, catalogData.categories, uc.id, shortDisplay);
      customRulesByCardId.set(uc.id, built);
      runtimeCaps.push(...built.caps);

      runtimeCards.push({
        id: uc.id,
        name: uc.nickname,
        short: uc.short,
        network: formatNetworkDisplay(uc.network),
        form: uc.form,
        role: uc.role ?? `${rules.baseRate}% base`,
        theme: uc.theme,
        supports: uc.supports,
        limit_group: uc.limitGroup ?? uc.id,
        reward_currency: uc.rewardCurrency ?? 'Entered by you',
        acceptance: uc.acceptance ?? 'wide',
        min_txn: rules.minTxn,
        fees: {
          joining: 0,
          annual: Math.round(uc.annualFee / 100),
          waiver: uc.feeWaiverSpend
            ? `Rs${Math.round(uc.feeWaiverSpend / 100).toLocaleString('en-IN')} yearly spend`
            : uc.annualFee === 0
              ? 'Lifetime free'
              : 'No waiver info',
          conf: 'unverified',
        },
        notes: uc.notes ?? ['Entered by you, not verified.'],
      });
    }
  }

  const runtimeCategories: CategoryDef[] = catalogData.categories.map((cat) => {
    const rates: Record<string, RateRule> = {};
    for (const uc of activeWalletCards) {
      if (uc.catalogId && cat.rates[uc.catalogId]) {
        const baseRule = cat.rates[uc.catalogId];
        const mappedCapGroup =
          baseRule.cap_group && capSourceToUserCapId[`${uc.id}:${baseRule.cap_group}`]
            ? capSourceToUserCapId[`${uc.id}:${baseRule.cap_group}`]
            : baseRule.cap_group;
        rates[uc.id] = {
          ...baseRule,
          cap_group: mappedCapGroup,
        };
      } else if (!uc.catalogId) {
        const customBuilt = customRulesByCardId.get(uc.id);
        if (customBuilt?.ratesByCategory[cat.id]) {
          rates[uc.id] = customBuilt.ratesByCategory[cat.id];
        }
      }
    }
    return {
      ...cat,
      rates,
    };
  });

  return {
    runtimeData: {
      ...catalogData,
      cards: runtimeCards,
      categories: runtimeCategories,
      caps: runtimeCaps,
      perks: runtimePerks,
    },
    enabledCardIds,
    capSourceToUserCapId,
  };
}

/**
 * Pure migration function from Round 1-3 localStorage v1 state to Round 4 UserCard[] model.
 * Keeps pins, customAliases, capUsage, enabled state, and migrates all 5 catalog cards with
 * limit = 0 and no billingDay set so the gentle "Add your limit and billing date" prompt shows.
 */
export function migrateLegacyStateToUserCards(
  legacy: PersistedState | null,
  catalogData: CardsData,
  nowMs: number = Date.now()
): {
  userCards: UserCard[];
  manualCapAdjustments: CapAdjustmentEntry[];
  needsOnboarding: boolean;
} {
  if (!legacy) {
    return {
      userCards: [],
      manualCapAdjustments: [],
      needsOnboarding: true,
    };
  }

  const userCards: UserCard[] = catalogData.cards.map((catCard, idx) =>
    createUserCardFromCatalog(
      catCard,
      {
        id: catCard.id,
        nickname: catCard.name,
        limitPaise: 0,
        ...(catCard.id === 'axis'
          ? {
              annualFeePaise: 0,
              notes: ['Waived. Check at your card anniversary.', ...catCard.notes],
            }
          : {}),
        active: legacy.enabledCards[catCard.id] !== false,
        verifiedDate: catalogData.meta.last_verified,
      },
      nowMs + idx
    )
  );

  const manualCapAdjustments: CapAdjustmentEntry[] = [];
  for (const [capId, entry] of Object.entries(legacy.capUsage ?? {})) {
    if (entry && entry.used > 0) {
      manualCapAdjustments.push({
        capId,
        cycleKey: entry.cycleKey,
        usedPaise: Math.round(entry.used * 100),
        updatedAt: nowMs,
      });
    }
  }

  return {
    userCards,
    manualCapAdjustments,
    needsOnboarding: false,
  };
}
