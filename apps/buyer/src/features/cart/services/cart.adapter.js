import {
  ERROR_CATEGORIES,
  getSafeErrorMessage,
  isCancellation,
  resolveNormalizedError,
} from '../../../../../../shared/utils/error-normalizer';

const ERROR_MESSAGES = {
  CART_INVALID_INPUT: 'Dữ liệu giỏ hàng không hợp lệ (số lượng từ 1 đến 999).',
  CART_UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  CART_FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này trên giỏ hàng.',
  CART_ITEM_NOT_FOUND: 'Sản phẩm không còn tồn tại trong giỏ hàng.',
  CART_PRODUCT_UNAVAILABLE: 'Sản phẩm hoặc phân loại này hiện không khả dụng.',
  CART_TOO_MANY_ITEMS: 'Giỏ hàng đã đạt giới hạn tối đa 100 sản phẩm.',
  CART_VERSION_CONFLICT: 'Giỏ hàng vừa được cập nhật, đang đồng bộ lại dữ liệu mới nhất.',
  CART_IDEMPOTENCY_CONFLICT: 'Thao tác bị xung đột yêu cầu, vui lòng thử lại.',
  CART_DEPENDENCY_UNAVAILABLE: 'Hệ thống kiểm tra sản phẩm/tồn kho tạm thời gián đoạn.',
  CART_STORAGE_UNAVAILABLE: 'Dịch vụ giỏ hàng tạm thời quá tải, vui lòng thử lại sau.',
  CART_INTERNAL_ERROR: 'Lỗi hệ thống giỏ hàng, vui lòng thử lại sau.',
};

/**
 * Chuẩn hóa URL ảnh từ Product Catalog Service / Cart item payload.
 * Hỗ trợ: cover_media.url, coverImage, media[].url, image_url, thumbnail_url, image, images[0]
 */
export const extractProductImageUrl = (source) => {
  if (!source || typeof source !== 'object') return '';
  if (typeof source.cover_media?.url === 'string' && source.cover_media.url.trim()) {
    return source.cover_media.url.trim();
  }
  if (typeof source.coverImage === 'string' && source.coverImage.trim()) {
    return source.coverImage.trim();
  }
  if (Array.isArray(source.media)) {
    const cover =
      source.media.find((m) => m?.is_cover && typeof m?.url === 'string' && m.url.trim()) ||
      source.media.find((m) => typeof m?.url === 'string' && m.url.trim());
    if (cover?.url) {
      return cover.url.trim();
    }
  }
  if (typeof source.image_url === 'string' && source.image_url.trim()) {
    return source.image_url.trim();
  }
  if (typeof source.thumbnail_url === 'string' && source.thumbnail_url.trim()) {
    return source.thumbnail_url.trim();
  }
  if (typeof source.image === 'string' && source.image.trim()) {
    return source.image.trim();
  }
  if (Array.isArray(source.images) && source.images.length > 0) {
    const first = source.images[0];
    if (typeof first === 'string' && first.trim()) return first.trim();
    if (typeof first?.url === 'string' && first.url.trim()) return first.url.trim();
  }
  return '';
};

/**
 * Map CartItemResponse từ Backend (snake_case) sang cấu trúc UI sử dụng.
 * Backend fields: item_id, product_id, sku_id, shop_id, title_snapshot,
 * sku_label_snapshot, unit_price_snapshot, quantity, line_total, available, availability_status
 */
