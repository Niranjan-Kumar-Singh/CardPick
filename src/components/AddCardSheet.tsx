import { useEffect, useRef, useState } from 'preact/hooks';
import {
  ALL_NETWORKS,
  CARD_PALETTES,
  createCustomUserCard,
  createUserCardFromCatalog,
  extractLast4,
  formatNetworkDisplay,
  normalizeNetwork,
  parseWaiverSpendPaise,
} from '../engine/cardsModel';
import { formatRate, formatRupees, rupeesToPaise } from '../engine/format';
import {
  parseLimitInputValue,
  suggestDueDayFromStatement,
  validateDay1to31,
} from '../engine/round7';
import type {
  CardDef,
  CardForm,
  CardNetwork,
  CardsData,
  CategoryDef,
  Channel,
  CustomCategoryOverride,
  UserCard,
} from '../engine/types';
import { BottomSheet } from './BottomSheet';
import { CardArt } from './CardArt';
import {
  DayChipPicker,
  LimitInputField,
  WhereToFindBillingSheet,
} from './CardFieldInputs';
import { ClearIcon } from './Icons';

interface AddCardSheetProps {
  open: boolean;
  initialTab?: 'catalog' | 'custom';
  catalogData: CardsData;
  existingCards: UserCard[];
  onClose: () => void;
  onAddCard: (card: UserCard) => void;
}

const ALL_CHANNELS: Array<{ id: Channel; label: string }> = [
  { id: 'swipe', label: 'Swipe / Tap' },
  { id: 'online', label: 'Online' },
  { id: 'upi', label: 'UPI QR' },
];

const CUSTOM_TEMPLATES = [
  {
    id: 'flat_cashback',
    label: 'Flat cashback',
    sub: '1.5% on everything',
    earnMode: 'percent' as const,
    baseRate: '1.5',
    overrides: [] as CustomCategoryOverride[],
  },
  {
    id: 'reward_points',
    label: 'Reward points',
    sub: '4 pts per ₹100 (₹0.25 each)',
    earnMode: 'points' as const,
    baseRate: '1',
    basePts: '4',
    ptVal: '0.25',
    overrides: [] as CustomCategoryOverride[],
  },
  {
    id: 'fuel_grocery',
    label: 'Fuel or grocery co-brand',
    sub: '5% groceries & utilities, 1% base',
    earnMode: 'percent' as const,
    baseRate: '1',
    overrides: [
      { categoryId: 'groceries', rate: 5, capSpendRupees: 5000 },
      { categoryId: 'utilities', rate: 5, capSpendRupees: 5000 },
    ],
  },
  {
    id: 'travel_dining',
    label: 'Travel and dining',
    sub: '3% dining & flights, 1% base',
    earnMode: 'percent' as const,
    baseRate: '1',
    overrides: [
      { categoryId: 'dining', rate: 3, capSpendRupees: 15000 },
      { categoryId: 'travel', rate: 3 },
    ],
  },
];

