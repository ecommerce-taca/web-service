import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const buyerRequire = createRequire(new URL('../apps/buyer/package.json', import.meta.url));
const esbuild = buyerRequire('esbuild');

// Cho phép Node test runner import trực tiếp các JSX component và package của apps/buyer
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL &&
      !context.parentURL.includes('node_modules') &&
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.(js|jsx|mjs|json|cjs)$/.test(specifier)
    ) {
      const jsCandidate = new URL(`${specifier}.js`, context.parentURL);
      if (fs.existsSync(fileURLToPath(jsCandidate))) {
        return nextResolve(`${specifier}.js`, context);
      }
      const jsxCandidate = new URL(`${specifier}.jsx`, context.parentURL);
      if (fs.existsSync(fileURLToPath(jsxCandidate))) {
        return nextResolve(`${specifier}.jsx`, context);
      }
    }
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (err?.code === 'ERR_MODULE_NOT_FOUND' && !specifier.startsWith('.') && !specifier.startsWith('/')) {
        try {
          const resolved = buyerRequire.resolve(specifier);
          return nextResolve(pathToFileURL(resolved).href, context);
        } catch {
          throw err;
        }
      }
      throw err;
    }
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.jsx')) {
      const source = fs.readFileSync(fileURLToPath(url), 'utf8');
      const transformed = esbuild.transformSync(source, {
        loader: 'jsx',
        jsx: 'automatic',
        format: 'esm',
      });
      return { format: 'module', shortCircuit: true, source: transformed.code };
    }
    return nextLoad(url, context);
  },
});

const { MemoryRouter } = await import('react-router-dom');
const { default: apiClient, isMockMode } = await import('../shared/utils/api-client.js');
const { ToastProvider } = await import('../shared/ui-components/src/index.js');
const { AuthContext } = await import('../apps/buyer/src/features/auth/contexts/AuthContext.js');
const { CartContext } = await import('../apps/buyer/src/features/cart/contexts/CartContext.js');
const {
  cartApi,
  getPendingBuyNow,
  savePendingBuyNow,
} = await import('../apps/buyer/src/features/cart/services/cart.api.js');
const {
  syncPendingBuyNowOnLogin,
  createCartSessionCoordinator,
  deriveCartAuthIdentity,
  deriveCartAuthOwnerKey,
  PENDING_BUY_NOW_STATUS,
} = await import('../apps/buyer/src/features/cart/utils/guestCartSync.js');
const {
  normalizeOrder,
  normalizeOrderItem,
  normalizeAddressSnapshot,
  normalizePaymentInfo,
  hasValidReorderItems,
} = await import('../apps/buyer/src/features/account/utils/orderAdapter.js');
const {
  ORDER_STATUS_VALUES,
  canPayOrderWithVnpay,
  getOrderStatusInfo,
  getPaymentStatusInfo,
  getOrderTimelineSteps,
} = await import('../apps/buyer/src/features/account/utils/orderStatus.js');
const {
  buildCheckoutFingerprint,
  shouldPreserveIdempotencyKey,
  createCheckoutAttemptTracker,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutIdempotency.js');
const {
  createCheckoutSessionController,
  executeCheckoutPreview,
  executeCheckoutSubmit,
  loadAddressesData,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutSubmission.js');
const {
  loadOrderDetailData,
  startOrderDetailFetch,
  confirmOrderPaidInDetail,
} = await import('../apps/buyer/src/features/account/utils/orderDetailActions.js');
const { addressApi } = await import('../apps/buyer/src/features/account/services/address.api.js');
const { orderApi } = await import('../apps/buyer/src/features/account/services/order.api.js');
const { shipmentApi } = await import('../apps/buyer/src/features/account/services/shipment.api.js');
const { formatCheckoutWarnings } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutWarning.js'
);
const { default: OrderCard } = await import(
  '../apps/buyer/src/features/account/components/OrderCard.jsx'
);
const { default: DeliveryAddressModal } = await import(
  '../apps/buyer/src/features/checkout/components/DeliveryAddressModal.jsx'
);
const { default: CheckoutPage } = await import(
  '../apps/buyer/src/features/checkout/pages/CheckoutPage.jsx'
);

const makeAxiosResponse = (config, status, data) => ({
  status,
  statusText: String(status),
  headers: {},
  config,
  data,
});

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

const makeAuthValue = (overrides = {}) => ({
  user: null,
  isAuthenticated: false,
  isAuthModalOpen: false,
  login: () => {},
  updateUser: () => {},
  logout: () => {},
  openAuthModal: () => {},
  closeAuthModal: () => {},
  ...overrides,
});

const makeCartValue = (overrides = {}) => ({
  cartId: 'cart-test-1',
  items: [],
  loading: false,
  error: null,
  cartSyncError: null,
  cartCount: 0,
  selectedIds: [],
  selectedItems: [],
  selectedSubtotal: 0,
  addToCart: async () => true,
  updateQuantity: () => {},
  removeFromCart: async () => {},
  clearCart: () => {},
  refreshCart: async () => {},
  retryCartSync: async () => ({ synced: false }),
  clearError: () => {},
  toggleSelectItem: () => {},
  selectAll: () => {},
  deselectAll: () => {},
  ...overrides,
});

const renderWithBuyerProviders = (node, { auth, cart } = {}) =>
  renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(
        ToastProvider,
        null,
        React.createElement(
          AuthContext.Provider,
          { value: makeAuthValue(auth) },
          React.createElement(CartContext.Provider, { value: makeCartValue(cart) }, node)
        )
      )
    )
  );

