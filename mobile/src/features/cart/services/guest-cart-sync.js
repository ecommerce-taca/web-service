/**
 * Guest Cart storage & 2-phase sequential idempotent Guest -> Auth Cart Sync
 * Đồng bộ 100% kiến trúc PR #153 (ceede2e) từ Buyer Web sang Mobile:
 * - Single-flight promise theo ownerKey (chống chạy trùng sync khi nhiều hook useCart mount đồng thời)
 * - Sync tuần tự từng item kèm Idempotency-Key cố định của riêng item đó
 * - Xóa item khỏi Guest Cart ngay sau khi POST /cart/items thành công (tránh double-count khi lỗi mạng giữa chừng)
 */

import {
  buildAddCartItemBody,
  createCartIdempotencyKey,
  mapCartItemFromApi,
} from './cart-mapper';

export const GUEST_CART_STORAGE_KEY = 'taca_guest_cart';

const pendingSyncByOwner = new Map();

const clampQty = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 1;
  return Math.max(1, Math.min(999, Math.trunc(num)));
};

export const readGuestCart = async (storage) => {
  if (!storage || typeof storage.getJSON !== 'function') return [];
  const raw = await storage.getJSON(GUEST_CART_STORAGE_KEY, []);
  return Array.isArray(raw) ? raw : [];
};

export const writeGuestCart = async (storage, items) => {
  const list = Array.isArray(items) ? items : [];
  if (storage && typeof storage.setJSON === 'function') {
    await storage.setJSON(GUEST_CART_STORAGE_KEY, list);
  }
  return list;
};

export const clearGuestCart = async (storage) => {
  if (storage && typeof storage.remove === 'function') {
    await storage.remove(GUEST_CART_STORAGE_KEY);
  } else if (storage && typeof storage.setJSON === 'function') {
    await storage.setJSON(GUEST_CART_STORAGE_KEY, []);
  }
};

export const mapGuestCartItems = (rawItems = []) =>
  (Array.isArray(rawItems) ? rawItems : []).map((raw) =>
    mapCartItemFromApi({
      item_id: raw.item_id || raw.id || `guest-${raw.product_id}-${raw.sku_id}`,
      product_id: raw.product_id,
      sku_id: raw.sku_id,
      shop_id: raw.shop_id || 'shop-guest',
      shop_name: raw.shop_name || 'Gian hàng Taca',
      title_snapshot: raw.title_snapshot || raw.name || 'Sản phẩm Taca',
      sku_label_snapshot: raw.sku_label_snapshot || raw.variant || 'Bản tiêu chuẩn',
      unit_price_snapshot: Number(raw.unit_price_snapshot ?? raw.price ?? 0),
      quantity: clampQty(raw.quantity ?? 1),
      image: raw.image || '',
      availability_status: 'AVAILABLE',
      available: true,
    })
  );

