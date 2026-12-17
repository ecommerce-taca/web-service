import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import {
  ERROR_CATEGORIES,
  getSafeErrorMessage,
  isCancellation,
  resolveNormalizedError,
} from '../../../../../../shared/utils/error-normalizer';

const STORAGE_KEY = 'taca_cart_items';
const GUEST_CART_KEY = 'taca_guest_cart_items';
const CART_ID_KEY = 'taca_cart_id';
const META_CACHE_KEY = 'taca_cart_item_meta';
const PENDING_BUY_NOW_KEY = 'taca_pending_buy_now';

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

const hasAccessToken = () =>
  typeof window !== 'undefined' && Boolean(localStorage.getItem('taca_access_token'));

export const getStoredCartId = () => {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(CART_ID_KEY) || null;
  } catch {
    return null;
  }
};

export const saveStoredCartId = (cartId) => {
  if (typeof window === 'undefined') return;
  try {
    if (cartId) {
      localStorage.setItem(CART_ID_KEY, String(cartId));
    } else {
      localStorage.removeItem(CART_ID_KEY);
    }
  } catch {
    // ignore storage errors
  }
};

export const getStoredLocalCart = () => {
  if (typeof window === 'undefined') return null;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === null) return null;
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveStoredLocalCart = (items) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.isArray(items) ? items : []));
  } catch {
    // ignore storage errors
  }
};

export const getStoredGuestCart = () => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(GUEST_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveStoredGuestCart = (items) => {
  if (typeof window === 'undefined') return;
  try {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) {
      localStorage.removeItem(GUEST_CART_KEY);
    } else {
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore storage errors
  }
};

export const clearStoredGuestCart = () => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(GUEST_CART_KEY);
  } catch {
    // ignore storage errors
  }
};

export const getItemMetaCache = () => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(META_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const getPendingBuyNow = () => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PENDING_BUY_NOW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

export const savePendingBuyNow = (item) => {
  if (typeof window === 'undefined') return;
  try {
    if (item && typeof item === 'object') {
      localStorage.setItem(PENDING_BUY_NOW_KEY, JSON.stringify(item));
    } else {
      localStorage.removeItem(PENDING_BUY_NOW_KEY);
    }
  } catch {
    // ignore storage errors
  }
};

export const clearPendingBuyNow = () => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(PENDING_BUY_NOW_KEY);
  } catch {
    // ignore storage errors
  }
};

