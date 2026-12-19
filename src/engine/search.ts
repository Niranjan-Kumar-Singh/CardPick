import { getChannelsForMerchant, type MerchantChannelMap } from './channel';
import { rankCards } from './rank';
import { getCardAccent } from './theme';
import type { CardsData, CategoryDef, Channel, MerchantDef } from './types';

export interface SearchHitWinner {
  short: string;
  rate: number;
  accent: string;
  avoid: boolean;
  none: boolean;
  channel: Channel;
}

export interface SearchHit {
  type: 'merchant' | 'category';
  id: string;
  label: string;
  subtitle: string;
  categoryId: string;
  merchant?: MerchantDef;
  category: CategoryDef;
  score: number;
  winner?: SearchHitWinner;
}

export interface SearchOptions {
  limit?: number;
  enabledCardIds?: Set<string>;
  usedByCapGroup?: Record<string, number>;
  channelByMerchant?: MerchantChannelMap;
}

function normalize(text: string): string {
  return text.toLowerCase().trim().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
}

/** Damerau-Levenshtein distance (handles adjacent transpositions like "zomtao"). */
function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function scoreTerm(query: string, candidateRaw: string): number {
  const cand = normalize(candidateRaw);
  if (!cand || !query) return 0;

  if (cand === query) return 100;
  if (cand.startsWith(query)) return 85;

  const words = cand.split(' ');
  for (const word of words) {
    if (word.startsWith(query)) return 75;
  }

  if (cand.includes(query)) return 65;

  const qTokens = query.split(' ').filter(Boolean);
  if (qTokens.length > 1 && qTokens.every((t) => cand.includes(t))) {
    return 60;
  }

  if (query.length >= 3) {
    const targets = [cand, ...words];
    let bestScore = 0;
    for (const target of targets) {
      if (Math.abs(target.length - query.length) > 2 && !target.startsWith(query.slice(0, 2))) {
        continue;
      }
      const maxDist = query.length <= 4 ? 1 : 2;
      const dist = damerauLevenshtein(query, target.slice(0, Math.max(target.length, query.length)));
      if (dist <= maxDist) {
        bestScore = Math.max(bestScore, 50 - dist * 12);
      }
      if (target.length > query.length) {
        const prefixDist = damerauLevenshtein(query, target.slice(0, query.length));
        if (prefixDist <= maxDist) {
          bestScore = Math.max(bestScore, 45 - prefixDist * 12);
        }
      }
    }
    if (bestScore > 0) return bestScore;
  }

  return 0;
}

function computeHitWinner(
  data: CardsData,
  category: CategoryDef,
  merchant: MerchantDef | undefined,
  options: SearchOptions
): SearchHitWinner {
  const channel: Channel = merchant
    ? getChannelsForMerchant(merchant, options.channelByMerchant).activeChannel
    : 'online';

  const res = rankCards({
    data,
    categoryId: category.id,
    channel,
    usedByCapGroup: options.usedByCapGroup,
    enabledCardIds: options.enabledCardIds,
    merchantName: merchant?.name,
  });

  if (res.status === 'avoid') {
    return { short: 'Do not use', rate: 0, accent: '#F43F5E', avoid: true, none: false, channel };
  }
  if (!res.winner) {
    return { short: 'Bank', rate: 0, accent: '#6B7189', avoid: false, none: true, channel };
  }
  return {
    short: res.winner.card.short,
    rate: res.winner.rate,
    accent: getCardAccent(res.winner.card),
    avoid: false,
    none: false,
    channel,
  };
}

export function searchDestinations(
  data: CardsData,
  rawQuery: string,
  limitOrOptions: number | SearchOptions = 6
): SearchHit[] {
  const options: SearchOptions =
    typeof limitOrOptions === 'number' ? { limit: limitOrOptions } : limitOrOptions;
  const limit = options.limit ?? 6;
  const query = normalize(rawQuery);
  if (!query) return [];

  const categoryMap = new Map<string, CategoryDef>();
  for (const cat of data.categories) {
    categoryMap.set(cat.id, cat);
  }

  const hits: SearchHit[] = [];

  for (const merchant of data.merchants) {
    const category = categoryMap.get(merchant.category);
    if (!category) continue;

    let best = scoreTerm(query, merchant.name);
    for (const alias of merchant.aliases) {
      best = Math.max(best, scoreTerm(query, alias) - 2);
    }
    const catScore = scoreTerm(query, category.label);
    if (catScore > 0) {
      best = Math.max(best, catScore - 15);
    }

    if (best > 0) {
      hits.push({
        type: 'merchant',
        id: `m:${merchant.name}`,
        label: merchant.name,
        subtitle: category.label,
        categoryId: category.id,
        merchant,
        category,
        score: best,
      });
    }
  }

  for (const category of data.categories) {
    const labelScore = scoreTerm(query, category.label);
    const idScore = scoreTerm(query, category.id.replace(/_/g, ' '));
    const best = Math.max(labelScore, idScore);
    if (best > 0) {
      hits.push({
        type: 'category',
        id: `c:${category.id}`,
        label: category.label,
        subtitle: category.group,
        categoryId: category.id,
        category,
        score: best - 5,
      });
    }
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.type !== b.type) return a.type === 'merchant' ? -1 : 1;
    return a.label.localeCompare(b.label);
  });

  return hits.slice(0, limit).map((hit) => ({
    ...hit,
    winner: computeHitWinner(data, hit.category, hit.merchant, options),
  }));
}

export function findDestinationByQuery(
  data: CardsData,
  query: string
): { merchant?: MerchantDef; category: CategoryDef } | null {
  const q = normalize(query);
  if (!q) return null;

  const exactMerchant = data.merchants.find((m) => normalize(m.name) === q);
  if (exactMerchant) {
    const category = data.categories.find((c) => c.id === exactMerchant.category);
    if (category) return { merchant: exactMerchant, category };
  }

  const exactCat = data.categories.find(
    (c) => normalize(c.id) === q || normalize(c.label) === q
  );
  if (exactCat) {
    return { category: exactCat };
  }

  const hits = searchDestinations(data, query, 1);
  if (hits.length === 0) return null;
  return { merchant: hits[0].merchant, category: hits[0].category };
}
