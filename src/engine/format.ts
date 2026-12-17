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

/** Format a percentage rate cleanly without trailing zeroes. */
export function formatRate(rate: number): string {
  return `${Number(rate.toFixed(3))}%`;
}
