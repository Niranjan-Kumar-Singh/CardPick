import type { CustomCategoryOverride, UserCard } from './types';

export type SuggestionType = 'keyword' | 'merchant' | 'card' | 'wrong_rule';

export interface CardRuleSuggestionPayload {
  name: string;
  issuer: string;
  network: string;
  form: string;
  supports: string[];
  baseRate: number;
  minTxn?: number;
  pointValueRupees?: number;
  overrides: CustomCategoryOverride[];
}

export interface SuggestionRecord {
  id: string;
  type: SuggestionType;
  text: string;
  categoryId?: string;
  cardRules?: CardRuleSuggestionPayload;
  details?: string;
  appVersion: string;
  dataVersion: string;
  sentAt: number;
}

export interface SuggestionsState {
  enabled: boolean;
  queue: SuggestionRecord[];
  sentLog: Array<{ key: string; sentAt: number }>;
}

export interface SuggestFormConfig {
  url: string;
  fields: {
    type: string;
    text: string;
    category: string;
    details: string;
    appVer: string;
    dataVer: string;
    sentAt: string;
  };
}

export const MAX_SUGGESTIONS_PER_DAY = 10;
export const MAX_SUGGESTION_TEXT_LEN = 80;
export const MAX_SUGGESTION_COMMENT_LEN = 140;
const DAY_MS = 24 * 60 * 60 * 1000;

export function getDefaultSuggestionsState(): SuggestionsState {
  return {
    enabled: false,
    queue: [],
    sentLog: [],
  };
}

export function sanitizeSuggestionsState(raw: unknown): SuggestionsState {
  if (!raw || typeof raw !== 'object') return getDefaultSuggestionsState();
  const r = raw as Record<string, unknown>;
  const queue: SuggestionRecord[] = Array.isArray(r.queue)
    ? r.queue
        .filter((item): item is SuggestionRecord => {
          if (!item || typeof item !== 'object') return false;
          const x = item as Record<string, unknown>;
          return (
            typeof x.id === 'string' &&
            (x.type === 'keyword' ||
              x.type === 'merchant' ||
              x.type === 'card' ||
              x.type === 'wrong_rule') &&
            typeof x.text === 'string' &&
            typeof x.appVersion === 'string' &&
            typeof x.dataVersion === 'string' &&
            typeof x.sentAt === 'number' &&
            Number.isFinite(x.sentAt)
          );
        })
        .slice(0, 50)
    : [];
  const sentLog = Array.isArray(r.sentLog)
    ? r.sentLog
        .filter(
          (item): item is { key: string; sentAt: number } =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as { key?: unknown }).key === 'string' &&
            typeof (item as { sentAt?: unknown }).sentAt === 'number'
        )
        .slice(0, 200)
    : [];
  return {
    enabled: Boolean(r.enabled),
    queue,
    sentLog,
  };
}

export function getSuggestFormConfig(
  envOverride?: Record<string, string | undefined>
): SuggestFormConfig | null {
  let env: Record<string, string | undefined>;
  if (envOverride) {
    env = envOverride;
  } else {
    try {
      env = import.meta.env as unknown as Record<string, string | undefined>;
    } catch {
      return null;
    }
  }
  const url = String(env.VITE_SUGGEST_FORM_URL ?? '').trim();
  const type = String(env.VITE_SUGGEST_FIELD_TYPE ?? '').trim();
  const text = String(env.VITE_SUGGEST_FIELD_TEXT ?? '').trim();
  const category = String(env.VITE_SUGGEST_FIELD_CATEGORY ?? '').trim();
  const details = String(env.VITE_SUGGEST_FIELD_DETAILS ?? '').trim();
  const appVer = String(env.VITE_SUGGEST_FIELD_APPVER ?? '').trim();
  const dataVer = String(env.VITE_SUGGEST_FIELD_DATAVER ?? '').trim();
  const sentAt = String(env.VITE_SUGGEST_FIELD_SENTAT ?? '').trim();

  if (!url || !type || !text || !category || !details || !appVer || !dataVer || !sentAt) {
    return null;
  }
  return {
    url,
    fields: { type, text, category, details, appVer, dataVer, sentAt },
  };
}

export function normalizeSuggestionText(raw: string, maxLen: number): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, maxLen);
}

