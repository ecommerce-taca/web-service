import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { orderApi } = await import('../apps/buyer/src/features/account/services/order.api.js');
const { shopApi } = await import('../apps/buyer/src/features/shops/services/shop.api.js');
const { voucherApi } = await import('../apps/buyer/src/features/account/services/voucher.api.js');
const {
  applyOptimisticFavoriteToggle,
  executeFavoritesServerSync,
  handleFavoriteMutationError,
  mergeServerAndUnsyncedGuestFavorites,
  reconcileMergedWithConcurrentMutations,
  summarizeGuestSyncRejections,
} = await import('../apps/buyer/src/features/products/utils/favoritesSync.js');

const makeAxiosRejection = (config, status, data, code = 'ERR_BAD_REQUEST') =>
  new AxiosError(
    `Request failed with status code ${status}`,
    code,
    config,
    {},
    status > 0
      ? {
          status,
          statusText: String(status),
          headers: {},
          config,
          data,
        }
      : undefined
  );

describe('Phase 3C – Buyer Silent Failures (ERR-08)', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('Orders API propagates live errors instead of returning demo orders, while preserving Mock Mode', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 503, { error: { message: 'Order DB unavailable' } });
    };

    await assert.rejects(
      () => orderApi.getOrders({ page: 1, size: 20 }),
      (err) => err?.response?.status === 503
    );

    storage.setItem('taca_mock_mode', 'true');
    const mockRes = await orderApi.getOrders({ page: 1, size: 20 });
    assert.ok(Array.isArray(mockRes.data) && mockRes.data.length > 0);
  });

  it('FollowingShops API propagates live errors for getFollowingShops, unfollowShop, and getShopProfile', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, { error: { message: 'Shop service down' } });
    };

    await assert.rejects(() => shopApi.getFollowingShops(), (e) => e?.response?.status === 500);
    await assert.rejects(() => shopApi.unfollowShop('shop-1'), (e) => e?.response?.status === 500);
    await assert.rejects(() => shopApi.getShopProfile('shop-1'), (e) => e?.response?.status === 500);

    storage.setItem('taca_mock_mode', 'true');
    const mockFollowing = await shopApi.getFollowingShops();
    assert.ok(Array.isArray(mockFollowing.data));
  });

  it('Vouchers API propagates live errors for getVouchers and getVoucherRedemptions', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 502, { error: { message: 'Voucher gateway timeout' } });
    };

    await assert.rejects(() => voucherApi.getVouchers({}), (e) => e?.response?.status === 502);
    await assert.rejects(() => voucherApi.getVoucherRedemptions({}), (e) => e?.response?.status === 502);

    storage.setItem('taca_mock_mode', 'true');
    const mockVouchers = await voucherApi.getVouchers({});
    assert.ok(Array.isArray(mockVouchers.data?.data) && mockVouchers.data.data.length > 0);
  });

  it('Favorites guest sync aggregates multiple Promise.allSettled rejections into 1 summary and ignores cancellations', () => {
    const cancelErr = new AxiosError('canceled', 'ERR_CANCELED');
    const onlyCancel = summarizeGuestSyncRejections([
      { status: 'fulfilled', value: {} },
      { status: 'rejected', reason: cancelErr },
    ]);
    assert.equal(onlyCancel, null);

    const multiRejected = summarizeGuestSyncRejections([
      { status: 'rejected', reason: new Error('500') },
      { status: 'fulfilled', value: {} },
      { status: 'rejected', reason: new Error('503') },
      { status: 'rejected', reason: cancelErr },
    ]);
    assert.equal(multiRejected.rejectedCount, 2);
    assert.match(multiRejected.message, /2 sản phẩm yêu thích/);
  });

  it('Favorites mutation error rolls back only target item, preserves concurrent changes, and suppresses stale/cancelled errors', () => {
    const toasts = [];
    let current = [{ id: 'p0', name: 'Item 0' }];
    const setFavorites = (updater) => {
      current = typeof updater === 'function' ? updater(current) : updater;
    };

    const mutationVersions = new Map();
    const sessionGen = { current: 1 };

    // 1. Toggle A (add) then Toggle B (add)
    const optA = applyOptimisticFavoriteToggle(current, 'A', { id: 'A', name: 'Item A' });
    current = optA.nextList;
    mutationVersions.set('A', 1);

    const optB = applyOptimisticFavoriteToggle(current, 'B', { id: 'B', name: 'Item B' });
    current = optB.nextList;
    mutationVersions.set('B', 1);

    // B succeeds; A fails later -> A rolls back, B MUST remain
    const rawErr = makeAxiosRejection({ url: '/users/me/favorites' }, 500, {
      message: 'SQLSTATE 23505 raw exception',
    });
    handleFavoriteMutationError({
      err: rawErr,
      targetId: 'A',
      mutationVersion: 1,
      getCurrentMutationVersion: (id) => mutationVersions.get(id),
      sessionGeneration: 1,
      getCurrentSessionGeneration: () => sessionGen.current,
      rollbackInfo: { targetId: 'A', ...optA },
      setFavorites,
      notifyError: (msg) => toasts.push(msg),
      fallbackMessage: 'Không thể thêm sản phẩm vào danh sách yêu thích.',
    });

    assert.deepEqual(
      current.map((x) => x.id),
      ['B', 'p0']
    );
    assert.equal(toasts.length, 1);
    assert.doesNotMatch(toasts[0], /SQLSTATE|23505/i);

    // 2. Two consecutive toggles on same item B (remove v2, then add v3): old failure v2 must NOT roll back v3
    const optBRemove = applyOptimisticFavoriteToggle(current, 'B', { id: 'B', name: 'Item B' });
    current = optBRemove.nextList;
    mutationVersions.set('B', 2);

    const optBReAdd = applyOptimisticFavoriteToggle(current, 'B', { id: 'B', name: 'Item B' });
    current = optBReAdd.nextList;
    mutationVersions.set('B', 3);

    const rolledBackStale = handleFavoriteMutationError({
      err: new Error('500'),
      targetId: 'B',
      mutationVersion: 2,
      getCurrentMutationVersion: (id) => mutationVersions.get(id),
      sessionGeneration: 1,
      getCurrentSessionGeneration: () => sessionGen.current,
      rollbackInfo: { targetId: 'B', ...optBRemove },
      setFavorites,
      notifyError: (msg) => toasts.push(msg),
      fallbackMessage: 'Không thể bỏ sản phẩm khỏi danh sách yêu thích.',
    });

    assert.equal(rolledBackStale, false);
    assert.ok(current.some((x) => x.id === 'B'));
    assert.equal(toasts.length, 1);

    // 3. Cancellation rolls back target item without showing error toast
    const cancelErr = new AxiosError('canceled', 'ERR_CANCELED');
    const rolledBackCancel = handleFavoriteMutationError({
      err: cancelErr,
      targetId: 'B',
      mutationVersion: 3,
      getCurrentMutationVersion: (id) => mutationVersions.get(id),
      sessionGeneration: 1,
      getCurrentSessionGeneration: () => sessionGen.current,
      rollbackInfo: { targetId: 'B', ...optBReAdd },
      setFavorites,
      notifyError: (msg) => toasts.push(msg),
      fallbackMessage: 'Không thể thêm sản phẩm vào danh sách yêu thích.',
    });
    assert.equal(rolledBackCancel, true);
    assert.ok(!current.some((x) => x.id === 'B'));
    assert.equal(toasts.length, 1);
  });

  it('BUG-02: Partial guest sync preserves rejected items in state & localStorage and Retry avoids duplicates', () => {
    const uuid1 = '11111111-1111-4111-8111-111111111111';
    const uuid2 = '22222222-2222-4222-8222-222222222222';
    const guestList = [
      { id: uuid1, product_id: uuid1, name: 'Guest 1' },
      { id: uuid2, product_id: uuid2, name: 'Guest 2' },
    ];

    const firstMerge = mergeServerAndUnsyncedGuestFavorites({
      serverItems: [{ id: uuid1, product_id: uuid1, name: 'Server 1' }],
      currentFavorites: guestList,
      guestIdsToSync: [uuid1, uuid2],
      settledResults: [
        { status: 'fulfilled', value: {} },
        { status: 'rejected', reason: new Error('503') },
      ],
    });
    storage.setItem('taca_user_favorites', JSON.stringify(firstMerge));

    const persistedAfterPartial = JSON.parse(storage.getItem('taca_user_favorites'));
    assert.deepEqual(
      persistedAfterPartial.map((x) => x.id),
      [uuid1, uuid2]
    );

    // Retry succeeds for uuid2; uuid1 is already on server -> no duplicates
    const retryMerge = mergeServerAndUnsyncedGuestFavorites({
      serverItems: [
        { id: uuid1, product_id: uuid1, name: 'Server 1' },
        { id: uuid2, product_id: uuid2, name: 'Server 2' },
      ],
      currentFavorites: persistedAfterPartial,
      guestIdsToSync: [uuid2],
      settledResults: [{ status: 'fulfilled', value: {} }],
    });

    assert.deepEqual(
      retryMerge.map((x) => x.id),
      [uuid1, uuid2]
    );
  });

  it('BUG-03: Slow User A sync and logout-during-sync cannot overwrite User B state/localStorage or emit stale toasts', async () => {
    const uuidRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let currentSyncId = 0;
    let activeUser = 'user-A';
    let state = [];
    const warnings = [];
    const errors = [];

    const setStateAndStorage = (next) => {
      state = next;
      storage.setItem('taca_user_favorites', JSON.stringify(next));
    };

    let resolveUserAList;
    const reqIdA = ++currentSyncId;
    const sessionA = activeUser;
    const syncAPromise = executeFavoritesServerSync({
      requestId: reqIdA,
      isStale: () => currentSyncId !== reqIdA || activeUser !== sessionA,
      currentFavorites: [],
      uuidRegex: uuidRE,
      fetchServerList: () =>
        new Promise((resolve) => {
          resolveUserAList = resolve;
        }),
      addServerFavorite: async () => ({}),
      hydrateItems: async (ids) => ids.map((id) => ({ id, product_id: id, name: `A-${id}` })),
      onMerged: setStateAndStorage,
      onGuestSyncWarning: (m) => warnings.push(m),
      onError: (m) => errors.push(m),
    });

    // Switch to User B while User A is still in flight
    activeUser = 'user-B';
    const reqIdB = ++currentSyncId;
    const sessionB = activeUser;
    await executeFavoritesServerSync({
      requestId: reqIdB,
      isStale: () => currentSyncId !== reqIdB || activeUser !== sessionB,
      currentFavorites: [],
      uuidRegex: uuidRE,
      fetchServerList: async () => ({
        data: [{ product_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }],
      }),
      addServerFavorite: async () => ({}),
      hydrateItems: async (ids) => ids.map((id) => ({ id, product_id: id, name: `B-${id}` })),
      onMerged: setStateAndStorage,
      onGuestSyncWarning: (m) => warnings.push(m),
      onError: (m) => errors.push(m),
    });

    // User A finally resolves -> must be ignored!
    resolveUserAList({ data: [{ product_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }] });
    const resA = await syncAPromise;

    assert.equal(resA.status, 'stale');
    assert.deepEqual(
      state.map((x) => x.id),
      ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']
    );
    assert.deepEqual(
      JSON.parse(storage.getItem('taca_user_favorites')).map((x) => x.id),
      ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']
    );

    // Logout during in-flight sync: old request must NOT write to localStorage after logout clears it
    let resolveBeforeLogout;
    const reqIdC = ++currentSyncId;
    const sessionC = activeUser;
    const syncBeforeLogout = executeFavoritesServerSync({
      requestId: reqIdC,
      isStale: () => currentSyncId !== reqIdC || activeUser !== sessionC,
      currentFavorites: [],
      uuidRegex: uuidRE,
      fetchServerList: () =>
        new Promise((resolve) => {
          resolveBeforeLogout = resolve;
        }),
      addServerFavorite: async () => ({}),
      hydrateItems: async (ids) => ids.map((id) => ({ id, product_id: id })),
      onMerged: setStateAndStorage,
      onGuestSyncWarning: (m) => warnings.push(m),
      onError: (m) => errors.push(m),
    });

    // Logout occurs
    activeUser = '';
    currentSyncId += 1;
    setStateAndStorage([]);

    resolveBeforeLogout({ data: [{ product_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }] });
    const resC = await syncBeforeLogout;
    assert.equal(resC.status, 'stale');
    assert.deepEqual(JSON.parse(storage.getItem('taca_user_favorites')), []);
    assert.equal(warnings.length, 0);
    assert.equal(errors.length, 0);
  });

  it('BUG-04: Concurrent toggle/remove during hydration preserves new mutations and server items without duplicates', async () => {
    const uuidRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const itemA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const itemB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const mutationVersions = new Map();

    // 1. Toggle-add A while hydrate is in flight -> A remains and server B is preserved
    let latestState = [];
    let resolveHydrate1;
    const hydrateStarted1 = new Promise((res) => {
      const check = () => (resolveHydrate1 ? res() : setTimeout(check, 0));
      check();
    });
    const startSnap1 = new Map(mutationVersions);
    const sync1 = executeFavoritesServerSync({
      requestId: 1,
      isStale: () => false,
      currentFavorites: [],
      uuidRegex: uuidRE,
      fetchServerList: async () => ({ data: [{ product_id: itemB }] }),
      addServerFavorite: async () => ({}),
      hydrateItems: () =>
        new Promise((resolve) => {
          resolveHydrate1 = resolve;
        }),
      onMerged: (merged) => {
        latestState = reconcileMergedWithConcurrentMutations({
          mergedItems: merged,
          latestFavorites: latestState,
          mutationVersionsAtStart: startSnap1,
          getCurrentMutationVersion: (id) => mutationVersions.get(id),
        });
      },
    });

    await hydrateStarted1;
    // User toggles A on during hydration
    latestState = applyOptimisticFavoriteToggle(latestState, itemA, {
      id: itemA,
      product_id: itemA,
      name: 'Optimistic A',
    }).nextList;
    mutationVersions.set(itemA, 1);

    resolveHydrate1([{ id: itemB, product_id: itemB, name: 'Server B' }]);
    await sync1;
    assert.deepEqual(
      latestState.map((x) => x.id),
      [itemA, itemB]
    );

    // 2. Remove A while hydrate (which still includes A and B) is in flight -> A is NOT restored, B stays
    latestState = [
      { id: itemA, product_id: itemA, name: 'A' },
      { id: itemB, product_id: itemB, name: 'B' },
    ];
    let resolveHydrate2;
    const hydrateStarted2 = new Promise((res) => {
      const check = () => (resolveHydrate2 ? res() : setTimeout(check, 0));
      check();
    });
    const startSnap2 = new Map(mutationVersions);
    const sync2 = executeFavoritesServerSync({
      requestId: 2,
      isStale: () => false,
      currentFavorites: latestState,
      uuidRegex: uuidRE,
      fetchServerList: async () => ({ data: [{ product_id: itemA }, { product_id: itemB }] }),
      addServerFavorite: async () => ({}),
      hydrateItems: () =>
        new Promise((resolve) => {
          resolveHydrate2 = resolve;
        }),
      onMerged: (merged) => {
        latestState = reconcileMergedWithConcurrentMutations({
          mergedItems: merged,
          latestFavorites: latestState,
          mutationVersionsAtStart: startSnap2,
          getCurrentMutationVersion: (id) => mutationVersions.get(id),
        });
      },
    });

    await hydrateStarted2;
    // User removes A during hydration
    latestState = latestState.filter((x) => x.id !== itemA);
    mutationVersions.set(itemA, (mutationVersions.get(itemA) || 0) + 1);

    resolveHydrate2([
      { id: itemA, product_id: itemA, name: 'Server A' },
      { id: itemB, product_id: itemB, name: 'Server B' },
    ]);
    await sync2;
    assert.deepEqual(
      latestState.map((x) => x.id),
      [itemB]
    );

    // 3. Session changes during hydrate -> old hydrate result is discarded
    let session = 'user-1';
    let resolveHydrate3;
    const hydrateStarted3 = new Promise((res) => {
      const check = () => (resolveHydrate3 ? res() : setTimeout(check, 0));
      check();
    });
    let stateAfterSessionChange = [{ id: 'user-2-item', product_id: 'user-2-item', name: 'User 2' }];
    const sync3 = executeFavoritesServerSync({
      requestId: 3,
      isStale: () => session !== 'user-1',
      currentFavorites: [],
      uuidRegex: uuidRE,
      fetchServerList: async () => ({ data: [{ product_id: itemA }] }),
      addServerFavorite: async () => ({}),
      hydrateItems: () =>
        new Promise((resolve) => {
          resolveHydrate3 = resolve;
        }),
      onMerged: (merged) => {
        stateAfterSessionChange = merged;
      },
    });

    await hydrateStarted3;
    session = 'user-2';
    resolveHydrate3([{ id: itemA, product_id: itemA, name: 'Old User 1 A' }]);
    const res3 = await sync3;
    assert.equal(res3.status, 'stale');
    assert.deepEqual(
      stateAfterSessionChange.map((x) => x.id),
      ['user-2-item']
    );
  });

  it('Buyer UI files in scope use getSafeErrorMessage/isCancellation, AlertBanner/Toast, and no window.alert', () => {
    const files = [
      'apps/buyer/src/features/account/pages/OrdersPage.jsx',
      'apps/buyer/src/features/account/pages/OrderDetailPage.jsx',
      'apps/buyer/src/features/account/components/OrderCard.jsx',
      'apps/buyer/src/features/account/pages/FollowingShopsPage.jsx',
      'apps/buyer/src/features/shops/components/ShopHero.jsx',
      'apps/buyer/src/features/account/pages/VouchersPage.jsx',
      'apps/buyer/src/features/checkout/components/ApplyVoucherModal.jsx',
      'apps/buyer/src/features/products/contexts/FavoritesProvider.jsx',
      'apps/buyer/src/features/products/utils/favoritesSync.js',
      'apps/buyer/src/features/account/pages/WishlistPage.jsx',
    ];

    for (const rel of files) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.doesNotMatch(content, /\balert\s*\(/, `${rel} must not call window.alert`);
      if (rel.endsWith('FavoritesProvider.jsx')) {
        assert.match(content, /favoritesSync/, `${rel} must delegate error handling to favoritesSync`);
      } else if (!rel.endsWith('WishlistPage.jsx')) {
        assert.match(content, /getSafeErrorMessage/, `${rel} must use getSafeErrorMessage`);
        assert.match(content, /isCancellation/, `${rel} must use isCancellation`);
      }
      if (
        rel.endsWith('OrdersPage.jsx') ||
        rel.endsWith('FollowingShopsPage.jsx') ||
        rel.endsWith('VouchersPage.jsx') ||
        rel.endsWith('ApplyVoucherModal.jsx') ||
        rel.endsWith('WishlistPage.jsx')
      ) {
        assert.match(content, /AlertBanner/, `${rel} must render AlertBanner error state`);
        assert.match(content, /Thử lại/, `${rel} must provide Retry action`);
      }
    }
  });
});
