import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../providers/AuthProvider';
import { appStorage } from '../../../lib/storage';
import { cartApi } from '../services/cart.api';
import { groupCartItemsByShop } from '../services/cart-mapper';
import {
  addGuestCartItem,
  mapGuestCartItems,
  readGuestCart,
  removeGuestCartItem,
  syncGuestCartToServer,
  updateGuestCartItemQuantity,
} from '../services/guest-cart-sync';

export const CART_QUERY_KEY = ['cart'];

export function useCart() {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const userScopeKey = user?.id || user?.user_id || user?.email || 'anon';
  const scopedCartQueryKey = useMemo(
    () => [...CART_QUERY_KEY, isAuthenticated ? userScopeKey : 'guest'],
    [isAuthenticated, userScopeKey]
  );
  const [syncNotice, setSyncNotice] = useState('');
  const [isSyncingGuestCart, setIsSyncingGuestCart] = useState(false);

  const runGuestSync = useCallback(async () => {
    if (!isAuthenticated || userScopeKey === 'anon') return null;
    const pendingItems = await readGuestCart(appStorage);
    if (!pendingItems.length) return null;
    setIsSyncingGuestCart(true);
    try {
      const outcome = await syncGuestCartToServer({
        storage: appStorage,
        ownerKey: userScopeKey,
        addItemApi: cartApi.addItem,
      });
      if (outcome.syncedCount > 0) {
        queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      }
      if (outcome.failedItems.length > 0) {
        const retryableCount = outcome.failedItems.filter((f) => !f.permanent).length;
        setSyncNotice(
          retryableCount > 0
            ? `Có ${retryableCount} sản phẩm trong giỏ hàng tạm chưa thể đồng bộ do lỗi mạng. Bạn có thể bấm thử lại.`
            : `Một số sản phẩm trong giỏ hàng tạm đã hết hàng hoặc ngừng kinh doanh nên không thể thêm vào giỏ.`
        );
      } else {
        setSyncNotice('');
      }
      return outcome;
    } finally {
      setIsSyncingGuestCart(false);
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
    },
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
    syncNotice: isAuthenticated && userScopeKey !== 'anon' ? syncNotice : '',
    clearSyncNotice: () => setSyncNotice(''),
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
