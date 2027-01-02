/**
 * Chuẩn hóa thông tin ShipmentStatus, Carrier và Error theo đúng Backend shipment-service
 * (ShipmentStatus.java, Carrier.java, GlobalExceptionHandler.java).
 */

import { getSafeErrorMessage, isCancellation } from './error-normalizer';
import { lookupBusinessError } from './error-registry';
import { parseOptionalFiniteNumber } from './format';

export const SHIPMENT_STATUS_META = {
  NOT_CREATED: {
    label: 'Chưa tạo vận đơn',
    badgeClass: 'text-slate-600 bg-slate-100 border-slate-200',
    dotClass: 'bg-slate-400',
    mobileBadgeVariant: 'neutral',
  },
  PENDING_RECONCILIATION: {
    label: 'Đang đối soát vận đơn',
    badgeClass: 'text-amber-700 bg-amber-50 border-amber-200',
    dotClass: 'bg-amber-500',
    mobileBadgeVariant: 'warning',
  },
  CREATED: {
    label: 'Đã tạo vận đơn',
    badgeClass: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    dotClass: 'bg-indigo-600',
    mobileBadgeVariant: 'info',
  },
  PICKED_UP: {
    label: 'Đã lấy hàng',
    badgeClass: 'text-blue-700 bg-blue-50 border-blue-200',
    dotClass: 'bg-blue-600',
    mobileBadgeVariant: 'info',
  },
  IN_TRANSIT: {
    label: 'Đang trung chuyển',
    badgeClass: 'text-sky-700 bg-sky-50 border-sky-200',
    dotClass: 'bg-sky-600',
    mobileBadgeVariant: 'buyer',
  },
  DELIVERED: {
    label: 'Giao thành công',
    badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    dotClass: 'bg-emerald-600',
    mobileBadgeVariant: 'success',
  },
  FAILED: {
    label: 'Giao thất bại',
    badgeClass: 'text-rose-700 bg-rose-50 border-rose-200',
    dotClass: 'bg-rose-600',
    mobileBadgeVariant: 'danger',
  },
  CANCELLED: {
    label: 'Đã hủy vận đơn',
    badgeClass: 'text-slate-600 bg-slate-100 border-slate-200',
    dotClass: 'bg-slate-400',
    mobileBadgeVariant: 'neutral',
  },
};

export const getShipmentStatusInfo = (status) => {
  const key = String(status || '').toUpperCase();
  return (
    SHIPMENT_STATUS_META[key] || {
      label: status || 'Không xác định',
      badgeClass: 'text-slate-600 bg-slate-100 border-slate-200',
      dotClass: 'bg-slate-400',
      mobileBadgeVariant: 'neutral',
    }
  );
};

export const CARRIER_LABELS = {
  GHN: 'Giao Hàng Nhanh (GHN)',
  SPX: 'Shopee Express (SPX)',
  'J&T': 'J&T Express',
  J_AND_T: 'J&T Express',
  J_AND_T_EXPRESS: 'J&T Express',
  MOCK: 'Đơn vị vận chuyển nội bộ (MOCK)',
};

export const getCarrierDisplayName = (carrier) => {
  if (!carrier) return 'Đơn vị vận chuyển';
  const key = String(carrier).trim().toUpperCase();
  return CARRIER_LABELS[key] || carrier;
};

export const CARRIER_UNAVAILABLE_REASON_LABELS = {
  ADAPTER_NOT_CONFIGURED: 'Hãng vận chuyển chưa được kích hoạt trên hệ thống',
  CARRIER_UNAVAILABLE: 'Hãng vận chuyển đang tạm ngưng phục vụ',
  QUOTE_FAILED: 'Không lấy được báo giá từ hãng vận chuyển',
  REGION_NOT_COVERED: 'Chưa phủ sóng tuyến giao hàng này',
};

export const getCarrierUnavailableReasonLabel = (reason) => {
  if (!reason) return 'Tạm không khả dụng';
  const key = String(reason).trim().toUpperCase();
  return CARRIER_UNAVAILABLE_REASON_LABELS[key] || 'Tạm không khả dụng';
};

/**
 * Sắp xếp lịch sử vận đơn giảm dần theo `occurred_at` (mốc mới nhất lên đầu).
 * BE `ShipmentController` trả `findByShipmentIdOrderByOccurredAtAsc` (ASC).
 * Không làm biến đổi mảng gốc; giữ thứ tự đảo ngược ổn định nếu cùng mốc thời gian.
 */
