import { useState, useEffect, useCallback, useContext, useRef } from 'react';
import { AuthContext } from '../../auth/contexts/AuthContext';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  EMPTY_RECOMMENDATION_META,
  serializeIdList,
  getCurrentRecommendationIdentityKey,
  buildRecommendationCacheKey,
  getCachedRecommendation,
  fetchAndHydrateRecommendations,
} from '../utils/recommendationCache';

export function useRecommendations({
  placement,
  seedSku = null,
  cartSkus = [],
  categoryId = null,
  excludeProductIds = [],
  excludeSkuIds = [],
  limit = 12,
  offset = 0,
  enabled = true,
} = {}) {
  const authContext = useContext(AuthContext);
  const authUserId = String(authContext?.user?.id || authContext?.user?.user_id || '');
  const isAuthenticated = Boolean(authContext?.isAuthenticated);
  const identityKey = getCurrentRecommendationIdentityKey(authUserId);

  const cleanSeed = seedSku ? String(seedSku).trim() : '';
  const cartSkusKey = serializeIdList(cartSkus);
  const excludeProductsKey = serializeIdList(excludeProductIds);
  const excludeSkusKey = serializeIdList(excludeSkuIds);

  const cacheKey = buildRecommendationCacheKey({
    identityKey,
    placement,
    seedSku: cleanSeed,
    categoryId: categoryId || '',
    cartSkusKey,
    excludeProductsKey,
    excludeSkusKey,
    limit,
    offset,
  });

  const initialCached = enabled ? getCachedRecommendation(cacheKey) : null;

  const [items, setItems] = useState(() => initialCached?.items || []);
  const [loading, setLoading] = useState(() => Boolean(enabled) && !initialCached);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [fallbackUsed, setFallbackUsed] = useState(() => Boolean(initialCached?.fallbackUsed));
  const [meta, setMeta] = useState(() => initialCached?.meta || EMPTY_RECOMMENDATION_META);
  const [reloadTick, setReloadTick] = useState(0);

  const hasItemsRef = useRef(Boolean(initialCached?.items?.length));

  useEffect(() => {
    hasItemsRef.current = items.length > 0;
  }, [items]);

  const retry = useCallback(() => {
    setReloadTick((v) => v + 1);
  }, []);

  useEffect(() => {
    const canFetch = Boolean(enabled) && Boolean(placement) && (placement !== 'PDP' || Boolean(cleanSeed));
    if (!canFetch) {
      setItems([]);
      setLoading(false);
      setIsRefreshing(false);
      setError('');
      setFallbackUsed(false);
      setMeta(EMPTY_RECOMMENDATION_META);
      return undefined;
    }

    let active = true;
    const cached = reloadTick === 0 ? getCachedRecommendation(cacheKey) : null;

    if (cached) {
      setItems(cached.items);
      setMeta(cached.meta);
      setFallbackUsed(cached.fallbackUsed);
      setError('');
      setLoading(false);

      if (cached.isFreshPrefetch) {
        setIsRefreshing(false);
        return () => {
          active = false;
        };
      }
      setIsRefreshing(true);
    } else if (hasItemsRef.current) {
      setLoading(false);
      setIsRefreshing(true);
    } else {
      setLoading(true);
      setIsRefreshing(false);
    }
    setError('');

    const parsedCartSkus = cartSkusKey ? cartSkusKey.split(',') : [];
    const parsedExcludeProducts = excludeProductsKey ? excludeProductsKey.split(',') : [];
    const parsedExcludeSkus = excludeSkusKey ? excludeSkusKey.split(',') : [];

    fetchAndHydrateRecommendations({
      cacheKey,
      placement,
      seedSku: cleanSeed || null,
      cartSkus: parsedCartSkus,
      categoryId: categoryId || null,
      excludeProductIds: parsedExcludeProducts,
      excludeSkuIds: parsedExcludeSkus,
      limit,
      offset,
      forceRefresh: reloadTick > 0,
    })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setMeta(res.meta);
        setFallbackUsed(res.fallbackUsed);
        setError('');
        setLoading(false);
        setIsRefreshing(false);
      })
      .catch((err) => {
        if (!active || isCancellation(err) || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
          return;
        }
        if (!hasItemsRef.current) {
          setItems([]);
          setMeta(EMPTY_RECOMMENDATION_META);
          setFallbackUsed(true);
          setError(getSafeErrorMessage(err, 'Không thể tải danh sách gợi ý lúc này.'));
        }
        setLoading(false);
        setIsRefreshing(false);
      });

    return () => {
      active = false;
    };
  }, [
    enabled,
    placement,
    cleanSeed,
    categoryId,
    cartSkusKey,
    excludeProductsKey,
    excludeSkusKey,
    limit,
    offset,
    reloadTick,
    cacheKey,
    authUserId,
    isAuthenticated,
  ]);

  return {
    items,
    loading,
    isRefreshing,
    error,
    fallbackUsed,
    meta,
    retry,
  };
}

export default useRecommendations;
