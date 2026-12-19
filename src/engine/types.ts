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
