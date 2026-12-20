import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const {
  CHECKOUT_INTENT_KEY,
  CHECKOUT_INTENT_MODES,
  saveCheckoutIntent,
  getCheckoutIntent,
  readCheckoutIntentRaw,
  parseCheckoutIntentRaw,
  clearCheckoutIntent,
  promoteCheckoutIntentOwner,
  resolveCheckoutItemsFromIntent,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutIntent.js');

const { executeCheckoutSubmit } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutSubmission.js'
);
const { createCheckoutAttemptTracker } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutIdempotency.js'
);

const {
  cartApi,
  getStoredGuestCart,
  getPendingBuyNow,
  saveStoredGuestCart,
  savePendingBuyNow,
  clearStoredGuestCart,
  clearPendingBuyNow,
} = await import('../apps/buyer/src/features/cart/services/cart.api.js');

const {
  syncPendingBuyNowOnLogin,
  createCartSessionCoordinator,
  GUEST_CART_ITEM_STATUS,
  PENDING_BUY_NOW_STATUS,
} = await import('../apps/buyer/src/features/cart/utils/guestCartSync.js');

describe('Checkout Intent — BUY_NOW & CART_CHECKOUT Persistence & Recovery', () => {
  let originalGetCart;
  let originalAddItem;

  beforeEach(() => {
    storage.clear();
    clearCheckoutIntent();
    clearStoredGuestCart();
    clearPendingBuyNow();
    originalGetCart = cartApi.getCart;
    originalAddItem = cartApi.addItem;
  });

  afterEach(() => {
    cartApi.getCart = originalGetCart;
    cartApi.addItem = originalAddItem;
    storage.clear();
  });

  it('1. Guest BUY_NOW one product -> login -> Checkout resolves only that one product', async () => {
    // Guest clicks Buy Now on Product X
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [
        {
          itemId: 'prod-X-sku-X',
          productId: 'prod-X',
          skuId: 'sku-X',
          shopId: 'shop-1',
          quantity: 1,
          name: 'Product X',
          price: 500000,
        },
      ],
      ownerKey: null,
    });
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: null,
      product_id: 'prod-X',
      sku_id: 'sku-X',
      quantity: 1,
      idempotencyKey: 'buy-now-x-1',
    });

    // Server cart already has A and B; after login X is added
    const serverItems = [
      { id: 'srv-A', itemId: 'srv-A', productId: 'prod-A', skuId: 'sku-A', quantity: 2, price: 100000, available: true },
      { id: 'srv-B', itemId: 'srv-B', productId: 'prod-B', skuId: 'sku-B', quantity: 1, price: 200000, available: true },
    ];
    cartApi.addItem = async (payload) => {
      const added = {
        id: 'srv-X',
        itemId: 'srv-X',
        productId: payload.product_id,
        skuId: payload.sku_id,
        quantity: payload.quantity,
        price: 500000,
        available: true,
      };
      serverItems.push(added);
      return { data: { cart_id: 'cart-1', item_id: 'srv-X', quantity: 1, line_total: 500000 } };
    };
    cartApi.getCart = async () => ({
      data: { cart_id: 'cart-1', items: serverItems },
    });

    let currentCartItems = [];
    const coordinator = createCartSessionCoordinator({
      cartApi,
      setItems: (items) => { currentCartItems = items; },
      refreshCart: async () => {
        const res = await cartApi.getCart();
        currentCartItems = res.data.items;
      },
    });

    await coordinator.handleAuthTransition('user:u1', { isUserId: true });

    const intentRes = getCheckoutIntent({ ownerKey: 'user:u1' });
    const resolved = resolveCheckoutItemsFromIntent({
      intentResult: intentRes,
      cartItems: currentCartItems,
      isAuthenticated: true,
    });

    assert.equal(resolved.mode, CHECKOUT_INTENT_MODES.BUY_NOW);
    assert.equal(resolved.items.length, 1);
    assert.equal(resolved.items[0].productId, 'prod-X');
    assert.equal(resolved.items[0].id, 'srv-X');
  });

  it('2. Reload Checkout in BUY_NOW keeps only the BUY_NOW product (even when cartItems has all items)', () => {
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ itemId: 'srv-X', productId: 'prod-X', skuId: 'sku-X', quantity: 1, price: 500000 }],
      ownerKey: 'user:u1',
    });

    // Simulate reload: fresh CheckoutPage mount, cartItems reloaded from server with 3 items
    const reloadedCartItems = [
      { id: 'srv-A', productId: 'prod-A', skuId: 'sku-A', quantity: 2, price: 100000, available: true },
      { id: 'srv-B', productId: 'prod-B', skuId: 'sku-B', quantity: 1, price: 200000, available: true },
      { id: 'srv-X', productId: 'prod-X', skuId: 'sku-X', quantity: 1, price: 500000, available: true },
    ];

    const intentRes = getCheckoutIntent({ ownerKey: 'user:u1' });
    const resolved = resolveCheckoutItemsFromIntent({
      intentResult: intentRes,
      cartItems: reloadedCartItems,
      isAuthenticated: true,
    });

    assert.equal(resolved.mode, CHECKOUT_INTENT_MODES.BUY_NOW);
    assert.equal(resolved.items.length, 1);
    assert.equal(resolved.items[0].productId, 'prod-X');
  });

  it('3. BUY_NOW is not affected by other products or extra quantity of same SKU in cart', () => {
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ productId: 'prod-X', skuId: 'sku-X', quantity: 1, price: 500000 }],
      ownerKey: 'user:u1',
    });

    // Cart already had 2 of prod-X + 1 = 3 on server, plus prod-A
    const cartItems = [
      { id: 'srv-A', productId: 'prod-A', skuId: 'sku-A', quantity: 5, price: 100000, available: true },
      { id: 'srv-X', productId: 'prod-X', skuId: 'sku-X', quantity: 3, price: 500000, available: true },
    ];

    const resolved = resolveCheckoutItemsFromIntent({
      intentResult: getCheckoutIntent({ ownerKey: 'user:u1' }),
      cartItems,
      isAuthenticated: true,
    });

    assert.equal(resolved.items.length, 1);
    assert.equal(resolved.items[0].productId, 'prod-X');
    assert.equal(resolved.items[0].quantity, 1);
    assert.equal(resolved.items[0].lineTotal, 500000);
  });

  it('4. CART_CHECKOUT selecting 1/3 products -> reload still has only that 1 selected product', () => {
    const cartItems = [
      { id: 'item-1', productId: 'p1', skuId: 's1', quantity: 1, price: 100000, available: true },
      { id: 'item-2', productId: 'p2', skuId: 's2', quantity: 2, price: 200000, available: true },
      { id: 'item-3', productId: 'p3', skuId: 's3', quantity: 1, price: 300000, available: true },
    ];

    // User selects only item-2 in CartPage and clicks Mua hàng
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.CART_CHECKOUT,
      items: [cartItems[1]],
      ownerKey: 'user:u1',
    });

    // Reload Checkout: CartProvider reloads all 3 items, selectedIds resets in React
    const resolved = resolveCheckoutItemsFromIntent({
      intentResult: getCheckoutIntent({ ownerKey: 'user:u1' }),
      cartItems,
      isAuthenticated: true,
    });

    assert.equal(resolved.mode, CHECKOUT_INTENT_MODES.CART_CHECKOUT);
    assert.deepEqual(resolved.items.map((i) => i.id), ['item-2']);
  });

  it('5. CART_CHECKOUT selecting multiple products (2/3) -> reload keeps exact selected list', () => {
    const cartItems = [
      { id: 'item-1', productId: 'p1', skuId: 's1', quantity: 1, price: 100000, available: true },
      { id: 'item-2', productId: 'p2', skuId: 's2', quantity: 2, price: 200000, available: true },
      { id: 'item-3', productId: 'p3', skuId: 's3', quantity: 1, price: 300000, available: true },
    ];

    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.CART_CHECKOUT,
      items: [cartItems[0], cartItems[2]],
      ownerKey: 'user:u1',
    });

    const resolved = resolveCheckoutItemsFromIntent({
      intentResult: getCheckoutIntent({ ownerKey: 'user:u1' }),
      cartItems,
      isAuthenticated: true,
    });

    assert.equal(resolved.mode, CHECKOUT_INTENT_MODES.CART_CHECKOUT);
    assert.deepEqual(resolved.items.map((i) => i.id), ['item-1', 'item-3']);
  });

  it('6. Guest BUY_NOW + Guest Cart Merge -> login -> BUY_NOW intent is preserved with server itemId', async () => {
    saveStoredGuestCart([
      { product_id: 'prod-G', sku_id: 'sku-G', quantity: 1, status: GUEST_CART_ITEM_STATUS.PENDING_ADD, idempotencyKey: 'g-1' },
    ]);
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: null,
      product_id: 'prod-BN',
      sku_id: 'sku-BN',
      quantity: 1,
      idempotencyKey: 'bn-1',
    });
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ itemId: 'prod-BN-sku-BN', productId: 'prod-BN', skuId: 'sku-BN', quantity: 1, price: 300000 }],
      ownerKey: null,
    });

    const serverItems = [
      { id: 'srv-old', productId: 'prod-OLD', skuId: 'sku-OLD', quantity: 1, price: 100000, available: true },
    ];
    cartApi.addItem = async (payload) => {
      const id = `srv-${payload.product_id}`;
      if (!serverItems.some((i) => i.id === id)) {
        serverItems.push({ id, itemId: id, productId: payload.product_id, skuId: payload.sku_id, quantity: payload.quantity, price: 200000, available: true });
      }
      return { data: { cart_id: 'cart-merge', item_id: id, quantity: payload.quantity, line_total: 200000 } };
    };
    cartApi.getCart = async () => ({
      data: { cart_id: 'cart-merge', items: serverItems },
    });

    let syncedCartItems = [];
    await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user:u1',
      setItems: (items) => { syncedCartItems = items; },
    });

    const intentRes = getCheckoutIntent({ ownerKey: 'user:u1' });
    assert.equal(intentRes.valid, true);
    assert.equal(intentRes.intent.items[0].itemId, 'srv-prod-BN');

    const resolved = resolveCheckoutItemsFromIntent({
      intentResult: intentRes,
      cartItems: syncedCartItems,
      isAuthenticated: true,
    });
    assert.equal(resolved.items.length, 1);
    assert.equal(resolved.items[0].productId, 'prod-BN');
    assert.equal(resolved.items[0].id, 'srv-prod-BN');
  });

  it('7. Missing, malformed, expired, or foreign-owner intent NEVER falls back to full cart', () => {
    const cartItems = [
      { id: 'item-1', productId: 'p1', skuId: 's1', quantity: 1, price: 100000, available: true },
      { id: 'item-2', productId: 'p2', skuId: 's2', quantity: 2, price: 200000, available: true },
    ];

    // Missing
    assert.deepEqual(
      resolveCheckoutItemsFromIntent({ intentResult: getCheckoutIntent({ ownerKey: 'user:u1' }), cartItems, isAuthenticated: true }).items,
      []
    );

    // Malformed JSON
    storage.setItem(CHECKOUT_INTENT_KEY, '{bad-json');
    const badRes = getCheckoutIntent({ ownerKey: 'user:u1' });
    assert.equal(badRes.valid, false);
    assert.deepEqual(
      resolveCheckoutItemsFromIntent({ intentResult: badRes, cartItems, isAuthenticated: true }).items,
      []
    );

    // Expired
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ productId: 'p1', skuId: 's1', quantity: 1 }],
      now: 1000,
      ttlMs: 500,
    });
    const expiredRes = getCheckoutIntent({ now: 2000, ownerKey: 'user:u1' });
    assert.equal(expiredRes.valid, false);
    assert.equal(expiredRes.reason, 'EXPIRED');
    assert.deepEqual(
      resolveCheckoutItemsFromIntent({ intentResult: expiredRes, cartItems, isAuthenticated: true }).items,
      []
    );

    // Foreign owner
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.CART_CHECKOUT,
      items: [cartItems[0]],
      ownerKey: 'user:user-a',
    });
    const foreignRes = getCheckoutIntent({ ownerKey: 'user:user-b' });
    assert.equal(foreignRes.valid, false);
    assert.equal(foreignRes.reason, 'FOREIGN_OWNER');
    assert.deepEqual(
      resolveCheckoutItemsFromIntent({ intentResult: foreignRes, cartItems, isAuthenticated: true }).items,
      []
    );
  });

  it('8. Old intent is overwritten by a new purchase and cleared on logout/completion', () => {
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ productId: 'old-p', skuId: 'old-s', quantity: 1 }],
      ownerKey: 'user:u1',
    });

    // New BUY_NOW overwrites old BUY_NOW
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ productId: 'new-p', skuId: 'new-s', quantity: 2 }],
      ownerKey: 'user:u1',
    });
    const current = getCheckoutIntent({ ownerKey: 'user:u1' });
    assert.equal(current.intent.items[0].productId, 'new-p');
    assert.equal(current.intent.items[0].quantity, 2);

    // Clear on completion/logout
    clearCheckoutIntent();
    assert.equal(getCheckoutIntent({ ownerKey: 'user:u1' }).valid, false);
  });

  it('9. Switching from BUY_NOW to CART_CHECKOUT creates a new intent with CART_CHECKOUT mode', () => {
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ productId: 'p-bn', skuId: 's-bn', quantity: 1 }],
      ownerKey: 'user:u1',
    });

    const cartItems = [
      { id: 'i-1', productId: 'p-1', skuId: 's-1', quantity: 1, price: 100000, available: true },
      { id: 'i-2', productId: 'p-2', skuId: 's-2', quantity: 3, price: 200000, available: true },
    ];
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.CART_CHECKOUT,
      items: [cartItems[0], cartItems[1]],
      ownerKey: 'user:u1',
    });

    const resolved = resolveCheckoutItemsFromIntent({
      intentResult: getCheckoutIntent({ ownerKey: 'user:u1' }),
      cartItems,
      isAuthenticated: true,
    });
    assert.equal(resolved.mode, CHECKOUT_INTENT_MODES.CART_CHECKOUT);
    assert.deepEqual(resolved.items.map((i) => i.id), ['i-1', 'i-2']);
  });

  it('10. Quantity update or item deletion before checkout is handled consistently', () => {
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.CART_CHECKOUT,
      items: [
        { itemId: 'i-1', productId: 'p-1', skuId: 's-1', quantity: 1, price: 100000 },
        { itemId: 'i-2', productId: 'p-2', skuId: 's-2', quantity: 2, price: 200000 },
      ],
      ownerKey: 'user:u1',
    });

    // i-1 was deleted from cart, i-2 quantity was updated to 5
    const updatedCartItems = [
      { id: 'i-2', productId: 'p-2', skuId: 's-2', quantity: 5, price: 200000, available: true },
    ];

    const resolved = resolveCheckoutItemsFromIntent({
      intentResult: getCheckoutIntent({ ownerKey: 'user:u1' }),
      cartItems: updatedCartItems,
      isAuthenticated: true,
    });
    assert.equal(resolved.items.length, 1);
    assert.equal(resolved.items[0].id, 'i-2');
    assert.equal(resolved.items[0].quantity, 5);

    // Promote guest owner to authenticated owner without clearing intent
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ productId: 'p-1', skuId: 's-1', quantity: 1 }],
      ownerKey: null,
    });
    promoteCheckoutIntentOwner(null, 'user:u1');
    assert.equal(getCheckoutIntent({ ownerKey: 'user:u1' }).intent.ownerKey, 'user:u1');
  });
});

