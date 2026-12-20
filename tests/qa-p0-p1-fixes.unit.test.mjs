import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { createApiClient } = await import('../shared/utils/create-api-client.js');
const { orderApi } = await import('../apps/buyer/src/features/account/services/order.api.js');
const { voucherApi, normalizeVoucher } = await import(
  '../apps/buyer/src/features/account/services/voucher.api.js'
);
const { getOrderTimelineSteps, getPaymentStatusInfo } = await import(
  '../apps/buyer/src/features/account/utils/orderStatus.js'
);
const { normalizeOrderItem } = await import(
  '../apps/buyer/src/features/account/utils/orderAdapter.js'
);
const { cartApi } = await import(
  '../apps/buyer/src/features/cart/services/cart.api.js'
);
const { sellerFinanceApi } = await import(
  '../apps/seller/src/features/finance/services/seller-finance.api.js'
);
const { formatCurrencyVnd, formatPriceVnd } = await import('../mobile/src/lib/format.js');
const { formatCheckoutWarning } = await import(
  '../mobile/src/features/orders/services/order-mapper.js'
);

const makeBlobLike = (obj) => {
  const raw = JSON.stringify(obj);
  return typeof Blob !== 'undefined'
    ? new Blob([raw], { type: 'application/json' })
    : { type: 'application/json', size: raw.length, text: async () => raw };
};

const makeAxiosResponse = (config, status, data, headers = {}) => ({
  status,
  statusText: String(status),
  headers,
  config,
  data,
});

const makeAxiosRejection = (config, status, data) =>
  new AxiosError(
    `Request failed with status code ${status}`,
    'ERR_BAD_REQUEST',
    config,
    {},
    makeAxiosResponse(config, status, data)
  );

