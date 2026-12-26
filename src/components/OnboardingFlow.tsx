import { useMemo, useState } from 'preact/hooks';
import { createUserCardFromCatalog } from '../engine/cardsModel';
import { rupeesToPaise } from '../engine/format';
import { suggestDueDayFromStatement } from '../engine/round7';
import type { CardsData, UserCard } from '../engine/types';
import {
  DayChipPicker,
  LimitInputField,
  WhereToFindBillingSheet,
} from './CardFieldInputs';
import { BrandLogo, CheckCircleIcon, ContactlessIcon, EmvChip, QrMatrixIcon, SearchIcon } from './Icons';

interface OnboardingFlowProps {
  open: boolean;
  catalogData: CardsData;
  onOpenCustomBuilder: () => void;
  onRequestAddCard?: () => void;
  onComplete: (initialCards: UserCard[]) => void;
  onSkip: () => void;
  onTryDemo?: () => void;
}

export function OnboardingFlow({
  open,
  catalogData,
  onOpenCustomBuilder,
  onRequestAddCard,
  onComplete,
  onSkip,
  onTryDemo,
}: OnboardingFlowProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [searchText, setSearchText] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [cardIndex, setCardIndex] = useState(0);
  const [limitsById, setLimitsById] = useState<Record<string, string>>({});
  const [billingById, setBillingById] = useState<Record<string, string>>({});
  const [dueById, setDueById] = useState<Record<string, string>>({});
  const [helpOpen, setHelpOpen] = useState(false);

  const selectedCardsList = useMemo(
    () => catalogData.cards.filter((c) => selectedIds.has(c.id)),
    [catalogData.cards, selectedIds]
  );

  const filteredCatalog = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return catalogData.cards;
    return catalogData.cards.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.short.toLowerCase().includes(q) ||
        c.network.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q)
    );
  }, [catalogData.cards, searchText]);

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
    return selectedCardsList.map((catCard, idx) => {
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

  const currentCarouselCard = selectedCardsList[Math.min(cardIndex, Math.max(0, selectedCardsList.length - 1))];
  const currentStmtNum = currentCarouselCard ? Number(billingById[currentCarouselCard.id] ?? '') : 0;
  const suggestedDue = suggestDueDayFromStatement(
    Number.isFinite(currentStmtNum) && currentStmtNum >= 1 ? currentStmtNum : undefined
  );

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
            <span
              key={n}
              class={`step-dot ${step === n ? 'is-active' : step > n ? 'is-done' : ''}`}
            />
          ))}
        </div>

        {step === 1 && (
          <div class="onboarding-body">
            <h1 class="onboarding-title">Pick the best card at every checkout.</h1>
            <p class="onboarding-copy">
              Type where you pay to see your highest-reward card and caps instantly. Your data stays
              on your phone.
            </p>
            <ul class="onboarding-promises">
              <li>
                <CheckCircleIcon size={16} />
                <span>Works offline in shops and basements</span>
              </li>
              <li>
                <CheckCircleIcon size={16} />
                <span>Optional last 4 digits only</span>
              </li>
              <li>
                <CheckCircleIcon size={16} />
                <span>No bank logins or tracking</span>
              </li>
            </ul>
            <div class="result-actions">
              <button type="button" class="btn btn--primary" onClick={() => setStep(2)}>
                Get started
              </button>
            </div>
            {onTryDemo && (
              <button type="button" class="text-btn onboarding-link-center" onClick={onTryDemo}>
                Try with sample cards
              </button>
            )}
          </div>
        )}

        {step === 2 && (
          <>
            <div class="onboarding-body">
              <div class="onboarding-step2-head">
                <h1 class="onboarding-title">What cards do you have?</h1>
                <span class="sync-chip sync-chip--muted tabular">{selectedIds.size} selected</span>
              </div>

              <div class="onboarding-search-wrap">
                <SearchIcon size={16} />
                <input
                  type="search"
                  class="onboarding-search-input"
                  placeholder="Search cards (e.g. RuPay, Visa, Axis)"
                  aria-label="Search catalog cards"
                  value={searchText}
                  onInput={(e) => setSearchText(e.currentTarget.value)}
                />
              </div>

              <div class="onboarding-card-grid" role="group" aria-label="Catalog credit cards">
                {filteredCatalog.map((card) => {
                  const picked = selectedIds.has(card.id);
                  const isVirtual = card.form === 'virtual';
                  return (
                    <button
                      key={card.id}
                      type="button"
                      aria-pressed={picked}
                      class={`onboarding-art-tile ${picked ? 'is-picked' : ''}`}
                      onClick={() => toggleCatalog(card.id)}
                    >
                      <span
                        class={`onboarding-mini-card ${isVirtual ? 'is-virtual' : ''}`}
                        style={{
                          background: `linear-gradient(135deg, ${card.theme.from}, ${card.theme.to})`,
                          borderColor: card.theme.accent,
                        }}
                        aria-hidden="true"
                      >
                        <span class="onboarding-mini-card__top">
                          <span class="onboarding-mini-card__net">
                            {card.network === 'American Express' ? 'Amex' : card.network}
                          </span>
                        </span>
                        <span class="onboarding-mini-card__bottom">
                          {isVirtual ? (
                            <QrMatrixIcon size={14} />
                          ) : (
                            <>
                              <EmvChip />
                              <ContactlessIcon size={11} />
                            </>
                          )}
                        </span>
                      </span>
                      <span class="onboarding-art-tile__meta">
                        <span class="onboarding-art-tile__title">{card.name}</span>
                        <span class="onboarding-art-tile__role">{card.role}</span>
                        <span class="onboarding-art-tile__tag">
                          {card.network}{isVirtual ? ' · Virtual' : ''}
                        </span>
                      </span>
                      <span
                        class={`onboarding-art-tile__check ${picked ? 'is-picked' : ''}`}
                        aria-hidden="true"
                      >
                        {picked ? <CheckCircleIcon size={18} /> : <span class="onboarding-art-tile__ring" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div class="onboarding-missing-links">
                <button type="button" class="text-btn" onClick={onOpenCustomBuilder}>
                  Don&apos;t see your card? Add it yourself in about a minute
                </button>
                {onRequestAddCard && (
                  <button type="button" class="text-btn" onClick={onRequestAddCard}>
                    Ask us to add it
                  </button>
                )}
              </div>
            </div>

            <div class="onboarding-footer">
              <div class="result-actions">
                <button type="button" class="btn btn--surface" onClick={() => setStep(1)}>
                  Back
                </button>
                <button
                  type="button"
                  class="btn btn--primary"
                  onClick={() => {
                    if (selectedIds.size === 0) {
                      onComplete([]);
                    } else {
                      setCardIndex(0);
                      setStep(3);
                    }
                  }}
                >
                  {selectedIds.size > 0 ? `Next (${selectedIds.size})` : 'Skip & finish'}
                </button>
              </div>
            </div>
          </>
        )}

        {step === 3 && currentCarouselCard && (
          <>
            <div class="onboarding-body">
              <div class="onboarding-step2-head">
                <h1 class="onboarding-title">Quick details</h1>
                <span class="sync-chip sync-chip--muted tabular">
                  Card {Math.min(cardIndex, selectedCardsList.length - 1) + 1} of{' '}
                  {selectedCardsList.length}
                </span>
              </div>
              <p class="onboarding-copy">
                Optional — skip anything and finish later in My cards.
              </p>

              <div class="onboarding-carousel-card">
                <div class="onboarding-carousel-head">
                  <span
                    class="card-row__swatch"
                    style={{
                      background: `linear-gradient(135deg, ${currentCarouselCard.theme.from}, ${currentCarouselCard.theme.to})`,
                      borderColor: currentCarouselCard.theme.accent,
                    }}
                    aria-hidden="true"
                  />
                  <strong>{currentCarouselCard.name}</strong>
                </div>

                <LimitInputField
                  id={`ob-lim-${currentCarouselCard.id}`}
                  value={limitsById[currentCarouselCard.id] ?? ''}
                  onChange={(val) =>
                    setLimitsById((p) => ({ ...p, [currentCarouselCard.id]: val }))
                  }
                  onOpenHelp={() => setHelpOpen(true)}
                />

                <DayChipPicker
                  id={`ob-stmt-${currentCarouselCard.id}`}
                  label="Statement date"
                  helper="The day your bill is generated each month."
                  value={billingById[currentCarouselCard.id] ?? ''}
                  onChange={(day) =>
                    setBillingById((p) => ({ ...p, [currentCarouselCard.id]: day }))
                  }
                />

                <DayChipPicker
                  id={`ob-due-${currentCarouselCard.id}`}
                  label="Payment due date"
                  helper="The last day to pay without a late fee. Usually 15 to 20 days after the statement."
                  placeholderHint="e.g. day 3 (tap to pick)"
                  value={dueById[currentCarouselCard.id] ?? ''}
                  suggestedDay={suggestedDue}
                  onChange={(day) =>
                    setDueById((p) => ({ ...p, [currentCarouselCard.id]: day }))
                  }
                />
              </div>
            </div>

            <div class="onboarding-footer">
              <div class="result-actions">
                <button
                  type="button"
                  class="btn btn--surface"
                  onClick={() => {
                    if (cardIndex > 0) setCardIndex((i) => i - 1);
                    else setStep(2);
                  }}
                >
                  Back
                </button>
                <button
                  type="button"
                  class="btn btn--surface"
                  onClick={() => onComplete(buildSelectedCards())}
                >
                  Skip
                </button>
                <button
                  type="button"
                  class="btn btn--primary"
                  onClick={() => {
                    if (cardIndex + 1 < selectedCardsList.length) {
                      setCardIndex((i) => i + 1);
                    } else {
                      onComplete(buildSelectedCards());
                    }
                  }}
                >
                  {cardIndex + 1 < selectedCardsList.length ? 'Next card' : 'Finish'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <WhereToFindBillingSheet open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
