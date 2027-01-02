import axios from 'axios';
import { normalizeError } from './error-normalizer.js';

const DEFAULT_REFRESH_TIMEOUT_MS = 15000;

const isBlobLike = (value) =>
  Boolean(
    value &&
    typeof value === 'object' &&
    ((typeof Blob !== 'undefined' && value instanceof Blob) || typeof value.text === 'function')
  );

const isArrayBufferLike = (value) =>
  Boolean(
    value &&
    ((typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) ||
      (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(value)))
  );

const hydrateBlobErrorData = async (error) => {
  const data = error?.response?.data;
  if (isArrayBufferLike(data)) {
    const byteLength = Number(data.byteLength ?? 0);
    if (byteLength <= 0 || byteLength > 65536) return;
    try {
      const bytes =
        data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      const rawText =
        typeof TextDecoder !== 'undefined'
          ? new TextDecoder('utf-8').decode(bytes)
          : String.fromCharCode(...bytes);
      if (typeof rawText === 'string' && rawText.trim().startsWith('{')) {
        error.response.data = JSON.parse(rawText);
      }
    } catch {
      // Keep original ArrayBuffer if response is not JSON text
    }
    return;
  }
  if (!isBlobLike(data)) return;
  const contentType = String(data.type || '').toLowerCase();
  const size = Number(data.size ?? 0);
  if (size > 65536) return;
  if (contentType && !contentType.includes('json') && !contentType.includes('text')) return;
  try {
    const rawText = await data.text();
    if (typeof rawText === 'string' && rawText.trim().startsWith('{')) {
      error.response.data = JSON.parse(rawText);
    }
  } catch {
    // Keep original Blob if response is not JSON text
  }
};

/**
 * Contract-verified HTTP 401 error codes that indicate the user's access JWT
 * is expired, invalid, or missing at the gateway/auth boundary and may be
 * recovered by refreshing the session once.
 *
 * All other 401 codes (including NOTIFICATION_UNAUTHENTICATED, CART_UNAUTHENTICATED,
 * AUTH_MFA_REQUIRED, AUTH_INVALID_CREDENTIALS, and unknown/missing codes)
 * default to NOT refreshing.
 */
const REFRESHABLE_ACCESS_TOKEN_401_CODES = Object.freeze(new Set([
  'AUTH_TOKEN_EXPIRED',
  'AUTH_TOKEN_INVALID',
  'GATEWAY_TOKEN_EXPIRED',
  'GATEWAY_TOKEN_INVALID',
  'GATEWAY_AUTH_REQUIRED',
  'UNAUTHORIZED',
]));

export const shouldAttemptTokenRefreshOn401 = (error) => {
  if (error?.response?.status !== 401) return false;
  const originalRequest = error.config;
  if (!originalRequest || originalRequest._retry) return false;

  const url = typeof originalRequest.url === 'string' ? originalRequest.url : '';
  if (
    url.includes('/auth/signin') ||
    url.includes('/auth/signup') ||
    url.includes('/auth/email/verify') ||
    url.includes('/auth/password/forgot') ||
    url.includes('/auth/password/reset') ||
    url.includes('/auth/signout') ||
    url.includes('/auth/refresh')
  ) {
    return false;
  }

  const rawCode = error.response?.data?.error?.code;
  const backendErrorCode = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  return Boolean(backendErrorCode && REFRESHABLE_ACCESS_TOKEN_401_CODES.has(backendErrorCode));
};

const decodeJwtSub = (token) => {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = typeof atob === 'function'
      ? atob(padded)
      : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(json);
    return typeof payload?.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
};

const isSameJwtSubject = (a, b) => {
  const subA = decodeJwtSub(a);
  const subB = decodeJwtSub(b);
  return !(subA && subB && subA !== subB);
};

export const attachNormalizedError = (error) => {
  if (error && typeof error === 'object' && !error.normalizedError) {
    try {
      error.normalizedError = normalizeError(error);
    } catch {
      // Ignore if error object is frozen or non-extensible
    }
  }
  return error;
};

