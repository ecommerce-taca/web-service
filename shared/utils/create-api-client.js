import axios from 'axios';
import { normalizeError } from './error-normalizer.js';

const DEFAULT_REFRESH_TIMEOUT_MS = 15000;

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

export const setAuthHeader = (requestConfig, token) => {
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

export const clearAuthHeader = (requestConfig) => {
  if (!requestConfig?.headers) return;
  if (typeof requestConfig.headers.delete === 'function') {
    requestConfig.headers.delete('Authorization');
  } else {
    delete requestConfig.headers['Authorization'];
  }
};

export const extractBearerToken = (headers) => {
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
    if (currentAccessToken && failedAccessToken && currentAccessToken !== failedAccessToken) {
      return currentAccessToken;
    }

    const refreshToken = await getRefreshToken();
    if (!refreshToken) {
      await clearSessionAndLogout();
      throw attachNormalizedError(originalError);
    }

    if (isMockMode() || refreshToken.startsWith('mock-')) {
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
        throw new Error('AUTH_REFRESH_TOKEN_INVALID: Không tìm thấy access_token trong response.');
      }

      await setTokens({
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
      });

      return newAccessToken;
    } catch (err) {
      const normalizedErr = attachNormalizedError(err);
      await clearSessionAndLogout();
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

      const originalRequest = error.config;

      // Do not attempt token refresh or broadcast logout for public auth endpoints
      const isAuthEndpoint = originalRequest?.url && (
        originalRequest.url.includes('/auth/signin') ||
        originalRequest.url.includes('/auth/signup') ||
        originalRequest.url.includes('/auth/email') ||
        originalRequest.url.includes('/auth/password') ||
        originalRequest.url.includes('/auth/signout')
      );

      // Do not treat downstream service-auth rejections (e.g. Cart gateway token mismatch) as expired user JWT
      const backendErrorCode = error.response?.data?.error?.code;
      const isNonJwtUpstream401 = backendErrorCode === 'CART_UNAUTHENTICATED';

      // Handle 401 Unauthorized for protected endpoints
      if (error.response?.status === 401 && !isAuthEndpoint && !isNonJwtUpstream401 && !originalRequest?._retry) {
        if (originalRequest?.url?.includes('/auth/refresh')) {
          return Promise.reject(attachNormalizedError(error));
        }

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

  return client;
}

export default createApiClient;
