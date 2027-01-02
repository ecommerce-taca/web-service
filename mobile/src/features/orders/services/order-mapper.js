/**
 * Pure mappers, 3-Slot Voucher Stacking Engine (voucher.md §3.2 / checkout.md §3.3),
 * Order State Machine (order.md §3.1), Payment/Shipment normalizers & Strict DTO builders
 * cho Phase 5 (Checkout, VNPAY, Orders, Shipment, CreateReview).
 * Tách thuần JS (không import React Native) để chạy Node unit tests trực tiếp.
 */

import { formatPhoneDisplay } from '../../../../../shared/utils/phone';
import { lookupBusinessError } from '../../../../../shared/utils/error-registry';
import { parseOptionalFiniteNumber } from '../../../../../shared/utils/format';
import { sortShipmentTimelineDesc } from '../../../../../shared/utils/shipment';
import {
  isPendingPaymentStatus,
  isDeliveredStatus,
  isShippedStatus,
  isCancellableOrderStatus,
  canPayOrderWithVnpay,
  getOrderStatusMeta,
  getPaymentStatusMeta,
} from '../../../../../shared/utils/order-status';

export {
  isPendingPaymentStatus,
  isDeliveredStatus,
  isShippedStatus,
  isCancellableOrderStatus,
  canPayOrderWithVnpay,
  getOrderStatusMeta,
  getPaymentStatusMeta,
};

export const ORDER_STATUS_TABS = Object.freeze([
  { id: 'ALL', label: 'Tất cả' },
  { id: 'PENDING_INVENTORY', label: 'Đang giữ kho' },
  { id: 'PENDING_PAYMENT', label: 'Chờ thanh toán' },
  { id: 'CONFIRMED', label: 'Đã xác nhận' },
  { id: 'PROCESSING', label: 'Đang chuẩn bị' },
  { id: 'SHIPPED', label: 'Đang giao' },
  { id: 'DELIVERED', label: 'Hoàn thành' },
  { id: 'CANCELLED', label: 'Đã hủy' },
]);

export const CANCEL_ORDER_REASONS = Object.freeze([
  { code: 'CHANGE_ADDRESS', label: 'Muốn thay đổi địa chỉ giao hàng' },
  { code: 'CHANGE_VOUCHER', label: 'Muốn thay đổi mã giảm giá / thanh toán' },
  { code: 'CHANGE_MIND', label: 'Đổi ý, không muốn mua nữa' },
  { code: 'FOUND_CHEAPER', label: 'Tìm thấy sản phẩm giá tốt hơn' },
  { code: 'OTHER', label: 'Lý do khác' },
]);

export const resolveCancelOrderReason = (selectedCode, customReason = '') => {
  const code = String(selectedCode || '').trim();
  if (code === 'OTHER') {
    const trimmedCustom = String(customReason || '').trim().slice(0, 500);
    return trimmedCustom || 'Lý do khác';
  }
  const matched = CANCEL_ORDER_REASONS.find((r) => r.code === code);
  if (matched) return matched.label;
  const fallback = String(selectedCode || '').trim().slice(0, 500);
  return fallback || 'Người mua yêu cầu hủy đơn';
};

export const REVIEW_COMMENT_MAX_LENGTH = 5000;

export const VOUCHER_INELIGIBLE_LABELS = Object.freeze({
  EXPIRED: 'Mã giảm giá đã hết hạn',
  NOT_STARTED: 'Mã giảm giá chưa đến thời gian áp dụng',
  MIN_ORDER_NOT_MET: 'Chưa đạt giá trị đơn hàng tối thiểu',
  USAGE_LIMIT_REACHED: 'Mã giảm giá đã hết lượt sử dụng',
  SCOPE_MISMATCH: 'Không áp dụng cho cửa hàng/sản phẩm trong đơn này',
  ALREADY_USED: 'Bạn đã sử dụng mã giảm giá này trước đó',
});

export const formatCompactVnd = (amount) => {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1000000 && num % 1000000 === 0) return `${num / 1000000}Tr`;
  if (num >= 1000 && num % 1000 === 0) return `${num / 1000}K`;
  return `${Math.round(num).toLocaleString('vi-VN')}₫`;
};

export const formatCompactVoucherBadge = (voucher = {}) => {
  const scope = String(voucher.scope || '').toUpperCase();
  const discountType = String(voucher.discountType || voucher.discount_type || '').toUpperCase();
  const isFreeship = scope === 'FREESHIP' || voucher.type === 'SHIPPING';
  const isPercent =
    discountType === 'PERCENT' ||
    (voucher.discount_percent !== undefined && voucher.discount_percent !== null);
  const percentValue = Number(voucher.discount_percent ?? voucher.value ?? 0);
  if (isFreeship) {
    return isPercent && percentValue > 0 ? `Ship -${percentValue}%` : 'Freeship';
  }
  if (isPercent && percentValue > 0) {
    return `${percentValue}%`;
  }
  return formatCompactVnd(voucher.value ?? voucher.discount_amount) || 'Giảm giá';
};

const toFiniteNumber = (value, fallback = 0) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const formatVndSimple = (value) =>
  `${Math.round(Math.max(0, toFiniteNumber(value, 0))).toLocaleString('vi-VN')}đ`;

