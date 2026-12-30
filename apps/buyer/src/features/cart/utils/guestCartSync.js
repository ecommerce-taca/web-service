import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  isRawUuidSkuLabel,
  isUuidString,
} from '../services/cart.adapter';
import {
  getPendingBuyNow,
  savePendingBuyNow,
  clearPendingBuyNow,
  getStoredGuestCart,
  saveStoredGuestCart,
  clearStoredGuestCart,
  createCartIdempotencyKey,
  saveItemMeta,
} from '../services/cart.api';
import {
  clearCheckoutIntent,
  promoteCheckoutIntentOwner,
  syncCheckoutIntentServerItem,
} from '../../checkout/utils/checkoutIntent';

export const PENDING_BUY_NOW_STATUS = Object.freeze({
  PENDING_ADD: 'PENDING_ADD',
  ADDED_NEEDS_REFRESH: 'ADDED_NEEDS_REFRESH',
});

export const GUEST_CART_ITEM_STATUS = Object.freeze({
  PENDING_ADD: 'PENDING_ADD',
  SYNCED: 'SYNCED',
});

const sanitizeGuestCartForOwner = (rawGuestItems, ownerKey) => {
  if (!Array.isArray(rawGuestItems) || rawGuestItems.length === 0) return [];
  return rawGuestItems.filter((item) => {
    if (!item || !item.product_id || !item.sku_id) return false;
    if (item.ownerKey && ownerKey && item.ownerKey !== ownerKey) return false;
    return true;
  });
};

const prepareGuestMergeQueue = (rawGuestItems, rawPending, ownerKey) => {
  const validGuestItems = sanitizeGuestCartForOwner(rawGuestItems, ownerKey);
  if (validGuestItems.length === 0) return [];

  const pendingMatches = (item) =>
    Boolean(
      rawPending &&
      String(item.product_id) === String(rawPending.product_id) &&
      String(item.sku_id) === String(rawPending.sku_id)
    );

  return validGuestItems
    .map((item) => {
      const baseQty = Math.max(1, Math.min(999, Math.trunc(Number(item.quantity) || 1)));
      if (pendingMatches(item) && item.status !== GUEST_CART_ITEM_STATUS.SYNCED) {
        const pendingQty = Math.max(1, Math.min(999, Math.trunc(Number(rawPending.quantity) || 1)));
        const remainingQty = baseQty - pendingQty;
        if (remainingQty <= 0) {
          return null;
        }
        return {
          ...item,
          quantity: remainingQty,
          ownerKey: item.ownerKey || ownerKey || null,
          status: item.status || GUEST_CART_ITEM_STATUS.PENDING_ADD,
          idempotencyKey: item.idempotencyKey || createCartIdempotencyKey(),
        };
      }
      return {
        ...item,
        quantity: baseQty,
        ownerKey: item.ownerKey || ownerKey || null,
        status: item.status === GUEST_CART_ITEM_STATUS.SYNCED
          ? GUEST_CART_ITEM_STATUS.SYNCED
          : GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: item.idempotencyKey || createCartIdempotencyKey(),
      };
    })
    .filter(Boolean);
};

/**
 * Đồng bộ 2 pha cho sản phẩm Mua ngay của guest sau khi đăng nhập thành công:
 * - Pha 1 (PENDING_ADD): Gọi POST /cart/items kèm Idempotency-Key cố định, chuyển sang ADDED_NEEDS_REFRESH.
 * - Pha 2 (ADDED_NEEDS_REFRESH): Gọi GET /cart để khôi phục cart_id, items và selectedIds theo item_id server.
 * Chỉ xóa pendingBuyNow khi cả 2 pha hoàn tất trong cùng phiên (epoch/owner hợp lệ).
 */