/** Reject text containing "@", any run of 8+ digits (allowing spaces or hyphens), or PAN format. */
export function containsSensitivePattern(text: string): boolean {
  if (text.includes('@')) return true;
  if (/\d(?:[ -]?\d){7,}/.test(text)) return true;
  if (/\b[A-Z]{5}[0-9]{4}[A-Z]\b/i.test(text)) return true;
  return false;
}

export function buildSuggestionDedupeKey(input: {
  type: SuggestionType;
  text: string;
  categoryId?: string;
  details?: string;
}): string {
  return `${input.type}|${input.text.toLowerCase().trim()}|${(input.categoryId ?? '').toLowerCase()}|${(input.details ?? '').toLowerCase().slice(0, 80)}`;
}

/**
 * Extract ONLY shareable reward rules from a custom card using the explicit bank-facing card name.
 * Never reads or includes nickname, short name, last4, limit, openingBalance, billingDay, dueDay, annualFee, notes, or transactions.
 */
export function buildCardRuleSuggestionPayload(
  card: UserCard,
  bankCardName: string
): CardRuleSuggestionPayload {
  const safeName = normalizeSuggestionText(bankCardName, MAX_SUGGESTION_TEXT_LEN);
  const overrides: CustomCategoryOverride[] = (card.rules?.overrides ?? []).map((ov) => ({
    categoryId: ov.categoryId,
    rate: ov.rate,
    ...(ov.noRewards !== undefined ? { noRewards: ov.noRewards } : {}),
    ...(ov.capSpendRupees !== undefined ? { capSpendRupees: ov.capSpendRupees } : {}),
    ...(ov.minTxn !== undefined ? { minTxn: ov.minTxn } : {}),
  }));
  return {
    name: safeName,
    issuer: normalizeSuggestionText(card.issuer, MAX_SUGGESTION_TEXT_LEN),
    network: card.network,
    form: card.form,
    supports: [...card.supports],
    baseRate: card.rules?.baseRate ?? 0,
    ...(card.rules?.minTxn !== undefined ? { minTxn: card.rules.minTxn } : {}),
    ...(card.rules?.pointValueRupees !== undefined
      ? { pointValueRupees: card.rules.pointValueRupees }
      : {}),
    overrides,
  };
}