const setAuthHeader = (requestConfig, token) => {
  if (!requestConfig) return;
  if (!requestConfig.headers) {
    requestConfig.headers = {};
  }
  if (typeof requestConfig.headers.set === 'function') {
    requestConfig.headers.set('Authorization', `Bearer ${token}`);
  } else {
    requestConfig.headers['Authorization'] = `Bearer ${token}`;
  }
};

const clearAuthHeader = (requestConfig) => {
  if (!requestConfig?.headers) return;
  if (typeof requestConfig.headers.delete === 'function') {
    requestConfig.headers.delete('Authorization');
  } else {
    delete requestConfig.headers['Authorization'];
  }
};

const extractBearerToken = (headers) => {
  if (!headers) return null;
  const raw = typeof headers.get === 'function'
    ? headers.get('Authorization')
    : (headers.Authorization || headers.authorization);
  if (typeof raw !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match ? match[1] : null;
};

/**
 * Chuẩn hóa payload từ Backend envelope hoặc Axios response (API-009)
 * Trả về đúng 1 tầng data object/array, triệt tiêu hoàn toàn tình trạng res.data.data.data
 * @param {any} response
 * @returns {any}
 */
export const unwrapApiResponse = (response) => {
  if (response === null || response === undefined) return null;
  if (response?.data?.data !== undefined) {
    return response.data.data;
  }
  if (response?.data !== undefined) {
    return response.data;
  }
  return response;
};

/**
 * Tạo chuẩn response envelope { data, meta } đồng nhất toàn sàn (API-009)
 * Hỗ trợ getter tương thích ngược an toàn cho code cũ đọc .data.data
 */
export const createResponseEnvelope = (payload, meta = null) => {
  const envelope = {
    data: payload,
    meta: meta || { request_id: `req-${Date.now()}` },
  };
  if (payload && typeof payload === 'object' && !('data' in payload)) {
    try {
      Object.defineProperty(envelope.data, 'data', {
        get() {
          return payload;
        },
        configurable: true,
        enumerable: false,
      });
    } catch {
      // Ignore
    }
  }
  return envelope;
};

/**
 * Factory khởi tạo Axios API Client độc lập nền tảng (dùng chung cho Web & React Native Mobile).
 * Mọi tương tác storage (localStorage / SecureStore) và logout handler được inject từ ngoài.
 */
export function createApiClient({
  baseURL = '/api/v1',
  timeout,
  refreshTimeoutMs = DEFAULT_REFRESH_TIMEOUT_MS,
  getAccessToken = () => null,
  getRefreshToken = () => null,
  setTokens = () => {},
  clearSession = () => {},
  onAuthLogout = () => {},
  isMockMode = () => false,
  withRefreshLock,
  axiosLib = axios,
} = {}) {
  const normalizedBaseUrl = String(baseURL || '/api/v1').replace(/\/+$/, '');

  const client = axiosLib.create({
    baseURL: normalizedBaseUrl,
    ...(timeout !== undefined ? { timeout } : {}),
    headers: {
      'Content-Type': 'application/json',
    },
  });

  let activeRefreshPromise = null;

  const clearSessionAndLogout = async () => {
    await clearSession();
    onAuthLogout?.();
  };

  const performRefreshRequest = async (failedAccessToken, originalError) => {
    const currentAccessToken = await getAccessToken();
    if (currentAccessToken && failedAccessToken && !isSameJwtSubject(failedAccessToken, currentAccessToken)) {
      throw attachNormalizedError(originalError);
    }
    if (currentAccessToken && failedAccessToken && currentAccessToken !== failedAccessToken) {
      return currentAccessToken;
    }

    const refreshToken = await getRefreshToken();
    if (!refreshToken) {
      await clearSessionAndLogout();
      throw attachNormalizedError(originalError);
    }

    if (isMockMode()) {
      const newAccessToken = 'mock-access-token-' + Date.now();
      await setTokens({ accessToken: newAccessToken, refreshToken });
      return newAccessToken;
    }

    try {
      const { data } = await axiosLib.post(
        `${normalizedBaseUrl}/auth/refresh`,
        { refresh_token: refreshToken },
        { timeout: refreshTimeoutMs }
      );

      // Hỗ trợ cả 2 chuẩn response envelope: { data: { tokens: { access_token } } } và { tokens: { ... } }
      const payload = data?.data || data;
      const tokens = payload?.tokens || payload;
      const newAccessToken = tokens?.access_token || data?.access_token;
      const newRefreshToken = tokens?.refresh_token || data?.refresh_token || refreshToken;

      if (!newAccessToken) {
        const refreshInvalidErr = new Error('AUTH_REFRESH_TOKEN_INVALID: Không tìm thấy access_token trong response.');
        refreshInvalidErr.code = 'AUTH_REFRESH_TOKEN_INVALID';
        throw refreshInvalidErr;
      }

      const latestRefreshToken = await getRefreshToken();
      if (!latestRefreshToken) {
        await clearSessionAndLogout();
        throw attachNormalizedError(originalError);
      }

      // If refresh token already changed (rotated by another tab or switched account),
      // do not overwrite the newer session with stale tokens or replay User A's request under User B.
      if (latestRefreshToken !== refreshToken) {
        const latestAccessToken = await getAccessToken();
        if (
          latestAccessToken &&
          (!failedAccessToken ||
            (latestAccessToken !== failedAccessToken &&
              isSameJwtSubject(failedAccessToken, latestAccessToken)))
        ) {
          return latestAccessToken;
        }
        throw attachNormalizedError(originalError);
      }

      await setTokens({
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
      });

      return newAccessToken;
    } catch (err) {
      const normalizedErr = attachNormalizedError(err);
      const refreshStatus = err?.response?.status;
      const isAuthRejection =
        refreshStatus === 400 ||
        refreshStatus === 401 ||
        refreshStatus === 403 ||
        err?.code === 'AUTH_REFRESH_TOKEN_INVALID' ||
        String(err?.message || '').includes('AUTH_REFRESH_TOKEN_INVALID');

      if (isAuthRejection) {
        const latestRefreshToken = await getRefreshToken();
        if (!latestRefreshToken || latestRefreshToken === refreshToken) {
          await clearSessionAndLogout();
        }
      }
      throw normalizedErr;
    }
  };

  const resolveRefreshedAccessToken = (failedAccessToken, originalError) => {
    if (!activeRefreshPromise) {
      const runRefresh = () => performRefreshRequest(failedAccessToken, originalError);
      const lockedRun = typeof withRefreshLock === 'function'
        ? withRefreshLock(failedAccessToken, originalError, runRefresh)
        : runRefresh();

      activeRefreshPromise = Promise.resolve(lockedRun).finally(() => {
        activeRefreshPromise = null;
      });
    }
    return activeRefreshPromise;
  };

  // Request interceptor
  client.interceptors.request.use(
    async (config) => {
      const token = await getAccessToken();
      if (token) {
        setAuthHeader(config, token);
      } else if (!config?._preserveAuthHeader) {
        clearAuthHeader(config);
      }
      return config;
    },
    (error) => Promise.reject(error)
  );

  // Response interceptor
  client.interceptors.response.use(
    (response) => response.data,
    async (error) => {
      if (axiosLib.isCancel(error)) {
        return Promise.reject(attachNormalizedError(error));
      }

      await hydrateBlobErrorData(error);

      const originalRequest = error.config;

      // Handle 401 Unauthorized for protected endpoints when error may be expired/invalid access JWT
      if (shouldAttemptTokenRefreshOn401(error)) {
        const failedAccessToken = extractBearerToken(originalRequest?.headers);
        originalRequest._retry = true;

        try {
          const newAccessToken = await resolveRefreshedAccessToken(failedAccessToken, error);
          setAuthHeader(originalRequest, newAccessToken);
          return client(originalRequest);
        } catch (refreshErr) {
          return Promise.reject(attachNormalizedError(refreshErr));
        }
      }

      return Promise.reject(attachNormalizedError(error));
    }
  );

  client.refreshAccessToken = (failedAccessToken = null) => {
    const expiredErr = new Error('AUTH_TOKEN_EXPIRED');
    expiredErr.code = 'AUTH_TOKEN_EXPIRED';
    return resolveRefreshedAccessToken(failedAccessToken, expiredErr);
  };

  return client;
}

export default createApiClient;