export const syncPendingBuyNowOnLogin = async ({
  cartApi,
  ownerKey = null,
  getActiveOwnerKey,
  isSessionActive = () => true,
  refreshCart,
  setCartId,
  setItems,
  setSelectedIds,
  setCartSyncError,
}) => {
  if (!isSessionActive()) {
    return { synced: false, hasPending: Boolean(getPendingBuyNow()), stale: true };
  }

  const rawPending = getPendingBuyNow();
  const rawGuestItems = getStoredGuestCart();

  // Kiểm tra ownership trước khi chuẩn bị queue để pending thuộc tài khoản khác không trừ nhầm số lượng của guest cart
  const isForeignPending = Boolean(
    rawPending && rawPending.ownerKey && ownerKey && rawPending.ownerKey !== ownerKey
  );
  if (isForeignPending) {
    clearPendingBuyNow();
  }
  const activePending = isForeignPending ? null : rawPending;
  const guestMergeQueue = prepareGuestMergeQueue(rawGuestItems, activePending, ownerKey);

  if (!activePending && guestMergeQueue.length === 0) {
    if (rawGuestItems.length > 0) {
      // Clear foreign-owner guest cart records without leaking them into current session
      clearStoredGuestCart();
    }
    setCartSyncError?.(null);
    const refreshResult = await refreshCart?.();
    if (!isSessionActive() || refreshResult?.stale || refreshResult?.canceled) {
      return {
        synced: false,
        hasPending: false,
        stale: !isSessionActive() || Boolean(refreshResult?.stale),
        canceled: Boolean(refreshResult?.canceled),
        ...(isForeignPending ? { clearedForeignPending: true } : {}),
      };
    }
    return {
      synced: false,
      hasPending: false,
      ...(isForeignPending ? { clearedForeignPending: true } : {}),
    };
  }

  // Hợp nhất Guest Cart (taca_guest_cart_items) với Authenticated Cart khi đăng nhập
  if (guestMergeQueue.length > 0) {
    saveStoredGuestCart(guestMergeQueue);
    setCartSyncError?.(null);

    try {
      // 1. Lấy Authenticated Cart hiện có trước khi merge để kiểm soát giới hạn số lượng (1..999)
      const preMergeRes = await cartApi.getCart();
      if (!isSessionActive()) {
        return { synced: false, hasPending: Boolean(getStoredGuestCart().length), stale: true };
      }
      const existingServerItems = Array.isArray(preMergeRes?.data?.items)
        ? preMergeRes.data.items
        : [];
      const serverQtyBySku = new Map();
      for (const sItem of existingServerItems) {
        const key = `${String(sItem.productId)}::${String(sItem.skuId)}`;
        serverQtyBySku.set(key, (serverQtyBySku.get(key) || 0) + (Number(sItem.quantity) || 0));
      }

      const mergedTargetKeys = [];
      let workingQueue = [...guestMergeQueue];

      // 2. Đồng bộ tuần tự từng item chưa SYNCED qua POST /cart/items (tránh CART_VERSION_CONFLICT)
      for (let idx = 0; idx < workingQueue.length; idx += 1) {
        const gItem = workingQueue[idx];
        const skuKey = `${String(gItem.product_id)}::${String(gItem.sku_id)}`;
        mergedTargetKeys.push({ product_id: String(gItem.product_id), sku_id: String(gItem.sku_id) });

        const safeGuestVariant =
          gItem.variant && !isRawUuidSkuLabel(gItem.variant) ? gItem.variant : '';
        const safeGuestSkuCode =
          gItem.skuCode && !isUuidString(gItem.skuCode) ? gItem.skuCode : '';
        saveItemMeta(gItem.sku_id, {
          image: gItem.image || '',
          shopName: gItem.shopName || '',
          variant: safeGuestVariant,
          ...(safeGuestSkuCode ? { skuCode: safeGuestSkuCode } : {}),
        });

        if (gItem.status === GUEST_CART_ITEM_STATUS.SYNCED) {
          continue;
        }

        const existingQty = serverQtyBySku.get(skuKey) || 0;
        const allowedAddQty = Math.min(gItem.quantity, Math.max(0, 999 - existingQty));
        let syncedItemId = gItem.syncedItemId || null;

        if (allowedAddQty > 0) {
          const addRes = await cartApi.addItem(
            {
              product_id: gItem.product_id,
              sku_id: gItem.sku_id,
              quantity: allowedAddQty,
              price: gItem.price,
            },
            gItem.idempotencyKey
          );
          if (!isSessionActive()) {
            return { synced: false, hasPending: Boolean(getStoredGuestCart().length), stale: true };
          }
          const addedData = addRes?.data || {};
          if (addedData.item_id) {
            syncedItemId = String(addedData.item_id);
          }
          if (addedData.cart_id) {
            setCartId?.(addedData.cart_id);
          }
          serverQtyBySku.set(skuKey, existingQty + allowedAddQty);
        }

        workingQueue = workingQueue.map((entry, entryIdx) =>
          entryIdx === idx
            ? {
                ...entry,
                status: GUEST_CART_ITEM_STATUS.SYNCED,
                syncedItemId,
              }
            : entry
        );
        saveStoredGuestCart(workingQueue);
      }

      // Nếu đồng thời có pendingBuyNow (từ Mua ngay), đồng bộ nốt trước khi fetch giỏ hợp nhất
      if (activePending) {
        if (activePending.status !== PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH) {
          const addPendingRes = await cartApi.addItem(
            {
              product_id: activePending.product_id,
              sku_id: activePending.sku_id,
              quantity: activePending.quantity,
              price: activePending.price,
            },
            activePending.idempotencyKey
          );
          if (!isSessionActive()) {
            return { synced: false, hasPending: true, stale: true };
          }
          savePendingBuyNow({
            ...activePending,
            ownerKey: activePending.ownerKey || ownerKey || null,
            status: PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH,
            syncedCartId: addPendingRes?.data?.cart_id || activePending.syncedCartId || null,
            syncedItemId: addPendingRes?.data?.item_id
              ? String(addPendingRes.data.item_id)
              : activePending.syncedItemId || null,
          });
        }
        mergedTargetKeys.push({
          product_id: String(activePending.product_id),
          sku_id: String(activePending.sku_id),
        });
      }

      // 3. Tải lại toàn bộ giỏ hàng đã hợp nhất từ server
      const finalCartRes = await cartApi.getCart();
      if (!isSessionActive()) {
        return { synced: false, hasPending: Boolean(getStoredGuestCart().length), stale: true };
      }
      const remoteItems = Array.isArray(finalCartRes?.data?.items) ? finalCartRes.data.items : [];
      const finalCartId = finalCartRes?.data?.cart_id || null;

      setCartId?.(finalCartId);
      setItems?.(remoteItems);
      setSelectedIds?.((prev) => {
        const availableSet = new Set(
          remoteItems.filter((i) => i.available !== false).map((i) => i.id)
        );
        const mergedIds = remoteItems
          .filter(
            (i) =>
              availableSet.has(i.id) &&
              mergedTargetKeys.some(
                (t) => String(i.productId) === t.product_id && String(i.skuId) === t.sku_id
              )
          )
          .map((i) => i.id);
        const preserved = Array.isArray(prev) ? prev.filter((id) => availableSet.has(id)) : [];
        const combined = Array.from(new Set([...mergedIds, ...preserved]));
        return combined.length > 0 ? combined : Array.from(availableSet);
      });

      // 4. Chỉ xóa Guest Cart và pendingBuyNow sau khi merge + GET /cart hoàn tất thành công
      clearStoredGuestCart();
      if (activePending) {
        const matchedPendingRemote = remoteItems.find(
          (i) =>
            String(i.productId) === String(activePending.product_id) &&
            String(i.skuId) === String(activePending.sku_id)
        );
        syncCheckoutIntentServerItem({
          productId: activePending.product_id,
          skuId: activePending.sku_id,
          itemId: matchedPendingRemote?.id || activePending.syncedItemId || null,
          ownerKey,
        });
        clearPendingBuyNow();
      }
      setCartSyncError?.(null);

      return {
        synced: true,
        hasPending: false,
        cartId: finalCartId,
        mergedGuestCount: workingQueue.length,
      };
    } catch (err) {
      if (!isSessionActive() || isCancellation(err)) {
        return {
          synced: false,
          hasPending: Boolean(getStoredGuestCart().length || getPendingBuyNow()),
          stale: !isSessionActive(),
          canceled: isCancellation(err),
        };
      }
      const safeMsg = getSafeErrorMessage(
        err,
        'Không thể đồng bộ giỏ hàng tạm vào tài khoản. Vui lòng thử đồng bộ lại.'
      );
      setCartSyncError?.(safeMsg);
      return {
        synced: false,
        hasPending: Boolean(getStoredGuestCart().length || getPendingBuyNow()),
        error: safeMsg,
      };
    }
  }

  let currentPending = {
    ...activePending,
    status:
      activePending.status === PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH
        ? PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH
        : PENDING_BUY_NOW_STATUS.PENDING_ADD,
    ownerKey: activePending.ownerKey || ownerKey || null,
  };
  savePendingBuyNow(currentPending);
  setCartSyncError?.(null);

  try {
    const safePendingVariant =
      currentPending.variant && !isRawUuidSkuLabel(currentPending.variant)
        ? currentPending.variant
        : '';
    const safePendingSkuCode =
      currentPending.skuCode && !isUuidString(currentPending.skuCode)
        ? currentPending.skuCode
        : '';
    saveItemMeta(currentPending.sku_id, {
      image: currentPending.image || '',
      shopName: currentPending.shopName || '',
      variant: safePendingVariant,
      ...(safePendingSkuCode ? { skuCode: safePendingSkuCode } : {}),
    });

    // Pha 1: chỉ gọi POST /cart/items khi chưa xác nhận thêm thành công trên BE
    if (currentPending.status !== PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH) {
      const addRes = await cartApi.addItem(
        {
          product_id: currentPending.product_id,
          sku_id: currentPending.sku_id,
          quantity: currentPending.quantity,
          price: currentPending.price,
        },
        currentPending.idempotencyKey
      );

      if (!isSessionActive()) {
        return { synced: false, hasPending: Boolean(getPendingBuyNow()), stale: true };
      }

      const addedData = addRes?.data || {};
      const syncedCartId = addedData.cart_id || currentPending.syncedCartId || null;
      const syncedItemId = addedData.item_id
        ? String(addedData.item_id)
        : currentPending.syncedItemId || null;

      // Đọc lại bản ghi mới nhất từ storage sau await POST để không ghi đè ownerKey vừa được promote (email -> user.id)
      const latestStored = getPendingBuyNow();
      const activeOwnerNow =
        typeof getActiveOwnerKey === 'function' ? getActiveOwnerKey() : ownerKey;
      const isSamePendingIntent = Boolean(
        latestStored &&
          (!currentPending.idempotencyKey ||
            latestStored.idempotencyKey === currentPending.idempotencyKey) &&
          String(latestStored.product_id) === String(currentPending.product_id) &&
          String(latestStored.sku_id) === String(currentPending.sku_id)
      );
      const promotedOwnerKey = isSamePendingIntent
        ? activeOwnerNow || latestStored.ownerKey || currentPending.ownerKey || null
        : activeOwnerNow || currentPending.ownerKey || null;

      currentPending = {
        ...currentPending,
        ownerKey: promotedOwnerKey,
        status: PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH,
        syncedCartId,
        syncedItemId,
      };
      // Lưu trạng thái đã thêm thành công trước khi gọi GET /cart (phục hồi cả khi reload/retry)
      savePendingBuyNow(currentPending);

      if (syncedCartId) {
        setCartId?.(syncedCartId);
      }
    }

    // Pha 2: tải lại giỏ từ BE và khôi phục selection theo item_id thực tế từ server
    const cartRes = await cartApi.getCart();
    if (!isSessionActive()) {
      return { synced: false, hasPending: Boolean(getPendingBuyNow()), stale: true };
    }

    const remoteItems = Array.isArray(cartRes?.data?.items) ? cartRes.data.items : [];
    const finalCartId = cartRes?.data?.cart_id || currentPending.syncedCartId || null;

    const normalizedItems = remoteItems.map((item) => {
      const matchesPending =
        (currentPending.syncedItemId && String(item.id) === String(currentPending.syncedItemId)) ||
        (item.productId === String(currentPending.product_id) &&
          item.skuId === String(currentPending.sku_id));

      if (!matchesPending) return item;
      return {
        ...item,
        variant:
          item.variant && item.variant !== 'Tiêu chuẩn'
            ? item.variant
            : currentPending.variant || item.variant,
      };
    });

    // Ưu tiên khớp theo syncedItemId (ID thực tế từ POST /cart/items);
    // chỉ fallback theo cặp (product_id, sku_id) khi syncedItemId không khớp (spec §3.1-3.2: mỗi SKU là 1 item trong giỏ).
    const targetItem =
      (currentPending.syncedItemId
        ? normalizedItems.find((i) => String(i.id) === String(currentPending.syncedItemId))
        : null) ||
      normalizedItems.find(
        (i) =>
          i.productId === String(currentPending.product_id) &&
          i.skuId === String(currentPending.sku_id)
      );

    setCartId?.(finalCartId);
    setItems?.(normalizedItems);

    if (!targetItem) {
      setSelectedIds?.((prev) => {
        const availableSet = new Set(
          normalizedItems.filter((i) => i.available !== false).map((i) => i.id)
        );
        return Array.isArray(prev) ? prev.filter((id) => availableSet.has(id)) : [];
      });
      const missingMsg =
        'Chưa tìm thấy sản phẩm Mua ngay trong giỏ hàng trên hệ thống. Vui lòng thử đồng bộ lại.';
      setCartSyncError?.(missingMsg);
      return {
        synced: false,
        hasPending: Boolean(getPendingBuyNow()),
        status: currentPending.status,
        itemMissingInCart: true,
        error: missingMsg,
      };
    }

    setSelectedIds?.((prev) => {
      const availableSet = new Set(
        normalizedItems.filter((i) => i.available !== false).map((i) => i.id)
      );
      const preserved = Array.isArray(prev) ? prev.filter((id) => availableSet.has(id)) : [];
      if (availableSet.has(targetItem.id) && !preserved.includes(targetItem.id)) {
        return [targetItem.id, ...preserved];
      }
      return preserved.length > 0
        ? preserved
        : availableSet.has(targetItem.id)
          ? [targetItem.id]
          : Array.from(availableSet);
    });

    // Chỉ xóa pending sau khi đã xác nhận getCart chứa targetItem và khôi phục selection thành công
    syncCheckoutIntentServerItem({
      productId: currentPending.product_id,
      skuId: currentPending.sku_id,
      itemId: targetItem.id || currentPending.syncedItemId || null,
      ownerKey,
    });
    clearPendingBuyNow();
    if (rawGuestItems.length > 0) {
      clearStoredGuestCart();
    }
    setCartSyncError?.(null);

    return {
      synced: true,
      hasPending: false,
      cartId: finalCartId,
      itemId: targetItem.id || currentPending.syncedItemId || null,
    };
  } catch (err) {
    if (!isSessionActive() || isCancellation(err)) {
      return {
        synced: false,
        hasPending: Boolean(getPendingBuyNow()),
        stale: !isSessionActive(),
        canceled: isCancellation(err),
      };
    }
    const safeMsg = getSafeErrorMessage(
      err,
      'Không thể đồng bộ sản phẩm Mua ngay vào giỏ hàng. Vui lòng thử đồng bộ lại.'
    );
    setCartSyncError?.(safeMsg);
    return {
      synced: false,
      hasPending: Boolean(getPendingBuyNow()),
      status: currentPending.status,
      error: safeMsg,
    };
  }
};

