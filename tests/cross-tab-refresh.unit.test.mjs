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

  it('7) fallback lock serializes simultaneous cross-tab 401 refreshes via ownership verification', async () => {
    const { createCrossTabRefreshHandler } = await import('../shared/utils/api-client.js');
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem('taca_refresh_token', 'refresh-1');

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    const tab1Lock = createCrossTabRefreshHandler({
      tabId: 'tab-1',
      lockTtlMs: 300,
      heartbeatMs: 100,
      lockWaitMs: 1500,
      verifyDelayMs: 15,
      pollIntervalMs: 15,
    });
    const tab2Lock = createCrossTabRefreshHandler({
      tabId: 'tab-2',
      lockTtlMs: 300,
      heartbeatMs: 100,
      lockWaitMs: 1500,
      verifyDelayMs: 15,
      pollIntervalMs: 15,
    });

    let refreshCount = 0;
    const runRefresh = (tag) => async () => {
      const latest = storage.getItem('taca_access_token');
      if (latest && latest !== 'expired-access-1') {
        return latest;
      }
      refreshCount += 1;
      await new Promise((r) => setTimeout(r, 35));
      const nextToken = `fresh-from-${tag}`;
      storage.setItem('taca_access_token', nextToken);
      return nextToken;
    };

    const err1 = make401({ url: '/orders' });
    const err2 = make401({ url: '/cart' });

    const [tok1, tok2] = await Promise.all([
      tab1Lock('expired-access-1', err1, runRefresh('tab1')),
      tab2Lock('expired-access-1', err2, runRefresh('tab2')),
    ]);

    assert.equal(refreshCount, 1);
    assert.equal(tok1, tok2);
    assert.equal(storage.getItem('taca_auth_refresh_lock'), null);
  });

  it('8) fallback lock recovers when holding tab crashes/times out before lockWaitMs expires', async () => {
    const { createCrossTabRefreshHandler } = await import('../shared/utils/api-client.js');
    storage.setItem('taca_access_token', 'expired-access-1');
    // Holding tab wrote a lock shortly after waiter started and then crashed without releasing it
    storage.setItem(
      'taca_auth_refresh_lock',
      JSON.stringify({ owner: 'crashed-tab', expiresAt: Date.now() + 70 })
    );

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    const tab2Lock = createCrossTabRefreshHandler({
      tabId: 'tab-2',
      lockTtlMs: 80,
      heartbeatMs: 30,
      lockWaitMs: 600,
      verifyDelayMs: 10,
      pollIntervalMs: 15,
    });

    let refreshCount = 0;
    const tok = await tab2Lock('expired-access-1', make401({ url: '/orders' }), async () => {
      refreshCount += 1;
      storage.setItem('taca_access_token', 'recovered-after-crash');
      return 'recovered-after-crash';
    });

    assert.equal(refreshCount, 1);
    assert.equal(tok, 'recovered-after-crash');
    assert.equal(storage.getItem('taca_auth_refresh_lock'), null);
  });

  it('9) fallback lock renews heartbeat during slow active refresh so waiting tab does not steal lock', async () => {
    const { createCrossTabRefreshHandler } = await import('../shared/utils/api-client.js');
    storage.setItem('taca_access_token', 'expired-access-1');

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    const tab1Lock = createCrossTabRefreshHandler({
      tabId: 'tab-slow',
      lockTtlMs: 80,
      heartbeatMs: 25,
      lockWaitMs: 800,
      verifyDelayMs: 5,
      pollIntervalMs: 15,
    });
    const tab2Lock = createCrossTabRefreshHandler({
      tabId: 'tab-waiter',
      lockTtlMs: 80,
      heartbeatMs: 25,
      lockWaitMs: 800,
      verifyDelayMs: 5,
      pollIntervalMs: 15,
    });

    let refreshCalls = 0;
    const slowRefresh = async () => {
      refreshCalls += 1;
      await new Promise((r) => setTimeout(r, 140)); // longer than lockTtlMs (80ms)
      storage.setItem('taca_access_token', 'fresh-slow-token');
      return 'fresh-slow-token';
    };

    const p1 = tab1Lock('expired-access-1', make401({ url: '/a' }), slowRefresh);
    await new Promise((r) => setTimeout(r, 15));
    const p2 = tab2Lock('expired-access-1', make401({ url: '/b' }), async () => {
      const latest = storage.getItem('taca_access_token');
      if (latest && latest !== 'expired-access-1') return latest;
      refreshCalls += 1;
      return 'should-not-happen';
    });

    const [t1, t2] = await Promise.all([p1, p2]);
    assert.equal(refreshCalls, 1);
    assert.equal(t1, 'fresh-slow-token');
    assert.equal(t2, 'fresh-slow-token');
    assert.equal(storage.getItem('taca_auth_refresh_lock'), null);
  });

  it('10) fallback lock refresh failure releases lock, clears session, broadcasts auth:logout, and falls back if navigator.locks throws', async () => {
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem('taca_refresh_token', 'expired-refresh-1');
    storage.setItem('taca_user', JSON.stringify({ id: 'u1' }));

    // Simulate restricted context where navigator.locks.request rejects with SecurityError
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        locks: {
          request: async () => {
            throw new Error('SecurityError: Locks unavailable');
          },
        },
      },
      configurable: true,
      writable: true,
    });

    let logoutEvents = 0;
    const onLogout = () => {
      logoutEvents += 1;
    };
    globalThis.window.addEventListener('auth:logout', onLogout);

    axios.post = async () => {
      const err = new AxiosError('Refresh expired', 'ERR_BAD_REQUEST');
      err.response = { status: 401, data: { error: { code: 'AUTH_REFRESH_TOKEN_INVALID' } } };
      throw err;
    };

    apiClient.defaults.adapter = async (config) => {
      throw make401(config);
    };

    try {
      await assert.rejects(() => apiClient.get('/orders'), (err) => err?.response?.status === 401);
      assert.equal(storage.getItem('taca_auth_refresh_lock'), null);
      assert.equal(storage.getItem('taca_access_token'), null);
      assert.equal(storage.getItem('taca_refresh_token'), null);
      assert.equal(storage.getItem('taca_user'), null);
      assert.equal(logoutEvents, 1);
    } finally {
      globalThis.window.removeEventListener('auth:logout', onLogout);
    }
  });

  it('11) fails safely without running duplicate refreshes when localStorage.setItem throws QuotaExceededError', async () => {
    const { createCrossTabRefreshHandler } = await import('../shared/utils/api-client.js');
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem('taca_refresh_token', 'refresh-1');

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    const quotaStorage = {
      getItem: (k) => storage.getItem(k),
      setItem: (k, v) => {
        if (k === 'taca_auth_refresh_lock') {
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        storage.setItem(k, v);
      },
      removeItem: (k) => storage.removeItem(k),
    };

    const makeLockHandler = (tabId) =>
      createCrossTabRefreshHandler({
        tabId,
        lockTtlMs: 300,
        heartbeatMs: 100,
        lockWaitMs: 500,
        verifyDelayMs: 10,
        pollIntervalMs: 10,
        getStorage: () => quotaStorage,
      });

    let refreshCalls = 0;
    const err1 = make401({ url: '/orders' });
    const err2 = make401({ url: '/cart' });

    const [r1, r2] = await Promise.allSettled([
      makeLockHandler('tab-quota-1')('expired-access-1', err1, async () => {
        refreshCalls += 1;
        return 'should-not-refresh-1';
      }),
      makeLockHandler('tab-quota-2')('expired-access-1', err2, async () => {
        refreshCalls += 1;
        return 'should-not-refresh-2';
      }),
    ]);

    assert.equal(r1.status, 'rejected');
    assert.equal(r2.status, 'rejected');
    assert.equal(r1.reason?.response?.status, 401);
    assert.equal(r2.reason?.response?.status, 401);
    assert.equal(refreshCalls, 0);
  });

  it('12) true interleaving inside verifyDelayMs elects only one tab winner and prevents dual refresh', async () => {
    const { createCrossTabRefreshHandler } = await import('../shared/utils/api-client.js');
    storage.setItem('taca_access_token', 'expired-access-1');

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    let tab2Triggered = false;
    let refreshCalls = 0;
    let tab2Promise = null;

    const tab2Lock = createCrossTabRefreshHandler({
      tabId: 'tab-winner',
      lockTtlMs: 300,
      heartbeatMs: 100,
      lockWaitMs: 1000,
      verifyDelayMs: 20,
      pollIntervalMs: 10,
    });

    // Inject tab-2's overwrite right when tab-1 finishes initial setItem and enters verifyDelayMs
    const racingStorage = {
      getItem: (k) => storage.getItem(k),
      setItem: (k, v) => {
        storage.setItem(k, v);
        if (k === 'taca_auth_refresh_lock' && !tab2Triggered && v.includes('tab-loser')) {
          tab2Triggered = true;
          // Force tab-2 past existingLock check by temporarily clearing so both tabs collide in verify window
          storage.removeItem('taca_auth_refresh_lock');
          tab2Promise = tab2Lock('expired-access-1', make401({ url: '/b' }), async () => {
            refreshCalls += 1;
            await new Promise((r) => setTimeout(r, 40));
            storage.setItem('taca_access_token', 'fresh-from-winner');
            return 'fresh-from-winner';
          });
        }
      },
      removeItem: (k) => storage.removeItem(k),
    };

    const tab1Lock = createCrossTabRefreshHandler({
      tabId: 'tab-loser',
      lockTtlMs: 300,
      heartbeatMs: 100,
      lockWaitMs: 1000,
      verifyDelayMs: 25,
      pollIntervalMs: 10,
      getStorage: () => racingStorage,
    });

    const t1 = await tab1Lock('expired-access-1', make401({ url: '/a' }), async () => {
      const latest = storage.getItem('taca_access_token');
      if (latest && latest !== 'expired-access-1') return latest;
      refreshCalls += 1;
      return 'should-not-run-for-loser';
    });
    const t2 = await tab2Promise;

    assert.equal(refreshCalls, 1);
    assert.equal(t1, 'fresh-from-winner');
    assert.equal(t2, 'fresh-from-winner');
    assert.equal(storage.getItem('taca_auth_refresh_lock'), null);
  });

  it('13) reuses token updated by another tab even when waiting request has failedAccessToken === null', async () => {
    const { createCrossTabRefreshHandler } = await import('../shared/utils/api-client.js');
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem(
      'taca_auth_refresh_lock',
      JSON.stringify({ owner: 'other-tab', expiresAt: Date.now() + 500 })
    );

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    const handler = createCrossTabRefreshHandler({
      tabId: 'tab-null-failed',
      lockTtlMs: 300,
      heartbeatMs: 100,
      lockWaitMs: 1000,
      verifyDelayMs: 10,
      pollIntervalMs: 10,
    });

    let refreshCalls = 0;
    setTimeout(() => {
      storage.setItem('taca_access_token', 'fresh-token-while-waiting');
      storage.removeItem('taca_auth_refresh_lock');
    }, 25);

    const token = await handler(null, make401({ url: '/orders' }), async () => {
      refreshCalls += 1;
      return 'should-not-refresh';
    });

    assert.equal(refreshCalls, 0);
    assert.equal(token, 'fresh-token-while-waiting');
  });

  it('14) logout while refresh is in-flight does not resurrect cleared session', async () => {
    storage.setItem('taca_access_token', 'expired-access-1');
    storage.setItem('taca_refresh_token', 'refresh-1');
    storage.setItem('taca_user', JSON.stringify({ id: 'u1' }));

    Object.defineProperty(globalThis, 'navigator', {
      value: { locks: createInMemoryLocks() },
      configurable: true,
      writable: true,
    });

    axios.post = async () => {
      // Simulate user logging out while /auth/refresh is in flight
      storage.removeItem('taca_access_token');
      storage.removeItem('taca_refresh_token');
      storage.removeItem('taca_user');
      return {
        data: {
          data: {
            tokens: {
              access_token: 'resurrected-access',
              refresh_token: 'resurrected-refresh',
            },
          },
        },
      };
    };

    apiClient.defaults.adapter = async (config) => {
      throw make401(config);
    };

    await assert.rejects(() => apiClient.get('/orders'), (err) => err?.response?.status === 401);
    assert.equal(storage.getItem('taca_access_token'), null);
    assert.equal(storage.getItem('taca_refresh_token'), null);
    assert.equal(storage.getItem('taca_user'), null);
  });

  it('15) account switch A -> B while request A is in-flight never reuses B token or refreshes with B token', async () => {
    const makeJwt = (sub) => {
      const hdr = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString('base64url');
      const pld = Buffer.from(JSON.stringify({ sub })).toString('base64url');
      return `${hdr}.${pld}.sig`;
    };
    const tokenA = makeJwt('user-A');
    const tokenB = makeJwt('user-B');

    storage.setItem('taca_access_token', tokenA);
    storage.setItem('taca_refresh_token', 'refresh-A');

    Object.defineProperty(globalThis, 'navigator', {
      value: { locks: createInMemoryLocks() },
      configurable: true,
      writable: true,
    });

    let refreshCalls = 0;
    axios.post = async () => {
      refreshCalls += 1;
      throw new Error('Must not refresh using Account B refresh token for Account A request');
    };

    apiClient.defaults.adapter = async (config) => {
      // Simulate user switching to Account B before Account A 401 finishes handling
      storage.setItem('taca_access_token', tokenB);
      storage.setItem('taca_refresh_token', 'refresh-B');
      throw make401(config);
    };

    await assert.rejects(() => apiClient.get('/users/me'), (err) => err?.response?.status === 401);
    assert.equal(refreshCalls, 0);
    assert.equal(storage.getItem('taca_access_token'), tokenB);
    assert.equal(storage.getItem('taca_refresh_token'), 'refresh-B');
  });
});
