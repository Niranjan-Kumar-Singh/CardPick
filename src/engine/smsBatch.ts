import { buildSmsFingerprint, extractTimeHmFromSms } from './analytics';
import { getTodayYmdIST } from './cycles';
import type { SearchIndex } from './search';
import {
  matchCardFromSms,
  parseBankMessage,
  type ParsedBankMessage,
} from './smsParse';
import { getMerchantSuggestionsForLog } from './txDraft';
import type { CategoryDef, Channel, Transaction, UserCard } from './types';

export interface RawSmsRecord {
  body: string;
  dateYmd?: string;
  dateMs?: number;
}

export interface SmsBatchCandidate {
  key: string;
  amountPaise: number;
  merchant: string;
  dateYmd: string;
  txTime?: string;
  smsFingerprint?: string;
  type: 'spend' | 'refund';
  last4?: string;
  matchedCardId?: string;
  matchStatus: 'matched' | 'ambiguous' | 'none' | 'missing';
  matchReason?: 'last4' | 'issuer' | 'manual';
  categoryId: string;
  categoryLabel: string;
  channel: Channel;
  isDuplicate: boolean;
  selected: boolean;
}

export interface SmsBatchSummary {
  totalScanned: number;
  skippedOtp: number;
  skippedNonSpend: number;
  skippedNoAmount: number;
  duplicatesCount: number;
  matchedNewCount: number;
  unmatchedNewCount: number;
  candidates: SmsBatchCandidate[];
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function epochMsToYmdIST(epochMs: number): string | undefined {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return undefined;
  // Shift by +05:30 (IST) before reading UTC date parts
  const ist = new Date(epochMs + 5.5 * 3600 * 1000);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth() + 1;
  const d = ist.getUTCDate();
  if (y < 2000 || y > 2100) return undefined;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Parse standard XML exports created by Android "SMS Backup & Restore"
 * (works 100% locally without DOMParser so unit tests and Web Workers work too).
 */
export function parseSmsBackupXml(xmlText: string): RawSmsRecord[] {
  const out: RawSmsRecord[] = [];
  const smsTagRegex = /<sms\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = smsTagRegex.exec(xmlText)) !== null) {
    const attrs = match[1];
    const bodyMatch = attrs.match(/\bbody="([^"]*)"/i);
    if (!bodyMatch) continue;
    const body = decodeXmlEntities(bodyMatch[1]).trim();
    if (!body) continue;
    const dateMatch = attrs.match(/\bdate="(\d+)"/i);
    const dateMs = dateMatch ? Number(dateMatch[1]) : undefined;
    const dateYmd = dateMs ? epochMsToYmdIST(dateMs) : undefined;
    out.push({ body, dateYmd, dateMs });
  }
  return out;
}

/**
 * Split bulk pasted bank messages into individual SMS records.
 * Handles blank-line-separated paragraphs OR line-per-SMS pastes.
 */
export function splitBulkBankMessages(rawText: string): RawSmsRecord[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Prefer blank-line separation when present
  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  if (blocks.length > 1) {
    return blocks.map((body) => ({ body }));
  }

  // Otherwise split by single newline if multiple lines each look like separate messages
  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length > 1 && lines.filter((l) => /(?:Rs\.?|INR|₹)/i.test(l)).length >= 2) {
    return lines.map((body) => ({ body }));
  }

  return [{ body: normalized }];
}

function makeDedupKey(
  cardId: string | undefined,
  last4: string | undefined,
  type: string,
  amountPaise: number,
  dateYmd: string,
  txTime?: string
): string {
  return `${cardId ?? last4 ?? 'any'}|${type}|${amountPaise}|${dateYmd}|${txTime ?? 'notime'}`;
}

/**
 * Run local bank SMS parsing, card last-4 matching, merchant auto-categorisation,
 * and deduplication against existing ledger transactions.
 */
