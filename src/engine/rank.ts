import { roundPaisa } from './format';
import type {
  Acceptance,
  CardDef,
  CardsData,
  CategoryDef,
  Channel,
  Confidence,
  PerkDef,
  RateRule,
} from './types';

export interface CapBreakdown {
  capGroup: string;
  capSpend: number;
  used: number;
  left: number;
  afterRate: number;
}

export interface RankedCard {
  card: CardDef;
  rule: RateRule;
  rate: number;
  reward: number;
  belowMinTxn: boolean;
  minTxnRequired?: number;
  cap?: CapBreakdown;
  alsoVirtualCard?: CardDef;
  reasonLine: string;
}

export interface UnknownCard {
  card: CardDef;
  rule?: RateRule;
  reasonLine: string;
}

export interface RankInput {
  data: CardsData;
  categoryId: string;
  channel: Channel;
  amount?: number;
  usedByCapGroup?: Record<string, number>;
  enabledCardIds?: Set<string>;
  merchantName?: string;
}

export interface RankResult {
  status: 'ok' | 'none' | 'avoid' | 'not_found';
  noActiveCards?: boolean;
  category: CategoryDef;
  channel: Channel;
  amount?: number;
  winner: RankedCard | null;
  backups: RankedCard[];
  ranked: RankedCard[];
  zeroCards: RankedCard[];
  unknownCards: UnknownCard[];
  allBelowMinTxn: boolean;
  headline: string;
  subline: string;
  perks: PerkDef[];
}

export function getNoEarnLabel(categoryId: string): string {
  if (categoryId === 'international') {
    return 'No card earns here. Check forex fees before paying.';
  }
  return 'No card earns here. Pay by bank UPI.';
}

const CONF_ORDER: Record<Confidence, number> = {
  confirmed: 0,
  assumed: 1,
  unverified: 2,
};

const ACCEPTANCE_ORDER: Record<Acceptance, number> = {
  wide: 0,
  limited: 1,
  upi_only: 2,
};

function buildReasonLine(rule: RateRule, belowMinTxn: boolean, minTxn?: number, cap?: CapBreakdown): string {
  if (belowMinTxn && minTxn !== undefined) {
    return `Needs Rs${minTxn} or more`;
  }
  if (cap) {
    const leftText = `Rs${new Intl.NumberFormat('en-IN').format(Math.round(cap.left))} left this cycle`;
    return rule.note ? `${rule.note}. ${leftText}` : leftText;
  }
  if (rule.note) return rule.note;
  return `${Number(rule.rate?.toFixed(3) ?? 0)}% rewards`;
}

