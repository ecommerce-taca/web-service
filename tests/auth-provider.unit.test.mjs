import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAuthGate,
  hydrateAuthSession,
  performAuthLogout,
  persistAuthSession,
} from '../mobile/src/providers/auth-session.js';

function createMemoryStores(initial = {}) {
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
  };
}

describe('AuthProvider session lifecycle (TEST-01)', () => {
  it('hydrates as Guest when no access token exists, while restoring lastAccount summary', async () => {
    const stores = createMemoryStores({
      kv: {
        taca_last_account: { full_name: 'Nguyễn Minh Anh', email: 'minhanh@taca.vn' },
      },
    });
    let getCurrentUserCalled = 0;

    const result = await hydrateAuthSession({
      ...stores,
      authApi: {
        getCurrentUser: async () => {
          getCurrentUserCalled += 1;
          return { id: 'u1' };
        },
      },
      lastAccountKey: 'taca_last_account',
    });

    assert.equal(result.user, null);
    assert.equal(result.lastAccount?.email, 'minhanh@taca.vn');
    assert.equal(getCurrentUserCalled, 0);
  });

  it('hydrates and refreshes user profile from backend when access token exists', async () => {
    const cachedUser = { id: 'u1', full_name: 'Tên cũ', email: 'minhanh@taca.vn' };
    const freshUser = { id: 'u1', full_name: 'Nguyễn Minh Anh', email: 'minhanh@taca.vn' };
    const stores = createMemoryStores({
      accessToken: 'valid-token',
      user: cachedUser,
    });

    const result = await hydrateAuthSession({
      ...stores,
      authApi: {
        getCurrentUser: async () => freshUser,
      },
      lastAccountKey: 'taca_last_account',
    });

    assert.deepEqual(result.user, freshUser);
    assert.deepEqual(stores.tokens.user, freshUser);
  });

  it('preserves cached user when getCurrentUser fails due to offline error during hydrate', async () => {
    const cachedUser = { id: 'u1', full_name: 'Nguyễn Minh Anh', email: 'minhanh@taca.vn' };
    const stores = createMemoryStores({
      accessToken: 'cached-token',
      user: cachedUser,
    });

    const result = await hydrateAuthSession({
      ...stores,
      authApi: {
        getCurrentUser: async () => {
          throw new Error('Network Error');
        },
      },
      lastAccountKey: 'taca_last_account',
    });

    assert.deepEqual(result.user, cachedUser);
  });

  it('persists tokens, user, and lastAccount summary on login (including fetching user when omitted)', async () => {
    const stores = createMemoryStores();
    const fetchedUser = {
      id: 'u1',
      full_name: 'Nguyễn Minh Anh',
      email: 'minhanh@taca.vn',
      phone: '+84909123456',
    };

    const result = await persistAuthSession({
      session: { accessToken: 'new-at', refreshToken: 'new-rt', user: null },
      ...stores,
      authApi: {
        getCurrentUser: async () => fetchedUser,
      },
      lastAccountKey: 'taca_last_account',
    });

    assert.equal(stores.tokens.access, 'new-at');
    assert.equal(stores.tokens.refresh, 'new-rt');
    assert.deepEqual(result.user, fetchedUser);
    assert.deepEqual(stores.kv.get('taca_last_account'), {
      full_name: 'Nguyễn Minh Anh',
      email: 'minhanh@taca.vn',
      phone: '+84909123456',
    });
  });

  it('clears session tokens and query cache on logout even if remote signOut rejects', async () => {
    const stores = createMemoryStores({
      accessToken: 'at-1',
      refreshToken: 'rt-1',
      user: { id: 'u1' },
    });
    let queryCleared = 0;

    await assert.rejects(
      performAuthLogout({
        authApi: {
          signOut: async () => {
            throw new Error('Gateway 503');
          },
        },
        tokenStorage: stores.tokenStorage,
        queryClient: {
          clear: () => {
            queryCleared += 1;
          },
        },
      })
    );

    assert.equal(stores.tokens.access, null);
    assert.equal(stores.tokens.refresh, null);
    assert.equal(stores.tokens.user, null);
    assert.equal(queryCleared, 1);
  });

  it('blocks Auth Gate while hydrating (HIGH-02), opens modal for guest, and runs immediately for authenticated user', () => {
    let executedCount = 0;
    const action = () => {
      executedCount += 1;
    };

    // 1. Hydrating: must NOT open Auth Gate prematurely
    const whileHydrating = evaluateAuthGate({ user: null, isHydrating: true, action });
    assert.deepEqual(whileHydrating, {
      status: 'hydrating',
      shouldOpenModal: false,
      executed: false,
    });
    assert.equal(executedCount, 0);

    // 2. Guest after hydrate: must open Auth Gate
    const asGuest = evaluateAuthGate({ user: null, isHydrating: false, action });
    assert.deepEqual(asGuest, {
      status: 'guest',
      shouldOpenModal: true,
      executed: false,
    });
    assert.equal(executedCount, 0);

    // 3. Authenticated: executes action directly
    const asUser = evaluateAuthGate({ user: { id: 'u1' }, isHydrating: false, action });
    assert.deepEqual(asUser, {
      status: 'authenticated',
      shouldOpenModal: false,
      executed: true,
    });
    assert.equal(executedCount, 1);
  });
});
