import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { productApi } = await import('../apps/buyer/src/features/products/services/product.api.js');

const {
  cartApi,
  getItemMetaCache,
  saveItemMeta,
  clearStoredGuestCart,
  clearPendingBuyNow,
  saveStoredGuestCart,
  savePendingBuyNow,
} = await import('../apps/buyer/src/features/cart/services/cart.api.js');

const {
  isUuidString,
  isRawUuidSkuLabel,
  resolveReadableCartVariant,
  mapCartItemFromApi,
} = await import('../apps/buyer/src/features/cart/services/cart.adapter.js');

const {
  createCartSessionCoordinator,
  GUEST_CART_ITEM_STATUS,
  PENDING_BUY_NOW_STATUS,
} = await import('../apps/buyer/src/features/cart/utils/guestCartSync.js');

const {
  extractCategoryNodes,
  findCategoryInTree,
  normalizeCategoryTree,
  resolveCategoryResolution,
} = await import('../apps/buyer/src/features/products/utils/categoryHelpers.js');

const REPO_ROOT = process.cwd();
const readSource = (relPath) => fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');

const UUID_1 = '01a2b6fd-5cef-763d-8aed-bf0acacd7e01';
const UUID_2 = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';

const flushMicrotasks = async (turns = 6) => {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
};

