export type Channel = 'swipe' | 'online' | 'upi';
export type Confidence = 'confirmed' | 'assumed' | 'unverified';
export type Acceptance = 'wide' | 'limited' | 'upi_only';
export type CardForm = 'physical' | 'virtual';
export type MerchantKind = 'app' | 'web' | 'shop' | 'bill';

export interface CardTheme {
  from: string;
  to: string;
  accent: string;
}

export interface CardFees {
  joining: number;
  annual: number;
  waiver: string;
  conf: Confidence;
}

export interface CardDef {
  id: string;
  name: string;
  short: string;
  network: string;
  form: CardForm;
  role: string;
  theme: CardTheme;
  supports: Channel[];
  limit_group: string;
  reward_currency: string;
  acceptance: Acceptance;
  acceptance_note?: string;
  min_txn?: number;
  fees: CardFees;
  notes: string[];
}

export interface RateRule {
  rate: number | null;
  conf: Confidence;
  note?: string;
  min_txn?: number;
  cap_spend?: number;
  cap_group?: string;
  after_rate?: number;
  source?: string;
}

export interface CategoryDef {
  id: string;
  label: string;
  group: string;
  icon: string;
  mcc?: string;
  note?: string;
  avoid?: boolean;
  rates: Record<string, RateRule>;
}

export interface MerchantDef {
  name: string;
  aliases: string[];
  category: string;
  kind: MerchantKind;
  channels: Channel[];
}

export interface CapDef {
  id: string;
  card: string;
  label: string;
  limit_spend: number;
  period: string;
}

export interface PerkDef {
  id: string;
  card: string;
  applies_to: string[];
  text: string;
  conf: Confidence;
  volatile: boolean;
}

export interface MetaDef {
  schema_version: string;
  data_version: string;
  last_verified: string;
  stale_after_days: number;
  currency: string;
  rate_unit: string;
  conf_levels: Record<Confidence, string>;
  owner_note: string;
}

export interface CardsData {
  meta: MetaDef;
  cards: CardDef[];
  categories: CategoryDef[];
  merchants: MerchantDef[];
  caps: CapDef[];
  perks: PerkDef[];
  general_rules: string[];
}

export interface SearchDataMerchant {
  name: string;
  aliases: string[];
  category: string;
  kind: MerchantKind;
}

export interface SearchDataPaymentApps {
  names: string[];
  message: string;
  action: string;
}

export interface SearchData {
  version: string;
  fallback: {
    category: string | null;
    message: string;
    default_card_hint: string;
  };
  move?: Record<string, string>;
  keywords: Record<string, string[]>;
  merchants: SearchDataMerchant[];
  notes?: Record<string, string>;
  payment_apps?: SearchDataPaymentApps;
}

export type CardNetwork = 'Visa' | 'Mastercard' | 'RuPay' | 'Amex' | 'Diners';

export interface CustomCategoryOverride {
  categoryId: string;
  rate: number;
  capSpendRupees?: number;
  noRewards?: boolean;
  minTxn?: number;
}

export interface CustomCardRules {
  baseRate: number;
  minTxn?: number;
  pointValueRupees?: number;
  overrides: CustomCategoryOverride[];
}

export interface UserCard {
  id: string;
  catalogId: string | null;
  nickname: string;
  short: string;
  issuer: string;
  network: CardNetwork;
  form: CardForm;
  last4?: string;
  theme: CardTheme;
  role?: string;
  limit: number; // integer paise (0 if not set)
  openingBalance?: number; // integer paise (Phase B)
  limitGroup?: string;
  billingDay?: number; // 1-31 statement date
  dueDay?: number; // 1-31 payment due date
  annualFee: number; // integer paise
  feeWaiverSpend?: number; // integer paise
  feeMonth?: number; // 1-12
  supports: Channel[];
  acceptance?: Acceptance;
  rewardCurrency?: string;
  verifiedDate?: string;
  notes?: string[];
  rules?: CustomCardRules;
  active: boolean;
  archivedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export type TransactionType = 'spend' | 'payment' | 'refund';
export type TransactionSource = 'manual' | 'sms' | 'ai';

export interface Transaction {
  id: string;
  cardId: string;
  type: TransactionType;
  amount: number; // integer paise
  date: string; // YYYY-MM-DD in Asia/Kolkata
  merchant: string;
  categoryId: string;
  note: string;
  channel: Channel;
  rewardEstimate: number; // integer paise
  bestCardId: string;
  bestReward: number; // integer paise
  source?: TransactionSource;
  txTime?: string; // HH:mm in IST when extracted from SMS
  smsFingerprint?: string; // Privacy-safe exact SMS signature (no raw SMS text stored)
  createdAt: number;
  updatedAt: number;
}

export interface CycleArchiveSummary {
  id: string; // `${cardId}:${cycleKey}`
  cardId: string;
  cycleKey: string; // YYYY-MM of statement date
  cycleStart: string; // YYYY-MM-DD
  cycleEnd: string; // YYYY-MM-DD
  totalSpendPaise: number;
  totalRefundPaise: number;
  totalPaymentPaise: number;
  netSpendPaise: number;
  rewardEarnedPaise: number;
  rewardMissedPaise: number;
  txCount: number;
  byDay: Record<string, number>; // YYYY-MM-DD -> spend paise for day/week/month/year analytics
  archivedAt: number;
}

export interface CapAdjustmentEntry {
  capId: string;
  cycleKey: string;
  usedPaise: number;
  updatedAt: number;
}

export interface SyncTombstone {
  id: string;
  type: 'card' | 'transaction' | 'capAdjustment';
  deletedAt: number;
}

export type SyncStatus =
  | 'idle'
  | 'synced'
  | 'syncing'
  | 'offline'
  | 'needs_signin'
  | 'error';

export interface SyncSettingsMeta {
  enabled: boolean;
  email?: string;
  lastSyncedAt?: number;
  hasUnsyncedChanges?: boolean;
  encrypted?: boolean;
  remoteFileId?: string;
  remoteModifiedTime?: string;
  deviceId: string;
}

export interface PreSyncSnapshot {
  createdAt: number;
  cards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  tombstones: SyncTombstone[];
}

export interface CatalogExtraCard extends CardDef {
  issuer?: string;
  rates?: Record<string, RateRule>;
  caps?: CapDef[];
  verified_date?: string;
}

