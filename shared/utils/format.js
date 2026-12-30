/**
 * Platform-agnostic number & currency formatting helpers shared across Web and Mobile.
 * Zero DOM / React / framework imports.
 */

const VND_CURRENCY_FORMATTER = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
});

const VI_NUMBER_FORMATTER = new Intl.NumberFormat('vi-VN');

/**
 * Format a numeric value as Vietnamese Dong currency (e.g. "1.250.000 ₫").
 */
export const formatCurrencyVnd = (amount) => {
  const num = Number(amount);
  return VND_CURRENCY_FORMATTER.format(Number.isFinite(num) ? num : 0);
};

/**
 * Format a numeric value with Vietnamese thousand separators (e.g. "1.250.000").
 */
export const formatNumberVi = (amount) => {
  const num = Number(amount);
  return VI_NUMBER_FORMATTER.format(Number.isFinite(num) ? num : 0);
};

/**
 * Parse an optional numeric value strictly: returns null for null, undefined,
 * empty/blank strings, booleans, or non-finite values; preserves 0 as 0.
 */
export const parseOptionalFiniteNumber = (value) => {
  if (value === null || value === undefined || typeof value === 'boolean') {
    return null;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

/**
 * Format an optional numeric value with Vietnamese thousand separators.
 * Renders "0" when the value is 0, and "—" when missing/null/invalid.
 */
export const formatOptionalNumberVi = (value, fallback = '—') => {
  const num = parseOptionalFiniteNumber(value);
  return num === null ? fallback : VI_NUMBER_FORMATTER.format(num);
};

/**
 * Sum an optional numeric field across rows.
 * - Empty array returns 0.
 * - Non-empty array where every row lacks a valid finite number returns null.
 * - Otherwise returns the sum of all valid finite values.
 */
export const sumOptionalNumbers = (items, selector) => {
  if (!Array.isArray(items) || items.length === 0) {
    return 0;
  }
  let total = 0;
  let hasValid = false;
  for (const item of items) {
    const val = parseOptionalFiniteNumber(selector(item));
    if (val !== null) {
      total += val;
      hasValid = true;
    }
  }
  return hasValid ? total : null;
};