export const createCheckoutIdempotencyKey = () => {
  if (typeof globalThis?.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `mchk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

/**
 * Giữ nguyên Idempotency-Key khi kết quả request trước chưa rõ (network/5xx/429/CHECKOUT_IN_PROGRESS).
 * Khớp hoàn toàn apps/buyer/src/features/checkout/utils/checkoutIdempotency.js.
 */
export const shouldPreserveCheckoutIdempotencyKey = (err) => {
  if (!err?.response) return true;
  const status = Number(err.response.status);
  const code = err.response?.data?.error?.code || err.response?.data?.code;
  if (status >= 500 || status === 429) return true;
  if (status === 409 && code === 'CHECKOUT_IN_PROGRESS') return true;
  return false;
};

/**
 * Strict payload cho POST /api/v1/checkout/preview (checkout.md §3.2)
 */
export const buildCheckoutPreviewBody = ({
  cartId,
  selectedItemIds = [],
  addressId,
  voucherIds = [],
} = {}) => {
  const cleanItems = Array.from(
    new Set(
      (Array.isArray(selectedItemIds) ? selectedItemIds : [])
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )
  );
  if (cleanItems.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 sản phẩm để xem trước thanh toán.');
  }
  if (cleanItems.length > 100) {
    throw new Error('Mỗi lần đặt hàng hỗ trợ tối đa 100 dòng sản phẩm. Vui lòng tách đơn.');
  }

  return {
    cart_id: String(cartId || '').trim(),
    selected_item_ids: cleanItems,
    address_id: addressId ? String(addressId).trim() : null,
    voucher_ids: (Array.isArray(voucherIds) ? voucherIds : [])
      .map((v) => String(v || '').trim())
      .filter(Boolean),
  };
};

/**
 * Strict 5-field payload cho POST /api/v1/checkout (checkout-docs/docs/api/checkout.md §3.3).
 * Tuyệt đối không gửi thêm field ngoài contract (như `note`) để tránh lỗi 400 strict Jackson.
 */
export const buildCheckoutSubmitBody = ({
  cartId,
  selectedItemIds = [],
  addressId,
  paymentMethod = 'COD',
  voucherIds = [],
  quoteToken = null,
} = {}) => {
  const cleanCartId = String(cartId || '').trim();
  const cleanAddressId = String(addressId || '').trim();
  const cleanItems = Array.from(
    new Set(
      (Array.isArray(selectedItemIds) ? selectedItemIds : [])
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )
  );

  if (!cleanCartId) throw new Error('Thiếu mã giỏ hàng (cart_id).');
  if (!cleanAddressId) throw new Error('Vui lòng chọn địa chỉ giao hàng.');
  if (cleanItems.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 sản phẩm để đặt hàng.');
  }
  if (cleanItems.length > 100) {
    throw new Error('Mỗi lần đặt hàng hỗ trợ tối đa 100 dòng sản phẩm. Vui lòng tách đơn.');
  }

  const normalizedMethod =
    String(paymentMethod || 'COD').trim().toUpperCase() === 'VNPAY'
      ? 'VNPAY'
      : 'COD';

  const cleanQuoteToken = typeof quoteToken === 'string' ? quoteToken.trim() : '';

  return {
    cart_id: cleanCartId,
    selected_item_ids: cleanItems,
    address_id: cleanAddressId,
    payment_method: normalizedMethod,
    voucher_ids: (Array.isArray(voucherIds) ? voucherIds : [])
      .map((v) => String(v || '').trim())
      .filter(Boolean),
    ...(cleanQuoteToken ? { quote_token: cleanQuoteToken } : {}),
  };
};

/**
 * Định tuyến sau khi POST /api/v1/checkout trả 201 (checkout.md §3.3 & order.md §3.7).
 * Xử lý đủ 3 nhánh:
 * - VNPAY + VNPAY_QR có payment_id -> /payment/vnpay
 * - VNPAY + RETRY_LATER (hoặc thiếu payment_id) -> /payment/result (status=PENDING, method=VNPAY)
 * - COD -> /payment/result (status=SUCCESS, method=COD)
 */
export const resolveCheckoutNextRoute = (result, paymentMethod = 'COD', fallbackAmount = 0) => {
  const ordersList = Array.isArray(result?.orders) ? result.orders : [];
  const firstOrder = ordersList[0] || null;
  const serializedOrders = ordersList
    .map((o) => {
      const id = String(o?.id || o?.order_id || '').trim();
      if (!id) return null;
      return {
        id,
        label: String(o?.orderNumber || o?.order_number || id.slice(0, 8)),
      };
    })
    .filter(Boolean);
  const ordersJson = serializedOrders.length > 1 ? JSON.stringify(serializedOrders) : '';

  const paymentAction = result?.payment_next_action || {};
  const actionType = String(paymentAction.type || '').trim().toUpperCase();
  const normalizedMethod =
    String(paymentMethod || 'COD').trim().toUpperCase() === 'VNPAY' ? 'VNPAY' : 'COD';
  const paymentId =
    paymentAction.payment_id ||
    firstOrder?.payment?.paymentId ||
    firstOrder?.payment_id ||
    null;

  // Khớp order-service PR #17 & web-service PR #173:
  // Chỉ dùng payment_next_action.amount (> 0) cho /payment/vnpay, không fallback về tổng preview
  const parsedActionAmount = parseOptionalFiniteNumber(paymentAction.amount);
  const parsedFallbackAmount = parseOptionalFiniteNumber(fallbackAmount);
  const vnpayAmount =
    parsedActionAmount !== null && parsedActionAmount > 0 ? parsedActionAmount : null;

  if (actionType === 'RETRY_LATER') {
    return {
      pathname: '/payment/result',
      params: {
        status: 'PENDING',
        method: 'VNPAY',
        reason: 'RETRY_LATER',
        checkoutGroupId: String(result?.checkout_group_id || ''),
        orderId: String(firstOrder?.id || ''),
        orderNumber: String(firstOrder?.orderNumber || firstOrder?.id || ''),
        ...(ordersJson ? { ordersJson } : {}),
        amount: String(vnpayAmount ?? parsedFallbackAmount ?? firstOrder?.amounts?.grandTotal ?? 0),
        expiresAt: String(result?.reservation_expires_at || ''),
      },
    };
  }

  if (normalizedMethod === 'VNPAY' || actionType === 'VNPAY_QR') {
    if (paymentId) {
      return {
        pathname: '/payment/vnpay',
        params: {
          paymentId: String(paymentId),
          checkoutGroupId: String(result?.checkout_group_id || ''),
          orderId: String(firstOrder?.id || ''),
          orderNumber: String(firstOrder?.orderNumber || firstOrder?.id || ''),
          ...(ordersJson ? { ordersJson } : {}),
          amount: vnpayAmount !== null ? String(vnpayAmount) : '',
          paymentUrl: String(paymentAction.payment_url || ''),
          qrPayload: String(paymentAction.qr_payload || ''),
          expiresAt: String(paymentAction.expires_at || result?.reservation_expires_at || ''),
        },
      };
    }

    return {
      pathname: '/payment/result',
      params: {
        status: 'PENDING',
        method: 'VNPAY',
        reason: 'RETRY_LATER',
        checkoutGroupId: String(result?.checkout_group_id || ''),
        orderId: String(firstOrder?.id || ''),
        orderNumber: String(firstOrder?.orderNumber || firstOrder?.id || ''),
        ...(ordersJson ? { ordersJson } : {}),
        amount: String(vnpayAmount ?? parsedFallbackAmount ?? firstOrder?.amounts?.grandTotal ?? 0),
        expiresAt: String(result?.reservation_expires_at || ''),
      },
    };
  }

  return {
    pathname: '/payment/result',
    params: {
      status: 'SUCCESS',
      method: 'COD',
      orderId: String(firstOrder?.id || ''),
      orderNumber: String(firstOrder?.orderNumber || firstOrder?.id || ''),
      ...(ordersJson ? { ordersJson } : {}),
      amount: String(parsedFallbackAmount ?? firstOrder?.amounts?.grandTotal ?? 0),
    },
  };
};

const resolveWarningItemLabel = (warning, context = {}) => {
  const itemId = String(warning?.item_id || warning?.itemId || '').trim();
  const itemsById = context?.itemsById;
  if (itemId && itemsById && typeof itemsById === 'object') {
    const entry = itemsById instanceof Map ? itemsById.get(itemId) : itemsById[itemId];
    const name = typeof entry === 'string' ? entry : entry?.name;
    if (typeof name === 'string' && name.trim()) {
      return ` "${name.trim()}"`;
    }
  }
  return '';
};

/**
 * Định dạng cảnh báo từ POST /api/v1/checkout/preview (checkout.md §3.2)
 */
export const formatCheckoutWarning = (warning, context = {}) => {
  if (!warning) return '';
  if (typeof warning === 'string') return warning;
  const code = String(warning.type || warning.code || '').trim().toUpperCase();
  const itemLabel = resolveWarningItemLabel(warning, context);
  switch (code) {
    case 'PRICE_CHANGED': {
      const hasPrices = warning.old_price !== undefined && warning.new_price !== undefined;
      if (hasPrices) {
        return `Giá sản phẩm${itemLabel} vừa cập nhật từ ${formatVndSimple(warning.old_price)} sang ${formatVndSimple(warning.new_price)}.`;
      }
      return itemLabel
        ? `Giá sản phẩm${itemLabel} vừa thay đổi. Vui lòng kiểm tra lại tổng tiền.`
        : 'Giá một số sản phẩm trong đơn vừa thay đổi. Vui lòng kiểm tra lại tổng tiền.';
    }
    case 'STOCK_LOW': {
      const availableQty = warning.available_qty ?? warning.available ?? warning.stock;
      if (availableQty !== undefined) {
        return `Sản phẩm${itemLabel} hiện chỉ còn ${availableQty} sản phẩm${warning.requested ? ` (bạn chọn ${warning.requested})` : ''}.`;
      }
      return itemLabel
        ? `Sản phẩm${itemLabel} hiện còn ít hàng trong kho.`
        : 'Một số sản phẩm trong đơn còn ít hàng trong kho.';
    }
    case 'ITEM_UNAVAILABLE':
      return itemLabel
        ? `Sản phẩm${itemLabel} hiện không còn khả dụng. Vui lòng quay lại giỏ hàng để cập nhật.`
        : 'Có sản phẩm trong đơn hiện không còn khả dụng. Vui lòng quay lại giỏ hàng để cập nhật.';
    case 'PARCEL_DATA_MISSING': {
      const rawFields = Array.isArray(warning.missing_fields)
        ? warning.missing_fields.map((f) => String(f || '').trim().toUpperCase())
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
      return itemLabel
        ? `Sản phẩm${itemLabel} chưa có thông tin ${fieldText} để tính phí vận chuyển. Vui lòng bỏ chọn sản phẩm này hoặc liên hệ cửa hàng.`
        : `Một gian hàng có sản phẩm chưa khai báo ${fieldText} để tính phí vận chuyển.`;
    }
    case 'SHOP_WAREHOUSE_MISSING':
      return 'Gian hàng chưa cấu hình địa chỉ kho lấy hàng để tính phí vận chuyển. Vui lòng bỏ chọn sản phẩm của gian hàng này hoặc liên hệ cửa hàng.';
    case 'VOUCHER_NOT_APPLICABLE': {
      const voucherCode =
        warning.voucher_code ||
        warning.voucherCode ||
        (warning.type && warning.code ? warning.code : '');
      return voucherCode
        ? `Mã giảm giá ${voucherCode} không đủ điều kiện áp dụng cho đơn hàng này.`
        : 'Một mã giảm giá đã chọn không đủ điều kiện áp dụng cho đơn hàng này.';
    }
    default:
      return warning.message || 'Vui lòng kiểm tra lại thông tin đơn hàng trước khi đặt.';
  }
};

const BLOCKING_PREVIEW_WARNING_CODES = new Set([
  'PARCEL_DATA_MISSING',
  'ITEM_UNAVAILABLE',
  'INSUFFICIENT_STOCK',
  'SHOP_WAREHOUSE_MISSING',
]);

export const isBlockingCheckoutWarning = (warning) => {
  if (!warning || typeof warning !== 'object') return false;
  const code = String(warning.type || warning.code || '').trim().toUpperCase();
  if (BLOCKING_PREVIEW_WARNING_CODES.has(code)) return true;
  if (code === 'STOCK_LOW') {
    const avail = warning.available_qty ?? warning.availableQty ?? warning.available;
    const req = warning.requested_qty ?? warning.requestedQty ?? warning.requested;
    const numAvail = avail !== undefined && avail !== null ? Number(avail) : NaN;
    const numReq = req !== undefined && req !== null ? Number(req) : NaN;
    if (Number.isFinite(numAvail) && numAvail <= 0) return true;
    if (Number.isFinite(numAvail) && Number.isFinite(numReq) && numAvail < numReq) return true;
    return false;
  }
  return false;
};

/**
 * Chỉ chấp nhận liên kết cổng thanh toán HTTPS hợp lệ (chặn http:, javascript:, custom scheme từ deep-link).
 */
export const sanitizeVnpayGatewayUrl = (rawUrl) => {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
};

const SAFE_ITEM_TOKEN_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

const resolveMobileItemWarningBadge = (code, warning) => {
  switch (code) {
    case 'ITEM_UNAVAILABLE':
      return { label: 'Không khả dụng', severity: 'danger' };
    case 'STOCK_LOW':
    case 'INSUFFICIENT_STOCK': {
      const qty = warning?.available_qty ?? warning?.available ?? warning?.stock;
      return {
        label: qty !== undefined && qty !== null && qty !== '' ? `Còn ${qty} sản phẩm` : 'Không đủ tồn kho',
        severity: 'danger',
      };
    }
    case 'PARCEL_DATA_MISSING':
      return { label: 'Thiếu thông tin vận chuyển', severity: 'warning' };
    case 'SHOP_WAREHOUSE_MISSING':
      return { label: 'Chưa cấu hình kho lấy hàng', severity: 'warning' };
    case 'PRICE_CHANGED':
      return { label: 'Giá đã thay đổi', severity: 'warning' };
    default:
      return null;
  }
};

export const mapMobilePreviewWarningsByItemId = (warnings) => {
  const byItemId = new Map();
  if (!Array.isArray(warnings) || warnings.length === 0) return byItemId;
  for (const warning of warnings) {
    if (!warning || typeof warning !== 'object') continue;
    const rawId = String(warning.item_id || warning.itemId || '').trim();
    if (!rawId || !SAFE_ITEM_TOKEN_REGEX.test(rawId)) continue;
    const code = String(warning.type || warning.code || '').trim().toUpperCase();
    const badge = resolveMobileItemWarningBadge(code, warning);
    if (!badge) continue;
    if (!byItemId.has(rawId)) byItemId.set(rawId, []);
    const list = byItemId.get(rawId);
    if (!list.some((entry) => entry.code === code)) {
      list.push({ code, label: badge.label, severity: badge.severity });
    }
  }
  return byItemId;
};

export const resolveMobileCheckoutPreviewState = ({
  preview = null,
  isPreviewing = false,
  isPreviewError = false,
  isQuoteExpired = false,
  mockMode = false,
  voucherEval = null,
} = {}) => {
  const warnings = Array.isArray(preview?.warnings) ? preview.warnings : [];
  const hasBlockingPreviewWarnings = warnings.some((w) => isBlockingCheckoutWarning(w));
  const isBlocked = preview?.blocked === true;
  const hasValidQuote =
    Boolean(mockMode) ||
    (Boolean(preview?.quoteToken) && !isQuoteExpired && !isBlocked);
  const hasValidPreview =
    Boolean(mockMode) ||
    (Boolean(preview) &&
      !isPreviewing &&
      !isPreviewError &&
      !isBlocked &&
      !hasBlockingPreviewWarnings &&
      hasValidQuote);

  const safeVoucher = voucherEval || {
    subtotal: 0,
    shippingFee: 0,
    shopDiscount: 0,
    platformDiscount: 0,
    freeshipDiscount: 0,
    voucherDiscount: 0,
    totalSavings: 0,
    grandTotal: 0,
  };

  const displayTotals = hasValidPreview && preview
    ? preview
    : mockMode
      ? preview || {
          subtotal: safeVoucher.subtotal,
          shippingFee: safeVoucher.shippingFee,
          grossShippingFee: safeVoucher.shippingFee,
          netShippingFee: Math.max(0, safeVoucher.shippingFee - safeVoucher.freeshipDiscount),
          shopDiscount: safeVoucher.shopDiscount,
          platformDiscount: safeVoucher.platformDiscount,
          freeshipDiscount: safeVoucher.freeshipDiscount,
          goodsDiscount: safeVoucher.voucherDiscount,
          voucherDiscount: safeVoucher.voucherDiscount,
          discount: safeVoucher.totalSavings,
          tax: 0,
          totalSavings: safeVoucher.totalSavings,
          grandTotal: safeVoucher.grandTotal,
          warnings: [],
        }
      : {
          subtotal: safeVoucher.subtotal,
          shippingFee: null,
          grossShippingFee: null,
          netShippingFee: null,
          shopDiscount: null,
          platformDiscount: null,
          freeshipDiscount: null,
          goodsDiscount: null,
          voucherDiscount: null,
          discount: null,
          tax: 0,
          totalSavings: 0,
          grandTotal: null,
          warnings,
        };

  return {
    hasBlockingPreviewWarnings,
    hasValidQuote,
    hasValidPreview,
    isBlocked,
    displayTotals,
  };
};

/**
 * Chuẩn hóa thông báo lỗi nghiệp vụ từ POST /api/v1/checkout (checkout.md §3.3)
 */
export const formatCheckoutSubmitError = (err, fallback = 'Không thể đặt hàng lúc này. Vui lòng kiểm tra thông tin và thử lại.') => {
  const code = String(
    err?.response?.data?.error?.code || err?.response?.data?.code || ''
  )
    .trim()
    .toUpperCase();

  switch (code) {
    case 'CHECKOUT_IN_PROGRESS':
      return 'Yêu cầu đặt hàng trước đang được xử lý. Vui lòng đợi giây lát rồi thử lại.';
    case 'CHECKOUT_VOUCHER_SLOT_CONFLICT':
    case 'ORDER_VOUCHER_SLOT_CONFLICT':
      return 'Xung đột mã giảm giá: chỉ được dùng tối đa 1 Voucher Sàn, 1 mã Freeship và 1 Voucher mỗi Shop.';
    case 'CHECKOUT_VOUCHER_INVALID':
    case 'ORDER_VOUCHER_INVALID':
      return 'Mã giảm giá không hợp lệ hoặc đã hết hạn sử dụng. Vui lòng chọn lại mã khác.';
    case 'CHECKOUT_STOCK_UNAVAILABLE':
    case 'INVENTORY_STOCK_INSUFFICIENT':
      return 'Một hoặc nhiều sản phẩm không đủ tồn kho khả dụng. Vui lòng quay lại giỏ hàng cập nhật số lượng.';
    case 'INVENTORY_SKU_DISABLED':
    case 'INVENTORY_SKU_NOT_FOUND':
      return 'Phân loại sản phẩm hiện đã ngừng kinh doanh. Vui lòng bỏ chọn sản phẩm này trong giỏ hàng.';
    case 'CHECKOUT_PARCEL_DATA_MISSING':
    case 'PARCEL_DATA_MISSING':
      return 'Sản phẩm chưa có thông tin khối lượng hoặc kích thước đóng gói để tính phí vận chuyển. Vui lòng bỏ chọn sản phẩm này hoặc liên hệ cửa hàng.';
    case 'CHECKOUT_QUOTE_EXPIRED':
      return 'Báo giá vận chuyển đã hết hạn. Hệ thống sẽ cập nhật lại báo giá mới để bạn xác nhận.';
    default: {
      const verifiedEntry = code ? lookupBusinessError(code) : null;
      if (verifiedEntry?.message) {
        return verifiedEntry.message;
      }
      if (err?.response?.status === 409) {
        return 'Giá sản phẩm hoặc tồn kho vừa thay đổi. Vui lòng kiểm tra lại đơn hàng trước khi đặt.';
      }
      return fallback;
    }
  }
};

/**
 * Chuẩn hóa Voucher DTO từ BE (checkout-docs/docs/api/voucher.md §3.2) & mock fixture.
 * BE fields: voucher_id, code, scope (PLATFORM|SHOP|FREESHIP), shop_id,
 *            discount_type (FIXED|PERCENT|FREESHIP), value, max_discount, min_order,
 *            expires_at, eligible, ineligible_reason, discount_amount.
 */
export const normalizeVoucher = (raw = {}) => {
  const id = String(raw.voucher_id || raw.id || raw.code || '').trim();
  const code = String(raw.code || id).trim();

  const rawScope = String(raw.scope || '').trim().toUpperCase();
  const rawKind = String(raw.kind || '').trim().toUpperCase();
  const rawType = String(raw.type || '').trim().toUpperCase();
  const rawDiscountType = String(raw.discount_type || raw.discountType || '').trim().toUpperCase();
  const rawProvider = String(raw.provider || '').trim().toUpperCase();
  const rawShopId = raw.shop_id ?? raw.shopId;

  let scope = 'PLATFORM';
  if (
    rawScope === 'FREESHIP' ||
    rawKind === 'FREESHIP' ||
    rawType === 'SHIPPING' ||
    rawDiscountType === 'FREESHIP'
  ) {
    scope = 'FREESHIP';
  } else if (rawScope === 'SHOP' || rawProvider === 'SHOP' || Boolean(rawShopId)) {
    scope = 'SHOP';
  }

  let discountType = 'FIXED';
  if (
    rawDiscountType === 'PERCENT' ||
    rawDiscountType === 'PERCENTAGE' ||
    (raw.discount_percent !== undefined && raw.discount_percent !== null)
  ) {
    discountType = 'PERCENT';
  } else if (scope === 'FREESHIP' || rawDiscountType === 'FREESHIP') {
    discountType = 'FREESHIP';
  }

  const value = Math.max(
    0,
    toFiniteNumber(
      raw.value ?? raw.discount_value ?? raw.discount_percent ?? raw.discount_amount,
      0
    )
  );
  const rawMax = raw.max_discount ?? raw.max_discount_amount ?? raw.maxDiscount;
  const maxDiscount =
    rawMax !== undefined && rawMax !== null && toFiniteNumber(rawMax, 0) > 0
      ? toFiniteNumber(rawMax, 0)
      : null;
  const minOrder = Math.max(
    0,
    toFiniteNumber(raw.min_order ?? raw.min_order_value ?? raw.minOrderValue ?? raw.minOrder, 0)
  );
  const shopId = rawShopId ? String(rawShopId) : null;
  const shopName = raw.shop_name || raw.shopName || '';
  const startsAt = raw.starts_at || raw.valid_from || raw.startsAt || null;
  const expiresAt = raw.expires_at || raw.valid_until || raw.expiresAt || null;

  let title = raw.title ? String(raw.title).trim() : '';
  if (!title) {
    if (scope === 'FREESHIP') {
      if (discountType === 'PERCENT' && value > 0) {
        title =
          maxDiscount !== null
            ? `Giảm ${value}% phí vận chuyển tối đa ${formatVndSimple(maxDiscount)}`
            : `Giảm ${value}% phí vận chuyển`;
      } else {
        const cap = maxDiscount ?? value;
        title = cap > 0 ? `Miễn phí vận chuyển tối đa ${formatVndSimple(cap)}` : 'Miễn phí vận chuyển';
      }
    } else if (discountType === 'PERCENT') {
      title =
        maxDiscount !== null
          ? `Giảm ${value}% tối đa ${formatVndSimple(maxDiscount)}`
          : `Giảm ${value}% đơn hàng`;
    } else {
      title = `Giảm ${formatVndSimple(value)}`;
    }
  }

  const scopeLabel =
    scope === 'FREESHIP'
      ? 'Mã vận chuyển'
      : scope === 'SHOP'
        ? shopName || 'Voucher Shop'
        : 'Voucher Taca Sàn';

  const subtitle =
    raw.subtitle ||
    raw.description ||
    (minOrder > 0 ? `Đơn từ ${formatVndSimple(minOrder)} · ${scopeLabel}` : scopeLabel);

  const serverEligible =
    typeof raw.eligible === 'boolean'
      ? raw.eligible
      : typeof raw.serverEligible === 'boolean'
        ? raw.serverEligible
        : null;
  const rawIneligibleReason = raw.ineligible_reason ?? raw.serverIneligibleReason;
  const rawServerDiscount =
    raw.discount_amount !== undefined && raw.discount_amount !== null
      ? raw.discount_amount
      : raw.serverDiscountAmount;

  return {
    id,
    voucherId: id,
    code,
    scope,
    kind: scope === 'FREESHIP' ? 'FREESHIP' : 'DISCOUNT',
    slotKey: scope === 'SHOP' ? `SHOP:${shopId || 'DEFAULT'}` : scope,
    shopId,
    shopName,
    discountType,
    value,
    maxDiscount,
    minOrder,
    startsAt,
    expiresAt,
    title,
    subtitle,
    serverEligible,
    serverIneligibleReason: rawIneligibleReason
      ? String(rawIneligibleReason).trim().toUpperCase()
      : null,
    serverDiscountAmount:
      rawServerDiscount !== undefined && rawServerDiscount !== null
        ? Math.max(0, toFiniteNumber(rawServerDiscount, 0))
        : null,
  };
};

/**
 * Luật cộng dồn Voucher 3-slot theo BE (checkout.md §3.3 & voucher.md §3.2):
 * - Tối đa 1 FREESHIP
 * - Tối đa 1 PLATFORM (Voucher Taca Sàn)
 * - Tối đa 1 SHOP cho MỖI shop_id trong đơn hàng
 */
export const evaluateVoucherSelection = (
  vouchers = [],
  subtotal = 0,
  shippingFee = 0,
  selectedVoucherIds = [],
  { shopSubtotals = null } = {}
) => {
  const safeSubtotal = Math.max(0, toFiniteNumber(subtotal, 0));
  const safeShipping = Math.max(0, toFiniteNumber(shippingFee, 0));
  const selectedSet = new Set((selectedVoucherIds || []).map(String));

  const evaluated = vouchers.map((raw) => {
    const v = normalizeVoucher(raw);
    const nowMs = Date.now();
    const notStarted = Boolean(v.startsAt && new Date(v.startsAt).getTime() > nowMs);
    const expired = Boolean(v.expiresAt && new Date(v.expiresAt).getTime() < nowMs);
    const shopMatchSubtotal =
      v.scope === 'SHOP' && shopSubtotals && v.shopId
        ? toFiniteNumber(shopSubtotals[v.shopId], -1)
        : safeSubtotal;

    let eligible = true;
    let ineligibleReason = '';

    if (v.serverEligible === false) {
      eligible = false;
      ineligibleReason =
        VOUCHER_INELIGIBLE_LABELS[v.serverIneligibleReason] ||
        'Mã giảm giá không đủ điều kiện áp dụng';
    } else if (notStarted) {
      eligible = false;
      ineligibleReason = VOUCHER_INELIGIBLE_LABELS.NOT_STARTED;
    } else if (expired) {
      eligible = false;
      ineligibleReason = VOUCHER_INELIGIBLE_LABELS.EXPIRED;
    } else if (v.scope === 'SHOP' && shopSubtotals && v.shopId && shopMatchSubtotal < 0) {
      eligible = false;
      ineligibleReason = VOUCHER_INELIGIBLE_LABELS.SCOPE_MISMATCH;
    } else {
      const targetSubtotal = v.scope === 'SHOP' && shopSubtotals && v.shopId ? shopMatchSubtotal : safeSubtotal;
      if (targetSubtotal < v.minOrder) {
        eligible = false;
        const missing = formatVndSimple(v.minOrder - targetSubtotal);
        ineligibleReason = `Mua thêm ${missing} để dùng mã này`;
      }
    }

    let estimatedDiscount = 0;
    if (eligible) {
      if (v.serverDiscountAmount !== null && v.serverEligible === true) {
        estimatedDiscount =
          v.scope === 'FREESHIP'
            ? Math.min(safeShipping, v.serverDiscountAmount)
            : Math.min(safeSubtotal, v.serverDiscountAmount);
      } else if (v.scope === 'FREESHIP') {
        if (v.discountType === 'PERCENT') {
          const rawShip = Math.round((safeShipping * v.value) / 100);
          const capped = v.maxDiscount !== null ? Math.min(rawShip, v.maxDiscount) : rawShip;
          estimatedDiscount = Math.min(safeShipping, Math.max(0, capped));
        } else {
          const cap = v.maxDiscount ?? (v.value > 0 ? v.value : safeShipping);
          estimatedDiscount = Math.min(safeShipping, Math.max(0, cap));
        }
      } else {
        const base =
          v.scope === 'SHOP' && shopSubtotals && v.shopId && shopMatchSubtotal >= 0
            ? shopMatchSubtotal
            : safeSubtotal;
        if (v.discountType === 'PERCENT') {
          const rawAmount = Math.round((base * v.value) / 100);
          estimatedDiscount = Math.min(
            base,
            v.maxDiscount !== null ? Math.min(rawAmount, v.maxDiscount) : rawAmount
          );
        } else {
          estimatedDiscount = Math.min(base, v.value);
        }
      }
    }

    return {
      ...v,
      eligible,
      ineligibleReason,
      selected: eligible && selectedSet.has(v.id),
      estimatedDiscount,
    };
  });

  // Giữ tối đa 1 FREESHIP + 1 PLATFORM + 1 SHOP cho mỗi shop_id
  let activeFreeship = null;
  let activePlatform = null;
  const activeShopMap = new Map();

  const normalizedEvaluated = evaluated.map((v) => {
    if (!v.selected) return v;
    if (v.scope === 'FREESHIP') {
      if (!activeFreeship) {
        activeFreeship = v;
        return v;
      }
      return { ...v, selected: false };
    }
    if (v.scope === 'PLATFORM') {
      if (!activePlatform) {
        activePlatform = v;
        return v;
      }
      return { ...v, selected: false };
    }
    const shopSlot = v.slotKey;
    if (!activeShopMap.has(shopSlot)) {
      activeShopMap.set(shopSlot, v);
      return v;
    }
    return { ...v, selected: false };
  });

  // Tính ước tính đúng thứ tự backend: shop -> platform (trên phần sau shop) -> freeship
  const activeShopVouchers = Array.from(activeShopMap.values());
  const freeshipDiscount = activeFreeship ? activeFreeship.estimatedDiscount : 0;
  const shopDiscount = activeShopVouchers.reduce((sum, v) => sum + v.estimatedDiscount, 0);
  const platformBase = Math.max(0, safeSubtotal - shopDiscount);
  let platformDiscount = 0;
  if (activePlatform) {
    if (activePlatform.serverDiscountAmount !== null && activePlatform.serverEligible === true) {
      platformDiscount = Math.min(platformBase, activePlatform.serverDiscountAmount);
    } else if (activePlatform.discountType === 'PERCENT') {
      const rawPlatform = Math.round((platformBase * activePlatform.value) / 100);
      platformDiscount = Math.min(
        platformBase,
        activePlatform.maxDiscount !== null
          ? Math.min(rawPlatform, activePlatform.maxDiscount)
          : rawPlatform
      );
    } else {
      platformDiscount = Math.min(platformBase, activePlatform.value);
    }
  }
  const voucherDiscount = Math.min(safeSubtotal, shopDiscount + platformDiscount);
  const totalSavings = freeshipDiscount + voucherDiscount;
  const grandTotal = Math.max(0, safeSubtotal + safeShipping - totalSavings);

  const appliedVoucherIds = [
    activeFreeship?.id,
    activePlatform?.id,
    ...activeShopVouchers.map((v) => v.id),
  ].filter(Boolean);

  return {
    vouchers: normalizedEvaluated,
    activeFreeship,
    activePlatform,
    activeShopVouchers,
    activeDiscount: activePlatform || activeShopVouchers[0] || null,
    appliedVoucherIds,
    subtotal: safeSubtotal,
    shippingFee: safeShipping,
    freeshipDiscount,
    shopDiscount,
    platformDiscount,
    voucherDiscount,
    totalSavings,
    grandTotal,
  };
};

/**
 * Chuẩn hóa Order item (hỗ trợ cả live items[] lẫn mock order_items[])
 */
export const normalizeOrderItem = (raw = {}) => {
  const unitPrice = toFiniteNumber(
    raw.unit_price_snapshot ?? raw.unit_price ?? raw.unitPrice ?? raw.price,
    0
  );
  const quantity = Math.max(1, Math.trunc(toFiniteNumber(raw.quantity, 1)));
  const lineTotal = toFiniteNumber(raw.line_total ?? raw.lineTotal, unitPrice * quantity);

  return {
    id: String(raw.order_item_id || raw.id || raw.sku_id || raw.product_id || ''),
    productId: String(raw.product_id || raw.productId || ''),
    skuId: String(raw.sku_id || raw.skuId || raw.sku || ''),
    name: raw.title_snapshot || raw.product_name || raw.name || 'Sản phẩm Taca',
    variant: raw.variant_label_snapshot || raw.variant_name || raw.variant || raw.sku_label_snapshot || '',
    unitPrice,
    quantity,
    lineTotal,
    image: raw.product_image || raw.image_url || raw.image || '',
  };
};

const UUID_ORDER_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Chỉ trả về mã đơn dễ đọc cho người dùng (loại bỏ chuỗi UUID kỹ thuật 36 ký tự).
 */
export const formatHumanOrderNumber = (value) => {
  const clean = String(value || '').trim();
  if (!clean || UUID_ORDER_RE.test(clean)) return '';
  return clean;
};

/**
 * Chuẩn hóa Order từ GET /orders và GET /orders/{orderId} (order-docs/docs/api/order.md §3.1)
 */
export const normalizeOrder = (raw = {}) => {
  const id = String(raw.order_id || raw.id || '');
  const orderNumber = formatHumanOrderNumber(raw.order_number || raw.orderNumber || '');
  const rawItems = Array.isArray(raw.items)
    ? raw.items
    : Array.isArray(raw.order_items)
      ? raw.order_items
      : [];
  const items = rawItems.map(normalizeOrderItem);

  const rawAddress = raw.address_snapshot || raw.shipping_address || raw.address || null;
  const rawPhone = rawAddress?.phone_masked || rawAddress?.phone || '';
  const phoneDisplay = rawPhone
    ? String(rawPhone).includes('*')
      ? String(rawPhone)
      : formatPhoneDisplay(rawPhone)
    : '';
  const composedAddress = rawAddress
    ? [
        rawAddress.line1 || rawAddress.address,
        rawAddress.line2,
        rawAddress.ward || rawAddress.ward_name,
        rawAddress.district || rawAddress.district_name,
        rawAddress.province || rawAddress.province_name,
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  const address = {
    recipientName: String(
      rawAddress?.recipient_name || rawAddress?.recipient || rawAddress?.name || ''
    ).trim(),
    phoneDisplay,
    fullAddress: String(rawAddress?.detail_address || composedAddress || '').trim(),
  };

  const paymentObj = raw.payment && typeof raw.payment === 'object' ? raw.payment : {};
  const rawMethod = String(paymentObj.method || raw.payment_method || 'COD')
    .trim()
    .toUpperCase();
  const payment = {
    method: rawMethod === 'VNPAY QR' || rawMethod === 'VNPAY_QR' ? 'VNPAY' : rawMethod,
    status: String(paymentObj.status || raw.payment_status || '').trim().toUpperCase(),
    paymentId: paymentObj.payment_id || raw.payment_id || null,
    paidAt: paymentObj.paid_at || raw.paid_at || null,
    amount: parseOptionalFiniteNumber(
      paymentObj.amount ?? paymentObj.total_amount ?? raw.payment_amount
    ),
  };

  const rawShipment = raw.shipment && typeof raw.shipment === 'object' ? raw.shipment : null;
  const shipment = rawShipment
    ? {
        shipmentId: String(rawShipment.shipment_id || rawShipment.id || ''),
        status: String(rawShipment.status || '').trim().toUpperCase(),
        carrier: rawShipment.carrier || '',
        trackingCode: rawShipment.tracking_code || rawShipment.trackingCode || '',
        deliveredAt: rawShipment.delivered_at || rawShipment.deliveredAt || null,
      }
    : null;

  const amountsObj = raw.amounts && typeof raw.amounts === 'object' ? raw.amounts : {};
  const parsedSubtotal = parseOptionalFiniteNumber(
    amountsObj.subtotal ?? raw.subtotal ?? (items.length > 0 ? items.reduce((s, i) => s + i.lineTotal, 0) : null)
  );
  const parsedGrossShipping = parseOptionalFiniteNumber(
    amountsObj.gross_shipping_fee ??
      amountsObj.shipping_fee ??
      amountsObj.shippingFee ??
      raw.gross_shipping_fee ??
      raw.shipping_fee ??
      raw.shippingFee
  );
  const parsedNetShipping = parseOptionalFiniteNumber(
    amountsObj.net_shipping_fee ??
      amountsObj.netShippingFee ??
      raw.net_shipping_fee ??
      raw.netShippingFee
  );
  const hasSubtotal = parsedSubtotal !== null;
  const hasShippingFee = parsedGrossShipping !== null || parsedNetShipping !== null;
  const subtotal = parsedSubtotal ?? 0;
  const freeshipDiscount = toFiniteNumber(
    amountsObj.freeship_discount ?? amountsObj.freeshipDiscount ?? raw.freeship_discount,
    0
  );
  const shippingFee = parsedGrossShipping ?? parsedNetShipping ?? 0;
  const netShippingFee =
    parsedNetShipping !== null
      ? parsedNetShipping
      : hasShippingFee
        ? Math.max(0, shippingFee - freeshipDiscount)
        : 0;
  const shopDiscount = toFiniteNumber(
    amountsObj.shop_discount ?? amountsObj.shopDiscount,
    0
  );
  const platformDiscount = toFiniteNumber(
    amountsObj.platform_discount ?? amountsObj.platformDiscount,
    0
  );
  const parsedGoodsDiscount = parseOptionalFiniteNumber(
    amountsObj.goods_discount ?? amountsObj.goodsDiscount ?? raw.goods_discount
  );
  const parsedTotalDiscount = parseOptionalFiniteNumber(
    amountsObj.total_discount ?? amountsObj.totalDiscount ?? raw.total_discount
  );
  const discount = toFiniteNumber(
    amountsObj.discount ?? raw.discount ?? raw.discount_amount,
    parsedGoodsDiscount ?? shopDiscount + platformDiscount
  );
  // Khớp Web PR #172 orderAdapter.js: tránh trừ trùng freeshipDiscount khi discount đã gộp cả freeship
  const goodsDiscount =
    parsedGoodsDiscount !== null
      ? parsedGoodsDiscount
      : freeshipDiscount > 0 &&
          discount >= freeshipDiscount &&
          discount === shopDiscount + platformDiscount + freeshipDiscount
        ? shopDiscount + platformDiscount
        : freeshipDiscount > 0 &&
            shopDiscount === 0 &&
            platformDiscount === 0 &&
            discount >= freeshipDiscount
          ? Math.max(0, discount - freeshipDiscount)
          : discount;
  const totalDiscount =
    parsedTotalDiscount !== null ? parsedTotalDiscount : goodsDiscount + freeshipDiscount;
  // Theo order.md §3.1: `tax` là VAT đã bao gồm trong `subtotal`, TUYỆT ĐỐI không cộng thêm vào `grand_total`
  const tax = Math.max(0, toFiniteNumber(amountsObj.tax ?? raw.tax, 0));
  const fallbackGrandTotal = hasSubtotal
    ? Math.max(0, subtotal + shippingFee - freeshipDiscount - goodsDiscount)
    : 0;
  const grandTotal = toFiniteNumber(
    amountsObj.grand_total ?? raw.grand_total ?? raw.total_amount,
    fallbackGrandTotal
  );

  const appliedVouchers = Array.isArray(raw.applied_vouchers)
    ? raw.applied_vouchers.map((av) => ({
        voucherId: String(av.voucher_id || av.id || ''),
        scope: String(av.scope || '').toUpperCase(),
        code: String(av.code || ''),
        discountAmount: toFiniteNumber(av.discount_amount, 0),
      }))
    : [];

  const status = String(raw.status || 'CONFIRMED').trim().toUpperCase();
  const rawShopName = raw.shop?.shop_name || raw.shop?.name || raw.shop_name || '';
  const hasShopName = Boolean(rawShopName);
  const isSummaryOnly =
    !Array.isArray(raw.items) &&
    !Array.isArray(raw.order_items) &&
    !raw.address_snapshot &&
    !raw.amounts;

  return {
    id,
    orderNumber,
    checkoutGroupId: String(raw.checkout_group_id || raw.checkoutGroupId || ''),
    status,
    version:
      raw.version === undefined || raw.version === null
        ? 1
        : Math.max(0, Math.trunc(toFiniteNumber(raw.version, 0))),
    hasShopName,
    isSummaryOnly,
    shopId: String(raw.shop?.shop_id || raw.shop_id || ''),
    shopName: rawShopName || 'Gian hàng Taca',
    shopOwnerUserId: String(
      raw.shop?.owner_user_id ||
        raw.shop?.ownerUserId ||
        raw.shop?.seller_user_id ||
        raw.shop?.sellerUserId ||
        raw.owner_user_id ||
        raw.seller_user_id ||
        ''
    ),
    items,
    address,
    payment,
    shipment,
    deliveredAt: raw.delivered_at || raw.deliveredAt || null,
    amounts: {
      subtotal,
      hasSubtotal,
      shippingFee,
      grossShippingFee: shippingFee,
      hasShippingFee,
      netShippingFee,
      freeshipDiscount,
      shopDiscount,
      platformDiscount,
      goodsDiscount,
      totalDiscount,
      discount,
      tax,
      grandTotal,
    },
    appliedVouchers,
    createdAt: raw.placed_at || raw.created_at || raw.createdAt || '',
    expiresAt: raw.reservation_expires_at || raw.expires_at || null,
  };
};

/**
 * Kiểm tra điều kiện hiển thị nút "Đã nhận được hàng" (order-service PR #15):
 * Order đang SHIPPED và hãng vận chuyển đã báo DELIVERED (shipment.status === 'DELIVERED' hoặc shipment.deliveredAt).
 */
export const canBuyerConfirmDelivery = (order, shipmentDetail = null) => {
  if (!order || String(order.status || '').toUpperCase() !== 'SHIPPED') return false;
  const orderShipStatus = String(order.shipment?.status || '').toUpperCase();
  const detailShipStatus = String(shipmentDetail?.status || '').toUpperCase();
  return (
    orderShipStatus === 'DELIVERED' ||
    detailShipStatus === 'DELIVERED' ||
    Boolean(order.shipment?.deliveredAt)
  );
};

export const hasValidReorderItems = (items = []) =>
  Array.isArray(items) &&
  items.length > 0 &&
  items.every((item) => Boolean(item?.productId && item?.skuId));

export const normalizeOrderStatusTimeline = (raw = {}) => {
  const list = Array.isArray(raw.timeline) ? raw.timeline : [];
  return list
    .map((entry) => ({
      status: String(entry?.status || '').trim().toUpperCase(),
      label: getOrderStatusMeta(entry?.status).label,
      occurredAt: entry?.occurred_at || null,
      source: String(entry?.source || 'ORDER').trim().toUpperCase(),
    }))
    .sort((a, b) => {
      const ta = a.occurredAt ? new Date(a.occurredAt).getTime() : 0;
      const tb = b.occurredAt ? new Date(b.occurredAt).getTime() : 0;
      return tb - ta;
    });
};

export const normalizeInvoice = (raw = {}) => {
  if (!raw || typeof raw !== 'object') return null;
  let taxBreakdown = raw.tax_breakdown;
  if (typeof taxBreakdown === 'string') {
    try {
      taxBreakdown = JSON.parse(taxBreakdown);
    } catch {
      taxBreakdown = null;
    }
  }
  return {
    invoiceId: String(raw.invoice_id || ''),
    orderId: String(raw.order_id || ''),
    status: String(raw.status || 'PENDING').trim().toUpperCase(),
    invoiceNumber: String(raw.invoice_number || ''),
    totalAmount: toFiniteNumber(raw.total_amount, 0),
    taxBreakdown,
    pdfUrl: raw.pdf_url || '',
    issuedAt: raw.issued_at || null,
  };
};

/**
 * Chuẩn hóa GET /api/v1/payments/{paymentId} theo đúng GetPaymentData.java (payment-wallet-service):
 * { payment_id, checkout_group_id, status, method, amount, currency,
 *   captured_amount, refunded_amount, expires_at, paid_at, orders: [{ order_id, shop_id, ... }] }
 */
export const normalizePaymentStatus = (raw = {}) => {
  const orders = Array.isArray(raw.orders) ? raw.orders : [];
  const primaryOrderId = raw.order_id || orders[0]?.order_id || '';
  return {
    paymentId: String(raw.payment_id || raw.id || ''),
    checkoutGroupId: String(raw.checkout_group_id || ''),
    orderId: String(primaryOrderId),
    orderNumber: String(
      raw.order_number || raw.orderNumber || orders[0]?.order_number || ''
    ),
    orders,
    method: String(raw.method || 'VNPAY').toUpperCase(),
    amount: toFiniteNumber(raw.amount, 0),
    currency: String(raw.currency || 'VND'),
    capturedAmount: toFiniteNumber(raw.captured_amount, 0),
    refundedAmount: toFiniteNumber(raw.refunded_amount, 0),
    status: String(raw.status || 'PENDING').toUpperCase(),
    paymentUrl: raw.payment_url || raw.checkout_url || '',
    qrPayload: raw.qr_payload || '',
    expiresAt: raw.expires_at || null,
    paidAt: raw.paid_at || null,
    bankCode: raw.bank_code || raw.bankCode || '',
    providerRefMasked: raw.provider_ref_masked || raw.transactionNo || '',
  };
};

/**
 * Chuẩn hóa GET /api/v1/orders/{orderId}/shipment theo ShipmentController.java (shipment-service).
 * BE trả `timeline[]` theo `findByShipmentIdOrderByOccurredAtAsc` (cũ nhất -> mới nhất).
 * Luôn sắp xếp giảm dần theo `occurred_at` (mới nhất lên đầu) để UI highlight chính xác bước mới nhất.
 */
export const normalizeShipment = (raw = null) => {
  if (!raw || typeof raw !== 'object') return null;
  const sortedTimeline = sortShipmentTimelineDesc(raw.timeline);
  return {
    ...raw,
    shipment_id: String(raw.shipment_id || ''),
    order_id: String(raw.order_id || ''),
    carrier: raw.carrier || '',
    tracking_code: raw.tracking_code || '',
    status: String(raw.status || '').toUpperCase(),
    estimated_delivery: raw.estimated_delivery || null,
    timeline: sortedTimeline,
  };
};

/**
 * Strict CreateReviewDto cho POST /api/v1/products/{productId}/reviews
 * (rating-comment-service forbidNonWhitelisted: order_id, sku_id, rating, comment?, media_ids?)
 */
export const buildCreateReviewBody = ({
  orderId,
  skuId,
  rating,
  comment,
  mediaIds,
} = {}) => {
  const cleanOrderId = String(orderId || '').trim();
  const cleanSkuId = String(skuId || '').trim();
  if (!cleanOrderId || !cleanSkuId) {
    throw new Error('Thiếu mã đơn hàng (order_id) hoặc mã phân loại (sku_id).');
  }

  const body = {
    order_id: cleanOrderId,
    sku_id: cleanSkuId,
    rating: Math.min(5, Math.max(1, Math.round(toFiniteNumber(rating, 5)))),
  };

  const trimmedComment = typeof comment === 'string' ? comment.trim() : '';
  if (trimmedComment) {
    body.comment = trimmedComment.slice(0, REVIEW_COMMENT_MAX_LENGTH);
  }

  if (Array.isArray(mediaIds) && mediaIds.length > 0) {
    body.media_ids = mediaIds.slice(0, 6).map(String);
  }

  return body;
};