export const saveItemMeta = (skuId, meta) => {
  if (typeof window === 'undefined' || !skuId) return;
  try {
    const current = getItemMetaCache();
    current[String(skuId)] = {
      image: meta?.image || current[String(skuId)]?.image || '',
      shopName: meta?.shopName || current[String(skuId)]?.shopName || '',
      variant: meta?.variant || current[String(skuId)]?.variant || '',
    };
    localStorage.setItem(META_CACHE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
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

export const cartApi = {
  /**
   * Lấy giỏ hàng: GET /api/v1/cart
   * BE response: { data: { cart_id, items, item_count, updated_at }, meta: { request_id } }
   */
  getCart: async (options = {}) => {
    if (!isMockMode() && hasAccessToken()) {
      try {
        const res = await apiClient.get('/cart', {
          signal: options?.signal,
        });
        const payload = res?.data || res || {};
        const cartId = payload?.cart_id || null;
        const rawItems = Array.isArray(payload?.items) ? payload.items : [];
        const metaCache = getItemMetaCache();
        let items = rawItems.map((item) => mapCartItemFromApi(item, metaCache));

        // Bổ sung ảnh từ Product Catalog Service khi BE cart chưa trả ảnh (hoặc sau logout/login mới)
        const missingProductIds = Array.from(
          new Set(items.filter((item) => !item.image && item.productId).map((item) => item.productId))
        );
        if (missingProductIds.length > 0) {
          try {
            const catalogRes = await apiClient.get('/products', {
              params: {
                product_ids: missingProductIds.slice(0, 100).join(','),
                size: Math.min(100, missingProductIds.length),
              },
            });
            const catalogList = Array.isArray(catalogRes?.data)
              ? catalogRes.data
              : Array.isArray(catalogRes?.data?.items)
                ? catalogRes.data.items
                : Array.isArray(catalogRes)
                  ? catalogRes
                  : [];
            const catalogMediaByProductId = {};
            for (const prod of catalogList) {
              const pid = String(prod?.product_id || prod?.id || '');
              const url = extractProductImageUrl(prod);
              if (pid && url) {
                catalogMediaByProductId[pid] = url;
              }
            }
            if (Object.keys(catalogMediaByProductId).length > 0) {
              items = items.map((item) => {
                if (item.image || !item.productId) return item;
                const hydratedImage = catalogMediaByProductId[item.productId] || '';
                if (!hydratedImage) return item;
                if (item.skuId) {
                  saveItemMeta(item.skuId, {
                    image: hydratedImage,
                    shopName: item.shopName,
                    variant: item.variant,
                  });
                }
                return { ...item, image: hydratedImage };
              });
            }
          } catch {
            // Fallback silently to placeholder if catalog batch hydration fails
          }
        }

        saveStoredCartId(cartId);
        saveStoredLocalCart(items);

        return {
          data: {
            cart_id: cartId,
            items,
            item_count: items.length,
            updated_at: payload?.updated_at || null,
          },
        };
      } catch (err) {
        throw normalizeCartError(err);
      }
    }

    const localItems = getStoredLocalCart() || [];
    return {
      data: {
        cart_id: getStoredCartId(),
        items: localItems,
        item_count: localItems.length,
        updated_at: null,
      },
    };
  },

  /**
   * Thêm sản phẩm vào giỏ: POST /api/v1/cart/items
   * Strict DTO: { product_id, sku_id, quantity } (fail-on-unknown-properties: true)
   * Response 201: { data: { cart_id, item_id, quantity, line_total }, meta: { request_id } }
   */
  addItem: async (payload, idempotencyKeyOrOptions = createCartIdempotencyKey(), extraOptions = {}) => {
    const resolvedKey =
      typeof idempotencyKeyOrOptions === 'string'
        ? idempotencyKeyOrOptions
        : idempotencyKeyOrOptions?.idempotencyKey || createCartIdempotencyKey();
    const signal =
      (typeof idempotencyKeyOrOptions === 'object' ? idempotencyKeyOrOptions?.signal : undefined) ||
      extraOptions?.signal;
    const idempotencyKey = resolvedKey;
    const productId = String(payload?.product_id || payload?.productId || '').trim();
    const skuId = String(payload?.sku_id || payload?.skuId || payload?.sku || '').trim();
    const quantity = Math.max(1, Math.min(999, Math.trunc(Number(payload?.quantity) || 1)));

    if (!productId || !skuId) {
      const invalidErr = new Error('Thiếu mã sản phẩm hoặc mã phân loại (SKU).');
      invalidErr.code = 'CART_INVALID_INPUT';
      invalidErr.status = 400;
      throw invalidErr;
    }

    const sanitizedBody = {
      product_id: productId,
      sku_id: skuId,
      quantity,
    };

    if (!isMockMode() && hasAccessToken()) {
      try {
        const res = await apiClient.post('/cart/items', sanitizedBody, {
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
          ...(signal ? { signal } : {}),
        });
        const data = res?.data || res || {};
        if (data?.cart_id) {
          saveStoredCartId(data.cart_id);
        }
        return { data };
      } catch (err) {
        throw normalizeCartError(err);
      }
    }

    return {
      data: {
        cart_id: getStoredCartId() || 'local-cart',
        item_id: `${productId}-${skuId}`,
        quantity,
        line_total: (Number(payload?.price) || 0) * quantity,
      },
    };
  },

  /**
   * Cập nhật số lượng: PUT /api/v1/cart/items/{itemId}
   * Strict DTO: { quantity } (integer 1..999)
   * Response 200: { data: { item_id, quantity, line_total }, meta: { request_id } }
   */
  updateItemQuantity: async (itemId, quantity, options = {}) => {
    const cleanQty = Math.max(1, Math.min(999, Math.trunc(Number(quantity) || 1)));

    if (!isMockMode() && hasAccessToken()) {
      try {
        const res = await apiClient.put(
          `/cart/items/${encodeURIComponent(itemId)}`,
          { quantity: cleanQty },
          ...(options?.signal ? [{ signal: options.signal }] : [])
        );
        return { data: res?.data || res || {} };
      } catch (err) {
        throw normalizeCartError(err);
      }
    }

    return { data: { item_id: itemId, quantity: cleanQty } };
  },

  /**
   * Xóa mục khỏi giỏ hàng: DELETE /api/v1/cart/items/{itemId}
   * Response 204 No Content
   */
  removeItem: async (itemId, options = {}) => {
    if (!isMockMode() && hasAccessToken()) {
      try {
        await apiClient.delete(
          `/cart/items/${encodeURIComponent(itemId)}`,
          ...(options?.signal ? [{ signal: options.signal }] : [])
        );
        return { data: { success: true } };
      } catch (err) {
        throw normalizeCartError(err);
      }
    }

    return { data: { success: true } };
  },

  /**
   * Dọn giỏ hàng local state (BE tự động dọn qua InternalCartController sau khi checkout)
   */
  clearCart: async () => {
    saveStoredLocalCart([]);
    clearStoredGuestCart();
    saveStoredCartId(null);
    clearPendingBuyNow();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(META_CACHE_KEY);
      } catch {
        // ignore storage errors
      }
    }
    return { data: { success: true } };
  },
};

export default cartApi;
