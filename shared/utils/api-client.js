import {
  attachNormalizedError,
  createApiClient,
  createResponseEnvelope,
  unwrapApiResponse,
} from './create-api-client.js';

const DEFAULT_API_TIMEOUT_MS = 15000;

const resolveConfiguredTimeout = () => {
  const rawTimeout = import.meta.env?.VITE_API_TIMEOUT;
  if (rawTimeout === undefined || rawTimeout === null || rawTimeout === '') {
    return DEFAULT_API_TIMEOUT_MS;
  }
  const parsed = Number(rawTimeout);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_API_TIMEOUT_MS;
};

const REFRESH_LOCK_NAME = 'taca_auth_refresh_lock';
const REFRESH_LOCK_STORAGE_KEY = 'taca_auth_refresh_lock';
const REFRESH_LOCK_TTL_MS = 6000;
const REFRESH_LOCK_HEARTBEAT_MS = 2000;
const REFRESH_LOCK_WAIT_MS = 20000;
const REFRESH_LOCK_VERIFY_MS = 15;
const REFRESH_LOCK_POLL_MS = 50;
const REFRESH_REQUEST_TIMEOUT_MS = 15000;
const TAB_INSTANCE_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const decodeJwtSubject = (token) => {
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

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const createCrossTabRefreshHandler = ({
  lockName = REFRESH_LOCK_NAME,
  storageKey = REFRESH_LOCK_STORAGE_KEY,
  accessTokenKey = 'taca_access_token',
  lockTtlMs = REFRESH_LOCK_TTL_MS,
  heartbeatMs = REFRESH_LOCK_HEARTBEAT_MS,
  lockWaitMs = REFRESH_LOCK_WAIT_MS,
  verifyDelayMs = REFRESH_LOCK_VERIFY_MS,
  pollIntervalMs = REFRESH_LOCK_POLL_MS,
  tabId = TAB_INSTANCE_ID,
  getNow = () => Date.now(),
  getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null),
  getWindow = () => (typeof window !== 'undefined' ? window : null),
  getNavigator = () => (typeof navigator !== 'undefined' ? navigator : null),
} = {}) => {
  const readStorageLock = (storage) => {
    try {
      const raw = storage.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  const renewStorageLock = (storage, ownerId) => {
    try {
      const current = readStorageLock(storage);
      if (current?.owner === ownerId) {
        storage.setItem(
          storageKey,
          JSON.stringify({ owner: ownerId, expiresAt: getNow() + lockTtlMs })
        );
      }
    } catch {
      // Ignore storage errors during heartbeat renewal
    }
  };

  const releaseStorageLock = (storage, ownerId) => {
    try {
      const current = readStorageLock(storage);
      if (current?.owner === ownerId) {
        storage.removeItem(storageKey);
      }
    } catch {
      // Ignore storage errors on cleanup
    }
  };

  const waitForStorageChangeOrDelay = (delayMs) => new Promise((resolve) => {
    const win = getWindow();
    if (!win || typeof win.addEventListener !== 'function') {
      setTimeout(resolve, delayMs);
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (typeof win.removeEventListener === 'function') {
        win.removeEventListener('storage', onStorage);
      }
      resolve();
    };
    const onStorage = (e) => {
      if (e.key === accessTokenKey || e.key === storageKey || e.key === null) {
        finish();
      }
    };
    const timer = setTimeout(finish, delayMs);
    win.addEventListener('storage', onStorage);
  });

  const isStorageAvailable = (storage) => {
    if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
      return false;
    }
    try {
      storage.getItem(storageKey);
      return true;
    } catch {
      return false;
    }
  };

  const tryAcquireStorageLock = async (storage, ownerId) => {
    const existingLock = readStorageLock(storage);
    const now = getNow();
    if (existingLock && typeof existingLock.expiresAt === 'number' && existingLock.expiresAt > now) {
      return { status: 'busy' };
    }

    if (existingLock && typeof storage.removeItem === 'function') {
      try {
        storage.removeItem(storageKey);
      } catch {
        // Ignore cleanup failure before attempting write
      }
    }

    try {
      storage.setItem(
        storageKey,
        JSON.stringify({ owner: ownerId, expiresAt: now + lockTtlMs })
      );
    } catch (err) {
      // Không được trả về acquired = true khi ghi lock thất bại (QuotaExceededError, v.v.)
      return { status: 'write_error', error: err };
    }

    const immediate = readStorageLock(storage);
    if (immediate?.owner !== ownerId) {
      return { status: 'busy' };
    }
    if (verifyDelayMs > 0) {
      await sleepMs(verifyDelayMs);
    }
    const verified = readStorageLock(storage);
    if (verified?.owner === ownerId) {
      return { status: 'acquired' };
    }
    return { status: 'busy' };
  };

  const isSameAccountToken = (failedAccessToken, latestToken) => {
    const failedSub = decodeJwtSubject(failedAccessToken);
    const latestSub = decodeJwtSubject(latestToken);
    if (failedSub && latestSub && failedSub !== latestSub) {
      return false;
    }
    return true;
  };

  const resolveReusableToken = (storage, failedAccessToken, initialStorageToken) => {
    let latestToken = null;
    try {
      latestToken = storage.getItem(accessTokenKey);
    } catch {
      return null;
    }
    if (!latestToken) {
      return null;
    }
    if (failedAccessToken && latestToken !== failedAccessToken) {
      return isSameAccountToken(failedAccessToken, latestToken) ? latestToken : null;
    }
    if (!failedAccessToken && latestToken !== initialStorageToken) {
      return latestToken;
    }
    return null;
  };

  const runWithStorageFallbackLock = async (failedAccessToken, originalError, runRefresh) => {
    const storage = getStorage();
    if (!isStorageAvailable(storage)) {
      return runRefresh();
    }

    const initialStorageToken = storage.getItem(accessTokenKey);
    const ownerId = `${tabId}-${getNow()}-${Math.random().toString(36).slice(2, 8)}`;
    const deadline = getNow() + lockWaitMs;
    let acquired = false;
    let writeFailedCount = 0;

    while (getNow() < deadline) {
      const reusable = resolveReusableToken(storage, failedAccessToken, initialStorageToken);
      if (reusable) {
        return reusable;
      }

      const acquireResult = await tryAcquireStorageLock(storage, ownerId);
      if (acquireResult.status === 'acquired') {
        acquired = true;
        break;
      }

      const tokenAfterCheck = resolveReusableToken(storage, failedAccessToken, initialStorageToken);
      if (tokenAfterCheck) {
        return tokenAfterCheck;
      }

      if (acquireResult.status === 'write_error') {
        writeFailedCount += 1;
        const activeLock = readStorageLock(storage);
        // Nếu không có tab khác đang giữ lock và việc ghi lock tiếp tục lỗi, fail safely thay vì refresh trùng
        if (!activeLock && writeFailedCount >= 2) {
          throw attachNormalizedError(originalError);
        }
      } else {
        writeFailedCount = 0;
      }

      const remaining = deadline - getNow();
      if (remaining <= 0) {
        break;
      }
      await waitForStorageChangeOrDelay(Math.min(pollIntervalMs, remaining));
    }

    if (!acquired) {
      const reusable = resolveReusableToken(storage, failedAccessToken, initialStorageToken);
      if (reusable) {
        return reusable;
      }
      const finalAcquire = await tryAcquireStorageLock(storage, ownerId);
      acquired = finalAcquire.status === 'acquired';
    }

    if (!acquired) {
      throw attachNormalizedError(originalError);
    }

    const win = getWindow();
    const onUnload = () => releaseStorageLock(storage, ownerId);
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('pagehide', onUnload);
      win.addEventListener('beforeunload', onUnload);
    }

    const effectiveHeartbeatMs = Math.max(10, Math.min(heartbeatMs, Math.floor(lockTtlMs / 2)));
    const heartbeatTimer = setInterval(() => {
      renewStorageLock(storage, ownerId);
    }, effectiveHeartbeatMs);
    if (typeof heartbeatTimer?.unref === 'function') {
      heartbeatTimer.unref();
    }

    try {
      const reusable = resolveReusableToken(storage, failedAccessToken, initialStorageToken);
      if (reusable) {
        return reusable;
      }
      return await runRefresh();
    } finally {
      clearInterval(heartbeatTimer);
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('pagehide', onUnload);
        win.removeEventListener('beforeunload', onUnload);
      }
      releaseStorageLock(storage, ownerId);
    }
  };

  return async (failedAccessToken, originalError, runRefresh) => {
    const storage = getStorage();
    const initialToken = isStorageAvailable(storage) ? storage.getItem(accessTokenKey) : null;
    const nav = getNavigator();
    if (nav?.locks && typeof nav.locks.request === 'function') {
      let callbackEntered = false;
      try {
        return await nav.locks.request(lockName, async () => {
          callbackEntered = true;
          if (isStorageAvailable(storage)) {
            const reusable = resolveReusableToken(storage, failedAccessToken, initialToken);
            if (reusable) {
              return reusable;
            }
          }
          return await runRefresh();
        });
      } catch (err) {
        if (callbackEntered) {
          throw err;
        }
      }
    }
    return runWithStorageFallbackLock(failedAccessToken, originalError, runRefresh);
  };
};

const runCrossTabRefresh = createCrossTabRefreshHandler();

/**
 * Phát tín hiệu đăng xuất đồng bộ trên cả cửa sổ hiện tại và toàn bộ các tab khác
 */
export const broadcastAuthLogout = () => {
  if (typeof window === 'undefined') return;
  if (typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event('auth:logout'));
  }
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
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e) => {
      if (e.key === 'taca_access_token' && !e.newValue && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new Event('auth:logout'));
      }
    });
  }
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
