import type { CardDef } from '../engine/types';
import { ContactlessIcon, EmvChip, NetworkMark, QrMatrixIcon } from './Icons';

interface CardArtProps {
  card: CardDef;
  size?: 'hero' | 'tile' | 'stack';
  rateBadge?: string;
  rewardText?: string;
  savingsNote?: string;
  roleLetter?: string;
  compactStack?: boolean;
}

export function CardArt({
  card,
  size = 'hero',
  rateBadge,
  rewardText,
  savingsNote,
  roleLetter,
  compactStack = false,
}: CardArtProps) {
  const isVirtual = card.form === 'virtual';
  const style = {
    '--card-from': card.theme.from,
    '--card-to': card.theme.to,
    '--card-accent': card.theme.accent,
  } as Record<string, string>;

  return (
    <div
      class={`card-art card-art--${size} ${isVirtual ? 'card-art--virtual' : ''} ${compactStack ? 'card-art--compact' : ''}`}
      style={style}
    >
      <div class="card-art__sheen" aria-hidden="true" />
      <div class="card-art__top">
        <div class="card-art__identity">
          {roleLetter && <span class="card-art__role-pill">{roleLetter}</span>}
          <span class="card-art__name">{card.name}</span>
          {isVirtual && <span class="card-art__virtual-tag">Virtual</span>}
        </div>
        <NetworkMark network={card.network} />
      </div>

      {size === 'hero' && (
        <div class="card-art__hero-figure">
          <div class="card-art__hero-numbers">
            {rateBadge && <span class="card-art__rate">{rateBadge}</span>}
            {rewardText && <span class="card-art__reward">{rewardText}</span>}
          </div>
          {savingsNote && <p class="card-art__savings">{savingsNote}</p>}
        </div>
      )}

      {!compactStack && (
        <div class="card-art__bottom">
          <div class="card-art__chip-row">
            {isVirtual ? (
              <span class="card-art__qr-badge" aria-hidden="true">
                <QrMatrixIcon size={16} />
                <span>UPI QR</span>
              </span>
            ) : (
              <div class="card-art__hardware">
                <EmvChip />
                <span class="card-art__nfc" aria-hidden="true">
                  <ContactlessIcon size={16} />
                </span>
              </div>
            )}
            <span class="card-art__role">{card.role}</span>
          </div>
        </div>
      )}
    </div>
  );
}