const isAnonymousAuthMarker = (key) =>
  !key || key === '__authenticated__' || key === '__token__';

const normalizeEmailKey = (email) =>
  typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : null;

/**
 * Chuẩn hóa thông tin định danh phiên từ AuthContext (nguồn sự thật chính) hoặc fallback token.
 * Phân biệt rõ canonical user ID với marker email tạm khi profile chưa tải xong.
 */
export const deriveCartAuthIdentity = (authContext, hasToken = false) => {
  if (authContext) {
    const isAuthed =
      authContext.isAuthenticated !== undefined
        ? Boolean(authContext.isAuthenticated)
        : Boolean(authContext.user);
    if (!isAuthed) {
      return { ownerKey: null, email: null, isUserId: false };
    }
    const rawId = authContext.user?.id || authContext.user?.user_id || null;
    const email = normalizeEmailKey(authContext.user?.email);
    if (rawId) {
      return { ownerKey: String(rawId), email, isUserId: true };
    }
    if (email) {
      return { ownerKey: `email:${email}`, email, isUserId: false };
    }
    return { ownerKey: '__authenticated__', email: null, isUserId: false };
  }
  return hasToken
    ? { ownerKey: '__token__', email: null, isUserId: false }
    : { ownerKey: null, email: null, isUserId: false };
};