export const addGuestCartItem = async (
  storage,
  { productId, skuId, quantity = 1, meta = {} } = {}
) => {
  const strictBody = buildAddCartItemBody({
    product_id: productId,
    sku_id: skuId,
    quantity,
  });

  const current = await readGuestCart(storage);
  const existingIdx = current.findIndex(
    (item) =>
      String(item.product_id) === strictBody.product_id &&
      String(item.sku_id) === strictBody.sku_id
  );

  if (existingIdx >= 0) {
    const existing = current[existingIdx];
    const nextQty = clampQty(Number(existing.quantity || 0) + strictBody.quantity);
    current[existingIdx] = {
      ...existing,
      quantity: nextQty,
      syncIdempotencyKey: createCartIdempotencyKey(),
      ...(meta.name ? { title_snapshot: meta.name } : {}),
      ...(meta.variant ? { sku_label_snapshot: meta.variant } : {}),
      ...(Number.isFinite(Number(meta.price)) && Number(meta.price) > 0
        ? { unit_price_snapshot: Number(meta.price) }
        : {}),
      ...(meta.image ? { image: meta.image } : {}),
      ...(meta.shopId ? { shop_id: meta.shopId } : {}),
      ...(meta.shopName ? { shop_name: meta.shopName } : {}),
    };
  } else {
    current.push({
      item_id: `guest-${strictBody.product_id}-${strictBody.sku_id}`,
      product_id: strictBody.product_id,
      sku_id: strictBody.sku_id,
      quantity: strictBody.quantity,
      syncIdempotencyKey: createCartIdempotencyKey(),
      shop_id: meta.shopId || 'shop-guest',
      shop_name: meta.shopName || 'Gian hàng Taca',
      title_snapshot: meta.name || 'Sản phẩm Taca',
      sku_label_snapshot: meta.variant || 'Bản tiêu chuẩn',
      unit_price_snapshot: Number(meta.price || 0),
      image: meta.image || '',
      availability_status: 'AVAILABLE',
      available: true,
    });
  }

  await writeGuestCart(storage, current);
  return {
    cartId: 'guest-cart-local',
    items: mapGuestCartItems(current),
    itemCount: current.length,
    isGuestCart: true,
  };
};

export const updateGuestCartItemQuantity = async (storage, itemId, quantity) => {
  const safeQty = clampQty(quantity);
  const current = await readGuestCart(storage);
  const next = current.map((item) =>
    String(item.item_id) === String(itemId)
      ? {
          ...item,
          quantity: safeQty,
          syncIdempotencyKey: createCartIdempotencyKey(),
        }
      : item
  );
  await writeGuestCart(storage, next);
  return {
    cartId: 'guest-cart-local',
    items: mapGuestCartItems(next),
    itemCount: next.length,
    isGuestCart: true,
  };
};

export const removeGuestCartItem = async (storage, itemId) => {
  const current = await readGuestCart(storage);
  const next = current.filter((item) => String(item.item_id) !== String(itemId));
  await writeGuestCart(storage, next);
  return {
    cartId: 'guest-cart-local',
    items: mapGuestCartItems(next),
    itemCount: next.length,
    isGuestCart: true,
  };
};

export const getPendingGuestCartSync = (ownerKey) => {
  const safeOwner = String(ownerKey || '').trim();
  if (!safeOwner || safeOwner === 'anon') return null;
  return pendingSyncByOwner.get(safeOwner) || null;
};

/**
 * Single-flight 2-phase sequential sync Guest Cart -> Server Cart sau khi đăng nhập.
 * Chống chạy trùng promise khi nhiều component cùng gọi useCart() sau đăng nhập.
 */
