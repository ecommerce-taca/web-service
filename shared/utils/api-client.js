import axios from 'axios';
import { normalizeError } from './error-normalizer';

const resolveConfiguredTimeout = () => {
  const rawTimeout = import.meta.env?.VITE_API_TIMEOUT;
  if (rawTimeout === undefined || rawTimeout === null || rawTimeout === '') return undefined;
  const parsed = Number(rawTimeout);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

const attachNormalizedError = (error) => {
  if (error && typeof error === 'object' && !error.normalizedError) {
    try {
      error.normalizedError = normalizeError(error);
    } catch {
      // Ignore if error object is frozen or non-extensible
    }
  }
  return error;
};

const defaultTimeout = resolveConfiguredTimeout();

const apiClient = axios.create({
  baseURL: import.meta.env?.VITE_API_URL || '/api/v1',
  ...(defaultTimeout !== undefined ? { timeout: defaultTimeout } : {}),
  headers: {
    'Content-Type': 'application/json',
  },
});

const REFRESH_LOCK_NAME = 'taca_auth_refresh_lock';
const REFRESH_LOCK_STORAGE_KEY = 'taca_auth_refresh_lock';
const REFRESH_LOCK_TTL_MS = 15000;
const REFRESH_LOCK_WAIT_MS = 15000;
const REFRESH_REQUEST_TIMEOUT_MS = 15000;
const TAB_INSTANCE_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

let activeRefreshPromise = null;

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

const extractBearerToken = (headers) => {
  if (!headers) return null;
  const raw = typeof headers.get === 'function'
    ? headers.get('Authorization')
    : (headers.Authorization || headers.authorization);
  if (typeof raw !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match ? match[1] : null;
};

const clearStoredSessionAndBroadcastLogout = () => {
  localStorage.removeItem('taca_access_token');
  localStorage.removeItem('taca_refresh_token');
  localStorage.removeItem('taca_user');
  broadcastAuthLogout();
};

const performRefreshRequest = async (failedAccessToken, originalError) => {
  const currentAccessToken = localStorage.getItem('taca_access_token');
  if (currentAccessToken && failedAccessToken && currentAccessToken !== failedAccessToken) {
    return currentAccessToken;
  }

  const refreshToken = localStorage.getItem('taca_refresh_token');
  if (!refreshToken) {
    clearStoredSessionAndBroadcastLogout();
    throw attachNormalizedError(originalError);
  }

  if (isMockMode() || refreshToken.startsWith('mock-')) {
    const newAccessToken = 'mock-access-token-' + Date.now();
    localStorage.setItem('taca_access_token', newAccessToken);
    return newAccessToken;
  }

  try {
    const { data } = await axios.post(
      `${import.meta.env?.VITE_API_URL || '/api/v1'}/auth/refresh`,
      { refresh_token: refreshToken },
      { timeout: REFRESH_REQUEST_TIMEOUT_MS }
    );

    // Hỗ trợ cả 2 chuẩn response envelope: { data: { tokens: { access_token } } } và { tokens: { ... } }
    const payload = data?.data || data;
    const tokens = payload?.tokens || payload;
    const newAccessToken = tokens?.access_token || data?.access_token;
    const newRefreshToken = tokens?.refresh_token || data?.refresh_token || refreshToken;

    if (!newAccessToken) {
      throw new Error('AUTH_REFRESH_TOKEN_INVALID: Không tìm thấy access_token trong response.');
    }

    localStorage.setItem('taca_access_token', newAccessToken);
    if (newRefreshToken) {
      localStorage.setItem('taca_refresh_token', newRefreshToken);
    }

    return newAccessToken;
  } catch (err) {
    const normalizedErr = attachNormalizedError(err);
    clearStoredSessionAndBroadcastLogout();
    throw normalizedErr;
  }
};

const readStorageLock = () => {
  try {
    const raw = localStorage.getItem(REFRESH_LOCK_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const releaseStorageLock = (ownerId) => {
  try {
    const current = readStorageLock();
    if (current?.owner === ownerId) {
      localStorage.removeItem(REFRESH_LOCK_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors on cleanup
  }
};

const waitForStorageChangeOrDelay = (delayMs) => new Promise((resolve) => {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    setTimeout(resolve, delayMs);
    return;
  }
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (typeof window.removeEventListener === 'function') {
      window.removeEventListener('storage', onStorage);
    }
    resolve();
  };
  const onStorage = (e) => {
    if (e.key === 'taca_access_token' || e.key === REFRESH_LOCK_STORAGE_KEY || e.key === null) {
      finish();
    }
  };
  const timer = setTimeout(finish, delayMs);
  window.addEventListener('storage', onStorage);
});

const runWithStorageFallbackLock = async (failedAccessToken, originalError) => {
  const ownerId = `${TAB_INSTANCE_ID}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const deadline = Date.now() + REFRESH_LOCK_WAIT_MS;
  let acquired = false;

  while (Date.now() < deadline) {
    const latestToken = localStorage.getItem('taca_access_token');
    if (latestToken && failedAccessToken && latestToken !== failedAccessToken) {
      return latestToken;
    }

    const existingLock = readStorageLock();
    if (!existingLock || typeof existingLock.expiresAt !== 'number' || existingLock.expiresAt <= Date.now()) {
      try {
        localStorage.setItem(
          REFRESH_LOCK_STORAGE_KEY,
          JSON.stringify({ owner: ownerId, expiresAt: Date.now() + REFRESH_LOCK_TTL_MS })
        );
        const confirmed = readStorageLock();
        if (confirmed?.owner === ownerId) {
          acquired = true;
          break;
        }
      } catch {
        // Storage unavailable; fall back to direct execution
        acquired = true;
        break;
      }
    }

    await waitForStorageChangeOrDelay(50);
  }

  if (!acquired) {
    const latestToken = localStorage.getItem('taca_access_token');
    if (latestToken && failedAccessToken && latestToken !== failedAccessToken) {
      return latestToken;
    }
    throw attachNormalizedError(originalError);
  }

  try {
    return await performRefreshRequest(failedAccessToken, originalError);
  } finally {
    releaseStorageLock(ownerId);
  }
};

const runCrossTabRefresh = (failedAccessToken, originalError) => {
  if (typeof navigator !== 'undefined' && navigator?.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks.request(REFRESH_LOCK_NAME, () =>
      performRefreshRequest(failedAccessToken, originalError)
    );
  }
  return runWithStorageFallbackLock(failedAccessToken, originalError);
};

const resolveRefreshedAccessToken = (failedAccessToken, originalError) => {
  if (!activeRefreshPromise) {
    activeRefreshPromise = runCrossTabRefresh(failedAccessToken, originalError).finally(() => {
      activeRefreshPromise = null;
    });
  }
  return activeRefreshPromise;
};

// Request interceptor
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('taca_access_token');
    if (token) {
      setAuthHeader(config, token);
    } else if (config.headers) {
      if (typeof config.headers.delete === 'function') {
        config.headers.delete('Authorization');
      } else {
        delete config.headers['Authorization'];
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor
apiClient.interceptors.response.use(
  (response) => response.data,
  async (error) => {
    if (axios.isCancel(error)) {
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
      // If it's the refresh endpoint itself that failed, don't retry it to avoid infinite loop
      if (originalRequest?.url?.includes('/auth/refresh')) {
        return Promise.reject(attachNormalizedError(error));
      }

      const failedAccessToken = extractBearerToken(originalRequest?.headers);
      originalRequest._retry = true;

      try {
        const newAccessToken = await resolveRefreshedAccessToken(failedAccessToken, error);
        setAuthHeader(originalRequest, newAccessToken);
        return apiClient(originalRequest);
      } catch (refreshErr) {
        return Promise.reject(attachNormalizedError(refreshErr));
      }
    }

    return Promise.reject(attachNormalizedError(error));
  }
);

/**
 * Phát tín hiệu đăng xuất đồng bộ trên cả cửa sổ hiện tại và toàn bộ các tab khác
 */
export const broadcastAuthLogout = () => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('auth:logout'));
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel('taca_auth_channel');
      channel.postMessage({ type: 'AUTH_LOGOUT' });
      channel.close();
    } catch {
      // Fallback nếu trình duyệt chặn
    }
  }
};

// Lắng nghe sự kiện đăng xuất từ các tab khác (Cross-Tab Synchronization)
if (typeof window !== 'undefined') {
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const authChannel = new BroadcastChannel('taca_auth_channel');
      if (typeof authChannel.unref === 'function') {
        authChannel.unref();
      }
      authChannel.onmessage = (event) => {
        if (event.data?.type === 'AUTH_LOGOUT') {
          window.dispatchEvent(new Event('auth:logout'));
        }
      };
    } catch {
      // Ignore
    }
  }

  // Fallback qua storage event khi token bị xóa từ tab khác
  window.addEventListener('storage', (e) => {
    if (e.key === 'taca_access_token' && !e.newValue) {
      window.dispatchEvent(new Event('auth:logout'));
    }
  });
}

export const isMockMode = () => {
  const flag = import.meta.env?.VITE_USE_MOCK;
  const allowLocalOverride = !import.meta.env?.PROD || flag === 'true' || flag === true;
  if (allowLocalOverride && typeof window !== 'undefined') {
    if (localStorage.getItem('taca_mock_mode') === 'false') return false;
    if (localStorage.getItem('taca_mock_mode') === 'true') return true;
  }
  if (flag === 'false' || flag === false) return false;
  if (flag === 'true' || flag === true) return true;
  return false;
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
    meta: meta || { request_id: `req-${Date.now()}` }
  };
  if (payload && (typeof payload === 'object') && !('data' in payload)) {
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

export default apiClient;

