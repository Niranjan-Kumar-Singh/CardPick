import { useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { formatRate, formatRupeeCopy } from '../engine/format';
import { rankCards } from '../engine/rank';
import type { CardsData, CategoryDef } from '../engine/types';
import { CategoryIcon, ChevronRightIcon } from './Icons';

interface BrowseViewProps {
  data: CardsData;
  enabledCards: Record<string, boolean>;
  activeCapUsage: Record<string, number>;
  onSelectCategory: (category: CategoryDef) => void;
}

type BrowseFilter = 'all' | 'top' | 'avoid';

export function BrowseView({
  data,
  enabledCards,
  activeCapUsage,
  onSelectCategory,
}: BrowseViewProps) {
  const [filter, setFilter] = useState<BrowseFilter>('all');

  const enabledSet = new Set(
    data.cards.filter((c) => enabledCards[c.id] !== false).map((c) => c.id)
  );

  const groups: Array<{ name: string; avoid: boolean; items: CategoryDef[] }> = [];
  const groupMap = new Map<string, { name: string; avoid: boolean; items: CategoryDef[] }>();

  for (const cat of data.categories) {
    if (filter === 'avoid' && !cat.avoid) continue;
    if (filter === 'top') {
      if (cat.avoid) continue;
      const topRes = rankCards({
        data,
        categoryId: cat.id,
        channel: 'online',
        usedByCapGroup: activeCapUsage,
        enabledCardIds: enabledSet,
      });
      const swipeRes = rankCards({
        data,
        categoryId: cat.id,
        channel: 'swipe',
        usedByCapGroup: activeCapUsage,
        enabledCardIds: enabledSet,
      });
      const bestRate = Math.max(topRes.winner?.rate ?? 0, swipeRes.winner?.rate ?? 0);
      if (bestRate <= 1) continue;
    }

    const groupName = cat.avoid ? COPY.browse.avoidGroup : cat.group;
    let bucket = groupMap.get(groupName);
    if (!bucket) {
      bucket = { name: groupName, avoid: Boolean(cat.avoid), items: [] };
      groupMap.set(groupName, bucket);
      groups.push(bucket);
    }
    bucket.items.push(cat);
  }

  return (
    <div class="browse-view">
      <div class="page-head">
        <h1 class="page-title">{COPY.browse.title}</h1>
        <div class="filter-pills" role="group" aria-label="Filter categories">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'top', label: 'Bonus earners (>1%)' },
              { id: 'avoid', label: 'Avoid' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              class={`chip chip--small ${filter === item.id ? 'is-active' : ''}`}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div class="browse-groups">
        {groups.map((group) => (
          <section
            key={group.name}
            class={`browse-group ${group.avoid ? 'browse-group--avoid' : ''}`}
          >
            <h2 class="section-heading">{group.name}</h2>
            <ul class="browse-list">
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
                  <li key={cat.id}>
                    <button
                      type="button"
                      class="browse-item glass-panel"
                      onClick={() => onSelectCategory(cat)}
                    >
                      <span class="browse-item__icon">
                        <CategoryIcon icon={cat.icon} size={18} />
                      </span>
                      <span class="browse-item__content">
                        <span class="browse-item__top">
                          <span class="browse-item__label">{cat.label}</span>
                          {cat.avoid ? (
                            <span class="browse-badge browse-badge--avoid">Avoid</span>
                          ) : best ? (
                            <span class="browse-badge">
                              <i
                                class="swatch-dot"
                                style={{
                                  '--dot-color': best.card.theme.to,
                                  '--dot-ring': best.card.theme.accent,
                                } as Record<string, string>}
                              />
                              {best.card.short} · {formatRate(best.rate)}
                            </span>
                          ) : (
                            <span class="browse-badge browse-badge--muted">Bank UPI</span>
                          )}
                        </span>
                        {cat.note && (
                          <span class="browse-item__note">{formatRupeeCopy(cat.note)}</span>
                        )}
                      </span>
                      <ChevronRightIcon size={16} class="browse-item__chevron" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
