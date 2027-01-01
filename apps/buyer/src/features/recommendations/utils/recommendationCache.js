import { productApi } from '../../products/services/product.api';
import { normalizeProductList } from '../../../../../../shared/utils/adapters/product.adapter';
import { recommendationApi, getOrCreateDeviceId } from '../services/recommendation.api';
import { mergeHydratedRecommendations } from './recommendationHelpers';

export const EMPTY_RECOMMENDATION_META = Object.freeze({
  experimentId: null,
  variant: 'A',
  modelVersion: '',
  requestId: '',
});

const CACHE_TTL_MS = 45000;
const FRESH_PREFETCH_WINDOW_MS = 8000;
const MAX_CACHE_ENTRIES = 30;
const PREFETCH_DEBOUNCE_MS = 120;

const responseCache = new Map();
const inFlightRequests = new Map();
let prefetchTimer = null;

export const serializeIdList = (ids) =>
  Array.isArray(ids)
    ? ids.map((id) => String(id ?? '').trim()).filter(Boolean).sort().join(',')
    : '';

export const getCurrentRecommendationIdentityKey = (authUserId = '') => {
  const explicitUid = String(authUserId ?? '').trim();
  if (explicitUid) return 'user:' + explicitUid;

  if (typeof localStorage !== 'undefined') {
    try {
      const hasToken = Boolean(localStorage.getItem('taca_access_token'));
      const rawUser = localStorage.getItem('taca_user');
      if (hasToken && rawUser) {
        const parsed = JSON.parse(rawUser);
        const storedId = String(parsed?.id || parsed?.user_id || '').trim();
        if (storedId) return 'user:' + storedId;
      }
    } catch {
      // Ignore storage read errors and fall back to device identity.
    }
  }

  const deviceId = getOrCreateDeviceId();
  return deviceId ? 'dev:' + deviceId : 'guest';
};

export const buildRecommendationCacheKey = ({
  identityKey,
  placement,
  seedSku = '',
  categoryId = '',
  cartSkusKey = '',
  excludeProductsKey = '',
  excludeSkusKey = '',
  limit = 12,
  offset = 0,
}) =>
  [
    identityKey || 'guest',
    String(placement || ''),
    String(seedSku || ''),
    String(categoryId || ''),
    String(cartSkusKey || ''),
    String(excludeProductsKey || ''),
    String(excludeSkusKey || ''),
    String(limit),
    String(offset),
  ].join('|');

export const getCachedRecommendation = (cacheKey) => {
  const entry = responseCache.get(cacheKey);
  if (!entry) return null;
  const ageMs = Date.now() - entry.fetchedAt;
  if (ageMs > CACHE_TTL_MS) {
    responseCache.delete(cacheKey);
    return null;
  }
  return {
    ...entry,
    ageMs,
    isFreshPrefetch: ageMs <= FRESH_PREFETCH_WINDOW_MS,
  };
};

const setCachedRecommendation = (cacheKey, payload) => {
  if (responseCache.size >= MAX_CACHE_ENTRIES && !responseCache.has(cacheKey)) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) responseCache.delete(oldestKey);
  }
  responseCache.set(cacheKey, {
    ...payload,
    fetchedAt: Date.now(),
  });
};

export const fetchAndHydrateRecommendations = async ({
  cacheKey,
  placement,
  seedSku = null,
  cartSkus = [],
  categoryId = null,
  excludeProductIds = [],
  excludeSkuIds = [],
  limit = 12,
  offset = 0,
  forceRefresh = false,
}) => {
  if (!forceRefresh && inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  const cleanSeed = seedSku ? String(seedSku).trim() : '';

  const promise = (async () => {
    const recRes = await recommendationApi.getRecommendations({
      placement,
      seedSku: cleanSeed || null,
      cartSkus,
      categoryId: categoryId || null,
      limit: Math.min(50, Math.max(limit, Math.min(limit + 8, 50))),
      offset,
    });

    const recItems = Array.isArray(recRes?.items) ? recRes.items : [];
    const nextMeta = recRes?.meta || EMPTY_RECOMMENDATION_META;
    const nextFallbackUsed = Boolean(recRes?.fallbackUsed);

    if (recItems.length === 0) {
      const emptyResult = { items: [], meta: nextMeta, fallbackUsed: nextFallbackUsed };
      setCachedRecommendation(cacheKey, emptyResult);
      return emptyResult;
    }

    const uniqueProductIds = Array.from(
      new Set(
        recItems
          .map((r) => String(r?.product_id ?? '').trim())
          .filter(Boolean)
          .filter((pid) => !excludeProductIds.includes(pid))
      )
    ).slice(0, 100);

    if (uniqueProductIds.length === 0) {
      const emptyResult = { items: [], meta: nextMeta, fallbackUsed: nextFallbackUsed };
      setCachedRecommendation(cacheKey, emptyResult);
      return emptyResult;
    }

    const catalogRes = await productApi.getProducts({
      product_ids: uniqueProductIds,
      size: Math.min(100, uniqueProductIds.length),
    });

    const rawCatalogItems = catalogRes?.data?.items || catalogRes?.data || [];
    const normalizedCatalog = normalizeProductList(
      Array.isArray(rawCatalogItems) ? rawCatalogItems : []
    );

    const hydrated = mergeHydratedRecommendations({
      recItems,
      catalogProducts: normalizedCatalog,
      excludeProductIds,
      excludeSkuIds,
      limit,
    });

    const result = {
      items: hydrated,
      meta: nextMeta,
      fallbackUsed: nextFallbackUsed,
    };
    setCachedRecommendation(cacheKey, result);
    return result;
  })();

  inFlightRequests.set(cacheKey, promise);
  promise.finally(() => {
    if (inFlightRequests.get(cacheKey) === promise) {
      inFlightRequests.delete(cacheKey);
    }
  });

  return promise;
};

export const scheduleHomeRecommendationsPrefetch = ({ limit = 15, offset = 0 } = {}) => {
  if (typeof window === 'undefined') return;
  if (prefetchTimer !== null) {
    clearTimeout(prefetchTimer);
  }
  prefetchTimer = setTimeout(() => {
    prefetchTimer = null;
    const identityKey = getCurrentRecommendationIdentityKey();
    const cacheKey = buildRecommendationCacheKey({
      identityKey,
      placement: 'HOME',
      limit,
      offset,
    });
    void fetchAndHydrateRecommendations({
      cacheKey,
      placement: 'HOME',
      limit,
      offset,
      forceRefresh: true,
    }).catch(() => {
      // Background prefetch is best-effort and must never surface errors.
    });
  }, PREFETCH_DEBOUNCE_MS);
};

export const clearRecommendationCache = () => {
  responseCache.clear();
  inFlightRequests.clear();
  if (prefetchTimer !== null) {
    clearTimeout(prefetchTimer);
    prefetchTimer = null;
  }
};
