import { useCallback, useMemo } from 'react';
import { Alert, Platform } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSafeErrorMessage } from '../../../lib/api';
import { useAuth } from '../../../providers/AuthProvider';
import { getUserScopeKey } from '../../../providers/auth-session';
import { favoritesApi } from '../services/favorites.api';

const WISHLIST_QUERY_KEY = ['wishlist', 'ids'];

export function useWishlist() {
  const queryClient = useQueryClient();
  const { isAuthenticated, requireAuth, user } = useAuth();
  const userScopeKey = getUserScopeKey(user);
  const scopedWishlistKey = useMemo(
    () => [...WISHLIST_QUERY_KEY, userScopeKey],
    [userScopeKey]
  );

  const { data: favoriteIds = [] } = useQuery({
    queryKey: scopedWishlistKey,
    queryFn: () => favoritesApi.getFavoriteIds(),
    enabled: isAuthenticated,
    staleTime: 60 * 1000,
  });

  const likedSet = useMemo(
    () => new Set(favoriteIds.map(String)),
    [favoriteIds]
  );

  const toggleMutation = useMutation({
    mutationFn: async ({ productId, nextLiked }) => {
      if (nextLiked) {
        await favoritesApi.addFavorite(productId);
      } else {
        await favoritesApi.removeFavorite(productId);
      }
      return { productId: String(productId), nextLiked };
    },
    onMutate: async ({ productId, nextLiked }) => {
      const id = String(productId);
      await queryClient.cancelQueries({ queryKey: scopedWishlistKey });
      const previous = queryClient.getQueryData(scopedWishlistKey) || [];
      const next = nextLiked
        ? Array.from(new Set([...previous.map(String), id]))
        : previous.map(String).filter((item) => item !== id);
      queryClient.setQueryData(scopedWishlistKey, next);
      return { previous };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(scopedWishlistKey, context.previous);
      }
      const message = getSafeErrorMessage(
        err,
        'Không thể cập nhật danh sách yêu thích lúc này. Vui lòng thử lại.'
      );
      if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
        window.alert(message);
      } else {
        Alert.alert('Không thể cập nhật yêu thích', message);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: scopedWishlistKey });
      queryClient.invalidateQueries({ queryKey: ['account', 'wishlist-products', userScopeKey] });
    },
  });
  const { mutate: mutateWishlist } = toggleMutation;

  const isLiked = useCallback(
    (productId) => likedSet.has(String(productId)),
    [likedSet]
  );

  const toggleWishlist = useCallback(
    (product) => {
      if (!product?.id) return;
      const productId = String(product.id);
      const currentlyLiked = likedSet.has(productId);
      requireAuth(
        () => {
          mutateWishlist({
            productId,
            nextLiked: !currentlyLiked,
          });
        },
        {
          heading: 'Đăng nhập để lưu yêu thích',
          title: product.name || 'Sản phẩm Taca',
          subtitle: 'Lưu sản phẩm yêu thích để đồng bộ trên mọi thiết bị của bạn',
        }
      );
    },
    [likedSet, requireAuth, mutateWishlist]
  );

  return {
    likedSet,
    isLiked,
    toggleWishlist,
    isUpdating: toggleMutation.isPending,
  };
}
