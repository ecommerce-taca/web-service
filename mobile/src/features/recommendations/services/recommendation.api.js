import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import { appStorage, STORAGE_KEYS, tokenStorage } from '../../../lib/storage';
import {
  normalizeCatalogCard,
  sanitizeCatalogQueryParams,
} from '../../home/services/catalog-mapper';
import {
  MAX_TELEMETRY_BATCH_SIZE,
  buildRecommendationQueryParams,
  createRecommendationUuid,
  mergeHydratedRecommendations,
  sanitizeTelemetryEvent,
} from '../utils/recommendation-helpers';

let cachedDeviceId = '';

export const getOrCreateMobileDeviceId = async () => {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const stored = await appStorage.getJSON(STORAGE_KEYS.REC_DEVICE_ID, '');
    if (typeof stored === 'string' && stored.length >= 8 && stored.length <= 128) {
      cachedDeviceId = stored;
      return cachedDeviceId;
    }
    const generated = createRecommendationUuid();
    cachedDeviceId = generated;
    await appStorage.setJSON(STORAGE_KEYS.REC_DEVICE_ID, generated);
    return generated;
  } catch {
    if (!cachedDeviceId) cachedDeviceId = createRecommendationUuid();
    return cachedDeviceId;
  }
};

const buildIdentityHeaders = async () => {
  const accessToken = await tokenStorage.getAccessToken();
  if (accessToken) return {};
  const deviceId = await getOrCreateMobileDeviceId();
  return deviceId ? { 'X-Device-ID': deviceId } : {};
};

export const mobileRecommendationApi = {
  getRecommendations: async (rawParams = {}, options = {}) => {
    const params = buildRecommendationQueryParams(rawParams);
    if (!params || isMockMode()) {
      return {
        items: [],
        fallbackUsed: true,
        meta: { experimentId: null, variant: 'A', modelVersion: '', requestId: '' },
      };
    }

    const headers = await buildIdentityHeaders();
    const res = await apiClient.get('/recommendations', {
      params,
      headers,
      ...(options.signal ? { signal: options.signal } : {}),
    });

    const data = res?.data && typeof res.data === 'object' ? res.data : {};
    const meta = res?.meta && typeof res.meta === 'object' ? res.meta : {};
    return {
      items: Array.isArray(data.items) ? data.items : [],
      fallbackUsed: Boolean(data.fallback_used),
      meta: {
        experimentId: meta.experiment_id ?? null,
        variant: typeof meta.variant === 'string' ? meta.variant : 'A',
        modelVersion: typeof meta.model_version === 'string' ? meta.model_version : '',
        requestId: typeof meta.request_id === 'string' ? meta.request_id : '',
      },
    };
  },

  getHydratedRecommendations: async (
    {
      placement,
      seedSku = null,
      cartSkus = [],
      categoryId = null,
      excludeProductIds = [],
      excludeSkuIds = [],
      limit = 12,
    } = {},
    { signal } = {}
  ) => {
    const recRes = await mobileRecommendationApi.getRecommendations(
      { placement, seedSku, cartSkus, categoryId, limit: Math.min(50, limit + 4) },
      { signal }
    );
    const recItems = recRes.items || [];
    if (recItems.length === 0) {
      return {
        items: [],
        requestId: recRes.meta.requestId,
        fallbackUsed: recRes.fallbackUsed,
      };
    }

    const productIds = Array.from(
      new Set(recItems.map((it) => String(it?.product_id ?? '').trim()).filter(Boolean))
    ).slice(0, 100);

    if (productIds.length === 0) {
      return {
        items: [],
        requestId: recRes.meta.requestId,
        fallbackUsed: recRes.fallbackUsed,
      };
    }

    const catalogRes = await apiClient.get('/products', {
      params: sanitizeCatalogQueryParams({
        product_ids: productIds,
        size: productIds.length,
      }),
      ...(signal ? { signal } : {}),
    });
    const payload = unwrapApiResponse(catalogRes);
    const rawList = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : [];
    const catalogCards = rawList.map(normalizeCatalogCard);

    const hydrated = mergeHydratedRecommendations({
      recItems,
      catalogCards,
      excludeProductIds,
      excludeSkuIds,
      limit,
    });

    return {
      items: hydrated,
      requestId: recRes.meta.requestId,
      fallbackUsed: recRes.fallbackUsed,
    };
  },

  postTelemetryEvents: async (rawEvents = []) => {
    if (isMockMode() || !Array.isArray(rawEvents) || rawEvents.length === 0) {
      return { sent: 0 };
    }

    const validEvents = rawEvents.map(sanitizeTelemetryEvent).filter(Boolean);
    if (validEvents.length === 0) {
      return { sent: 0 };
    }

    const headers = await buildIdentityHeaders();
    let totalSent = 0;

    for (let i = 0; i < validEvents.length; i += MAX_TELEMETRY_BATCH_SIZE) {
      const chunk = validEvents.slice(i, i + MAX_TELEMETRY_BATCH_SIZE);
      try {
        await apiClient.post('/telemetry/events', { events: chunk }, { headers });
        totalSent += chunk.length;
      } catch {
        // Telemetry failures must never disrupt buyer flows.
      }
    }

    return { sent: totalSent };
  },
};

export default mobileRecommendationApi;
