import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import axios, { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

// Minimal Web Locks API simulator shared across simulated tabs in the same origin
function createInMemoryLocks() {
  const queues = new Map();
  return {
    request(name, callback) {
      const prev = queues.get(name) || Promise.resolve();
      const next = prev.then(() => callback());
      queues.set(name, next.catch(() => {}));
      return next;
    },
  };
}

function make401(config, code = 'UNAUTHORIZED', message = 'Invalid or expired access token') {
  const err = new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config);
  err.response = {
    status: 401,
    data: { error: { code, message } },
    config,
  };
  return err;
}

describe('Batch 2 – Cross-Tab Refresh Token Synchronization', () => {
  const originalNavigator = globalThis.navigator;
  const originalAxiosPost = axios.post;
  let originalAdapter;
  let apiClient;

  beforeEach(async () => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    ({ default: apiClient } = await import('../shared/utils/api-client.js'));
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    axios.post = originalAxiosPost;
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
      writable: true,
    });
    storage.clear();
  });

  it('1) multiple concurrent 401 requests in the same tab trigger only ONE refresh and retry all with new token', async () => {
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem('taca_refresh_token', 'refresh-1');
    storage.setItem('taca_user', JSON.stringify({ id: 'u1' }));

    Object.defineProperty(globalThis, 'navigator', {
      value: { locks: createInMemoryLocks() },
      configurable: true,
      writable: true,
    });

    let refreshCalls = 0;
    const seenAuthHeaders = [];

    axios.post = async (url, body) => {
      assert.match(url, /\/auth\/refresh$/);
      assert.equal(body.refresh_token, 'refresh-1');
      refreshCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return {
        data: {
          data: {
            tokens: {
              access_token: 'fresh-access-2',
              refresh_token: 'refresh-2',
            },
          },
        },
      };
    };

    apiClient.defaults.adapter = async (config) => {
      const auth = config.headers?.Authorization || config.headers?.get?.('Authorization');
      seenAuthHeaders.push({ url: config.url, auth });
      if (auth === 'Bearer expired-access-1') {
        throw make401(config);
      }
      return { status: 200, statusText: 'OK', headers: {}, config, data: { ok: true, url: config.url } };
    };

    const [r1, r2, r3] = await Promise.all([
      apiClient.get('/users/me/favorites'),
      apiClient.get('/seller/shop'),
      apiClient.get('/cart'),
    ]);

    assert.equal(refreshCalls, 1);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, true);
    assert.equal(storage.getItem('taca_access_token'), 'fresh-access-2');
    assert.equal(storage.getItem('taca_refresh_token'), 'refresh-2');
    assert.equal(
      seenAuthHeaders.filter((h) => h.auth === 'Bearer fresh-access-2').length,
      3
    );
  });

  it('2) two tabs hitting 401 nearly simultaneously with Web Locks: Tab 2 reuses Tab 1 new token without calling refresh again', async () => {
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem('taca_refresh_token', 'refresh-1');
    storage.setItem('taca_user', JSON.stringify({ id: 'u1' }));

    const sharedLocks = createInMemoryLocks();
    Object.defineProperty(globalThis, 'navigator', {
      value: { locks: sharedLocks },
      configurable: true,
      writable: true,
    });

    // Import two separate module instances via cache-busting query to simulate 2 tabs
    const tab1Mod = await import(`../shared/utils/api-client.js?tab=1-${Date.now()}`);
    const tab2Mod = await import(`../shared/utils/api-client.js?tab=2-${Date.now()}`);
    const tab1Client = tab1Mod.default;
    const tab2Client = tab2Mod.default;

    let refreshCalls = 0;
    const usedRefreshTokens = [];

    axios.post = async (_url, body) => {
      refreshCalls += 1;
      usedRefreshTokens.push(body.refresh_token);
      await new Promise((r) => setTimeout(r, 25));
      return {
        data: {
          data: {
            tokens: {
              access_token: 'fresh-access-2',
              refresh_token: 'refresh-2',
            },
          },
        },
      };
    };

    const adapter = async (config) => {
      const auth = config.headers?.Authorization || config.headers?.get?.('Authorization');
      if (auth === 'Bearer expired-access-1') {
        throw make401(config);
      }
      return { status: 200, statusText: 'OK', headers: {}, config, data: { ok: true, auth } };
    };

    tab1Client.defaults.adapter = adapter;
    tab2Client.defaults.adapter = adapter;

    const [res1, res2] = await Promise.all([
      tab1Client.get('/seller/shop'),
      tab2Client.get('/users/me/favorites'),
    ]);

    assert.equal(refreshCalls, 1, 'Only one tab may call /auth/refresh for the same expired token');
    assert.deepEqual(usedRefreshTokens, ['refresh-1']);
    assert.equal(res1.auth, 'Bearer fresh-access-2');
    assert.equal(res2.auth, 'Bearer fresh-access-2');
    assert.equal(storage.getItem('taca_access_token'), 'fresh-access-2');
    assert.equal(storage.getItem('taca_refresh_token'), 'refresh-2');
  });

  it('3) fallback without navigator.locks recovers from stale storage lock and uses updated token from another tab', async () => {
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem('taca_refresh_token', 'refresh-1');
    storage.setItem('taca_user', JSON.stringify({ id: 'u1' }));
    // Simulate an abandoned stale lock from a closed tab
    storage.setItem(
      'taca_auth_refresh_lock',
      JSON.stringify({ owner: 'dead-tab', expiresAt: Date.now() - 1000 })
    );

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    let refreshCalls = 0;
    axios.post = async (_url, body) => {
      refreshCalls += 1;
      assert.equal(body.refresh_token, 'refresh-1');
      return {
        data: {
          data: {
            tokens: {
              access_token: 'fresh-access-fallback',
              refresh_token: 'refresh-fallback',
            },
          },
        },
      };
    };

    apiClient.defaults.adapter = async (config) => {
      const auth = config.headers?.Authorization || config.headers?.get?.('Authorization');
      if (auth === 'Bearer expired-access-1') {
        throw make401(config);
      }
      return { status: 200, statusText: 'OK', headers: {}, config, data: { ok: true, auth } };
    };

    const res = await apiClient.get('/seller/shop');
    assert.equal(refreshCalls, 1);
    assert.equal(res.auth, 'Bearer fresh-access-fallback');
    assert.equal(storage.getItem('taca_auth_refresh_lock'), null);
  });

  it('4) fallback without navigator.locks waits for active lock and reuses token written by another tab without refreshing', async () => {
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem('taca_refresh_token', 'refresh-1');
    storage.setItem(
      'taca_auth_refresh_lock',
      JSON.stringify({ owner: 'other-tab', expiresAt: Date.now() + 5000 })
    );

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    let refreshCalls = 0;
    axios.post = async () => {
      refreshCalls += 1;
      throw new Error('Should not call /auth/refresh when other tab updates token');
    };

    apiClient.defaults.adapter = async (config) => {
      const auth = config.headers?.Authorization || config.headers?.get?.('Authorization');
      if (auth === 'Bearer expired-access-1') {
        throw make401(config);
      }
      return { status: 200, statusText: 'OK', headers: {}, config, data: { ok: true, auth } };
    };

    // Simulate other tab finishing refresh after 30ms
    setTimeout(() => {
      storage.setItem('taca_access_token', 'fresh-from-other-tab');
      storage.setItem('taca_refresh_token', 'refresh-2');
      storage.removeItem('taca_auth_refresh_lock');
    }, 30);

    const res = await apiClient.get('/users/me/favorites');
    assert.equal(refreshCalls, 0);
    assert.equal(res.auth, 'Bearer fresh-from-other-tab');
  });

  it('5) refresh failure clears session and dispatches auth:logout', async () => {
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem('taca_refresh_token', 'revoked-refresh');
    storage.setItem('taca_user', JSON.stringify({ id: 'u1' }));

    Object.defineProperty(globalThis, 'navigator', {
      value: { locks: createInMemoryLocks() },
      configurable: true,
      writable: true,
    });

    let logoutEvents = 0;
    const onLogout = () => {
      logoutEvents += 1;
    };
    globalThis.window.addEventListener('auth:logout', onLogout);

    axios.post = async () => {
      const err = new AxiosError('Refresh failed', 'ERR_BAD_REQUEST');
      err.response = { status: 401, data: { error: { code: 'AUTH_REFRESH_TOKEN_REUSE' } } };
      throw err;
    };

    apiClient.defaults.adapter = async (config) => {
      throw make401(config);
    };

    try {
      await assert.rejects(() => apiClient.get('/seller/shop'), (err) => err?.response?.status === 401);
      assert.equal(storage.getItem('taca_access_token'), null);
      assert.equal(storage.getItem('taca_refresh_token'), null);
      assert.equal(storage.getItem('taca_user'), null);
      assert.equal(logoutEvents, 1);
    } finally {
      globalThis.window.removeEventListener('auth:logout', onLogout);
    }
  });

  it('6) downstream CART_UNAUTHENTICATED 401 never triggers refresh or logout broadcast', async () => {
    storage.setItem('taca_access_token', 'valid-access');
    storage.setItem('taca_refresh_token', 'valid-refresh');
    storage.setItem('taca_user', JSON.stringify({ id: 'u1' }));

    let refreshCalls = 0;
    let logoutEvents = 0;
    const onLogout = () => {
      logoutEvents += 1;
    };
    globalThis.window.addEventListener('auth:logout', onLogout);

    axios.post = async () => {
      refreshCalls += 1;
      throw new Error('Refresh should not be called');
    };

    apiClient.defaults.adapter = async (config) => {
      throw make401(config, 'CART_UNAUTHENTICATED', 'Authentication required');
    };

    try {
      await assert.rejects(() => apiClient.get('/cart'), (err) => err?.response?.status === 401);
      assert.equal(refreshCalls, 0);
      assert.equal(logoutEvents, 0);
      assert.equal(storage.getItem('taca_access_token'), 'valid-access');
      assert.equal(storage.getItem('taca_refresh_token'), 'valid-refresh');
    } finally {
      globalThis.window.removeEventListener('auth:logout', onLogout);
    }
  });
});
