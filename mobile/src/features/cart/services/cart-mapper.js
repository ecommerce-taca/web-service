/**
 * Pure mappers & strict DTO builders cho Cart Service (cart-service)
 * Tách thuần JS (không phụ thuộc React Native) để chạy Node unit tests trực tiếp.
 *
 * Đối chiếu BE: ecommerce-taca/cart-service (CartController.java)
 * - GET    /api/v1/cart
 * - POST   /api/v1/cart/items          (Header: Idempotency-Key; strict { product_id, sku_id, quantity })
 * - PUT    /api/v1/cart/items/{itemId} (strict { quantity })
 * - DELETE /api/v1/cart/items/{itemId}
 */

import { getSafeErrorMessage } from '../../../../../shared/utils/error-normalizer';

const CART_ERROR_MESSAGES = Object.freeze({
  CART_INVALID_INPUT: 'Dữ liệu giỏ hàng không hợp lệ (số lượng từ 1 đến 999).',
  CART_UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  CART_FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này trên giỏ hàng.',
  CART_ITEM_NOT_FOUND: 'Sản phẩm không còn tồn tại trong giỏ hàng.',
  CART_PRODUCT_UNAVAILABLE: 'Sản phẩm hoặc phân loại này hiện không khả dụng.',
  CART_TOO_MANY_ITEMS: 'Giỏ hàng đã đạt giới hạn tối đa 100 sản phẩm.',
  CART_VERSION_CONFLICT: 'Giỏ hàng vừa được cập nhật ở thiết bị khác, đang đồng bộ lại.',
  CART_IDEMPOTENCY_CONFLICT: 'Yêu cầu thêm sản phẩm bị trùng lặp, vui lòng thử lại.',
  CART_DEPENDENCY_UNAVAILABLE: 'Hệ thống kiểm tra sản phẩm/tồn kho tạm thời gián đoạn.',
  CART_STORAGE_UNAVAILABLE: 'Dịch vụ giỏ hàng tạm thời quá tải, vui lòng thử lại sau.',
  CART_INTERNAL_ERROR: 'Lỗi hệ thống giỏ hàng, vui lòng thử lại sau.',
});

const AVAILABILITY_LABELS = Object.freeze({
  AVAILABLE: null,
  OUT_OF_STOCK: 'Tạm hết hàng',
  PRODUCT_UNAVAILABLE: 'Ngừng kinh doanh',
  UNAVAILABLE: 'Ngừng kinh doanh',
  STALE: 'Giá hoặc tồn kho có thể vừa thay đổi',
  UNKNOWN: null,
});

const clampCartQuantity = (quantity) => {
  const num = Number(quantity);
  if (!Number.isFinite(num)) return 1;
  return Math.max(1, Math.min(999, Math.trunc(num)));
};

/**
 * Strict Jackson DTO cho POST /api/v1/cart/items
 * (fail-on-unknown-properties: true -> tuyệt đối chỉ chứa 3 khóa)
 */
export const buildAddCartItemBody = (payload = {}) => {
  const productId = String(payload.product_id ?? payload.productId ?? '').trim();
  const skuId = String(payload.sku_id ?? payload.skuId ?? payload.sku ?? '').trim();

  if (!productId || !skuId) {
    const err = new Error('Thiếu mã sản phẩm hoặc mã phân loại (SKU).');
    err.code = 'CART_INVALID_INPUT';
    err.status = 400;
    throw err;
  }

  return {
    product_id: productId,
    sku_id: skuId,
    quantity: clampCartQuantity(payload.quantity ?? 1),
  };
};

/**
 * Strict Jackson DTO cho PUT /api/v1/cart/items/{itemId}
 */
export const buildUpdateCartItemBody = (quantity) => ({
  quantity: clampCartQuantity(quantity),
});

/**
 * Sinh Idempotency-Key đạt chuẩn IdempotencyKeyValidator của BE (ASCII 33..126, length 1..128)
 */
