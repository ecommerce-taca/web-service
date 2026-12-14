import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const {
  cartApi,
  getStoredGuestCart,
  saveStoredGuestCart,
  clearStoredGuestCart,
  getStoredLocalCart,
  saveStoredLocalCart,
  getStoredCartId,
  saveStoredCartId,
  clearPendingBuyNow,
} = await import('../apps/buyer/src/features/cart/services/cart.api.js');

const {
  syncPendingBuyNowOnLogin,
  createCartSessionCoordinator,
  GUEST_CART_ITEM_STATUS,
} = await import('../apps/buyer/src/features/cart/utils/guestCartSync.js');

const createJwtWithSub = (sub, expOffsetSec = 3600) => {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + expOffsetSec })
  ).toString('base64url');
  return `${header}.${payload}.sig`;
};

const createServerCartMock = (initialAccounts = {}) => {
  const accountCarts = new Map();
  for (const [owner, items] of Object.entries(initialAccounts)) {
    accountCarts.set(owner, items.map((item) => ({ ...item })));
  }

  let currentOwner = 'user:user-1';
  const getCalls = [];
  const addCalls = [];
  const seenIdempotencyKeys = new Map();
  let failAddOnCallIndex = null;
  let addCallCounter = 0;

  const setCurrentOwner = (owner) => {
    currentOwner = owner;
  };

  const setFailAddOnCallIndex = (idx) => {
    failAddOnCallIndex = idx;
  };

  const getCartResponse = () => {
    const items = accountCarts.get(currentOwner) || [];
    return {
      data: {
        cart_id: `cart-${currentOwner}`,
        items: items.map((item) => ({
          id: item.item_id,
          itemId: item.item_id,
          productId: item.product_id,
          skuId: item.sku_id,
          quantity: item.quantity,
          price: item.unit_price,
          lineTotal: item.unit_price * item.quantity,
          name: item.product_name,
          variant: item.variant_summary || '',
          available: true,
          availabilityStatus: item.availability_status || 'AVAILABLE',
        })),
      },
    };
  };

  const originalGetCart = cartApi.getCart;
  const originalAddItem = cartApi.addItem;

  cartApi.getCart = async () => {
    getCalls.push(currentOwner);
    return getCartResponse();
  };

  cartApi.addItem = async (payload, idempotencyKey = null) => {
    addCallCounter += 1;
    addCalls.push({ owner: currentOwner, payload, idempotencyKey });

    if (failAddOnCallIndex !== null && addCallCounter === failAddOnCallIndex) {
      const err = new Error('Cart service unavailable');
      err.status = 503;
      err.code = 'CART_UNAVAILABLE';
      throw err;
    }

    const idemKey = `${currentOwner}:${idempotencyKey || ''}`;
    if (idempotencyKey && seenIdempotencyKeys.has(idemKey)) {
      return seenIdempotencyKeys.get(idemKey);
    }

    const items = accountCarts.get(currentOwner) || [];
    const existing = items.find(
      (i) => i.product_id === payload.product_id && i.sku_id === payload.sku_id
    );
    let targetItem;
    if (existing) {
      existing.quantity = Math.min(999, existing.quantity + payload.quantity);
      targetItem = existing;
    } else {
      targetItem = {
        item_id: `srv-${payload.product_id}-${payload.sku_id}`,
        product_id: payload.product_id,
        sku_id: payload.sku_id,
        quantity: Math.min(999, payload.quantity),
        unit_price: payload.price || 100000,
        product_name: `Product ${payload.product_id}`,
        variant_summary: payload.sku_id,
        availability_status: 'AVAILABLE',
      };
      items.push(targetItem);
    }
    accountCarts.set(currentOwner, items);

    const res = {
      data: {
        cart_id: `cart-${currentOwner}`,
        item_id: targetItem.item_id,
        item: { ...targetItem },
      },
    };
    if (idempotencyKey) {
      seenIdempotencyKeys.set(idemKey, res);
    }
    return res;
  };

  return {
    getCalls,
    addCalls,
    setCurrentOwner,
    setFailAddOnCallIndex,
    restore: () => {
      cartApi.getCart = originalGetCart;
      cartApi.addItem = originalAddItem;
    },
  };
};