describe('BUY_NOW Reload & Single-POST Idempotency Regression', () => {
  let originalGetCart;
  let originalAddItem;

  beforeEach(() => {
    storage.clear();
    clearCheckoutIntent();
    clearStoredGuestCart();
    clearPendingBuyNow();
    originalGetCart = cartApi.getCart;
    originalAddItem = cartApi.addItem;
  });

  afterEach(() => {
    cartApi.getCart = originalGetCart;
    cartApi.addItem = originalAddItem;
    storage.clear();
  });

  it('1, 2, 3. Guest BUY_NOW (both guest cart & pendingBuyNow written) -> login -> 1 POST only, and multiple Checkout/Buyer reloads trigger 0 extra POSTs', async () => {
    // Reproduces exact CartProvider.addToCart(..., { buyNow: true }) guest storage writes
    saveStoredGuestCart([
      {
        product_id: 'prod-TP',
        sku_id: 'sku-TP',
        quantity: 1,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        ownerKey: null,
        idempotencyKey: 'guest-tp-key',
      },
    ]);
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: null,
      product_id: 'prod-TP',
      sku_id: 'sku-TP',
      quantity: 1,
      idempotencyKey: 'buynow-tp-key',
    });
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ itemId: 'prod-TP-sku-TP', productId: 'prod-TP', skuId: 'sku-TP', quantity: 1, price: 390000 }],
      ownerKey: null,
    });

    const serverItems = [
      { id: 'srv-old', productId: 'prod-OLD', skuId: 'sku-OLD', quantity: 2, price: 100000, available: true },
    ];
    const addCalls = [];
    cartApi.addItem = async (payload, idemKey) => {
      addCalls.push({ payload, idemKey });
      const existing = serverItems.find(
        (i) => i.productId === payload.product_id && i.skuId === payload.sku_id
      );
      if (existing) {
        existing.quantity += payload.quantity;
      } else {
        serverItems.push({
          id: 'srv-TP',
          itemId: 'srv-TP',
          productId: payload.product_id,
          skuId: payload.sku_id,
          quantity: payload.quantity,
          price: 390000,
          available: true,
        });
      }
      return { data: { cart_id: 'cart-1', item_id: 'srv-TP', quantity: payload.quantity, line_total: 390000 } };
    };
    cartApi.getCart = async () => ({
      data: { cart_id: 'cart-1', items: serverItems.map((i) => ({ ...i })) },
    });

    // 1. Login
    let activeCartItems = [];
    const loginCoord = createCartSessionCoordinator({
      cartApi,
      setItems: (items) => { activeCartItems = items; },
      refreshCart: async () => {
        const res = await cartApi.getCart();
        activeCartItems = res.data.items;
      },
    });
    await loginCoord.handleAuthTransition('user:u1', { isUserId: true });

    assert.equal(addCalls.length, 1);
    assert.equal(addCalls[0].idemKey, 'buynow-tp-key');
    assert.deepEqual(getStoredGuestCart(), []);
    assert.equal(getPendingBuyNow(), null);
    assert.equal(serverItems.find((i) => i.productId === 'prod-TP').quantity, 1);

    // 2 & 3. Simulate 3 consecutive reloads (Checkout reload x2 + Buyer page reload)
    for (let reload = 0; reload < 3; reload += 1) {
      const reloadCoord = createCartSessionCoordinator({
        cartApi,
        setItems: (items) => { activeCartItems = items; },
        refreshCart: async () => {
          const res = await cartApi.getCart();
          activeCartItems = res.data.items;
        },
      });
      await reloadCoord.handleAuthTransition('user:u1', { isUserId: true });

      const resolved = resolveCheckoutItemsFromIntent({
        intentResult: getCheckoutIntent({ ownerKey: 'user:u1' }),
        cartItems: activeCartItems,
        isAuthenticated: true,
      });
      assert.equal(resolved.items.length, 1);
      assert.equal(resolved.items[0].productId, 'prod-TP');
      assert.equal(resolved.items[0].quantity, 1);
    }

    // Still ONLY 1 POST total across login + 3 reloads
    assert.equal(addCalls.length, 1);
    assert.equal(serverItems.find((i) => i.productId === 'prod-TP').quantity, 1);
  });

  it('4. Guest Cart already SYNCED -> retry does NOT increment quantity', async () => {
    saveStoredGuestCart([
      {
        product_id: 'prod-A',
        sku_id: 'sku-A',
        quantity: 2,
        status: GUEST_CART_ITEM_STATUS.SYNCED,
        syncedItemId: 'srv-A',
        idempotencyKey: 'synced-key-1',
      },
    ]);
    let addCalls = 0;
    cartApi.addItem = async () => {
      addCalls += 1;
      return { data: { cart_id: 'cart-1', item_id: 'srv-A', quantity: 2 } };
    };
    cartApi.getCart = async () => ({
      data: {
        cart_id: 'cart-1',
        items: [{ id: 'srv-A', productId: 'prod-A', skuId: 'sku-A', quantity: 2, price: 100000, available: true }],
      },
    });

    const res = await syncPendingBuyNowOnLogin({ cartApi, ownerKey: 'user:u1' });
    assert.equal(res.synced, true);
    assert.equal(addCalls, 0);
    assert.deepEqual(getStoredGuestCart(), []);
  });

  it('5. Merge fails -> retry reuses the exact same idempotencyKey', async () => {
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: null,
      product_id: 'prod-TP',
      sku_id: 'sku-TP',
      quantity: 1,
      idempotencyKey: 'fixed-bn-idem-key',
    });

    const sentKeys = [];
    let shouldFail = true;
    cartApi.addItem = async (payload, idemKey) => {
      sentKeys.push(idemKey);
      if (shouldFail) {
        const err = new Error('Network error');
        err.status = 503;
        throw err;
      }
      return { data: { cart_id: 'cart-1', item_id: 'srv-TP', quantity: 1 } };
    };
    cartApi.getCart = async () => ({
      data: {
        cart_id: 'cart-1',
        items: [{ id: 'srv-TP', productId: 'prod-TP', skuId: 'sku-TP', quantity: 1, price: 390000, available: true }],
      },
    });

    const first = await syncPendingBuyNowOnLogin({ cartApi, ownerKey: 'user:u1' });
    assert.equal(first.synced, false);

    shouldFail = false;
    const second = await syncPendingBuyNowOnLogin({ cartApi, ownerKey: 'user:u1' });
    assert.equal(second.synced, true);
    assert.deepEqual(sentKeys, ['fixed-bn-idem-key', 'fixed-bn-idem-key']);
  });

  it('6 & 7. New BUY_NOW on same product creates new intent & CART_CHECKOUT remains unaffected', () => {
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ productId: 'prod-TP', skuId: 'sku-TP', quantity: 1, price: 390000 }],
      ownerKey: 'user:u1',
    });
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ productId: 'prod-TP', skuId: 'sku-TP', quantity: 2, price: 390000 }],
      ownerKey: 'user:u1',
    });
    assert.equal(getCheckoutIntent({ ownerKey: 'user:u1' }).intent.items[0].quantity, 2);

    const cartItems = [
      { id: 'i-1', productId: 'prod-1', skuId: 'sku-1', quantity: 1, price: 100000, available: true },
      { id: 'i-2', productId: 'prod-2', skuId: 'sku-2', quantity: 2, price: 200000, available: true },
    ];
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.CART_CHECKOUT,
      items: [cartItems[0]],
      ownerKey: 'user:u1',
    });
    const resolved = resolveCheckoutItemsFromIntent({
      intentResult: getCheckoutIntent({ ownerKey: 'user:u1' }),
      cartItems,
      isAuthenticated: true,
    });
    assert.equal(resolved.mode, CHECKOUT_INTENT_MODES.CART_CHECKOUT);
    assert.deepEqual(resolved.items.map((i) => i.id), ['i-1']);
  });

  it('8. parseCheckoutIntentRaw produces deterministic intent without redundant storage reads', () => {
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.BUY_NOW,
      items: [{ productId: 'prod-1', skuId: 'sku-1', quantity: 2, price: 150000 }],
      ownerKey: 'user:u1',
      now: 1000,
      ttlMs: 60000,
    });
    const raw = readCheckoutIntentRaw();
    assert.equal(typeof raw, 'string');
    const parsed = parseCheckoutIntentRaw(raw, { ownerKey: 'user:u1', now: 2000 });
    assert.equal(parsed.valid, true);
    assert.equal(parsed.intent.items[0].quantity, 2);

    const missing = parseCheckoutIntentRaw(null);
    assert.deepEqual(missing, { valid: false, intent: null, reason: 'MISSING' });
  });

  it('9. executeCheckoutSubmit preserves checkoutIntent on 4xx/409 error and clears it only on success', async () => {
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.CART_CHECKOUT,
      items: [{ itemId: 'ci-1', productId: 'prod-1', skuId: 'sku-1', quantity: 1, price: 200000 }],
      ownerKey: 'user:u1',
    });

    const tracker = createCheckoutAttemptTracker();
    let shouldFail = true;
    let checkoutErrorMsg = '';
    const mockOrderApi = {
      createOrder: async () => {
        if (shouldFail) {
          const err = new Error('Voucher invalid');
          err.response = {
            status: 400,
            data: { error: { code: 'CHECKOUT_VOUCHER_INVALID', message: 'Invalid' } },
          };
          throw err;
        }
        return {
          data: {
            orders: [{ order_id: 'ord-1', order_number: 'TC-1' }],
            payment_next_action: { type: 'NONE' },
          },
        };
      },
    };

    const failRes = await executeCheckoutSubmit({
      submittingRef: { current: false },
      items: [{ itemId: 'ci-1', productId: 'prod-1', skuId: 'sku-1', quantity: 1, price: 200000 }],
      canFetchAccountData: true,
      sessionId: 'user:u1',
      selectedAddress: { id: 'addr-1' },
      isMockModeFn: () => false,
      cartId: 'cart-1',
      paymentMethod: 'COD',
      total: 230000,
      effectiveShippingFee: 30000,
      orderNote: '',
      quoteToken: 'qt-test-intent',
      idempotencyTracker: tracker,
      orderApi: mockOrderApi,
      setCheckoutError: (msg) => { checkoutErrorMsg = msg; },
    });

    assert.equal(failRes.status, 'error');
    assert.match(checkoutErrorMsg, /voucher/i);
    // Recoverable 400 error MUST NOT wipe buyer's selected checkout items
    assert.equal(getCheckoutIntent({ ownerKey: 'user:u1' }).valid, true);

    shouldFail = false;
    const okRes = await executeCheckoutSubmit({
      submittingRef: { current: false },
      items: [{ itemId: 'ci-1', productId: 'prod-1', skuId: 'sku-1', quantity: 1, price: 200000 }],
      canFetchAccountData: true,
      sessionId: 'user:u1',
      selectedAddress: { id: 'addr-1' },
      isMockModeFn: () => false,
      cartId: 'cart-1',
      paymentMethod: 'COD',
      total: 230000,
      effectiveShippingFee: 30000,
      orderNote: '',
      quoteToken: 'qt-test-intent',
      idempotencyTracker: tracker,
      orderApi: mockOrderApi,
    });

    assert.equal(okRes.status, 'COD_CREATED');
    assert.equal(getCheckoutIntent({ ownerKey: 'user:u1' }).valid, false);
  });
});
