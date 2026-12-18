import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { fetchProductCoverMap } = await import('../shared/utils/adapters/product.adapter.js');
const { getUserScopeKey, persistAuthSession } = await import('../mobile/src/providers/auth-session.js');
const { sellerRealtimeService } = await import('../apps/seller/src/services/seller-realtime.service.js');
const {
  getPaymentStatusMeta,
  canPayOrderWithVnpay,
} = await import('../shared/utils/order-status.js');

const createMemoryStores = (initial = {}) => {
  const tokens = {
    access: initial.accessToken ?? null,
    refresh: initial.refreshToken ?? null,
    user: initial.user ?? null,
  };
  const kv = new Map(Object.entries(initial.kv || {}));

  return {
    tokens,
    kv,
    tokenStorage: {
      getAccessToken: async () => tokens.access,
      getRefreshToken: async () => tokens.refresh,
      setTokens: async ({ accessToken, refreshToken }) => {
        if (accessToken) tokens.access = accessToken;
        if (refreshToken) tokens.refresh = refreshToken;
      },
      getUser: async () => tokens.user,
      setUser: async (u) => {
        tokens.user = u;
      },
      clearSession: async () => {
        tokens.access = null;
        tokens.refresh = null;
        tokens.user = null;
      },
    },
    appStorage: {
      getJSON: async (key, fallback = null) => (kv.has(key) ? kv.get(key) : fallback),
      setJSON: async (key, value) => {
        kv.set(key, value);
      },
      remove: async (key) => {
        kv.delete(key);
      },
    },
    userStorageKey: 'taca_user',
    lastAccountKey: 'taca_last_account',
  };
};

