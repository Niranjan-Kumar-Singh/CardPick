import type { CapUsageMap, CardResetDays } from './caps';
import type {
  CapAdjustmentEntry,
  CardForm,
  CardNetwork,
  Channel,
  CycleArchiveSummary,
  Transaction,
  TransactionSource,
  TransactionType,
  UserCard,
} from './types';
import type { AppLockConfig, SavedDestination } from '../state/storage';

const VALID_CHANNELS = new Set<Channel>(['swipe', 'online', 'upi']);
const VALID_NETWORKS = new Set<CardNetwork>(['Visa', 'Mastercard', 'RuPay', 'Amex', 'Diners']);
const VALID_TX_TYPES = new Set<TransactionType>(['spend', 'payment', 'refund']);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function nonEmptyStr(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

export function sanitizeSavedDestination(raw: unknown): SavedDestination | null {
  if (!isRecord(raw)) return null;
  if (!nonEmptyStr(raw.label) || !nonEmptyStr(raw.categoryId)) return null;
  const ch: Channel =
    typeof raw.defaultChannel === 'string' && VALID_CHANNELS.has(raw.defaultChannel as Channel)
      ? (raw.defaultChannel as Channel)
      : 'online';
  return {
    label: raw.label.trim(),
    categoryId: raw.categoryId.trim(),
    merchantName: nonEmptyStr(raw.merchantName) ? raw.merchantName.trim() : undefined,
    defaultChannel: ch,
  };
}

export function sanitizeSavedDestinationList(raw: unknown, maxLen?: number): SavedDestination[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedDestination[] = [];
  for (const item of raw) {
    const clean = sanitizeSavedDestination(item);
    if (clean) out.push(clean);
    if (maxLen !== undefined && out.length >= maxLen) break;
  }
  return out;
}

export function sanitizeCustomAliases(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (nonEmptyStr(k) && nonEmptyStr(v)) {
      out[k] = v.trim();
    }
  }
  return out;
}

export function sanitizeStringArray(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (nonEmptyStr(item)) {
      out.push(item.trim());
      if (out.length >= maxLen) break;
    }
  }
  return out;
}

export function sanitizeChannelMap(raw: unknown): Record<string, Channel> {
  if (!isRecord(raw)) return {};
  const out: Record<string, Channel> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (nonEmptyStr(k) && typeof v === 'string' && VALID_CHANNELS.has(v as Channel)) {
      out[k] = v as Channel;
    }
  }
  return out;
}

export function sanitizeCapUsageMap(raw: unknown): CapUsageMap {
  if (!isRecord(raw)) return {};
  const out: CapUsageMap = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!nonEmptyStr(k) || !isRecord(v)) continue;
    if (typeof v.used === 'number' && Number.isFinite(v.used) && v.used >= 0 && nonEmptyStr(v.cycleKey)) {
      out[k] = { used: v.used, cycleKey: v.cycleKey.trim() };
    }
  }
  return out;
}

export function sanitizeResetDays(raw: unknown, fallback: CardResetDays): CardResetDays {
  const out: CardResetDays = { ...fallback };
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (nonEmptyStr(k) && typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 31) {
      out[k] = Math.round(v);
    }
  }
  return out;
}

export function sanitizeEnabledCards(
  raw: unknown,
  fallback: Record<string, boolean>
): Record<string, boolean> {
  const out: Record<string, boolean> = { ...fallback };
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (nonEmptyStr(k) && typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out;
}

export function sanitizeAppLock(raw: unknown): AppLockConfig | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    typeof raw.enabled !== 'boolean' ||
    !nonEmptyStr(raw.saltHex) ||
    !nonEmptyStr(raw.hashHex) ||
    typeof raw.iterations !== 'number' ||
    !Number.isFinite(raw.iterations) ||
    raw.iterations < 10000
  ) {
    return undefined;
  }
  return {
    enabled: raw.enabled,
    saltHex: raw.saltHex.trim(),
    hashHex: raw.hashHex.trim(),
    iterations: Math.round(raw.iterations),
  };
}

