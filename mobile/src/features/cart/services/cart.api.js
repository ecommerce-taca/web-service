import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import { mockDelay } from '../../../lib/mock-data';
import { appStorage, STORAGE_KEYS } from '../../../lib/storage';
import { sanitizeMediaUrl } from '../../../../../shared/utils/adapters/product.adapter';
import { sanitizeCatalogQueryParams } from '../../home/services/catalog-mapper';
import {
  buildAddCartItemBody,
  buildUpdateCartItemBody,
  createCartIdempotencyKey,
  getCartErrorMessage,
  mapCartItemFromApi,
} from './cart-mapper';

const readMetaCache = async () => {
  const cache = await appStorage.getJSON(STORAGE_KEYS.CART_ITEM_META, {});
  return cache && typeof cache === 'object' ? cache : {};
};

const saveItemMeta = async (skuId, productId, meta = {}) => {
  if (!skuId && !productId) return;
  const cache = await readMetaCache();
  const entry = {
    ...(meta.image ? { image: meta.image } : {}),
    ...(meta.shopName ? { shopName: meta.shopName } : {}),
    ...(meta.variant ? { variant: meta.variant } : {}),
  };
  if (Object.keys(entry).length === 0) return;
  if (skuId) {
    cache[String(skuId)] = { ...(cache[String(skuId)] || {}), ...entry };
  }
  if (productId) {
    cache[String(productId)] = { ...(cache[String(productId)] || {}), ...entry };
  }
  await appStorage.setJSON(STORAGE_KEYS.CART_ITEM_META, cache);
};

const readMockCart = async () => {
  const items = await appStorage.getJSON(STORAGE_KEYS.GUEST_CART, []);
  return Array.isArray(items) ? items : [];
};

const writeMockCart = async (items) => {
  const list = Array.isArray(items) ? items : [];
  await appStorage.setJSON(STORAGE_KEYS.GUEST_CART, list);
  return list;
};

/**
 * Batch hydrate ảnh & tên shop qua 1 request GET /products?product_ids=...
 * để các món hàng thêm từ Web FE hoặc thiết bị khác vẫn hiển thị đủ hình ảnh trên Mobile.
 */
const hydrateMissingProductMeta = async (rawItems, metaCache, options = {}) => {
  const map = new Map();
  const missingIds = Array.from(
    new Set(
      rawItems
        .filter((item) => {
          const pid = String(item?.product_id ?? '');
          const sid = String(item?.sku_id ?? '');
          if (!pid) return false;
          const cached = metaCache[sid] || metaCache[pid];
          return !item?.image && !cached?.image;
        })
        .map((item) => String(item.product_id))
    )
  ).slice(0, 100);

  if (missingIds.length === 0) return map;

  try {
    const res = await apiClient.get('/products', {
      params: sanitizeCatalogQueryParams({
        product_ids: missingIds,
        size: missingIds.length,
      }),
      ...(options?.signal ? { signal: options.signal } : {}),
    });
    const payload = unwrapApiResponse(res);
    const list = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : [];
    const nextMeta = { ...metaCache };
    let cacheUpdated = false;
    for (const product of list) {
      const pid = String(product?.product_id ?? product?.id ?? '');
      if (!pid) continue;
      const rawImg =
        product?.cover_media?.url ||
        product?.coverImage ||
        product?.thumbnail_url ||
        product?.image_url ||
        (Array.isArray(product?.media) ? product.media[0]?.url : '') ||
        '';
      const entry = {
        image: sanitizeMediaUrl(rawImg),
        shopName: product?.shop?.name || product?.shop_name || '',
        name: product?.title || product?.name || '',
      };
      map.set(pid, entry);
      if (entry.image || entry.shopName || entry.name) {
        nextMeta[pid] = { ...(nextMeta[pid] || {}), ...entry };
        cacheUpdated = true;
      }
    }
    if (cacheUpdated) {
      await appStorage.setJSON(STORAGE_KEYS.CART_ITEM_META, nextMeta);
    }
  } catch {
    // Không chặn hiển thị giỏ hàng nếu hydrate ảnh tạm thời thất bại
  }

  return map;
};