export const mapCartItemFromApi = (raw, metaCache = {}, catalogMediaByProductId = {}) => {
  const itemId = String(raw?.item_id || raw?.id || '');
  const productId = String(raw?.product_id || raw?.productId || '');
  const skuId = String(raw?.sku_id || raw?.skuId || raw?.sku || '');
  const quantity = Math.max(1, Math.min(999, Math.trunc(Number(raw?.quantity) || 1)));
  const unitPrice = Number(raw?.unit_price_snapshot ?? raw?.price ?? 0);
  const lineTotal = Number(raw?.line_total ?? raw?.lineTotal ?? unitPrice * quantity);
  const availabilityStatus = raw?.availability_status || raw?.availabilityStatus || (raw?.available === false ? 'OUT_OF_STOCK' : 'AVAILABLE');
  const available = typeof raw?.available === 'boolean'
    ? raw.available
    : availabilityStatus === 'AVAILABLE' || availabilityStatus === 'STALE' || availabilityStatus === 'UNKNOWN';

  const cachedMeta = metaCache[skuId] || {};
  const resolvedImage =
    extractProductImageUrl(raw) ||
    cachedMeta.image ||
    catalogMediaByProductId[productId] ||
    '';

  return {
    id: itemId,
    itemId,
    productId,
    skuId,
    sku: skuId,
    shopId: String(raw?.shop_id || raw?.shopId || ''),
    name: raw?.title_snapshot || raw?.name || 'Sản phẩm',
    variant: raw?.sku_label_snapshot || raw?.variant || cachedMeta.variant || 'Tiêu chuẩn',
    price: unitPrice,
    lineTotal,
    quantity,
    available,
    availabilityStatus,
    image: resolvedImage,
    shopName: raw?.shop_name || cachedMeta.shopName || '',
  };
};

/**
 * Tạo Idempotency-Key hợp lệ theo IdempotencyKeyValidator của BE (ASCII 33..126, length 1..128)
 */
export const createCartIdempotencyKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `cart-${crypto.randomUUID()}`;
  }
  return `cart-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

/**
 * Chuẩn hóa lỗi trả về từ GlobalExceptionHandler của cart-service:
 * { error: { code, message, details, trace_id } }
 */
export const normalizeCartError = (err) => {
  const baseNormalized = resolveNormalizedError(err);

  if (isCancellation(err) || baseNormalized.category === ERROR_CATEGORIES.CANCELLATION) {
    if (err instanceof Error) {
      return err;
    }
    const canceled = new Error('Request canceled', err !== undefined ? { cause: err } : undefined);
    canceled.name = err?.name || 'CanceledError';
    canceled.code = err?.code || 'ERR_CANCELED';
    canceled.normalizedError = baseNormalized;
    if (err?.response !== undefined) {
      canceled.response = err.response;
    }
    return canceled;
  }

  const status = err?.response?.status ?? err?.status ?? baseNormalized.status ?? 0;
  const apiError = err?.response?.data?.error;
  const code =
    apiError?.code ||
    baseNormalized.code ||
    (status === 401 ? 'CART_UNAUTHENTICATED' : 'CART_INTERNAL_ERROR');
  const message =
    ERROR_MESSAGES[code] ||
    getSafeErrorMessage(
      err,
      baseNormalized.category === ERROR_CATEGORIES.UNKNOWN
        ? 'Không thể kết nối dịch vụ giỏ hàng.'
        : ''
    );
  const normalized = new Error(message, err !== undefined ? { cause: err } : undefined);
  normalized.code = code;
  normalized.status = status;
  normalized.details = apiError?.details ?? err?.details ?? {};
  normalized.traceId =
    apiError?.trace_id ?? apiError?.traceId ?? baseNormalized.traceId ?? err?.traceId ?? null;
  if (err?.response !== undefined) {
    normalized.response = err.response;
  }
  if (err?.isConcurrencyConflict !== undefined) {
    normalized.isConcurrencyConflict = Boolean(err.isConcurrencyConflict);
  }
  if (err?.requiresMfa !== undefined || baseNormalized.requiresMfa) {
    normalized.requiresMfa = Boolean(err?.requiresMfa ?? baseNormalized.requiresMfa);
  }
  normalized.normalizedError = {
    ...baseNormalized,
    code,
    status: status || baseNormalized.status,
    traceId: normalized.traceId ?? baseNormalized.traceId,
  };
  return normalized;
};
