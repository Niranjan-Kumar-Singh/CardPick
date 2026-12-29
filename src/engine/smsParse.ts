import { rupeesToPaise } from './format';
import type { UserCard } from './types';

export interface ParsedBankMessage {
  ok: true;
  amountPaise: number;
  merchant?: string;
  dateYmd?: string;
  type: 'spend' | 'refund';
  last4?: string;
  confidence: 'high' | 'medium';
}

export interface RejectedBankMessage {
  ok: false;
  reason: 'empty' | 'otp' | 'non_spend' | 'no_amount';
  message: string;
}

export type SmsParseResult = ParsedBankMessage | RejectedBankMessage;

export type Last4MatchResult =
  | { status: 'matched'; cardId: string; card: UserCard }
  | { status: 'ambiguous'; last4: string; matches: UserCard[] }
  | { status: 'none'; last4: string }
  | { status: 'missing' };

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

// Refuse any message containing OTP / secret verification code signals
const OTP_WORD_PATTERN =
  /\b(?:otp|one[\s-]?time[\s-]?password|verification\s+code|security\s+code|login\s+code|secret\s+code|passcode|mpin|cvv)\b/i;
const CODE_WITH_DIGITS_PATTERN =
  /\bcode\b[\s:=#-]{0,12}\d{4,8}\b|\b\d{4,8}\b[\s.,;:-]{0,16}(?:is\s+your\s+)?(?:otp|code)\b/i;

// Non-spend / informational / promotional alerts that must never prefill a transaction
const NON_SPEND_PATTERN =
  /\b(?:payment\s+received|thank\s+you\s+for\s+(?:your\s+)?payment|received\s+(?:a\s+)?payment|bill\s+payment\s+(?:of|received|successful)|available\s+(?:credit\s+)?limit|avl\s+limit\s+is|statement\s+(?:is\s+)?generated|total\s+due|min(?:imum)?\s+due|outstanding\s+balance|balance\s+(?:is|alert|update)|pre[\s-]?approved|cashback\s+offer|flat\s+\d+%\s*(?:off|cashback|discount)|special\s+offer|exclusive\s+offer|upgrade\s+your\s+card|apply\s+now|voucher\s+code|promo\s+code|declined|failed|unsuccessful|could\s+not\s+be\s+processed)\b/i;

const REFUND_PATTERN =
  /\b(?:refund(?:ed)?|reversed|reversal|credited\s+back|credited\s+to\s+your\s+(?:credit\s+)?card|credit\s+note)\b/i;

const SPEND_PATTERN =
  /\b(?:spent|debited|used\s+for|used\s+at|charged|purchase|txn|transaction|paid\s+at)\b/i;

function normalizeSpaces(input: string): string {
  return input.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function toValidYmd(day: number, month: number, rawYear: number): string | undefined {
  const year = rawYear < 100 ? 2000 + rawYear : rawYear;
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return undefined;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return undefined;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function extractDateYmd(text: string): string | undefined {
  // DD-Dec-26 / 28 Dec 2026 / 28-December-2026
  const alphaMatch = text.match(
    /\b(\d{1,2})[\s/-](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|January|February|March|April|June|July|August|September|October|November|December)[\s/-](\d{2,4})\b/i
  );
  if (alphaMatch) {
    const d = Number(alphaMatch[1]);
    const m = MONTHS[alphaMatch[2].toLowerCase()];
    const y = Number(alphaMatch[3]);
    if (m) return toValidYmd(d, m, y);
  }

  // DD-MM-YY / DD-MM-YYYY / DD/MM/YYYY
  const numMatch = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/);
  if (numMatch) {
    const d = Number(numMatch[1]);
    const m = Number(numMatch[2]);
    const y = Number(numMatch[3]);
    return toValidYmd(d, m, y);
  }

  return undefined;
}

function extractAmountPaise(text: string): number | null {
  const m = text.match(/(?:Rs\.?|INR|₹)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i);
  if (!m) return null;
  const cleaned = m[1].replace(/,/g, '');
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val <= 0) return null;
  return rupeesToPaise(val);
}

function extractLast4(text: string): string | undefined {
  const patterns = [
    /\b(?:credit\s+)?card\s+(?:no\.?\s*)?(?:ending\s*(?:with|in)?\.?\s*)?(?:[:#xX*-]{1,8}\s*)?(\d{4})\b/i,
    /\bending\s+(?:with|in)?\.?\s*(?:[:#xX*-]{1,8}\s*)?(\d{4})\b/i,
    /\b(?:a\/c|acct?|account)\s+(?:no\.?\s*)?(?:ending\s*(?:with|in)?\.?\s*)?(?:[xX*]{1,8}\s*)(\d{4})\b/i,
    /[xX*]{1,6}\s*(\d{4})\b/,
  ];
  for (const pat of patterns) {
    const m = text.match(pat);
    if (m && /^\d{4}$/.test(m[1])) {
      return m[1];
    }
  }
  return undefined;
}

function cleanMerchantCandidate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw
    .replace(/\s+(?:avl\.?\s*(?:lmt|limit)|available\s+limit|not\s+you|if\s+not|ref\s*(?:no)?|info:?|to\s+block|call\s+\d).*$/i, '')
    .replace(/\s+on\s+\d{1,2}[-/\s](?:\d{1,2}|[A-Za-z]{3,9})[-/\s]\d{2,4}.*$/i, '')
    .replace(/\s+via\s+.+$/i, '')
    .replace(/[.,;:!?'"\s]+$/g, '')
    .replace(/^[.,;:!?'"\s]+/g, '')
    .trim();
  if (cleaned.length < 2) return undefined;
  // Refuse obvious non-merchant trailing phrases
  if (/^(?:your|the|card|bank|india|upi|online|pos|info)$/i.test(cleaned)) {
    return undefined;
  }
  // Keep readable casing: if ALL CAPS, convert words to Title Case (keeps short acronyms reasonable)
  if (cleaned === cleaned.toUpperCase() && /[A-Z]{3,}/.test(cleaned)) {
    cleaned = cleaned
      .toLowerCase()
      .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
  }
  return cleaned.slice(0, 60);
}

function extractMerchant(text: string, type: 'spend' | 'refund'): string | undefined {
  if (type === 'refund') {
    const mFrom = text.match(/\bfrom\s+([A-Za-z0-9&'.*\- ]{2,60}?)(?:\s+on\s+|\s+avl|\s+ref|[.,;]|$)/i);
    const cleaned = cleanMerchantCandidate(mFrom?.[1]);
    if (cleaned) return cleaned;
  }

  // Standard "at MERCHANT on DATE" or "at MERCHANT."
  const mAt = text.match(
    /\bat\s+([A-Za-z0-9&'.*\- ]{2,60}?)(?:\s+on\s+\d{1,2}[-/\s](?:\d{1,2}|[A-Za-z]{3,9})[-/\s]\d{2,4}|\s+on\s+|\s+avl|\s+ref|\s+for\s+|\s+via\s+|[.,;]|$)/i
  );
  if (mAt) {
    const cleaned = cleanMerchantCandidate(mAt[1]);
    if (cleaned) return cleaned;
  }

  // ICICI format: "... on 28-Dec-26 on BLINKIT."
  const mAfterDateOn = text.match(
    /\bon\s+\d{1,2}[-/\s](?:\d{1,2}|[A-Za-z]{3,9})[-/\s]\d{2,4}\s+on\s+([A-Za-z0-9&'.*\- ]{2,60}?)(?:\s+avl|\s+ref|\s+if\s+not|[.,;]|$)/i
  );
  if (mAfterDateOn) {
    const cleaned = cleanMerchantCandidate(mAfterDateOn[1]);
    if (cleaned) return cleaned;
  }

  // "towards MERCHANT"
  const mTowards = text.match(
    /\btowards\s+([A-Za-z0-9&'.*\- ]{2,60}?)(?:\s+on\s+|\s+avl|\s+ref|[.,;]|$)/i
  );
  if (mTowards) {
    const cleaned = cleanMerchantCandidate(mTowards[1]);
    if (cleaned) return cleaned;
  }

  return undefined;
}

/**
 * Local, offline, conservative parser for Indian credit card SMS/notification text.
 * Never stores, sends, or logs the input message. Refuses OTPs and non-spend alerts.
 */
export function parseBankMessage(rawText: string): SmsParseResult {
  const text = normalizeSpaces(rawText ?? '');
  if (!text) {
    return {
      ok: false,
      reason: 'empty',
      message: 'Paste a bank spend or refund message first.',
    };
  }

  // 1. Refuse OTP or verification-code messages outright for safety
  if (OTP_WORD_PATTERN.test(text) || CODE_WITH_DIGITS_PATTERN.test(text)) {
    return {
      ok: false,
      reason: 'otp',
      message: 'This looks like an OTP or code, so it was not read for your safety.',
    };
  }

  // 2. Determine transaction type conservatively
  const isRefund = REFUND_PATTERN.test(text);
  const isSpend = SPEND_PATTERN.test(text);

  // Check balance/offer/payment-received/declined patterns before accepting spends
  if (NON_SPEND_PATTERN.test(text) && !isRefund) {
    // Watch out for valid spend SMS that include trailing "Avl Limit: Rs.XX"
    const looksLikeSpendWithTrailingLimit =
      isSpend && !/\b(?:payment\s+received|thank\s+you\s+for\s+(?:your\s+)?payment|received\s+(?:a\s+)?payment|bill\s+payment|statement\s+(?:is\s+)?generated|total\s+due|min(?:imum)?\s+due|pre[\s-]?approved|cashback\s+offer|flat\s+\d+%|special\s+offer|exclusive\s+offer|upgrade\s+your\s+card|apply\s+now|voucher\s+code|promo\s+code|declined|failed|unsuccessful|could\s+not\s+be\s+processed|balance\s+(?:is|alert|update))\b/i.test(text);
    if (!looksLikeSpendWithTrailingLimit) {
      return {
        ok: false,
        reason: 'non_spend',
        message: 'No card spend or refund found in this message.',
      };
    }
  }

  if (!isRefund && !isSpend) {
    return {
      ok: false,
      reason: 'non_spend',
      message: 'No card spend or refund found in this message.',
    };
  }

  const type: 'spend' | 'refund' = isRefund ? 'refund' : 'spend';

  // 3. Extract required amount
  const amountPaise = extractAmountPaise(text);
  if (!amountPaise) {
    return {
      ok: false,
      reason: 'no_amount',
      message: 'Could not find a clear rupee amount in this message.',
    };
  }

  const last4 = extractLast4(text);
  const dateYmd = extractDateYmd(text);
  const merchant = extractMerchant(text, type);

  const confidence: 'high' | 'medium' =
    merchant && (dateYmd || last4) ? 'high' : 'medium';

  return {
    ok: true,
    amountPaise,
    merchant,
    dateYmd,
    type,
    last4,
    confidence,
  };
}

export type SmartCardMatchResult =
  | { status: 'matched'; cardId: string; card: UserCard; reason: 'last4' | 'issuer' }
  | { status: 'ambiguous'; last4: string; matches: UserCard[] }
  | { status: 'none'; last4: string }
  | { status: 'missing' };

const ISSUER_PATTERNS: Array<{ match: RegExp; keys: string[] }> = [
  { match: /\bhdfc(?:\s+bank)?\b/i, keys: ['hdfc'] },
  { match: /\bicici(?:\s+bank)?\b/i, keys: ['icici'] },
  { match: /\baxis(?:\s+bank)?\b/i, keys: ['axis'] },
  { match: /\bidfc(?:\s+first)?(?:\s+bank)?\b/i, keys: ['idfc'] },
  { match: /\bsbi(?:\s+card)?\b|\bstate\s+bank\b/i, keys: ['sbi'] },
  { match: /\bkotak(?:\s+mahindra)?\b/i, keys: ['kotak'] },
  { match: /\bau(?:\s+small\s+finance|\s+bank)\b/i, keys: ['au'] },
  { match: /\bamex\b|\bamerican\s+express\b/i, keys: ['amex', 'american express'] },
  { match: /\bindusind\b/i, keys: ['indusind'] },
  { match: /\brbl(?:\s+bank)?\b/i, keys: ['rbl'] },
  { match: /\byes\s+bank\b/i, keys: ['yes'] },
  { match: /\bonecard\b|\bone\s+card\b/i, keys: ['onecard', 'one card'] },
  { match: /\bfederal(?:\s+bank)?\b/i, keys: ['federal'] },
  { match: /\bhsbc\b/i, keys: ['hsbc'] },
  { match: /\bstandard\s+chartered\b|\bsc\s+bank\b/i, keys: ['standard chartered'] },
  { match: /\bkiwi\b/i, keys: ['kiwi'] },
  { match: /\bsuper\.?money\b/i, keys: ['super.money', 'supermoney'] },
  { match: /\bslice\b/i, keys: ['slice'] },
];

/**
 * Smart card matching:
 * 1. Exact last-4 digits match when present (strictly refuses guessing on conflicting last-4).
 * 2. When last-4 is missing, matches bank/issuer name ONLY if the user owns exactly one card from that bank.
 */
export function matchCardFromSms(
  last4: string | undefined,
  rawText: string,
  cards: UserCard[]
): SmartCardMatchResult {
  const byLast4 = matchCardByLast4(last4, cards);
  if (byLast4.status === 'matched') {
    return { status: 'matched', cardId: byLast4.cardId, card: byLast4.card, reason: 'last4' };
  }
  if (byLast4.status === 'ambiguous' || byLast4.status === 'none') {
    return byLast4;
  }

  const active = cards.filter((c) => !c.archivedAt);
  const text = rawText ?? '';
  for (const entry of ISSUER_PATTERNS) {
    if (!entry.match.test(text)) continue;
    const matches = active.filter((c) => {
      const hay = `${c.issuer ?? ''} ${c.nickname ?? ''} ${c.short ?? ''}`.toLowerCase();
      return entry.keys.some((k) => hay.includes(k));
    });
    if (matches.length === 1) {
      return { status: 'matched', cardId: matches[0].id, card: matches[0], reason: 'issuer' };
    }
  }

  return { status: 'missing' };
}

/**
 * Match extracted card last-4 digits against active (non-archived) user cards.
 * Auto-selects ONLY when exactly one card matches.
 */
export function matchCardByLast4(
  last4: string | undefined,
  cards: UserCard[]
): Last4MatchResult {
  if (!last4 || !/^\d{4}$/.test(last4)) {
    return { status: 'missing' };
  }
  const activeMatches = cards.filter(
    (c) => !c.archivedAt && c.last4 && c.last4.trim() === last4
  );
  if (activeMatches.length === 1) {
    return { status: 'matched', cardId: activeMatches[0].id, card: activeMatches[0] };
  }
  if (activeMatches.length > 1) {
    return { status: 'ambiguous', last4, matches: activeMatches };
  }
  return { status: 'none', last4 };
}
