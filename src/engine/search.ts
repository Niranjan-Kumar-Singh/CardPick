import { getChannelsForMerchant, type MerchantChannelMap } from './channel';
import { getNoEarnLabel, rankCards } from './rank';
import { getCardAccent } from './theme';
import type { CardsData, CategoryDef, Channel, MerchantDef, SearchData } from './types';

export interface SearchHitWinner {
  short: string;
  rate: number;
  accent: string;
  avoid: boolean;
  none: boolean;
  channel: Channel;
}

export interface SearchHit {
  type: 'merchant' | 'category' | 'keyword';
  id: string;
  label: string;
  subtitle: string;
  categoryId: string;
  merchant?: MerchantDef;
  category: CategoryDef;
  score: number;
  winner?: SearchHitWinner;
}

export interface SearchResponse {
  hits: SearchHit[];
  didYouMean: SearchHit[];
  unmatched: boolean;
  paymentApp?: string;
  paymentAppMessage?: string;
}

export interface SearchOptions {
  limit?: number;
  enabledCardIds?: Set<string>;
  usedByCapGroup?: Record<string, number>;
  channelByMerchant?: MerchantChannelMap;
  customAliases?: Record<string, string>;
  index?: SearchIndex;
}

interface IndexedMerchant {
  merchant: MerchantDef;
  category: CategoryDef;
  normName: string;
  compactName: string;
  normAliases: string[];
  compactAliases: string[];
  fromSearchData: boolean;
}

interface IndexedKeyword {
  phrase: string;
  compactPhrase: string;
  words: string[];
  category: CategoryDef;
}

export interface SearchIndex {
  data: CardsData;
  searchData?: SearchData;
  categoryMap: Map<string, CategoryDef>;
  merchants: IndexedMerchant[];
  keywords: IndexedKeyword[];
  notesMap: Map<string, string>;
  exactMerchantName: Map<string, IndexedMerchant[]>;
  exactMerchantAlias: Map<string, IndexedMerchant[]>;
  exactKeyword: Map<string, CategoryDef[]>;
  wordToCategories: Map<string, Map<string, number>>;
  fuzzyTerms: Array<{ word: string; categoryId: string; avoid: boolean; merchantIdx?: number }>;
  paymentAppNames: Set<string>;
  paymentAppSortedPrefixes: string[];
  paymentAppMessage: string;
  fallbackMessage: string;
  defaultCardHint: string;
}

const STOPWORDS = new Set(['to', 'for', 'in', 'on', 'at', 'the', 'a', 'an', 'of', 'my', 'pay', 'with', 'via', 'from', 'by']);
const INSTITUTION_MODIFIERS = new Set([
  'school',
  'college',
  'university',
  'govt',
  'government',
  'temple',
  'hospital',
  'office',
  'bank',
]);

/** Normalise query/term: lowercase, strip accents, normalise punctuation & spaces. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactText(norm: string): string {
  return norm.replace(/\s+/g, '');
}

function singularize(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ss') || word.endsWith('us') || word.endsWith('is') || word.endsWith('as')) {
    return word;
  }
  if (word === 'movies' || word === 'cookies' || word === 'brownies') {
    return word.slice(0, -1);
  }
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ses') || word.endsWith('xes') || word.endsWith('ches') || word.endsWith('shes')) {
    return word.slice(0, -2);
  }
  if (word.endsWith('s')) return word.slice(0, -1);
  return word;
}

function getWordSuffixClass(word: string): { stem: string; kind: string } {
  if (word.length >= 6 && word.endsWith('ing')) return { stem: word.slice(0, -3), kind: 'ing' };
  if (word.length >= 6 && word.endsWith('ings')) return { stem: word.slice(0, -4), kind: 'ing' };
  if (word.length >= 6 && word.endsWith('ers')) return { stem: word.slice(0, -3), kind: 'er' };
  if (word.length >= 5 && word.endsWith('er')) return { stem: word.slice(0, -2), kind: 'er' };
  if (word.length >= 5 && word.endsWith('ed')) return { stem: word.slice(0, -2), kind: 'ed' };
  if (word.length >= 5 && word.endsWith('es')) return { stem: word.slice(0, -2), kind: 's' };
  if (word.length >= 5 && word.endsWith('s') && !word.endsWith('ss')) {
    return { stem: word.slice(0, -1), kind: 's' };
  }
  return { stem: word, kind: 'base' };
}

/** Reject fuzzy links between distinct grammatical words sharing a root (e.g. charges vs charging/charger). */
function isDistinctRootInflectionPair(a: string, b: string): boolean {
  const ca = getWordSuffixClass(a);
  const cb = getWordSuffixClass(b);
  if (ca.kind === cb.kind) return false;
  if (ca.kind === 's' && cb.kind === 'base' && singularize(a) === b) return false;
  if (cb.kind === 's' && ca.kind === 'base' && singularize(b) === a) return false;
  const minPrefix = 4;
  if (a.slice(0, minPrefix) !== b.slice(0, minPrefix)) return false;
  return (
    ca.stem === cb.stem ||
    ca.stem.startsWith(cb.stem) ||
    cb.stem.startsWith(ca.stem) ||
    a.slice(0, Math.min(ca.stem.length, cb.stem.length)) ===
      b.slice(0, Math.min(ca.stem.length, cb.stem.length))
  );
}