describe('Batch 2 — Issue #1: Cart StrictMode lifecycle & session coordination', () => {
  beforeEach(() => {
    storage.clear();
    clearStoredGuestCart();
    clearPendingBuyNow();
  });

  it('retries initial GET /cart once after React StrictMode synchronous unmount abort + remount', async () => {
    let mounted = true;
    let activeController = null;
    let getCalls = 0;
    let loadedItems = [];
    let loading = false;

    const coordinator = createCartSessionCoordinator({
      cartApi,
      isMounted: () => mounted,
      setItems: (items) => {
        loadedItems = items;
      },
      refreshCart: async () => {
        getCalls += 1;
        const callIndex = getCalls;
        const ctrl = new AbortController();
        activeController = ctrl;
        loading = true;
        try {
          await Promise.resolve();
          if (ctrl.signal.aborted) {
            return { stale: false, canceled: true };
          }
          if (callIndex === 2) {
            loadedItems = [{ id: 'item-1', productId: 'p1', skuId: UUID_1, quantity: 2 }];
          }
          return { ok: true };
        } finally {
          if (activeController === ctrl) {
            activeController = null;
            loading = false;
          }
        }
      },
    });

    // StrictMode Mount #1
    coordinator.handleAuthTransition('user:u1', { isUserId: true });
    assert.equal(getCalls, 1);

    // StrictMode Cleanup (simulated unmount)
    mounted = false;
    activeController?.abort();
    coordinator.markSyncInterrupted();

    // StrictMode Mount #2 (synchronous, before aborted promise microtask settles)
    mounted = true;
    coordinator.handleAuthTransition('user:u1', { isUserId: true });

    await flushMicrotasks(10);

    assert.equal(getCalls, 2);
    assert.equal(loadedItems.length, 1);
    assert.equal(loadedItems[0].quantity, 2);
    assert.equal(loading, false);

    // Extra identical render transition must NOT refetch
    coordinator.handleAuthTransition('user:u1', { isUserId: true });
    await flushMicrotasks(4);
    assert.equal(getCalls, 2);
  });

  it('does NOT retry or update state after a real unmount', async () => {
    let mounted = true;
    let activeController = null;
    let getCalls = 0;
    let itemsSetCount = 0;

    const coordinator = createCartSessionCoordinator({
      cartApi,
      isMounted: () => mounted,
      setItems: () => {
        itemsSetCount += 1;
      },
      refreshCart: async () => {
        getCalls += 1;
        const ctrl = new AbortController();
        activeController = ctrl;
        await Promise.resolve();
        if (ctrl.signal.aborted || !mounted) {
          return { stale: !mounted, canceled: ctrl.signal.aborted };
        }
        itemsSetCount += 1;
        return { ok: true };
      },
    });

    coordinator.handleAuthTransition('user:u1', { isUserId: true });
    mounted = false;
    activeController?.abort();
    coordinator.markSyncInterrupted();

    await flushMicrotasks(8);
    assert.equal(getCalls, 1);
    assert.equal(itemsSetCount, 0);
  });

  it('does NOT loop infinitely when GET /cart fails with a real server error (500)', async () => {
    let getCalls = 0;
    const coordinator = createCartSessionCoordinator({
      cartApi,
      isMounted: () => true,
      refreshCart: async () => {
        getCalls += 1;
        return { ok: false, error: new Error('500 Internal Server Error') };
      },
    });

    await coordinator.handleAuthTransition('user:u1', { isUserId: true });
    // Subsequent identical transition should NOT auto-retry a real 500 error
    await coordinator.handleAuthTransition('user:u1', { isUserId: true });
    assert.equal(getCalls, 1);
  });

  it('isolates User A -> User B switch and clears stale retry flags', async () => {
    let mounted = true;
    let currentItems = [];
    const calls = [];
    const resolvers = [];

    const coordinator = createCartSessionCoordinator({
      cartApi,
      isMounted: () => mounted,
      setItems: (items) => {
        currentItems = items;
      },
      refreshCart: async (_epoch, owner) => {
        calls.push(owner);
        const result = await new Promise((resolve) => {
          resolvers.push({ owner, resolve });
        });
        if (result.canceled) return result;
        currentItems = result.items;
        return { ok: true };
      },
    });

    // User A starts & gets interrupted
    coordinator.handleAuthTransition('user:A', { isUserId: true });
    coordinator.markSyncInterrupted();

    // Direct switch to User B before A settles
    coordinator.handleAuthTransition('user:B', { isUserId: true });

    // Settle User A as canceled/stale — MUST NOT retry User A or overwrite User B
    resolvers[0].resolve({ stale: true, canceled: true });
    await flushMicrotasks(4);

    // Settle User B
    resolvers[1].resolve({ ok: true, items: [{ id: 'b-1', productId: 'prod-B' }] });
    await flushMicrotasks(6);

    assert.deepEqual(calls, ['user:A', 'user:B']);
    assert.deepEqual(currentItems, [{ id: 'b-1', productId: 'prod-B' }]);
  });

  it('preserves Guest cart merge and Buy Now login sync without duplicate POSTs under remount', async () => {
    const origGetCart = cartApi.getCart;
    const origAddItem = cartApi.addItem;
    const addCalls = [];
    try {
      cartApi.getCart = async () => ({
        data: {
          cart_id: 'cart-u1',
          items: addCalls.map((c, idx) => ({
            item_id: `srv-${idx}`,
            productId: c.product_id,
            skuId: c.sku_id,
            quantity: c.quantity,
            available: true,
          })),
        },
      });
      cartApi.addItem = async (payload, idemKey) => {
        addCalls.push({ ...payload, idemKey });
        return { data: { cart_id: 'cart-u1', item_id: `srv-${addCalls.length - 1}` } };
      };

      saveStoredGuestCart([
        {
          product_id: 'prod-guest',
          sku_id: UUID_1,
          skuCode: 'TACA-GUEST-01',
          quantity: 1,
          status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
          idempotencyKey: 'idem-guest-1',
        },
      ]);

      let mounted = true;
      let items = [];
      const coordinator = createCartSessionCoordinator({
        cartApi,
        isMounted: () => mounted,
        setItems: (next) => {
          items = next;
        },
        refreshCart: async () => ({ ok: true }),
      });

      const p1 = coordinator.handleAuthTransition('user:u1', { isUserId: true });
      mounted = false;
      coordinator.markSyncInterrupted();
      mounted = true;
      coordinator.handleAuthTransition('user:u1', { isUserId: true });
      await p1;
      await flushMicrotasks(8);

      assert.equal(addCalls.length, 1);
      assert.equal(items.length, 1);
      assert.equal(getItemMetaCache()[UUID_1]?.skuCode, 'TACA-GUEST-01');

      // Buy Now login sync check
      savePendingBuyNow({
        status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
        ownerKey: null,
        product_id: 'prod-buynow',
        sku_id: UUID_2,
        skuCode: 'TACA-BN-02',
        quantity: 1,
        idempotencyKey: 'idem-bn-2',
      });
      await coordinator.syncCurrentSession();
      assert.equal(addCalls.length, 2);
      assert.equal(getItemMetaCache()[UUID_2]?.skuCode, 'TACA-BN-02');
    } finally {
      cartApi.getCart = origGetCart;
      cartApi.addItem = origAddItem;
    }
  });
});

