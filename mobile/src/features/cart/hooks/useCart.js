import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../providers/AuthProvider';
import { cartApi } from '../services/cart.api';
import { groupCartItemsByShop } from '../services/cart-mapper';

export const CART_QUERY_KEY = ['cart'];

export function useCart() {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const userScopeKey = user?.id || user?.user_id || user?.email || 'anon';
  const scopedCartQueryKey = useMemo(() => [...CART_QUERY_KEY, userScopeKey], [userScopeKey]);

  const cartQuery = useQuery({
    queryKey: scopedCartQueryKey,
    queryFn: ({ signal }) => cartApi.getCart({ signal }),
    enabled: isAuthenticated,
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
    mutationFn: ({ itemId, quantity }) => cartApi.updateItemQuantity(itemId, quantity),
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
    mutationFn: (itemId) => cartApi.removeItem(itemId),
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
    items,
    groups,
    totalBadgeCount,
    isLoading: cartQuery.isLoading,
    isRefetching: cartQuery.isRefetching,
    isError: cartQuery.isError,
    error: cartQuery.error,
    refetch: cartQuery.refetch,
    addItem: addItemMutation.mutateAsync,
    updateQuantity: updateQuantityMutation.mutateAsync,
    removeItem: removeItemMutation.mutateAsync,
    isAdding: addItemMutation.isPending,
    isUpdating: updateQuantityMutation.isPending,
    isRemoving: removeItemMutation.isPending,
  };
}
