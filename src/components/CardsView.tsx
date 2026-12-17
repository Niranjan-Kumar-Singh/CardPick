import { COPY } from '../copy/en';
import { formatRupees } from '../engine/format';
import type { CapDef, CardDef } from '../engine/types';
import type { CardResetDays } from '../engine/caps';
import { CardArt } from './CardArt';

interface CardsViewProps {
  cards: CardDef[];
  caps: CapDef[];
  enabledCards: Record<string, boolean>;
  activeCapUsage: Record<string, number>;
  resetDays: CardResetDays;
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
  onToggleCard,
  onChangeResetDay,
  onChangeCapUsed,
}: CardsViewProps) {
  return (
    <div class="cards-view">
      <h1 class="page-title">{COPY.cards.title}</h1>
      <div class="cards-list">
        {cards.map((card) => {
          const isOn = enabledCards[card.id] !== false;
          const cardCaps = caps.filter((c) => c.card === card.id);
          const resetDay = resetDays[card.id] ?? 1;

          return (
            <article key={card.id} class={`card-tile ${isOn ? '' : 'card-tile--off'}`}>
              <CardArt card={card} size="tile" />

              <div class="card-tile__controls">
                <label class="switch-row">
                  <span>{COPY.cards.inWallet}</span>
                  <input
                    type="checkbox"
                    checked={isOn}
                    onChange={(e) => onToggleCard(card.id, e.currentTarget.checked)}
                  />
                </label>

                <label class="reset-row">
                  <span>{COPY.cards.cycleResetLabel}</span>
                  <input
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
              </div>

              {cardCaps.length > 0 && (
                <div class="card-tile__caps">
                  {cardCaps.map((cap) => {
                    const used = activeCapUsage[cap.id] ?? 0;
                    const pct = Math.min(100, Math.round((used / cap.limit_spend) * 100));
                    return (
                      <div key={cap.id} class="cap-meter">
                        <div class="cap-meter__head">
                          <span>{cap.label}</span>
                          <span>
                            {formatRupees(used)} {COPY.cards.ofLabel} {formatRupees(cap.limit_spend)}
                          </span>
                        </div>
                        <div class="cap-meter__bar" aria-hidden="true">
                          <div class="cap-meter__fill" style={{ width: `${pct}%` }} />
                        </div>
                        <label class="cap-meter__edit">
                          <span>{COPY.cards.editCapLabel}</span>
                          <input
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
                      </div>
                    );
                  })}
                </div>
              )}

              <div class="card-tile__meta">
                <p class="card-tile__fees">
                  {COPY.cards.feesJoining}:{' '}
                  {card.fees.joining === 0 ? COPY.cards.free : formatRupees(card.fees.joining)},{' '}
                  {COPY.cards.feesAnnual}:{' '}
                  {card.fees.annual === 0 ? COPY.cards.free : formatRupees(card.fees.annual)} ({card.fees.waiver})
                </p>
                <ul class="card-tile__notes">
                  {card.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
