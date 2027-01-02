import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../providers/AuthProvider';
import { appStorage } from '../../../lib/storage';
import { cartApi } from '../services/cart.api';
import { groupCartItemsByShop } from '../services/cart-mapper';
import {
  addGuestCartItem,
  getPendingGuestCartSync,
  mapGuestCartItems,
  readGuestCart,
  removeGuestCartItem,
  syncGuestCartToServer,
  updateGuestCartItemQuantity,
} from '../services/guest-cart-sync';

export const CART_QUERY_KEY = ['cart'];

// Chia sẻ trạng thái đồng bộ giỏ tạm giữa mọi instance useCart() (Tabs, Cart, Checkout)
let sharedSyncNotice = { scope: '', message: '', canRetry: false };
const syncNoticeListeners = new Set();
let sharedSyncingScope = '';
const syncingScopeListeners = new Set();

const publishSyncNotice = (next) => {
  sharedSyncNotice = next;
  syncNoticeListeners.forEach((listener) => listener(next));
};

const publishSyncingScope = (nextScope) => {
  sharedSyncingScope = nextScope;
  syncingScopeListeners.forEach((listener) => listener(nextScope));
};

export function useCart() {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const userScopeKey = user?.id || user?.user_id || user?.email || 'anon';
  const scopedCartQueryKey = useMemo(
    () => [...CART_QUERY_KEY, isAuthenticated ? userScopeKey : 'guest'],
    [isAuthenticated, userScopeKey]
  );
  const [noticeState, setNoticeState] = useState(() => sharedSyncNotice);
  const [syncingScope, setSyncingScope] = useState(() => sharedSyncingScope);
  const isSyncingGuestCart = Boolean(
    isAuthenticated && syncingScope && syncingScope === userScopeKey
  );

  useEffect(() => {
    const listener = (next) => setNoticeState(next);
    const syncingListener = (nextScope) => setSyncingScope(nextScope);
    syncNoticeListeners.add(listener);
    syncingScopeListeners.add(syncingListener);
    return () => {
      syncNoticeListeners.delete(listener);
      syncingScopeListeners.delete(syncingListener);
    };
  }, []);

  const clearSyncNotice = useCallback(() => {
    publishSyncNotice({ scope: '', message: '', canRetry: false });
  }, []);

  const runGuestSync = useCallback(async () => {
    if (!isAuthenticated || userScopeKey === 'anon') return null;
    const activeSync = getPendingGuestCartSync(userScopeKey);
    if (activeSync) {
      publishSyncingScope(userScopeKey);
      try {
        return await activeSync;
      } finally {
        if (sharedSyncingScope === userScopeKey) {
          publishSyncingScope('');
        }
      }
    }
    const pendingItems = await readGuestCart(appStorage);
    if (!pendingItems.length) {
      if (sharedSyncNotice.scope === userScopeKey && sharedSyncNotice.canRetry) {
        publishSyncNotice({ scope: '', message: '', canRetry: false });
      }
      return null;
    }
    publishSyncingScope(userScopeKey);
    try {
      const outcome = await syncGuestCartToServer({
        storage: appStorage,
        ownerKey: userScopeKey,
        addItemApi: cartApi.addItem,
        getCartApi: cartApi.getCart,
      });
      if (outcome.syncedCount > 0) {
        await queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      }
      if (outcome.failedItems.length > 0) {
        const retryableCount = outcome.failedItems.filter((f) => !f.permanent).length;
        const hasLimitError = outcome.failedItems.some(
          (f) => f.code === 'CART_TOO_MANY_ITEMS' || f.code === 'CART_MAX_QUANTITY'
        );
        publishSyncNotice({
          scope: userScopeKey,
          canRetry: retryableCount > 0,
          message:
            retryableCount > 0
              ? `Có ${retryableCount} sản phẩm trong giỏ hàng tạm chưa thể đồng bộ do lỗi mạng. Bạn có thể bấm thử lại.`
              : hasLimitError
                ? 'Một số sản phẩm trong giỏ hàng tạm vượt giới hạn số lượng giỏ hàng nên không thể đồng bộ thêm.'
                : 'Một số sản phẩm trong giỏ hàng tạm đã hết hàng hoặc ngừng kinh doanh nên không thể thêm vào giỏ.',
        });
      } else {
        publishSyncNotice({ scope: '', message: '', canRetry: false });
      }
      return outcome;
    } finally {
      if (sharedSyncingScope === userScopeKey) {
        publishSyncingScope('');
      }
    }
  }, [isAuthenticated, userScopeKey, queryClient]);

  useEffect(() => {
    if (!isAuthenticated || userScopeKey === 'anon') {
      return undefined;
    }
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (!cancelled) return runGuestSync();
        return null;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, userScopeKey, runGuestSync]);

  const cartQuery = useQuery({
    queryKey: scopedCartQueryKey,
    queryFn: async ({ signal }) => {
      if (!isAuthenticated) {
        const rawGuest = await readGuestCart(appStorage);
        const mapped = mapGuestCartItems(rawGuest);
        return {
          cartId: null,
          items: mapped,
          itemCount: mapped.length,
          isGuestCart: true,
        };
      }
      const inflightSync = getPendingGuestCartSync(userScopeKey);
      if (inflightSync) {
        await inflightSync.catch(() => {});
      } else {
        const pendingGuest = await readGuestCart(appStorage);
        if (pendingGuest.length > 0) {
          await runGuestSync().catch(() => {});
        }
      }
      return cartApi.getCart({ signal });
    },
    staleTime: 30 * 1000,
  });

  const items = useMemo(
    () => (Array.isArray(cartQuery.data?.items) ? cartQuery.data.items : []),
    [cartQuery.data]
  );

  const groups = useMemo(() => groupCartItemsByShop(items), [items]);

  const totalBadgeCount = useMemo(
    () => items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    [items]
  );

  const addItemMutation = useMutation({
    mutationFn: (payload) => {
      const { _idempotencyKey, ...body } = payload || {};
      if (!isAuthenticated) {
        return addGuestCartItem(appStorage, body);
      }
      return cartApi.addItem(body, { idempotencyKey: _idempotencyKey });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY }),
    onError: (err) => {
      if (err?.code === 'CART_VERSION_CONFLICT' || err?.status === 409) {
        queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      }
    },
  });

  const updateQuantityMutation = useMutation({
    mutationFn: ({ itemId, quantity }) => {
      if (!isAuthenticated) {
        return updateGuestCartItemQuantity(appStorage, itemId, quantity);
      }
      return cartApi.updateItemQuantity(itemId, quantity);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
    },
    onError: (err) => {
      if (
        err?.code === 'CART_VERSION_CONFLICT' ||
        err?.code === 'CART_ITEM_NOT_FOUND' ||
        err?.status === 409 ||
        err?.status === 404
      ) {
        queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      }
    },
  });

  const removeItemMutation = useMutation({
    mutationFn: (itemId) => {
      if (!isAuthenticated) {
        return removeGuestCartItem(appStorage, itemId);
      }
      return cartApi.removeItem(itemId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
    },
    onError: (err) => {
      if (
        err?.code === 'CART_VERSION_CONFLICT' ||
        err?.code === 'CART_ITEM_NOT_FOUND' ||
        err?.status === 409 ||
        err?.status === 404
      ) {
        queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      }
    },
  });

  return {
    cartId: cartQuery.data?.cartId || null,
    isGuestCart: !isAuthenticated,
    items,
    groups,
    totalBadgeCount,
    isLoading: cartQuery.isLoading,
    isRefetching: cartQuery.isRefetching,
    isError: cartQuery.isError,
    error: cartQuery.error,
    refetch: cartQuery.refetch,
    syncNotice:
      isAuthenticated &&
      userScopeKey !== 'anon' &&
      noticeState.scope === userScopeKey
        ? noticeState.message
        : '',
    syncNoticeCanRetry:
      isAuthenticated &&
      userScopeKey !== 'anon' &&
      noticeState.scope === userScopeKey
        ? Boolean(noticeState.canRetry)
        : false,
    clearSyncNotice,
    isSyncingGuestCart,
    retryGuestSync: runGuestSync,
    addItem: addItemMutation.mutateAsync,
    updateQuantity: updateQuantityMutation.mutateAsync,
    removeItem: removeItemMutation.mutateAsync,
    isAdding: addItemMutation.isPending,
    isUpdating: updateQuantityMutation.isPending,
    isRemoving: removeItemMutation.isPending,
  };
}
