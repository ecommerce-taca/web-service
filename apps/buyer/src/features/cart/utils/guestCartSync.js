import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  getPendingBuyNow,
  savePendingBuyNow,
  clearPendingBuyNow,
  saveItemMeta,
} from '../services/cart.api';

export const PENDING_BUY_NOW_STATUS = Object.freeze({
  PENDING_ADD: 'PENDING_ADD',
  ADDED_NEEDS_REFRESH: 'ADDED_NEEDS_REFRESH',
});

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
  if (!rawPending) {
    setCartSyncError?.(null);
    await refreshCart?.();
    return { synced: false, hasPending: false };
  }

  // Kiểm tra ownership: không đồng bộ bản ghi pending thuộc tài khoản khác
  if (rawPending.ownerKey && ownerKey && rawPending.ownerKey !== ownerKey) {
    clearPendingBuyNow();
    if (!isSessionActive()) {
      return { synced: false, hasPending: false, stale: true };
    }
    setCartSyncError?.(null);
    await refreshCart?.();
    return { synced: false, hasPending: false, clearedForeignPending: true };
  }

  let currentPending = {
    ...rawPending,
    status:
      rawPending.status === PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH
        ? PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH
        : PENDING_BUY_NOW_STATUS.PENDING_ADD,
    ownerKey: rawPending.ownerKey || ownerKey || null,
  };
  savePendingBuyNow(currentPending);
  setCartSyncError?.(null);

  try {
    saveItemMeta(currentPending.sku_id, {
      image: currentPending.image || '',
      shopName: currentPending.shopName || '',
      variant: currentPending.variant || '',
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
    clearPendingBuyNow();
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

  const isSessionActive = (expectedEpoch, expectedOwner) =>
    Boolean(isMounted()) && epoch === expectedEpoch && activeOwnerKey === expectedOwner;

  const resetState = ({ clearStorage = true } = {}) => {
    clearDebounceTimers?.();
    pendingSyncPromise = null;
    pendingSyncOwner = null;
    setItems?.([]);
    setSelectedIds?.([]);
    setCartId?.(null);
    setError?.(null);
    setCartSyncError?.(null);
    if (clearStorage) {
      clearPendingBuyNow();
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
    }).finally(() => {
      if (pendingSyncPromise === promise) {
        pendingSyncPromise = null;
        pendingSyncOwner = null;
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
      return null;
    }

    if (!normalizedNext) {
      const wasAuthenticated = prev !== undefined && prev !== null;
      epoch += 1;
      activeOwnerKey = null;
      activeOwnerEmail = null;
      activeHasUserId = false;
      // Chỉ xóa pendingBuyNow khi thực sự logout từ phiên đã đăng nhập; giữ nguyên khi guest mới mở/reload trang.
      resetState({ clearStorage: wasAuthenticated });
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
      return syncCurrentSession(normalizedNext);
    }

    epoch += 1;
    activeOwnerKey = normalizedNext;
    activeOwnerEmail = nextEmail;
    activeHasUserId = nextHasUserId;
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
    syncCurrentSession,
    handleAuthTransition,
    handleAuthLogoutEvent,
  };
};
