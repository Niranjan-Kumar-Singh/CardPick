import { getChannelsForMerchant, type MerchantChannelMap } from './channel';
import { findDestinationByQuery, searchWithIndex, type SearchIndex } from './search';
import type { CardsData, Channel } from './types';

export type RouteView = 'home' | 'result' | 'browse' | 'cards' | 'insights' | 'transactions' | 'settings';
export type RouteOverlay =
  | 'search'
  | 'why'
  | 'card-detail'
  | 'add-card'
  | 'log-tx'
  | 'onboarding'
  | 'cheat-sheet'
  | 'good-to-know'
  | null;

export interface AppRouteState {
  view: RouteView;
  categoryId?: string;
  merchantName?: string;
  label?: string;
  channel?: Channel;
  amount?: string;
  overlay?: RouteOverlay;
  cardId?: string;
  paymentApp?: string;
  exitGuard?: boolean;
}

export const HOME_ROUTE: AppRouteState = { view: 'home', overlay: null };

export function getRouteKey(route: AppRouteState): string {
  return `${route.view}:${route.categoryId ?? ''}:${route.merchantName ?? ''}:${route.label ?? ''}`;
}

export function buildRouteUrl(route: AppRouteState): string {
  if (route.view === 'browse') return '/#browse';
  if (route.view === 'cards') return '/#cards';
  if (route.view === 'insights') return '/#insights';
  if (route.view === 'transactions') return '/#transactions';
  if (route.view === 'settings') return '/#settings';

  if (route.view === 'result' && (route.merchantName || route.categoryId || route.label)) {
    const params = new URLSearchParams();
    if (route.merchantName) {
      params.set('m', route.merchantName.toLowerCase());
    } else if (route.label) {
      params.set('q', route.label.toLowerCase());
    } else if (route.categoryId) {
      params.set('q', route.categoryId);
    }
    if (route.channel) {
      params.set('ch', route.channel);
    }
    if (route.amount && route.amount.trim()) {
      params.set('amt', route.amount.trim());
    }
    return `/?${params.toString()}`;
  }

  return '/';
}

export function parseInitialRoute(
  search: string,
  hash: string,
  data: CardsData,
  channelByMerchant: MerchantChannelMap,
  searchIndex?: SearchIndex,
  customAliases?: Record<string, string>
): AppRouteState {
  const cleanHash = hash.replace(/^#/, '').toLowerCase();
  const params = new URLSearchParams(search);
  const viewParam = params.get('view')?.toLowerCase();
  const chParam = params.get('ch')?.toLowerCase();
  const qParam = params.get('q');
  const mParam = params.get('m');
  const amtParam = params.get('amt')?.replace(/[^0-9]/g, '') ?? '';

  if (viewParam === 'cards' || cleanHash === 'cards') {
    return { view: 'cards', overlay: null };
  }
  if (viewParam === 'insights' || cleanHash === 'insights') {
    return { view: 'insights', overlay: null };
  }
  if (viewParam === 'transactions' || cleanHash === 'transactions') {
    return { view: 'transactions', overlay: null };
  }
  if (viewParam === 'browse' || cleanHash === 'browse') {
    return { view: 'browse', overlay: null };
  }
  if (viewParam === 'settings' || cleanHash === 'settings') {
    return { view: 'settings', overlay: null };
  }

  const destQuery = mParam ?? qParam;
  if (destQuery) {
    if (searchIndex) {
      const check = searchWithIndex(searchIndex, destQuery, { limit: 1, customAliases });
      if (check.paymentApp) {
        return {
          view: 'result',
          label: check.paymentApp,
          paymentApp: check.paymentApp,
          amount: amtParam || undefined,
          overlay: null,
        };
      }
    }
    const match = findDestinationByQuery(data, destQuery, searchIndex, customAliases);
    if (match) {
      const ch = match.merchant
        ? getChannelsForMerchant(match.merchant, channelByMerchant).activeChannel
        : ('online' as Channel);
      const overrideCh: Channel =
        chParam === 'upi' || chParam === 'online' || chParam === 'swipe'
          ? (chParam as Channel)
          : ch;
      return {
        view: 'result',
        label: match.merchant?.name ?? match.label ?? match.category.label,
        categoryId: match.category.id,
        merchantName: match.merchant?.name,
        channel: overrideCh,
        amount: amtParam || undefined,
        overlay: null,
      };
    }
    // Preserve unknown query for not-found fallback when deep linked via ?q= or ?m=
    return {
      view: 'result',
      label: destQuery,
      amount: amtParam || undefined,
      overlay: null,
    };
  }

  if (chParam === 'upi') {
    const kirana = findDestinationByQuery(data, 'Kirana', searchIndex, customAliases);
    if (kirana) {
      return {
        view: 'result',
        label: kirana.merchant?.name ?? kirana.category.label,
        categoryId: kirana.category.id,
        merchantName: kirana.merchant?.name,
        channel: 'upi',
        amount: amtParam || undefined,
        overlay: null,
      };
    }
  }

  return { view: 'home', overlay: null };
}
