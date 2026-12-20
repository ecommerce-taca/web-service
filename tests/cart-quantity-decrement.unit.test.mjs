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
  saveStoredLocalCart,
  getStoredLocalCart,
  getStoredGuestCart,
  saveStoredGuestCart,
} = await import('../apps/buyer/src/features/cart/services/cart.api.js');

const cartProviderSource = fs.readFileSync(
  path.join(repoRoot, 'apps/buyer/src/features/cart/contexts/CartProvider.jsx'),
  'utf8'
);
const cartPageSource = fs.readFileSync(
  path.join(repoRoot, 'apps/buyer/src/features/cart/pages/CartPage.jsx'),
  'utf8'
);

const createMockItem = (overrides = {}) => ({
  id: 'item-1',
  itemId: 'item-1',
  productId: 'prod-1',
  skuId: 'sku-1',
  sku: 'sku-1',
  shopId: 'shop-1',
  name: 'Sản phẩm test',
  variant: 'Mặc định',
  price: 100000,
  lineTotal: 100000,
  quantity: 1,
  available: true,
  availabilityStatus: 'AVAILABLE',
  image: '',
  shopName: 'Taca Shop',
  ...overrides,
});

describe('Buyer Cart Minimum Quantity & Decrement Guard', () => {
  let originalAdapter;

  beforeEach(() => {
    storage.clear();
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('CartPage disables minus button with faded & non-interactive styling when quantity <= 1', () => {
    const labelIdx = cartPageSource.indexOf('aria-label="Giảm số lượng"');
    assert.ok(labelIdx > 0, 'Minus button should exist in CartPage');
    const endIdx = cartPageSource.indexOf('</button>', labelIdx);
    const buttonMarkup = cartPageSource.slice(labelIdx, endIdx);

    assert.match(
      buttonMarkup,
      /disabled=\{item\.quantity\s*<=\s*1\s*\|\|\s*item\.availabilityStatus\s*===\s*'PRODUCT_UNAVAILABLE'\}/,
      'Minus button must be disabled when item.quantity <= 1 or PRODUCT_UNAVAILABLE'
    );
    assert.match(buttonMarkup, /disabled:opacity-40/, 'Must apply faded opacity when disabled');
    assert.match(buttonMarkup, /disabled:text-slate-400/, 'Must apply muted text color when disabled');
    assert.match(buttonMarkup, /disabled:cursor-not-allowed/, 'Must apply not-allowed cursor when disabled');
    assert.match(buttonMarkup, /disabled:pointer-events-none/, 'Must block pointer interactions when disabled');
    assert.match(buttonMarkup, /enabled:hover:bg-slate-50/, 'Hover styling must only apply when enabled');
    assert.match(buttonMarkup, /if\s*\(item\.quantity\s*<=\s*1\)\s*return;/, 'onClick must guard item.quantity <= 1');
  });

  it('CartPage keeps explicit Remove action separate from quantity decrement', () => {
    assert.match(cartPageSource, /setItemToRemove\(item\)/, 'Remove button must open confirmation dialog');
    assert.match(cartPageSource, /removeFromCart\(itemToRemove\.id\)/, 'Confirm dialog must call removeFromCart');
  });

  it('CartProvider.updateQuantity never calls removeFromCart and returns early for qty < 1 or non-finite values', () => {
    const startIdx = cartProviderSource.indexOf('const updateQuantity = useCallback(');
    const endIdx = cartProviderSource.indexOf('const clearCart = useCallback(');
    assert.ok(startIdx > 0 && endIdx > startIdx, 'Should locate updateQuantity block');
    const updateQtyBody = cartProviderSource.slice(startIdx, endIdx);

    assert.ok(
      !updateQtyBody.includes('removeFromCart'),
      'updateQuantity must NEVER reference or call removeFromCart'
    );
    assert.match(
      updateQtyBody,
      /if\s*\(!Number\.isFinite\(targetQty\)\s*\|\|\s*targetQty\s*<\s*1\)\s*\{\s*return;\s*\}/,
      'updateQuantity must return early when targetQty is invalid or < 1'
    );
    assert.match(
      updateQtyBody,
      /if\s*\(!currentItem\)\s*\{\s*return;\s*\}/,
      'updateQuantity must return early if item does not exist'
    );
  });

  it('cartApi.updateItemQuantity clamps minimum quantity to 1 and never sends 0 or calls DELETE', async () => {
    storage.setItem('taca_access_token', 'jwt-buyer-test');
    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      calls.push({ method: config.method, url: config.url, data: config.data });
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { data: { item_id: 'item-1', quantity: 1, line_total: 100000 } },
      };
    };

    const res = await cartApi.updateItemQuantity('item-1', 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method.toUpperCase(), 'PUT');
    assert.equal(calls[0].url, '/cart/items/item-1');
    assert.deepEqual(JSON.parse(calls[0].data), { quantity: 1 });
    assert.equal(res.data.quantity, 1);
  });

  it('cartApi.updateItemQuantity handles decrement from 2 -> 1 and 5 -> 4 normally', async () => {
    storage.setItem('taca_access_token', 'jwt-buyer-test');
    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      const body = JSON.parse(config.data);
      calls.push({ method: config.method.toUpperCase(), url: config.url, quantity: body.quantity });
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { data: { item_id: 'item-1', quantity: body.quantity, line_total: 100000 * body.quantity } },
      };
    };

    const res1 = await cartApi.updateItemQuantity('item-1', 1);
    assert.equal(res1.data.quantity, 1);
    const res4 = await cartApi.updateItemQuantity('item-1', 4);
    assert.equal(res4.data.quantity, 4);
    assert.deepEqual(calls, [
      { method: 'PUT', url: '/cart/items/item-1', quantity: 1 },
      { method: 'PUT', url: '/cart/items/item-1', quantity: 4 },
    ]);
  });

  it('cartApi.removeItem sends explicit DELETE /cart/items/{id}', async () => {
    storage.setItem('taca_access_token', 'jwt-buyer-test');
    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      calls.push({ method: config.method, url: config.url });
      return { status: 204, statusText: 'No Content', headers: {}, config, data: null };
    };

    const res = await cartApi.removeItem('item-1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method.toUpperCase(), 'DELETE');
    assert.equal(calls[0].url, '/cart/items/item-1');
    assert.equal(res.data.success, true);
  });

  it('cartApi.updateItemQuantity propagates API error without issuing DELETE', async () => {
    storage.setItem('taca_access_token', 'jwt-buyer-test');
    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      calls.push({ method: config.method, url: config.url });
      const err = new Error('Internal Server Error');
      err.response = {
        status: 500,
        data: { error: { code: 'CART_INTERNAL_ERROR', message: 'Internal Server Error' } },
      };
      throw err;
    };

    await assert.rejects(() => cartApi.updateItemQuantity('item-1', 2));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method.toUpperCase(), 'PUT');
    assert.ok(calls.every((c) => c.method.toUpperCase() !== 'DELETE'), 'Failed update must never DELETE');
  });

  it('Guest cart storage remains intact when item quantity is 1', () => {
    saveStoredGuestCart([{ product_id: 'p1', sku_id: 's1', quantity: 1, price: 50000 }]);
    saveStoredLocalCart([createMockItem({ id: 'p1-s1', productId: 'p1', skuId: 's1', quantity: 1 })]);
    assert.equal(getStoredGuestCart().length, 1);
    assert.equal(getStoredGuestCart()[0].quantity, 1);
    assert.equal(getStoredLocalCart().length, 1);
    assert.equal(getStoredLocalCart()[0].quantity, 1);
  });
});