export function toTitleLabel(raw: string): string {
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (!clean) return clean;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/** Damerau-Levenshtein distance with early length check. */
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
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function pushToMapArray<K, V>(map: Map<K, V[]>, key: K, val: V): void {
  const list = map.get(key);
  if (list) list.push(val);
  else map.set(key, [val]);
}

function addWordVote(map: Map<string, Map<string, number>>, word: string, categoryId: string, weight: number): void {
  if (!word || STOPWORDS.has(word)) return;
  let catMap = map.get(word);
  if (!catMap) {
    catMap = new Map();
    map.set(word, catMap);
  }
  catMap.set(categoryId, Math.max(catMap.get(categoryId) ?? 0, weight));
}

export function buildSearchIndex(data: CardsData, searchData?: SearchData): SearchIndex {
  const categoryMap = new Map<string, CategoryDef>();
  for (const cat of data.categories) {
    categoryMap.set(cat.id, cat);
  }

  // Collect exact merchant names & keyword phrases from searchData to resolve old alias collisions
  const sdMerchantNames = new Set<string>();
  const sdKeywordToCategory = new Map<string, Set<string>>();
  if (searchData) {
    for (const sm of searchData.merchants) {
      sdMerchantNames.add(normalizeText(sm.name));
    }
    for (const [catId, terms] of Object.entries(searchData.keywords)) {
      for (const term of terms) {
        const norm = normalizeText(term);
        if (!norm) continue;
        let set = sdKeywordToCategory.get(norm);
        if (!set) {
          set = new Set();
          sdKeywordToCategory.set(norm, set);
        }
        set.add(catId);
      }
    }
  }

  // Merge merchants by lowercase name (search_data wins on overlap, apply `move`)
  const mergedMap = new Map<string, { merchant: MerchantDef; fromSearchData: boolean }>();
  const moveMap = new Map<string, string>();
  if (searchData?.move) {
    for (const [name, cat] of Object.entries(searchData.move)) {
      moveMap.set(name.toLowerCase(), cat);
    }
  }

  for (const m of data.merchants) {
    const movedCat = moveMap.get(m.name.toLowerCase());
    // Strip old cards.json aliases that collide with a search_data merchant or keyword in another category
    const cleanedAliases = searchData
      ? m.aliases.filter((alias) => {
          const normA = normalizeText(alias);
          if (sdMerchantNames.has(normA)) return false;
          if (m.name === 'Restaurant' && normA === 'hotel') return true;
          const kwCats = sdKeywordToCategory.get(normA);
          if (kwCats && !kwCats.has(movedCat ?? m.category)) return false;
          return true;
        })
      : m.aliases;

    mergedMap.set(m.name.toLowerCase(), {
      merchant: {
        ...m,
        category: movedCat ?? m.category,
        aliases: cleanedAliases,
      },
      fromSearchData: false,
    });
  }

  if (searchData) {
    for (const sm of searchData.merchants) {
      const key = sm.name.toLowerCase();
      const prev = mergedMap.get(key)?.merchant;
      const movedCat = moveMap.get(key);
      const channels: Channel[] =
        prev?.channels ?? (sm.kind === 'shop' ? ['swipe', 'upi'] : ['online', 'upi']);
      mergedMap.set(key, {
        merchant: {
          name: sm.name,
          aliases: sm.aliases ?? [],
          category: movedCat ?? sm.category,
          kind: sm.kind,
          channels,
        },
        fromSearchData: true,
      });
    }
  }

  const merchants: IndexedMerchant[] = [];
  const exactMerchantName = new Map<string, IndexedMerchant[]>();
  const exactMerchantAlias = new Map<string, IndexedMerchant[]>();
  const wordToCategories = new Map<string, Map<string, number>>();
  const fuzzyTerms: Array<{ word: string; categoryId: string; avoid: boolean; merchantIdx?: number }> = [];

  for (const { merchant, fromSearchData } of mergedMap.values()) {
    const category = categoryMap.get(merchant.category);
    if (!category) continue;

    const normName = normalizeText(merchant.name);
    const compactName = compactText(normName);
    const normAliases = merchant.aliases.map(normalizeText).filter(Boolean);
    const compactAliases = normAliases.map(compactText);

    const idx = merchants.length;
    const item: IndexedMerchant = {
      merchant,
      category,
      normName,
      compactName,
      normAliases,
      compactAliases,
      fromSearchData,
    };
    merchants.push(item);

    pushToMapArray(exactMerchantName, normName, item);
    if (compactName !== normName) pushToMapArray(exactMerchantName, compactName, item);

    for (const w of normName.split(' ')) {
      addWordVote(wordToCategories, w, category.id, 4);
      addWordVote(wordToCategories, singularize(w), category.id, 3);
      if (w.length >= 5 && !category.avoid) {
        fuzzyTerms.push({ word: w, categoryId: category.id, avoid: false, merchantIdx: idx });
      }
    }

    for (const alias of normAliases) {
      pushToMapArray(exactMerchantAlias, alias, item);
      const ca = compactText(alias);
      if (ca !== alias) pushToMapArray(exactMerchantAlias, ca, item);
      for (const w of alias.split(' ')) {
        addWordVote(wordToCategories, w, category.id, 3);
        if (w.length >= 5 && !category.avoid) {
          fuzzyTerms.push({ word: w, categoryId: category.id, avoid: false, merchantIdx: idx });
        }
      }
    }
  }

  const keywords: IndexedKeyword[] = [];
  const exactKeyword = new Map<string, CategoryDef[]>();

  if (searchData) {
    for (const [catId, terms] of Object.entries(searchData.keywords)) {
      const category = categoryMap.get(catId);
      if (!category) continue;
      for (const rawTerm of terms) {
        const phrase = normalizeText(rawTerm);
        if (!phrase) continue;
        const compactPhrase = compactText(phrase);
        const words = phrase.split(' ');
        keywords.push({ phrase, compactPhrase, words, category });

        pushToMapArray(exactKeyword, phrase, category);
        if (compactPhrase !== phrase) pushToMapArray(exactKeyword, compactPhrase, category);

        for (const w of words) {
          addWordVote(wordToCategories, w, category.id, words.length === 1 ? 5 : 2);
          const sing = singularize(w);
          if (sing !== w) addWordVote(wordToCategories, sing, category.id, 2);
          if (w.length >= 5 && !category.avoid) {
            fuzzyTerms.push({ word: w, categoryId: category.id, avoid: false });
          }
        }
      }
    }
  }

  // Also index category labels as keywords
  for (const category of data.categories) {
    const labelNorm = normalizeText(category.label);
    const idNorm = normalizeText(category.id.replace(/_/g, ' '));
    for (const phrase of [labelNorm, idNorm]) {
      if (!phrase) continue;
      pushToMapArray(exactKeyword, phrase, category);
      for (const w of phrase.split(' ')) {
        addWordVote(wordToCategories, w, category.id, 2);
      }
    }
  }

  const notesMap = new Map<string, string>();
  if (searchData?.notes) {
    for (const [k, v] of Object.entries(searchData.notes)) {
      notesMap.set(k.toLowerCase(), v);
    }
  }

  const paymentAppNames = new Set<string>();
  const prefixSet = new Set<string>();
  if (searchData?.payment_apps?.names) {
    for (const rawName of searchData.payment_apps.names) {
      const normName = normalizeText(rawName);
      if (!normName) continue;
      const compName = compactText(normName);
      paymentAppNames.add(normName);
      prefixSet.add(normName);
      if (compName !== normName) {
        paymentAppNames.add(compName);
        prefixSet.add(compName);
      }
    }
  }
  const paymentAppSortedPrefixes = [...prefixSet].sort((a, b) => b.length - a.length);

  return {
    data,
    searchData,
    categoryMap,
    merchants,
    keywords,
    notesMap,
    exactMerchantName,
    exactMerchantAlias,
    exactKeyword,
    wordToCategories,
    fuzzyTerms,
    paymentAppNames,
    paymentAppSortedPrefixes,
    paymentAppMessage:
      searchData?.payment_apps?.message ??
      'That is a payment app, not a shop. Tell me what you are paying for, for example groceries, a bill or a friend.',
    fallbackMessage:
      searchData?.fallback?.message ?? "I don't know this one yet. Pick what it is and I will remember it.",
    defaultCardHint: searchData?.fallback?.default_card_hint ?? 'When unsure, GoldX.',
  };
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
    return {
      short: getNoEarnLabel(category.id),
      rate: 0,
      accent: '#6B7189',
      avoid: false,
      none: true,
      channel,
    };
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

export function getMergedMerchants(index: SearchIndex): MerchantDef[] {
  return index.merchants.map((m) => m.merchant);
}

export function getSearchNote(index: SearchIndex, merchantName?: string): string | undefined {
  if (!merchantName) return undefined;
  return index.notesMap.get(merchantName.toLowerCase());
}

export function searchWithIndex(
  index: SearchIndex,
  rawQuery: string,
  options: SearchOptions = {}
): SearchResponse {
  const limit = options.limit ?? 8;
  const norm = normalizeText(rawQuery);
  if (!norm) return { hits: [], didYouMean: [], unmatched: false };

  const compact = compactText(norm);
  const words = norm.split(' ').filter(Boolean);

  // 0a. Exact payment app query -> show payment app prompt (never open a merchant)
  if (index.paymentAppNames.has(norm) || index.paymentAppNames.has(compact)) {
    return {
      hits: [],
      didYouMean: [],
      unmatched: false,
      paymentApp: toTitleLabel(rawQuery),
      paymentAppMessage: index.paymentAppMessage,
    };
  }

  // 0b. Query starts with a payment app name followed by what user is paying for (e.g. "paytm groceries")
  // Preserve explicit merchant/keyword names like "paytm fastag" or "cred rentpay"
  if (
    words.length >= 2 &&
    !index.exactMerchantName.has(norm) &&
    !index.exactKeyword.has(norm)
  ) {
    for (const prefix of index.paymentAppSortedPrefixes) {
      if (norm.startsWith(`${prefix} `)) {
        const remainder = norm.slice(prefix.length).trim();
        if (remainder) {
          return searchWithIndex(index, remainder, options);
        }
      }
    }
  }

  const singularNorm = words.map(singularize).join(' ');
  const singularCompact = compactText(singularNorm);

  const candidates = new Map<string, SearchHit>();
  const addHit = (hit: SearchHit) => {
    const prev = candidates.get(hit.id);
    if (!prev || hit.score > prev.score) {
      candidates.set(hit.id, hit);
    }
  };

  // 0c. Custom user aliases saved in localStorage
  const customCatId = options.customAliases?.[norm] ?? options.customAliases?.[compact];
  if (customCatId) {
    const cat = index.categoryMap.get(customCatId);
    if (cat) {
      addHit({
        type: 'keyword',
        id: `custom:${norm}:${cat.id}`,
        label: toTitleLabel(rawQuery),
        subtitle: cat.label,
        categoryId: cat.id,
        category: cat,
        score: 1200,
      });
    }
  }

  // 1. Exact merchant name (1000) and exact merchant alias (920)
  for (const key of [norm, compact, singularNorm, singularCompact]) {
    const exactNames = index.exactMerchantName.get(key);
    if (exactNames) {
      for (const m of exactNames) {
        addHit({
          type: 'merchant',
          id: `m:${m.merchant.name}`,
          label: m.merchant.name,
          subtitle: m.category.label,
          categoryId: m.category.id,
          merchant: m.merchant,
          category: m.category,
          score: key === norm || key === compact ? 1000 : 960,
        });
      }
    }

    const exactAliases = index.exactMerchantAlias.get(key);
    if (exactAliases) {
      for (const m of exactAliases) {
        addHit({
          type: 'merchant',
          id: `m:${m.merchant.name}`,
          label: m.merchant.name,
          subtitle: m.category.label,
          categoryId: m.category.id,
          merchant: m.merchant,
          category: m.category,
          score: key === norm || key === compact ? 920 : 880,
        });
      }
    }
  }

  // 2. Exact keyword phrase (940)
  for (const key of [norm, compact, singularNorm, singularCompact]) {
    const kwCats = index.exactKeyword.get(key);
    if (kwCats) {
      for (const cat of kwCats) {
        addHit({
          type: 'keyword',
          id: `k:${cat.id}:${norm}`,
          label: toTitleLabel(rawQuery),
          subtitle: cat.label,
          categoryId: cat.id,
          category: cat,
          score: key === norm || key === compact ? 940 : 900,
        });
      }
    }
  }

  // 3. Prefix and standalone token match on merchant names, aliases, and keywords
  const hasExactTerm = index.exactKeyword.has(norm) || index.exactMerchantName.has(norm);
  for (const m of index.merchants) {
    if (m.normName.startsWith(norm) || m.compactName.startsWith(compact)) {
      const startsWholeWord = m.normName.startsWith(`${norm} `);
      addHit({
        type: 'merchant',
        id: `m:${m.merchant.name}`,
        label: m.merchant.name,
        subtitle: m.category.label,
        categoryId: m.category.id,
        merchant: m.merchant,
        category: m.category,
        score: startsWholeWord ? (hasExactTerm ? 950 : 910) : 820,
      });
    } else if (m.normAliases.some((a) => a.startsWith(norm)) || m.compactAliases.some((a) => a.startsWith(compact))) {
      addHit({
        type: 'merchant',
        id: `m:${m.merchant.name}`,
        label: m.merchant.name,
        subtitle: m.category.label,
        categoryId: m.category.id,
        merchant: m.merchant,
        category: m.category,
        score: 760,
      });
    } else if (words.length === 1 && norm.length >= 4 && m.normName.split(' ').includes(norm)) {
      addHit({
        type: 'merchant',
        id: `m:${m.merchant.name}`,
        label: m.merchant.name,
        subtitle: m.category.label,
        categoryId: m.category.id,
        merchant: m.merchant,
        category: m.category,
        score: 880,
      });
    } else if (words.length > 1 && words.every((w) => m.normName.includes(w) || m.normAliases.some((a) => a.includes(w)))) {
      addHit({
        type: 'merchant',
        id: `m:${m.merchant.name}`,
        label: m.merchant.name,
        subtitle: m.category.label,
        categoryId: m.category.id,
        merchant: m.merchant,
        category: m.category,
        score: 680,
      });
    }
  }

  if (norm.length >= 3) {
    for (const kw of index.keywords) {
      if (kw.phrase.startsWith(norm) || kw.compactPhrase.startsWith(compact)) {
        const startsWholeWord = kw.phrase.startsWith(`${norm} `);
        addHit({
          type: 'keyword',
          id: `k:${kw.category.id}:${kw.phrase}`,
          label: toTitleLabel(kw.phrase),
          subtitle: kw.category.label,
          categoryId: kw.category.id,
          category: kw.category,
          score: startsWholeWord ? 865 : 740,
        });
      }
    }
  }

  // 4. Multi-word contiguous sub-phrases & per-word category voting (e.g. "nike shoes", "school uniform", "pay rent to owner")
  if (words.length > 1) {
    // Sub-phrase exact checks (2-word & 3-word windows)
    for (let len = Math.min(3, words.length); len >= 2; len--) {
      for (let i = 0; i <= words.length - len; i++) {
        const sub = words.slice(i, i + len).join(' ');
        const mSub = index.exactMerchantName.get(sub) ?? index.exactMerchantAlias.get(sub);
        if (mSub) {
          for (const m of mSub) {
            addHit({
              type: 'merchant',
              id: `m:${m.merchant.name}`,
              label: m.merchant.name,
              subtitle: m.category.label,
              categoryId: m.category.id,
              merchant: m.merchant,
              category: m.category,
              score: 780 + len * 20,
            });
          }
        }
        const kwSub = index.exactKeyword.get(sub);
        if (kwSub) {
          for (const cat of kwSub) {
            addHit({
              type: 'keyword',
              id: `k:${cat.id}:${norm}`,
              label: toTitleLabel(rawQuery),
              subtitle: cat.label,
              categoryId: cat.id,
              category: cat,
              score: 760 + len * 20,
            });
          }
        }
      }
    }

    // Individual word voting across categories (favor product/head nouns over institution modifiers)
    const votes = new Map<string, number>();
    const contentWords = words.filter((w) => !STOPWORDS.has(w));
    const hasProductWord =
      contentWords.length >= 2 && contentWords.some((w) => !INSTITUTION_MODIFIERS.has(w));
    const lastWord = contentWords[contentWords.length - 1];

    for (const w of contentWords) {
      const variants = [w, singularize(w)];
      const seenForWord = new Set<string>();
      const isInstitution = hasProductWord && INSTITUTION_MODIFIERS.has(w);
      const isHeadProduct = hasProductWord && !isInstitution && w === lastWord;

      for (const v of variants) {
        const exactM = index.exactMerchantName.get(v);
        if (exactM) {
          for (const m of exactM) {
            if (!seenForWord.has(m.category.id)) {
              const delta = isInstitution ? 4 : isHeadProduct ? 16 : 12;
              votes.set(m.category.id, (votes.get(m.category.id) ?? 0) + delta);
              seenForWord.add(m.category.id);
            }
          }
        }
        const catMap = index.wordToCategories.get(v);
        if (catMap) {
          for (const [catId, weight] of catMap.entries()) {
            if (!seenForWord.has(catId)) {
              const scaled = isInstitution
                ? Math.max(1, Math.floor(weight * 0.4))
                : isHeadProduct
                  ? weight + 3
                  : weight;
              votes.set(catId, (votes.get(catId) ?? 0) + scaled);
              seenForWord.add(catId);
            }
          }
        }
      }
    }

    for (const [catId, voteScore] of votes.entries()) {
      const cat = index.categoryMap.get(catId);
      if (!cat) continue;
      if (voteScore >= 5) {
        addHit({
          type: 'keyword',
          id: `v:${cat.id}:${norm}`,
          label: toTitleLabel(rawQuery),
          subtitle: cat.label,
          categoryId: cat.id,
          category: cat,
          score: 620 + Math.min(180, voteScore * 8),
        });
      }
    }
  }

  // 5. Strict fuzzy matching: ONLY >= 5 letters (max 1 edit), >= 8 letters (max 2 edits), NEVER avoid or root-inflection mismatches
  if (candidates.size === 0) {
    const contentWords = words.filter((w) => w.length >= 5 && !STOPWORDS.has(w));
    for (const w of contentWords) {
      const maxDist = w.length >= 8 ? 2 : 1;
      for (const term of index.fuzzyTerms) {
        if (term.avoid) continue;
        if (Math.abs(term.word.length - w.length) > maxDist) continue;
        if (isDistinctRootInflectionPair(w, term.word)) continue;
        const dist = damerauLevenshtein(w, term.word);
        if (dist <= maxDist) {
          if (term.merchantIdx !== undefined) {
            const m = index.merchants[term.merchantIdx];
            addHit({
              type: 'merchant',
              id: `m:${m.merchant.name}`,
              label: m.merchant.name,
              subtitle: m.category.label,
              categoryId: m.category.id,
              merchant: m.merchant,
              category: m.category,
              score: 480 - dist * 60,
            });
          } else {
            const cat = index.categoryMap.get(term.categoryId);
            if (cat && !cat.avoid) {
              addHit({
                type: 'keyword',
                id: `f:${cat.id}:${term.word}`,
                label: toTitleLabel(term.word),
                subtitle: cat.label,
                categoryId: cat.id,
                category: cat,
                score: 420 - dist * 60,
              });
            }
          }
        }
      }
    }
  }

  // Ensure an ambiguous single word never leaves "Do not use" as the sole category
  if (words.length === 1 && candidates.size > 0) {
    const sortedSoFar = [...candidates.values()].sort((a, b) => b.score - a.score);
    const hasOnlyAvoid = sortedSoFar.every((h) => h.category.avoid);
    if (hasOnlyAvoid) {
      const voteCatMap = index.wordToCategories.get(norm) ?? index.wordToCategories.get(singularNorm);
      if (voteCatMap) {
        for (const [catId, weight] of voteCatMap.entries()) {
          const cat = index.categoryMap.get(catId);
          if (cat && !cat.avoid && weight >= 3) {
            addHit({
              type: 'keyword',
              id: `amb:${cat.id}:${norm}`,
              label: toTitleLabel(rawQuery),
              subtitle: cat.label,
              categoryId: cat.id,
              category: cat,
              score: Math.max(870, sortedSoFar[0].score - 40),
            });
          }
        }
      }
    }
  }

  // Deduplicate by keeping highest-scoring hit per (merchant or categoryId for keyword/category)
  const sorted = [...candidates.values()].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.type !== b.type) return a.type === 'merchant' ? -1 : 1;
    return a.label.localeCompare(b.label);
  });

  // Deduplicate identical categoryId keyword/category duplicates when a merchant of that category already leads,
  // unless they are distinct merchants or ambiguous top categories.
  const deduped: SearchHit[] = [];
  const seenMerchantOrCat = new Set<string>();
  for (const hit of sorted) {
    const dedupKey = hit.merchant ? `m:${hit.merchant.name}` : `c:${hit.categoryId}`;
    if (seenMerchantOrCat.has(dedupKey)) continue;
    seenMerchantOrCat.add(dedupKey);
    deduped.push({
      ...hit,
      winner: computeHitWinner(index.data, hit.category, hit.merchant, options),
    });
    if (deduped.length >= limit) break;
  }

  // Check if top two hits belong to distinct categories with close scores -> "Did you mean"
  const didYouMean: SearchHit[] = [];
  if (deduped.length >= 2) {
    const first = deduped[0];
    const secondDistinct = deduped.find((h) => h.categoryId !== first.categoryId);
    if (secondDistinct && first.score - secondDistinct.score <= 80 && secondDistinct.score >= 620) {
      didYouMean.push(first, secondDistinct);
    }
  }

  return {
    hits: deduped,
    didYouMean,
    unmatched: deduped.length === 0,
  };
}

