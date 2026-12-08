import { lookupBusinessError } from '../../../../../../shared/utils/error-registry';

export const DEFAULT_CHECKOUT_WARNING_MESSAGE =
  'Một số thông tin đơn hàng đã thay đổi. Vui lòng kiểm tra lại trước khi đặt hàng.';

export const formatCheckoutWarning = (warning) => {
  const code = typeof warning === 'string' ? warning : warning?.code;
  const matched = lookupBusinessError(code);
  return matched?.message || DEFAULT_CHECKOUT_WARNING_MESSAGE;
};

export const formatCheckoutWarnings = (warnings) => {
  if (!Array.isArray(warnings) || warnings.length === 0) return [];
  return Array.from(new Set(warnings.map(formatCheckoutWarning)));
};
