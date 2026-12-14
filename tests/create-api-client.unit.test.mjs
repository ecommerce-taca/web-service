import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import axios, { AxiosError } from 'axios';
import {
  createApiClient,
  shouldAttemptTokenRefreshOn401,
  unwrapApiResponse,
} from '../shared/utils/create-api-client.js';

function make401(config, code = 'UNAUTHORIZED') {
  const err = new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config);
  err.response = {
    status: 401,
    data: { error: { code, message: 'Expired token' } },
    config,
  };
  return err;
}

describe('createApiClient (platform-agnostic factory)', () => {
  const originalAxiosPost = axios.post;

  afterEach(() => {
    axios.post = originalAxiosPost;
  });

  it('attaches async token, refreshes once on concurrent 401s, and retries requests', async () => {
    const store = new Map([
      ['access', 'expired-mobile-token'],
      ['refresh', 'mobile-refresh-1'],
    ]);
    let refreshCount = 0;
    let logoutCalled = 0;

    axios.post = async (url, body) => {
      assert.equal(url, 'https://api.taca.test/api/v1/auth/refresh');
      assert.equal(body.refresh_token, 'mobile-refresh-1');
      refreshCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      return {
        data: {
          data: {
            tokens: {
              access_token: 'fresh-mobile-token',
              refresh_token: 'mobile-refresh-2',
            },
          },
        },
      };
    };

    const client = createApiClient({
      baseURL: 'https://api.taca.test/api/v1/',
      getAccessToken: async () => store.get('access') || null,
      getRefreshToken: async () => store.get('refresh') || null,
      setTokens: async ({ accessToken, refreshToken }) => {
        if (accessToken) store.set('access', accessToken);
        if (refreshToken) store.set('refresh', refreshToken);
      },
      clearSession: async () => {
        store.clear();
      },
      onAuthLogout: () => {
        logoutCalled += 1;
      },
    });

    client.defaults.adapter = async (config) => {
      const auth = config.headers?.Authorization || config.headers?.get?.('Authorization');
      if (auth === 'Bearer expired-mobile-token') {
        throw make401(config);
      }
      return { status: 200, statusText: 'OK', headers: {}, config, data: { data: { url: config.url, auth } } };
    };

    const [a, b] = await Promise.all([
      client.get('/orders'),
      client.get('/cart'),
    ]);

    assert.equal(refreshCount, 1);
    assert.equal(logoutCalled, 0);
    assert.equal(store.get('access'), 'fresh-mobile-token');
    assert.equal(store.get('refresh'), 'mobile-refresh-2');
    assert.equal(unwrapApiResponse(a).auth, 'Bearer fresh-mobile-token');
    assert.equal(unwrapApiResponse(b).auth, 'Bearer fresh-mobile-token');
  });

  it('clears session and invokes onAuthLogout when refresh fails', async () => {
    const store = new Map([
      ['access', 'expired-token'],
      ['refresh', 'bad-refresh'],
    ]);
    let logoutCalled = 0;

    axios.post = async () => {
      throw make401({ url: '/auth/refresh' }, 'AUTH_REFRESH_EXPIRED');
    };

    const client = createApiClient({
      baseURL: 'http://10.0.2.2:8081/api/v1',
      getAccessToken: async () => store.get('access') || null,
      getRefreshToken: async () => store.get('refresh') || null,
      clearSession: async () => {
        store.clear();
      },
      onAuthLogout: () => {
        logoutCalled += 1;
      },
    });

    client.defaults.adapter = async (config) => {
      throw make401(config);
    };

    await assert.rejects(() => client.get('/users/me'));
    assert.equal(store.size, 0);
    assert.equal(logoutCalled, 1);
  });

  it('classifies 401 error codes via allowlist: refreshes only on access-JWT codes and skips NOTIFICATION_UNAUTHENTICATED and unknown codes', async () => {
    const refreshableCodes = [
      'AUTH_TOKEN_EXPIRED',
      'AUTH_TOKEN_INVALID',
      'GATEWAY_TOKEN_EXPIRED',
      'GATEWAY_TOKEN_INVALID',
      'GATEWAY_AUTH_REQUIRED',
      'UNAUTHORIZED',
    ];
    for (const code of refreshableCodes) {
      assert.equal(
        shouldAttemptTokenRefreshOn401(make401({ url: '/orders' }, code)),
        true,
        `Expected ${code} to allow token refresh`
      );
    }

    const nonRefreshableCodes = [
      'NOTIFICATION_UNAUTHENTICATED',
      'CART_UNAUTHENTICATED',
      'INVENTORY_UNAUTHENTICATED',
      'PAYMENT_UNAUTHENTICATED',
      'SHIPMENT_UNAUTHENTICATED',
      'AUTH_MFA_REQUIRED',
      'AUTH_MFA_INVALID',
      'AUTH_CURRENT_PASSWORD_INVALID',
      'AUTH_INVALID_CREDENTIALS',
      'AUTH_GOOGLE_TOKEN_INVALID',
      'SOME_UNKNOWN_401_CODE',
      '',
      undefined,
    ];
    for (const code of nonRefreshableCodes) {
      const err = make401({ url: '/notifications/unread-count' }, code);
      if (code === undefined) {
        delete err.response.data.error.code;
      }
      assert.equal(
        shouldAttemptTokenRefreshOn401(err),
        false,
        `Expected ${String(code)} NOT to trigger token refresh`
      );
    }

    // 1. NOTIFICATION_UNAUTHENTICATED must not call /auth/refresh, clear tokens, or emit logout, and must attach normalizedError
    {
      const store = new Map([
        ['access', 'valid-access'],
        ['refresh', 'valid-refresh'],
      ]);
      let refreshCount = 0;
      let logoutCount = 0;
      axios.post = async () => {
        refreshCount += 1;
        throw new Error('Should not call /auth/refresh on NOTIFICATION_UNAUTHENTICATED');
      };

      const client = createApiClient({
        baseURL: 'https://api.taca.test/api/v1',
        getAccessToken: async () => store.get('access') || null,
        getRefreshToken: async () => store.get('refresh') || null,
        clearSession: async () => store.clear(),
        onAuthLogout: () => { logoutCount += 1; },
      });

      client.defaults.adapter = async (config) => {
        throw make401(config, 'NOTIFICATION_UNAUTHENTICATED');
      };

      let caught = null;
      try {
        await client.get('/notifications/unread-count');
      } catch (err) {
        caught = err;
      }
      assert.ok(caught);
      assert.equal(caught.response?.status, 401);
      assert.equal(caught.normalizedError?.category, 'authentication');
      assert.ok(caught.normalizedError?.userMessage);
      assert.equal(refreshCount, 0);
      assert.equal(logoutCount, 0);
      assert.equal(store.get('access'), 'valid-access');
      assert.equal(store.get('refresh'), 'valid-refresh');
    }

    // 2. AUTH_MFA_REQUIRED must not call /auth/refresh or clear session
    {
      const store = new Map([
        ['access', 'valid-access'],
        ['refresh', 'valid-refresh'],
      ]);
      let refreshCount = 0;
      let logoutCount = 0;
      axios.post = async () => {
        refreshCount += 1;
        throw new Error('Should not call /auth/refresh');
      };

      const client = createApiClient({
        baseURL: 'https://api.taca.test/api/v1',
        getAccessToken: async () => store.get('access') || null,
        getRefreshToken: async () => store.get('refresh') || null,
        clearSession: async () => store.clear(),
        onAuthLogout: () => { logoutCount += 1; },
      });

      client.defaults.adapter = async (config) => {
        throw make401(config, 'AUTH_MFA_REQUIRED');
      };

      await assert.rejects(() => client.put('/admin/fees', {}), (err) => err?.response?.status === 401);
      assert.equal(refreshCount, 0);
      assert.equal(logoutCount, 0);
      assert.equal(store.get('access'), 'valid-access');
      assert.equal(store.get('refresh'), 'valid-refresh');
    }

    // 3. Valid access-token-expired code (AUTH_TOKEN_EXPIRED) refreshes once and does not loop even if retry also 401s
    {
      const store = new Map([
        ['access', 'expired-access'],
        ['refresh', 'valid-refresh'],
      ]);
      let refreshCount = 0;
      let adapterCalls = 0;
      axios.post = async () => {
        refreshCount += 1;
        return {
          data: {
            data: {
              tokens: {
                access_token: 'fresh-access',
                refresh_token: 'fresh-refresh',
              },
            },
          },
        };
      };

      const client = createApiClient({
        baseURL: 'https://api.taca.test/api/v1',
        getAccessToken: async () => store.get('access') || null,
        getRefreshToken: async () => store.get('refresh') || null,
        setTokens: async ({ accessToken, refreshToken }) => {
          if (accessToken) store.set('access', accessToken);
          if (refreshToken) store.set('refresh', refreshToken);
        },
        clearSession: async () => store.clear(),
      });

      client.defaults.adapter = async (config) => {
        adapterCalls += 1;
        throw make401(config, 'AUTH_TOKEN_EXPIRED');
      };

      await assert.rejects(() => client.get('/orders'), (err) => err?.response?.status === 401);
      assert.equal(refreshCount, 1);
      assert.equal(adapterCalls, 2);
      assert.equal(store.get('access'), 'fresh-access');
      assert.equal(store.get('refresh'), 'fresh-refresh');
    }
  });
});