describe('Performance, Leak & Race-Condition P0/P1 Fixes', () => {
  let originalAdapter;
  let originalMockMode;

  beforeEach(() => {
    originalAdapter = apiClient.defaults.adapter;
    originalMockMode = globalThis.localStorage.getItem('taca_mock_mode');
    globalThis.localStorage.setItem('taca_mock_mode', 'false');
    globalThis.localStorage.removeItem('taca_access_token');
    sellerRealtimeService.disconnect();
    sellerRealtimeService.lastKnownKycStatus = null;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    sellerRealtimeService.disconnect();
    sellerRealtimeService.lastKnownKycStatus = null;
    if (originalMockMode === null) {
      globalThis.localStorage.removeItem('taca_mock_mode');
    } else {
      globalThis.localStorage.setItem('taca_mock_mode', originalMockMode);
    }
  });

  it('P1: fetchProductCoverMap batches multiple product IDs into a single /products?product_ids=... call and caches results', async () => {
    const cache = new Map();
    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      calls.push({ url: config.url, params: config.params });
      return {
        data: {
          data: {
            items: [
              { product_id: 'p-1', media: [{ url: 'https://cdn.example/1.jpg', is_cover: true }] },
              { product_id: 'p-2', image: 'https://cdn.example/2.jpg' },
            ],
          },
        },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const first = await fetchProductCoverMap({
      productIds: ['p-1', 'p-2', 'p-1'],
      apiClient,
      cache,
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/products');
    assert.equal(calls[0].params.product_ids, 'p-1,p-2');
    assert.deepEqual(first, {
      'p-1': 'https://cdn.example/1.jpg',
      'p-2': 'https://cdn.example/2.jpg',
    });

    const second = await fetchProductCoverMap({
      productIds: ['p-2', 'p-1'],
      apiClient,
      cache,
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(second, first);
  });

  it('P1: fetchProductCoverMap keeps 1-ID /products/:id fast path and rethrows AbortError cancellations', async () => {
    const cache = new Map();
    const controller = new AbortController();
    const calls = [];

    apiClient.defaults.adapter = async (config) => {
      calls.push(config.url);
      const err = new Error('canceled');
      err.name = 'AbortError';
      err.code = 'ERR_CANCELED';
      throw err;
    };

    await assert.rejects(
      () =>
        fetchProductCoverMap({
          productIds: ['p-solo'],
          apiClient,
          cache,
          signal: controller.signal,
        }),
      (err) => err?.name === 'AbortError' || err?.code === 'ERR_CANCELED' || err?.isAborted === true
    );
    assert.equal(calls[0], '/products/p-solo');
  });

  it('P0: persistAuthSession derives userScopeKey and clears queryClient when switching users or missing previousScopeKey', async () => {
    assert.equal(getUserScopeKey(null), 'anon');
    assert.equal(getUserScopeKey({ user_id: 'u-42', email: 'a@taca.vn' }), 'u-42');
    assert.equal(getUserScopeKey({ email: 'only-email@taca.vn' }), 'only-email@taca.vn');

    const stores = createMemoryStores();
    let clearCount = 0;
    const queryClient = {
      clear: () => {
        clearCount += 1;
      },
    };

    await persistAuthSession({
      session: { accessToken: 'at-2', refreshToken: 'rt-2', user: { id: 'user-2' } },
      ...stores,
      authApi: { getCurrentUser: async () => ({ id: 'user-2' }) },
      queryClient,
      previousScopeKey: 'user-1',
    });
    assert.equal(clearCount, 1);

    await persistAuthSession({
      session: { accessToken: 'at-2b', refreshToken: 'rt-2b', user: { id: 'user-2' } },
      ...stores,
      authApi: { getCurrentUser: async () => ({ id: 'user-2' }) },
      queryClient,
      previousScopeKey: 'user-2',
    });
    assert.equal(clearCount, 1);

    await persistAuthSession({
      session: { accessToken: 'at-3', refreshToken: 'rt-3', user: { id: 'user-3' } },
      ...stores,
      authApi: { getCurrentUser: async () => ({ id: 'user-3' }) },
      queryClient,
      previousScopeKey: 'anon',
    });
    assert.equal(clearCount, 2);
  });

  it('P0: SellerRealtimeService stops polling permanently after disconnect() even if an in-flight request resolves later', async () => {
    const scheduledCallbacks = [];
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    let fakeTimerId = 1;

    globalThis.setTimeout = (fn) => {
      const id = fakeTimerId++;
      scheduledCallbacks.push({ id, fn });
      return id;
    };
    globalThis.clearTimeout = (id) => {
      const idx = scheduledCallbacks.findIndex((t) => t.id === id);
      if (idx >= 0) scheduledCallbacks.splice(idx, 1);
    };

    let resolveInFlight;
    apiClient.defaults.adapter = (config) =>
      new Promise((resolve) => {
        resolveInFlight = () =>
          resolve({
            data: { data: { kyc_status: 'PENDING', shop_status: 'DRAFT' } },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          });
      });

    try {
      globalThis.localStorage.setItem('taca_access_token', 'seller-jwt-token');
      const events = [];
      const unsubscribe = sellerRealtimeService.subscribe((ev) => events.push(ev));

      assert.equal(sellerRealtimeService.isPolling, true);
      assert.equal(scheduledCallbacks.length, 1);

      const firstTickPromise = scheduledCallbacks.shift().fn();
      for (let i = 0; i < 6 && typeof resolveInFlight !== 'function'; i += 1) {
        await Promise.resolve();
      }
      assert.equal(typeof resolveInFlight, 'function');

      unsubscribe();
      assert.equal(sellerRealtimeService.isPolling, false);
      assert.equal(sellerRealtimeService.isConnected, false);

      resolveInFlight();
      await firstTickPromise;

      assert.equal(sellerRealtimeService.isPolling, false);
      assert.equal(scheduledCallbacks.length, 0);
      assert.equal(events.length, 0);
    } finally {
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  });

  it('P2: shared order-status preserves Web compact COD label vs Mobile COD label and VNPAY gating', () => {
    assert.equal(getPaymentStatusMeta('PENDING_COD', 'COD').label, 'Thanh toán khi nhận hàng (COD)');
    assert.equal(
      getPaymentStatusMeta('PENDING_COD', 'COD', { compactCodLabel: true }).label,
      'Thanh toán khi nhận hàng'
    );
    assert.equal(
      canPayOrderWithVnpay({ status: 'PENDING_PAYMENT', payment: { status: 'PENDING' } }),
      true
    );
    assert.equal(
      canPayOrderWithVnpay({ status: 'PENDING_PAYMENT', payment: { status: 'SUCCESS' } }),
      false
    );
  });
});
