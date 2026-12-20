import { type ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { maskLast4 } from '../engine/cardsModel';
import { getCardAccent } from '../engine/theme';
import type { CardDef } from '../engine/types';
import { ContactlessIcon, EmvChip, QrMatrixIcon } from './Icons';

interface CardArtProps {
  card: CardDef;
  size?: 'hero' | 'carousel' | 'sheet';
  last4?: string;
  privacyMode?: boolean;
  rateBadge?: string;
  rewardText?: ComponentChildren;
  reasonLine?: string;
  capProgress?: { used: number; limit: number } | null;
}

function CardPattern({ cardId, accent }: { cardId: string; accent: string }) {
  switch (cardId) {
    case 'axis':
      // Soft ribbon curve (kept in lower band so hero text stays legible)
      return (
        <svg class="card-art__pattern" viewBox="0 0 320 202" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M-20 170 C 75 118, 195 196, 340 88 L 340 210 L -20 210 Z"
            fill={accent}
            fill-opacity="0.14"
          />
          <path
            d="M-20 184 C 85 138, 210 200, 340 112"
            fill="none"
            stroke={accent}
            stroke-opacity="0.28"
            stroke-width="2"
          />
        </svg>
      );
    case 'millennia':
      // Bold overlapping shapes
      return (
        <svg class="card-art__pattern" viewBox="0 0 320 202" preserveAspectRatio="none" aria-hidden="true">
          <circle cx="268" cy="48" r="88" fill={accent} fill-opacity="0.18" />
          <circle cx="212" cy="148" r="76" fill="#ffffff" fill-opacity="0.08" />
        </svg>
      );
    case 'power':
      // Flowing green lines in lower half for crisp contrast behind hero copy
      return (
        <svg class="card-art__pattern" viewBox="0 0 320 202" preserveAspectRatio="none" aria-hidden="true">
          <path d="M-10 156 Q 95 118, 185 152 T 340 114" fill="none" stroke={accent} stroke-opacity="0.24" stroke-width="1.8" />
          <path d="M-10 174 Q 105 136, 195 170 T 340 134" fill="none" stroke={accent} stroke-opacity="0.18" stroke-width="1.5" />
          <path d="M-10 190 Q 115 154, 205 186 T 340 152" fill="none" stroke={accent} stroke-opacity="0.12" stroke-width="1.3" />
        </svg>
      );
    case 'goldx':
      // Vertical green-to-yellow stripe
      return (
        <svg class="card-art__pattern" viewBox="0 0 320 202" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="goldxStripe" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#3DF2A6" stop-opacity="0.88" />
              <stop offset="100%" stop-color="#C6F432" stop-opacity="0.88" />
            </linearGradient>
          </defs>
          <rect x="274" y="0" width="16" height="202" fill="url(#goldxStripe)" />
          <rect x="296" y="0" width="5" height="202" fill="url(#goldxStripe)" opacity="0.45" />
        </svg>
      );
    case 'goldx_upi':
      // Subtle diagonal matrix for semi-transparent virtual card
      return (
        <svg class="card-art__pattern" viewBox="0 0 320 202" preserveAspectRatio="none" aria-hidden="true">
          <circle cx="265" cy="145" r="78" fill={accent} fill-opacity="0.12" />
        </svg>
      );
    default:
      return null;
  }
}

export function CardArt({
  card,
  size = 'hero',
  last4,
  privacyMode = false,
  rateBadge,
  rewardText,
  reasonLine,
  capProgress,
}: CardArtProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const isVirtual = card.form === 'virtual';
  const accent = getCardAccent(card);

  const style = {
    '--card-from': card.theme.from,
    '--card-to': card.theme.to,
    '--card-accent': accent,
  } as Record<string, string>;

  const handlePointerMove = (e: PointerEvent) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    el.style.setProperty('--gloss-x', `${x.toFixed(1)}%`);
    el.style.setProperty('--gloss-y', `${y.toFixed(1)}%`);
  };

  const handlePointerLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--gloss-x', '28%');
    el.style.setProperty('--gloss-y', '18%');
  };

  const capPct =
    capProgress && capProgress.limit > 0
      ? Math.min(100, Math.round((capProgress.used / capProgress.limit) * 100))
      : 0;

  return (
    <div
      ref={cardRef}
      class={`card-art card-art--${size} ${isVirtual ? 'card-art--virtual' : ''}`}
      style={style}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <CardPattern cardId={card.id} accent={accent} />
      <div class="card-art__scrim" aria-hidden="true" />
      <div class="card-art__gloss" aria-hidden="true" />

      <div class="card-art__top">
        <div class="card-art__identity">
          <span class="card-art__name">{card.name}</span>
          {isVirtual && <span class="card-art__virtual-tag">Virtual</span>}
        </div>
        <span class="card-art__network">{card.network}</span>
      </div>

      {size === 'hero' ? (
        <div class="card-art__hero-body">
          <div class="card-art__hero-figure">
            {rateBadge && <span class="card-art__rate tabular">{rateBadge}</span>}
            {rewardText && <span class="card-art__reward tabular">{rewardText}</span>}
          </div>
          {reasonLine && <p class="card-art__reason">{reasonLine}</p>}
        </div>
      ) : (
        <div class="card-art__mid">
          <span class="card-art__role-label">{card.role}</span>
        </div>
      )}

      <div class="card-art__bottom">
        <div class="card-art__chip-row">
          {isVirtual ? (
            <span class="card-art__qr-motif" aria-hidden="true">
              <QrMatrixIcon size={18} />
              <span>Merchant QR</span>
            </span>
          ) : (
            <div class="card-art__hardware">
              <EmvChip />
              <span class="card-art__nfc" aria-hidden="true">
                <ContactlessIcon size={16} />
              </span>
            </div>
          )}
          {size === 'hero' && <span class="card-art__role-subtle">{card.role}</span>}
        </div>
        {last4 && (
          <span class={`card-art__last4 tabular ${privacyMode ? 'is-masked' : ''}`}>
            {maskLast4(last4)}
          </span>
        )}
      </div>

      {capProgress && (
        <div class="card-art__cap-track" aria-hidden="true">
          <div
            class="card-art__cap-fill"
            style={{ transform: `scaleX(${capPct / 100})` }}
          />
        </div>
      )}
    </div>
  );
}