export function AddCardSheet({
  open,
  initialTab = 'catalog',
  catalogData,
  existingCards,
  onClose,
  onAddCard,
}: AddCardSheetProps) {
  const [tab, setTab] = useState<'catalog' | 'custom'>(initialTab);
  const [customStep, setCustomStep] = useState<1 | 2 | 3>(1);
  const [selectedCatalog, setSelectedCatalog] = useState<CardDef | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  // Shared card metadata fields
  const [nickname, setNickname] = useState('');
  const [last4, setLast4] = useState('');
  const [last4Hint, setLast4Hint] = useState(false);
  const [limitRupees, setLimitRupees] = useState('');
  const [billingDay, setBillingDay] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [annualFeeRupees, setAnnualFeeRupees] = useState('');
  const [feeWaiverRupees, setFeeWaiverRupees] = useState('');
  const [openingBalanceRupees, setOpeningBalanceRupees] = useState('');
  const [limitGroup, setLimitGroup] = useState('');

  // Custom card builder fields
  const [issuer, setIssuer] = useState('');
  const [network, setNetwork] = useState<CardNetwork>('Visa');
  const [form, setForm] = useState<CardForm>('physical');
  const [paletteId, setPaletteId] = useState(CARD_PALETTES[0].id);
  const [supports, setSupports] = useState<Channel[]>(['swipe', 'online']);
  const [earnMode, setEarnMode] = useState<'percent' | 'points'>('percent');
  const [baseRateText, setBaseRateText] = useState('1');
  const [basePointsPer100, setBasePointsPer100] = useState('4');
  const [pointValueText, setPointValueText] = useState('0.25');
  const [minTxnText, setMinTxnText] = useState('');
  const [overrides, setOverrides] = useState<CustomCategoryOverride[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened) {
      setTab(initialTab);
      setCustomStep(1);
      setErrorMsg(null);
      setMoreOpen(false);
    }
  }, [open, initialTab]);

  const rewardableCategories: CategoryDef[] = catalogData.categories.filter((c) => !c.avoid);

  const resetForm = () => {
    setSelectedCatalog(null);
    setCustomStep(1);
    setMoreOpen(false);
    setNickname('');
    setLast4('');
    setLast4Hint(false);
    setLimitRupees('');
    setBillingDay('');
    setDueDay('');
    setAnnualFeeRupees('');
    setFeeWaiverRupees('');
    setOpeningBalanceRupees('');
    setLimitGroup('');
    setIssuer('');
    setNetwork('Visa');
    setForm('physical');
    setPaletteId(CARD_PALETTES[0].id);
    setSupports(['swipe', 'online']);
    setEarnMode('percent');
    setBaseRateText('1');
    setBasePointsPer100('4');
    setPointValueText('0.25');
    setMinTxnText('');
    setOverrides([]);
    setErrorMsg(null);
  };

  const handleSelectCatalogCard = (card: CardDef) => {
    setSelectedCatalog(card);
    setNickname(card.name);
    setAnnualFeeRupees(card.fees.annual > 0 ? String(card.fees.annual) : '0');
    const waiverPaise = parseWaiverSpendPaise(card.fees.waiver);
    setFeeWaiverRupees(waiverPaise ? String(Math.round(waiverPaise / 100)) : '');
    setLimitGroup(card.limit_group);
    setMoreOpen(false);
    setErrorMsg(null);
  };

  const applyTemplate = (tpl: (typeof CUSTOM_TEMPLATES)[number]) => {
    setEarnMode(tpl.earnMode);
    if (tpl.earnMode === 'points') {
      setBasePointsPer100(tpl.basePts ?? '4');
      setPointValueText(tpl.ptVal ?? '0.25');
    } else {
      setBaseRateText(tpl.baseRate);
    }
    setOverrides(tpl.overrides.map((o) => ({ ...o })));
  };

  const cloneFromCatalog = (catCardId: string) => {
    const catCard = catalogData.cards.find((c) => c.id === catCardId);
    if (!catCard) return;
    setNetwork(normalizeNetwork(catCard.network));
    setForm(catCard.form);
    setSupports([...catCard.supports]);
    const localRates = catalogData.categories
      .map((cat) => ({ cat, r: cat.rates[catCardId] }))
      .filter(({ cat, r }) => !cat.avoid && r && typeof r.rate === 'number' && r.rate > 0);
    const general = localRates.find(({ cat }) => cat.id === 'local_shops' || cat.id === 'shopping');
    setEarnMode('percent');
    setBaseRateText(String(general?.r.rate ?? 1));
    setOverrides(
      localRates
        .filter(({ r }) => r.rate !== general?.r.rate)
        .slice(0, 12)
        .map(({ cat, r }) => ({
          categoryId: cat.id,
          rate: r.rate ?? 0,
          capSpendRupees: r.cap_spend,
        }))
    );
  };

  const handleLast4Input = (raw: string) => {
    const res = extractLast4(raw);
    setLast4(res.value);
    setLast4Hint(res.truncated);
  };

  const toggleSupport = (ch: Channel) => {
    setSupports((prev) =>
      prev.includes(ch)
        ? prev.length > 1
          ? prev.filter((x) => x !== ch)
          : prev
        : [...prev, ch]
    );
  };

  const addOverrideRow = () => {
    if (overrides.length >= 12) return;
    const used = new Set(overrides.map((o) => o.categoryId));
    const firstUnused = rewardableCategories.find((c) => !used.has(c.id));
    if (!firstUnused) return;
    setOverrides((prev) => [...prev, { categoryId: firstUnused.id, rate: 5 }]);
  };

  const parseDay = (val: string): number | undefined => {
    const n = Number(val);
    if (!val.trim() || !Number.isFinite(n)) return undefined;
    return Math.max(1, Math.min(31, Math.round(n)));
  };

  const parseRupeesNum = (val: string): number | undefined => {
    const n = Number(String(val).replace(/,/g, ''));
    if (!val.trim() || !Number.isFinite(n) || n < 0) return undefined;
    return n;
  };

  const stmtDayErr = validateDay1to31(billingDay);
  const dueDayErr = validateDay1to31(dueDay);
  const suggestedDue = suggestDueDayFromStatement(parseDay(billingDay));

  const computedBaseRate = (() => {
    const pv = parseRupeesNum(pointValueText);
    if (earnMode === 'points' && pv && pv > 0) {
      return (parseRupeesNum(basePointsPer100) ?? 0) * pv;
    }
    return parseRupeesNum(baseRateText) ?? 0;
  })();

  const handleSaveCatalog = () => {
    if (!selectedCatalog) return;
    if (stmtDayErr || dueDayErr) {
      setErrorMsg(stmtDayErr ?? dueDayErr);
      return;
    }
    const bDay = parseDay(billingDay);
    const dDay = parseDay(dueDay);
    const limitVal = parseLimitInputValue(limitRupees);
    const feeVal = parseRupeesNum(annualFeeRupees);
    const waiverVal = parseRupeesNum(feeWaiverRupees);
    const openingVal = parseRupeesNum(openingBalanceRupees);

    const newCard = createUserCardFromCatalog(selectedCatalog, {
      nickname: nickname.trim() || selectedCatalog.name,
      last4: last4.length === 4 ? last4 : undefined,
      limitPaise: rupeesToPaise(limitVal),
      openingBalancePaise: openingVal !== undefined ? rupeesToPaise(openingVal) : undefined,
      billingDay: bDay,
      dueDay: dDay,
      annualFeePaise: feeVal !== undefined ? rupeesToPaise(feeVal) : undefined,
      feeWaiverSpendPaise: waiverVal !== undefined ? rupeesToPaise(waiverVal) : undefined,
      limitGroup: limitGroup.trim() || selectedCatalog.limit_group,
      verifiedDate: catalogData.meta.last_verified,
    });
    onAddCard(newCard);
    resetForm();
    onClose();
  };

  const handleSaveCustom = () => {
    if (!nickname.trim()) {
      setErrorMsg('Enter a name for this card before saving.');
      setCustomStep(1);
      return;
    }
    if (stmtDayErr || dueDayErr) {
      setErrorMsg(stmtDayErr ?? dueDayErr);
      return;
    }
    const pv = parseRupeesNum(pointValueText);
    const palette = CARD_PALETTES.find((p) => p.id === paletteId) ?? CARD_PALETTES[0];
    const limitVal = parseLimitInputValue(limitRupees);
    const feeVal = parseRupeesNum(annualFeeRupees) ?? 0;
    const waiverVal = parseRupeesNum(feeWaiverRupees);
    const openingVal = parseRupeesNum(openingBalanceRupees);

    const newCard = createCustomUserCard({
      nickname: nickname.trim(),
      issuer: issuer.trim() || 'Custom Bank',
      network,
      form,
      last4: last4.length === 4 ? last4 : undefined,
      theme: palette,
      limitPaise: rupeesToPaise(limitVal),
      openingBalancePaise: openingVal !== undefined ? rupeesToPaise(openingVal) : undefined,
      billingDay: parseDay(billingDay),
      dueDay: parseDay(dueDay),
      limitGroup: limitGroup.trim() || undefined,
      annualFeePaise: rupeesToPaise(feeVal),
      feeWaiverSpendPaise: waiverVal !== undefined ? rupeesToPaise(waiverVal) : undefined,
      supports,
      rules: {
        baseRate: computedBaseRate,
        minTxn: parseRupeesNum(minTxnText),
        pointValueRupees: earnMode === 'points' || (pv && pv > 0) ? pv : undefined,
        overrides,
      },
    });
    onAddCard(newCard);
    resetForm();
    onClose();
  };

  const sharedLimitOptions = Array.from(
    new Map(
      existingCards
        .filter((c) => !c.archivedAt)
        .map((c) => [c.limitGroup ?? c.id, c.nickname])
    ).entries()
  );

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const buildPlainSummary = (): string => {
    const parts = [`${formatRate(computedBaseRate)} on everything`];
    for (const ov of overrides) {
      const cat = catalogData.categories.find((c) => c.id === ov.categoryId);
      const name = (cat?.label ?? ov.categoryId).toLowerCase();
      if (ov.noRewards) {
        parts.push(`0% on ${name}`);
      } else {
        const capPart = ov.capSpendRupees
          ? ` up to ${formatRupees(ov.capSpendRupees)} a month`
          : '';
        parts.push(`${formatRate(ov.rate)} on ${name}${capPart}`);
      }
    }
    return parts.join(', ');
  };

  const renderBillingSection = (idPrefix: string) => (
    <div class="form-section-card">
      <h3 class="form-section-title">Billing</h3>
      <LimitInputField
        id={`${idPrefix}-limit`}
        value={limitRupees}
        onChange={setLimitRupees}
        onOpenHelp={() => setHelpOpen(true)}
      />

      <DayChipPicker
        id={`${idPrefix}-billing-day`}
        label="Statement date"
        helper="The day your bill is generated each month."
        value={billingDay}
        error={stmtDayErr}
        onChange={setBillingDay}
      />

      <DayChipPicker
        id={`${idPrefix}-due-day`}
        label="Payment due date"
        helper="The last day to pay without a late fee. Usually 15 to 20 days after the statement."
        placeholderHint="e.g. day 3 (tap to pick)"
        value={dueDay}
        suggestedDay={suggestedDue}
        error={dueDayErr}
        onChange={setDueDay}
      />
    </div>
  );

  const renderMoreDetailsSection = (idPrefix: string, showCatalogFeeHint: boolean) => (
    <div class="form-section-card">
      <button
        type="button"
        class="collapsible-toggle"
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((p) => !p)}
      >
        <span>More details (optional)</span>
        <span>{moreOpen ? 'Hide' : 'Show'}</span>
      </button>

      {moreOpen && (
        <div class="form-stack" style={{ marginTop: '8px' }}>
          <div class="field-grid-2">
            <div class="field-row">
              <label class="field-label" for={`${idPrefix}-fee`}>
                Annual fee (₹)
              </label>
              <input
                id={`${idPrefix}-fee`}
                class="text-input tabular hint-input"
                type="text"
                inputMode="numeric"
                placeholder="e.g. 0"
                value={annualFeeRupees}
                onInput={(e) => {
                  const raw = e.currentTarget.value.replace(/[^\d,]/g, '');
                  setAnnualFeeRupees(raw);
                }}
              />
              {showCatalogFeeHint && (
                <p class="field-helper">Prefilled from catalog — change if waived.</p>
              )}
            </div>

            <div class="field-row">
              <label class="field-label" for={`${idPrefix}-waiver`}>
                Fee waiver spend (₹)
              </label>
              <input
                id={`${idPrefix}-waiver`}
                class="text-input tabular hint-input"
                type="text"
                inputMode="numeric"
                placeholder="e.g. 2,00,000"
                value={feeWaiverRupees}
                onInput={(e) => {
                  const raw = e.currentTarget.value.replace(/[^\d,]/g, '');
                  setFeeWaiverRupees(raw);
                }}
              />
            </div>
          </div>

          <div class="field-row">
            <label class="field-label" for={`${idPrefix}-opening`}>
              Opening balance (₹, optional)
            </label>
            <input
              id={`${idPrefix}-opening`}
              class="text-input tabular hint-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g. 0"
              value={openingBalanceRupees}
              onInput={(e) => setOpeningBalanceRupees(e.currentTarget.value.replace(/[^\d.,]/g, ''))}
            />
            <p class="field-helper">Any unpaid balance already on this card today.</p>
          </div>

          {sharedLimitOptions.length > 0 && (
            <div class="field-row">
              <label class="field-label" for={`${idPrefix}-limit-group`}>
                Share credit limit with another card
              </label>
              <select
                id={`${idPrefix}-limit-group`}
                class="text-input"
                value={limitGroup}
                onChange={(e) => setLimitGroup(e.currentTarget.value)}
              >
                <option value={selectedCatalog?.limit_group ?? ''}>
                  Own separate credit limit
                </option>
                {sharedLimitOptions.map(([gId, label]) => (
                  <option key={gId} value={gId}>
                    Share with {label}
                  </option>
                ))}
              </select>
              <p class="field-helper">
                Choose this if two cards use the same limit, for example a card and its virtual
                version.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const renderSharedMetadata = (showCatalogFeeHint: boolean) => (
    <div class="form-stack">
      <div class="form-section-card">
        <h3 class="form-section-title">Basics</h3>
        <div class="field-row">
          <label class="field-label" for="add-nickname">
            Card nickname
          </label>
          <input
            id="add-nickname"
            class="text-input hint-input"
            type="text"
            placeholder="e.g. HDFC Regalia Gold"
            value={nickname}
            onInput={(e) => setNickname(e.currentTarget.value)}
          />
        </div>

        <div class="field-row">
          <label class="field-label" for="add-last4">
            Last 4 digits (optional)
          </label>
          <input
            id="add-last4"
            class="text-input tabular hint-input"
            type="text"
            inputMode="numeric"
            placeholder="e.g. 4417"
            value={last4}
            onInput={(e) => handleLast4Input(e.currentTarget.value)}
          />
          {last4Hint && (
            <p class="field-hint field-hint--warn">
              Only the last 4 digits are kept for your privacy.
            </p>
          )}
        </div>
      </div>

      {renderBillingSection('add')}
      {renderMoreDetailsSection('add', showCatalogFeeHint)}
    </div>
  );

  return (
    <>
      <BottomSheet open={open} title="Add card" onClose={handleClose}>
        <div class="add-card-sheet">
          <div
            class="segmented"
            role="tablist"
            aria-label="Add card mode"
            style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', width: '100%' }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'catalog'}
              class={`segmented__btn ${tab === 'catalog' ? 'is-active' : ''}`}
              onClick={() => {
                setTab('catalog');
                setSelectedCatalog(null);
                setErrorMsg(null);
              }}
            >
              Pick from catalog
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'custom'}
              class={`segmented__btn ${tab === 'custom' ? 'is-active' : ''}`}
              onClick={() => {
                if (selectedCatalog) setNickname('');
                setTab('custom');
                setCustomStep(1);
                setSelectedCatalog(null);
                setErrorMsg(null);
              }}
            >
              Custom card
            </button>
          </div>

          {tab === 'catalog' && !selectedCatalog && (
            <div class="catalog-pick-list">
              {catalogData.cards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  class="catalog-pick-row"
                  onClick={() => handleSelectCatalogCard(card)}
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
                    <span class="catalog-pick-row__sub">
                      {formatNetworkDisplay(normalizeNetwork(card.network))} · {card.role}
                    </span>
                  </span>
                  <span class="card-row__tag">Select</span>
                </button>
              ))}
            </div>
          )}

          {tab === 'catalog' && selectedCatalog && (
            <div class="add-form-wrap">
              <div class="selected-banner">
                <strong>{selectedCatalog.name}</strong>
                <button
                  type="button"
                  class="text-btn"
                  onClick={() => setSelectedCatalog(null)}
                >
                  Change
                </button>
              </div>
              {renderSharedMetadata(true)}
              {errorMsg && (
                <p class="util-warning util-warning--strong" role="alert">
                  {errorMsg}
                </p>
              )}
              <div class="result-actions">
                <button type="button" class="btn btn--surface" onClick={() => setSelectedCatalog(null)}>
                  Back
                </button>
                <button type="button" class="btn btn--primary" onClick={handleSaveCatalog}>
                  Save card
                </button>
              </div>
            </div>
          )}

          {tab === 'custom' && (
            <div class="add-form-wrap">
              <div class="onboarding-step2-head">
                <span class="field-label">
                  {customStep === 1
                    ? 'Step 1 of 3: About the card'
                    : customStep === 2
                      ? 'Step 2 of 3: What it earns'
                      : 'Step 3 of 3: Review'}
                </span>
              </div>

              {customStep === 1 && (
                <div class="form-stack">
                  <div class="field-row">
                    <label class="field-label" for="custom-bank-name">
                      Card name as the bank calls it
                    </label>
                    <input
                      id="custom-bank-name"
                      class="text-input hint-input"
                      type="text"
                      placeholder="e.g. HDFC Regalia Gold"
                      value={nickname}
                      onInput={(e) => {
                        setNickname(e.currentTarget.value);
                        setErrorMsg(null);
                      }}
                    />
                  </div>

                  <div class="field-row">
                    <label class="field-label" for="custom-issuer">
                      Bank / issuer
                    </label>
                    <input
                      id="custom-issuer"
                      class="text-input hint-input"
                      type="text"
                      placeholder="e.g. HDFC, SBI, ICICI"
                      value={issuer}
                      onInput={(e) => setIssuer(e.currentTarget.value)}
                    />
                  </div>

                  <div class="field-row">
                    <label class="field-label" for="custom-last4">
                      Last 4 digits (optional)
                    </label>
                    <input
                      id="custom-last4"
                      class="text-input tabular hint-input"
                      type="text"
                      inputMode="numeric"
                      placeholder="e.g. 4417"
                      value={last4}
                      onInput={(e) => handleLast4Input(e.currentTarget.value)}
                    />
                    {last4Hint && (
                      <p class="field-hint field-hint--warn">
                        Only the last 4 digits are kept for your privacy.
                      </p>
                    )}
                  </div>

                  <div class="field-grid-2">
                    <div class="field-row">
                      <label class="field-label" for="custom-network">
                        Network
                      </label>
                      <select
                        id="custom-network"
                        class="text-input"
                        value={network}
                        onChange={(e) => setNetwork(e.currentTarget.value as CardNetwork)}
                      >
                        {ALL_NETWORKS.map((net) => (
                          <option key={net} value={net}>
                            {net}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div class="field-row">
                      <label class="field-label" for="custom-form">
                        Card type
                      </label>
                      <select
                        id="custom-form"
                        class="text-input"
                        value={form}
                        onChange={(e) => setForm(e.currentTarget.value as CardForm)}
                      >
                        <option value="physical">Physical card</option>
                        <option value="virtual">Virtual card</option>
                      </select>
                    </div>
                  </div>

                  <div class="field-row">
                    <span class="field-label">Where it works</span>
                    <div class="chip-check-row">
                      {ALL_CHANNELS.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          class={`fallback-chip ${supports.includes(ch.id) ? 'is-selected' : ''}`}
                          onClick={() => toggleSupport(ch.id)}
                        >
                          {ch.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="field-row">
                    <span class="field-label">Card colour</span>
                    <div class="palette-row" role="radiogroup" aria-label="Card colour">
                      {CARD_PALETTES.map((pal) => (
                        <button
                          key={pal.id}
                          type="button"
                          role="radio"
                          aria-checked={paletteId === pal.id}
                          aria-label={pal.id}
                          class={`palette-swatch ${paletteId === pal.id ? 'is-active' : ''}`}
                          style={{
                            background: `linear-gradient(135deg, ${pal.from}, ${pal.to})`,
                            borderColor: paletteId === pal.id ? pal.accent : 'transparent',
                          }}
                          onClick={() => setPaletteId(pal.id)}
                        />
                      ))}
                    </div>
                  </div>

                  {errorMsg && (
                    <p class="util-warning util-warning--strong" role="alert">
                      {errorMsg}
                    </p>
                  )}

                  <div class="result-actions">
                    <button
                      type="button"
                      class="btn btn--primary"
                      onClick={() => {
                        if (!nickname.trim()) {
                          setErrorMsg('Enter a name for this card to continue.');
                          return;
                        }
                        setErrorMsg(null);
                        setCustomStep(2);
                      }}
                    >
                      Next: rewards
                    </button>
                  </div>
                </div>
              )}

              {customStep === 2 && (
                <div class="form-stack">
                  <div class="field-row">
                    <span class="field-label">Start from a template</span>
                    <div class="template-grid">
                      {CUSTOM_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          class="template-chip"
                          onClick={() => applyTemplate(tpl)}
                        >
                          <strong>{tpl.label}</strong>
                          <span>{tpl.sub}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="field-row">
                    <label class="field-label" for="clone-catalog-select">
                      Or copy rules from a catalog card
                    </label>
                    <select
                      id="clone-catalog-select"
                      class="text-input"
                      onChange={(e) => {
                        if (e.currentTarget.value) cloneFromCatalog(e.currentTarget.value);
                      }}
                    >
                      <option value="">Choose a catalog card...</option>
                      {catalogData.cards.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div class="segmented segmented--full" role="group" aria-label="Reward unit">
                    <button
                      type="button"
                      class={`segmented__btn ${earnMode === 'percent' ? 'is-active' : ''}`}
                      onClick={() => setEarnMode('percent')}
                    >
                      % Cashback
                    </button>
                    <button
                      type="button"
                      class={`segmented__btn ${earnMode === 'points' ? 'is-active' : ''}`}
                      onClick={() => setEarnMode('points')}
                    >
                      Points per ₹100
                    </button>
                  </div>

                  {earnMode === 'percent' ? (
                    <div class="field-row">
                      <label class="field-label" for="custom-base-rate">
                        Base rate (%)
                      </label>
                      <input
                        id="custom-base-rate"
                        class="text-input tabular hint-input"
                        type="number"
                        step="0.01"
                        min={0}
                        placeholder="e.g. 1.5"
                        value={baseRateText}
                        onInput={(e) => setBaseRateText(e.currentTarget.value)}
                      />
                      <p class="field-helper">What you earn on everyday spends.</p>
                    </div>
                  ) : (
                    <div class="field-grid-2">
                      <div class="field-row">
                        <label class="field-label" for="custom-pts">
                          Points per ₹100
                        </label>
                        <input
                          id="custom-pts"
                          class="text-input tabular hint-input"
                          type="number"
                          step="0.1"
                          min={0}
                          placeholder="e.g. 4"
                          value={basePointsPer100}
                          onInput={(e) => setBasePointsPer100(e.currentTarget.value)}
                        />
                        <p class="field-helper">Example: 4 points per ₹100.</p>
                      </div>
                      <div class="field-row">
                        <label class="field-label" for="custom-pt-val">
                          1 point value (₹)
                        </label>
                        <input
                          id="custom-pt-val"
                          class="text-input tabular hint-input"
                          type="number"
                          step="0.01"
                          min={0}
                          placeholder="e.g. 0.25"
                          value={pointValueText}
                          onInput={(e) => setPointValueText(e.currentTarget.value)}
                        />
                        <p class="field-helper">Example: ₹0.25 per point.</p>
                      </div>
                    </div>
                  )}

                  <div class="field-row">
                    <label class="field-label" for="custom-min-txn">
                      Minimum spend to earn (₹, optional)
                    </label>
                    <input
                      id="custom-min-txn"
                      class="text-input tabular hint-input"
                      type="number"
                      min={0}
                      placeholder="e.g. 100"
                      value={minTxnText}
                      onInput={(e) => setMinTxnText(e.currentTarget.value)}
                    />
                    <p class="field-helper">Example: ₹100 if smaller spends earn nothing.</p>
                  </div>

                  <div class="overrides-block">
                    <div class="overrides-head">
                      <span class="field-label">
                        Category rules ({overrides.length}/12)
                      </span>
                      <button
                        type="button"
                        class="btn btn--surface btn--compact"
                        disabled={overrides.length >= 12}
                        onClick={addOverrideRow}
                      >
                        + Add rule
                      </button>
                    </div>
                    {overrides.map((ov, idx) => (
                      <div key={idx} class="override-card">
                        <div class="override-card__top">
                          <select
                            class="text-input"
                            aria-label="Rule category"
                            value={ov.categoryId}
                            onChange={(e) => {
                              const nextCat = e.currentTarget.value;
                              setOverrides((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, categoryId: nextCat } : item
                                )
                              );
                            }}
                          >
                            {rewardableCategories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            class="icon-btn icon-btn--ghost"
                            aria-label="Remove rule"
                            onClick={() =>
                              setOverrides((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <ClearIcon size={16} />
                          </button>
                        </div>
                        <div class="field-grid-2">
                          <div class="field-row">
                            <label class="field-label">Rate (%)</label>
                            <input
                              class="text-input tabular hint-input"
                              type="number"
                              step="0.1"
                              min={0}
                              placeholder="e.g. 5"
                              value={String(ov.rate)}
                              onInput={(e) => {
                                const val = Number(e.currentTarget.value);
                                setOverrides((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, rate: Number.isFinite(val) ? val : 0 } : item
                                  )
                                );
                              }}
                            />
                          </div>
                          <div class="field-row">
                            <label class="field-label">Monthly cap (₹)</label>
                            <input
                              class="text-input tabular hint-input"
                              type="number"
                              min={0}
                              placeholder="e.g. 5000"
                              value={ov.capSpendRupees ? String(ov.capSpendRupees) : ''}
                              onInput={(e) => {
                                const val = Number(e.currentTarget.value);
                                setOverrides((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          capSpendRupees:
                                            e.currentTarget.value && Number.isFinite(val) && val > 0
                                              ? val
                                              : undefined,
                                        }
                                      : item
                                  )
                                );
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div class="result-actions">
                    <button
                      type="button"
                      class="btn btn--surface"
                      onClick={() => setCustomStep(1)}
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      class="btn btn--primary"
                      onClick={() => setCustomStep(3)}
                    >
                      Review card
                    </button>
                  </div>
                </div>
              )}

                  {customStep === 3 && (
                <div class="form-stack">
                  <CardArt
                    card={{
                      id: 'preview',
                      name: nickname.trim() || 'Custom Card',
                      short: nickname.trim().slice(0, 12) || 'Custom',
                      network,
                      form,
                      role: issuer.trim() || 'Custom Bank',
                      theme: CARD_PALETTES.find((p) => p.id === paletteId) ?? CARD_PALETTES[0],
                      supports,
                      limit_group: 'preview',
                      reward_currency: '%',
                      acceptance: network === 'Amex' ? 'limited' : 'wide',
                      fees: {
                        joining: 0,
                        annual: parseRupeesNum(annualFeeRupees) ?? 0,
                        waiver: '',
                        conf: 'unverified',
                      },
                      notes: [],
                    }}
                    last4={last4.length === 4 ? last4 : undefined}
                    size="sheet"
                  />
                  {renderBillingSection('custom')}
                  {renderMoreDetailsSection('custom', false)}
                  <div class="override-card">
                    <strong>{nickname.trim()}</strong>
                    <p class="settings-note" style={{ margin: '4px 0 0' }}>
                      {buildPlainSummary()}
                    </p>
                    {(parseLimitInputValue(limitRupees) > 0 || billingDay || dueDay) && (
                      <p class="field-helper" style={{ marginTop: '4px' }}>
                        {[
                          parseLimitInputValue(limitRupees) > 0
                            ? `Limit ${formatRupees(parseLimitInputValue(limitRupees))}`
                            : null,
                          billingDay ? `Statement day ${billingDay}` : null,
                          dueDay ? `Due day ${dueDay}` : null,
                          (parseRupeesNum(annualFeeRupees) ?? 0) > 0
                            ? `Fee ${formatRupees(parseRupeesNum(annualFeeRupees)!)}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    <p class="field-helper" style={{ marginTop: '6px' }}>
                      Entered by you, not verified.
                    </p>
                  </div>

                  {errorMsg && (
                    <p class="util-warning util-warning--strong" role="alert">
                      {errorMsg}
                    </p>
                  )}

                  <div class="result-actions">
                    <button
                      type="button"
                      class="btn btn--surface"
                      onClick={() => setCustomStep(2)}
                    >
                      Back
                    </button>
                    <button type="button" class="btn btn--primary" onClick={handleSaveCustom}>
                      Save custom card
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </BottomSheet>

      <WhereToFindBillingSheet open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}
