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
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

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

export interface GeminiAssistantReply {
  text: string;
  proposedTx?: ProposedTransactionAction;
}

const GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'log_transaction',
        description:
          'Prepare a credit card transaction for the user to confirm and log in CardPick. Always use exact cardId and categoryId from the provided context.',
        parameters: {
          type: 'OBJECT',
          properties: {
            amountRupees: { type: 'NUMBER', description: 'Transaction amount in INR rupees (> 0).' },
            cardId: { type: 'STRING', description: 'Exact id of the user card.' },
            merchant: { type: 'STRING', description: 'Merchant or shop name (e.g. Domino\'s, Blinkit).' },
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
          'Ask CardPick\'s real deterministic ranking engine which card earns the highest reward for a category and optional amount.',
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
        name: 'get_spending_summary',
        description: 'Get the user\'s real spending, rewards earned, and missed rewards for this billing cycle.',
        parameters: { type: 'OBJECT', properties: {} },
      },
    ],
  },
];

function buildSystemContext(input: {
  runtimeData: CardsData;
  userCards: UserCard[];
  todayYmd: string;
}): string {
  const activeCards = input.userCards.filter((c) => !c.archivedAt);
  const cardLines = activeCards
    .map((c) => `- id="${c.id}" name="${c.nickname}" short="${c.short}" last4="${c.last4 ?? ''}" supports=${c.supports.join('/')}`)
    .join('\n');
  const catLines = input.runtimeData.categories
    .filter((c) => !c.avoid)
    .map((c) => `- id="${c.id}" label="${c.label}"`)
    .join('\n');

  return `You are CardPick Assistant inside an Indian personal credit card tracker PWA.
Today's date (IST): ${input.todayYmd}.
User's active cards:
${cardLines || '(none)'}

Available categories:
${catLines}

Rules:
- For logging a spend/refund/bill payment or parsing a bank SMS alert, ALWAYS call log_transaction. Never ask the user to manually copy JSON.
- For "which card should I use" questions, ALWAYS call find_best_card so you give the exact deterministic reward rate from CardPick (never invent reward rates).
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
  fetchImpl?: typeof fetch;
}): Promise<GeminiAssistantReply> {
  const key = input.apiKey.trim();
  if (!key) {
    throw new Error('Add your free Google AI Studio Gemini API key in Settings first.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error("You're offline. Connect to the internet to use the Gemini assistant.");
  }

  const model = input.model?.trim() || DEFAULT_GEMINI_MODEL;
  const todayYmd = input.todayYmd ?? getTodayYmdIST();
  const f = input.fetchImpl ?? fetch;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;

  const systemInstruction = {
    parts: [
      {
        text: buildSystemContext({
          runtimeData: input.runtimeData,
          userCards: input.userCards,
          todayYmd,
        }),
      },
    ],
  };

  const resp = await f(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction,
      contents: [{ role: 'user', parts: [{ text: input.prompt }] }],
      tools: GEMINI_TOOLS,
    }),
  });

  if (!resp.ok) {
    if (resp.status === 400 || resp.status === 403) {
      throw new Error('Gemini API key was rejected. Check your key in Settings.');
    }
    if (resp.status === 429) {
      throw new Error('Gemini free-tier rate limit reached. Wait a moment and try again.');
    }
    throw new Error(`Gemini request failed (HTTP ${resp.status}).`);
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
  const activeCards = input.userCards.filter((c) => !c.archivedAt);

  if (fnCall.name === 'log_transaction') {
    const amountRupees = Number(args.amountRupees);
    if (!Number.isFinite(amountRupees) || amountRupees <= 0) {
      return { text: 'I could not find a valid rupee amount to log.' };
    }
    const requestedCardId = typeof args.cardId === 'string' ? args.cardId : '';
    const card =
      activeCards.find((c) => c.id === requestedCardId) ?? activeCards[0];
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

export async function testGeminiApiKey(apiKey: string, model?: string, fetchImpl?: typeof fetch): Promise<void> {
  const key = apiKey.trim();
  if (!key) throw new Error('Enter your Gemini API key first.');
  const m = model?.trim() || DEFAULT_GEMINI_MODEL;
  const f = fetchImpl ?? fetch;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(key)}`;
  const resp = await f(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
    }),
  });
  if (!resp.ok) {
    if (resp.status === 400 || resp.status === 403) {
      throw new Error('Invalid API key or Gemini API not enabled.');
    }
    if (resp.status === 429) {
      throw new Error('Rate limit reached on this key. It appears valid — try again shortly.');
    }
    throw new Error(`Connection failed (HTTP ${resp.status}).`);
  }
}