describe('Batch 2 — Issue #6: Cart readable SKU & variant fallback', () => {
  beforeEach(() => {
    storage.clear();
  });

  it('detects raw UUIDs and SKU: <uuid> labels accurately', () => {
    assert.equal(isUuidString(UUID_1), true);
    assert.equal(isUuidString('TACA-SKU-050'), false);
    assert.equal(isRawUuidSkuLabel(UUID_1), true);
    assert.equal(isRawUuidSkuLabel(`SKU: ${UUID_1}`), true);
    assert.equal(isRawUuidSkuLabel(`sku:  ${UUID_2}`), true);
    assert.equal(isRawUuidSkuLabel('SKU: TACA-SKU-050'), false);
    assert.equal(isRawUuidSkuLabel('Titan Tự Nhiên · 256GB'), false);
  });

  it('preserves valid BE variant labels and filters out raw UUID snapshots', () => {
    assert.equal(
      resolveReadableCartVariant({ sku_label_snapshot: 'Đen · 256GB' }, { skuCode: 'TACA-01' }),
      'Đen · 256GB'
    );
    assert.equal(
      resolveReadableCartVariant({ sku_label_snapshot: UUID_1 }, { variant: 'Xanh · 128GB', skuCode: 'TACA-01' }),
      'Xanh · 128GB'
    );
    assert.equal(
      resolveReadableCartVariant({ sku_label_snapshot: `SKU: ${UUID_1}` }, { skuCode: 'TACA-SKU-050' }),
      'SKU: TACA-SKU-050'
    );
    assert.equal(
      resolveReadableCartVariant({ sku_label_snapshot: `SKU: ${UUID_1}` }, { variant: `SKU: ${UUID_1}` }),
      'Tiêu chuẩn'
    );
    assert.equal(resolveReadableCartVariant({ sku_label_snapshot: '' }, {}), 'Tiêu chuẩn');
  });

  it('keeps UUID skuId intact for checkout/mutations while rendering readable variant after reload', () => {
    saveItemMeta(UUID_1, {
      image: 'https://cdn.example.com/item.jpg',
      shopName: 'Taca Official',
      skuCode: 'TACA-SKU-050',
    });

    const mapped = mapCartItemFromApi(
      {
        item_id: 'item-1',
        product_id: 'prod-1',
        sku_id: UUID_1,
        title_snapshot: 'Tai nghe Sony',
        sku_label_snapshot: `SKU: ${UUID_1}`,
        unit_price_snapshot: 390000,
        quantity: 2,
      },
      getItemMetaCache()
    );

    assert.equal(mapped.skuId, UUID_1);
    assert.equal(mapped.variant, 'SKU: TACA-SKU-050');
    assert.equal(mapped.image, 'https://cdn.example.com/item.jpg');
    assert.equal(mapped.shopName, 'Taca Official');
  });
});

