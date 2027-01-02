import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../providers/AuthProvider';
import { getUserScopeKey } from '../../../providers/auth-session';
import { catalogApi } from '../../home/services/catalog.api';
import { mobileRecommendationApi } from '../services/recommendation.api';
import { isProductUnavailableForRecommendation } from '../utils/recommendation-helpers';

export function useMobileRecommendations({
  placement,
  seedSku = null,
  cartSkus = [],
  categoryId = null,
  excludeProductIds = [],
  excludeSkuIds = [],
  limit = 12,
  enabled = true,
  fallbackToCatalog = false,
} = {}) {
  const { user } = useAuth();
  const userScopeKey = getUserScopeKey(user);

  const normalizedCartSkus = useMemo(
    () =>
      Array.from(
        new Set(
          (Array.isArray(cartSkus) ? cartSkus : [])
            .map((s) => String(s ?? '').trim())
            .filter(Boolean)
        )
      ).slice(0, 20),
    [cartSkus]
  );

  const excludeProdKey = useMemo(
    () => (excludeProductIds || []).map(String).sort().join(','),
    [excludeProductIds]
  );
  const excludeSkuKey = useMemo(
    () => (excludeSkuIds || []).map(String).sort().join(','),
    [excludeSkuIds]
  );
  const cartSkusKey = normalizedCartSkus.join(',');

  const isQueryEnabled = Boolean(
    enabled &&
      placement &&
      (placement !== 'PDP' || Boolean(String(seedSku || '').trim()))
  );

  const query = useQuery({
    queryKey: [
      'recommendations',
      placement,
      userScopeKey,
      String(seedSku || ''),
      cartSkusKey,
      String(categoryId || ''),
      excludeProdKey,
      excludeSkuKey,
      limit,
    ],
    queryFn: async ({ signal }) => {
      try {
        const res = await mobileRecommendationApi.getHydratedRecommendations(
          {
            placement,
            seedSku,
            cartSkus: normalizedCartSkus,
            categoryId,
            excludeProductIds,
            excludeSkuIds,
            limit,
          },
          { signal }
        );
        if (Array.isArray(res?.items) && res.items.length > 0) {
          return {
            items: res.items,
            requestId: res.requestId || '',
            source: 'recommendation',
          };
        }
      } catch (err) {
        if (
          err?.name === 'AbortError' ||
          err?.name === 'CanceledError' ||
          err?.code === 'ERR_CANCELED'
        ) {
          throw err;
        }
        // Fallback xuống catalog (HOME) hoặc ẩn nhẹ nhàng (PDP/CART) khi recommendation-service chưa sẵn sàng
      }

      if (fallbackToCatalog) {
        const catalogItems = await catalogApi.getFeaturedProducts({ limit });
        const filtered = (Array.isArray(catalogItems) ? catalogItems : []).filter(
          (p) => !isProductUnavailableForRecommendation(p)
        );
        return {
          items: filtered.slice(0, limit),
          requestId: '',
          source: 'catalog_fallback',
        };
      }

      return { items: [], requestId: '', source: 'empty' };
    },
    enabled: isQueryEnabled,
    staleTime: 60_000,
    retry: 1,
  });

  return {
    items: query.data?.items || [],
    requestId: query.data?.requestId || '',
    source: query.data?.source || 'empty',
    isLoading: query.isLoading,
    isRefetching: query.isRefetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
