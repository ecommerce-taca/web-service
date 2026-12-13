import {
  attachNormalizedError,
  createApiClient,
  createResponseEnvelope,
  unwrapApiResponse,
} from './create-api-client.js';

const resolveConfiguredTimeout = () => {
  const rawTimeout = import.meta.env?.VITE_API_TIMEOUT;
  if (rawTimeout === undefined || rawTimeout === null || rawTimeout === '') return undefined;
  const parsed = Number(rawTimeout);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

const REFRESH_LOCK_NAME = 'taca_auth_refresh_lock';
const REFRESH_LOCK_STORAGE_KEY = 'taca_auth_refresh_lock';
const REFRESH_LOCK_TTL_MS = 15000;
const REFRESH_LOCK_WAIT_MS = 15000;
const REFRESH_REQUEST_TIMEOUT_MS = 15000;
const TAB_INSTANCE_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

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

const runWithStorageFallbackLock = async (failedAccessToken, originalError, runRefresh) => {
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
    return await runRefresh();
  } finally {
    releaseStorageLock(ownerId);
  }
};

const runCrossTabRefresh = (failedAccessToken, originalError, runRefresh) => {
  if (typeof navigator !== 'undefined' && navigator?.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks.request(REFRESH_LOCK_NAME, () => runRefresh());
  }
  return runWithStorageFallbackLock(failedAccessToken, originalError, runRefresh);
};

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

const apiClient = createApiClient({
  baseURL: import.meta.env?.VITE_API_URL || '/api/v1',
  timeout: resolveConfiguredTimeout(),
  refreshTimeoutMs: REFRESH_REQUEST_TIMEOUT_MS,
  getAccessToken: () => localStorage.getItem('taca_access_token'),
  getRefreshToken: () => localStorage.getItem('taca_refresh_token'),
  setTokens: ({ accessToken, refreshToken }) => {
    if (accessToken) {
      localStorage.setItem('taca_access_token', accessToken);
    }
    if (refreshToken) {
      localStorage.setItem('taca_refresh_token', refreshToken);
    }
  },
  clearSession: () => {
    localStorage.removeItem('taca_access_token');
    localStorage.removeItem('taca_refresh_token');
    localStorage.removeItem('taca_user');
  },
  onAuthLogout: broadcastAuthLogout,
  isMockMode,
  withRefreshLock: runCrossTabRefresh,
});

export { createApiClient, unwrapApiResponse, createResponseEnvelope };
export default apiClient;