export function rankCards(input: RankInput): RankResult {
  const {
    data,
    categoryId,
    channel,
    amount,
    usedByCapGroup = {},
    enabledCardIds,
    merchantName,
  } = input;

  const category = data.categories.find((c) => c.id === categoryId);
  if (!category) {
    return {
      status: 'not_found',
      category: {
        id: categoryId || 'unknown',
        label: 'Not found',
        group: 'Unknown',
        icon: 'card',
        rates: {},
      },
      channel,
      amount,
      winner: null,
      backups: [],
      ranked: [],
      zeroCards: [],
      unknownCards: [],
      allBelowMinTxn: false,
      headline: 'Not found',
      subline: 'This category is unavailable. Try another search or pick from Browse.',
      perks: [],
    };
  }

  const isEnabled = (cardId: string) =>
    enabledCardIds ? enabledCardIds.has(cardId) : true;

  const activeCards = data.cards.filter((c) => isEnabled(c.id));
  if (activeCards.length === 0) {
    return {
      status: 'none',
      noActiveCards: true,
      category,
      channel,
      amount,
      winner: null,
      backups: [],
      ranked: [],
      zeroCards: [],
      unknownCards: [],
      allBelowMinTxn: false,
      headline: 'Add a card to see which one to use',
      subline: 'Add at least one card to see recommendations and rewards.',
      perks: [],
    };
  }

  if (category.avoid) {
    return {
      status: 'avoid',
      category,
      channel,
      amount,
      winner: null,
      backups: [],
      ranked: [],
      zeroCards: [],
      unknownCards: [],
      allBelowMinTxn: false,
      headline: category.label,
      subline: category.note ?? 'Do not use a credit card here. Pay from your bank.',
      perks: [],
    };
  }

  const hasAmount = amount !== undefined && amount > 0;
  const eligibleCards = data.cards.filter(
    (card) => isEnabled(card.id) && card.supports.includes(channel)
  );

  const candidates: RankedCard[] = [];
  const unknownCards: UnknownCard[] = [];

  for (const card of eligibleCards) {
    const rule = category.rates[card.id];
    if (!rule || rule.rate === null) {
      unknownCards.push({
        card,
        rule,
        reasonLine: rule?.note ?? 'Unknown',
      });
      continue;
    }

    const minTxn = rule.min_txn ?? card.min_txn;
    const belowMinTxn = hasAmount && minTxn !== undefined && amount < minTxn;

    let cap: CapBreakdown | undefined;
    if (rule.cap_spend !== undefined && rule.cap_group) {
      const used = Math.max(0, usedByCapGroup[rule.cap_group] ?? 0);
      const left = Math.max(rule.cap_spend - used, 0);
      cap = {
        capGroup: rule.cap_group,
        capSpend: rule.cap_spend,
        used,
        left,
        afterRate: rule.after_rate ?? 0,
      };
    }

    let reward = 0;
    if (hasAmount && !belowMinTxn) {
      if (cap) {
        const eligibleSpend = Math.min(amount, cap.left);
        reward =
          eligibleSpend * (rule.rate / 100) +
          (amount - eligibleSpend) * (cap.afterRate / 100);
      } else {
        reward = amount * (rule.rate / 100);
      }
    }

    candidates.push({
      card,
      rule,
      rate: rule.rate,
      reward,
      belowMinTxn,
      minTxnRequired: belowMinTxn ? minTxn : undefined,
      cap,
      reasonLine: buildReasonLine(rule, belowMinTxn, minTxn, cap),
    });
  }

  // Sort descending by reward (or rate when no amount), then rate, conf, acceptance
  candidates.sort((a, b) => {
    const metricA = hasAmount ? a.reward : (a.belowMinTxn ? 0 : a.rate);
    const metricB = hasAmount ? b.reward : (b.belowMinTxn ? 0 : b.rate);
    if (metricB !== metricA) return metricB - metricA;

    if (b.rate !== a.rate) return b.rate - a.rate;

    const confDiff = CONF_ORDER[a.rule.conf] - CONF_ORDER[b.rule.conf];
    if (confDiff !== 0) return confDiff;

    const accDiff = ACCEPTANCE_ORDER[a.card.acceptance] - ACCEPTANCE_ORDER[b.card.acceptance];
    if (accDiff !== 0) return accDiff;

    return a.card.form === 'physical' ? -1 : 1;
  });

  // Collapse cards sharing a limit_group with an identical result
  const collapsed: RankedCard[] = [];
  for (const item of candidates) {
    const existingIdx = collapsed.findIndex(
      (other) =>
        other.card.limit_group === item.card.limit_group &&
        roundPaisa(other.reward) === roundPaisa(item.reward) &&
        other.rate === item.rate &&
        other.belowMinTxn === item.belowMinTxn
    );

    if (existingIdx === -1) {
      collapsed.push(item);
    } else {
      const existing = collapsed[existingIdx];
      if (existing.card.form === 'virtual' && item.card.form === 'physical') {
        collapsed[existingIdx] = { ...item, alsoVirtualCard: existing.card };
      } else if (existing.card.form === 'physical' && item.card.form === 'virtual') {
        collapsed[existingIdx] = { ...existing, alsoVirtualCard: item.card };
      }
    }
  }

  const ranked = collapsed.filter((c) => (hasAmount ? c.reward > 0 : c.rate > 0));
  const zeroCards = collapsed.filter((c) => (hasAmount ? c.reward <= 0 : c.rate <= 0));

  const anyPositiveRateZeroedByMin = zeroCards.some((c) => c.belowMinTxn && c.rate > 0);
  const allBelowMinTxn = ranked.length === 0 && anyPositiveRateZeroedByMin;

  const winner = ranked[0] ?? null;
  const backups = ranked.slice(1, 3);

  const relevantPerks = data.perks.filter((perk) => {
    if (!isEnabled(perk.card)) return false;
    const matchesMerchant =
      merchantName !== undefined &&
      perk.applies_to.some((target) => target.toLowerCase() === merchantName.toLowerCase());
    if (matchesMerchant) return true;
    if (perk.applies_to.includes('all') && winner && perk.card === winner.card.id) {
      return true;
    }
    return false;
  });

  if (!winner) {
    const headline = allBelowMinTxn
      ? channel === 'upi'
        ? 'Below the minimum, pay by bank UPI'
        : 'Below the minimum, pay from your bank'
      : 'No card earns here';
    const subline = allBelowMinTxn
      ? zeroCards
          .filter((z) => z.minTxnRequired !== undefined)
          .map((z) => `${z.card.short} needs Rs${z.minTxnRequired} or more`)
          .join('. ') || (category.note ?? 'Pay from your bank.')
      : category.note ?? 'Pay from your bank.';

    return {
      status: 'none',
      category,
      channel,
      amount,
      winner: null,
      backups: [],
      ranked: [],
      zeroCards,
      unknownCards,
      allBelowMinTxn,
      headline,
      subline,
      perks: relevantPerks,
    };
  }

  return {
    status: 'ok',
    category,
    channel,
    amount,
    winner,
    backups,
    ranked,
    zeroCards,
    unknownCards,
    allBelowMinTxn: false,
    headline: winner.card.name,
    subline: winner.reasonLine,
    perks: relevantPerks,
  };
}
