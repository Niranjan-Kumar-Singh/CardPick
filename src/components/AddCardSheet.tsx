import { useState } from 'preact/hooks';
import { COPY } from '../copy/en';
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
import { formatRupees, rupeesToPaise } from '../engine/format';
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
import { ClearIcon } from './Icons';

interface AddCardSheetProps {
  open: boolean;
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

export function AddCardSheet({
  open,
  catalogData,
  existingCards,
  onClose,
  onAddCard,
}: AddCardSheetProps) {
  const [tab, setTab] = useState<'catalog' | 'custom'>('catalog');
  const [selectedCatalog, setSelectedCatalog] = useState<CardDef | null>(null);

  // Shared card metadata fields
  const [nickname, setNickname] = useState('');
  const [last4, setLast4] = useState('');
  const [last4Hint, setLast4Hint] = useState(false);
  const [limitRupees, setLimitRupees] = useState('');
  const [billingDay, setBillingDay] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [annualFeeRupees, setAnnualFeeRupees] = useState('');
  const [feeWaiverRupees, setFeeWaiverRupees] = useState('');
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

  const rewardableCategories: CategoryDef[] = catalogData.categories.filter((c) => !c.avoid);

  const resetForm = () => {
    setSelectedCatalog(null);
    setNickname('');
    setLast4('');
    setLast4Hint(false);
    setLimitRupees('');
    setBillingDay('');
    setDueDay('');
    setAnnualFeeRupees('');
    setFeeWaiverRupees('');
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
    setErrorMsg(null);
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
    const n = Number(val);
    if (!val.trim() || !Number.isFinite(n) || n < 0) return undefined;
    return n;
  };

  const handleSaveCatalog = () => {
    if (!selectedCatalog) return;
    const bDay = parseDay(billingDay);
    const dDay = parseDay(dueDay);
    const limitVal = parseRupeesNum(limitRupees) ?? 0;
    const feeVal = parseRupeesNum(annualFeeRupees);
    const waiverVal = parseRupeesNum(feeWaiverRupees);

    const newCard = createUserCardFromCatalog(selectedCatalog, {
      nickname: nickname.trim() || selectedCatalog.name,
      last4: last4.length === 4 ? last4 : undefined,
      limitPaise: rupeesToPaise(limitVal),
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
      return;
    }
    const pv = parseRupeesNum(pointValueText);
    const computedBase =
      earnMode === 'points' && pv && pv > 0
        ? (parseRupeesNum(basePointsPer100) ?? 0) * pv
        : parseRupeesNum(baseRateText) ?? 0;

    const palette = CARD_PALETTES.find((p) => p.id === paletteId) ?? CARD_PALETTES[0];
    const limitVal = parseRupeesNum(limitRupees) ?? 0;
    const feeVal = parseRupeesNum(annualFeeRupees) ?? 0;
    const waiverVal = parseRupeesNum(feeWaiverRupees);

    const newCard = createCustomUserCard({
      nickname: nickname.trim(),
      issuer: issuer.trim() || 'Custom Bank',
      network,
      form,
      last4: last4.length === 4 ? last4 : undefined,
      theme: palette,
      limitPaise: rupeesToPaise(limitVal),
      billingDay: parseDay(billingDay),
      dueDay: parseDay(dueDay),
      limitGroup: limitGroup.trim() || undefined,
      annualFeePaise: rupeesToPaise(feeVal),
      feeWaiverSpendPaise: waiverVal !== undefined ? rupeesToPaise(waiverVal) : undefined,
      supports,
      rules: {
        baseRate: computedBase,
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

  const renderSharedMetaFields = () => (
    <div class="form-stack">
      <div class="field-row">
        <label class="field-label" for="card-nickname-input">
          {COPY.cards.nicknameLabel}
        </label>
        <input
          id="card-nickname-input"
          class="text-input"
          type="text"
          placeholder="e.g. HDFC Regalia Gold"
          value={nickname}
          onInput={(e) => setNickname(e.currentTarget.value)}
        />
      </div>

      <div class="field-grid-2">
        <div class="field-row">
          <label class="field-label" for="card-last4-input">
            {COPY.cards.last4Label}
          </label>
          <input
            id="card-last4-input"
            class="text-input tabular"
            type="text"
            inputMode="numeric"
            placeholder="4417"
            value={last4}
            onInput={(e) => handleLast4Input(e.currentTarget.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData('text') ?? '';
              if (pasted) {
                e.preventDefault();
                handleLast4Input(pasted);
              }
            }}
          />
          {last4Hint && <p class="field-hint field-hint--warn">{COPY.cards.last4Truncated}</p>}
        </div>

        <div class="field-row">
          <label class="field-label" for="card-limit-input">
            {COPY.cards.limitLabel}
          </label>
          <input
            id="card-limit-input"
            class="text-input tabular"
            type="number"
            min={0}
            inputMode="numeric"
            placeholder="80000"
            value={limitRupees}
            onInput={(e) => setLimitRupees(e.currentTarget.value)}
          />
        </div>
      </div>

      <div class="field-grid-2">
        <div class="field-row">
          <label class="field-label" for="card-billing-day">
            {COPY.cards.cycleResetLabel}
          </label>
          <input
            id="card-billing-day"
            class="text-input tabular"
            type="number"
            min={1}
            max={31}
            inputMode="numeric"
            placeholder="15"
            value={billingDay}
            onInput={(e) => setBillingDay(e.currentTarget.value)}
          />
        </div>

        <div class="field-row">
          <label class="field-label" for="card-due-day">
            {COPY.cards.dueDayLabel}
          </label>
          <input
            id="card-due-day"
            class="text-input tabular"
            type="number"
            min={1}
            max={31}
            inputMode="numeric"
            placeholder="4"
            value={dueDay}
            onInput={(e) => setDueDay(e.currentTarget.value)}
          />
        </div>
      </div>

      <div class="field-grid-2">
        <div class="field-row">
          <label class="field-label" for="card-annual-fee">
            Annual fee (₹)
          </label>
          <input
            id="card-annual-fee"
            class="text-input tabular"
            type="number"
            min={0}
            inputMode="numeric"
            placeholder="0"
            value={annualFeeRupees}
            onInput={(e) => setAnnualFeeRupees(e.currentTarget.value)}
          />
        </div>

        <div class="field-row">
          <label class="field-label" for="card-waiver-spend">
            {COPY.cards.feeWaiverLabel}
          </label>
          <input
            id="card-waiver-spend"
            class="text-input tabular"
            type="number"
            min={0}
            inputMode="numeric"
            placeholder="200000"
            value={feeWaiverRupees}
            onInput={(e) => setFeeWaiverRupees(e.currentTarget.value)}
          />
        </div>
      </div>

      {sharedLimitOptions.length > 0 && (
        <div class="field-row">
          <label class="field-label" for="card-limit-group">
            Shared credit limit (optional)
          </label>
          <select
            id="card-limit-group"
            class="text-input"
            value={limitGroup}
            onChange={(e) => setLimitGroup(e.currentTarget.value)}
          >
            <option value="">Own separate limit</option>
            {sharedLimitOptions.map(([grp, name]) => (
              <option key={grp} value={grp}>
                Share with {name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );

  return (
    <BottomSheet open={open} title={COPY.cards.addCard} onClose={handleClose}>
      <div class="add-card-sheet">
        <div class="segmented segmented--two" role="tablist" aria-label="Add card method">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'catalog'}
            class={`segmented__btn ${tab === 'catalog' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('catalog');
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
              setTab('custom');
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
                  <span class="catalog-pick-row__title">
                    {card.name}
                    <span class="card-row__tag">{formatNetworkDisplay(normalizeNetwork(card.network))}</span>
                  </span>
                  <span class="catalog-pick-row__sub">{card.role}</span>
                  <span class="catalog-pick-row__meta">
                    {COPY.cards.rulesVerifiedOn(catalogData.meta.last_verified)} ·{' '}
                    {card.fees.annual === 0
                      ? COPY.cards.free
                      : `${formatRupees(card.fees.annual)}/yr${card.fees.conf === 'unverified' ? ' (unverified)' : ''}`}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}

        {tab === 'catalog' && selectedCatalog && (
          <div class="form-stack">
            <div class="callout callout--info">
              <span>
                Using rules from <strong>{selectedCatalog.name}</strong> ·{' '}
                {COPY.cards.rulesVerifiedOn(catalogData.meta.last_verified)}
              </span>
            </div>
            {renderSharedMetaFields()}
            <div class="result-actions">
              <button
                type="button"
                class="btn btn--surface"
                onClick={() => setSelectedCatalog(null)}
              >
                Change card
              </button>
              <button type="button" class="btn btn--primary" onClick={handleSaveCatalog}>
                Save card
              </button>
            </div>
          </div>
        )}

        {tab === 'custom' && (
          <div class="form-stack">
            <div class="callout callout--warn">
              <span>{COPY.cards.customRulesNote}</span>
            </div>

            {renderSharedMetaFields()}

            <div class="field-grid-2">
              <div class="field-row">
                <label class="field-label" for="custom-issuer">
                  Issuer / Bank
                </label>
                <input
                  id="custom-issuer"
                  class="text-input"
                  type="text"
                  placeholder="HDFC, SBI, ICICI..."
                  value={issuer}
                  onInput={(e) => setIssuer(e.currentTarget.value)}
                />
              </div>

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
                      {formatNetworkDisplay(net)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div class="field-grid-2">
              <div class="field-row">
                <span class="field-label">Card form</span>
                <div class="segmented segmented--two">
                  {(['physical', 'virtual'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      class={`segmented__btn ${form === f ? 'is-active' : ''}`}
                      onClick={() => setForm(f)}
                    >
                      {f === 'physical' ? 'Physical' : 'Virtual'}
                    </button>
                  ))}
                </div>
              </div>

              <div class="field-row">
                <span class="field-label">Card colour</span>
                <div class="palette-row">
                  {CARD_PALETTES.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      class={`palette-dot ${paletteId === p.id ? 'is-active' : ''}`}
                      aria-label={p.name}
                      style={{ background: `linear-gradient(135deg, ${p.from}, ${p.to})` }}
                      onClick={() => setPaletteId(p.id)}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div class="field-row">
              <span class="field-label">Supported channels</span>
              <div class="fallback-chips">
                {ALL_CHANNELS.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    aria-pressed={supports.includes(ch.id)}
                    class={`fallback-chip ${supports.includes(ch.id) ? 'is-selected' : ''}`}
                    onClick={() => toggleSupport(ch.id)}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            </div>

            <div class="field-row">
              <span class="field-label">Base rewards</span>
              <div class="segmented segmented--two">
                <button
                  type="button"
                  class={`segmented__btn ${earnMode === 'percent' ? 'is-active' : ''}`}
                  onClick={() => setEarnMode('percent')}
                >
                  Percent (%)
                </button>
                <button
                  type="button"
                  class={`segmented__btn ${earnMode === 'points' ? 'is-active' : ''}`}
                  onClick={() => setEarnMode('points')}
                >
                  Reward points
                </button>
              </div>
            </div>

            {earnMode === 'percent' ? (
              <div class="field-grid-2">
                <div class="field-row">
                  <label class="field-label" for="custom-base-rate">
                    Base rate (%)
                  </label>
                  <input
                    id="custom-base-rate"
                    class="text-input tabular"
                    type="number"
                    step="0.01"
                    min={0}
                    value={baseRateText}
                    onInput={(e) => setBaseRateText(e.currentTarget.value)}
                  />
                </div>
                <div class="field-row">
                  <label class="field-label" for="custom-min-txn">
                    Min spend for rewards (₹)
                  </label>
                  <input
                    id="custom-min-txn"
                    class="text-input tabular"
                    type="number"
                    min={0}
                    placeholder="None"
                    value={minTxnText}
                    onInput={(e) => setMinTxnText(e.currentTarget.value)}
                  />
                </div>
              </div>
            ) : (
              <div class="field-grid-2">
                <div class="field-row">
                  <label class="field-label" for="custom-pts-per-100">
                    Points per ₹100
                  </label>
                  <input
                    id="custom-pts-per-100"
                    class="text-input tabular"
                    type="number"
                    step="0.5"
                    min={0}
                    value={basePointsPer100}
                    onInput={(e) => setBasePointsPer100(e.currentTarget.value)}
                  />
                </div>
                <div class="field-row">
                  <label class="field-label" for="custom-pt-value">
                    1 point value (₹)
                  </label>
                  <input
                    id="custom-pt-value"
                    class="text-input tabular"
                    type="number"
                    step="0.01"
                    min={0}
                    value={pointValueText}
                    onInput={(e) => setPointValueText(e.currentTarget.value)}
                  />
                </div>
              </div>
            )}

            <div class="field-row">
              <div class="page-head-row">
                <span class="field-label">Category rules ({overrides.length}/12)</span>
                {overrides.length < 12 && (
                  <button
                    type="button"
                    class="btn btn--surface btn--compact"
                    onClick={addOverrideRow}
                  >
                    + Add category rule
                  </button>
                )}
              </div>

              {overrides.map((ov, idx) => (
                <div key={idx} class="override-card">
                  <div class="override-card__top">
                    <select
                      class="text-input"
                      aria-label="Rule category"
                      value={ov.categoryId}
                      onChange={(e) => {
                        const catId = e.currentTarget.value;
                        setOverrides((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, categoryId: catId } : row))
                        );
                      }}
                    >
                      {rewardableCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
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
                      <label class="field-label" for={`ov-rate-${idx}`}>
                        Rate (%)
                      </label>
                      <input
                        id={`ov-rate-${idx}`}
                        class="text-input tabular"
                        type="number"
                        step="0.01"
                        min={0}
                        disabled={Boolean(ov.noRewards)}
                        value={ov.noRewards ? '0' : String(ov.rate)}
                        onInput={(e) => {
                          const r = Math.max(0, Number(e.currentTarget.value) || 0);
                          setOverrides((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, rate: r } : row))
                          );
                        }}
                      />
                    </div>
                    <div class="field-row">
                      <label class="field-label" for={`ov-cap-${idx}`}>
                        Monthly cap (₹)
                      </label>
                      <input
                        id={`ov-cap-${idx}`}
                        class="text-input tabular"
                        type="number"
                        min={0}
                        placeholder="No cap"
                        disabled={Boolean(ov.noRewards)}
                        value={ov.capSpendRupees ? String(ov.capSpendRupees) : ''}
                        onInput={(e) => {
                          const val = Number(e.currentTarget.value);
                          setOverrides((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, capSpendRupees: val > 0 ? val : undefined }
                                : row
                            )
                          );
                        }}
                      />
                    </div>
                  </div>

                  <label class="check-row">
                    <input
                      type="checkbox"
                      checked={Boolean(ov.noRewards)}
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;
                        setOverrides((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, noRewards: checked, rate: checked ? 0 : row.rate || 5 } : row
                          )
                        );
                      }}
                    />
                    <span>No rewards on this category</span>
                  </label>
                </div>
              ))}
            </div>

            {errorMsg && (
              <div class="callout callout--warn" role="alert">
                <span>{errorMsg}</span>
              </div>
            )}

            <button type="button" class="btn btn--primary" onClick={handleSaveCustom}>
              Save custom card
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
