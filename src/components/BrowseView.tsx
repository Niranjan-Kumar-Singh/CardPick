import { COPY } from '../copy/en';
import type { CategoryDef } from '../engine/types';

interface BrowseViewProps {
  categories: CategoryDef[];
  onSelectCategory: (category: CategoryDef) => void;
}

export function BrowseView({ categories, onSelectCategory }: BrowseViewProps) {
  const groups: Array<{ name: string; avoid: boolean; items: CategoryDef[] }> = [];
  const groupMap = new Map<string, { name: string; avoid: boolean; items: CategoryDef[] }>();

  for (const cat of categories) {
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
      <h1 class="page-title">{COPY.browse.title}</h1>
      <div class="browse-groups">
        {groups.map((group) => (
          <section
            key={group.name}
            class={`browse-group ${group.avoid ? 'browse-group--avoid' : ''}`}
          >
            <h2 class="section-heading">{group.name}</h2>
            <ul class="browse-list">
              {group.items.map((cat) => (
                <li key={cat.id}>
                  <button
                    type="button"
                    class="browse-item"
                    onClick={() => onSelectCategory(cat)}
                  >
                    <span class="browse-item__label">{cat.label}</span>
                    {cat.note && <span class="browse-item__note">{cat.note}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