/**
 * Chuẩn hóa khóa định danh phiên từ AuthContext (nguồn sự thật chính) hoặc fallback token.
 */
export const deriveCartAuthOwnerKey = (authContext, hasToken = false) =>
  deriveCartAuthIdentity(authContext, hasToken).ownerKey;

/**
 * Điều phối vòng đời đồng bộ giỏ hàng theo phiên người dùng:
 * - Epoch tăng mỗi khi logout hoặc chuyển tài khoản để vô hiệu hóa mọi callback bất đồng bộ cũ.
 * - Single-flight protection trong cùng một phiên người dùng (kể cả khi nâng cấp từ email tạm lên user ID).
 */
export const createCartSessionCoordinator = ({
  cartApi,
  refreshCart,
  setCartId,
  setItems,
  setSelectedIds,
  setError,
  setCartSyncError,
  clearDebounceTimers,
  isMounted = () => true,
}) => {
  let epoch = 0;
  let activeOwnerKey = undefined;
  let activeOwnerEmail = null;
  let activeHasUserId = false;
  let pendingSyncPromise = null;
  let pendingSyncOwner = null;
  let interruptedEpoch = null;
  let interruptedOwner = null;
  let needsRetryEpoch = null;
  let needsRetryOwner = null;
  let retryAfterPending = false;

  const clearRetryFlags = () => {
    interruptedEpoch = null;
    interruptedOwner = null;
    needsRetryEpoch = null;
    needsRetryOwner = null;
    retryAfterPending = false;
  };

  const isSessionActive = (expectedEpoch, expectedOwner) =>
    Boolean(isMounted()) && epoch === expectedEpoch && activeOwnerKey === expectedOwner;

  const markSyncInterrupted = () => {
    if (!activeOwnerKey || !pendingSyncPromise) return;
    interruptedEpoch = epoch;
    interruptedOwner = activeOwnerKey;
  };

  const resetState = ({ clearStorage = true } = {}) => {
    clearDebounceTimers?.();
    clearRetryFlags();
    pendingSyncPromise = null;
    pendingSyncOwner = null;
    setItems?.([]);
    setSelectedIds?.([]);
    setCartId?.(null);
    setError?.(null);
    setCartSyncError?.(null);
    if (clearStorage) {
      clearPendingBuyNow();
      clearStoredGuestCart();
      clearCheckoutIntent();
      cartApi?.clearCart?.().catch(() => {});
    }
  };

  const promotePendingOwner = (prevOwner, nextOwner) => {
    const existing = getPendingBuyNow();
    if (existing && (!existing.ownerKey || existing.ownerKey === prevOwner)) {
      savePendingBuyNow({ ...existing, ownerKey: nextOwner });
    }
  };

  const syncCurrentSession = (ownerOverride = activeOwnerKey) => {
    const targetOwner = ownerOverride;
    if (!targetOwner) {
      return Promise.resolve({ synced: false, hasPending: false });
    }
    if (pendingSyncPromise && pendingSyncOwner === targetOwner) {
      return pendingSyncPromise;
    }

    const requestEpoch = epoch;
    const requestOwner = targetOwner;
    pendingSyncOwner = requestOwner;
    let lastResult = null;

    const promise = syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: requestOwner,
      getActiveOwnerKey: () => activeOwnerKey,
      // Kiểm tra epoch và mounted; đồng thời chấp nhận khi cùng phiên vừa nâng từ marker tạm lên canonical user ID
      isSessionActive: () =>
        Boolean(isMounted()) &&
        epoch === requestEpoch &&
        (activeOwnerKey === requestOwner || pendingSyncOwner === activeOwnerKey),
      refreshCart: () => refreshCart?.(requestEpoch, activeOwnerKey),
      setCartId,
      setItems,
      setSelectedIds,
      setCartSyncError,
    })
      .then((result) => {
        lastResult = result;
        if (epoch === requestEpoch && (activeOwnerKey === requestOwner || pendingSyncOwner === activeOwnerKey)) {
          if (result?.stale || result?.canceled) {
            needsRetryEpoch = requestEpoch;
            needsRetryOwner = activeOwnerKey;
          } else {
            needsRetryEpoch = null;
            needsRetryOwner = null;
          }
        }
        return result;
      })
      .finally(() => {
        if (pendingSyncPromise === promise) {
          const shouldRetry =
            retryAfterPending &&
            Boolean(lastResult?.stale || lastResult?.canceled) &&
            Boolean(isMounted()) &&
            epoch === requestEpoch &&
            activeOwnerKey !== null &&
            activeOwnerKey !== undefined;
          pendingSyncPromise = null;
          pendingSyncOwner = null;
          if (shouldRetry) {
            clearRetryFlags();
            syncCurrentSession(activeOwnerKey);
          }
        }
      });

    pendingSyncPromise = promise;
    return promise;
  };

  const handleAuthTransition = (nextOwnerKey, nextMeta = {}) => {
    const normalizedNext = nextOwnerKey ? String(nextOwnerKey) : null;
    const nextEmail = normalizeEmailKey(nextMeta?.email);
    const nextHasUserId =
      typeof nextMeta?.isUserId === 'boolean'
        ? nextMeta.isUserId
        : Boolean(
            normalizedNext &&
              !isAnonymousAuthMarker(normalizedNext) &&
              !normalizedNext.startsWith('email:')
          );
    const prev = activeOwnerKey;

    if (prev === normalizedNext) {
      if (nextEmail && activeOwnerEmail !== nextEmail) {
        activeOwnerEmail = nextEmail;
      }
      if (nextHasUserId && !activeHasUserId) {
        activeHasUserId = true;
      }
      if (!normalizedNext) {
        return null;
      }
      const wasInterrupted =
        interruptedOwner === normalizedNext && interruptedEpoch === epoch;
      const needsRetry =
        needsRetryOwner === normalizedNext && needsRetryEpoch === epoch;
      if (pendingSyncPromise && pendingSyncOwner === normalizedNext) {
        if (wasInterrupted) {
          retryAfterPending = true;
          interruptedOwner = null;
          interruptedEpoch = null;
        }
        return pendingSyncPromise;
      }
      if (wasInterrupted || needsRetry) {
        clearRetryFlags();
        return syncCurrentSession(normalizedNext);
      }
      return null;
    }

    if (!normalizedNext) {
      const wasAuthenticated = prev !== undefined && prev !== null;
      epoch += 1;
      activeOwnerKey = null;
      activeOwnerEmail = null;
      activeHasUserId = false;
      clearRetryFlags();
      // Chỉ xóa state/storage khi thực sự logout từ phiên đã đăng nhập; giữ nguyên giỏ hàng guest khi mới mở/reload trang.
      if (wasAuthenticated) {
        resetState({ clearStorage: true });
      } else {
        clearDebounceTimers?.();
        pendingSyncPromise = null;
        pendingSyncOwner = null;
        setError?.(null);
        setCartSyncError?.(null);
      }
      return null;
    }

    // Nâng cấp định danh của CÙNG một tài khoản: marker ẩn danh hoặc email tạm -> canonical user.id (cùng email)
    const isAnonymousUpgrade =
      prev !== undefined && prev !== null && isAnonymousAuthMarker(prev);
    const isEmailToUserIdUpgrade =
      prev !== undefined &&
      prev !== null &&
      !activeHasUserId &&
      Boolean(activeOwnerEmail) &&
      nextHasUserId &&
      Boolean(nextEmail) &&
      nextEmail === activeOwnerEmail;

    if (isEmailToUserIdUpgrade || (isAnonymousUpgrade && pendingSyncPromise)) {
      promotePendingOwner(prev, normalizedNext);
      promoteCheckoutIntentOwner(prev, normalizedNext);
      activeOwnerKey = normalizedNext;
      activeOwnerEmail = nextEmail || activeOwnerEmail;
      activeHasUserId = nextHasUserId || activeHasUserId;
      if (pendingSyncPromise) {
        pendingSyncOwner = normalizedNext;
        return pendingSyncPromise;
      }
      return null;
    }

    const isDirectUserSwitch =
      prev !== undefined &&
      prev !== null &&
      !isAnonymousAuthMarker(prev) &&
      !isAnonymousAuthMarker(normalizedNext) &&
      prev !== normalizedNext;

    if (isDirectUserSwitch) {
      epoch += 1;
      activeOwnerKey = normalizedNext;
      activeOwnerEmail = nextEmail;
      activeHasUserId = nextHasUserId;
      resetState({ clearStorage: false });
      clearPendingBuyNow();
      clearStoredGuestCart();
      clearCheckoutIntent();
      return syncCurrentSession(normalizedNext);
    }

    promoteCheckoutIntentOwner(prev, normalizedNext);
    epoch += 1;
    activeOwnerKey = normalizedNext;
    activeOwnerEmail = nextEmail;
    activeHasUserId = nextHasUserId;
    clearRetryFlags();
    return syncCurrentSession(normalizedNext);
  };

  const handleAuthLogoutEvent = () => {
    epoch += 1;
    activeOwnerKey = null;
    activeOwnerEmail = null;
    activeHasUserId = false;
    resetState({ clearStorage: true });
  };

  return {
    getEpoch: () => epoch,
    getActiveOwnerKey: () => activeOwnerKey,
    isSessionActive,
    markSyncInterrupted,
    syncCurrentSession,
    handleAuthTransition,
    handleAuthLogoutEvent,
  };
};