export function buildSuggestionRecord(
  input: {
    type: SuggestionType;
    text: string;
    categoryId?: string;
    card?: UserCard;
    details?: string;
    appVersion: string;
    dataVersion: string;
    honeypot?: string;
  },
  nowMs: number = Date.now()
): { ok: true; record: SuggestionRecord } | { ok: false; reason: 'honeypot' | 'empty' | 'sensitive' } {
  if (input.honeypot && input.honeypot.trim().length > 0) {
    return { ok: false, reason: 'honeypot' };
  }
  const maxLen =
    input.type === 'wrong_rule' ? MAX_SUGGESTION_COMMENT_LEN : MAX_SUGGESTION_TEXT_LEN;
  const cleanText = normalizeSuggestionText(input.text, maxLen);
  if (!cleanText) {
    return { ok: false, reason: 'empty' };
  }
  if (containsSensitivePattern(cleanText) || (input.details && containsSensitivePattern(input.details))) {
    return { ok: false, reason: 'sensitive' };
  }

  const cardRules =
    input.type === 'card' && input.card
      ? buildCardRuleSuggestionPayload(input.card, cleanText)
      : undefined;

  return {
    ok: true,
    record: {
      id: `sug_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      type: input.type,
      text: cleanText,
      ...(input.categoryId ? { categoryId: input.categoryId } : {}),
      ...(cardRules ? { cardRules } : {}),
      ...(input.details
        ? { details: normalizeSuggestionText(input.details, MAX_SUGGESTION_COMMENT_LEN) }
        : {}),
      appVersion: input.appVersion,
      dataVersion: input.dataVersion,
      sentAt: nowMs,
    },
  };
}

export function enqueueSuggestion(
  state: SuggestionsState,
  input: Parameters<typeof buildSuggestionRecord>[0],
  nowMs: number = Date.now()
): {
  nextState: SuggestionsState;
  queued: boolean;
  reason?: 'disabled' | 'honeypot' | 'empty' | 'sensitive' | 'duplicate' | 'daily_limit';
  record?: SuggestionRecord;
} {
  if (!state.enabled) {
    return { nextState: state, queued: false, reason: 'disabled' };
  }

  const recentSentCount = state.sentLog.filter((entry) => nowMs - entry.sentAt < DAY_MS).length;
  const recentQueuedCount = state.queue.filter((item) => nowMs - item.sentAt < DAY_MS).length;
  if (recentSentCount + recentQueuedCount >= MAX_SUGGESTIONS_PER_DAY) {
    return { nextState: state, queued: false, reason: 'daily_limit' };
  }

  const built = buildSuggestionRecord(input, nowMs);
  if (!built.ok) {
    return { nextState: state, queued: false, reason: built.reason };
  }

  const key = buildSuggestionDedupeKey({
    type: built.record.type,
    text: built.record.text,
    categoryId: built.record.categoryId,
    details: built.record.details,
  });
  const dupSent = state.sentLog.some((e) => e.key === key);
  const dupQueued = state.queue.some(
    (q) =>
      buildSuggestionDedupeKey({
        type: q.type,
        text: q.text,
        categoryId: q.categoryId,
        details: q.details,
      }) === key
  );
  if (dupSent || dupQueued) {
    return { nextState: state, queued: false, reason: 'duplicate' };
  }

  return {
    queued: true,
    record: built.record,
    nextState: {
      ...state,
      queue: [...state.queue, built.record],
    },
  };
}

export function buildSuggestionFormData(
  record: SuggestionRecord,
  config: SuggestFormConfig
): FormData {
  const fd = new FormData();
  fd.append(config.fields.type, record.type);
  fd.append(config.fields.text, record.text);
  fd.append(config.fields.category, record.categoryId ?? '');
  fd.append(
    config.fields.details,
    record.cardRules ? JSON.stringify(record.cardRules) : record.details ?? ''
  );
  fd.append(config.fields.appVer, record.appVersion);
  fd.append(config.fields.dataVer, record.dataVersion);
  fd.append(config.fields.sentAt, new Date(record.sentAt).toISOString());
  return fd;
}

export function formatSuggestionCopyText(record: SuggestionRecord): string {
  const payload = {
    type: record.type,
    text: record.text,
    ...(record.categoryId ? { categoryId: record.categoryId } : {}),
    ...(record.cardRules ? { cardRules: record.cardRules } : {}),
    ...(record.details ? { details: record.details } : {}),
    appVersion: record.appVersion,
    dataVersion: record.dataVersion,
    sentAt: new Date(record.sentAt).toISOString(),
  };
  return `CardPick suggestion:\n${JSON.stringify(payload, null, 2)}`;
}

export async function sendQueuedSuggestions(options: {
  state: SuggestionsState;
  config: SuggestFormConfig | null;
  isOnline?: boolean;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<{ nextState: SuggestionsState; sentCount: number; failedCount: number }> {
  const { state, config, isOnline = true, fetchImpl, nowMs = Date.now() } = options;
  if (!state.enabled || !config || !isOnline || state.queue.length === 0) {
    return { nextState: state, sentCount: 0, failedCount: 0 };
  }

  const remaining: SuggestionRecord[] = [];
  const addedLog: Array<{ key: string; sentAt: number }> = [];
  let sentCount = 0;
  let failedCount = 0;

  for (const item of state.queue) {
    try {
      const reqInit: RequestInit = {
        method: 'POST',
        mode: 'no-cors',
        body: buildSuggestionFormData(item, config),
      };
      if (fetchImpl) {
        await fetchImpl(config.url, reqInit);
      } else {
        await globalThis.fetch(config.url, reqInit);
      }
      addedLog.push({
        key: buildSuggestionDedupeKey({
          type: item.type,
          text: item.text,
          categoryId: item.categoryId,
          details: item.details,
        }),
        sentAt: nowMs,
      });
      sentCount += 1;
    } catch {
      remaining.push(item);
      failedCount += 1;
    }
  }

  return {
    sentCount,
    failedCount,
    nextState: {
      ...state,
      queue: remaining,
      sentLog: [...addedLog, ...state.sentLog].slice(0, 200),
    },
  };
}