export const syncGuestCartToServer = ({ storage, ownerKey, addItemApi, getCartApi }) => {
  const safeOwner = String(ownerKey || '').trim();
  if (!safeOwner || safeOwner === 'anon' || typeof addItemApi !== 'function') {
    return Promise.resolve({ syncedCount: 0, failedItems: [], skipped: true });
  }

  if (pendingSyncByOwner.has(safeOwner)) {
    return pendingSyncByOwner.get(safeOwner);
  }

  const run = (async () => {
    const rawSnapshot = await readGuestCart(storage);
    // Loại bỏ mọi item còn sót lại đã được gắn ownerKey của tài khoản khác (chống rò A -> Guest -> B)
    const snapshot = rawSnapshot.filter(
      (entry) => !entry?.ownerKey || String(entry.ownerKey) === safeOwner
    );
    if (snapshot.length !== rawSnapshot.length) {
      await writeGuestCart(storage, snapshot);
    }
    if (snapshot.length === 0) {
      if (rawSnapshot.length > 0) {
        await clearGuestCart(storage);
      }
      return { syncedCount: 0, failedItems: [], skipped: false };
    }

    // Lấy số lượng hiện có trong giỏ server (nếu có) để tránh vượt trần 999/SKU
    const existingQtyBySku = new Map();
    if (typeof getCartApi === 'function') {
      try {
        const serverCart = await getCartApi();
        const serverItems = Array.isArray(serverCart?.items) ? serverCart.items : [];
        for (const sItem of serverItems) {
          const sid = String(sItem?.skuId || sItem?.sku_id || '').trim();
          if (sid) {
            existingQtyBySku.set(
              sid,
              (existingQtyBySku.get(sid) || 0) + (Number(sItem?.quantity) || 0)
            );
          }
        }
      } catch {
        // Bỏ qua nếu không đọc được giỏ server trước đó — vẫn đồng bộ bình thường
      }
    }

    let remaining = snapshot.map((entry) => ({ ...entry, ownerKey: safeOwner }));
    await writeGuestCart(storage, remaining);
    let syncedCount = 0;
    const failedItems = [];

    for (const item of remaining.slice()) {
      const idempotencyKey = item.syncIdempotencyKey || createCartIdempotencyKey();
      const existingQty = existingQtyBySku.get(String(item.sku_id || '').trim()) || 0;
      const remainingHeadroom = Math.max(0, 999 - existingQty);
      if (remainingHeadroom <= 0) {
        remaining = remaining.filter((entry) => entry.item_id !== item.item_id);
        await writeGuestCart(storage, remaining);
        failedItems.push({
          itemId: item.item_id,
          name: item.title_snapshot || 'Sản phẩm',
          permanent: true,
          code: 'CART_MAX_QUANTITY',
          error: new Error('CART_MAX_QUANTITY'),
        });
        continue;
      }
      const allowedQty = Math.min(clampQty(item.quantity), remainingHeadroom);
      try {
        await addItemApi(
          {
            productId: item.product_id,
            skuId: item.sku_id,
            quantity: allowedQty,
            meta: {
              name: item.title_snapshot || item.name,
              variant: item.sku_label_snapshot || item.variant,
              price: item.unit_price_snapshot,
              image: item.image,
              shopId: item.shop_id,
              shopName: item.shop_name,
            },
          },
          { idempotencyKey }
        );
        existingQtyBySku.set(
          String(item.sku_id || '').trim(),
          existingQty + allowedQty
        );
        syncedCount += 1;
        remaining = remaining.filter((entry) => entry.item_id !== item.item_id);
        await writeGuestCart(storage, remaining);
      } catch (err) {
        const status = Number(err?.status || err?.response?.status || 0);
        const code = String(
          err?.code || err?.response?.data?.error?.code || ''
        ).toUpperCase();
        const isPermanentDrop =
          status === 400 ||
          status === 404 ||
          status === 422 ||
          code === 'CART_PRODUCT_UNAVAILABLE' ||
          code === 'CART_INVALID_INPUT' ||
          code === 'CART_TOO_MANY_ITEMS';

        if (isPermanentDrop) {
          remaining = remaining.filter((entry) => entry.item_id !== item.item_id);
          await writeGuestCart(storage, remaining);
        } else {
          // Giữ lại item kèm nguyên syncIdempotencyKey & ownerKey để lần retry tiếp theo không double-count hoặc rò sang user khác
          remaining = remaining.map((entry) =>
            entry.item_id === item.item_id
              ? { ...entry, ownerKey: safeOwner, syncIdempotencyKey: idempotencyKey }
              : entry
          );
          await writeGuestCart(storage, remaining);
        }
        failedItems.push({
          itemId: item.item_id,
          name: item.title_snapshot || 'Sản phẩm',
          permanent: isPermanentDrop,
          code,
          error: err,
        });
      }
    }

    if (remaining.length === 0) {
      await clearGuestCart(storage);
    }

    return { syncedCount, failedItems, skipped: false };
  })();

  pendingSyncByOwner.set(safeOwner, run);
  run.finally(() => {
    if (pendingSyncByOwner.get(safeOwner) === run) {
      pendingSyncByOwner.delete(safeOwner);
    }
  });

  return run;
};

export const __resetPendingGuestCartSyncForTests = () => {
  pendingSyncByOwner.clear();
};
