import { lookupBusinessError } from '../../../../../../shared/utils/error-registry';
import { formatCurrencyVnd } from '../../../../../../shared/utils/format';

export const DEFAULT_CHECKOUT_WARNING_MESSAGE =
  'Một số thông tin đơn hàng đã thay đổi. Vui lòng kiểm tra lại trước khi đặt hàng.';

const SAFE_TOKEN_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

const parseStrictNonNegativeNumber = (value) => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? num : null;
  }
  return null;
};

const formatVnd = (value) => {
  const num = parseStrictNonNegativeNumber(value);
  if (num === null) return null;
  return formatCurrencyVnd(num);
};

const extractSafeToken = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || !SAFE_TOKEN_REGEX.test(trimmed)) return null;
  return trimmed;
};

const resolveItemLabel = (warning, context = {}) => {
  const itemId = extractSafeToken(warning?.item_id || warning?.itemId);
  const itemsById = context?.itemsById;
  if (itemId && itemsById && typeof itemsById === 'object') {
    const mappedName =
      itemsById instanceof Map ? itemsById.get(itemId)?.name : itemsById[itemId]?.name;
    if (typeof mappedName === 'string' && mappedName.trim()) {
      return ` "${mappedName.trim()}"`;
    }
  }
  return itemId ? ` (mã ${itemId})` : '';
};

const resolveWarningCodeAndMeta = (warning) => {
  if (typeof warning === 'string') {
    return { code: warning.trim().toUpperCase(), meta: {} };
  }
  if (!warning || typeof warning !== 'object') {
    return { code: '', meta: {} };
  }

  const primaryCode = typeof warning.code === 'string' ? warning.code.trim() : '';
  const typeCode = typeof warning.type === 'string' ? warning.type.trim() : '';

  // Một số response trả { type: "VOUCHER_NOT_APPLICABLE", code: "SAVE10" } hoặc { code: "VOUCHER_NOT_APPLICABLE", voucher_code: "SAVE10" }
  if (typeCode && lookupBusinessError(typeCode) && !lookupBusinessError(primaryCode)) {
    return {
      code: typeCode.toUpperCase(),
      meta: {
        ...warning,
        voucher_code: warning.voucher_code || warning.voucherCode || primaryCode || null,
      },
    };
  }

  return {
    code: (primaryCode || typeCode).toUpperCase(),
    meta: warning,
  };
};

export const formatCheckoutWarning = (warning, context = {}) => {
  const { code, meta } = resolveWarningCodeAndMeta(warning);
  if (!code) return DEFAULT_CHECKOUT_WARNING_MESSAGE;

  const matched = lookupBusinessError(code);
  if (!matched) return DEFAULT_CHECKOUT_WARNING_MESSAGE;

  if (typeof warning === 'object' && warning !== null) {
    if (code === 'PRICE_CHANGED') {
      const itemLabel = resolveItemLabel(meta, context);
      const oldPrice = formatVnd(meta.old_price ?? meta.oldPrice);
      const newPrice = formatVnd(meta.new_price ?? meta.newPrice);
      if (oldPrice && newPrice) {
        return `Đơn giá sản phẩm${itemLabel} đã thay đổi từ ${oldPrice} thành ${newPrice}. Vui lòng kiểm tra lại trước khi đặt hàng.`;
      }
      if (itemLabel) {
        return `Đơn giá sản phẩm${itemLabel} đã thay đổi. Vui lòng kiểm tra lại trước khi đặt hàng.`;
      }
    }

    if (code === 'STOCK_LOW') {
      const itemLabel = resolveItemLabel(meta, context);
      const rawQty = meta.available_qty ?? meta.availableQty ?? meta.stock;
      const availableQty = parseStrictNonNegativeNumber(rawQty);
      if (availableQty !== null) {
        return `Sản phẩm${itemLabel} hiện chỉ còn ${availableQty} sản phẩm trong kho. Vui lòng kiểm tra lại số lượng trước khi đặt hàng.`;
      }
      if (itemLabel) {
        return `Sản phẩm${itemLabel} hiện chỉ còn ít hàng trong kho. Vui lòng kiểm tra lại số lượng trước khi đặt hàng.`;
      }
    }

    if (code === 'ITEM_UNAVAILABLE') {
      const itemLabel = resolveItemLabel(meta, context);
      if (itemLabel) {
        return `Sản phẩm${itemLabel} hiện không còn khả dụng và sẽ bị loại khỏi đơn đặt hàng.`;
      }
    }

    if (code === 'PARCEL_DATA_MISSING') {
      const itemLabel = resolveItemLabel(meta, context);
      const rawFields = Array.isArray(meta.missing_fields)
        ? meta.missing_fields.map((f) => String(f || '').trim().toUpperCase())
        : [];
      const needsWeight = rawFields.includes('WEIGHT');
      const needsDims = rawFields.includes('DIMENSIONS');
      const fieldText =
        needsWeight && needsDims
          ? 'khối lượng và kích thước đóng gói ước tính'
          : needsWeight
            ? 'khối lượng đóng gói ước tính'
            : needsDims
              ? 'kích thước đóng gói ước tính'
              : 'khối lượng hoặc kích thước đóng gói ước tính';
      if (itemLabel) {
        return `Sản phẩm${itemLabel} chưa có thông tin ${fieldText} để tính phí vận chuyển. Vui lòng bỏ chọn sản phẩm này hoặc liên hệ cửa hàng.`;
      }
      return `Một gian hàng có sản phẩm chưa khai báo ${fieldText} để tính phí vận chuyển.`;
    }

    if (code === 'VOUCHER_NOT_APPLICABLE') {
      const voucherCode = extractSafeToken(meta.voucher_code || meta.voucherCode);
      if (voucherCode) {
        return `Mã giảm giá ${voucherCode} hiện không áp dụng được cho đơn hàng này. Vui lòng kiểm tra điều kiện áp dụng hoặc chọn mã khác.`;
      }
    }
  }

  return matched.message || DEFAULT_CHECKOUT_WARNING_MESSAGE;
};

export const formatCheckoutWarnings = (warnings, context = {}) => {
  if (!Array.isArray(warnings) || warnings.length === 0) return [];
  return Array.from(new Set(warnings.map((w) => formatCheckoutWarning(w, context))));
};