export function buildSmsImportPreview(input: {
  records: RawSmsRecord[];
  userCards: UserCard[];
  existingTransactions: Transaction[];
  categories: CategoryDef[];
  searchIndex?: SearchIndex | null;
  customAliases?: Record<string, string>;
  todayYmd?: string;
}): SmsBatchSummary {
  const today = input.todayYmd ?? getTodayYmdIST();
  const activeCards = input.userCards.filter((c) => !c.archivedAt);
  const existingKeys = new Set<string>();
  const cardLast4ById = new Map<string, string | undefined>();
  for (const c of input.userCards) {
    cardLast4ById.set(c.id, c.last4);
  }

  for (const tx of input.existingTransactions) {
    existingKeys.add(makeDedupKey(tx.cardId, cardLast4ById.get(tx.cardId), tx.type, tx.amount, tx.date, tx.txTime));
    // Also guard by last4 in case card was matched similarly
    const l4 = cardLast4ById.get(tx.cardId);
    if (l4) {
      existingKeys.add(makeDedupKey(undefined, l4, tx.type, tx.amount, tx.date, tx.txTime));
    }
  }

  let skippedOtp = 0;
  let skippedNonSpend = 0;
  let skippedNoAmount = 0;
  let duplicatesCount = 0;
  const seenInBatch = new Set<string>();
  const candidates: SmsBatchCandidate[] = [];

  for (let i = 0; i < input.records.length; i += 1) {
    const rec = input.records[i];
    const parsed = parseBankMessage(rec.body);
    if (!parsed.ok) {
      if (parsed.reason === 'otp') skippedOtp += 1;
      else if (parsed.reason === 'no_amount') skippedNoAmount += 1;
      else skippedNonSpend += 1;
      continue;
    }

    const p: ParsedBankMessage = parsed;
    const matchRes = matchCardFromSms(p.last4, rec.body, activeCards);
    const matchedCardId = matchRes.status === 'matched' ? matchRes.cardId : undefined;
    const matchReason = matchRes.status === 'matched' ? matchRes.reason : undefined;
    const dateYmd = p.dateYmd && p.dateYmd <= today ? p.dateYmd : rec.dateYmd && rec.dateYmd <= today ? rec.dateYmd : today;
    const txTime = extractTimeHmFromSms(rec.body, rec.dateMs);
    const merchant = p.merchant || (p.type === 'refund' ? 'Refund' : 'Bank spend');

    // Auto-pick category from merchant using rule-based SMS noise stripping + local search engine
    // (prefer checking raw SMS body merchant hints like "Swiggy Instamart" before falling back to shopping)
    const sugg = p.merchant
      ? getMerchantSuggestionsForLog({
          query: p.merchant,
          searchIndex: input.searchIndex,
          categories: input.categories,
          customAliases: input.customAliases,
          limit: 1,
        })
      : [];
    const fallbackCat = input.categories.find((c) => c.id === 'shopping') ?? input.categories[0];
    const categoryId = sugg[0]?.categoryId ?? fallbackCat?.id ?? 'shopping';
    const categoryLabel =
      sugg[0]?.categoryLabel ?? fallbackCat?.label ?? 'Online and general shopping';
    const channel: Channel = sugg[0]?.defaultChannel ?? 'online';

    const smsFingerprint = matchedCardId
      ? buildSmsFingerprint({
          cardId: matchedCardId,
          type: p.type,
          amountPaise: p.amountPaise,
          dateYmd,
          txTime,
          merchant,
        })
      : undefined;
    const dedupKey = makeDedupKey(matchedCardId, p.last4, p.type, p.amountPaise, dateYmd, txTime);
    const isDuplicate = existingKeys.has(dedupKey) || seenInBatch.has(dedupKey);
    seenInBatch.add(dedupKey);
    if (isDuplicate) duplicatesCount += 1;

    candidates.push({
      key: `${i}_${dedupKey}`,
      amountPaise: p.amountPaise,
      merchant,
      dateYmd,
      txTime,
      smsFingerprint,
      type: p.type,
      last4: p.last4,
      matchedCardId,
      matchStatus: matchRes.status,
      matchReason,
      categoryId,
      categoryLabel,
      channel,
      isDuplicate,
      selected: !isDuplicate && Boolean(matchedCardId),
    });
  }

  const matchedNewCount = candidates.filter((c) => !c.isDuplicate && Boolean(c.matchedCardId)).length;
  const unmatchedNewCount = candidates.filter((c) => !c.isDuplicate && !c.matchedCardId).length;

  return {
    totalScanned: input.records.length,
    skippedOtp,
    skippedNonSpend,
    skippedNoAmount,
    duplicatesCount,
    matchedNewCount,
    unmatchedNewCount,
    candidates,
  };
}