describe('Batch 2A — Buyer Checkout, Payment & Orders Core', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('B2-ORD-01: normalizeOrder & OrderCard parse live schema (items[], shop.shop_name, address_snapshot, payment.*) without fake fallbacks', () => {
    const liveOrder = {
      order_id: 'order-01912f91',
      order_number: 'TC-20260830-0001',
      status: 'PENDING_PAYMENT',
      version: 2,
      shop: { shop_id: 'shop-1', shop_name: 'Anker Official' },
      items: [
        {
          order_item_id: 'oi-1',
          product_id: 'prod-1',
          sku_id: 'sku-65w',
          title_snapshot: 'Sạc Anker 65W',
          variant_label_snapshot: 'Đen / 65W',
          unit_price_snapshot: 590000,
          quantity: 2,
          line_total: 1180000,
        },
      ],
      address_snapshot: {
        recipient_name: 'Trần Quốc Bảo',
        phone_masked: '09****678',
        line1: '12 Lê Lợi',
        ward: 'Bến Nghé',
        district: 'Quận 1',
        province: 'TP.HCM',
      },
      payment: { method: 'VNPAY', status: 'PENDING', payment_id: 'pay-real-999' },
      amounts: {
        subtotal: 1180000,
        shipping_fee: 32000,
        discount: 118000,
        tax: 96545,
        grand_total: 1094000,
      },
      created_at: '2026-08-30T09:00:00Z',
    };

    const normalized = normalizeOrder(liveOrder);
    assert.equal(normalized.id, 'order-01912f91');
    assert.equal(normalized.orderNumber, 'TC-20260830-0001');
    assert.equal(normalized.storeName, 'Anker Official');
    assert.equal(normalized.items.length, 1);
    assert.equal(normalized.items[0].name, 'Sạc Anker 65W');
    assert.equal(normalized.items[0].variant, 'Đen / 65W');
    assert.equal(normalized.items[0].unitPrice, 590000);
    assert.equal(normalized.items[0].lineTotal, 1180000);
    assert.equal(normalized.address.recipientName, 'Trần Quốc Bảo');
    assert.equal(normalized.address.phoneDisplay, '09****678');
    assert.equal(normalized.address.fullAddress, '12 Lê Lợi, Bến Nghé, Quận 1, TP.HCM');
    assert.equal(normalized.payment.paymentId, 'pay-real-999');
    assert.equal(normalized.payment.method, 'VNPAY');
    assert.equal(normalized.payment.status, 'PENDING');
    assert.equal(normalized.amounts.grandTotal, 1094000);
    assert.equal(normalized.amounts.tax, 96545);

    const normalizedTwice = normalizeOrder(normalized);
    assert.equal(normalizedTwice.items[0].unitPrice, 590000);
    assert.equal(normalizedTwice.payment.paymentId, 'pay-real-999');

    const html = renderWithBuyerProviders(React.createElement(OrderCard, { order: liveOrder }));
    assert.match(html, /Anker Official/);
    assert.match(html, /#TC-20260830-0001/);
    assert.match(html, /Sạc Anker 65W/);
    assert.match(html, /Đen \/ 65W/);
    assert.match(html, /Chờ thanh toán/);
    assert.match(html, /Thanh toán ngay/);
    assert.doesNotMatch(html, /#undefined/);
    assert.doesNotMatch(html, /28 Nguyễn Huệ/);
  });

  it('B2-ORD-01: normalizeOrder & OrderCard stay backwards-compatible with mock/legacy schema and support reorder IDs', async () => {
    const legacyMockOrder = {
      id: 'TACA2408271',
      status: 'COMPLETED',
      total_amount: 29490000,
      shipping_fee: 0,
      discount_amount: 0,
      created_at: '2026-08-27T10:30:00Z',
      shop: { name: 'Taca Apple Flagship Store' },
      shipping_address: {
        name: 'Lê Thị Hoa',
        phone: '+84912345678',
        detail_address: '45 Hai Bà Trưng, Quận 1, TP.HCM',
      },
      order_items: [
        {
          product_id: 'p-iphone',
          sku_id: 'sku-iphone',
          product_name: 'iPhone 16 Pro Max 256GB',
          variant_name: 'Titan tự nhiên',
          unit_price: 29490000,
          quantity: 1,
        },
      ],
      payment_method: 'COD',
      payment_status: 'SUCCESS',
    };

    const normalized = normalizeOrder(legacyMockOrder);
    assert.equal(normalized.id, 'TACA2408271');
    assert.equal(normalized.storeName, 'Taca Apple Flagship Store');
    assert.equal(normalized.items[0].name, 'iPhone 16 Pro Max 256GB');
    assert.equal(normalized.address.phoneDisplay, '0912345678');
    assert.equal(normalized.payment.method, 'COD');
    assert.equal(normalized.payment.paymentId, null);
    assert.equal(hasValidReorderItems(normalized.items), true);

    const html = renderWithBuyerProviders(React.createElement(OrderCard, { order: legacyMockOrder }));
    assert.match(html, /Taca Apple Flagship Store/);
    assert.match(html, /#TACA2408271/);
    assert.match(html, /Mua lại/);
    assert.doesNotMatch(html, /<button[^>]*disabled=""[^>]*>.*Mua lại/);

    // Mock orders mặc định từ orderApi.getOrders có đủ product_id, sku_id và không dùng địa chỉ thật giả lập
    storage.setItem('taca_mock_mode', 'true');
    const mockOrdersRes = await orderApi.getOrders();
    const firstMock = normalizeOrder(mockOrdersRes.data[0]);
    assert.equal(hasValidReorderItems(firstMock.items), true);
    assert.doesNotMatch(firstMock.address.fullAddress, /28 Nguyễn Huệ/);
    assert.doesNotMatch(firstMock.address.phoneDisplay, /0909 123 456/);
  });

  it('B2-ORD-01: missing address/shop/payment produce neutral fallbacks, never hardcoded fake data or pay-* ID', () => {
    const sparseOrder = { order_id: 'ord-empty', status: 'PROCESSING', items: [] };
    const normalized = normalizeOrder(sparseOrder);

    assert.equal(normalized.storeName, 'Gian hàng đối tác');
    assert.equal(normalized.address.hasAddress, false);
    assert.equal(normalized.address.recipientName, '');
    assert.equal(normalized.address.fullAddress, '');
    assert.equal(normalized.payment.paymentId, null);

    assert.equal(normalizeOrderItem({}).name, 'Sản phẩm');
    assert.equal(normalizeAddressSnapshot({}).hasAddress, false);
    assert.equal(normalizePaymentInfo({ id: 'ord-x' }).paymentId, null);
  });

  it('B2-ORD-02 & REV-B2A-04: status enum, timeline, and VNPAY QR eligibility only allow valid PENDING_PAYMENT orders', () => {
    for (const status of ORDER_STATUS_VALUES) {
      const info = getOrderStatusInfo(status);
      assert.ok(info.label && info.label !== status);
    }

    const pendingPaySteps = getOrderTimelineSteps({ status: 'PENDING_PAYMENT', createdAt: '2026-08-30T09:00:00Z' });
    assert.equal(pendingPaySteps[0].isPassed, true);
    assert.equal(pendingPaySteps[1].isPassed, false);

    // Kịch bản 9: QR action chỉ xuất hiện ở trạng thái chờ thanh toán hợp lệ
    assert.equal(canPayOrderWithVnpay({ status: 'PENDING_PAYMENT', payment: { method: 'VNPAY', status: 'PENDING' } }), true);
    assert.equal(canPayOrderWithVnpay({ status: 'PENDING_PAYMENT', payment: { method: 'VNPAY', status: 'SUCCESS' } }), false);
    assert.equal(canPayOrderWithVnpay({ status: 'CONFIRMED', payment: { method: 'VNPAY', status: 'PENDING' } }), false);
    assert.equal(canPayOrderWithVnpay({ status: 'PROCESSING', payment: { method: 'VNPAY', status: 'PENDING' } }), false);
    assert.equal(canPayOrderWithVnpay({ status: 'SHIPPED', payment: { method: 'VNPAY', status: 'PENDING' } }), false);
    assert.equal(canPayOrderWithVnpay({ status: 'DELIVERED', payment: { method: 'VNPAY', status: 'PENDING' } }), false);
    assert.equal(canPayOrderWithVnpay({ status: 'CANCELLED', payment: { method: 'VNPAY', status: 'PENDING' } }), false);

    assert.equal(getPaymentStatusInfo('PENDING_COD', 'COD').label, 'Thanh toán khi nhận hàng');
    assert.equal(getPaymentStatusInfo('SUCCESS', 'VNPAY').label, 'Đã thanh toán');

    const shippedHtml = renderWithBuyerProviders(
      React.createElement(OrderCard, {
        order: { order_id: 'ord-ship-1', status: 'SHIPPED', items: [{ product_id: 'p1', sku_id: 's1', title_snapshot: 'Laptop', unit_price_snapshot: 1000, quantity: 1 }] },
      })
    );
    assert.doesNotMatch(shippedHtml, /Đã nhận được hàng/);
    assert.match(shippedHtml, /Đang giao hàng/);
  });

  it('B2-PAY-02: orderApi.getPaymentStatus & markOrderPaid call GET /payments/{paymentId}', async () => {
    const requestedUrls = [];
    apiClient.defaults.adapter = async (config) => {
      requestedUrls.push(`${String(config.method).toUpperCase()} ${config.url}`);
      return makeAxiosResponse(config, 200, {
        data: { payment_id: 'pay-live-42', status: 'SUCCESS', amount: 500000 },
      });
    };

    const statusRes = await orderApi.getPaymentStatus('pay-live-42');
    assert.equal(statusRes.data.payment_id, 'pay-live-42');

    const paidRes = await orderApi.markOrderPaid('ord-42', 'pay-live-42');
    assert.equal(paidRes.data.status, 'SUCCESS');
    assert.deepEqual(requestedUrls, ['GET /payments/pay-live-42', 'GET /payments/pay-live-42']);
  });

  it('REV-B2A-01 (Kịch bản 1 & 3): Guest Buy Now → Auth Gate → Login syncs BE cart preserving variant & quantity, and retries idempotently on sync failure', async () => {
    // 1. Lưu pending Buy-Now khi guest bấm Mua ngay
    savePendingBuyNow({
      product_id: 'prod-9',
      sku_id: 'sku-9-silver-512',
      quantity: 2,
      name: 'Tai nghe Studio',
      variant: 'Bạc / 512GB',
      price: 2500000,
      image: 'https://cdn.taca.vn/img.png',
      shopName: 'Studio Shop',
      idempotencyKey: 'cart-buy-now-fixed-key',
    });

    // 2. Đăng nhập xong -> đồng bộ thử lần 1 gặp 503
    storage.setItem('taca_access_token', 'jwt-buyer-99');
    let cartIdState = null;
    let itemsState = [{ id: 'prod-9-sku-9-silver-512', name: 'Tai nghe Studio', variant: 'Bạc / 512GB', quantity: 2, price: 2500000 }];
    let selectedIdsState = ['prod-9-sku-9-silver-512'];
    let syncErrorState = null;

    const addHeaders = [];
    const addPayloads = [];
    let attempt = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart/items') {
        attempt += 1;
        addHeaders.push(config.headers['Idempotency-Key'] || config.headers['idempotency-key']);
        addPayloads.push(JSON.parse(config.data));
        if (attempt === 1) {
          throw makeAxiosRejection(config, 503, { error: { code: 'CART_STORAGE_UNAVAILABLE' } });
        }
        return makeAxiosResponse(config, 201, {
          data: { cart_id: 'cart-be-99', item_id: 'oi-be-9', quantity: 2, line_total: 5000000 },
        });
      }
      if (config.url === '/cart') {
        return makeAxiosResponse(config, 200, {
          data: {
            cart_id: 'cart-be-99',
            items: [
              { item_id: 'oi-other', product_id: 'p-old', sku_id: 's-old', title_snapshot: 'Món cũ', quantity: 1, unit_price_snapshot: 100000, available: true },
              { item_id: 'oi-be-9', product_id: 'prod-9', sku_id: 'sku-9-silver-512', title_snapshot: 'Tai nghe Studio', unit_price_snapshot: 2500000, quantity: 2, line_total: 5000000, available: true },
            ],
          },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    const failSync = await syncPendingBuyNowOnLogin({
      cartApi,
      refreshCart: async () => {
        throw new Error('Should not overwrite local pending item via refreshCart when addItem fails');
      },
      setCartId: (v) => { cartIdState = v; },
      setItems: (v) => { itemsState = typeof v === 'function' ? v(itemsState) : v; },
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setCartSyncError: (v) => { syncErrorState = v; },
    });

    // Kịch bản 3: Lỗi sync không làm mất pending Buy-Now item và hiện thông báo rõ ràng
    assert.equal(failSync.synced, false);
    assert.equal(failSync.hasPending, true);
    assert.ok(syncErrorState && syncErrorState.length > 0);
    assert.ok(getPendingBuyNow(), 'Pending Buy Now item must still exist after failed sync');
    assert.equal(itemsState.length, 1);

    // Retry sync -> sử dụng cùng Idempotency-Key và giữ nguyên sản phẩm, variant, quantity + chọn đúng oi-be-9
    const okSync = await syncPendingBuyNowOnLogin({
      cartApi,
      refreshCart: async () => {},
      setCartId: (v) => { cartIdState = v; },
      setItems: (v) => { itemsState = typeof v === 'function' ? v(itemsState) : v; },
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setCartSyncError: (v) => { syncErrorState = v; },
    });

    assert.equal(okSync.synced, true);
    assert.equal(okSync.hasPending, false);
    assert.equal(getPendingBuyNow(), null);
    assert.equal(syncErrorState, null);
    assert.equal(cartIdState, 'cart-be-99');
    assert.deepEqual(addHeaders, ['cart-buy-now-fixed-key', 'cart-buy-now-fixed-key']);
    assert.deepEqual(addPayloads[1], { product_id: 'prod-9', sku_id: 'sku-9-silver-512', quantity: 2 });
    const syncedItem = itemsState.find((i) => i.id === 'oi-be-9');
    assert.equal(syncedItem.quantity, 2);
    assert.equal(syncedItem.variant, 'Bạc / 512GB');
    assert.equal(selectedIdsState.includes('oi-be-9'), true);
  });

  it('REV-B2A-01 (Kịch bản 2): authenticated Checkout without cartId blocks submit instead of sending cart-default', async () => {
    let checkoutCalled = false;
    let retriedCartSync = false;
    let checkoutError = '';
    const submittingRef = { current: false };
    const tracker = createCheckoutAttemptTracker(() => 'key-unused');

    apiClient.defaults.adapter = async (config) => {
      checkoutCalled = true;
      return makeAxiosResponse(config, 201, {});
    };

    const result = await executeCheckoutSubmit({
      submittingRef,
      items: [{ id: 'item-1', price: 100000, quantity: 1 }],
      canFetchAccountData: true,
      selectedAddress: { id: 'addr-1' },
      isMockModeFn: isMockMode,
      cartSyncError: null,
      cartId: null,
      retryCartSync: () => { retriedCartSync = true; },
      paymentMethod: 'COD',
      total: 100000,
      effectiveShippingFee: 0,
      orderNote: '',
      idempotencyTracker: tracker,
      orderApi,
      setCheckoutError: (v) => { checkoutError = v; },
    });

    assert.equal(result.blocked, 'missing_cart_id');
    assert.equal(checkoutCalled, false);
    assert.equal(retriedCartSync, true);
    assert.equal(submittingRef.current, false);
    assert.match(checkoutError, /đồng bộ/);

    // Direct API service cũng không dùng cart-default
    await assert.rejects(
      () => orderApi.createOrder({ address_id: 'addr-1', items: [{ id: 'i-1' }], payment_method: 'COD' }),
      /CART_ID_REQUIRED/
    );
  });

  it('REV-B2A-02 (Kịch bản 4 & 5): markOrderPaid failure preserves loaded OrderDetail without setError; fetchOrderDetail retry clears old error', async () => {
    let orderState = null;
    let errorState = '';
    let shipmentErrorState = '';
    let paymentSyncErrorState = '';
    let isVnpayModalOpen = true;
    const toastWarnings = [];
    const mockToast = { warning: (msg) => toastWarnings.push(msg) };

    // Kịch bản 5a: loadOrderDetailData lần 1 lỗi -> gán errorState
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, { message: 'Order service down' });
    };

    await loadOrderDetailData({
      id: 'ord-detail-1',
      orderApi,
      shipmentApi,
      setLoading: () => {},
      setError: (v) => { errorState = v; },
      setShipmentError: (v) => { shipmentErrorState = v; },
      setPaymentSyncError: (v) => { paymentSyncErrorState = v; },
      setOrder: (v) => { orderState = v; },
      setShipment: () => {},
    });
    assert.ok(errorState.length > 0);
    assert.equal(orderState, null);

    // Kịch bản 5b: Retry loadOrderDetailData thành công -> error cũ bị xóa sạch
    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/orders/ord-detail-1') {
        return makeAxiosResponse(config, 200, {
          data: {
            order_id: 'ord-detail-1',
            order_number: 'TC-2026-999',
            status: 'PENDING_PAYMENT',
            shop: { shop_name: 'Shop X' },
            items: [{ product_id: 'p1', sku_id: 's1', title_snapshot: 'Máy ảnh', unit_price_snapshot: 5000000, quantity: 1 }],
            payment: { method: 'VNPAY', status: 'PENDING', payment_id: 'pay-999' },
          },
        });
      }
      if (config.url === '/orders/ord-detail-1/shipment') {
        throw makeAxiosRejection(config, 404, { error: { code: 'SHIPMENT_NOT_FOUND' } });
      }
      // Kịch bản 4: GET /payments/pay-999 (trong markOrderPaid) lỗi 503
      throw makeAxiosRejection(config, 503, { error: { code: 'PAYMENT_UNAVAILABLE' } });
    };

    await loadOrderDetailData({
      id: 'ord-detail-1',
      orderApi,
      shipmentApi,
      setLoading: () => {},
      setError: (v) => { errorState = v; },
      setShipmentError: (v) => { shipmentErrorState = v; },
      setPaymentSyncError: (v) => { paymentSyncErrorState = v; },
      setOrder: (v) => { orderState = v; },
      setShipment: () => {},
    });

    assert.equal(errorState, '');
    assert.equal(shipmentErrorState, '');
    assert.equal(orderState.id, 'ord-detail-1');
    assert.equal(orderState.status, 'PENDING_PAYMENT');

    // Kịch bản 4: Callback thanh toán QR thất bại -> KHÔNG gọi setError, giữ nguyên đơn hàng và báo warning/banner
    await confirmOrderPaidInDetail({
      orderId: orderState.id,
      paymentId: orderState.payment.paymentId,
      orderApi,
      setIsVnpayModalOpen: (v) => { isVnpayModalOpen = v; },
      setPaymentSyncError: (v) => { paymentSyncErrorState = v; },
      toast: mockToast,
      onConfirmed: () => { throw new Error('Should not refresh on error'); },
    });

    assert.equal(errorState, '');
    assert.equal(orderState.status, 'PENDING_PAYMENT');
    assert.equal(isVnpayModalOpen, false);
    assert.ok(paymentSyncErrorState.length > 0);
    assert.equal(toastWarnings.length, 1);
  });

  it('REV-B2A-03 (Kịch bản 6, 7 & 8): preview does not clear submit checkoutError; Idempotency-Key stays fixed on retry and rotates on quantity/price change & double-submit blocked', async () => {
    let seq = 0;
    const tracker = createCheckoutAttemptTracker(() => `idem-key-${++seq}`);
    const submittingRef = { current: false };
    let checkoutError = '';
    let previewWarnings = ['Giá trước đó'];
    let previewSummary = null;
    let pendingPaymentNotice = null;
    let isVnpayModalOpen = false;

    const sentHeaders = [];
    const sentBodies = [];
    let mode = 'FAIL_VOUCHER';

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/checkout/preview') {
        return makeAxiosResponse(config, 200, {
          data: { summary: { grand_total: 200000 }, warnings: [] },
        });
      }
      if (config.url === '/checkout') {
        sentHeaders.push(config.headers['Idempotency-Key'] || config.headers['idempotency-key']);
        sentBodies.push(JSON.parse(config.data));
        if (mode === 'FAIL_VOUCHER') {
          throw makeAxiosRejection(config, 400, { error: { code: 'CHECKOUT_VOUCHER_INVALID' } });
        }
        if (mode === 'TIMEOUT') {
          throw new AxiosError('timeout exceeded', 'ECONNABORTED', config);
        }
        return makeAxiosResponse(config, 201, {
          data: {
            orders: [{ order_id: 'ord-retry-1', order_number: 'TC-RETRY-1', status: 'PENDING_PAYMENT' }],
            payment_next_action: { type: 'RETRY_LATER' },
          },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    const baseArgs = {
      submittingRef,
      items: [{ id: 'item-1', price: 100000, quantity: 1 }],
      canFetchAccountData: true,
      selectedAddress: { id: 'addr-1' },
      isMockModeFn: isMockMode,
      cartSyncError: null,
      cartId: 'cart-1',
      paymentMethod: 'VNPAY QR',
      total: 100000,
      effectiveShippingFee: 0,
      orderNote: '',
      quoteToken: 'qt-test-token',
      idempotencyTracker: tracker,
      orderApi,
      setCheckoutError: (v) => { checkoutError = v; },
      setPendingPayment: () => {},
      setPendingPaymentNotice: (v) => { pendingPaymentNotice = v; },
      setIsVnpayModalOpen: (v) => { isVnpayModalOpen = v; },
    };

    // Kịch bản 6: Submit lỗi -> preview hoàn tất với warnings: [] không xóa checkoutError
    await executeCheckoutSubmit(baseArgs);
    assert.match(checkoutError, /voucher/i);

    await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: baseArgs.items,
      addressId: 'addr-1',
      voucherIds: [],
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
    });
    assert.equal(previewSummary.grand_total, 200000);
    assert.deepEqual(previewWarnings, []);
    assert.match(checkoutError, /voucher/i);

    // Kịch bản 7: Thay đổi quantity hoặc price -> fingerprint & Idempotency-Key thay đổi; đổi thứ tự item -> cùng fingerprint
    const fpQty1 = buildCheckoutFingerprint({
      cart_id: 'cart-1',
      selected_item_ids: ['item-1', 'item-2'],
      items_digest: [
        { id: 'item-1', quantity: 1, price: 100000 },
        { id: 'item-2', quantity: 1, price: 50000 },
      ],
      address_id: 'addr-1',
      payment_method: 'VNPAY',
      voucher_ids: [],
    });
    const fpReordered = buildCheckoutFingerprint({
      cart_id: 'cart-1',
      selected_item_ids: ['item-2', 'item-1'],
      items_digest: [
        { id: 'item-2', quantity: 1, price: 50000 },
        { id: 'item-1', quantity: 1, price: 100000 },
      ],
      address_id: 'addr-1',
      payment_method: 'VNPAY',
      voucher_ids: [],
    });
    const fpQty2 = buildCheckoutFingerprint({
      cart_id: 'cart-1',
      selected_item_ids: ['item-1', 'item-2'],
      items_digest: [
        { id: 'item-1', quantity: 2, price: 100000 },
        { id: 'item-2', quantity: 1, price: 50000 },
      ],
      address_id: 'addr-1',
      payment_method: 'VNPAY',
      voucher_ids: [],
    });
    const fpPriceChanged = buildCheckoutFingerprint({
      cart_id: 'cart-1',
      selected_item_ids: ['item-1', 'item-2'],
      items_digest: [
        { id: 'item-1', quantity: 1, price: 120000 },
        { id: 'item-2', quantity: 1, price: 50000 },
      ],
      address_id: 'addr-1',
      payment_method: 'VNPAY',
      voucher_ids: [],
    });
    assert.equal(fpQty1, fpReordered);
    assert.notEqual(fpQty1, fpQty2);
    assert.notEqual(fpQty1, fpPriceChanged);

    // Kịch bản 8: Submit timeout -> retry cùng payload giữ nguyên key -> RETRY_LATER không mở QR giả -> đổi qty lấy key mới
    mode = 'TIMEOUT';
    await executeCheckoutSubmit(baseArgs); // sends key #2, timeout preserves key #2
    assert.equal(shouldPreserveIdempotencyKey(new AxiosError('timeout', 'ECONNABORTED')), true);

    mode = 'SUCCESS_RETRY_LATER';
    // Double-submit đồng thời -> chỉ gọi 1 request với cùng key #2
    const [r1, r2] = await Promise.all([
      executeCheckoutSubmit(baseArgs),
      executeCheckoutSubmit(baseArgs),
    ]);
    assert.equal(r1.status, 'RETRY_LATER');
    assert.equal(r2.blocked, 'double_submit');
    assert.equal(isVnpayModalOpen, false);
    assert.equal(pendingPaymentNotice.orderId, 'ord-retry-1');
    assert.equal(submittingRef.current, false);

    // Đổi quantity trong items -> đơn mới nhận key #3, body API không bị thêm trường thừa items_digest
    await executeCheckoutSubmit({
      ...baseArgs,
      items: [{ id: 'item-1', price: 100000, quantity: 3 }],
      total: 300000,
    });

    assert.deepEqual(sentHeaders, ['idem-key-1', 'idem-key-2', 'idem-key-2', 'idem-key-3']);
    assert.equal('items_digest' in sentBodies[3], false);
  });

  it('REV-B2A-04 (Kịch bản 10): Reorder button is disabled when items empty or missing product_id/sku_id', () => {
    assert.equal(hasValidReorderItems([]), false);
    assert.equal(hasValidReorderItems([{ name: 'Thiếu ID' }]), false);
    assert.equal(hasValidReorderItems([{ product_id: 'p1', sku_id: 's1' }]), true);

    const emptyDeliveredHtml = renderWithBuyerProviders(
      React.createElement(OrderCard, {
        order: { order_id: 'ord-no-items', status: 'DELIVERED', items: [] },
      })
    );
    assert.match(emptyDeliveredHtml, /<button[^>]*disabled=""[^>]*>.*Mua lại/);

    const cancelledInvalidHtml = renderWithBuyerProviders(
      React.createElement(OrderCard, {
        order: {
          order_id: 'ord-bad-items',
          status: 'CANCELLED',
          items: [{ title_snapshot: 'Sản phẩm thiếu ID', unit_price_snapshot: 10000, quantity: 1 }],
        },
      })
    );
    assert.match(cancelledInvalidHtml, /<button[^>]*disabled=""[^>]*>.*Mua lại/);
  });

  it('B2-CHK-01: CheckoutPage & DeliveryAddressModal render Auth Gate and neutral states without hardcoded fake address/phone', () => {
    const guestHtml = renderWithBuyerProviders(React.createElement(CheckoutPage), {
      auth: { isAuthenticated: false, user: null },
      cart: { selectedItems: [{ id: 'sku-1', name: 'Sản phẩm A', price: 100000, quantity: 1, image: '', available: true }] },
    });
    assert.match(guestHtml, /Cần đăng nhập để đặt hàng/);
    assert.doesNotMatch(guestHtml, /28 Nguyễn Huệ/);
    assert.doesNotMatch(guestHtml, /0909123456/);

    const cartSyncErrHtml = renderWithBuyerProviders(React.createElement(CheckoutPage), {
      auth: { isAuthenticated: true, user: { id: 'u-1', full_name: 'Buyer' } },
      cart: {
        cartId: null,
        cartSyncError: 'Không thể đồng bộ sản phẩm Mua ngay vào giỏ hàng.',
        selectedItems: [{ id: 'p-s', name: 'Sản phẩm Mua ngay', price: 100000, quantity: 1, image: '', available: true }],
      },
    });
    assert.match(cartSyncErrHtml, /Chưa thể đồng bộ sản phẩm Mua ngay/);
    assert.match(cartSyncErrHtml, /Thử đồng bộ lại/);

    const modalHtml = renderWithBuyerProviders(
      React.createElement(DeliveryAddressModal, {
        isOpen: true,
        onClose: () => {},
        addresses: [{ id: 'addr-1', recipient_name: 'Nguyễn Văn B', line1: '100 Lê Duẩn' }],
        selectedAddress: null,
        onSelectAddress: () => {},
      })
    );
    assert.match(modalHtml, /Chưa có số điện thoại/);
    assert.doesNotMatch(modalHtml, /0909123456/);
  });

  it('REV-2ND-01: Email/Password login and Google login trigger single-flight Cart Sync without duplicate calls', async () => {
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: null,
      product_id: 'prod-auth-1',
      sku_id: 'sku-auth-1',
      quantity: 3,
      name: 'Sản phẩm Mua ngay',
      variant: 'Xanh / L',
      price: 450000,
      idempotencyKey: 'idem-auth-1',
    });

    storage.setItem('taca_access_token', 'jwt-user-a');
    let addItemCalls = 0;
    let getCartCalls = 0;
    let resolveAdd;
    const addGate = new Promise((resolve) => {
      resolveAdd = resolve;
    });

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart/items') {
        addItemCalls += 1;
        await addGate;
        return makeAxiosResponse(config, 201, {
          data: { cart_id: 'cart-u1', item_id: 'srv-item-1', quantity: 3, line_total: 1350000 },
        });
      }
      if (config.url === '/cart') {
        getCartCalls += 1;
        return makeAxiosResponse(config, 200, {
          data: {
            cart_id: 'cart-u1',
            items: [
              {
                item_id: 'srv-item-1',
                product_id: 'prod-auth-1',
                sku_id: 'sku-auth-1',
                title_snapshot: 'Sản phẩm Mua ngay',
                sku_label_snapshot: 'Xanh / L',
                unit_price_snapshot: 450000,
                quantity: 3,
                available: true,
              },
            ],
          },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    let cartIdState = null;
    let itemsState = [];
    let selectedIdsState = [];

    const coordinator = createCartSessionCoordinator({
      cartApi,
      refreshCart: async () => {},
      setCartId: (v) => { cartIdState = v; },
      setItems: (v) => { itemsState = typeof v === 'function' ? v(itemsState) : v; },
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setError: () => {},
      setCartSyncError: () => {},
    });

    // Bắt đầu từ Guest (isAuthenticated: false) -> derive ownerKey === null
    const guestOwner = deriveCartAuthOwnerKey({ isAuthenticated: false, user: null }, false);
    assert.equal(guestOwner, null);
    coordinator.handleAuthTransition(guestOwner);

    // Đăng nhập Email/Password qua AuthProvider (KHÔNG bắn window 'auth:login') -> chuyển sang userFromLogin
    const loginOwner1 = deriveCartAuthOwnerKey(
      { isAuthenticated: true, user: { id: 'u-1', email: 'buyer1@taca.vn' } },
      true
    );
    const p1 = coordinator.handleAuthTransition(loginOwner1);

    // Kích hoạt đồng thời syncCurrentSession + profile refresh cùng user id -> phải dùng chung single-flight promise
    const p2 = coordinator.syncCurrentSession();
    const loginOwner2 = deriveCartAuthOwnerKey(
      { isAuthenticated: true, user: { id: 'u-1', full_name: 'Buyer One' } },
      true
    );
    const p3 = coordinator.handleAuthTransition(loginOwner2);

    assert.equal(p1, p2);
    assert.equal(p3, null);

    resolveAdd();
    const res = await p1;

    assert.equal(res.synced, true);
    assert.equal(addItemCalls, 1);
    assert.equal(getCartCalls, 1);
    assert.equal(cartIdState, 'cart-u1');
    assert.equal(itemsState[0].id, 'srv-item-1');
    assert.equal(itemsState[0].quantity, 3);
    assert.deepEqual(selectedIdsState, ['srv-item-1']);
    assert.equal(getPendingBuyNow(), null);
  });

  it('REV-2ND-02: keeps pendingBuyNow at ADDED_NEEDS_REFRESH when GET /cart fails, skips duplicate POST on retry/reload, and restores server selectedIds', async () => {
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: null,
      product_id: 'prod-7',
      sku_id: 'sku-7',
      quantity: 2,
      name: 'Bàn phím cơ',
      variant: 'Đen / Red Switch',
      price: 1200000,
      idempotencyKey: 'idem-two-phase-7',
    });
    storage.setItem('taca_access_token', 'jwt-user-7');

    let addCalls = 0;
    let getCalls = 0;
    const sentAddKeys = [];
    let postMode = 'NETWORK_TIMEOUT';
    let getMode = 'FAIL_503';

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart/items') {
        addCalls += 1;
        sentAddKeys.push(config.headers['Idempotency-Key'] || config.headers['idempotency-key']);
        if (postMode === 'NETWORK_TIMEOUT') {
          throw new AxiosError('Network Error (lost response after BE committed)', 'ERR_NETWORK', config);
        }
        return makeAxiosResponse(config, 201, {
          data: { cart_id: 'cart-be-77', item_id: 'oi-be-77', quantity: 2, line_total: 2400000 },
        });
      }
      if (config.url === '/cart') {
        getCalls += 1;
        if (getMode === 'FAIL_503') {
          throw makeAxiosRejection(config, 503, { error: { code: 'CART_STORAGE_UNAVAILABLE' } });
        }
        return makeAxiosResponse(config, 200, {
          data: {
            cart_id: 'cart-be-77',
            items: [
              {
                item_id: 'oi-existing',
                product_id: 'prod-old',
                sku_id: 'sku-old',
                title_snapshot: 'Sản phẩm khác',
                unit_price_snapshot: 100000,
                quantity: 1,
                available: true,
              },
              {
                item_id: 'oi-be-77',
                product_id: 'prod-7',
                sku_id: 'sku-7',
                title_snapshot: 'Bàn phím cơ',
                sku_label_snapshot: 'Đen / Red Switch',
                unit_price_snapshot: 1200000,
                quantity: 2,
                available: true,
              },
            ],
          },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    let cartIdState = null;
    let itemsState = [{ id: 'prod-7-sku-7', name: 'Bàn phím cơ', quantity: 2 }];
    let selectedIdsState = ['prod-7-sku-7']; // ID local ban đầu khác ID server 'oi-be-77'
    let syncErrState = null;

    const coord1 = createCartSessionCoordinator({
      cartApi,
      refreshCart: async () => {},
      setCartId: (v) => { cartIdState = v; },
      setItems: (v) => { itemsState = typeof v === 'function' ? v(itemsState) : v; },
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setError: () => {},
      setCartSyncError: (v) => { syncErrState = v; },
    });

    // Lần 1: response POST bị mất -> giữ nguyên trạng thái PENDING_ADD và cùng Idempotency-Key
    const timeoutRes = await coord1.handleAuthTransition('user-7');
    assert.equal(timeoutRes.synced, false);
    assert.equal(getPendingBuyNow()?.status, PENDING_BUY_NOW_STATUS.PENDING_ADD);

    // Lần 2: retry POST thành công (dùng đúng Idempotency-Key cũ để không cộng trùng), nhưng GET /cart bị 503
    postMode = 'OK';
    const getFailRes = await coord1.syncCurrentSession();
    assert.equal(getFailRes.synced, false);
    assert.equal(addCalls, 2);
    assert.deepEqual(sentAddKeys, ['idem-two-phase-7', 'idem-two-phase-7']);
    assert.equal(getCalls, 1);

    // Không được xóa pendingBuyNow khi GET /cart chưa thành công; trạng thái chuyển sang ADDED_NEEDS_REFRESH
    const savedMid = getPendingBuyNow();
    assert.equal(savedMid?.status, PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH);
    assert.equal(savedMid?.syncedItemId, 'oi-be-77');
    assert.equal(savedMid?.syncedCartId, 'cart-be-77');
    assert.ok(syncErrState && syncErrState.length > 0);
    assert.deepEqual(selectedIdsState, ['prod-7-sku-7']);

    // Lần 3: giả lập reload trang (tạo coordinator mới hoàn toàn từ localStorage) khi GET đã phục hồi -> KHÔNG POST thêm lần nữa
    getMode = 'OK';
    let reloadedCartId = null;
    let reloadedItems = [];
    let reloadedSelected = ['prod-7-sku-7']; // Khôi phục selectedIds local ban đầu
    let reloadedSyncErr = syncErrState;

    const coordReloaded = createCartSessionCoordinator({
      cartApi,
      refreshCart: async () => {},
      setCartId: (v) => { reloadedCartId = v; },
      setItems: (v) => { reloadedItems = typeof v === 'function' ? v(reloadedItems) : v; },
      setSelectedIds: (v) => { reloadedSelected = typeof v === 'function' ? v(reloadedSelected) : v; },
      setError: () => {},
      setCartSyncError: (v) => { reloadedSyncErr = v; },
    });

    const recoveredRes = await coordReloaded.handleAuthTransition('user-7');
    assert.equal(recoveredRes.synced, true);
    assert.equal(addCalls, 2, 'Must NOT call POST /cart/items again when status is ADDED_NEEDS_REFRESH');
    assert.equal(getCalls, 2);
    assert.equal(reloadedCartId, 'cart-be-77');
    assert.equal(reloadedItems.length, 2);
    assert.equal(reloadedSelected.includes('oi-be-77'), true);
    assert.equal(getPendingBuyNow(), null);
    assert.equal(reloadedSyncErr, null);
    assert.equal(cartIdState, 'cart-be-77');
  });

  it('REV-2ND-03: session epoch blocks stale POST/GET responses after logout or A->B switch and isolates Checkout Idempotency tracker by user', async () => {
    const createGate = () => {
      let resolveEntered;
      let resolveFinish;
      const entered = new Promise((r) => { resolveEntered = r; });
      const gate = new Promise((r) => { resolveFinish = r; });
      return {
        entered,
        enterAndWait: async () => {
          resolveEntered();
          await gate;
        },
        release: () => resolveFinish(),
      };
    };

    // 1. Logout khi POST đang pending -> response về muộn không được ghi state
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: null,
      product_id: 'prod-iso',
      sku_id: 'sku-iso',
      quantity: 1,
      idempotencyKey: 'idem-iso-1',
    });
    storage.setItem('taca_access_token', 'jwt-A');

    const postAGate = createGate();
    const getAGate = createGate();
    let getACalls = 0;
    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart/items') {
        await postAGate.enterAndWait();
        return makeAxiosResponse(config, 201, {
          data: { cart_id: 'cart-A', item_id: 'item-A', quantity: 1 },
        });
      }
      if (config.url === '/cart') {
        getACalls += 1;
        await getAGate.enterAndWait();
        return makeAxiosResponse(config, 200, {
          data: {
            cart_id: 'cart-A',
            items: [{ item_id: 'item-A', product_id: 'prod-iso', sku_id: 'sku-iso', title_snapshot: 'A item', quantity: 1 }],
          },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    let cartIdState = null;
    let itemsState = [];
    let selectedIdsState = [];

    const coord = createCartSessionCoordinator({
      cartApi,
      refreshCart: async () => {},
      setCartId: (v) => { cartIdState = v; },
      setItems: (v) => { itemsState = typeof v === 'function' ? v(itemsState) : v; },
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setError: () => {},
      setCartSyncError: () => {},
    });

    const postLogoutPromise = coord.handleAuthTransition('user-A');
    await postAGate.entered;
    // User A logout khi POST đang chờ
    coord.handleAuthTransition(null);
    assert.equal(getPendingBuyNow(), null);
    postAGate.release();
    const afterLogoutPost = await postLogoutPromise;
    assert.equal(afterLogoutPost.stale, true);
    assert.equal(getACalls, 0);
    assert.equal(cartIdState, null);
    assert.deepEqual(itemsState, []);
    assert.deepEqual(selectedIdsState, []);
    assert.equal(getPendingBuyNow(), null);

    // 2. Logout sau khi POST xong và GET đang pending -> GET về muộn không được ghi đè state
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH,
      ownerKey: 'user-A',
      product_id: 'prod-iso',
      sku_id: 'sku-iso',
      quantity: 1,
      syncedCartId: 'cart-A',
      syncedItemId: 'item-A',
      idempotencyKey: 'idem-iso-2',
    });
    const getLogoutPromise = coord.handleAuthTransition('user-A');
    await getAGate.entered;
    coord.handleAuthLogoutEvent();
    getAGate.release();
    const afterLogoutGet = await getLogoutPromise;
    assert.equal(afterLogoutGet.stale, true);
    assert.equal(cartIdState, null);
    assert.deepEqual(itemsState, []);
    assert.deepEqual(selectedIdsState, []);

    // 3. Chuyển từ user A sang user B khi request của A chưa hoàn tất -> response A về sau B không được ghi đè B
    const slowRefreshAGate = createGate();
    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart') {
        const token = config.headers?.Authorization;
        if (token === 'Bearer jwt-A') {
          await slowRefreshAGate.enterAndWait();
          return makeAxiosResponse(config, 200, {
            data: { cart_id: 'cart-A-stale', items: [{ item_id: 'stale-A', product_id: 'pA', sku_id: 'sA', title_snapshot: 'A' }] },
          });
        }
        return makeAxiosResponse(config, 200, {
          data: { cart_id: 'cart-B', items: [{ item_id: 'item-B', product_id: 'pB', sku_id: 'sB', title_snapshot: 'B' }] },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    const coordSwitch = createCartSessionCoordinator({
      cartApi,
      refreshCart: async (reqEpoch, reqOwner) => {
        const res = await cartApi.getCart();
        if (!coordSwitch.isSessionActive(reqEpoch, reqOwner)) return;
        cartIdState = res.data.cart_id;
        itemsState = res.data.items;
        selectedIdsState = res.data.items.map((i) => i.id);
      },
      setCartId: (v) => { cartIdState = v; },
      setItems: (v) => { itemsState = typeof v === 'function' ? v(itemsState) : v; },
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setError: () => {},
      setCartSyncError: () => {},
    });

    const pA = coordSwitch.handleAuthTransition('user-A');
    await slowRefreshAGate.entered;
    storage.setItem('taca_access_token', 'jwt-B');
    const pB = coordSwitch.handleAuthTransition('user-B');
    await pB;
    assert.equal(cartIdState, 'cart-B');
    assert.equal(itemsState[0].id, 'item-B');

    // Response A trả về sau khi B đã xong -> B vẫn giữ nguyên
    slowRefreshAGate.release();
    await pA;
    assert.equal(cartIdState, 'cart-B');
    assert.equal(itemsState[0].id, 'item-B');
    assert.deepEqual(selectedIdsState, ['item-B']);

    // 4. Checkout Idempotency tracker tách biệt theo user/session và không chứa thông tin nhạy cảm
    let seq = 0;
    const checkoutTracker = createCheckoutAttemptTracker(() => `idem-checkout-${++seq}`);
    const samePayload = {
      cart_id: 'mock-cart',
      selected_item_ids: ['i-1'],
      items_digest: [{ id: 'i-1', quantity: 1, price: 100000 }],
      address_id: 'addr-mock',
      payment_method: 'COD',
      voucher_ids: [],
    };
    const keyUserA1 = checkoutTracker.getKeyForPayload({ ...samePayload, session_id: 'user-A' });
    const keyUserA2 = checkoutTracker.getKeyForPayload({ ...samePayload, session_id: 'user-A' });
    assert.equal(keyUserA1, keyUserA2);
    assert.doesNotMatch(keyUserA1, /jwt-|Bearer|@/i);

    const keyUserB = checkoutTracker.getKeyForPayload({ ...samePayload, session_id: 'user-B' });
    assert.notEqual(keyUserB, keyUserA1);

    checkoutTracker.syncSession(null);
    assert.equal(checkoutTracker.getCurrentState().key, null);

    // 5. deriveCartAuthOwnerKey distinguishes authenticated users, token-only standalone fallback, and guest
    assert.equal(deriveCartAuthOwnerKey({ isAuthenticated: true, user: { id: 'u1' } }, true), 'u1');
    assert.equal(deriveCartAuthOwnerKey({ isAuthenticated: false, user: null }, true), null);
    assert.equal(deriveCartAuthOwnerKey(null, true), '__token__');
    assert.equal(deriveCartAuthOwnerKey(null, false), null);
  });

  it('REV-2ND-04: loadOrderDetailData aborts stale requests on rapid order ID change without updating state', async () => {
    let resolveOrd1Entered;
    let resolveOrd1Finish;
    const ord1Entered = new Promise((r) => { resolveOrd1Entered = r; });
    const ord1Gate = new Promise((r) => { resolveOrd1Finish = r; });

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/orders/ord-1') {
        resolveOrd1Entered();
        await ord1Gate;
        return makeAxiosResponse(config, 200, {
          data: { order_id: 'ord-1', status: 'DELIVERED', items: [] },
        });
      }
      if (config.url === '/orders/ord-1/shipment') {
        throw makeAxiosRejection(config, 500, { message: 'Shipment 1 error' });
      }
      if (config.url === '/orders/ord-2') {
        return makeAxiosResponse(config, 200, {
          data: { order_id: 'ord-2', status: 'CONFIRMED', items: [] },
        });
      }
      if (config.url === '/orders/ord-2/shipment') {
        throw makeAxiosRejection(config, 404, { error: { code: 'SHIPMENT_NOT_FOUND' } });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    const ord1Calls = [];
    const controller1 = new AbortController();
    const p1 = loadOrderDetailData({
      id: 'ord-1',
      signal: controller1.signal,
      orderApi,
      shipmentApi,
      setLoading: (v) => ord1Calls.push(['loading', v]),
      setError: (v) => ord1Calls.push(['error', v]),
      setShipmentError: (v) => ord1Calls.push(['shipmentError', v]),
      setPaymentSyncError: (v) => ord1Calls.push(['paymentSyncError', v]),
      setOrder: (v) => ord1Calls.push(['order', v?.id]),
      setShipment: (v) => ord1Calls.push(['shipment', v]),
    });

    await ord1Entered;
    // Người dùng chuyển nhanh sang ord-2 -> hủy controller1 khi request ord-1 đang in-flight
    controller1.abort();

    let ord2State = null;
    let ord2Error = 'stale';
    const controller2 = new AbortController();
    await loadOrderDetailData({
      id: 'ord-2',
      signal: controller2.signal,
      orderApi,
      shipmentApi,
      setLoading: () => {},
      setError: (v) => { ord2Error = v; },
      setShipmentError: () => {},
      setPaymentSyncError: () => {},
      setOrder: (v) => { ord2State = v; },
      setShipment: () => {},
    });

    assert.equal(ord2State.id, 'ord-2');
    assert.equal(ord2Error, '');

    // Request ord-1 hoàn tất muộn sau khi đã abort -> tuyệt đối không cập nhật order/shipment/error/loading
    const countBeforeResolve = ord1Calls.length;
    resolveOrd1Finish();
    const r1 = await p1;
    assert.equal(r1.canceled, true);
    assert.equal(ord1Calls.length, countBeforeResolve);
    assert.deepEqual(ord1Calls, [
      ['loading', true],
      ['error', ''],
      ['shipmentError', ''],
      ['paymentSyncError', ''],
    ]);
  });

  it('REV-R2-02: executeCheckoutSubmit isolates deferred A vs B attempts regardless of resolution order', async () => {
    const createGate = () => {
      let resolveEntered;
      let resolveFinish;
      const entered = new Promise((r) => { resolveEntered = r; });
      const gate = new Promise((r) => { resolveFinish = r; });
      return {
        entered,
        enterAndWait: async () => {
          resolveEntered();
          await gate;
        },
        release: () => resolveFinish(),
      };
    };

    const runOrderScenario = async (resolveABeforeB) => {
      const gateA = createGate();
      const gateB = createGate();
      const sentByCart = [];
      let shouldAError = false;

      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/checkout') {
          const body = JSON.parse(config.data);
          const idemKey = config.headers['Idempotency-Key'] || config.headers['idempotency-key'];
          sentByCart.push({ cartId: body.cart_id, idemKey });
          if (body.cart_id === 'cart-A') {
            await gateA.enterAndWait();
            if (shouldAError) {
              throw makeAxiosRejection(config, 500, { error: { code: 'ORDER_INTERNAL_ERROR' } });
            }
            return makeAxiosResponse(config, 201, {
              data: {
                orders: [{ order_id: 'ord-A', order_number: 'TC-A', status: 'PENDING_PAYMENT' }],
                payment_next_action: { type: 'VNPAY_QR', payment_id: 'pay-A' },
              },
            });
          }
          if (body.cart_id === 'cart-B') {
            await gateB.enterAndWait();
            return makeAxiosResponse(config, 201, {
              data: {
                orders: [{ order_id: 'ord-B', order_number: 'TC-B', status: 'PENDING_PAYMENT' }],
                payment_next_action: { type: 'VNPAY_QR', payment_id: 'pay-B' },
              },
            });
          }
        }
        throw new Error(`Unexpected URL ${config.url}`);
      };

      let keySeq = 0;
      const tracker = createCheckoutAttemptTracker(() => `idem-r2-${++keySeq}`);
      const sessionController = createCheckoutSessionController();
      const submittingRef = { current: false };

      let isSubmitting = false;
      let pendingPayment = null;
      let pendingPaymentNotice = null;
      let isVnpayModalOpen = false;
      let checkoutError = '';
      const navigations = [];

      const uiCallbacks = {
        idempotencyTracker: tracker,
        submittingRef,
        setIsSubmitting: (v) => { isSubmitting = v; },
        setPendingPayment: (v) => { pendingPayment = v; },
        setPendingPaymentNotice: (v) => { pendingPaymentNotice = v; },
        setIsVnpayModalOpen: (v) => { isVnpayModalOpen = v; },
        setCheckoutError: (v) => { checkoutError = v; },
      };

      sessionController.syncSession('user-A', uiCallbacks);
      const promiseA = executeCheckoutSubmit({
        submittingRef,
        items: [{ id: 'i-a', price: 100000, quantity: 1 }],
        canFetchAccountData: true,
        sessionId: 'user-A',
        sessionController,
        selectedAddress: { id: 'addr-A' },
        isMockModeFn: () => false,
        cartSyncError: null,
        cartId: 'cart-A',
        paymentMethod: 'VNPAY QR',
        total: 100000,
        effectiveShippingFee: 0,
        orderNote: '',
        quoteToken: 'qt-test-a',
        idempotencyTracker: tracker,
        orderApi,
        navigate: (p) => navigations.push(p),
        setIsSubmitting: uiCallbacks.setIsSubmitting,
        setCheckoutError: uiCallbacks.setCheckoutError,
        setPendingPayment: uiCallbacks.setPendingPayment,
        setPendingPaymentNotice: uiCallbacks.setPendingPaymentNotice,
        setIsVnpayModalOpen: uiCallbacks.setIsVnpayModalOpen,
      });

      await gateA.entered;
      assert.equal(submittingRef.current, true);
      assert.equal(isSubmitting, true);

      // Session đổi sang User B trong lúc request A chưa trả về
      sessionController.syncSession('user-B', uiCallbacks);
      assert.equal(submittingRef.current, false);
      assert.equal(isSubmitting, false);
      assert.equal(pendingPayment, null);
      assert.equal(isVnpayModalOpen, false);

      // User B bắt đầu attempt mới
      const promiseB = executeCheckoutSubmit({
        submittingRef,
        items: [{ id: 'i-b', price: 250000, quantity: 1 }],
        canFetchAccountData: true,
        sessionId: 'user-B',
        sessionController,
        selectedAddress: { id: 'addr-B' },
        isMockModeFn: () => false,
        cartSyncError: null,
        cartId: 'cart-B',
        paymentMethod: 'VNPAY QR',
        total: 250000,
        effectiveShippingFee: 0,
        orderNote: '',
        quoteToken: 'qt-test-b',
        idempotencyTracker: tracker,
        orderApi,
        navigate: (p) => navigations.push(p),
        setIsSubmitting: uiCallbacks.setIsSubmitting,
        setCheckoutError: uiCallbacks.setCheckoutError,
        setPendingPayment: uiCallbacks.setPendingPayment,
        setPendingPaymentNotice: uiCallbacks.setPendingPaymentNotice,
        setIsVnpayModalOpen: uiCallbacks.setIsVnpayModalOpen,
      });

      await gateB.entered;
      assert.equal(submittingRef.current, true);
      assert.equal(isSubmitting, true);

      if (resolveABeforeB) {
        shouldAError = false;
        gateA.release();
        const resA = await promiseA;
        assert.equal(resA.stale, true);
        // Response A hoàn tất TRƯỚC B: tuyệt đối không mở QR của A, không navigate, và KHÔNG giải phóng submittingRef/isSubmitting của B
        assert.equal(submittingRef.current, true);
        assert.equal(isSubmitting, true);
        assert.equal(isVnpayModalOpen, false);
        assert.equal(pendingPayment, null);
        assert.equal(checkoutError, '');
        assert.deepEqual(navigations, []);

        gateB.release();
        const resB = await promiseB;
        assert.equal(resB.status, 'VNPAY_QR');
        assert.equal(resB.orderId, 'ord-B');
        assert.equal(pendingPayment?.paymentId, 'pay-B');
        assert.equal(isVnpayModalOpen, true);
        assert.equal(submittingRef.current, false);
        assert.equal(isSubmitting, false);
      } else {
        // Response B xong TRƯỚC A
        gateB.release();
        const resB = await promiseB;
        assert.equal(resB.status, 'VNPAY_QR');
        assert.equal(pendingPayment?.paymentId, 'pay-B');
        assert.equal(isVnpayModalOpen, true);

        // Response A lỗi hoặc trả về SAU B: không xóa QR/payment của B và không ghi lỗi A lên màn hình B
        shouldAError = true;
        gateA.release();
        const resA = await promiseA;
        assert.equal(resA.stale, true);
        assert.equal(pendingPayment?.paymentId, 'pay-B');
        assert.equal(isVnpayModalOpen, true);
        assert.equal(checkoutError, '');
        assert.equal(pendingPaymentNotice, null);
        assert.deepEqual(navigations, []);
      }

      assert.equal(sentByCart.length, 2);
      assert.notEqual(sentByCart[0].idemKey, sentByCart[1].idemKey);
    };

    await runOrderScenario(true);
    await runOrderScenario(false);
  });

  it('REV-R2-01: keeps ADDED_NEEDS_REFRESH when GET /cart is empty or lacks target item, supports ID/fallback match, and never retries POST', async () => {
    storage.setItem('taca_access_token', 'jwt-r2-01');
    let addCalls = 0;
    let getCalls = 0;
    let getScenario = 'EMPTY';

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart/items') {
        addCalls += 1;
        return makeAxiosResponse(config, 201, {
          data: { cart_id: 'cart-r2', item_id: 'oi-target', quantity: 1, line_total: 500000 },
        });
      }
      if (config.url === '/cart') {
        getCalls += 1;
        if (getScenario === 'EMPTY') {
          return makeAxiosResponse(config, 200, { data: { cart_id: 'cart-r2', items: [] } });
        }
        if (getScenario === 'MISSING_TARGET') {
          return makeAxiosResponse(config, 200, {
            data: {
              cart_id: 'cart-r2',
              items: [
                { item_id: 'oi-other', product_id: 'p-other', sku_id: 's-other', title_snapshot: 'Món khác', quantity: 1, unit_price_snapshot: 100000, available: true },
              ],
            },
          });
        }
        if (getScenario === 'MATCH_BY_ID') {
          return makeAxiosResponse(config, 200, {
            data: {
              cart_id: 'cart-r2',
              items: [
                { item_id: 'oi-other', product_id: 'p-other', sku_id: 's-other', title_snapshot: 'Món khác', quantity: 1, unit_price_snapshot: 100000, available: true },
                { item_id: 'oi-target', product_id: 'prod-r2', sku_id: 'sku-r2', title_snapshot: 'Món Mua Ngay', quantity: 1, unit_price_snapshot: 500000, available: true },
              ],
            },
          });
        }
        if (getScenario === 'FALLBACK_PRODUCT_SKU') {
          return makeAxiosResponse(config, 200, {
            data: {
              cart_id: 'cart-r2',
              items: [
                { item_id: 'oi-reassigned', product_id: 'prod-r2', sku_id: 'sku-r2', title_snapshot: 'Món Mua Ngay', quantity: 1, unit_price_snapshot: 500000, available: true },
              ],
            },
          });
        }
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    let selectedIdsState = [];
    let syncErrState = null;

    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: 'user-r2',
      product_id: 'prod-r2',
      sku_id: 'sku-r2',
      quantity: 1,
      idempotencyKey: 'idem-r2-01',
    });

    // 1. GET trả 200 nhưng items rỗng -> KHÔNG clear pending, KHÔNG trả synced:true
    const emptyRes = await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user-r2',
      setCartId: () => {},
      setItems: () => {},
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setCartSyncError: (v) => { syncErrState = v; },
    });
    assert.equal(emptyRes.synced, false);
    assert.equal(emptyRes.itemMissingInCart, true);
    assert.equal(getPendingBuyNow()?.status, PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH);
    assert.ok(syncErrState);
    assert.deepEqual(selectedIdsState, []);
    assert.equal(addCalls, 1);

    // 2. GET trả 200 nhưng chỉ có item khác (không có target) -> KHÔNG clear pending, KHÔNG chọn nhầm oi-other
    getScenario = 'MISSING_TARGET';
    const missingRes = await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user-r2',
      setCartId: () => {},
      setItems: () => {},
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setCartSyncError: (v) => { syncErrState = v; },
    });
    assert.equal(missingRes.synced, false);
    assert.equal(missingRes.itemMissingInCart, true);
    assert.equal(getPendingBuyNow()?.status, PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH);
    assert.deepEqual(selectedIdsState, []);
    assert.equal(addCalls, 1, 'Retry GET must NOT trigger second POST /cart/items');

    // 3. Retry khi item xuất hiện với ID khớp -> khôi phục oi-target & xóa pending
    getScenario = 'MATCH_BY_ID';
    const matchRes = await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user-r2',
      setCartId: () => {},
      setItems: () => {},
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setCartSyncError: (v) => { syncErrState = v; },
    });
    assert.equal(matchRes.synced, true);
    assert.equal(matchRes.itemId, 'oi-target');
    assert.equal(selectedIdsState.includes('oi-target'), true);
    assert.equal(getPendingBuyNow(), null);
    assert.equal(syncErrState, null);
    assert.equal(addCalls, 1);
    assert.equal(getCalls, 3);

    // 4. Fallback theo cặp (product_id, sku_id) khi ID server khác syncedItemId -> dùng item_id mới của server
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH,
      ownerKey: 'user-r2',
      syncedCartId: 'cart-r2',
      syncedItemId: 'oi-stale-id',
      product_id: 'prod-r2',
      sku_id: 'sku-r2',
      quantity: 1,
      idempotencyKey: 'idem-r2-02',
    });
    selectedIdsState = [];
    getScenario = 'FALLBACK_PRODUCT_SKU';
    const fallbackRes = await syncPendingBuyNowOnLogin({
      cartApi,
      ownerKey: 'user-r2',
      setCartId: () => {},
      setItems: () => {},
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setCartSyncError: (v) => { syncErrState = v; },
    });
    assert.equal(fallbackRes.synced, true);
    assert.equal(fallbackRes.itemId, 'oi-reassigned');
    assert.deepEqual(selectedIdsState, ['oi-reassigned']);
    assert.equal(getPendingBuyNow(), null);
    assert.equal(addCalls, 1);
  });

  it('REV-R2-03: switching User A -> User B clears addresses/payment state immediately during loading and blocks late A address/preview responses', async () => {
    let resolveAddrAEntered;
    let resolveAddrAFinish;
    const addrAEntered = new Promise((r) => { resolveAddrAEntered = r; });
    const addrAGate = new Promise((r) => { resolveAddrAFinish = r; });

    let resolvePrevAEntered;
    let resolvePrevAFinish;
    const prevAEntered = new Promise((r) => { resolvePrevAEntered = r; });
    const prevAGate = new Promise((r) => { resolvePrevAFinish = r; });

    storage.setItem('taca_access_token', 'jwt-A');
    apiClient.defaults.adapter = async (config) => {
      const token = config.headers?.Authorization;
      if (config.url === '/users/me/addresses') {
        if (token === 'Bearer jwt-A') {
          resolveAddrAEntered();
          await addrAGate;
          return makeAxiosResponse(config, 200, {
            data: [{ id: 'addr-A', recipient: 'User A', line1: 'Street A', is_default: true }],
          });
        }
        return makeAxiosResponse(config, 200, {
          data: [{ id: 'addr-B', recipient: 'User B', line1: 'Street B', is_default: true }],
        });
      }
      if (config.url === '/checkout/preview') {
        if (token === 'Bearer jwt-A') {
          resolvePrevAEntered();
          await prevAGate;
          return makeAxiosResponse(config, 200, {
            data: { summary: { grand_total: 999999 }, warnings: ['Warning A'] },
          });
        }
        return makeAxiosResponse(config, 200, {
          data: { summary: { grand_total: 222000 }, warnings: [] },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    const controller = createCheckoutSessionController();
    let addresses = [{ id: 'addr-A', recipient: 'User A' }];
    let selectedAddress = { id: 'addr-A', recipient: 'User A' };
    let addressesLoading = false;
    let pendingPayment = { paymentId: 'pay-A', orderId: 'ord-A' };
    let pendingPaymentNotice = { orderId: 'ord-A', message: 'Notice A' };
    let isVnpayModalOpen = true;
    let checkoutError = 'Old error A';
    let previewSummary = { grand_total: 999999 };
    let previewWarnings = ['Old warn A'];

    const uiCallbacks = {
      canFetchAccountData: true,
      setAddresses: (v) => { addresses = typeof v === 'function' ? v(addresses) : v; },
      setSelectedAddress: (v) => { selectedAddress = typeof v === 'function' ? v(selectedAddress) : v; },
      setAddressesError: () => {},
      setAddressesLoading: (v) => { addressesLoading = v; },
      setPendingPayment: (v) => { pendingPayment = v; },
      setPendingPaymentNotice: (v) => { pendingPaymentNotice = v; },
      setIsVnpayModalOpen: (v) => { isVnpayModalOpen = v; },
      setCheckoutError: (v) => { checkoutError = v; },
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
    };

    controller.syncSession('user-A', uiCallbacks);
    const addrReqA = controller.beginAddressRequest();
    const prevReqA = controller.beginPreviewRequest();

    const pAddrA = loadAddressesData({
      canFetchAccountData: true,
      addressApi,
      signal: addrReqA.signal,
      isSessionActive: addrReqA.isValid,
      ...uiCallbacks,
    });
    const pPrevA = executeCheckoutPreview({
      orderApi,
      cartId: 'cart-A',
      items: [{ id: 'item-A' }],
      addressId: 'addr-A',
      voucherIds: [],
      signal: prevReqA.signal,
      formatCheckoutWarnings,
      setPreviewSummary: uiCallbacks.setPreviewSummary,
      setPreviewWarnings: uiCallbacks.setPreviewWarnings,
      isSessionActive: prevReqA.isValid,
    });

    await Promise.all([addrAEntered, prevAEntered]);

    // Chuyển từ A sang B (SYNC_FROM_STORAGE): ngay khi chưa load xong B, toàn bộ state A đã bị xóa sạch
    storage.setItem('taca_access_token', 'jwt-B');
    controller.syncSession('user-B', uiCallbacks);
    assert.deepEqual(addresses, []);
    assert.equal(selectedAddress, null);
    assert.equal(addressesLoading, true);
    assert.equal(pendingPayment, null);
    assert.equal(pendingPaymentNotice, null);
    assert.equal(isVnpayModalOpen, false);
    assert.equal(checkoutError, '');
    assert.equal(previewSummary, null);
    assert.deepEqual(previewWarnings, []);

    const addrReqB = controller.beginAddressRequest();
    const prevReqB = controller.beginPreviewRequest();
    await loadAddressesData({
      canFetchAccountData: true,
      addressApi,
      signal: addrReqB.signal,
      isSessionActive: addrReqB.isValid,
      ...uiCallbacks,
    });
    await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-B',
      items: [{ id: 'item-B' }],
      addressId: 'addr-B',
      voucherIds: [],
      signal: prevReqB.signal,
      formatCheckoutWarnings,
      setPreviewSummary: uiCallbacks.setPreviewSummary,
      setPreviewWarnings: uiCallbacks.setPreviewWarnings,
      isSessionActive: prevReqB.isValid,
    });

    assert.equal(selectedAddress.id, 'addr-B');
    assert.equal(previewSummary.grand_total, 222000);

    // Response địa chỉ & preview của A về muộn -> tuyệt đối không ghi đè B
    resolveAddrAFinish();
    resolvePrevAFinish();
    const [resAddrA, resPrevA] = await Promise.all([pAddrA, pPrevA]);
    assert.equal(resAddrA.canceled, true);
    assert.equal(resPrevA.canceled, true);
    assert.equal(addresses.length, 1);
    assert.equal(selectedAddress.id, 'addr-B');
    assert.equal(previewSummary.grand_total, 222000);
    assert.deepEqual(previewWarnings, []);
  });

  it('REV-R2-04: email -> user.id canonical upgrade preserves pendingBuyNow without duplicate sync, while distinct accounts still isolate', async () => {
    storage.setItem('taca_access_token', 'jwt-upgrade');
    let addCalls = 0;
    let resolveAdd;
    const addGate = new Promise((r) => { resolveAdd = r; });

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart/items') {
        addCalls += 1;
        await addGate;
        return makeAxiosResponse(config, 201, {
          data: { cart_id: 'cart-up', item_id: 'oi-up', quantity: 1, line_total: 100000 },
        });
      }
      if (config.url === '/cart') {
        return makeAxiosResponse(config, 200, {
          data: {
            cart_id: 'cart-up',
            items: [{ item_id: 'oi-up', product_id: 'p-up', sku_id: 's-up', title_snapshot: 'UP', unit_price_snapshot: 100000, quantity: 1, available: true }],
          },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: null,
      product_id: 'p-up',
      sku_id: 's-up',
      quantity: 1,
      idempotencyKey: 'idem-upgrade-1',
    });

    let selectedIdsState = [];
    const coord = createCartSessionCoordinator({
      cartApi,
      refreshCart: async () => {},
      setCartId: () => {},
      setItems: () => {},
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setError: () => {},
      setCartSyncError: () => {},
    });

    // 1. Login trả user có email nhưng thiếu ID
    const emailIdentity = deriveCartAuthIdentity(
      { isAuthenticated: true, user: { email: 'BuyerX@Taca.vn' } },
      true
    );
    assert.equal(emailIdentity.ownerKey, 'email:buyerx@taca.vn');
    assert.equal(emailIdentity.isUserId, false);

    const pEmailSync = coord.handleAuthTransition(emailIdentity.ownerKey, {
      email: emailIdentity.email,
      isUserId: emailIdentity.isUserId,
    });

    // 2. getProfile trả cùng email + canonical user.id -> KHÔNG coi là đổi user, KHÔNG xóa pending, KHÔNG POST lần 2
    const fullIdentity = deriveCartAuthIdentity(
      { isAuthenticated: true, user: { id: 'uuid-x', email: 'buyerx@taca.vn' } },
      true
    );
    assert.equal(fullIdentity.ownerKey, 'uuid-x');
    assert.equal(fullIdentity.isUserId, true);

    const pUpgraded = coord.handleAuthTransition(fullIdentity.ownerKey, {
      email: fullIdentity.email,
      isUserId: fullIdentity.isUserId,
    });
    assert.equal(pUpgraded, pEmailSync);
    assert.ok(getPendingBuyNow(), 'Upgrading email -> user.id must NOT clear pendingBuyNow');
    assert.equal(getPendingBuyNow()?.ownerKey, 'uuid-x');

    resolveAdd();
    const syncRes = await pEmailSync;
    assert.equal(syncRes.synced, true);
    assert.equal(addCalls, 1);
    assert.deepEqual(selectedIdsState, ['oi-up']);
    assert.equal(getPendingBuyNow(), null);

    // 3. Nếu đổi sang user có canonical user.id KHÁC (kể cả khi giữ lại pending mới) -> vẫn bị coi là chuyển tài khoản và xóa pending cũ
    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: 'uuid-x',
      product_id: 'p-leak',
      sku_id: 's-leak',
      quantity: 1,
      idempotencyKey: 'idem-leak',
    });
    const otherIdentity = deriveCartAuthIdentity(
      { isAuthenticated: true, user: { id: 'uuid-y', email: 'buyerx@taca.vn' } },
      true
    );
    const pOther = coord.handleAuthTransition(otherIdentity.ownerKey, {
      email: otherIdentity.email,
      isUserId: otherIdentity.isUserId,
    });
    assert.equal(getPendingBuyNow(), null, 'Distinct user ID must clear previous pendingBuyNow');
    await pOther;
  });

  it('REV-R2-05: startOrderDetailFetch cancels prior auto and manual fetches via activeDetailControllerRef', async () => {
    let ord1AutoCalls = 0;
    let resolveAuto1Entered;
    let resolveAuto1Finish;
    const auto1Entered = new Promise((r) => { resolveAuto1Entered = r; });
    const auto1Gate = new Promise((r) => { resolveAuto1Finish = r; });

    let resolveManual1Entered;
    let resolveManual1Finish;
    const manual1Entered = new Promise((r) => { resolveManual1Entered = r; });
    const manual1Gate = new Promise((r) => { resolveManual1Finish = r; });

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/orders/ord-1') {
        ord1AutoCalls += 1;
        if (ord1AutoCalls === 1) {
          resolveAuto1Entered();
          await auto1Gate;
        } else {
          resolveManual1Entered();
          await manual1Gate;
        }
        return makeAxiosResponse(config, 200, {
          data: { order_id: 'ord-1', status: 'DELIVERED', items: [] },
        });
      }
      if (config.url === '/orders/ord-1/shipment') {
        throw makeAxiosRejection(config, 500, { message: 'Shipment 1 late error' });
      }
      if (config.url === '/orders/ord-2') {
        return makeAxiosResponse(config, 200, {
          data: { order_id: 'ord-2', status: 'CONFIRMED', items: [] },
        });
      }
      if (config.url === '/orders/ord-2/shipment') {
        throw makeAxiosRejection(config, 404, { error: { code: 'SHIPMENT_NOT_FOUND' } });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    const controllerRef = { current: null };
    let currentOrder = null;
    let currentError = '';
    let currentShipmentError = '';
    let currentLoading = false;

    const setters = {
      controllerRef,
      orderApi,
      shipmentApi,
      setLoading: (v) => { currentLoading = v; },
      setError: (v) => { currentError = v; },
      setShipmentError: (v) => { currentShipmentError = v; },
      setPaymentSyncError: () => {},
      setOrder: (v) => { currentOrder = v; },
      setShipment: () => {},
    };

    // 1. Auto fetch ord-1
    const pAuto1 = startOrderDetailFetch({ ...setters, id: 'ord-1' });
    const firstCtrl = controllerRef.current;
    await auto1Entered;
    assert.equal(currentLoading, true);

    // 2. Manual retry ord-1 -> phải abort controller đầu tiên
    const pManual1 = startOrderDetailFetch({ ...setters, id: 'ord-1' });
    assert.equal(firstCtrl.signal.aborted, true);
    const secondCtrl = controllerRef.current;
    await manual1Entered;

    // 3. Chuyển sang ord-2 -> phải abort manual retry của ord-1
    const pOrd2 = startOrderDetailFetch({ ...setters, id: 'ord-2' });
    assert.equal(secondCtrl.signal.aborted, true);
    const rOrd2 = await pOrd2;
    assert.equal(rOrd2.ok, true);
    assert.equal(currentOrder?.id, 'ord-2');
    assert.equal(currentLoading, false);
    assert.equal(currentError, '');
    assert.equal(currentShipmentError, '');

    // 4. Resolve cả 2 request cũ của ord-1 sau cùng -> chỉ dữ liệu ord-2 được giữ lại
    resolveAuto1Finish();
    resolveManual1Finish();
    const [rAuto1, rManual1] = await Promise.all([pAuto1, pManual1]);
    assert.equal(rAuto1.canceled, true);
    assert.equal(rManual1.canceled, true);
    assert.equal(currentOrder?.id, 'ord-2');
    assert.equal(currentLoading, false);
    assert.equal(currentError, '');
    assert.equal(currentShipmentError, '');
  });

  it('REV-R2-04 (deferred race): promoting email -> user.id mid-POST preserves promoted ownerKey on GET failure and never retries POST, while logout/switch still invalidates', async () => {
    const createGate = () => {
      let resolveEntered;
      let resolveFinish;
      const entered = new Promise((r) => { resolveEntered = r; });
      const gate = new Promise((r) => { resolveFinish = r; });
      return {
        entered,
        enterAndWait: async () => {
          resolveEntered();
          await gate;
        },
        release: () => resolveFinish(),
      };
    };

    storage.setItem('taca_access_token', 'jwt-race-1');
    let addCalls = 0;
    let getCalls = 0;
    let getShouldFail = true;
    const postGate = createGate();

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart/items') {
        addCalls += 1;
        await postGate.enterAndWait();
        return makeAxiosResponse(config, 201, {
          data: { cart_id: 'cart-race', item_id: 'oi-race', quantity: 1, line_total: 300000 },
        });
      }
      if (config.url === '/cart') {
        getCalls += 1;
        if (getShouldFail) {
          throw makeAxiosRejection(config, 503, { error: { code: 'CART_STORAGE_UNAVAILABLE' } });
        }
        return makeAxiosResponse(config, 200, {
          data: {
            cart_id: 'cart-race',
            items: [
              { item_id: 'oi-race', product_id: 'p-race', sku_id: 's-race', title_snapshot: 'Race Item', unit_price_snapshot: 300000, quantity: 1, available: true },
            ],
          },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    savePendingBuyNow({
      status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
      ownerKey: null,
      product_id: 'p-race',
      sku_id: 's-race',
      quantity: 1,
      idempotencyKey: 'idem-race-promo-1',
    });

    let selectedIdsState = [];
    let syncErrState = null;
    const coord = createCartSessionCoordinator({
      cartApi,
      refreshCart: async () => {},
      setCartId: () => {},
      setItems: () => {},
      setSelectedIds: (v) => { selectedIdsState = typeof v === 'function' ? v(selectedIdsState) : v; },
      setError: () => {},
      setCartSyncError: (v) => { syncErrState = v; },
    });

    // 1. Login trả user chỉ có email -> bắt đầu POST /cart/items
    const emailIdentity = deriveCartAuthIdentity({ isAuthenticated: true, user: { email: 'RaceUser@Taca.vn' } }, true);
    const pSync = coord.handleAuthTransition(emailIdentity.ownerKey, {
      email: emailIdentity.email,
      isUserId: emailIdentity.isUserId,
    });
    await postGate.entered;

    // 2. getProfile về khi POST đang pending -> promotePendingOwner cập nhật ownerKey trong storage sang uuid-race
    const fullIdentity = deriveCartAuthIdentity({ isAuthenticated: true, user: { id: 'uuid-race', email: 'raceuser@taca.vn' } }, true);
    const pPromo = coord.handleAuthTransition(fullIdentity.ownerKey, {
      email: fullIdentity.email,
      isUserId: fullIdentity.isUserId,
    });
    assert.equal(pPromo, pSync);
    assert.equal(getPendingBuyNow()?.ownerKey, 'uuid-race');

    // 3. POST hoàn tất, GET /cart thất bại 503 -> storage PHẢI giữ ownerKey = 'uuid-race' và status = ADDED_NEEDS_REFRESH
    postGate.release();
    const failRes = await pSync;
    assert.equal(failRes.synced, false);
    assert.equal(addCalls, 1);
    assert.equal(getCalls, 1);
    assert.ok(syncErrState);
    const storedAfterFail = getPendingBuyNow();
    assert.equal(storedAfterFail?.status, PENDING_BUY_NOW_STATUS.ADDED_NEEDS_REFRESH);
    assert.equal(storedAfterFail?.ownerKey, 'uuid-race', 'Must NOT overwrite promoted ownerKey with closure email key');

    // 4. Retry khi GET đã phục hồi -> KHÔNG xóa pending nhầm, KHÔNG POST lại lần 2
    getShouldFail = false;
    const retryRes = await coord.syncCurrentSession();
    assert.equal(retryRes.synced, true);
    assert.equal(addCalls, 1, 'Retry after ADDED_NEEDS_REFRESH must NOT send duplicate POST /cart/items');
    assert.equal(getCalls, 2);
    assert.deepEqual(selectedIdsState, ['oi-race']);
    assert.equal(getPendingBuyNow(), null);

    // 5. Logout hoặc chuyển sang user khác trong lúc POST đang pending -> response muộn vẫn bị hủy (stale: true)
    const runLateInvalidation = async (transitionTo) => {
      const latePostGate = createGate();
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/cart/items') {
          await latePostGate.enterAndWait();
          return makeAxiosResponse(config, 201, { data: { cart_id: 'cart-stale', item_id: 'oi-stale', quantity: 1 } });
        }
        if (config.url === '/cart') {
          return makeAxiosResponse(config, 200, { data: { cart_id: 'cart-other', items: [] } });
        }
        throw new Error(`Unexpected URL ${config.url}`);
      };

      const coordLate = createCartSessionCoordinator({
        cartApi,
        refreshCart: async () => {},
        setCartId: () => {},
        setItems: () => {},
        setSelectedIds: () => {},
        setError: () => {},
        setCartSyncError: () => {},
      });
      // Bắt đầu từ trạng thái Guest
      coordLate.handleAuthTransition(null);
      savePendingBuyNow({
        status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
        ownerKey: null,
        product_id: 'p-late',
        sku_id: 's-late',
        quantity: 1,
        idempotencyKey: `idem-late-${transitionTo || 'logout'}`,
      });

      const pEmailLate = coordLate.handleAuthTransition('email:old@taca.vn', { email: 'old@taca.vn', isUserId: false });
      await latePostGate.entered;

      let pNext = null;
      try {
        if (transitionTo === null) {
          coordLate.handleAuthTransition(null);
        } else {
          storage.setItem('taca_access_token', 'jwt-other');
          pNext = coordLate.handleAuthTransition(transitionTo, { email: 'other@taca.vn', isUserId: true });
        }
        assert.equal(getPendingBuyNow(), null);
      } finally {
        latePostGate.release();
      }

      const lateRes = await pEmailLate;
      if (pNext) await pNext;
      assert.equal(lateRes.stale, true);
      assert.equal(getPendingBuyNow(), null);
    };

    await runLateInvalidation(null);
    await runLateInvalidation('uuid-other');
  });

  it('REV-R2-03 (vouchers & note): resetting vouchers and orderNote across A -> B -> logout -> B -> A without affecting same-session edits', async () => {
    const controller = createCheckoutSessionController();
    let selectedShopVoucher = null;
    let selectedTacaVoucher = null;
    let selectedFreeshipVoucher = null;
    let orderNote = '';
    let previewSummary = null;
    let previewWarnings = [];

    const callbacks = {
      canFetchAccountData: true,
      setSelectedShopVoucher: (v) => { selectedShopVoucher = v; },
      setSelectedTacaVoucher: (v) => { selectedTacaVoucher = v; },
      setSelectedFreeshipVoucher: (v) => { selectedFreeshipVoucher = v; },
      setOrderNote: (v) => { orderNote = v; },
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
    };

    // Phiên A chọn voucher & nhập ghi chú
    controller.syncSession('user-A', callbacks);
    selectedShopVoucher = { id: 'shop-v-A', code: 'SHOPA' };
    selectedTacaVoucher = { id: 'taca-v-A', code: 'TACAA' };
    selectedFreeshipVoucher = { id: 'ship-v-A', code: 'FREESHIPA' };
    orderNote = 'Giao giờ hành chính cho A';

    // Re-sync cùng phiên A không được làm mất voucher hoặc ghi chú đang nhập
    const sameSessionResult = controller.syncSession('user-A', callbacks);
    assert.equal(sameSessionResult.changed, false);
    assert.equal(selectedShopVoucher.code, 'SHOPA');
    assert.equal(orderNote, 'Giao giờ hành chính cho A');

    // Treo preview cũ của A rồi đổi sang B (A -> B)
    let resolvePrevAEntered;
    let resolvePrevAFinish;
    const prevAEntered = new Promise((r) => { resolvePrevAEntered = r; });
    const prevAGate = new Promise((r) => { resolvePrevAFinish = r; });
    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/checkout/preview') {
        resolvePrevAEntered();
        await prevAGate;
        return makeAxiosResponse(config, 200, {
          data: { summary: { grand_total: 888000 }, warnings: ['Old A warning'] },
        });
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    const prevReqA = controller.beginPreviewRequest();
    const pPrevA = executeCheckoutPreview({
      orderApi,
      cartId: 'cart-A',
      items: [{ id: 'item-A' }],
      addressId: 'addr-A',
      voucherIds: ['shop-v-A'],
      signal: prevReqA.signal,
      formatCheckoutWarnings,
      setPreviewSummary: callbacks.setPreviewSummary,
      setPreviewWarnings: callbacks.setPreviewWarnings,
      isSessionActive: prevReqA.isValid,
    });
    await prevAEntered;

    // A -> B: reset toàn bộ voucher + ghi chú của A
    controller.syncSession('user-B', callbacks);
    assert.equal(selectedShopVoucher, null);
    assert.equal(selectedTacaVoucher, null);
    assert.equal(selectedFreeshipVoucher, null);
    assert.equal(orderNote, '');

    // Response preview cũ của A về muộn sau khi đã sang B -> không khôi phục state cũ
    resolvePrevAFinish();
    const resPrevA = await pPrevA;
    assert.equal(resPrevA.canceled, true);
    assert.equal(previewSummary, null);
    assert.deepEqual(previewWarnings, []);
    assert.equal(selectedShopVoucher, null);
    assert.equal(orderNote, '');

    // B đặt voucher & ghi chú -> logout -> B -> A đều phải reset sạch
    selectedShopVoucher = { id: 'shop-v-B', code: 'SHOPB' };
    orderNote = 'Ghi chú của B';
    controller.syncSession(null, { ...callbacks, canFetchAccountData: false });
    assert.equal(selectedShopVoucher, null);
    assert.equal(orderNote, '');

    controller.syncSession('user-B', callbacks);
    selectedFreeshipVoucher = { id: 'ship-v-B', code: 'SHIPB' };
    orderNote = 'Ghi chú lần 2 của B';
    controller.syncSession('user-A', callbacks);
    assert.equal(selectedShopVoucher, null);
    assert.equal(selectedTacaVoucher, null);
    assert.equal(selectedFreeshipVoucher, null);
    assert.equal(orderNote, '');
  });
});
