import { useState } from 'preact/hooks';
import { createUserCardFromCatalog } from '../engine/cardsModel';
import { rupeesToPaise } from '../engine/format';
import type { CardsData, UserCard } from '../engine/types';
import { BrandLogo, CheckCircleIcon } from './Icons';

interface OnboardingFlowProps {
  open: boolean;
  catalogData: CardsData;
  onOpenCustomBuilder: () => void;
  onComplete: (initialCards: UserCard[]) => void;
  onSkip: () => void;
  onTryDemo?: () => void;
}

export function OnboardingFlow({
  open,
  catalogData,
  onOpenCustomBuilder,
  onComplete,
  onSkip,
  onTryDemo,
}: OnboardingFlowProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(catalogData.cards.map((c) => c.id))
  );
  const [limitsById, setLimitsById] = useState<Record<string, string>>({});
  const [billingById, setBillingById] = useState<Record<string, string>>({});
  const [dueById, setDueById] = useState<Record<string, string>>({});

  if (!open) return null;

  const toggleCatalog = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const buildSelectedCards = (): UserCard[] => {
    const picked = catalogData.cards.filter((c) => selectedIds.has(c.id));
    return picked.map((catCard, idx) => {
      const lim = Number(limitsById[catCard.id] ?? '');
      const bDay = Number(billingById[catCard.id] ?? '');
      const dDay = Number(dueById[catCard.id] ?? '');
      return createUserCardFromCatalog(
        catCard,
        {
          id: catCard.id,
          limitPaise: Number.isFinite(lim) && lim > 0 ? rupeesToPaise(lim) : 0,
          billingDay: Number.isFinite(bDay) && bDay >= 1 && bDay <= 31 ? Math.round(bDay) : undefined,
          dueDay: Number.isFinite(dDay) && dDay >= 1 && dDay <= 31 ? Math.round(dDay) : undefined,
          verifiedDate: catalogData.meta.last_verified,
        },
        Date.now() + idx
      );
    });
  };

  return (
    <div class="onboarding-backdrop" role="dialog" aria-modal="true" aria-label="Welcome to CardPick">
      <div class="onboarding-card">
        <div class="onboarding-head">
          <div class="brand-bar__logo">
            <BrandLogo size={24} />
            <span class="brand-bar__title">CardPick</span>
          </div>
          <button type="button" class="text-btn" onClick={onSkip}>
            Skip for now
          </button>
        </div>

        <div class="onboarding-steps" aria-label={`Step ${step} of 3`}>
          {[1, 2, 3].map((n) => (
            <span key={n} class={`step-dot ${step === n ? 'is-active' : step > n ? 'is-done' : ''}`} />
          ))}
        </div>

        {step === 1 && (
          <div class="onboarding-body">
            <h1 class="onboarding-title">Right card at checkout. Completely private.</h1>
            <p class="onboarding-copy">
              Your cards, limits, and expenses stay on this phone in local storage. Zero analytics, no bank logins, and we never ask for full card numbers, expiry dates, or CVVs.
            </p>
            <ul class="onboarding-promises">
              <li>
                <CheckCircleIcon size={16} />
                <span>Works 100% offline in shops and basements</span>
              </li>
              <li>
                <CheckCircleIcon size={16} />
                <span>Optional last 4 digits only</span>
              </li>
              <li>
                <CheckCircleIcon size={16} />
                <span>Add catalog cards or any custom card</span>
              </li>
            </ul>
            <div class="result-actions">
              {onTryDemo && (
                <button type="button" class="btn btn--surface" onClick={onTryDemo}>
                  Try with sample cards
                </button>
              )}
              <button type="button" class="btn btn--primary" onClick={() => setStep(2)}>
                Continue
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div class="onboarding-body">
            <h1 class="onboarding-title">Pick your cards</h1>
            <p class="onboarding-copy">
              Choose starter cards from our catalog or skip ahead and add your own custom cards anytime.
            </p>
            <div class="catalog-pick-list">
              {catalogData.cards.map((card) => {
                const picked = selectedIds.has(card.id);
                return (
                  <button
                    key={card.id}
                    type="button"
                    class={`catalog-pick-row ${picked ? 'is-picked' : ''}`}
                    onClick={() => toggleCatalog(card.id)}
                  >
                    <span
                      class="card-row__swatch"
                      style={{
                        background: `linear-gradient(135deg, ${card.theme.from}, ${card.theme.to})`,
                        borderColor: card.theme.accent,
                      }}
                      aria-hidden="true"
                    />
                    <span class="catalog-pick-row__body">
                      <span class="catalog-pick-row__title">{card.name}</span>
                      <span class="catalog-pick-row__sub">{card.role}</span>
                    </span>
                    <span class="card-row__tag">{picked ? 'Selected' : 'Add'}</span>
                  </button>
                );
              })}
            </div>
            <div class="result-actions">
              <button type="button" class="btn btn--surface" onClick={onOpenCustomBuilder}>
                Add custom card
              </button>
              <button
                type="button"
                class="btn btn--primary"
                onClick={() => (selectedIds.size > 0 ? setStep(3) : onComplete([]))}
              >
                {selectedIds.size > 0 ? 'Next: limits' : 'Finish'}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div class="onboarding-body">
            <h1 class="onboarding-title">Optional limits &amp; dates</h1>
            <p class="onboarding-copy">
              Add your credit limit and statement dates now, or leave blank and add them later in My cards.
            </p>
            <div class="form-stack">
              {catalogData.cards
                .filter((c) => selectedIds.has(c.id))
                .map((card) => (
                  <div key={card.id} class="override-card">
                    <strong>{card.name}</strong>
                    <div class="field-grid-3">
                      <div class="field-row">
                        <label class="field-label" for={`ob-lim-${card.id}`}>
                          Limit (₹)
                        </label>
                        <input
                          id={`ob-lim-${card.id}`}
                          class="text-input tabular"
                          type="number"
                          min={0}
                          placeholder="Optional"
                          value={limitsById[card.id] ?? ''}
                          onInput={(e) =>
                            setLimitsById((p) => ({ ...p, [card.id]: e.currentTarget.value }))
                          }
                        />
                      </div>
                      <div class="field-row">
                        <label class="field-label" for={`ob-bill-${card.id}`}>
                          Stmt day
                        </label>
                        <input
                          id={`ob-bill-${card.id}`}
                          class="text-input tabular"
                          type="number"
                          min={1}
                          max={31}
                          placeholder="1-31"
                          value={billingById[card.id] ?? ''}
                          onInput={(e) =>
                            setBillingById((p) => ({ ...p, [card.id]: e.currentTarget.value }))
                          }
                        />
                      </div>
                      <div class="field-row">
                        <label class="field-label" for={`ob-due-${card.id}`}>
                          Due day
                        </label>
                        <input
                          id={`ob-due-${card.id}`}
                          class="text-input tabular"
                          type="number"
                          min={1}
                          max={31}
                          placeholder="1-31"
                          value={dueById[card.id] ?? ''}
                          onInput={(e) =>
                            setDueById((p) => ({ ...p, [card.id]: e.currentTarget.value }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                ))}
            </div>
            <div class="result-actions">
              <button type="button" class="btn btn--surface" onClick={() => setStep(2)}>
                Back
              </button>
              <button
                type="button"
                class="btn btn--primary"
                onClick={() => onComplete(buildSelectedCards())}
              >
                Finish setup
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
