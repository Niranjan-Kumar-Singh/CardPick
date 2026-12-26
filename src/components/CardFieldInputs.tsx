import { useState } from 'preact/hooks';
import {
  formatLimitInputValue,
  parseLimitInputValue,
  suggestDueDayFromStatement,
} from '../engine/round7';
import { BottomSheet } from './BottomSheet';

const QUICK_LIMITS = [
  { label: '₹25,000', value: '25000' },
  { label: '₹50,000', value: '50000' },
  { label: '₹1 lakh', value: '100000' },
  { label: '₹2 lakh', value: '200000' },
];

export function WhereToFindBillingSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <BottomSheet open={open} title="Where do I find this?" onClose={onClose}>
      <div class="sync-sheet">
        <ol class="sync-guidance-list">
          <li>Open your bank&apos;s app.</li>
          <li>Open your credit card.</li>
          <li>Look under <strong>Billing</strong> or <strong>Statement</strong>.</li>
        </ol>
        <p class="settings-note" style={{ margin: 0 }}>
          It is also in the SMS or email your bank sends each month.
        </p>
        <button type="button" class="btn btn--primary" onClick={onClose}>
          Got it
        </button>
      </div>
    </BottomSheet>
  );
}

export function LimitInputField({
  id,
  value,
  onChange,
  onOpenHelp,
}: {
  id: string;
  value: string;
  onChange: (digitsOnly: string) => void;
  onOpenHelp?: () => void;
}) {
  const formatted = formatLimitInputValue(value);
  return (
    <div class="field-row">
      <div class="field-label-row">
        <label class="field-label" for={id}>
          Credit limit (₹)
        </label>
        {onOpenHelp && (
          <button type="button" class="text-btn field-help-link" onClick={onOpenHelp}>
            Where do I find this?
          </button>
        )}
      </div>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        class="text-input tabular hint-input"
        placeholder="e.g. 80,000"
        value={formatted}
        onInput={(e) => {
          const n = parseLimitInputValue(e.currentTarget.value);
          onChange(n > 0 ? String(n) : '');
        }}
      />
      <p class="field-helper">In your bank app under your credit card.</p>
      <div class="quick-limit-chips" role="group" aria-label="Quick credit limit amounts">
        {QUICK_LIMITS.map((chip) => (
          <button
            key={chip.value}
            type="button"
            class={`quick-chip ${value === chip.value ? 'is-active' : ''}`}
            onClick={() => onChange(chip.value)}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DayChipPicker({
  id,
  label,
  helper,
  placeholderHint = 'e.g. day 15 (tap to pick)',
  value,
  onChange,
  suggestedDay,
  error,
}: {
  id: string;
  label: string;
  helper: string;
  placeholderHint?: string;
  value: string;
  onChange: (day: string) => void;
  suggestedDay?: number;
  error?: string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const selectedNum = value ? Number(value) : undefined;

  return (
    <div class="field-row">
      <label class="field-label" for={id}>
        {label}
      </label>
      <div class="day-picker-bar">
        <button
          id={id}
          type="button"
          class={`text-input day-picker-trigger tabular ${selectedNum ? '' : 'is-empty'}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((p) => !p)}
        >
          {selectedNum ? `Day ${selectedNum} of month` : placeholderHint}
        </button>
        {selectedNum && (
          <button
            type="button"
            class="btn btn--surface btn--compact"
            onClick={() => onChange('')}
          >
            Clear
          </button>
        )}
      </div>

      {!selectedNum && suggestedDay && (
        <button
          type="button"
          class="quick-chip quick-chip--suggest"
          onClick={() => onChange(String(suggestedDay))}
        >
          Usually {suggestedDay} (statement + 18 days)
        </button>
      )}

      {expanded && (
        <div class="day-chip-grid" role="group" aria-label={`Choose ${label}`}>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
            <button
              key={day}
              type="button"
              class={`day-chip tabular ${selectedNum === day ? 'is-active' : ''}`}
              onClick={() => {
                onChange(String(day));
                setExpanded(false);
              }}
            >
              {day}
            </button>
          ))}
        </div>
      )}

      <p class="field-helper">{helper}</p>
      {error && (
        <p class="util-warning util-warning--strong" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export { suggestDueDayFromStatement };