describe('QA P0 & P1 Regression Suite', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    storage.setItem('taca_access_token', 'live-token-1');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('P0-O1: createApiClient parses JSON error from Blob (409 ORDER_INVOICE_NOT_READY & 401 refresh)', async () => {
    let calls = 0;
    const blobErr409 = makeAxiosRejection(
      { url: '/orders/ord-1/invoice/pdf', responseType: 'blob' },
      409,
      makeBlobLike({ error: { code: 'ORDER_INVOICE_NOT_READY', message: 'Not ready' } })
    );

    const client = createApiClient({
      getAccessToken: () => 'tok-1',
      getRefreshToken: () => 'ref-1',
      axiosLib: {
        create: () => {
          const instance = async (cfg) => {
            calls += 1;
            if (calls === 1) {
              return makeAxiosResponse(cfg, 200, new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
            }
            return null;
          };
          instance.interceptors = {
            request: { use: () => {} },
            response: {
              use: (_ok, errFn) => {
                instance._onErr = errFn;
              },
            },
          };
          return instance;
        },
        isCancel: () => false,
        post: async () => ({ data: { tokens: { access_token: 'tok-2', refresh_token: 'ref-2' } } }),
      },
    });

    await assert.rejects(
      () => client._onErr(blobErr409),
      (err) => err?.normalizedError?.code === 'ORDER_INVOICE_NOT_READY' && err?.response?.status === 409
    );

    const blobErr401 = makeAxiosRejection(
      { url: '/orders/ord-1/invoice/pdf', responseType: 'blob', headers: { Authorization: 'Bearer tok-1' } },
      401,
      makeBlobLike({ error: { code: 'AUTH_TOKEN_EXPIRED', message: 'Expired' } })
    );
    const retried = await client._onErr(blobErr401);
    assert.equal(calls, 1);
    assert.ok(retried);
  });

  it('P0-C1: live POST /checkout omits disallowed note and ignores raw voucher_codes fallback', async () => {
    let sentBody = null;
    apiClient.defaults.adapter = async (config) => {
      sentBody = JSON.parse(config.data);
      return makeAxiosResponse(config, 201, {
        data: { orders: [{ order_id: 'ord-1' }], payment_next_action: { type: 'NONE' } },
      });
    };

    await orderApi.createOrder(
      {
        cart_id: 'cart-123',
        selected_item_ids: ['item-1'],
        address_id: 'addr-1',
        payment_method: 'COD',
        voucher_ids: ['vch-1'],
        voucher_codes: ['CODE_ONLY'],
        note: 'Do not send me',
      },
      { idempotencyKey: 'idem-1' }
    );

    assert.equal(Object.hasOwn(sentBody, 'note'), false);
    assert.deepEqual(sentBody.voucher_ids, ['vch-1']);

    await orderApi.createOrder(
      {
        cart_id: 'cart-123',
        selected_item_ids: ['item-1'],
        address_id: 'addr-1',
        payment_method: 'COD',
        voucher_ids: [],
        voucher_codes: ['CODE_ONLY'],
      },
      { idempotencyKey: 'idem-2' }
    );
    assert.deepEqual(sentBody.voucher_ids, []);
  });

  it('P0-C3: voucherApi normalizes BE items envelope, maps ACTIVE->AVAILABLE, and avoids cart-default', async () => {
    const requests = [];
    apiClient.defaults.adapter = async (config) => {
      requests.push({ url: config.url, params: config.params });
      if (config.url === '/vouchers') {
        return makeAxiosResponse(config, 200, {
          data: {
            items: [
              {
                voucher_id: 'vch-shop-1',
                code: 'FREESHIP_SHOP_NAME',
                scope: 'SHOP',
                shop_id: 'shop-1',
                discount_type: 'PERCENT',
                value: 15,
                max_discount: 50000,
                min_order: 200000,
                eligible: true,
              },
            ],
          },
          meta: { total: 1, page: 1, size: 20 },
        });
      }
      return makeAxiosResponse(config, 200, {
        data: {
          valid: true,
          voucher_id: 'vch-2',
          code: 'TACA100',
          scope: 'PLATFORM',
          discount_type: 'FIXED',
          value: 100000,
        },
      });
    };

    const listRes = await voucherApi.getVouchers({ status: 'ACTIVE', cart_id: 'cart-99', item_ids: ['i1', 'i2'] });
    assert.equal(requests[0].params.status, 'AVAILABLE');
    assert.equal(requests[0].params.item_ids, 'i1,i2');
    assert.equal(listRes.data.data[0].scope, 'SHOP');
    assert.equal(listRes.data.data[0].min_order_value, 200000);
    assert.equal(listRes.data.data[0].id, 'vch-shop-1');

    const normalized = normalizeVoucher({ voucher_id: 'v1', scope: 'FREESHIP', discount_type: 'FREESHIP', value: 30000 });
    assert.equal(normalized.scope, 'FREESHIP');

    const missingCartRes = await voucherApi.validateVoucher('taca100', '');
    assert.equal(requests.length, 1);
    assert.equal(missingCartRes.data.valid, false);
    assert.equal(missingCartRes.data.reason, 'CART_REQUIRED');

    const valRes = await voucherApi.validateVoucher('taca100', 'cart-99');
    assert.equal(requests[1].url, '/vouchers/validate');
    assert.equal(requests[1].params.cart_id, 'cart-99');
    assert.equal(valRes.data.valid, true);
  });

  it('P0-P4: sellerFinanceApi.getPayouts 404 in live mode returns empty [] with no fabricated bank info', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 404, { error: { code: 'NOT_FOUND', message: 'Not Found' } });
    };

    const res = await sellerFinanceApi.getPayouts({ page: 1, size: 20 });
    assert.deepEqual(res.data, []);
    assert.equal(res.meta.total, 0);
  });

  it('P0-O2 & P1-P1: formatCurrencyVnd(0) displays 0đ and PARTIALLY_REFUNDED maps cleanly', () => {
    assert.equal(formatCurrencyVnd(0), '0đ');
    assert.equal(formatCurrencyVnd(-50), '0đ');
    assert.equal(formatCurrencyVnd(35000), '35.000đ');
    assert.equal(formatPriceVnd(0), 'Liên hệ');
    assert.equal(getPaymentStatusInfo('PARTIALLY_REFUNDED').label, 'Hoàn tiền một phần');
  });

  it('P1-C3 & P1-C8 & P1-O7: Mobile source guards enforce live cartId, error propagation, and Badge variants', () => {
    const mobileOrderApiSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/src/features/orders/services/order.api.js'),
      'utf8'
    );
    assert.match(mobileOrderApiSrc, /if \(!isMockMode\(\) && !cartId\)/);
    assert.doesNotMatch(mobileOrderApiSrc, /catch \{\s*\/\/ Voucher BE/);

    const badgeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/src/components/ui/Badge.jsx'),
      'utf8'
    );
    assert.match(badgeSrc, /info:\s*'bg-sky-50 text-sky-700'/);
    assert.match(badgeSrc, /danger:\s*'bg-rose-50 text-taca-sale'/);
  });

  it('P2: timeline maps SHIPPING/COMPLETED aliases, orderAdapter skips raw.id fallback, and live createOrder skips localStorage', async () => {
    const steps = getOrderTimelineSteps({
      status: 'DELIVERED',
      createdAt: '2026-09-01T08:00:00Z',
      timeline: [
        { status: 'CONFIRMED', occurred_at: '2026-09-01T09:00:00Z' },
        { status: 'SHIPPING', occurred_at: '2026-09-02T10:00:00Z' },
        { status: 'COMPLETED', occurred_at: '2026-09-03T11:00:00Z' },
      ],
    });
    assert.ok(steps[2].time && steps[2].isPassed);
    assert.ok(steps[3].time && steps[3].isPassed);

    const lineOnlyItem = normalizeOrderItem({ id: 'line-item-999', name: 'Áo' });
    assert.equal(lineOnlyItem.id, 'line-item-999');
    assert.equal(lineOnlyItem.product_id, '');
    assert.equal(lineOnlyItem.sku_id, '');

    storage.setItem('taca_mock_mode', 'false');
    storage.removeItem('taca_buyer_orders_v1');
    const prevAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) =>
      makeAxiosResponse(config, 201, {
        data: { orders: [{ order_id: 'live-ord-1', status: 'CONFIRMED' }] },
      });
    try {
      await orderApi.createOrder(
        { cart_id: 'c1', address_id: 'a1', payment_method: 'COD', selected_item_ids: ['i1'] },
        { idempotencyKey: 'idem-live-1' }
      );
      assert.equal(storage.getItem('taca_buyer_orders_v1'), null);
    } finally {
      apiClient.defaults.adapter = prevAdapter;
    }
  });

  it('P2: mobile STOCK_LOW supports available_qty/stock, cartApi forwards signal, and Web/Mobile UI guards hold', async () => {
    assert.match(
      formatCheckoutWarning({ code: 'STOCK_LOW', available_qty: 3, requested: 5 }),
      /còn 3 sản phẩm \(bạn chọn 5\)/
    );
    assert.match(
      formatCheckoutWarning({ code: 'STOCK_LOW', stock: 2 }),
      /còn 2 sản phẩm/
    );

    storage.setItem('taca_mock_mode', 'false');
    storage.setItem('taca_access_token', 'tok-cart-signal');
    const controller = new AbortController();
    const seenSignals = [];
    const prevAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) => {
      seenSignals.push(Boolean(config.signal));
      return makeAxiosResponse(config, 200, { data: { cart_id: 'c1', item_id: 'i1', quantity: 2 } });
    };
    try {
      await cartApi.addItem(
        { product_id: 'p1', sku_id: 's1', quantity: 2 },
        { idempotencyKey: 'k1', signal: controller.signal }
      );
      await cartApi.updateItemQuantity('i1', 3, { signal: controller.signal });
      await cartApi.removeItem('i1', { signal: controller.signal });
      assert.deepEqual(seenSignals, [true, true, true]);
    } finally {
      apiClient.defaults.adapter = prevAdapter;
    }

    const orderCardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/account/components/OrderCard.jsx'),
      'utf8'
    );
    assert.doesNotMatch(orderCardSrc, /vận đơn →/);
    assert.match(orderCardSrc, /<ArrowRight\b/);

    const addrModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/checkout/components/DeliveryAddressModal.jsx'),
      'utf8'
    );
    assert.match(addrModalSrc, /role="radio"/);
    assert.match(addrModalSrc, /disabled=\{addresses\.length === 0 \|\| !selectedAddress\}/);

    const taxModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/admin/src/features/finance/components/EditTaxRuleModal.jsx'),
      'utf8'
    );
    assert.match(taxModalSrc, /role="dialog"/);
    assert.match(taxModalSrc, /aria-modal="true"/);
    assert.match(taxModalSrc, /e\.key === 'Escape'/);

    const sellerOrdersSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/seller/src/features/orders/pages/OrdersPage.jsx'),
      'utf8'
    );
    assert.match(sellerOrdersSrc, /toast\.warning\(/);

    const mobileDetailSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/app/account/order/[id].jsx'),
      'utf8'
    );
    assert.match(mobileDetailSrc, /order\.items\.length === 0/);

    const checkoutPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/checkout/pages/CheckoutPage.jsx'),
      'utf8'
    );
    assert.match(checkoutPageSrc, /const previewVoucherKey\s*=/);
    assert.match(checkoutPageSrc, /\[previewVoucherKey\]/);
    assert.doesNotMatch(checkoutPageSrc, /\[shopVoucherIds,\s*tacaVoucherId/);

    const mobileOrderApiSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/src/features/orders/services/order.api.js'),
      'utf8'
    );
    assert.match(mobileOrderApiSrc, /shippedStatuses\.has\(orderStatus\)/);
  });
});