describe('Batch 2 — Issues #2 & #12: Dynamic category tree & CategoryLandingPage resolution', () => {
  const sampleTree = [
    {
      category_id: UUID_1,
      name: 'Điện thoại & Tablet',
      slug: 'dien-thoai-tablet',
      children: [
        {
          category_id: UUID_2,
          name: 'Máy tính bảng',
          slug: 'may-tinh-bang',
          children: [],
        },
      ],
    },
    {
      id: 'cat-no-slug',
      title: 'Phụ kiện',
    },
    {
      // Malformed entry without id/slug or name should be ignored
      children: [],
    },
  ];

  it('normalizes nested category tree preserving hierarchy and real identifiers', () => {
    const normalized = normalizeCategoryTree(extractCategoryNodes({ data: sampleTree }));
    assert.equal(normalized.length, 2);
    assert.equal(normalized[0].path, '/category/dien-thoai-tablet');
    assert.equal(normalized[0].children.length, 1);
    assert.equal(normalized[0].children[0].path, '/category/may-tinh-bang');
    assert.equal(normalized[1].path, '/category/cat-no-slug');
    assert.equal(normalized[1].name, 'Phụ kiện');
  });

  it('finds categories by slug, UUID, or nested child node', () => {
    assert.equal(findCategoryInTree(sampleTree, 'dien-thoai-tablet')?.category_id, UUID_1);
    assert.equal(findCategoryInTree(sampleTree, UUID_1)?.slug, 'dien-thoai-tablet');
    assert.equal(findCategoryInTree(sampleTree, 'may-tinh-bang')?.category_id, UUID_2);
    assert.equal(findCategoryInTree(sampleTree, 'fake-category-does-not-exist'), null);
  });

  it('handles live valid slug, invalid slug, valid UUID, invalid UUID, API error, /category/all, and mock mode', () => {
    // 1. Live valid slug
    assert.deepEqual(
      resolveCategoryResolution({
        rawTarget: 'dien-thoai-tablet',
        matchedCategory: sampleTree[0],
        isMock: false,
      }),
      {
        status: 'found',
        resolvedCatId: UUID_1,
        resolvedCatObj: sampleTree[0],
        shouldFetchProducts: true,
        categoryNotFound: false,
      }
    );

    // 2. Live invalid slug -> MUST NOT fetch unfiltered products
    const invalidSlug = resolveCategoryResolution({
      rawTarget: 'fake-category-does-not-exist',
      matchedCategory: null,
      isMock: false,
    });
    assert.equal(invalidSlug.status, 'not_found');
    assert.equal(invalidSlug.shouldFetchProducts, false);
    assert.equal(invalidSlug.categoryNotFound, true);

    // 3. Live valid UUID
    const validUuid = resolveCategoryResolution({
      rawTarget: UUID_1,
      matchedCategory: sampleTree[0],
      isMock: false,
    });
    assert.equal(validUuid.status, 'found');
    assert.equal(validUuid.resolvedCatId, UUID_1);
    assert.equal(validUuid.shouldFetchProducts, true);

    // 4. Live nonexistent UUID (404 -> matchedCategory null, lookupFailed false)
    const missingUuid = resolveCategoryResolution({
      rawTarget: '00000000-0000-0000-0000-000000000000',
      matchedCategory: null,
      isMock: false,
      lookupFailed: false,
    });
    assert.equal(missingUuid.status, 'not_found');
    assert.equal(missingUuid.shouldFetchProducts, false);
    assert.equal(missingUuid.categoryNotFound, true);

    // 5. Live lookup API error -> error state, NOT unfiltered fetch or false 404
    const lookupError = resolveCategoryResolution({
      rawTarget: 'dien-thoai-tablet',
      matchedCategory: null,
      isMock: false,
      lookupFailed: true,
    });
    assert.equal(lookupError.status, 'error');
    assert.equal(lookupError.shouldFetchProducts, false);
    assert.equal(lookupError.categoryNotFound, false);

    // 6. /category/all stays working
    const allCats = resolveCategoryResolution({
      rawTarget: 'all',
      matchedCategory: null,
      isMock: false,
    });
    assert.equal(allCats.status, 'all');
    assert.equal(allCats.shouldFetchProducts, true);
    assert.equal(allCats.categoryNotFound, false);

    // 7. Mock mode allows non-UUID slug fallback
    const mockSlug = resolveCategoryResolution({
      rawTarget: 'dien-thoai',
      matchedCategory: null,
      isMock: true,
    });
    assert.equal(mockSlug.status, 'mock_fallback');
    assert.equal(mockSlug.shouldFetchProducts, true);
    assert.equal(mockSlug.categoryNotFound, false);
  });

  it('wiring check: Header, MegaMenu, and CategoryLandingPage remove hardcoded slugs and raw-slug headings', () => {
    const header = readSource('apps/buyer/src/components/layout/Header.jsx');
    assert.match(header, /productApi\.getCategories\(\)/);
    assert.match(header, /to="\/account\/vouchers"/);
    assert.doesNotMatch(header, /laptop-may-vi-tinh/);
    assert.doesNotMatch(header, /nha-sach-taca/);
    assert.doesNotMatch(header, /dien-gia-dung/);

    const megaMenu = readSource('apps/buyer/src/components/layout/MegaMenu.jsx');
    assert.doesNotMatch(megaMenu, /MEGA_MENU_DATA/);
    assert.match(megaMenu, /Đang tải danh mục sản phẩm/);
    assert.match(megaMenu, /Thử lại/);

    const landing = readSource('apps/buyer/src/features/products/pages/CategoryLandingPage.jsx');
    assert.doesNotMatch(landing, /replace\(\/-\/g,\s*' '\)\.toUpperCase\(\)/);
    assert.match(landing, /Không tìm thấy danh mục/);
    assert.match(landing, /aria-label="Đang tải danh mục"/);
    assert.match(landing, /resolution\.shouldFetchProducts/);
  });

  it('shared category request: CategoryLandingPage does not pass component signal and aborting cleanup does not break Header', async () => {
    const landing = readSource('apps/buyer/src/features/products/pages/CategoryLandingPage.jsx');
    // Must call getCategories() without component AbortSignal
    assert.match(landing, /productApi\.getCategories\(\s*\)/);
    assert.doesNotMatch(landing, /productApi\.getCategories\(\s*\{\s*signal/);
    // Post-await unmount guard must remain intact
    assert.match(landing, /if\s*\(\s*signal\.aborted\s*\)\s*return;/);

    const header = readSource('apps/buyer/src/components/layout/Header.jsx');
    assert.match(header, /productApi\.getCategories\(\s*\)/);
    assert.doesNotMatch(header, /productApi\.getCategories\(\s*\{\s*signal/);

    // Real runtime verification against productApi.getCategories() dedupe & retry
    const originalAdapter = apiClient.defaults.adapter;
    let requestCount = 0;
    const seenSignals = [];
    let shouldFailFirst = true;
    let resolvePending = null;

    try {
      apiClient.defaults.adapter = (config) => {
        requestCount += 1;
        seenSignals.push(config.signal ?? null);
        return new Promise((resolve, reject) => {
          resolvePending = () => {
            if (shouldFailFirst) {
              shouldFailFirst = false;
              const err = new Error('Server error');
              err.response = { status: 500, data: { error: { message: 'Boom' } } };
              reject(err);
              return;
            }
            resolve({
              status: 200,
              statusText: 'OK',
              headers: {},
              config,
              data: { data: sampleTree },
            });
          };
        });
      };

      // 1. Error handling & retry: failed shared request rejects cleanly and clears inFlight promise
      const failLanding = productApi.getCategories();
      const failHeader = productApi.getCategories();
      await flushMicrotasks(6);
      assert.equal(requestCount, 1);
      resolvePending();
      const [failLandingRes, failHeaderRes] = await Promise.allSettled([failLanding, failHeader]);
      assert.equal(failLandingRes.status, 'rejected');
      assert.equal(failHeaderRes.status, 'rejected');

      // 2. Retry succeeds with a single shared request; aborting CategoryLandingPage's local controller
      //    does NOT abort the shared request or reject Header, and post-await guard skips CategoryLandingPage state update.
      const landingController = new AbortController();
      let landingUpdatedState = false;
      let headerCategories = null;

      const landingTask = productApi.getCategories().then((res) => {
        if (landingController.signal.aborted) return 'aborted';
        landingUpdatedState = true;
        return res;
      });
      const headerTask = productApi.getCategories().then((res) => {
        headerCategories = extractCategoryNodes(res);
        return headerCategories;
      });

      await flushMicrotasks(6);
      assert.equal(requestCount, 2);
      assert.equal(seenSignals[0], null);
      assert.equal(seenSignals[1], null);

      // Simulate React StrictMode cleanup / route change on CategoryLandingPage BEFORE response resolves
      landingController.abort();
      resolvePending();

      const [landingOutcome, headerOutcome] = await Promise.all([landingTask, headerTask]);
      assert.equal(landingOutcome, 'aborted');
      assert.equal(landingUpdatedState, false);
      assert.equal(headerOutcome.length, sampleTree.length);
      assert.equal(headerCategories.length, sampleTree.length);
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }
  });
});
