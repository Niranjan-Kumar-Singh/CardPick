import { getTodayYmdIST } from './cycles';
import { formatPaise, formatRate } from './format';
import { computeInsightsSummary, deriveLedgerCapUsage } from './ledger';
import { rankCards } from './rank';
import type {
  CapAdjustmentEntry,
  CardsData,
  Channel,
  Transaction,
  TransactionType,
  UserCard,
} from './types';

export const GEMINI_KEY_STORAGE_KEY = 'cardpick.gemini-key.v1';
export const GEMINI_MODEL_STORAGE_KEY = 'cardpick.gemini-model.v1';
export const GEMINI_CONSENT_STORAGE_KEY = 'cardpick.gemini-consent.v1';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function hasGeminiConsent(): boolean {
  try {
    return window.localStorage.getItem(GEMINI_CONSENT_STORAGE_KEY) === 'accepted';
  } catch {
    return false;
  }
}

export function setGeminiConsent(accepted: boolean): void {
  try {
    if (accepted) {
      window.localStorage.setItem(GEMINI_CONSENT_STORAGE_KEY, 'accepted');
    } else {
      window.localStorage.removeItem(GEMINI_CONSENT_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export interface GenericCardAlias {
  aliasId: string; // e.g. "card_1"
  aliasLabel: string; // e.g. "Card 1"
  card: UserCard;
}

export function buildGenericCardAliases(activeCards: UserCard[]): GenericCardAlias[] {
  return activeCards.map((card, idx) => ({
    aliasId: `card_${idx + 1}`,
    aliasLabel: `Card ${idx + 1}`,
    card,
  }));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Scrubs owned card last-4 digits, nicknames, and short names from outgoing prompts/SMS
 * before sending to Google Gemini, replacing them with generic labels ("Card 1", etc.).
 */
export function anonymizePromptForGemini(
  rawPrompt: string,
  aliases: GenericCardAlias[]
): { sanitizedPrompt: string; matchedCard?: UserCard } {
  let out = rawPrompt;
  let matchedCard: UserCard | undefined;

  for (const a of aliases) {
    const l4 = a.card.last4?.trim();
    if (l4 && /^\d{4}$/.test(l4)) {
      const re = new RegExp(`(?:[xX*#\\-]+)?\\b${escapeRegExp(l4)}\\b`, 'g');
      if (re.test(out)) {
        if (!matchedCard) matchedCard = a.card;
        out = out.replace(re, a.aliasLabel);
      }
    }
    for (const label of [a.card.nickname, a.card.short]) {
      const clean = label?.trim();
      if (!clean || clean.length < 3) continue;
      const re = new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'gi');
      if (re.test(out)) {
        if (!matchedCard) matchedCard = a.card;
        out = out.replace(re, a.aliasLabel);
      }
    }
  }

  return { sanitizedPrompt: out, matchedCard };
}

export const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-4-hydrogen',
  'gemini-4-helium',
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-3.7-flash',
  'gemini-3.8-flash',
] as const;

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export interface GeminiSettings {
  apiKey: string;
  model: string;
}

export function loadGeminiSettings(): GeminiSettings {
  try {
    const apiKey = window.localStorage.getItem(GEMINI_KEY_STORAGE_KEY)?.trim() ?? '';
    const model =
      window.localStorage.getItem(GEMINI_MODEL_STORAGE_KEY)?.trim() || DEFAULT_GEMINI_MODEL;
    return { apiKey, model };
  } catch {
    return { apiKey: '', model: DEFAULT_GEMINI_MODEL };
  }
}

export function saveGeminiSettings(settings: GeminiSettings): void {
  try {
    const key = settings.apiKey.trim();
    const model = settings.model.trim() || DEFAULT_GEMINI_MODEL;
    if (!key) {
      window.localStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
    } else {
      window.localStorage.setItem(GEMINI_KEY_STORAGE_KEY, key);
    }
    window.localStorage.setItem(GEMINI_MODEL_STORAGE_KEY, model);
  } catch {
    // Ignore storage quota/unavailable errors
  }
}

export function clearGeminiKey(): void {
  try {
    window.localStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function sanitizeApiError(rawMsg: string | undefined, apiKey: string): string {
  if (!rawMsg) return '';
  return rawMsg
    .replace(apiKey, '[redacted]')
    .replace(/AIza[A-Za-z0-9_-]{10,}/g, '[redacted]')
    .replace(/AQ\.[A-Za-z0-9_.-]{10,}/g, '[redacted]')
    .trim()
    .slice(0, 180);
}

async function readGoogleErrorMessage(resp: Response, apiKey: string): Promise<string> {
  try {
    const data = (await resp.json()) as { error?: { message?: string } };
    return sanitizeApiError(data?.error?.message, apiKey);
  } catch {
    return '';
  }
}

function callFetch(
  customFetch: typeof fetch | undefined,
  url: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  if (customFetch) return customFetch(url, init);
  return globalThis.fetch(url, init);
}

/**
 * Dynamically list models available to this API key and pick the best active Flash model
 * that supports generateContent (avoids hardcoded-model HTTP 404 when Google rotates names).
 */
export async function discoverBestGeminiModel(
  apiKey: string,
  fetchImpl?: typeof fetch
): Promise<string | null> {
  const key = apiKey.trim();
  if (!key) return null;
  try {
    const resp = await callFetch(fetchImpl, `${GEMINI_API_BASE}/models`, {
      method: 'GET',
      headers: { 'x-goog-api-key': key },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    const candidates = (data.models ?? [])
      .filter(
        (m) =>
          typeof m.name === 'string' &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => m.name!.replace(/^models\//, ''))
      .filter(
        (id) =>
          id.startsWith('gemini-') &&
          !/embedding|imagen|veo|tts|audio|live|aqa|robotics|computer-use|learnlm/i.test(id)
      );

    if (candidates.length === 0) return null;

    // Score: prefer flash-lite / flash (fast & reliable on free tier), non-preview stable, higher version
    const score = (id: string): number => {
      let s = 0;
      if (id.includes('flash-lite')) s += 115;
      else if (id.includes('flash')) s += 100;
      if (id.includes('hydrogen') || id.includes('helium')) s += 95;
      if (id.includes('pro')) s += 20;
      if (!/preview|exp/i.test(id)) s += 15;
      const verMatch = id.match(/^gemini-(\d+(?:\.\d+)?)/);
      if (verMatch) s += Number(verMatch[1]) * 10;
      if (/-latest$/i.test(id)) s += 4;
      return s;
    };

    candidates.sort((a, b) => score(b) - score(a));
    return candidates[0] ?? null;
  } catch {
    return null;
  }
}

async function postGenerateContent(input: {
  apiKey: string;
  model: string;
  body: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ resp: Response; usedModel: string }> {
  const send = async (m: string): Promise<Response> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 10_000) : null;
    try {
      return await callFetch(
        input.fetchImpl,
        `${GEMINI_API_BASE}/models/${encodeURIComponent(m)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': input.apiKey,
          },
          body: JSON.stringify(input.body),
          signal: controller?.signal,
        }
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  // Try preferred model first (skipping known-retired 2.5-flash), then curated fast fallbacks
  const queue: string[] = [];
  const rawPreferred = input.model.trim() || DEFAULT_GEMINI_MODEL;
  const preferred = rawPreferred === 'gemini-2.5-flash' ? DEFAULT_GEMINI_MODEL : rawPreferred;
  if (preferred) queue.push(preferred);
  for (const m of GEMINI_FALLBACK_MODELS) {
    if (!queue.includes(m)) queue.push(m);
  }

  let lastResp: Response | null = null;
  let lastModel = preferred;
  let lastErr: unknown = null;

  for (const candidate of queue) {
    lastModel = candidate;
    try {
      const resp = await send(candidate);
      if (resp.ok) {
        if (candidate !== preferred) {
          saveGeminiSettings({ apiKey: input.apiKey, model: candidate });
        }
        return { resp, usedModel: candidate };
      }
      lastResp = resp;
      // Stop immediately on real auth/key errors (never waste time retrying invalid keys)
      if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        return { resp, usedModel: candidate };
      }
      // Retry next model on 404 (retired/unavailable), 503 (overloaded), or 429 (model quota busy)
      if (resp.status !== 404 && resp.status !== 503 && resp.status !== 429) {
        return { resp, usedModel: candidate };
      }
    } catch (err) {
      lastErr = err;
    }
  }

  // Final dynamic discovery pass if every curated model returned 404/503/429
  const discovered = await discoverBestGeminiModel(input.apiKey, input.fetchImpl);
  if (discovered && !queue.includes(discovered)) {
    lastModel = discovered;
    const resp = await send(discovered);
    if (resp.ok) {
      saveGeminiSettings({ apiKey: input.apiKey, model: discovered });
    }
    return { resp, usedModel: discovered };
  }

  if (lastResp) {
    return { resp: lastResp, usedModel: lastModel };
  }
  throw lastErr instanceof Error ? lastErr : new Error('Could not reach Gemini API.');
}

export interface ProposedTransactionAction {
  type: TransactionType;
  cardId: string;
  cardName: string;
  amountRupees: number;
  merchant: string;
  categoryId: string;
  categoryLabel: string;
  channel: Channel;
  dateYmd: string;
  note: string;
}

export interface GeminiSourceLink {
  title: string;
  uri: string;
}

export interface GeminiAssistantReply {
  text: string;
  proposedTx?: ProposedTransactionAction;
  exactCardMatched?: boolean;
  sources?: GeminiSourceLink[];
  webSearchUsed?: boolean;
}

const GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'log_transaction',
        description:
          'Prepare a credit card transaction for the user to log in CardPick using the generic cardId (e.g. "card_1").',
        parameters: {
          type: 'OBJECT',
          properties: {
            amountRupees: { type: 'NUMBER', description: 'Transaction amount in INR rupees (> 0).' },
            cardId: { type: 'STRING', description: 'Generic alias id of the user card (e.g. card_1, card_2).' },
            merchant: { type: 'STRING', description: "Merchant or shop name (e.g. Domino's, Blinkit)." },
            categoryId: { type: 'STRING', description: 'Exact categoryId from the context list.' },
            channel: { type: 'STRING', enum: ['online', 'swipe', 'upi'] },
            type: { type: 'STRING', enum: ['spend', 'refund', 'payment'] },
            dateYmd: { type: 'STRING', description: 'Date YYYY-MM-DD (default today).' },
            note: { type: 'STRING', description: 'Short optional note.' },
          },
          required: ['amountRupees', 'categoryId', 'merchant'],
        },
      },
      {
        name: 'find_best_card',
        description:
          "Ask CardPick's real deterministic ranking engine which card earns the highest reward for a category and optional amount.",
        parameters: {
          type: 'OBJECT',
          properties: {
            categoryId: { type: 'STRING', description: 'Exact categoryId from the context list.' },
            amountRupees: { type: 'NUMBER', description: 'Optional spend amount in INR.' },
            channel: { type: 'STRING', enum: ['online', 'swipe', 'upi'] },
          },
          required: ['categoryId'],
        },
      },
      {
        name: 'search_web_offers',
        description:
          'Search the live internet (Google Search) for current offers, instant discounts, cashback promos, or best card recommendations for a specific product, website, or merchant using the user owned credit cards.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: {
              type: 'STRING',
              description: 'Search query including product/merchant and Indian credit card offers.',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'get_spending_summary',
        description: "Get the user's real spending, rewards earned, and missed rewards for this billing cycle.",
        parameters: { type: 'OBJECT', properties: {} },
      },
    ],
  },
];

function extractGroundedSources(json: {
  candidates?: Array<{
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
    };
  }>;
}): GeminiSourceLink[] {
  const chunks = json.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const out: GeminiSourceLink[] = [];
  for (const ch of chunks) {
    const uri = ch.web?.uri?.trim();
    if (!uri || !uri.startsWith('https://') || seen.has(uri)) continue;
    seen.add(uri);
    out.push({
      title: (ch.web?.title?.trim() || new URL(uri).hostname).slice(0, 80),
      uri,
    });
    if (out.length >= 5) break;
  }
  return out;
}

function resolveUserCardFromArgs(input: {
  aliases: GenericCardAlias[];
  requestedCardId: string;
  localMatchedCard?: UserCard;
}): { card: UserCard | undefined; exactMatch: boolean } {
  const { aliases, requestedCardId, localMatchedCard } = input;
  if (aliases.length === 0) return { card: undefined, exactMatch: false };

  // 1. Exact generic alias returned by Gemini (e.g. "card_1" or "Card 1")
  const normReq = requestedCardId.trim().toLowerCase();
  if (normReq) {
    const hit = aliases.find(
      (a) =>
        a.aliasId.toLowerCase() === normReq ||
        a.aliasLabel.toLowerCase() === normReq ||
        a.card.id.toLowerCase() === normReq
    );
    if (hit) return { card: hit.card, exactMatch: true };
  }

  // 2. Card matched locally BEFORE sending to Gemini (from last-4 digits or card nickname)
  if (localMatchedCard) {
    return { card: localMatchedCard, exactMatch: true };
  }

  return { card: aliases[0].card, exactMatch: aliases.length === 1 };
}

async function runGroundedWebSearch(input: {
  query: string;
  apiKey: string;
  model: string;
  userCards: UserCard[];
  aliases: GenericCardAlias[];
  todayYmd: string;
  runtimeData?: CardsData;
  enabledCardIds?: Set<string>;
  transactions?: Transaction[];
  capAdjustments?: CapAdjustmentEntry[];
  fetchImpl?: typeof fetch;
}): Promise<GeminiAssistantReply> {
  // Privacy: NEVER send real card nicknames, issuers, or last-4 digits to Gemini
  const cardNames = input.aliases
    .map((a) => `- ${a.aliasLabel} (supports: ${a.card.supports.join('/')})`)
    .join('\n');

  const sysText = `You are CardPick Assistant helping an Indian shopper pick the best credit card they ALREADY own using live Google Search results.
Today (IST): ${input.todayYmd}.
User's cards (never suggest cards they don't own as the primary winner unless clearly labeled as an optional tip):
${cardNames || '(no cards added yet)'}

Search the web for current Indian offers, instant bank discounts, merchant reward exclusions, and cashback rules. Answer clearly in 2-5 concise sentences with ₹ amounts when known.`;

  const baseBody = {
    systemInstruction: { parts: [{ text: sysText }] },
    contents: [{ role: 'user', parts: [{ text: input.query }] }],
    generationConfig: {
      maxOutputTokens: 700,
      temperature: 0.2,
    },
  };

  // Build ordered grounding attempt queue (try google_search first, then camelCase googleSearch across models)
  const groundingModels: string[] = [];
  const preferred = input.model.trim() || DEFAULT_GEMINI_MODEL;
  if (preferred && preferred !== 'gemini-2.5-flash') groundingModels.push(preferred);
  for (const m of ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-4-hydrogen', 'gemini-4-helium', 'gemini-flash-latest']) {
    if (!groundingModels.includes(m)) groundingModels.push(m);
  }

  const toolVariants: Array<Record<string, unknown>> = [
    { google_search: {} },
    { googleSearch: {} },
  ];

  let lastReason = '';
  for (const toolCfg of toolVariants) {
    let fieldUnsupported = false;
    for (const candidate of groundingModels) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 14_000) : null;
      try {
        const resp = await callFetch(
          input.fetchImpl,
          `${GEMINI_API_BASE}/models/${encodeURIComponent(candidate)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': input.apiKey,
            },
            body: JSON.stringify({ ...baseBody, tools: [toolCfg] }),
            signal: controller?.signal,
          }
        );

        if (resp.ok) {
          const json = (await resp.json()) as {
            candidates?: Array<{
              finishReason?: string;
              content?: { parts?: Array<{ text?: string }> };
              groundingMetadata?: {
                groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
              };
            }>;
          };
          const cand = json.candidates?.[0];
          const text = (cand?.content?.parts ?? [])
            .map((p) => p.text ?? '')
            .join(' ')
            .trim();
          const sources = extractGroundedSources(json);
          if (text) {
            const suffix =
              cand?.finishReason === 'MAX_TOKENS' ? ' (shortened for length)' : '';
            return {
              text: `${text}${suffix}`,
              sources,
              webSearchUsed: true,
            };
          }
          lastReason = cand?.finishReason === 'MAX_TOKENS' ? 'response hit token limit' : 'empty response';
          continue;
        }

        const detail = await readGoogleErrorMessage(resp, input.apiKey);
        lastReason = detail || `HTTP ${resp.status}`;
        // Invalid API key: stop immediately
        if (resp.status === 401) {
          throw new Error('Gemini API key was rejected. Check your key in Settings.');
        }
        // If snake_case tool name itself isn't recognized, jump straight to camelCase variant
        if (resp.status === 400 && /unknown name|cannot find field/i.test(detail)) {
          fieldUnsupported = true;
          break;
        }
      } catch (err) {
        if (err instanceof Error && /rejected/i.test(err.message)) throw err;
        lastReason = err instanceof Error ? err.message : 'network error';
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    if (!fieldUnsupported) break;
  }

  // Graceful fallback: if live Google Search grounding hits free-tier quota/token/tool limits,
  // still give the user a smart answer based on their owned cards instead of a dead red error!
  let localCardPickNote = '';
  if (input.runtimeData && input.enabledCardIds) {
    const lowerQ = input.query.toLowerCase();
    const matchedMerchant = input.runtimeData.merchants.find(
      (m) =>
        lowerQ.includes(m.name.toLowerCase()) ||
        m.aliases.some((a) => a.length >= 3 && lowerQ.includes(a.toLowerCase()))
    );
    if (matchedMerchant) {
      const amtMatch = input.query.match(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*)/i);
      const amount = amtMatch ? Number(amtMatch[1].replace(/,/g, '')) : undefined;
      const capUsage = deriveLedgerCapUsage(
        input.runtimeData.caps,
        input.runtimeData.categories,
        input.userCards,
        input.transactions ?? [],
        input.capAdjustments ?? []
      );
      const ranked = rankCards({
        data: input.runtimeData,
        categoryId: matchedMerchant.category,
        channel: matchedMerchant.channels[0] ?? 'online',
        amount: amount && amount > 0 ? amount : undefined,
        usedByCapGroup: capUsage,
        enabledCardIds: input.enabledCardIds,
      });
      if (ranked.winner) {
        const rewardText =
          amount && ranked.winner.reward > 0
            ? ` (~₹${Math.round(ranked.winner.reward).toLocaleString('en-IN')} back)`
            : '';
        localCardPickNote = `CardPick pick for ${matchedMerchant.name}: **${ranked.winner.card.name}** (${formatRate(ranked.winner.rate)}${rewardText}).`;
      }
    }
  }

  if (localCardPickNote) {
    return {
      text: `${localCardPickNote}\n\n(Live Google Search grounding is currently out of free-tier quota on this key, so this uses CardPick's built-in reward engine.)`,
      webSearchUsed: false,
    };
  }

  try {
    const { resp } = await postGenerateContent({
      apiKey: input.apiKey,
      model: preferred,
      body: {
        systemInstruction: {
          parts: [
            {
              text: `You are CardPick Assistant. Live Google Search grounding is unavailable right now (${lastReason || 'quota/token limit'}).
User's owned credit cards:
${cardNames || '(no cards added yet)'}
Answer briefly in 2-4 plain-English sentences using general Indian credit card knowledge and the user's cards. Remind them clearly to verify time-limited bank instant discounts on the checkout page.`,
            },
          ],
        },
        contents: [{ role: 'user', parts: [{ text: input.query }] }],
        generationConfig: { maxOutputTokens: 450, temperature: 0.2 },
      },
      fetchImpl: input.fetchImpl,
    });
    if (resp.ok) {
      const json = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = (json.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? '')
        .join(' ')
        .trim();
      if (text) {
        return {
          text: `Live web search isn't available on this API key right now (free-tier quota/tool limit) — here's the best guidance from your cards:\n\n${text}`,
          webSearchUsed: false,
        };
      }
    }
  } catch {
    // Fall through to clean message
  }

  throw new Error(
    `Live web search is unavailable on this key right now (${lastReason || 'quota or token limit'}). Try turning off "Search live web" to use CardPick's built-in card ranking.`
  );
}

function buildSystemContext(input: {
  runtimeData: CardsData;
  aliases: GenericCardAlias[];
  todayYmd: string;
}): string {
  const cardLines = input.aliases
    .map(
      (a) => `- id="${a.aliasId}" label="${a.aliasLabel}" supports=${a.card.supports.join('/')}`
    )
    .join('\n');
  const catLines = input.runtimeData.categories
    .filter((c) => !c.avoid)
    .map((c) => `- id="${c.id}" label="${c.label}"`)
    .join('\n');

  return `You are CardPick Assistant inside an Indian personal credit card tracker app.
Today's date (IST): ${input.todayYmd}.
User's active cards (anonymized — use only these generic ids/labels):
${cardLines || '(none)'}

Available categories:
${catLines}

Rules:
- For logging a spend/refund/bill payment or parsing a bank SMS alert, ALWAYS call log_transaction using the generic cardId (e.g. "card_1"). Never ask the user to manually copy JSON.
- For current offers, instant discounts, product shopping comparisons (e.g. phones, laptops, flights, sales), or anything requiring up-to-date internet info, call search_web_offers.
- For standard reward-rate questions ("which card for groceries/dining/fuel"), call find_best_card so you give CardPick's exact deterministic reward rate.
- For spending/rewards questions, ALWAYS call get_spending_summary.
- Keep replies concise (1-3 short sentences), plain English, INR format (₹).`;
}

export async function runGeminiAssistant(input: {
  prompt: string;
  apiKey: string;
  model?: string;
  runtimeData: CardsData;
  enabledCardIds: Set<string>;
  userCards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  todayYmd?: string;
  forceWebSearch?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<GeminiAssistantReply> {
  const key = input.apiKey.trim();
  if (!key) {
    throw new Error('Add your free Google AI Studio Gemini API key in Settings first.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error("You're offline. Connect to the internet to use the Gemini assistant.");
  }

  const todayYmd = input.todayYmd ?? getTodayYmdIST();
  const modelToUse = input.model?.trim() || DEFAULT_GEMINI_MODEL;
  const activeCards = input.userCards.filter((c) => !c.archivedAt);
  const aliases = buildGenericCardAliases(activeCards);
  const { sanitizedPrompt, matchedCard: localMatchedCard } = anonymizePromptForGemini(
    input.prompt,
    aliases
  );

  // Explicit "Search web" mode runs grounded Google Search directly (cannot mix with functionDeclarations)
  if (input.forceWebSearch) {
    return runGroundedWebSearch({
      query: sanitizedPrompt,
      apiKey: key,
      model: modelToUse,
      userCards: input.userCards,
      aliases,
      todayYmd,
      runtimeData: input.runtimeData,
      enabledCardIds: input.enabledCardIds,
      transactions: input.transactions,
      capAdjustments: input.capAdjustments,
      fetchImpl: input.fetchImpl,
    });
  }

  const { resp } = await postGenerateContent({
    apiKey: key,
    model: modelToUse,
    body: {
      systemInstruction: {
        parts: [
          {
            text: buildSystemContext({
              runtimeData: input.runtimeData,
              aliases,
              todayYmd,
            }),
          },
        ],
      },
      contents: [{ role: 'user', parts: [{ text: sanitizedPrompt }] }],
      tools: GEMINI_TOOLS,
    },
    fetchImpl: input.fetchImpl,
  });

  if (!resp.ok) {
    const detail = await readGoogleErrorMessage(resp, key);
    if (resp.status === 400 || resp.status === 403 || resp.status === 401) {
      throw new Error(
        detail
          ? `Gemini key error: ${detail}`
          : 'Gemini API key was rejected. Make sure you created a standard key at aistudio.google.com/apikey.'
      );
    }
    if (resp.status === 429) {
      throw new Error('Gemini free-tier rate limit reached. Wait a moment and try again.');
    }
    throw new Error(
      detail ? `Gemini error (HTTP ${resp.status}): ${detail}` : `Gemini request failed (HTTP ${resp.status}).`
    );
  }

  const json = (await resp.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          text?: string;
          functionCall?: { name?: string; args?: Record<string, unknown> };
        }>;
      };
    }>;
  };

  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const fnCall = parts.find((p) => p.functionCall)?.functionCall;

  if (!fnCall?.name) {
    const text = parts
      .map((p) => p.text ?? '')
      .join(' ')
      .trim();
    return { text: text || 'I could not understand that request. Try asking about a spend or card.' };
  }

  const args = fnCall.args ?? {};

  if (fnCall.name === 'log_transaction') {
    const amountRupees = Number(args.amountRupees);
    if (!Number.isFinite(amountRupees) || amountRupees <= 0) {
      return { text: 'I could not find a valid rupee amount to log.' };
    }
    const resolved = resolveUserCardFromArgs({
      aliases,
      requestedCardId: typeof args.cardId === 'string' ? args.cardId : '',
      localMatchedCard,
    });
    const card = resolved.card;
    if (!card) {
      return { text: 'Add a credit card first so I know which card to log this on.' };
    }
    const requestedCatId = typeof args.categoryId === 'string' ? args.categoryId : 'shopping';
    const cat =
      input.runtimeData.categories.find((c) => c.id === requestedCatId) ??
      input.runtimeData.categories.find((c) => c.id === 'shopping') ??
      input.runtimeData.categories[0];
    const channel: Channel =
      args.channel === 'swipe' || args.channel === 'upi' ? args.channel : 'online';
    const type: TransactionType =
      args.type === 'refund' || args.type === 'payment' ? args.type : 'spend';
    const dateYmd =
      typeof args.dateYmd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dateYmd) && args.dateYmd <= todayYmd
        ? args.dateYmd
        : todayYmd;
    const merchant =
      typeof args.merchant === 'string' && args.merchant.trim()
        ? args.merchant.trim().slice(0, 60)
        : 'Quick spend';
    const note = typeof args.note === 'string' ? args.note.trim().slice(0, 120) : '';

    return {
      text: `Ready to log ₹${amountRupees.toLocaleString('en-IN')} at ${merchant} on ${card.short}. Tap Confirm below to save.`,
      exactCardMatched: resolved.exactMatch,
      proposedTx: {
        type,
        cardId: card.id,
        cardName: card.nickname,
        amountRupees,
        merchant,
        categoryId: cat.id,
        categoryLabel: cat.label,
        channel,
        dateYmd,
        note,
      },
    };
  }

  if (fnCall.name === 'search_web_offers') {
    const q = typeof args.query === 'string' && args.query.trim() ? args.query.trim() : sanitizedPrompt;
    const { sanitizedPrompt: safeQ } = anonymizePromptForGemini(q, aliases);
    try {
      return await runGroundedWebSearch({
        query: safeQ,
        apiKey: key,
        model: modelToUse,
        userCards: input.userCards,
        aliases,
        todayYmd,
        runtimeData: input.runtimeData,
        enabledCardIds: input.enabledCardIds,
        transactions: input.transactions,
        capAdjustments: input.capAdjustments,
        fetchImpl: input.fetchImpl,
      });
    } catch (err) {
      return {
        text: err instanceof Error ? err.message : 'Could not complete live web search right now.',
      };
    }
  }

  if (fnCall.name === 'find_best_card') {
    const requestedCatId = typeof args.categoryId === 'string' ? args.categoryId : 'shopping';
    const channel: Channel =
      args.channel === 'swipe' || args.channel === 'upi' ? args.channel : 'online';
    const amountRupees =
      typeof args.amountRupees === 'number' && args.amountRupees > 0
        ? args.amountRupees
        : undefined;
    const activeCapUsage = deriveLedgerCapUsage(
      input.runtimeData.caps,
      input.runtimeData.categories,
      input.userCards,
      input.transactions,
      input.capAdjustments
    );
    const ranked = rankCards({
      data: input.runtimeData,
      categoryId: requestedCatId,
      channel,
      amount: amountRupees,
      usedByCapGroup: activeCapUsage,
      enabledCardIds: input.enabledCardIds,
    });
    if (!ranked.winner) {
      return {
        text:
          ranked.status === 'avoid'
            ? `Avoid using a credit card for ${ranked.category.label}. Pay by bank UPI or debit.`
            : `No active card earns rewards on ${ranked.category.label}.`,
      };
    }
    const rewardPart =
      amountRupees && ranked.winner.reward > 0
        ? ` (~₹${Math.round(ranked.winner.reward).toLocaleString('en-IN')} back)`
        : '';
    return {
      text: `Use **${ranked.winner.card.name}** for ${ranked.category.label} (${formatRate(ranked.winner.rate)}${rewardPart}).`,
    };
  }

  if (fnCall.name === 'get_spending_summary') {
    const summary = computeInsightsSummary(
      input.userCards,
      input.transactions,
      input.runtimeData.categories
    );
    return {
      text: `This cycle you've spent ${formatPaise(summary.totalCycleSpendPaise)} across ${summary.activeCardsWithSpend} ${summary.activeCardsWithSpend === 1 ? 'card' : 'cards'}, earned about ${formatPaise(summary.totalRewardEarnedPaise)}, and missed about ${formatPaise(summary.totalRewardMissedPaise)}.`,
    };
  }

  return { text: 'Done.' };
}

export async function testGeminiApiKey(
  apiKey: string,
  model?: string,
  fetchImpl?: typeof fetch
): Promise<{ model: string }> {
  const key = apiKey.trim();
  if (!key) throw new Error('Enter your Gemini API key first.');
  const { resp, usedModel } = await postGenerateContent({
    apiKey: key,
    model: model?.trim() || DEFAULT_GEMINI_MODEL,
    body: {
      contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
    },
    fetchImpl,
  });
  if (!resp.ok) {
    const detail = await readGoogleErrorMessage(resp, key);
    if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
      throw new Error(
        detail
          ? `Key rejected: ${detail}`
          : 'Invalid API key or Gemini API not enabled for this project.'
      );
    }
    if (resp.status === 429) {
      throw new Error('Rate limit reached on this key. It appears valid — try again shortly.');
    }
    if (resp.status === 404) {
      throw new Error(
        detail
          ? `Model not found (HTTP 404): ${detail}. Make sure you created a key at aistudio.google.com/apikey (keys usually start with AIza).`
          : 'Gemini model endpoint returned 404. Make sure you created a standard Gemini API key at aistudio.google.com/apikey.'
      );
    }
    throw new Error(
      detail ? `Connection failed (HTTP ${resp.status}): ${detail}` : `Connection failed (HTTP ${resp.status}).`
    );
  }
  saveGeminiSettings({ apiKey: key, model: usedModel });
  return { model: usedModel };
}
