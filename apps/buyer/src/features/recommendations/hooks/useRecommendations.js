import { useState, useEffect, useCallback, useContext } from 'react';
import { AuthContext } from '../../auth/contexts/AuthContext';
import { productApi } from '../../products/services/product.api';
import { normalizeProductList } from '../../../../../../shared/utils/adapters/product.adapter';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { recommendationApi } from '../services/recommendation.api';
import { mergeHydratedRecommendations } from '../utils/recommendationHelpers';

const EMPTY_META = Object.freeze({
  experimentId: null,
  variant: 'A',
  modelVersion: '',
  requestId: '',
});

const serializeIdList = (ids) =>
  Array.isArray(ids)
    ? ids.map((id) => String(id ?? '').trim()).filter(Boolean).sort().join(',')
    : '';

/**
 * Fetches recommendations from Recommendation Service and batch-hydrates them
 * against authoritative Product Catalog data via GET /api/v1/products?product_ids=...
 * Never fabricates fallback products or overwrites authoritative pricing/stock.
 */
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
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [error, setError] = useState('');
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [meta, setMeta] = useState(EMPTY_META);
  const [reloadTick, setReloadTick] = useState(0);
  const authContext = useContext(AuthContext);
  const authUserId = String(authContext?.user?.id || authContext?.user?.user_id || '');
  const isAuthenticated = Boolean(authContext?.isAuthenticated);

  const cartSkusKey = serializeIdList(cartSkus);
  const excludeProductsKey = serializeIdList(excludeProductIds);
  const excludeSkusKey = serializeIdList(excludeSkuIds);

  const retry = useCallback(() => {
    setReloadTick((v) => v + 1);
  }, []);

  useEffect(() => {
    const cleanSeed = seedSku ? String(seedSku).trim() : '';
    const canFetch = Boolean(enabled) && Boolean(placement) && (placement !== 'PDP' || Boolean(cleanSeed));
    if (!canFetch) {
      setItems([]);
      setLoading(false);
      setError('');
      setFallbackUsed(false);
      setMeta(EMPTY_META);
      return undefined;
    }

    const controller = new AbortController();
    let active = true;

    setLoading(true);
    setError('');

    const parsedCartSkus = cartSkusKey ? cartSkusKey.split(',') : [];
    const parsedExcludeProducts = excludeProductsKey ? excludeProductsKey.split(',') : [];
    const parsedExcludeSkus = excludeSkusKey ? excludeSkusKey.split(',') : [];

    recommendationApi
      .getRecommendations(
        {
          placement,
          seedSku: cleanSeed || null,
          cartSkus: parsedCartSkus,
          categoryId: categoryId || null,
          limit: Math.min(50, Math.max(limit, Math.min(limit + 8, 50))),
          offset,
        },
        { signal: controller.signal }
      )
      .then(async (recRes) => {
        if (!active || controller.signal.aborted) return;

        const recItems = Array.isArray(recRes?.items) ? recRes.items : [];
        const nextMeta = recRes?.meta || EMPTY_META;
        const nextFallbackUsed = Boolean(recRes?.fallbackUsed);

        if (recItems.length === 0) {
          setItems([]);
          setMeta(nextMeta);
          setFallbackUsed(nextFallbackUsed);
          setError('');
          setLoading(false);
          return;
        }

        const uniqueProductIds = Array.from(
          new Set(
            recItems
              .map((r) => String(r?.product_id ?? '').trim())
              .filter(Boolean)
              .filter((pid) => !parsedExcludeProducts.includes(pid))
          )
        ).slice(0, 100);

        if (uniqueProductIds.length === 0) {
          setItems([]);
          setMeta(nextMeta);
          setFallbackUsed(nextFallbackUsed);
          setError('');
          setLoading(false);
          return;
        }

        const catalogRes = await productApi.getProducts(
          {
            product_ids: uniqueProductIds,
            size: Math.min(100, uniqueProductIds.length),
          },
          { signal: controller.signal }
        );
        if (!active || controller.signal.aborted) return;

        const rawCatalogItems = catalogRes?.data?.items || catalogRes?.data || [];
        const normalizedCatalog = normalizeProductList(
          Array.isArray(rawCatalogItems) ? rawCatalogItems : []
        );

        const hydrated = mergeHydratedRecommendations({
          recItems,
          catalogProducts: normalizedCatalog,
          excludeProductIds: parsedExcludeProducts,
          excludeSkuIds: parsedExcludeSkus,
          limit,
        });

        setItems(hydrated);
        setMeta(nextMeta);
        setFallbackUsed(nextFallbackUsed);
        setError('');
        setLoading(false);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted || isCancellation(err) || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
          return;
        }
        setItems([]);
        setMeta(EMPTY_META);
        setFallbackUsed(true);
        setError(getSafeErrorMessage(err, 'Không thể tải danh sách gợi ý lúc này.'));
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    enabled,
    placement,
    seedSku,
    categoryId,
    cartSkusKey,
    excludeProductsKey,
    excludeSkusKey,
    limit,
    offset,
    reloadTick,
    authUserId,
    isAuthenticated,
  ]);

  return {
    items,
    loading,
    error,
    fallbackUsed,
    meta,
    retry,
  };
}

export default useRecommendations;
