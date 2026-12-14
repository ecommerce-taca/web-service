import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { shopApi, clearShopSlugCache } = await import('../apps/buyer/src/features/shops/services/shop.api.js');
const { productApi } = await import('../apps/buyer/src/features/products/services/product.api.js');
const { createShopHeroCoordinator } = await import(
  '../apps/buyer/src/features/shops/utils/shopProfileLoader.js'
);
const { getSafeErrorMessage, isCancellation } = await import(
  '../shared/utils/error-normalizer.js'
);

const SHOP_A_UUID = '01912f31-7a1b-7c12-9c55-8b1c34a6d921';
const SHOP_B_UUID = '01912f31-7a1b-7c12-9c55-8b1c34a6d999';
const SHOP_A_SLUG = 'tgdd-vip-mvp-1';
const SHOP_B_SLUG = 'fpt-shop-official';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flushMicrotasks = () => new Promise((r) => setTimeout(r, 0));

describe('Buyer Shop Slug-to-UUID Resolution', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('resolves shop slug via getShopProfile and uses UUID for follower count, products, and follow/unfollow', async () => {
    const requests = [];
    apiClient.defaults.adapter = async (config) => {
      requests.push({ method: config.method?.toUpperCase(), url: config.url });
      if (config.url === `/shops/${SHOP_A_SLUG}`) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: {
              id: SHOP_A_UUID,
              name: 'TGDD VIP',
              slug: SHOP_A_SLUG,
              is_verified: true,
              status: 'ACTIVE',
              follower_count: 120,
            },
            meta: { request_id: 'req-1' },
          },
        };
      }
      if (config.url === `/shops/${SHOP_A_UUID}/followers/count`) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: { shop_id: SHOP_A_UUID, follower_count: 120 } },
        };
      }
      if (config.url === `/shops/${SHOP_A_UUID}/products`) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: { items: [] } },
        };
      }
      if (config.url === `/shops/${SHOP_A_UUID}/follow`) {
        return {
          status: config.method?.toUpperCase() === 'DELETE' ? 204 : 201,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: { shop_id: SHOP_A_UUID } },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    const profileRes = await shopApi.getShopProfile(SHOP_A_SLUG);
    const profile = profileRes?.data || profileRes;
    assert.equal(profile.id, SHOP_A_UUID);

    await shopApi.getShopFollowerCount(profile.id);
    await productApi.getShopProducts(profile.id);
    await shopApi.followShop(profile.id);
    await shopApi.unfollowShop(profile.id);

    assert.deepEqual(requests, [
      { method: 'GET', url: `/shops/${SHOP_A_SLUG}` },
      { method: 'GET', url: `/shops/${SHOP_A_UUID}/followers/count` },
      { method: 'GET', url: `/shops/${SHOP_A_UUID}/products` },
      { method: 'POST', url: `/shops/${SHOP_A_UUID}/follow` },
      { method: 'DELETE', url: `/shops/${SHOP_A_UUID}/follow` },
    ]);
  });

  it('1) switching shop A -> shop B resets isFollowing and blocks follow until B resolves UUID', async () => {
    const profileB = deferred();
    const followCalls = [];
    let latestState = null;

    const coordinator = createShopHeroCoordinator({
      getShopProfile: async (idOrSlug) => {
        if (idOrSlug === SHOP_A_SLUG) {
          return { data: { id: SHOP_A_UUID, name: 'Shop A', slug: SHOP_A_SLUG, is_following: true } };
        }
        return profileB.promise;
      },
      getShopFollowerCount: async (uuid) => ({ data: { shop_id: uuid, follower_count: 50 } }),
      followShop: async (uuid) => {
        followCalls.push(['follow', uuid]);
      },
      unfollowShop: async (uuid) => {
        followCalls.push(['unfollow', uuid]);
      },
      getSafeErrorMessage,
      isCancellation,
      onStateChange: (s) => {
        latestState = s;
      },
    });

    const cleanupA = coordinator.loadShop(SHOP_A_SLUG);
    await flushMicrotasks();
    assert.equal(latestState.shop.id, SHOP_A_UUID);
    assert.equal(latestState.isFollowing, true);

    cleanupA();
    coordinator.loadShop(SHOP_B_SLUG);
    assert.equal(latestState.isFollowing, false);
    assert.equal(latestState.shop, null);
    assert.equal(latestState.loading, true);

    // Follow attempt while B is still resolving must be ignored
    await coordinator.toggleFollow();
    assert.deepEqual(followCalls, []);

    profileB.resolve({ data: { id: SHOP_B_UUID, name: 'Shop B', slug: SHOP_B_SLUG } });
    await flushMicrotasks();
    assert.equal(latestState.shop.id, SHOP_B_UUID);
    assert.equal(latestState.isFollowing, false);
  });

  it('2) request A completes before B: B data is displayed last', async () => {
    const profileA = deferred();
    const profileB = deferred();
    const loadedShops = [];
    let latestState = null;

    const coordinator = createShopHeroCoordinator({
      getShopProfile: (idOrSlug) => (idOrSlug === SHOP_A_SLUG ? profileA.promise : profileB.promise),
      getShopFollowerCount: async (uuid) => ({
        data: { shop_id: uuid, follower_count: uuid === SHOP_A_UUID ? 10 : 20 },
      }),
      followShop: async () => {},
      unfollowShop: async () => {},
      getSafeErrorMessage,
      isCancellation,
      onStateChange: (s) => {
        latestState = s;
      },
      onShopLoaded: (p) => loadedShops.push(p.id),
    });

    const cleanupA = coordinator.loadShop(SHOP_A_SLUG);
    profileA.resolve({ data: { id: SHOP_A_UUID, name: 'Shop A', slug: SHOP_A_SLUG } });
    await flushMicrotasks();

    cleanupA();
    coordinator.loadShop(SHOP_B_SLUG);
    profileB.resolve({ data: { id: SHOP_B_UUID, name: 'Shop B', slug: SHOP_B_SLUG } });
    await flushMicrotasks();

    assert.equal(latestState.shop.id, SHOP_B_UUID);
    assert.equal(latestState.shop.name, 'Shop B');
    assert.equal(latestState.followersCount, 20);
    assert.deepEqual(loadedShops, [SHOP_A_UUID, SHOP_B_UUID]);
  });

  it('3) request B completes before A (out-of-order): stale response A does not overwrite B', async () => {
    const profileA = deferred();
    const profileB = deferred();
    const loadedShops = [];
    const followerCountCalls = [];
    let latestState = null;

    const coordinator = createShopHeroCoordinator({
      getShopProfile: (idOrSlug) => (idOrSlug === SHOP_A_SLUG ? profileA.promise : profileB.promise),
      getShopFollowerCount: async (uuid) => {
        followerCountCalls.push(uuid);
        return { data: { shop_id: uuid, follower_count: uuid === SHOP_B_UUID ? 99 : 1 } };
      },
      followShop: async () => {},
      unfollowShop: async () => {},
      getSafeErrorMessage,
      isCancellation,
      onStateChange: (s) => {
        latestState = s;
      },
      onShopLoaded: (p) => loadedShops.push(p.id),
    });

    const cleanupA = coordinator.loadShop(SHOP_A_SLUG);
    cleanupA();
    coordinator.loadShop(SHOP_B_SLUG);

    // B resolves first
    profileB.resolve({ data: { id: SHOP_B_UUID, name: 'Shop B', slug: SHOP_B_SLUG, is_following: false } });
    await flushMicrotasks();

    // A resolves late
    profileA.resolve({ data: { id: SHOP_A_UUID, name: 'Shop A', slug: SHOP_A_SLUG, is_following: true } });
    await flushMicrotasks();

    assert.equal(latestState.shop.id, SHOP_B_UUID);
    assert.equal(latestState.shop.name, 'Shop B');
    assert.equal(latestState.isFollowing, false);
    assert.equal(latestState.followersCount, 99);
    assert.deepEqual(loadedShops, [SHOP_B_UUID]);
    assert.deepEqual(followerCountCalls, [SHOP_B_UUID]);
  });

  it('4) request A fails after switching to B: does not show error of A or break B', async () => {
    const profileA = deferred();
    const profileB = deferred();
    const errorCallbacks = [];
    let latestState = null;

    const coordinator = createShopHeroCoordinator({
      getShopProfile: (idOrSlug) => (idOrSlug === SHOP_A_SLUG ? profileA.promise : profileB.promise),
      getShopFollowerCount: async (uuid) => ({ data: { shop_id: uuid, follower_count: 77 } }),
      followShop: async () => {},
      unfollowShop: async () => {},
      getSafeErrorMessage,
      isCancellation,
      onStateChange: (s) => {
        latestState = s;
      },
      onShopError: (err) => errorCallbacks.push(err),
    });

    const cleanupA = coordinator.loadShop(SHOP_A_SLUG);
    cleanupA();
    coordinator.loadShop(SHOP_B_SLUG);

    profileB.resolve({ data: { id: SHOP_B_UUID, name: 'Shop B', slug: SHOP_B_SLUG } });
    await flushMicrotasks();

    // Stale A rejects after B succeeded
    profileA.reject(new Error('Shop A failed'));
    await flushMicrotasks();

    assert.equal(latestState.shop.id, SHOP_B_UUID);
    assert.equal(latestState.profileError, '');
    assert.equal(latestState.loading, false);
    assert.deepEqual(errorCallbacks, []);
  });

  it('5) unmount while request is in-flight: does not update state or invoke callbacks', async () => {
    const profileA = deferred();
    const stateUpdates = [];
    const loaded = [];
    const errors = [];

    const coordinator = createShopHeroCoordinator({
      getShopProfile: () => profileA.promise,
      getShopFollowerCount: async () => ({ data: { follower_count: 10 } }),
      followShop: async () => {},
      unfollowShop: async () => {},
      getSafeErrorMessage,
      isCancellation,
      onStateChange: (s) => stateUpdates.push(s),
      onShopLoaded: (p) => loaded.push(p),
      onShopError: (e) => errors.push(e),
    });

    const cleanup = coordinator.loadShop(SHOP_A_SLUG);
    const updatesBeforeUnmount = stateUpdates.length;

    cleanup();
    coordinator.unmount();

    profileA.resolve({ data: { id: SHOP_A_UUID, name: 'Shop A', slug: SHOP_A_SLUG } });
    await flushMicrotasks();

    assert.equal(stateUpdates.length, updatesBeforeUnmount);
    assert.deepEqual(loaded, []);
    assert.deepEqual(errors, []);
  });

  it('6) follow/unfollow only uses current resolved shop UUID', async () => {
    const followRequests = [];
    let latestState = null;

    const coordinator = createShopHeroCoordinator({
      getShopProfile: async (idOrSlug) => ({
        data: {
          id: idOrSlug === SHOP_A_SLUG ? SHOP_A_UUID : SHOP_B_UUID,
          name: idOrSlug,
          slug: idOrSlug,
          is_following: false,
        },
      }),
      getShopFollowerCount: async (uuid) => ({ data: { shop_id: uuid, follower_count: 10 } }),
      followShop: async (uuid) => {
        followRequests.push(['POST', uuid]);
      },
      unfollowShop: async (uuid) => {
        followRequests.push(['DELETE', uuid]);
      },
      getSafeErrorMessage,
      isCancellation,
      onStateChange: (s) => {
        latestState = s;
      },
    });

    const cleanupA = coordinator.loadShop(SHOP_A_SLUG);
    await flushMicrotasks();
    await coordinator.toggleFollow();
    assert.equal(latestState.isFollowing, true);

    // Switch to B -> isFollowing resets, follow/unfollow uses SHOP_B_UUID
    cleanupA();
    coordinator.loadShop(SHOP_B_SLUG);
    await flushMicrotasks();
    assert.equal(latestState.isFollowing, false);

    await coordinator.toggleFollow();
    await coordinator.toggleFollow();

    assert.deepEqual(followRequests, [
      ['POST', SHOP_A_UUID],
      ['POST', SHOP_B_UUID],
      ['DELETE', SHOP_B_UUID],
    ]);
  });

  it('ShopPage synchronously resets resolvedShopId when shopIdentifier changes', () => {
    const shopPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/shops/pages/ShopPage.jsx'),
      'utf8'
    );
    const shopProductListSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/shops/components/ShopProductList.jsx'),
      'utf8'
    );

    assert.match(shopPageSrc, /const isCurrentShop = shopState\.identifier === shopIdentifier;/);
    assert.match(shopPageSrc, /const resolvedShopId = isCurrentShop \? shopState\.resolvedShopId : null;/);
    assert.match(shopPageSrc, /const profileLoading = isCurrentShop \? shopState\.profileLoading : true;/);
    assert.match(shopProductListSrc, /if \(profileLoading \|\| !shopId\)/);
  });

  it('7) StrictMode simulated lifecycle (dispose old coordinator, create fresh on remount) resolves 200 and ignores disposed instance', async () => {
    const firstReq = deferred();
    const secondReq = deferred();
    let callCount = 0;
    const loaded = [];
    const errors = [];
    let latestState = null;

    const makeCoordinator = () =>
      createShopHeroCoordinator({
        getShopProfile: () => {
          callCount += 1;
          return callCount === 1 ? firstReq.promise : secondReq.promise;
        },
        getShopFollowerCount: async (uuid) => ({ data: { shop_id: uuid, follower_count: 42 } }),
        followShop: async () => {},
        unfollowShop: async () => {},
        getSafeErrorMessage,
        isCancellation,
        onStateChange: (s) => {
          latestState = s;
        },
        onShopLoaded: (p) => loaded.push(p),
        onShopError: (e) => errors.push(e),
      });

    // StrictMode mount 1
    const coordinator1 = makeCoordinator();
    const cleanup1 = coordinator1.loadShop(SHOP_A_SLUG);
    assert.equal(latestState.loading, true);

    // StrictMode simulated unmount disposes coordinator1 permanently
    cleanup1();
    coordinator1.unmount();

    // StrictMode simulated remount creates fresh coordinator2
    const coordinator2 = makeCoordinator();
    coordinator2.loadShop(SHOP_A_SLUG);
    assert.equal(latestState.loading, true);

    // Disposed coordinator1 request resolves late -> must be ignored
    firstReq.resolve({ data: { id: SHOP_B_UUID, name: 'Stale Shop', slug: SHOP_B_SLUG } });
    await flushMicrotasks();
    assert.equal(latestState.shop, null);
    assert.equal(latestState.loading, true);

    // Active coordinator2 request resolves 200 -> populates shop and sets loading=false
    secondReq.resolve({ data: { id: SHOP_A_UUID, name: 'Điện Máy Xanh XXM', slug: SHOP_A_SLUG } });
    await flushMicrotasks();

    assert.equal(latestState.loading, false);
    assert.equal(latestState.profileError, '');
    assert.equal(latestState.shop.id, SHOP_A_UUID);
    assert.equal(latestState.followersCount, 42);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, SHOP_A_UUID);
    assert.deepEqual(errors, []);
  });

  it('8) API error on fresh coordinator after unmount sets loading=false and populates profileError', async () => {
    const loaded = [];
    const errors = [];
    let latestState = null;

    const makeCoordinator = () =>
      createShopHeroCoordinator({
        getShopProfile: async () => {
          const err = new Error('Not found');
          err.response = { status: 404, data: { error: { message: 'Không tìm thấy gian hàng.' } } };
          throw err;
        },
        getShopFollowerCount: async () => ({ data: { follower_count: 0 } }),
        followShop: async () => {},
        unfollowShop: async () => {},
        getSafeErrorMessage,
        isCancellation,
        onStateChange: (s) => {
          latestState = s;
        },
        onShopLoaded: (p) => loaded.push(p),
        onShopError: (e) => errors.push(e),
      });

    const coordinator1 = makeCoordinator();
    const cleanup1 = coordinator1.loadShop(SHOP_A_SLUG);
    cleanup1();
    coordinator1.unmount();

    const coordinator2 = makeCoordinator();
    coordinator2.loadShop(SHOP_A_SLUG);
    await flushMicrotasks();

    assert.equal(latestState.loading, false);
    assert.equal(latestState.shop, null);
    assert.ok(latestState.profileError.length > 0);
    assert.deepEqual(loaded, []);
    assert.equal(errors.length, 1);
  });

  it('9) ShopHero scopes coordinator creation and unmount disposal inside useEffect', () => {
    const shopHeroSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/shops/components/ShopHero.jsx'),
      'utf8'
    );

    assert.match(shopHeroSrc, /const coordinator = createCoordinator\(\);/);
    assert.match(shopHeroSrc, /coordinator\.unmount\(\);/);
    assert.match(shopHeroSrc, /coordinatorRef\.current = null;/);
  });

  it('10) resolves shop slug via Product Catalog when GET /shops/{slug} returns 400 AUTH_INVALID_INPUT and caches UUID', async () => {
    clearShopSlugCache();
    const calls = [];
    const originalAdapter = apiClient.defaults.adapter;

    apiClient.defaults.adapter = async (config) => {
      calls.push(config.url);
      if (config.url === `/shops/${SHOP_A_SLUG}`) {
        const err = new Error('Bad Request');
        err.response = {
          status: 400,
          data: { error: { code: 'AUTH_INVALID_INPUT', message: 'Thông tin shop chưa đúng.' } },
        };
        throw err;
      }
      if (config.url === '/products') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: [
              {
                product_id: 'prod-1',
                shop: { shop_id: SHOP_A_UUID, name: 'Điện Máy Xanh XXM', slug: SHOP_A_SLUG },
              },
            ],
            meta: { page: 1, size: 100, total_pages: 1 },
          },
        };
      }
      if (config.url === `/shops/${SHOP_A_UUID}`) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: {
              id: SHOP_A_UUID,
              name: 'Điện Máy Xanh XXM',
              slug: SHOP_A_SLUG,
              status: 'ACTIVE',
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    try {
      const first = await shopApi.getShopProfile(SHOP_A_SLUG);
      assert.equal(first.data.id, SHOP_A_UUID);
      assert.equal(first.data.name, 'Điện Máy Xanh XXM');
      assert.deepEqual(calls, [`/shops/${SHOP_A_SLUG}`, '/products', `/shops/${SHOP_A_UUID}`]);

      // Second call uses cached UUID directly without hitting 400 or /products again
      calls.length = 0;
      const second = await shopApi.getShopProfile(SHOP_A_SLUG);
      assert.equal(second.data.id, SHOP_A_UUID);
      assert.deepEqual(calls, [`/shops/${SHOP_A_UUID}`]);
    } finally {
      clearShopSlugCache();
      apiClient.defaults.adapter = originalAdapter;
    }
  });

  it('11) throws 404 SHOP_NOT_FOUND when slug returns 400 and is absent from catalog', async () => {
    clearShopSlugCache();
    const originalAdapter = apiClient.defaults.adapter;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/shops/missing-shop-slug') {
        const err = new Error('Bad Request');
        err.response = {
          status: 400,
          data: { error: { code: 'AUTH_INVALID_INPUT', message: 'Thông tin shop chưa đúng.' } },
        };
        throw err;
      }
      if (config.url === '/products') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: [], meta: { page: 1, size: 100, total_pages: 1 } },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    try {
      await assert.rejects(
        () => shopApi.getShopProfile('missing-shop-slug'),
        (err) => err?.status === 404 && err?.code === 'SHOP_NOT_FOUND'
      );
    } finally {
      clearShopSlugCache();
      apiClient.defaults.adapter = originalAdapter;
    }
  });
});
