import type { Channel, MerchantDef } from './types';

export type MerchantChannelMap = Record<string, Channel>;

/**
 * Determine default card fallback channel (`swipe` vs `online`) and initial
 * active channel for a merchant.
 * - Remembers the last channel selected by the user for this merchant if still supported.
 * - Defaults `shop` merchants to `upi` when `upi` is supported.
 */
export function getChannelsForMerchant(
  merchant: MerchantDef,
  rememberedChannels?: MerchantChannelMap
): { cardChannel: 'swipe' | 'online'; activeChannel: Channel } {
  const cardChannel: 'swipe' | 'online' =
    merchant.kind === 'shop' && merchant.channels.includes('swipe')
      ? 'swipe'
      : merchant.channels.includes('online')
        ? 'online'
        : 'swipe';

  const remembered = rememberedChannels?.[merchant.name];
  if (remembered && merchant.channels.includes(remembered)) {
    return { cardChannel, activeChannel: remembered };
  }

  if (merchant.kind === 'shop' && merchant.channels.includes('upi')) {
    return { cardChannel, activeChannel: 'upi' };
  }

  const activeChannel = merchant.channels.includes(cardChannel)
    ? cardChannel
    : merchant.channels[0] ?? 'online';
  return { cardChannel, activeChannel };
}