export const createCartIdempotencyKey = () => {
  if (typeof globalThis?.crypto?.randomUUID === 'function') {
    return `mcart-${globalThis.crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `mcart-${Date.now()}-${rand}`;
};

const RAW_UUID_SKU_LABEL_REGEX =
  /^(?:sku\s*:\s*)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isRawUuidSkuLabel = (value) =>
  RAW_UUID_SKU_LABEL_REGEX.test(String(value || '').trim());

export const resolveReadableCartVariant = (raw = {}, cachedMeta = {}) => {
  const candidates = [
    raw.sku_label_snapshot,
    raw.variant,
    cachedMeta.variant,
    cachedMeta.skuCode,
  ];
  for (const candidate of candidates) {
    const trimmed = String(candidate || '').trim();
    if (trimmed && !isRawUuidSkuLabel(trimmed)) {
      return trimmed;
    }
  }
  return 'Bản tiêu chuẩn';
};

/**
 * Chuẩn hóa CartItemResponse (snake_case) sang cấu trúc hiển thị Mobile UI
 */
export const mapCartItemFromApi = (raw = {}, metaCache = {}, hydratedProducts = new Map()) => {
  const itemId = String(raw.item_id ?? raw.id ?? '');
  const productId = String(raw.product_id ?? raw.productId ?? '');
  const skuId = String(raw.sku_id ?? raw.skuId ?? raw.sku ?? '');
  const shopId = String(raw.shop_id ?? raw.shopId ?? 'shop-unknown');
  const quantity = clampCartQuantity(raw.quantity ?? 1);
  const unitPrice = Number(raw.unit_price_snapshot ?? raw.unit_price ?? raw.price ?? 0);
  const safeUnitPrice = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
  const lineTotalRaw = Number(raw.line_total ?? raw.lineTotal ?? safeUnitPrice * quantity);
  const lineTotal = Number.isFinite(lineTotalRaw) && lineTotalRaw >= 0
    ? lineTotalRaw
    : safeUnitPrice * quantity;

  const availabilityStatus = String(
    raw.availability_status ??
      raw.availabilityStatus ??
      (raw.available === false ? 'OUT_OF_STOCK' : 'AVAILABLE')
  ).toUpperCase();

  const available =
    typeof raw.available === 'boolean'
      ? raw.available
      : availabilityStatus === 'AVAILABLE' ||
        availabilityStatus === 'STALE' ||
        availabilityStatus === 'UNKNOWN';

  const cachedMeta = metaCache[skuId] || metaCache[productId] || {};
  const hydrated =
    hydratedProducts instanceof Map ? hydratedProducts.get(productId) || {} : {};

  return {
    id: itemId || `${productId}-${skuId}`,
    itemId: itemId || `${productId}-${skuId}`,
    productId,
    skuId,
    shopId,
    shopName:
      raw.shop_name ||
      raw.shopName ||
      hydrated.shopName ||
      cachedMeta.shopName ||
      'Gian hàng Taca',
    name: raw.title_snapshot || raw.name || hydrated.name || 'Sản phẩm Taca',
    variant: resolveReadableCartVariant(raw, cachedMeta),
    price: safeUnitPrice,
    lineTotal,
    quantity,
    available,
    availabilityStatus,
    availabilityMessage: AVAILABILITY_LABELS[availabilityStatus] || null,
    image: raw.image || raw.image_url || hydrated.image || cachedMeta.image || '',
  };
};

/**
 * Gom nhóm danh sách sản phẩm trong giỏ hàng theo từng Shop (khớp Penpot & Web Buyer)
 */
export const groupCartItemsByShop = (items = []) => {
  const byShop = new Map();
  for (const item of items) {
    const key = String(item.shopId || 'shop-unknown');
    if (!byShop.has(key)) {
      byShop.set(key, {
        shopId: key,
        shopName: item.shopName || 'Gian hàng Taca',
        items: [],
      });
    }
    byShop.get(key).items.push(item);
  }
  return Array.from(byShop.values());
};

/**
 * Tính tổng tiền và số lượng cho các món hàng đang được chọn
 */
export const calculateSelectedTotals = (items = [], selectedIds = new Set()) => {
  const idSet = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  let selectedCount = 0;
  let totalQuantity = 0;
  let subtotal = 0;
  let unavailableSelectedCount = 0;

  for (const item of items) {
    if (!idSet.has(item.id)) continue;
    selectedCount += 1;
    totalQuantity += item.quantity;
    if (!item.available) {
      unavailableSelectedCount += 1;
    } else {
      subtotal += Number(item.lineTotal ?? item.price * item.quantity);
    }
  }

  return {
    selectedCount,
    totalQuantity,
    subtotal,
    unavailableSelectedCount,
  };
};

export const getCartErrorMessage = (error, fallback = 'Không thể cập nhật giỏ hàng. Vui lòng thử lại.') => {
  const code = error?.response?.data?.error?.code || error?.code;
  if (code && CART_ERROR_MESSAGES[code]) {
    return CART_ERROR_MESSAGES[code];
  }
  return getSafeErrorMessage(error, fallback);
};