export const sortShipmentTimelineDesc = (timeline) => {
  if (!Array.isArray(timeline) || timeline.length === 0) return [];
  return timeline
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => {
      const timeA = a.entry?.occurred_at ? new Date(a.entry.occurred_at).getTime() : 0;
      const timeB = b.entry?.occurred_at ? new Date(b.entry.occurred_at).getTime() : 0;
      const safeA = Number.isFinite(timeA) ? timeA : 0;
      const safeB = Number.isFinite(timeB) ? timeB : 0;
      if (safeB !== safeA) return safeB - safeA;
      return b.idx - a.idx;
    })
    .map((item) => item.entry);
};

/**
 * Định dạng ngày `YYYY-MM-DD` hoặc ISO-8601 sang `dd/MM/yyyy` (tránh lệch múi giờ với chuỗi ngày thuần).
 */
export const formatShipmentDateVi = (value) => {
  if (!value) return '';
  const raw = String(value).trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnlyMatch) {
    return `${dateOnlyMatch[3]}/${dateOnlyMatch[2]}/${dateOnlyMatch[1]}`;
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

export const formatEstimatedDeliveryRange = (estimatedDelivery) => {
  if (!estimatedDelivery || typeof estimatedDelivery !== 'object') return '';
  const minText = formatShipmentDateVi(estimatedDelivery.min_date);
  const maxText = formatShipmentDateVi(estimatedDelivery.max_date);
  if (minText && maxText) {
    return minText === maxText ? minText : `${minText} – ${maxText}`;
  }
  return minText || maxText || '';
};

const SHIPMENT_ERROR_CODES = [
  'SHIPMENT_INVALID_INPUT',
  'SHIPMENT_CURRENCY_MISMATCH',
  'SHIPMENT_CARRIER_UNAVAILABLE_FOR_ORDER',
  'SHIPMENT_PARCEL_DATA_MISSING',
  'SHIPMENT_WEBHOOK_INVALID',
  'SHIPMENT_UNAUTHENTICATED',
  'SHIPMENT_FORBIDDEN',
  'SHIPMENT_NOT_FOUND',
  'SHIPMENT_STATE_INVALID',
  'SHIPMENT_ALREADY_EXISTS',
  'SHIPMENT_TRACKING_CONFLICT',
  'SHIPMENT_IDEMPOTENCY_CONFLICT',
  'SHIPMENT_CARRIER_INVALID_QUOTE',
  'SHIPMENT_CARRIER_MISMATCH',
  'SHIPMENT_CARRIER_QUOTE_EXPIRED',
  'SHIPMENT_CARRIER_UNAVAILABLE',
  'SHIPMENT_CARRIER_TIMEOUT',
  'SHIPMENT_INTERNAL_ERROR',
];

export const SHIPMENT_ERROR_MESSAGES = Object.freeze(
  Object.fromEntries(
    SHIPMENT_ERROR_CODES.map((code) => [code, lookupBusinessError(code)?.message || ''])
  )
);

export const extractShipmentErrorMessage = (error) => {
  if (isCancellation(error)) {
    return '';
  }
  return getSafeErrorMessage(error, 'Không thể tải thông tin vận chuyển.');
};

/**
 * Chuẩn hóa các trường phí vận chuyển từ response BE shipment-service.
 * Giữ nguyên giá trị 0 và phân biệt rõ null/chưa có dữ liệu (không tự gán phí giả).
 */
export const resolveShipmentFeeInfo = (shipment) => {
  if (!shipment || typeof shipment !== 'object') {
    return {
      shippingFee: null,
      checkoutShippingFee: null,
      carrierQuotedFee: null,
      carrierQuoteDelta: null,
      carrierActualFee: null,
      currency: 'VND',
      hasAnyFee: false,
      hasQuoteDelta: false,
    };
  }
  const shippingFee = parseOptionalFiniteNumber(shipment.shipping_fee);
  const checkoutShippingFee = parseOptionalFiniteNumber(shipment.checkout_shipping_fee);
  const carrierQuotedFee = parseOptionalFiniteNumber(shipment.carrier_quoted_fee);
  const rawDelta = parseOptionalFiniteNumber(shipment.carrier_quote_delta);
  const carrierQuoteDelta =
    rawDelta !== null
      ? rawDelta
      : carrierQuotedFee !== null && checkoutShippingFee !== null
        ? carrierQuotedFee - checkoutShippingFee
        : null;
  const carrierActualFee = parseOptionalFiniteNumber(shipment.carrier_actual_fee);
  const currency =
    typeof shipment.currency === 'string' && shipment.currency.trim()
      ? shipment.currency.trim()
      : 'VND';

  return {
    shippingFee,
    checkoutShippingFee,
    carrierQuotedFee,
    carrierQuoteDelta,
    carrierActualFee,
    currency,
    hasAnyFee:
      shippingFee !== null ||
      checkoutShippingFee !== null ||
      carrierQuotedFee !== null ||
      carrierActualFee !== null,
    hasQuoteDelta: carrierQuoteDelta !== null,
  };
};

/**
 * Nhóm các sản phẩm trong Checkout theo shop / đơn hàng con.
 * Chỉ gắn phí vận chuyển/giảm giá/tổng đơn con khi BE preview trả trực tiếp trong `shops[]`;
 * tuyệt đối không tự chia tổng phí vận chuyển ở FE.
 */
export const groupCheckoutItemsBySubOrder = (items = [], previewShops = null) => {
  const safeItems = Array.isArray(items) ? items : [];
  const shopMap = new Map();

  const previewByShopId = new Map();
  if (Array.isArray(previewShops)) {
    for (const shop of previewShops) {
      if (!shop || typeof shop !== 'object') continue;
      const shopId = shop.shop_id ?? shop.shopId;
      if (shopId !== null && shopId !== undefined && String(shopId).trim()) {
        previewByShopId.set(String(shopId).trim(), shop);
      }
    }
  }

  for (const item of safeItems) {
    const rawShopId = item?.shop_id ?? item?.shopId ?? item?.shop?.shop_id ?? item?.shop?.id ?? '';
    const shopId = String(rawShopId || '').trim();
    const rawShopName =
      item?.shopName ||
      item?.shop_name ||
      item?.shop?.shop_name ||
      item?.shop?.name ||
      (shopId ? previewByShopId.get(shopId)?.shop_name : '') ||
      '';
    const key = shopId || (rawShopName ? `name:${rawShopName}` : 'default');

    if (!shopMap.has(key)) {
      const previewShop = shopId ? previewByShopId.get(shopId) || null : null;
      const grossShippingFee = parseOptionalFiniteNumber(
        previewShop?.gross_shipping_fee ?? previewShop?.shipping_fee ?? previewShop?.shippingFee
      );
      const freeshipDiscount = parseOptionalFiniteNumber(
        previewShop?.freeship_discount ?? previewShop?.freeshipDiscount
      );
      const explicitNetShipping = parseOptionalFiniteNumber(
        previewShop?.net_shipping_fee ?? previewShop?.netShippingFee
      );
      const netShippingFee =
        explicitNetShipping !== null
          ? explicitNetShipping
          : grossShippingFee !== null
            ? Math.max(0, grossShippingFee - (freeshipDiscount ?? 0))
            : null;
      shopMap.set(key, {
        key,
        shopId: shopId || null,
        shopName: rawShopName || previewShop?.shop_name || 'Gian hàng đối tác',
        items: [],
        itemsSubtotal: 0,
        shippingFee: grossShippingFee,
        grossShippingFee,
        netShippingFee,
        freeshipDiscount,
        shopDiscount: parseOptionalFiniteNumber(previewShop?.shop_discount ?? previewShop?.shopDiscount),
        platformDiscount: parseOptionalFiniteNumber(
          previewShop?.platform_discount ?? previewShop?.platformDiscount
        ),
        discount: parseOptionalFiniteNumber(previewShop?.discount ?? previewShop?.discount_amount),
        grandTotal: parseOptionalFiniteNumber(
          previewShop?.grand_total ?? previewShop?.shop_total ?? previewShop?.total
        ),
        subtotalFromServer: parseOptionalFiniteNumber(previewShop?.subtotal),
        carrier: previewShop?.carrier || previewShop?.shipping_method || null,
        estimate:
          previewShop?.estimate && typeof previewShop.estimate === 'object'
            ? previewShop.estimate
            : null,
        codEnabled: previewShop ? previewShop.cod_enabled : undefined,
      });
    }

    const group = shopMap.get(key);
    const unitPrice = parseOptionalFiniteNumber(item?.price) ?? 0;
    const rawQty = Number(item?.quantity ?? 0);
    const qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 0;
    group.items.push(item);
    group.itemsSubtotal += unitPrice * qty;
  }

  return Array.from(shopMap.values()).map((group) => ({
    ...group,
    subtotal: group.subtotalFromServer !== null ? group.subtotalFromServer : group.itemsSubtotal,
    hasServerShippingFee: group.shippingFee !== null,
  }));
};
