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
