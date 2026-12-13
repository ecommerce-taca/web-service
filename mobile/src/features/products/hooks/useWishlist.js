import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../providers/AuthProvider';
import { favoritesApi } from '../services/favorites.api';

const WISHLIST_QUERY_KEY = ['wishlist', 'ids'];

export function useWishlist() {
  const queryClient = useQueryClient();
  const { isAuthenticated, requireAuth } = useAuth();

  const { data: favoriteIds = [] } = useQuery({
    queryKey: WISHLIST_QUERY_KEY,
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
      await queryClient.cancelQueries({ queryKey: WISHLIST_QUERY_KEY });
      const previous = queryClient.getQueryData(WISHLIST_QUERY_KEY) || [];
      const next = nextLiked
        ? Array.from(new Set([...previous.map(String), id]))
        : previous.map(String).filter((item) => item !== id);
      queryClient.setQueryData(WISHLIST_QUERY_KEY, next);
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(WISHLIST_QUERY_KEY, context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: WISHLIST_QUERY_KEY });
    },
  });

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
          toggleMutation.mutate({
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
    [likedSet, requireAuth, toggleMutation]
  );

  return {
    likedSet,
    isLiked,
    toggleWishlist,
    isUpdating: toggleMutation.isPending,
  };
}