// Backward-compatible wrapper used by tests & deep link lookup
const cachedIndexMap = new WeakMap<CardsData, SearchIndex>();

function getDefaultIndex(data: CardsData): SearchIndex {
  let idx = cachedIndexMap.get(data);
  if (!idx) {
    idx = buildSearchIndex(data);
    cachedIndexMap.set(data, idx);
  }
  return idx;
}

export function searchDestinations(
  data: CardsData,
  rawQuery: string,
  limitOrOptions: number | SearchOptions = 6
): SearchHit[] {
  const options: SearchOptions =
    typeof limitOrOptions === 'number' ? { limit: limitOrOptions } : limitOrOptions;
  const idx = options.index ?? getDefaultIndex(data);
  return searchWithIndex(idx, rawQuery, options).hits;
}

export function findDestinationByQuery(
  data: CardsData,
  query: string,
  index?: SearchIndex,
  customAliases?: Record<string, string>
): { merchant?: MerchantDef; category: CategoryDef; label?: string } | null {
  const norm = normalizeText(query);
  if (!norm) return null;

  const idx = index ?? getDefaultIndex(data);
  const exactCat =
    idx.categoryMap.get(query) ?? data.categories.find((c) => normalizeText(c.label) === norm);
  if (exactCat) {
    return { category: exactCat };
  }

  const res = searchWithIndex(idx, query, { limit: 1, customAliases });
  if (res.hits.length === 0) return null;
  const top = res.hits[0];
  return {
    merchant: top.merchant,
    category: top.category,
    label: top.merchant ? top.merchant.name : top.label,
  };
}

export function getSuggestedFallbackCategories(data: CardsData): CategoryDef[] {
  const preferredIds = [
    'groceries',
    'shopping',
    'dining',
    'local_shops',
    'apparel',
    'utilities',
  ];
  return preferredIds
    .map((id) => data.categories.find((c) => c.id === id))
    .filter((c): c is CategoryDef => Boolean(c));
}