export const cartApi = {
  getCart: async (options = {}) => {
    if (isMockMode()) {
      await mockDelay(180);
      const rawItems = await readMockCart();
      const metaCache = await readMetaCache();
      const items = rawItems.map((item) => mapCartItemFromApi(item, metaCache));
      return {
        cartId: 'mock-cart-local',
        items,
        itemCount: items.length,
        updatedAt: new Date().toISOString(),
      };
    }

    try {
      const response = await apiClient.get(
        '/cart',
        options?.signal ? { signal: options.signal } : undefined
      );
      const payload = unwrapApiResponse(response) || {};
      const cartId = payload.cart_id || null;
      const rawItems = Array.isArray(payload.items) ? payload.items : [];
      const metaCache = await readMetaCache();
      const hydrated = await hydrateMissingProductMeta(rawItems, metaCache, options);
      const items = rawItems.map((item) =>
        mapCartItemFromApi(item, metaCache, hydrated)
      );

      if (cartId && items.length > 0) {
        await appStorage.setJSON(STORAGE_KEYS.CART_ID, cartId);
      } else {
        await appStorage.remove(STORAGE_KEYS.CART_ID);
      }

      return {
        cartId,
        items,
        itemCount: Number(payload.item_count ?? items.length),
        updatedAt: payload.updated_at || null,
      };
    } catch (err) {
      const wrapped = new Error(getCartErrorMessage(err));
      wrapped.code = err?.response?.data?.error?.code || err?.code;
      wrapped.status = err?.response?.status || 0;
      wrapped.cause = err;
      throw wrapped;
    }
  },

  addItem: async ({ productId, skuId, quantity = 1, meta = {} } = {}, options = {}) => {
    const strictBody = buildAddCartItemBody({
      product_id: productId,
      sku_id: skuId,
      quantity,
    });
    const idempotencyKey =
      typeof options === 'string'
        ? options
        : options?.idempotencyKey || createCartIdempotencyKey();

    await saveItemMeta(strictBody.sku_id, strictBody.product_id, meta);

    if (isMockMode()) {
      await mockDelay(220);
      const current = await readMockCart();
      const existingIdx = current.findIndex(
        (item) =>
          String(item.product_id) === strictBody.product_id &&
          String(item.sku_id) === strictBody.sku_id
      );

      const unitPrice = Number(meta.price || 0);
      if (existingIdx >= 0) {
        const nextQty = Math.min(999, Number(current[existingIdx].quantity || 1) + strictBody.quantity);
        current[existingIdx] = {
          ...current[existingIdx],
          quantity: nextQty,
          line_total: Number(current[existingIdx].unit_price_snapshot || unitPrice) * nextQty,
        };
      } else {
        current.unshift({
          item_id: `ci-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          product_id: strictBody.product_id,
          sku_id: strictBody.sku_id,
          shop_id: meta.shopId || 'shop-taca-audio',
          shop_name: meta.shopName || 'Gian hàng Taca',
          title_snapshot: meta.name || 'Sản phẩm Taca',
          sku_label_snapshot: meta.variant || 'Bản tiêu chuẩn',
          unit_price_snapshot: unitPrice,
          quantity: strictBody.quantity,
          line_total: unitPrice * strictBody.quantity,
          available: true,
          availability_status: 'AVAILABLE',
          image: meta.image || '',
        });
      }

      await writeMockCart(current);
      const saved = current[existingIdx >= 0 ? existingIdx : 0];
      return {
        cart_id: 'mock-cart-local',
        item_id: saved.item_id,
        quantity: saved.quantity,
        line_total: saved.line_total,
      };
    }

    try {
      const response = await apiClient.post('/cart/items', strictBody, {
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
      });
      const data = unwrapApiResponse(response) || {};
      if (data.cart_id) {
        await appStorage.setJSON(STORAGE_KEYS.CART_ID, data.cart_id);
      }
      return data;
    } catch (err) {
      const wrapped = new Error(getCartErrorMessage(err));
      wrapped.code = err?.response?.data?.error?.code || err?.code;
      wrapped.status = err?.response?.status || 0;
      wrapped.cause = err;
      throw wrapped;
    }
  },

  updateItemQuantity: async (itemId, quantity) => {
    const cleanId = String(itemId || '').trim();
    const strictBody = buildUpdateCartItemBody(quantity);

    if (isMockMode()) {
      await mockDelay(140);
      const current = await readMockCart();
      const next = current.map((item) => {
        if (String(item.item_id) !== cleanId) return item;
        const unitPrice = Number(item.unit_price_snapshot || 0);
        return {
          ...item,
          quantity: strictBody.quantity,
          line_total: unitPrice * strictBody.quantity,
        };
      });
      await writeMockCart(next);
      return { item_id: cleanId, quantity: strictBody.quantity };
    }

    try {
      const response = await apiClient.put(
        `/cart/items/${encodeURIComponent(cleanId)}`,
        strictBody
      );
      return unwrapApiResponse(response) || { item_id: cleanId, quantity: strictBody.quantity };
    } catch (err) {
      const wrapped = new Error(getCartErrorMessage(err));
      wrapped.code = err?.response?.data?.error?.code || err?.code;
      wrapped.status = err?.response?.status || 0;
      wrapped.cause = err;
      throw wrapped;
    }
  },

  removeItem: async (itemId) => {
    const cleanId = String(itemId || '').trim();

    if (isMockMode()) {
      await mockDelay(140);
      const current = await readMockCart();
      await writeMockCart(current.filter((item) => String(item.item_id) !== cleanId));
      return { success: true };
    }

    try {
      await apiClient.delete(`/cart/items/${encodeURIComponent(cleanId)}`);
      return { success: true };
    } catch (err) {
      const wrapped = new Error(getCartErrorMessage(err));
      wrapped.code = err?.response?.data?.error?.code || err?.code;
      wrapped.status = err?.response?.status || 0;
      wrapped.cause = err;
      throw wrapped;
    }
  },
};
