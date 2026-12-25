import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import {
  META_CACHE_KEY,
  hasAccessToken,
  getStoredCartId,
  saveStoredCartId,
  getStoredLocalCart,
  saveStoredLocalCart,
  getStoredGuestCart,
  saveStoredGuestCart,
  clearStoredGuestCart,
  getItemMetaCache,
  getPendingBuyNow,
  savePendingBuyNow,
  clearPendingBuyNow,
  saveItemMeta,
} from './cart.storage';
import {
  extractProductImageUrl,
  mapCartItemFromApi,
  createCartIdempotencyKey,
  normalizeCartError,
} from './cart.adapter';

export {
  getStoredCartId,
  saveStoredCartId,
  getStoredLocalCart,
  saveStoredLocalCart,
  getStoredGuestCart,
  saveStoredGuestCart,
  clearStoredGuestCart,
  getItemMetaCache,
  getPendingBuyNow,
  savePendingBuyNow,
  clearPendingBuyNow,
  saveItemMeta,
  extractProductImageUrl,
  mapCartItemFromApi,
  createCartIdempotencyKey,
  normalizeCartError,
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
              ...(options?.signal ? { signal: options.signal } : {}),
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