export function sanitizeUserCard(raw: unknown, nowMs: number = Date.now()): UserCard | null {
  if (!isRecord(raw)) return null;
  if (!nonEmptyStr(raw.id) || !nonEmptyStr(raw.nickname)) return null;
  if (typeof raw.limit !== 'number' || !Number.isFinite(raw.limit) || raw.limit < 0) return null;
  if (typeof raw.annualFee !== 'number' || !Number.isFinite(raw.annualFee) || raw.annualFee < 0) {
    return null;
  }
  if (typeof raw.active !== 'boolean') return null;

  const network: CardNetwork =
    typeof raw.network === 'string' && VALID_NETWORKS.has(raw.network as CardNetwork)
      ? (raw.network as CardNetwork)
      : 'Visa';
  const form: CardForm = raw.form === 'virtual' ? 'virtual' : 'physical';

  const supports: Channel[] = Array.isArray(raw.supports)
    ? (raw.supports.filter(
        (c): c is Channel => typeof c === 'string' && VALID_CHANNELS.has(c as Channel)
      ))
    : ['swipe', 'online'];
  const validSupports: Channel[] = supports.length > 0 ? supports : ['swipe', 'online'];

  const theme = isRecord(raw.theme) &&
    nonEmptyStr(raw.theme.from) &&
    nonEmptyStr(raw.theme.to) &&
    nonEmptyStr(raw.theme.accent)
    ? { from: raw.theme.from, to: raw.theme.to, accent: raw.theme.accent }
    : { from: '#161b26', to: '#283146', accent: '#3DF2A6' };

  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : nowMs;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;

  let cleanRules = undefined;
  if (raw.rules !== undefined) {
    if (!isRecord(raw.rules) || typeof raw.rules.baseRate !== 'number' || !Number.isFinite(raw.rules.baseRate)) {
      return null;
    }
    const overrides = Array.isArray(raw.rules.overrides)
      ? raw.rules.overrides.filter(
          (o): o is UserCard['rules'] extends infer R
            ? R extends { overrides: Array<infer O> }
              ? O
              : never
            : never =>
            isRecord(o) &&
            nonEmptyStr(o.categoryId) &&
            typeof o.rate === 'number' &&
            Number.isFinite(o.rate) &&
            o.rate >= 0
        )
      : [];
    cleanRules = {
      baseRate: Math.max(0, raw.rules.baseRate),
      minTxn:
        typeof raw.rules.minTxn === 'number' && Number.isFinite(raw.rules.minTxn)
          ? raw.rules.minTxn
          : undefined,
      pointValueRupees:
        typeof raw.rules.pointValueRupees === 'number' && Number.isFinite(raw.rules.pointValueRupees)
          ? raw.rules.pointValueRupees
          : undefined,
      overrides,
    };
  }

  return {
    id: raw.id.trim(),
    catalogId: nonEmptyStr(raw.catalogId) ? raw.catalogId.trim() : null,
    nickname: raw.nickname.trim(),
    short: nonEmptyStr(raw.short) ? raw.short.trim() : raw.nickname.trim().slice(0, 14),
    issuer: nonEmptyStr(raw.issuer) ? raw.issuer.trim() : 'Custom Bank',
    network,
    form,
    last4:
      typeof raw.last4 === 'string' && /^\d{4}$/.test(raw.last4.trim())
        ? raw.last4.trim()
        : undefined,
    theme,
    role: nonEmptyStr(raw.role) ? raw.role.trim() : undefined,
    limit: Math.round(raw.limit),
    openingBalance:
      typeof raw.openingBalance === 'number' && Number.isFinite(raw.openingBalance)
        ? Math.round(raw.openingBalance)
        : 0,
    limitGroup: nonEmptyStr(raw.limitGroup) ? raw.limitGroup.trim() : undefined,
    billingDay:
      typeof raw.billingDay === 'number' &&
      Number.isFinite(raw.billingDay) &&
      raw.billingDay >= 1 &&
      raw.billingDay <= 31
        ? Math.round(raw.billingDay)
        : undefined,
    dueDay:
      typeof raw.dueDay === 'number' &&
      Number.isFinite(raw.dueDay) &&
      raw.dueDay >= 1 &&
      raw.dueDay <= 31
        ? Math.round(raw.dueDay)
        : undefined,
    annualFee: Math.round(raw.annualFee),
    feeWaiverSpend:
      typeof raw.feeWaiverSpend === 'number' &&
      Number.isFinite(raw.feeWaiverSpend) &&
      raw.feeWaiverSpend > 0
        ? Math.round(raw.feeWaiverSpend)
        : undefined,
    feeMonth:
      typeof raw.feeMonth === 'number' &&
      Number.isFinite(raw.feeMonth) &&
      raw.feeMonth >= 1 &&
      raw.feeMonth <= 12
        ? Math.round(raw.feeMonth)
        : undefined,
    supports: validSupports,
    acceptance:
      raw.acceptance === 'wide' || raw.acceptance === 'limited' || raw.acceptance === 'upi_only'
        ? raw.acceptance
        : undefined,
    rewardCurrency: nonEmptyStr(raw.rewardCurrency) ? raw.rewardCurrency.trim() : undefined,
    verifiedDate: nonEmptyStr(raw.verifiedDate) ? raw.verifiedDate.trim() : undefined,
    notes: Array.isArray(raw.notes) ? sanitizeStringArray(raw.notes, 20) : undefined,
    rules: cleanRules,
    active: raw.active,
    archivedAt:
      typeof raw.archivedAt === 'number' && Number.isFinite(raw.archivedAt)
        ? raw.archivedAt
        : undefined,
    createdAt,
    updatedAt,
  };
}

