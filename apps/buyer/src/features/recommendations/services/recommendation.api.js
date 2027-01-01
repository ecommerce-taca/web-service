import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import {
  MAX_TELEMETRY_BATCH_SIZE,
  buildRecommendationQueryParams,
  createRecommendationUuid,
  sanitizeTelemetryEvent,
} from '../utils/recommendationHelpers';

const DEVICE_ID_STORAGE_KEY = 'taca_rec_device_id';
const ACCESS_TOKEN_STORAGE_KEY = 'taca_access_token';

const hasAccessToken = () => {
  if (typeof localStorage === 'undefined') return false;
  try {
    return Boolean(localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY));
  } catch {
    return false;
  }
};

/**
 * Anonymous device identity stored strictly for unauthenticated recommendation continuity.
 * NOTE: Never sends forged X-User-ID or X-User-Roles headers; identity/stitch is NOT called
 * until BE REC-01 (TRUSTED_GATEWAY_TOKEN & device ownership) is resolved.
 */
export const getOrCreateDeviceId = () => {
  if (typeof localStorage === 'undefined') return '';
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 8 && existing.length <= 128) {
      return existing;
    }
    const generated = createRecommendationUuid();
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return '';
  }
};

const buildIdentityHeaders = () => {
  if (hasAccessToken()) return {};
  const deviceId = getOrCreateDeviceId();
  return deviceId ? { 'X-Device-ID': deviceId } : {};
};

const resolveApiBaseUrl = () => {
  const raw = import.meta.env?.VITE_API_URL || '/api/v1';
  return String(raw).replace(/\/+$/, '');
};

export const recommendationApi = {
  /**
   * GET /api/v1/recommendations
   * Returns { items, fallbackUsed, meta: { experimentId, variant, modelVersion, requestId } }.
   */
  getRecommendations: async (rawParams = {}, options = {}) => {
    const params = buildRecommendationQueryParams(rawParams);
    if (!params) {
      return {
        items: [],
        fallbackUsed: false,
        meta: { experimentId: null, variant: 'A', modelVersion: '', requestId: '' },
      };
    }

    if (isMockMode()) {
      return {
        items: [],
        fallbackUsed: true,
        meta: { experimentId: null, variant: 'A', modelVersion: '', requestId: '' },
      };
    }

    const res = await apiClient.get('/recommendations', {
      params,
      headers: buildIdentityHeaders(),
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

  /**
   * POST /api/v1/telemetry/events (fire-and-forget, max 50 events per batch).
   * Uses fetch({ keepalive: true }) when flushing on pagehide/visibilitychange so
   * custom headers (Authorization / X-Device-ID) can still be attached cleanly.
   */
  postTelemetryEvents: async (rawEvents = [], { keepalive = false } = {}) => {
    if (isMockMode() || !Array.isArray(rawEvents) || rawEvents.length === 0) {
      return { sent: 0 };
    }

    const validEvents = rawEvents
      .map(sanitizeTelemetryEvent)
      .filter(Boolean);

    if (validEvents.length === 0) {
      return { sent: 0 };
    }

    const identityHeaders = buildIdentityHeaders();
    let totalSent = 0;

    for (let i = 0; i < validEvents.length; i += MAX_TELEMETRY_BATCH_SIZE) {
      const chunk = validEvents.slice(i, i + MAX_TELEMETRY_BATCH_SIZE);
      try {
        if (keepalive && typeof fetch === 'function') {
          const headers = {
            'Content-Type': 'application/json',
            ...identityHeaders,
          };
          if (hasAccessToken()) {
            const token = localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
            if (token) headers.Authorization = `Bearer ${token}`;
          }
          await fetch(`${resolveApiBaseUrl()}/telemetry/events`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ events: chunk }),
            keepalive: true,
          });
        } else {
          await apiClient.post(
            '/telemetry/events',
            { events: chunk },
            { headers: identityHeaders }
          );
        }
        totalSent += chunk.length;
      } catch {
        // Telemetry failures must never disrupt buyer flows or display errors.
      }
    }

    return { sent: totalSent };
  },
};

export default recommendationApi;
