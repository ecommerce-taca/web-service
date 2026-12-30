import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { executeCheckoutSubmit } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutSubmission.js'
);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const makeCheckoutArgs = (overrides = {}) => ({
  submittingRef: { current: false },
  items: [{ id: 'item-1', productId: 'p1', skuId: 'sku-1', quantity: 2, price: 100000 }],
  canFetchAccountData: true,
  sessionId: 'sess-1',
  sessionController: null,
  isAttemptValid: () => true,
  isMounted: () => true,
  selectedAddress: { id: 'addr-1' },
  isMockModeFn: () => false,
  cartSyncError: '',
  cartId: 'cart-1',
  paymentMethod: 'COD',
  total: 200000,
  effectiveShippingFee: 0,
  orderNote: '',
  quoteToken: 'quote-token-valid',
  quoteExpiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  codDisabled: false,
  idempotencyTracker: {
    syncSession: () => {},
    getKeyForPayload: () => 'idem-key-1',
    clear: () => {},
  },
  setCheckoutError: () => {},
  setIsSubmitting: () => {},
  setPendingPayment: () => {},
  setPendingPaymentNotice: () => {},
  setIsVnpayModalOpen: () => {},
  toast: { success: () => {}, warning: () => {}, error: () => {} },
  navigate: () => {},
  ...overrides,
});

describe('FE inventory synchronization signals on checkout & order cancel', () => {
  let receivedEvents;
  let listener;

  beforeEach(() => {
    receivedEvents = [];
    listener = (event) => receivedEvents.push(event);
    window.addEventListener('taca:inventory-changed', listener);
  });

  afterEach(() => {
    window.removeEventListener('taca:inventory-changed', listener);
  });

  it('refreshes cart and dispatches taca:inventory-changed when COD order is created', async () => {
    let refreshCount = 0;
    const res = await executeCheckoutSubmit(
      makeCheckoutArgs({
        refreshCart: () => { refreshCount += 1; },
        orderApi: {
          createOrder: async () => ({
            data: {
              checkout_group_id: 'grp-1',
              orders: [{ order_id: 'ord-1', order_number: 'ORD-1', status: 'PENDING_INVENTORY' }],
              payment_next_action: { type: 'NONE' },
            },
          }),
        },
      })
    );
    assert.equal(res.status, 'COD_CREATED');
    assert.equal(refreshCount, 1);
    assert.equal(receivedEvents.length, 1);
    assert.equal(receivedEvents[0].detail.action, 'ORDER_CREATED');
    assert.equal(receivedEvents[0].detail.orderId, 'ord-1');
  });

  it('refreshes cart and dispatches taca:inventory-changed when VNPAY_QR order is created', async () => {
    let refreshCount = 0;
    let qrOpened = false;
    const res = await executeCheckoutSubmit(
      makeCheckoutArgs({
        paymentMethod: 'VNPAY QR',
        refreshCart: () => { refreshCount += 1; },
        setIsVnpayModalOpen: (v) => { qrOpened = v; },
        orderApi: {
          createOrder: async () => ({
            data: {
              checkout_group_id: 'grp-2',
              orders: [{ order_id: 'ord-2', order_number: 'ORD-2', status: 'PENDING_PAYMENT' }],
              payment_next_action: { type: 'VNPAY_QR', payment_id: 'pay-2' },
            },
          }),
        },
      })
    );
    assert.equal(res.status, 'VNPAY_QR');
    assert.equal(qrOpened, true);
    assert.equal(refreshCount, 1);
    assert.equal(receivedEvents.length, 1);
    assert.equal(receivedEvents[0].detail.action, 'ORDER_CREATED');
    assert.equal(receivedEvents[0].detail.status, 'VNPAY_QR');
  });

  it('does NOT dispatch taca:inventory-changed or refresh cart when order creation fails', async () => {
    let refreshCount = 0;
    await executeCheckoutSubmit(
      makeCheckoutArgs({
        refreshCart: () => { refreshCount += 1; },
        orderApi: {
          createOrder: async () => {
            const err = new Error('Stock insufficient');
            err.response = {
              status: 409,
              data: { error: { code: 'INVENTORY_STOCK_INSUFFICIENT', message: 'Insufficient' } },
            };
            throw err;
          },
        },
      })
    );
    assert.equal(refreshCount, 0);
    assert.equal(receivedEvents.length, 0);
  });
});

describe('Static FE source-of-truth & refetch integration checks', () => {
  it('ProductDetailPage refetches stock on focus/visibilitychange/taca:inventory-changed with silent mode', () => {
    const src = readRepoFile('apps/buyer/src/features/products/pages/ProductDetailPage.jsx');
    assert.match(src, /STOCK_REFETCH_THROTTLE_MS/);
    assert.match(src, /visibilitychange/);
    assert.match(src, /window\.addEventListener\('focus'/);
    assert.match(src, /window\.addEventListener\('taca:inventory-changed'/);
    assert.match(src, /onRefreshStock=\{\(\) => fetchProduct\(id, \{ silent: true \}\)\}/);
  });

  it('ProductPurchase reads stock_display.available_qty_snapshot and never mutates stock locally', () => {
    const src = readRepoFile('apps/buyer/src/features/products/components/ProductPurchase.jsx');
    assert.match(src, /stock\.available_qty_snapshot/);
    assert.match(src, /onRefreshStock/);
    assert.equal(/available_qty_snapshot\s*[-+]/.test(src), false);
    assert.equal(/setStock|localStock/.test(src), false);
  });

  it('useOrderDetail dispatches ORDER_CANCELLED only after cancelOrder resolves and CartProvider listens', () => {
    const cancelHook = readRepoFile('apps/buyer/src/features/account/hooks/useOrderDetail.js');
    assert.match(cancelHook, /await orderApi\.cancelOrder\([\s\S]*taca:inventory-changed[\s\S]*ORDER_CANCELLED/);
    const cartProvider = readRepoFile('apps/buyer/src/features/cart/contexts/CartProvider.jsx');
    assert.match(cartProvider, /ORDER_CANCELLED/);
    assert.match(cartProvider, /window\.addEventListener\('taca:inventory-changed'/);
  });
});
