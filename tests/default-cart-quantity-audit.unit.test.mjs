import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const { default: apiClient } = await import('../shared/utils/api-client.js');
const {
  cartApi,
  getPendingBuyNow,
  savePendingBuyNow,
  getStoredGuestCart,
  saveStoredGuestCart,
} = await import('../apps/buyer/src/features/cart/services/cart.api.js');
const {
  GUEST_CART_ITEM_STATUS,
  PENDING_BUY_NOW_STATUS,
  syncPendingBuyNowOnLogin,
} = await import('../apps/buyer/src/features/cart/utils/guestCartSync.js');
const {
  CHECKOUT_INTENT_MODES,
  saveCheckoutIntent,
  getCheckoutIntent,
  resolveCheckoutItemsFromIntent,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutIntent.js');
const { executeCheckoutSubmit } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutSubmission.js'
);
const { createCheckoutAttemptTracker } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutIdempotency.js'
);

const cartProviderSource = fs.readFileSync(
  path.join(repoRoot, 'apps/buyer/src/features/cart/contexts/CartProvider.jsx'),
  'utf8'
);

describe('Default Cart Quantity & Guest Cart Login Sync Audit', () => {
  let originalAdapter;

  beforeEach(() => {
    storage.clear();
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('CartProvider guards duplicate guest BUY_NOW clicks and matches auth items by productId+skuId', () => {
    assert.match(cartProviderSource, /let isDuplicatePendingBuyNow = false;/);
    assert.match(
      cartProviderSource,
      /i\.id === realItemId \|\| \(i\.productId === productId && i\.skuId === skuId\)/
    );
  });

  it('Case A: Guest adds A (qty=1) -> login -> single POST with quantity=1', async () => {
    storage.setItem('taca_access_token', 'jwt-user-a');
    saveStoredGuestCart([
      {
        product_id: 'prod-A',
        sku_id: 'sku-A',
        quantity: 1,
        price: 100000,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        ownerKey: null,
        idempotencyKey: 'guest-k1',
      },
    ]);

    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      const method = config.method.toUpperCase();
      calls.push({ method, url: config.url, body: config.data ? JSON.parse(config.data) : null });
      if (method === 'GET' && config.url === '/cart') {
        const hasItem = calls.some((c) => c.method === 'POST' && c.url === '/cart/items');
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: {
              cart_id: 'cart-a',
              items: hasItem
                ? [{ item_id: 'srv-A', product_id: 'prod-A', sku_id: 'sku-A', quantity: 1, unit_price_snapshot: 100000, line_total: 100000, available: true }]
                : [],
            },
          },
        };
      }
      if (method === 'POST' && config.url === '/cart/items') {
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: { data: { cart_id: 'cart-a', item_id: 'srv-A', quantity: 1, line_total: 100000 } },
        };
      }
      throw new Error(`Unexpected ${method} ${config.url}`);
    };

    const res = await syncPendingBuyNowOnLogin({ cartApi, ownerKey: 'user-a' });
    assert.equal(res.synced, true);
    const posts = calls.filter((c) => c.method === 'POST');
    assert.equal(posts.length, 1);
    assert.equal(posts[0].body.quantity, 1);
    assert.equal(getStoredGuestCart().length, 0);
  });

  it('Case B: Guest adds A and increases to qty=3 -> login -> single POST with quantity=3', async () => {
    storage.setItem('taca_access_token', 'jwt-user-b');
    saveStoredGuestCart([
      {
        product_id: 'prod-A',
        sku_id: 'sku-A',
        quantity: 3,
        price: 100000,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        ownerKey: null,
        idempotencyKey: 'guest-k3',
      },
    ]);

    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      const method = config.method.toUpperCase();
      calls.push({ method, url: config.url, body: config.data ? JSON.parse(config.data) : null });
      if (method === 'GET' && config.url === '/cart') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: { cart_id: 'cart-b', items: [] } },
        };
      }
      return {
        status: 201,
        statusText: 'Created',
        headers: {},
        config,
        data: { data: { cart_id: 'cart-b', item_id: 'srv-A', quantity: 3, line_total: 300000 } },
      };
    };

    const res = await syncPendingBuyNowOnLogin({ cartApi, ownerKey: 'user-b' });
    assert.equal(res.synced, true);
    const posts = calls.filter((c) => c.method === 'POST');
    assert.equal(posts.length, 1);
    assert.equal(posts[0].body.quantity, 3);
  });

  it('Foreign-owner pendingBuyNow does NOT subtract quantity from current user guest cart', async () => {
    storage.setItem('taca_access_token', 'jwt-user-y');
    savePendingBuyNow({
      product_id: 'prod-A',
      sku_id: 'sku-A',
      quantity: 1,
      price: 100000,
      ownerKey: 'user-x',
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      idempotencyKey: 'foreign-k',
    });
    saveStoredGuestCart([
      {
        product_id: 'prod-A',
        sku_id: 'sku-A',
        quantity: 2,
        price: 100000,
        ownerKey: null,
        status: GUEST_CART_ITEM_STATUS.PENDING_ADD,
        idempotencyKey: 'user-y-k',
      },
    ]);

    const posts = [];
    apiClient.defaults.adapter = async (config) => {
      const method = config.method.toUpperCase();
      if (method === 'GET' && config.url === '/cart') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: { cart_id: 'cart-y', items: [] } },
        };
      }
      posts.push(JSON.parse(config.data));
      return {
        status: 201,
        statusText: 'Created',
        headers: {},
        config,
        data: { data: { cart_id: 'cart-y', item_id: 'srv-y', quantity: 2, line_total: 200000 } },
      };
    };

    const res = await syncPendingBuyNowOnLogin({ cartApi, ownerKey: 'user-y' });
    assert.equal(res.synced, true);
    assert.equal(getPendingBuyNow(), null);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].quantity, 2, 'Foreign pending must NOT subtract from User Y guest cart qty');
  });

  it('CART_CHECKOUT with quantity=2 survives reload and submits exact quantity=2 payload', async () => {
    saveCheckoutIntent({
      mode: CHECKOUT_INTENT_MODES.CART_CHECKOUT,
      ownerKey: 'user-c',
      items: [
        {
          itemId: 'srv-item-2',
          productId: 'prod-2',
          skuId: 'sku-2',
          quantity: 2,
          price: 150000,
          name: 'Item 2',
        },
      ],
    });

    const intentResult = getCheckoutIntent({ ownerKey: 'user-c' });
    const resolved = resolveCheckoutItemsFromIntent({
      intentResult,
      cartItems: [
        { id: 'srv-item-2', itemId: 'srv-item-2', productId: 'prod-2', skuId: 'sku-2', quantity: 2, price: 150000, available: true },
        { id: 'srv-item-other', itemId: 'srv-item-other', productId: 'prod-9', skuId: 'sku-9', quantity: 5, price: 50000, available: true },
      ],
      cartLoading: false,
      isAuthenticated: true,
    });
    assert.equal(resolved.mode, CHECKOUT_INTENT_MODES.CART_CHECKOUT);
    assert.equal(resolved.items.length, 1);
    assert.equal(resolved.items[0].quantity, 2);

    let submittedPayload = null;
    const submitRes = await executeCheckoutSubmit({
      submittingRef: { current: false },
      items: resolved.items,
      canFetchAccountData: true,
      sessionId: 'user-c',
      selectedAddress: { id: 'addr-1' },
      isMockModeFn: () => false,
      cartId: 'cart-c',
      paymentMethod: 'COD',
      total: 300000,
      effectiveShippingFee: 0,
      orderNote: '',
      quoteToken: 'quote-123',
      idempotencyTracker: createCheckoutAttemptTracker(),
      orderApi: {
        createOrder: async (payload) => {
          submittedPayload = payload;
          return { data: { data: { orders: [{ order_id: 'ord-1' }] } } };
        },
      },
    });
    assert.equal(submitRes.status, 'COD_CREATED');
    assert.deepEqual(submittedPayload.selected_item_ids, ['srv-item-2']);
    assert.equal(submittedPayload.items.length, 1);
    assert.equal(submittedPayload.items[0].quantity, 2);
  });
});
