import { COPY } from '../copy/en';
import { getChannelsForMerchant, type MerchantChannelMap } from '../engine/channel';
import { formatRate } from '../engine/format';
import { getNoEarnLabel, rankCards } from '../engine/rank';
import { getCardAccent } from '../engine/theme';
import type { CardsData, CategoryDef, MerchantDef } from '../engine/types';
import { BottomSheet } from './BottomSheet';
import { CategoryIcon, ListIcon } from './Icons';

const CHEAT_SHEET_MERCHANTS = [
  'Blinkit',
  'Zepto',
  'BigBasket',
  'DMart',
  'Zomato',
  'Swiggy',
  'Swiggy Instamart',
  "Domino's",
  'Starbucks',
  'Amazon',
  'Flipkart',
  'Myntra',
  'Ajio',
  'Clothing store',
  'Kirana',
  'Apollo Pharmacy',
  'Netflix',
  'BookMyShow',
  'MakeMyTrip',
  'IndiGo',
  'IRCTC',
  'Uber',
  'Electricity bill',
  'Mobile recharge',
  'HPCL pump',
  'Petrol pump',
  'FASTag',
  'Uni Store',
  'Rent',
];

interface BrowseViewProps {
  data: CardsData;
  enabledCards: Record<string, boolean>;
  activeCapUsage: Record<string, number>;
  channelByMerchant: MerchantChannelMap;
  cheatOpen: boolean;
  onOpenCheat: () => void;
  onCloseCheat: () => void;
  onSelectCategory: (category: CategoryDef) => void;
  onSelectMerchant: (merchant: MerchantDef) => void;
}

export function BrowseView({
  data,
  enabledCards,
  activeCapUsage,
  channelByMerchant,
  cheatOpen,
  onOpenCheat,
  onCloseCheat,
  onSelectCategory,
  onSelectMerchant,
}: BrowseViewProps) {

  const enabledSet = new Set(
    data.cards.filter((c) => enabledCards[c.id] !== false).map((c) => c.id)
  );
  const hasActiveCards = enabledSet.size > 0;

  const groups: Array<{ name: string; avoid: boolean; items: CategoryDef[] }> = [];
  const groupMap = new Map<string, { name: string; avoid: boolean; items: CategoryDef[] }>();

  for (const cat of data.categories) {
    const groupName = cat.avoid ? COPY.browse.avoidGroup : cat.group;
    let bucket = groupMap.get(groupName);
    if (!bucket) {
      bucket = { name: groupName, avoid: Boolean(cat.avoid), items: [] };
      groupMap.set(groupName, bucket);
      groups.push(bucket);
    }
    bucket.items.push(cat);
  }

  const cheatRows = CHEAT_SHEET_MERCHANTS.map((name) =>
    data.merchants.find((m) => m.name === name)
  ).filter((m): m is MerchantDef => Boolean(m));

  return (
    <div class="browse-view">
      <div class="page-head-row">
        <h1 class="page-title">{COPY.browse.title}</h1>
        <button
          type="button"
          class="btn btn--surface btn--small"
          onClick={onOpenCheat}
        >
          <ListIcon size={16} />
          <span>{COPY.browse.cheatSheetButton}</span>
        </button>
      </div>

      <div class="browse-groups">
        {groups.map((group) => (
          <section
            key={group.name}
            class={`browse-group ${group.avoid ? 'browse-group--avoid' : ''}`}
          >
            <h2 class="section-heading">{group.name}</h2>
            <div class="browse-grid">
              {group.items.map((cat) => {
                const onlineRank = rankCards({
                  data,
                  categoryId: cat.id,
                  channel: 'online',
                  usedByCapGroup: activeCapUsage,
                  enabledCardIds: enabledSet,
                });
                const swipeRank = rankCards({
                  data,
                  categoryId: cat.id,
                  channel: 'swipe',
                  usedByCapGroup: activeCapUsage,
                  enabledCardIds: enabledSet,
                });
                const best =
                  (swipeRank.winner?.rate ?? 0) > (onlineRank.winner?.rate ?? 0)
                    ? swipeRank.winner
                    : onlineRank.winner;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    class="browse-tile"
                    onClick={() => onSelectCategory(cat)}
                  >
                    <div class="browse-tile__top">
                      <span class="browse-tile__icon">
                        <CategoryIcon icon={cat.icon} size={17} />
                      </span>
                      {!hasActiveCards ? null : cat.avoid ? (
                        <span class="browse-tile__rate browse-tile__rate--avoid">Avoid</span>
                      ) : best ? (
                        <span class="browse-tile__winner">
                          <i
                            class="winner-dot"
                            style={{ background: getCardAccent(best.card) }}
                            aria-hidden="true"
                          />
                          <span class="tabular">
                            {best.card.short} {formatRate(best.rate)}
                          </span>
                        </span>
                      ) : (
                        <span class="browse-tile__rate">No card earns</span>
                      )}
                    </div>
                    <span class="browse-tile__label">{cat.label}</span>
                    {hasActiveCards && !cat.avoid && !best && (
                      <span class="browse-tile__note">{getNoEarnLabel(cat.id)}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <BottomSheet
        open={cheatOpen}
        title={COPY.browse.cheatSheetTitle}
        onClose={onCloseCheat}
      >
        <ul class="cheat-table" aria-label={COPY.browse.cheatSheetTitle}>
          {cheatRows.map((m) => {
            const ch = getChannelsForMerchant(m, channelByMerchant).activeChannel;
            const res = rankCards({
              data,
              categoryId: m.category,
              channel: ch,
              usedByCapGroup: activeCapUsage,
              enabledCardIds: enabledSet,
              merchantName: m.name,
            });
            const win = res.winner;
            const accent = win
              ? getCardAccent(win.card)
              : res.status === 'avoid'
                ? '#F43F5E'
                : '#6B7189';

            return (
              <li key={m.name}>
                <button
                  type="button"
                  class="cheat-row"
                  onClick={() => onSelectMerchant(m)}
                >
                  <span class="cheat-row__merchant">{m.name}</span>
                  <span class="cheat-row__channel">
                    {ch === 'upi' ? 'UPI' : ch === 'swipe' ? 'Swipe' : 'Online'}
                  </span>
                  {hasActiveCards && (
                    <span class="cheat-row__winner">
                      <i class="winner-dot" style={{ background: accent }} aria-hidden="true" />
                      <span class="tabular">
                        {res.status === 'avoid'
                          ? 'Do not use'
                          : win
                            ? `${win.card.short} ${formatRate(win.rate)}`
                            : getNoEarnLabel(m.category)}
                      </span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </BottomSheet>
    </div>
  );
}