describe('Guest Cart -> Authenticated Cart merge on login', () => {
  let mockServer;

  beforeEach(() => {
    storage.clear();
    clearStoredGuestCart();
    clearPendingBuyNow();
  });

  afterEach(() => {
    if (mockServer) {
      mockServer.restore();
      mockServer = null;
    }
    storage.clear();
  });

  it('Main scenario: Guest A x 1 + Account (B x 1, C x 2, D x 2) merges to A x 1, B x 1, C x 2, D x 2', async () => {
    mockServer = createServerCartMock({
      'user:user-a': [
        { item_id: 'srv-b', product_id: 'prod-B', sku_id: 'sku-B', quantity: 1, unit_price: 50000, product_name: 'Product B', availability_status: 'AVAILABLE' },
        { item_id: 'srv-c', product_id: 'prod-C', sku_id: 'sku-C', quantity: 2, unit_price: 75000, product_name: 'Product C', availability_status: 'AVAILABLE' },
        { item_id: 'srv-d', product_id: 'prod-D', sku_id: 'sku-D', quantity: 2, unit_price: 90000, product_name: 'Product D', availability_status: 'AVAILABLE' },
      ],
    });
    mockServer.setCurrentOwner('user:user-a');

    // Guest adds Bếp từ Sunhouse SHD6005 (prod-A) x 1
    saveStoredGuestCart([
      {
        product_id: 'prod-A',
        sku_id: 'sku-A',
        quantity: 1,
        price: 499000,
        name: 'Bếp từ Sunhouse SHD6005',
        variant: 'Đen',
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        ownerKey: null,
        syncedItemId: null,
        idempotencyKey: 'guest-idem-A',
      },
    ]);

    let finalItems = [];
    let finalCartId = null;
    let finalSelectedIds = [];

    const result = await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user:user-a',
      setCartId: (id) => { finalCartId = id; },
      setItems: (items) => { finalItems = items; },
      setSelectedIds: (updater) => {
        finalSelectedIds = typeof updater === 'function' ? updater(finalSelectedIds) : updater;
      },
    });

    assert.equal(result.synced, true);
    assert.equal(finalCartId, 'cart-user:user-a');
    assert.equal(finalItems.length, 4);

    const qtyByProduct = Object.fromEntries(finalItems.map((i) => [i.productId, i.quantity]));
    assert.deepEqual(qtyByProduct, {
      'prod-B': 1,
      'prod-C': 2,
      'prod-D': 2,
      'prod-A': 1,
    });
    assert.ok(finalSelectedIds.includes('srv-prod-A-sku-A'));
    assert.deepEqual(getStoredGuestCart(), []);
  });

  it('Scenario 1: Same SKU & variant adds quantities and caps at 999', async () => {
    mockServer = createServerCartMock({
      'user:user-1': [
        { item_id: 'srv-same', product_id: 'prod-1', sku_id: 'sku-1', quantity: 3, unit_price: 10000, product_name: 'Same Item', availability_status: 'AVAILABLE' },
        { item_id: 'srv-cap', product_id: 'prod-cap', sku_id: 'sku-cap', quantity: 995, unit_price: 10000, product_name: 'Cap Item', availability_status: 'AVAILABLE' },
      ],
    });
    mockServer.setCurrentOwner('user:user-1');

    saveStoredGuestCart([
      {
        product_id: 'prod-1',
        sku_id: 'sku-1',
        quantity: 2,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: 'idem-same-1',
      },
      {
        product_id: 'prod-cap',
        sku_id: 'sku-cap',
        quantity: 10,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: 'idem-cap-1',
      },
    ]);

    let finalItems = [];
    const result = await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user:user-1',
      setItems: (items) => { finalItems = items; },
    });

    assert.equal(result.synced, true);
    const sameItem = finalItems.find((i) => i.productId === 'prod-1');
    const capItem = finalItems.find((i) => i.productId === 'prod-cap');
    assert.equal(sameItem.quantity, 5);
    assert.equal(capItem.quantity, 999);
    const capAddCall = mockServer.addCalls.find((c) => c.payload.product_id === 'prod-cap');
    assert.equal(capAddCall.payload.quantity, 4);
  });

  it('Scenario 2: Empty Guest Cart does not affect Account Cart', async () => {
    mockServer = createServerCartMock({
      'user:user-1': [
        { item_id: 'srv-b', product_id: 'prod-B', sku_id: 'sku-B', quantity: 2, unit_price: 50000, product_name: 'Product B', availability_status: 'AVAILABLE' },
      ],
    });
    mockServer.setCurrentOwner('user:user-1');

    let refreshed = false;
    const result = await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user:user-1',
      refreshCart: async () => {
        refreshed = true;
      },
    });

    assert.equal(result.synced, false);
    assert.equal(result.hasPending, false);
    assert.equal(refreshed, true);
    assert.equal(mockServer.addCalls.length, 0);
  });

  it('Scenario 3: Merge API failure preserves Guest Cart in localStorage', async () => {
    mockServer = createServerCartMock({
      'user:user-1': [
        { item_id: 'srv-b', product_id: 'prod-B', sku_id: 'sku-B', quantity: 1, unit_price: 50000, product_name: 'Product B', availability_status: 'AVAILABLE' },
      ],
    });
    mockServer.setCurrentOwner('user:user-1');
    mockServer.setFailAddOnCallIndex(1);

    saveStoredGuestCart([
      {
        product_id: 'prod-A',
        sku_id: 'sku-A',
        quantity: 1,
        name: 'Bếp từ Sunhouse',
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: 'idem-fail-1',
      },
    ]);

    let syncErr = null;
    const result = await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user:user-1',
      setCartSyncError: (err) => {
        syncErr = err;
      },
    });

    assert.equal(result.synced, false);
    assert.equal(result.hasPending, true);
    assert.ok(result.error);
    assert.ok(syncErr);

    const preserved = getStoredGuestCart();
    assert.equal(preserved.length, 1);
    assert.equal(preserved[0].product_id, 'prod-A');
    assert.equal(preserved[0].status, GUEST_CART_ITEM_STATUS.PENDING_ADD);
  });

  it('Scenario 4: Login failure (staying guest) does not clear Guest Cart', async () => {
    mockServer = createServerCartMock({});
    saveStoredGuestCart([
      {
        product_id: 'prod-A',
        sku_id: 'sku-A',
        quantity: 2,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: 'idem-guest-stay',
      },
    ]);

    let setItemsCalledWithEmpty = false;
    const coordinator = createCartSessionCoordinator({
      cartApi,
      setItems: (val) => {
        if (Array.isArray(val) && val.length === 0) setItemsCalledWithEmpty = true;
      },
    });

    // Initial guest state -> failed login leaves user unauthenticated
    await coordinator.handleAuthTransition(null, { isUserId: false });

    assert.equal(setItemsCalledWithEmpty, false);
    assert.equal(getStoredGuestCart().length, 1);
    assert.equal(getStoredGuestCart()[0].product_id, 'prod-A');
  });

  it('Scenario 5 & 6: Refresh / reload / re-login after merge keeps merged items and does not double-count', async () => {
    mockServer = createServerCartMock({
      'user:user-1': [
        { item_id: 'srv-b', product_id: 'prod-B', sku_id: 'sku-B', quantity: 1, unit_price: 50000, product_name: 'Product B', availability_status: 'AVAILABLE' },
      ],
    });
    mockServer.setCurrentOwner('user:user-1');

    saveStoredGuestCart([
      {
        product_id: 'prod-A',
        sku_id: 'sku-A',
        quantity: 1,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: 'idem-once',
      },
    ]);

    const token = createJwtWithSub('user-1');
    let syncedItems = [];

    const makeCoordinator = () =>
      createCartSessionCoordinator({
        cartApi,
        setItems: (items) => {
          syncedItems = items;
          saveStoredLocalCart(items);
        },
        refreshCart: async () => {
          const cartRes = await cartApi.getCart();
          syncedItems = cartRes.data.items;
          saveStoredLocalCart(syncedItems);
        },
      });

    // First login
    const coordinator = makeCoordinator();
    await coordinator.handleAuthTransition('user:user-1', { isUserId: true });
    assert.equal(syncedItems.length, 2);
    assert.equal(mockServer.addCalls.length, 1);
    assert.deepEqual(getStoredGuestCart(), []);

    // Simulate page reload (new coordinator instance, same localStorage & token)
    const reloadedCoordinator = makeCoordinator();
    await reloadedCoordinator.handleAuthTransition('user:user-1', { isUserId: true });

    // No additional addItem call -> no double count
    assert.equal(mockServer.addCalls.length, 1);
    const prodA = syncedItems.find((i) => i.productId === 'prod-A');
    assert.equal(prodA.quantity, 1);
  });

  it('Scenario 7: Account switch A -> B clears session A local cache and does not mix carts', async () => {
    mockServer = createServerCartMock({
      'user:user-a': [
        { item_id: 'srv-a', product_id: 'prod-A', sku_id: 'sku-A', quantity: 1, unit_price: 50000, product_name: 'Product A', availability_status: 'AVAILABLE' },
      ],
      'user:user-b': [
        { item_id: 'srv-b', product_id: 'prod-B', sku_id: 'sku-B', quantity: 3, unit_price: 60000, product_name: 'Product B', availability_status: 'AVAILABLE' },
      ],
    });

    let activeItems = [];
    let activeCartId = 'cart-stale';
    const coordinator = createCartSessionCoordinator({
      cartApi,
      setCartId: (id) => {
        activeCartId = id;
        saveStoredCartId(id);
      },
      setItems: (items) => {
        activeItems = items;
        saveStoredLocalCart(items);
      },
      refreshCart: async () => {
        const res = await cartApi.getCart();
        activeItems = res.data.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
        }));
        activeCartId = res.data.cart_id;
        saveStoredLocalCart(activeItems);
        saveStoredCartId(activeCartId);
      },
    });

    // Login A
    mockServer.setCurrentOwner('user:user-a');
    saveStoredLocalCart([{ id: 'stale', productId: 'stale' }]);
    saveStoredCartId('cart-stale');
    await coordinator.handleAuthTransition('user:user-a', { isUserId: true });
    assert.deepEqual(activeItems, [{ productId: 'prod-A', quantity: 1 }]);
    assert.equal(activeCartId, 'cart-user:user-a');

    // Direct switch to B
    mockServer.setCurrentOwner('user:user-b');
    await coordinator.handleAuthTransition('user:user-b', { isUserId: true });
    assert.deepEqual(activeItems, [{ productId: 'prod-B', quantity: 3 }]);
    assert.equal(activeCartId, 'cart-user:user-b');
    assert.deepEqual(getStoredGuestCart(), []);
  });

  it('Scenario 8: Multiple Guest Cart items merge completely and partial failure retries idempotently without double-counting', async () => {
    mockServer = createServerCartMock({
      'user:user-1': [
        { item_id: 'srv-existing', product_id: 'prod-E', sku_id: 'sku-E', quantity: 1, unit_price: 20000, product_name: 'Existing E', availability_status: 'AVAILABLE' },
      ],
    });
    mockServer.setCurrentOwner('user:user-1');

    saveStoredGuestCart([
      {
        product_id: 'prod-1',
        sku_id: 'sku-1',
        quantity: 2,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: 'multi-1',
      },
      {
        product_id: 'prod-2',
        sku_id: 'sku-2',
        quantity: 3,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: 'multi-2',
      },
      {
        product_id: 'prod-3',
        sku_id: 'sku-3',
        quantity: 1,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: 'multi-3',
      },
    ]);

    // Fail on the 2nd addItem call
    mockServer.setFailAddOnCallIndex(2);
    const firstAttempt = await syncPendingBuyNowOnLogin({ cartApi, ownerKey: 'user:user-1' });
    assert.equal(firstAttempt.synced, false);
    assert.ok(firstAttempt.error);

    // First item should now be marked SYNCED, 2nd & 3rd still PENDING_ADD
    const midGuest = getStoredGuestCart();
    assert.equal(midGuest.length, 3);
    assert.equal(midGuest[0].status, GUEST_CART_ITEM_STATUS.SYNCED);
    assert.equal(midGuest[1].status, GUEST_CART_ITEM_STATUS.PENDING_ADD);
    assert.equal(midGuest[2].status, GUEST_CART_ITEM_STATUS.PENDING_ADD);

    // Retry without failure
    mockServer.setFailAddOnCallIndex(null);
    let finalItems = [];
    const secondAttempt = await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user:user-1',
      setItems: (items) => {
        finalItems = items;
      },
    });
    assert.equal(secondAttempt.synced, true);
    assert.equal(finalItems.length, 4);
    const qtyByProduct = Object.fromEntries(finalItems.map((i) => [i.productId, i.quantity]));
    assert.deepEqual(qtyByProduct, {
      'prod-E': 1,
      'prod-1': 2,
      'prod-2': 3,
      'prod-3': 1,
    });
    // prod-1 was NOT added a second time on retry
    const prod1Adds = mockServer.addCalls.filter((c) => c.payload.product_id === 'prod-1');
    assert.equal(prod1Adds.length, 1);
    assert.deepEqual(getStoredGuestCart(), []);
  });
});
