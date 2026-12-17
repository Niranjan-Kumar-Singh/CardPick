import { COPY } from '../copy/en';
import type { CardResetDays } from '../engine/caps';
import { formatRupeeCopy, formatRupees } from '../engine/format';
import type { CapDef, CardDef } from '../engine/types';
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
  const activeCount = cards.filter((c) => enabledCards[c.id] !== false).length;
  const totalHeadroom = caps.reduce((acc, cap) => {
    if (enabledCards[cap.card] === false) return acc;
    const used = activeCapUsage[cap.id] ?? 0;
    return acc + Math.max(0, cap.limit_spend - used);
  }, 0);

  return (
    <div class="cards-view">
      <div class="page-head">
        <h1 class="page-title">{COPY.cards.title}</h1>
        <div class="cards-summary glass-panel">
          <div class="cards-summary__stat">
            <span class="cards-summary__num tabular">{activeCount}/{cards.length}</span>
            <span class="cards-summary__label">Active cards</span>
          </div>
          <div class="cards-summary__divider" aria-hidden="true" />
          <div class="cards-summary__stat">
            <span class="cards-summary__num tabular">{formatRupees(totalHeadroom)}</span>
            <span class="cards-summary__label">Bonus cap left</span>
          </div>
        </div>
      </div>

      <div class="cards-list">
        {cards.map((card) => {
          const isOn = enabledCards[card.id] !== false;
          const cardCaps = caps.filter((c) => c.card === card.id);
          const resetDay = resetDays[card.id] ?? 1;
          const toggleId = `toggle-card-${card.id}`;
          const resetId = `reset-day-${card.id}`;

          return (
            <article key={card.id} class={`card-tile glass-panel ${isOn ? '' : 'card-tile--off'}`}>
              <CardArt card={card} size="tile" />

              <div class="card-tile__controls">
                <label class="toggle-switch" for={toggleId}>
                  <span>{COPY.cards.inWallet}</span>
                  <input
                    id={toggleId}
                    name={toggleId}
                    type="checkbox"
                    class="toggle-switch__input"
                    checked={isOn}
                    onChange={(e) => onToggleCard(card.id, e.currentTarget.checked)}
                  />
                  <span class="toggle-switch__track" aria-hidden="true">
                    <span class="toggle-switch__thumb" />
                  </span>
                </label>

                <label class="reset-row" for={resetId}>
                  <span>{COPY.cards.cycleResetLabel}</span>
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
              </div>

              {cardCaps.length > 0 && (
                <div class="card-tile__caps">
                  {cardCaps.map((cap) => {
                    const used = activeCapUsage[cap.id] ?? 0;
                    const pct = Math.min(100, Math.round((used / cap.limit_spend) * 100));
                    const capInputId = `cap-used-${cap.id}`;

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
                            style={{
                              width: `${pct}%`,
                              background: card.theme.accent,
                            }}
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
                              +500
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
              )}

              <div class="card-tile__meta">
                <p class="card-tile__fees">
                  {COPY.cards.feesJoining}:{' '}
                  {card.fees.joining === 0 ? COPY.cards.free : formatRupees(card.fees.joining)} ·{' '}
                  {COPY.cards.feesAnnual}:{' '}
                  {card.fees.annual === 0 ? COPY.cards.free : formatRupees(card.fees.annual)} ({formatRupeeCopy(card.fees.waiver)})
                </p>
                <ul class="card-tile__notes">
                  {card.notes.map((note) => (
                    <li key={note}>{formatRupeeCopy(note)}</li>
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