export function sanitizeTransaction(raw: unknown, nowMs: number = Date.now()): Transaction | null {
  if (!isRecord(raw)) return null;
  if (!nonEmptyStr(raw.id) || !nonEmptyStr(raw.cardId) || !nonEmptyStr(raw.merchant)) {
    return null;
  }
  if (!nonEmptyStr(raw.categoryId)) return null;
  if (typeof raw.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date.trim())) {
    return null;
  }
  if (typeof raw.type !== 'string' || !VALID_TX_TYPES.has(raw.type as TransactionType)) {
    return null;
  }
  if (typeof raw.amount !== 'number' || !Number.isFinite(raw.amount) || raw.amount < 0) {
    return null;
  }
  if (typeof raw.channel !== 'string' || !VALID_CHANNELS.has(raw.channel as Channel)) {
    return null;
  }

  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : nowMs;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;

  return {
    id: raw.id.trim(),
    cardId: raw.cardId.trim(),
    type: raw.type as TransactionType,
    amount: Math.round(raw.amount),
    date: raw.date.trim(),
    merchant: raw.merchant.trim(),
    categoryId: raw.categoryId.trim(),
    note: typeof raw.note === 'string' ? raw.note : '',
    channel: raw.channel as Channel,
    rewardEstimate:
      typeof raw.rewardEstimate === 'number' && Number.isFinite(raw.rewardEstimate) && raw.rewardEstimate >= 0
        ? Math.round(raw.rewardEstimate)
        : 0,
    bestCardId: nonEmptyStr(raw.bestCardId) ? raw.bestCardId.trim() : raw.cardId.trim(),
    bestReward:
      typeof raw.bestReward === 'number' && Number.isFinite(raw.bestReward) && raw.bestReward >= 0
        ? Math.round(raw.bestReward)
        : 0,
    source:
      raw.source === 'manual' || raw.source === 'sms' || raw.source === 'ai'
        ? (raw.source as TransactionSource)
        : undefined,
    txTime:
      typeof raw.txTime === 'string' && /^\d{2}:\d{2}$/.test(raw.txTime.trim())
        ? raw.txTime.trim()
        : undefined,
    smsFingerprint: nonEmptyStr(raw.smsFingerprint) ? raw.smsFingerprint.trim().slice(0, 160) : undefined,
    createdAt,
    updatedAt,
  };
}

export function sanitizeCycleArchives(raw: unknown): CycleArchiveSummary[] {
  if (!Array.isArray(raw)) return [];
  const out: CycleArchiveSummary[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      !nonEmptyStr(item.id) ||
      !nonEmptyStr(item.cardId) ||
      !nonEmptyStr(item.cycleKey) ||
      typeof item.cycleStart !== 'string' ||
      typeof item.cycleEnd !== 'string'
    ) {
      continue;
    }
    const byDay: Record<string, number> = {};
    if (isRecord(item.byDay)) {
      for (const [d, amt] of Object.entries(item.byDay)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && typeof amt === 'number' && Number.isFinite(amt) && amt >= 0) {
          byDay[d] = Math.round(amt);
        }
      }
    }
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
    const totalSpendPaise = n(item.totalSpendPaise);
    const totalRefundPaise = n(item.totalRefundPaise);
    const totalPaymentPaise = n(item.totalPaymentPaise);
    out.push({
      id: item.id.trim(),
      cardId: item.cardId.trim(),
      cycleKey: item.cycleKey.trim(),
      cycleStart: item.cycleStart.trim(),
      cycleEnd: item.cycleEnd.trim(),
      totalSpendPaise,
      totalRefundPaise,
      totalPaymentPaise,
      netSpendPaise: Math.max(0, totalSpendPaise - totalRefundPaise),
      rewardEarnedPaise: n(item.rewardEarnedPaise),
      rewardMissedPaise: n(item.rewardMissedPaise),
      txCount: n(item.txCount),
      byDay,
      archivedAt:
        typeof item.archivedAt === 'number' && Number.isFinite(item.archivedAt)
          ? item.archivedAt
          : Date.now(),
    });
  }
  return out;
}

export function sanitizeCapAdjustment(
  raw: unknown,
  nowMs: number = Date.now()
): CapAdjustmentEntry | null {
  if (!isRecord(raw)) return null;
  if (!nonEmptyStr(raw.capId) || !nonEmptyStr(raw.cycleKey)) return null;
  if (typeof raw.usedPaise !== 'number' || !Number.isFinite(raw.usedPaise)) return null;

  return {
    capId: raw.capId.trim(),
    cycleKey: raw.cycleKey.trim(),
    usedPaise: Math.round(raw.usedPaise),
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : nowMs,
  };
}
