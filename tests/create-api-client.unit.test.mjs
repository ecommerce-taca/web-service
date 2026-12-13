import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import axios, { AxiosError } from 'axios';
import { createApiClient, unwrapApiResponse } from '../shared/utils/create-api-client.js';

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
});
