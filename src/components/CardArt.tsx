import type { CardDef } from '../engine/types';

interface CardArtProps {
  card: CardDef;
  size?: 'hero' | 'tile' | 'stack';
  rateBadge?: string;
  rewardText?: string;
  roleLetter?: string;
}

export function CardArt({
  card,
  size = 'hero',
  rateBadge,
  rewardText,
  roleLetter,
}: CardArtProps) {
  const isVirtual = card.form === 'virtual';
  const style = {
    '--card-from': card.theme.from,
    '--card-to': card.theme.to,
    '--card-accent': card.theme.accent,
  } as Record<string, string>;

  return (
    <div
      class={`card-art card-art--${size} ${isVirtual ? 'card-art--virtual' : ''}`}
      style={style}
    >
      <div class="card-art__top">
        <div class="card-art__identity">
          <span class="card-art__name">{card.name}</span>
          {isVirtual && <span class="card-art__virtual-tag">Virtual</span>}
        </div>
        <span class="card-art__network">{card.network}</span>
      </div>

      {size === 'hero' && (
        <div class="card-art__hero-figure">
          {rateBadge && <span class="card-art__rate">{rateBadge}</span>}
          {rewardText && <span class="card-art__reward">{rewardText}</span>}
        </div>
      )}

      <div class="card-art__bottom">
        <div class="card-art__chip-row">
          {!isVirtual ? <span class="card-art__chip" aria-hidden="true" /> : <span class="card-art__qr" aria-hidden="true">QR</span>}
          <span class="card-art__role">{card.role}</span>
        </div>
        {roleLetter && <span class="card-art__letter">{roleLetter}</span>}
      </div>
    </div>
  );
}
