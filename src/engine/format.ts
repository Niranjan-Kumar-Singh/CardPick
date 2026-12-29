/** Round a rupee amount to the nearest paisa (2 decimal places). */
export function roundPaisa(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Format a number with Indian digit grouping (e.g. 1,00,000).
 * When `decimals` is true, always shows 2 decimal places (nearest paisa).
 */
export function formatIndianNumber(value: number, decimals = false): string {
  const rounded = roundPaisa(value);
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: decimals ? 2 : 2,
  }).format(rounded);
}

/** Format a rupee amount with "₹" prefix and Indian grouping. */
export function formatRupees(value: number, decimals = false): string {
  return `₹${formatIndianNumber(value, decimals)}`;
}

/** Replace plain "Rs" prefixes in JSON notes with the crisp "₹" symbol for display. */
export function formatRupeeCopy(text: string): string {
  return text.replace(/\bRs\s?(?=\d)/g, '₹');
}

/** Convert integer paise to decimal rupees. */
export function paiseToRupees(paise: number): number {
  return paise / 100;
}

/** Convert decimal rupees to integer paise safely. */
export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0;
  return Math.round((rupees + Number.EPSILON) * 100);
}

/** Format integer paise as Indian-grouped rupees (e.g. ₹18,400 or ₹18,400.50). */
export function formatPaise(paise: number, decimals = false): string {
  return formatRupees(paiseToRupees(paise), decimals);
}

/**
 * Consistent display formatting across CardPick:
 * - Values >= ₹100: whole rupees with Indian grouping (e.g. "₹102", "₹1,200").
 * - Values < ₹100: two decimals when fractional (e.g. "₹3.84", "₹3.80"), whole when exact (e.g. "₹60").
 */
export function formatDisplayRupees(value: number): string {
  const abs = Math.abs(value);
  const rounded = roundPaisa(value);
  if (Math.abs(rounded) >= 100 || abs >= 100) {
    return `₹${new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(Math.round(rounded))}`;
  }
  const hasFraction = Math.abs(rounded - Math.trunc(rounded)) > 0.001;
  return `₹${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(rounded)}`;
}

/** Format integer paise using `formatDisplayRupees` rules. */
export function formatDisplayPaise(paise: number): string {
  return formatDisplayRupees(paiseToRupees(paise));
}

/** Format a percentage rate cleanly without trailing zeroes. */
export function formatRate(rate: number): string {
  return `${Number(rate.toFixed(3))}%`;
}
