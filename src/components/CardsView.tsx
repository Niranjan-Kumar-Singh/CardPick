import { useEffect, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import type { CardResetDays } from '../engine/caps';
import { formatRupeeCopy, formatRupees } from '../engine/format';
import { getCardAccent, triggerHaptic } from '../engine/theme';
import type { CapDef, CardDef } from '../engine/types';
import { BottomSheet } from './BottomSheet';
import { CardArt } from './CardArt';

interface CardsViewProps {
  cards: CardDef[];
  caps: CapDef[];
  enabledCards: Record<string, boolean>;
  activeCapUsage: Record<string, number>;
  resetDays: CardResetDays;
  initialCardId?: string | null;
  onClearInitialCard?: () => void;
  onToggleCard: (cardId: string, enabled: boolean) => void;
  onChangeResetDay: (cardId: string, day: number) => void;
  onChangeCapUsed: (capId: string, used: number) => void;
}

export function CardsView({
  cards,
  caps,
  enabledCards,
  activeCapUsage,
  resetDays,
  initialCardId,
  onClearInitialCard,
  onToggleCard,
  onChangeResetDay,
  onChangeCapUsed,
}: CardsViewProps) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(initialCardId ?? null);

  useEffect(() => {
    if (initialCardId) {
      setSelectedCardId(initialCardId);
      onClearInitialCard?.();
    }
  }, [initialCardId, onClearInitialCard]);

  const selectedCard = cards.find((c) => c.id === selectedCardId) ?? null;
  const selectedCaps = selectedCard ? caps.filter((c) => c.card === selectedCard.id) : [];

  return (
    <div class="cards-view">
      <div class="page-head">
        <h1 class="page-title">{COPY.cards.title}</h1>
      </div>

      {/* Compact card tiles with "In my wallet" toggle on the right */}
      <div class="cards-compact-list">
        {cards.map((card) => {
          const isOn = enabledCards[card.id] !== false;
          const toggleId = `toggle-card-${card.id}`;
          const accent = getCardAccent(card);

          return (
            <div key={card.id} class={`card-row ${isOn ? '' : 'card-row--off'}`}>
              <button
                type="button"
                class="card-row__main"
                onClick={() => setSelectedCardId(card.id)}
              >
                <span
                  class="card-row__swatch"
                  style={{
                    background: `linear-gradient(135deg, ${card.theme.from}, ${card.theme.to})`,
                    borderColor: accent,
                  }}
                  aria-hidden="true"
                />
                <span class="card-row__text">
                  <span class="card-row__name">
                    {card.name}
                    {card.form === 'virtual' && <span class="card-row__tag">Virtual</span>}
                  </span>
                  <span class="card-row__sub">
                    {card.network} · {card.role}
                  </span>
                </span>
              </button>

              <label class="toggle-switch" for={toggleId}>
                <span class="sr-only">
                  {COPY.cards.inWallet} — {card.name}
                </span>
                <input
                  id={toggleId}
                  name={toggleId}
                  type="checkbox"
                  class="toggle-switch__input"
                  checked={isOn}
                  onChange={(e) => {
                    triggerHaptic(8);
                    onToggleCard(card.id, e.currentTarget.checked);
                  }}
                />
                <span class="toggle-switch__track" aria-hidden="true">
                  <span class="toggle-switch__thumb" />
                </span>
              </label>
            </div>
          );
        })}
      </div>

      {/* Limits this cycle section */}
      <section class="limits-section">
        <h2 class="section-heading">{COPY.cards.limitsTitle}</h2>
        <div class="limits-list">
          {caps.map((cap) => {
            const card = cards.find((c) => c.id === cap.card);
            const used = activeCapUsage[cap.id] ?? 0;
            const pct = Math.min(100, Math.round((used / cap.limit_spend) * 100));
            const capInputId = `cap-used-${cap.id}`;
            const accent = card ? getCardAccent(card) : '#3DF2A6';

            return (
              <div key={cap.id} class="cap-meter">
                <div class="cap-meter__head">
                  <span>
                    {card?.short} · {cap.label}
                  </span>
                  <span class="tabular">
                    {formatRupees(used)} {COPY.cards.ofLabel} {formatRupees(cap.limit_spend)}
                  </span>
                </div>
                <div class="cap-meter__bar" aria-hidden="true">
                  <div
                    class="cap-meter__fill"
                    style={{ width: `${pct}%`, background: accent }}
                  />
                </div>
                <div class="cap-meter__actions">
                  <label class="cap-meter__edit" for={capInputId}>
                    <span>{COPY.cards.editCapLabel}</span>
                    <input
                      id={capInputId}
                      name={capInputId}
                      type="number"
                      min={0}
                      step={50}
                      value={used}
                      onChange={(e) => {
                        const next = Math.max(0, Number(e.currentTarget.value) || 0);
                        onChangeCapUsed(cap.id, next);
                      }}
                    />
                  </label>
                  <div class="cap-meter__steppers">
                    <button
                      type="button"
                      class="step-btn"
                      onClick={() => onChangeCapUsed(cap.id, used + 500)}
                    >
                      +₹500
                    </button>
                    <button
                      type="button"
                      class="step-btn"
                      onClick={() => onChangeCapUsed(cap.id, used + 1000)}
                    >
                      +₹1,000
                    </button>
                    {used > 0 && (
                      <button
                        type="button"
                        class="step-btn"
                        onClick={() => onChangeCapUsed(cap.id, 0)}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <h3 class="section-heading section-heading--sub">Cycle reset day</h3>
        <div class="reset-grid">
          {cards.map((card) => {
            const resetDay = resetDays[card.id] ?? 1;
            const resetId = `reset-day-${card.id}`;
            return (
              <label key={card.id} class="reset-chip-row" for={resetId}>
                <span>{card.short}</span>
                <input
                  id={resetId}
                  name={resetId}
                  type="number"
                  min={1}
                  max={28}
                  value={resetDay}
                  onChange={(e) => {
                    const v = Math.max(1, Math.min(28, Number(e.currentTarget.value) || 1));
                    onChangeResetDay(card.id, v);
                  }}
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Card detail bottom sheet */}
      <BottomSheet
        open={Boolean(selectedCard)}
        title={selectedCard?.name ?? ''}
        onClose={() => setSelectedCardId(null)}
      >
        {selectedCard && (
          <div class="card-detail-sheet">
            <CardArt card={selectedCard} size="sheet" />

            <div class="card-detail-row">
              <span>{COPY.cards.inWallet}</span>
              <label class="toggle-switch" for={`sheet-toggle-${selectedCard.id}`}>
                <input
                  id={`sheet-toggle-${selectedCard.id}`}
                  name={`sheet-toggle-${selectedCard.id}`}
                  type="checkbox"
                  class="toggle-switch__input"
                  checked={enabledCards[selectedCard.id] !== false}
                  onChange={(e) => {
                    triggerHaptic(8);
                    onToggleCard(selectedCard.id, e.currentTarget.checked);
                  }}
                />
                <span class="toggle-switch__track" aria-hidden="true">
                  <span class="toggle-switch__thumb" />
                </span>
              </label>
            </div>

            <div class="card-detail-row">
              <label for={`sheet-reset-${selectedCard.id}`}>{COPY.cards.cycleResetLabel}</label>
              <input
                id={`sheet-reset-${selectedCard.id}`}
                name={`sheet-reset-${selectedCard.id}`}
                class="num-input"
                type="number"
                min={1}
                max={28}
                value={resetDays[selectedCard.id] ?? 1}
                onChange={(e) => {
                  const v = Math.max(1, Math.min(28, Number(e.currentTarget.value) || 1));
                  onChangeResetDay(selectedCard.id, v);
                }}
              />
            </div>

            {selectedCaps.length > 0 && (
              <div class="card-detail-caps">
                {selectedCaps.map((cap) => {
                  const used = activeCapUsage[cap.id] ?? 0;
                  const pct = Math.min(100, Math.round((used / cap.limit_spend) * 100));
                  return (
                    <div key={cap.id} class="cap-meter">
                      <div class="cap-meter__head">
                        <span>{cap.label}</span>
                        <span class="tabular">
                          {formatRupees(used)} {COPY.cards.ofLabel} {formatRupees(cap.limit_spend)}
                        </span>
                      </div>
                      <div class="cap-meter__bar" aria-hidden="true">
                        <div
                          class="cap-meter__fill"
                          style={{ width: `${pct}%`, background: getCardAccent(selectedCard) }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div class="card-detail-meta">
              <p class="card-detail-fees">
                {COPY.cards.feesJoining}:{' '}
                {selectedCard.fees.joining === 0
                  ? COPY.cards.free
                  : formatRupees(selectedCard.fees.joining)}{' '}
                · {COPY.cards.feesAnnual}:{' '}
                {selectedCard.fees.annual === 0
                  ? COPY.cards.free
                  : formatRupees(selectedCard.fees.annual)}{' '}
                ({formatRupeeCopy(selectedCard.fees.waiver)})
              </p>
              <ul class="card-tile__notes">
                {selectedCard.notes.map((note) => (
                  <li key={note}>{formatRupeeCopy(note)}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
