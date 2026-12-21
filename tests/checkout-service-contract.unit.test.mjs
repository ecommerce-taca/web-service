import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { lookupBusinessError } = await import('../shared/utils/error-registry.js');
const { default: apiClient } = await import('../shared/utils/api-client.js');

const {
  buildSellerVoucherQueryParams,
  normalizeSellerVoucherItem,
  normalizeSellerVoucherPayload,
  createSellerVoucher,
} = await import('../apps/seller/src/features/vouchers/services/seller-voucher.api.js');

const {
  buildAdminVoucherQueryParams,
  buildAdminVoucherLivePayload,
  adminVoucherApi,
} = await import('../apps/admin/src/services/admin-voucher.api.js');

const { canManageAdminVouchers } = await import('../apps/admin/src/services/admin-auth.api.js');

const {
  buildCheckoutPreviewBody,
  buildCheckoutSubmitBody,
  formatCheckoutSubmitError,
  formatCheckoutWarning: formatMobileCheckoutWarning,
  resolveCheckoutNextRoute,
} = await import('../mobile/src/features/orders/services/order-mapper.js');

const { voucherApi } = await import('../apps/buyer/src/features/account/services/voucher.api.js');

const {
  isCodDisabledByPreview,
  isPreviewQuoteExpired,
  executeCheckoutSubmit,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutSubmission.js');

const { createCheckoutAttemptTracker } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutIdempotency.js'
);

describe('Checkout Service BE Contract Alignment', () => {
  let originalGet;

  beforeEach(() => {
    storage.clear();
    originalGet = apiClient.get;
  });

  afterEach(() => {
    apiClient.get = originalGet;
    storage.clear();
  });

  it('registers all 6 real checkout-service error codes in error-registry', () => {
    const expectedCodes = [
      'CHECKOUT_COD_UNAVAILABLE',
      'CHECKOUT_SHOP_WAREHOUSE_MISSING',
      'CHECKOUT_GROUP_NOT_FOUND',
      'CHECKOUT_VOUCHER_CODE_EXISTS',
      'CHECKOUT_VOUCHER_CODE_LOCKED',
      'CHECKOUT_FAILED',
    ];
    for (const code of expectedCodes) {
      const entry = lookupBusinessError(code);
      assert.ok(entry, `Missing error code ${code}`);
      assert.ok(typeof entry.message === 'string' && entry.message.length > 10);
    }
  });

  it('sanitizes Seller GET /seller/vouchers query params and keeps title <= 128 chars', () => {
    const query = buildSellerVoucherQueryParams({
      status: 'all',
      search: 'SALE50',
      discountType: 'FIXED',
      sort: 'newest',
      page: 2,
      size: 20,
    });
    assert.deepEqual(query, { code: 'SALE50', page: 2, size: 20 });

    const activeQuery = buildSellerVoucherQueryParams({ status: 'active', page: 1, size: 10 });
    assert.equal(activeQuery.status, 'ACTIVE');

    const longTitle = 'A'.repeat(160);
    const payload = normalizeSellerVoucherPayload(
      {
        code: 'shop10',
        name: longTitle,
        discountType: 'PERCENT',
        discountValue: 10,
        minOrder: 100000,
        usageLimit: 50,
        start_date: '2026-08-01',
        end_date: '2026-08-31',
      },
      false
    );
    assert.equal(payload.code, 'SHOP10');
    assert.equal(payload.title.length, 128);
  });

  it('keeps title <= 128 chars in Admin voucher payload and strips ALL query params', () => {
    const query = buildAdminVoucherQueryParams({
      status: 'ALL',
      scope: 'ALL',
      code: 'TACA',
      page: 1,
      size: 20,
    });
    assert.deepEqual(query, { code: 'TACA', page: 1, size: 20 });

    const dto = buildAdminVoucherLivePayload(
      {
        code: 'taca100',
        title: 'B'.repeat(150),
        scope: 'PLATFORM',
        discount_type: 'FIXED',
        value: 100000,
        min_order: 500000,
        usage_limit: 100,
        starts_at: '2026-08-01T00:00:00Z',
        expires_at: '2026-12-31T23:59:59Z',
      },
      false
    );
    assert.equal(dto.code, 'TACA100');
    assert.equal(dto.title.length, 128);
  });

  it('guards Buyer GET /vouchers against product_id, item_ids without cart_id, and falls back on 503', async () => {
    const calls = [];
    apiClient.get = async (url, config) => {
      calls.push({ url, params: { ...(config?.params || {}) } });
      if (!config?.params?.scope) {
        const err = new Error('Service Unavailable');
        err.response = {
          status: 503,
          data: { error: { code: 'CHECKOUT_DEPENDENCY_UNAVAILABLE' } },
        };
        throw err;
      }
      if (config.params.scope === 'PLATFORM') {
        return {
          data: [
            { voucher_id: 'v-plat-1', code: 'PLAT10', scope: 'PLATFORM', discount_type: 'FIXED', value: 10000 },
          ],
        };
      }
      return {
        data: [
          { voucher_id: 'v-shop-1', code: 'SHOP20', scope: 'SHOP', discount_type: 'FIXED', value: 20000 },
        ],
      };
    };

    const res = await voucherApi.getVouchers({
      product_id: 'prd-123',
      item_ids: ['item-1', 'item-2'],
      page: 1,
      size: 20,
    });

    assert.equal(calls.length, 3);
    assert.equal(calls[0].params.product_id, undefined);
    assert.equal(calls[0].params.item_ids, undefined);
    const scopes = calls.slice(1).map((c) => c.params.scope).sort();
    assert.deepEqual(scopes, ['PLATFORM', 'SHOP']);
    assert.equal(res.data.data.length, 2);
  });

  it('guards Buyer GET /vouchers/validate when cart_id is missing in Live mode', async () => {
    let called = false;
    apiClient.get = async () => {
      called = true;
      return { data: {} };
    };

    const result = await voucherApi.validateVoucher('TACA100', { cartId: '' });
    assert.equal(called, false);
    assert.equal(result.data.valid, false);
    assert.equal(result.data.reason, 'CART_REQUIRED');
  });

  it('detects cod_enabled === false and quote expiration, and blocks invalid Live submits', async () => {
    assert.equal(
      isCodDisabledByPreview({ shops: [{ shop_id: 's1', cod_enabled: true }, { shop_id: 's2', cod_enabled: false }] }),
      true
    );
    assert.equal(
      isCodDisabledByPreview({ shops: [{ shop_id: 's1', cod_enabled: true }] }),
      false
    );
    assert.equal(isPreviewQuoteExpired('2020-01-01T00:00:00Z', Date.parse('2026-01-01T00:00:00Z')), true);
    assert.equal(isPreviewQuoteExpired('2099-01-01T00:00:00Z', Date.parse('2026-01-01T00:00:00Z')), false);

    const baseArgs = {
      submittingRef: { current: false },
      items: [{ item_id: 'i1', price: 100000, quantity: 1 }],
      canFetchAccountData: true,
      sessionId: 'user-1',
      selectedAddress: { id: 'addr-1' },
      isMockModeFn: () => false,
      cartId: 'cart-1',
      paymentMethod: 'COD',
      total: 100000,
      effectiveShippingFee: 0,
      orderNote: '',
      idempotencyTracker: createCheckoutAttemptTracker(),
      orderApi: { createOrder: async () => ({ data: {} }) },
      setCheckoutError: () => {},
    };

    const codBlocked = await executeCheckoutSubmit({
      ...baseArgs,
      codDisabled: true,
      quoteToken: 'qt-valid',
    });
    assert.equal(codBlocked.blocked, 'cod_unavailable');

    const missingQuote = await executeCheckoutSubmit({
      ...baseArgs,
      paymentMethod: 'VNPAY QR',
      quoteToken: null,
    });
    assert.equal(missingQuote.blocked, 'missing_quote_token');

    const expiredQuote = await executeCheckoutSubmit({
      ...baseArgs,
      paymentMethod: 'VNPAY QR',
      quoteToken: 'qt-valid',
      quoteExpiresAt: '2020-01-01T00:00:00Z',
    });
    assert.equal(expiredQuote.blocked, 'quote_expired');
  });

  it('P0-01: rotates checkout Idempotency-Key when quote_token changes', () => {
    let counter = 0;
    const tracker = createCheckoutAttemptTracker(() => `key-${++counter}`);
    const basePayload = {
      session_id: 'buyer-1',
      cart_id: 'cart-1',
      selected_item_ids: ['i1'],
      address_id: 'addr-1',
      payment_method: 'COD',
      voucher_ids: [],
      quote_token: 'qt-v1',
    };
    const key1 = tracker.getKeyForPayload(basePayload);
    const keyRetrySameToken = tracker.getKeyForPayload({ ...basePayload });
    const keyNewToken = tracker.getKeyForPayload({ ...basePayload, quote_token: 'qt-v2' });

    assert.equal(key1, 'key-1');
    assert.equal(keyRetrySameToken, 'key-1');
    assert.equal(keyNewToken, 'key-2');
  });

  it('P0-02 & P1-01: normalizes Live Seller voucher DTO and preserves decimal percent', () => {
    const fixedItem = normalizeSellerVoucherItem({
      voucher_id: 'v-1',
      code: 'SHOP50K',
      title: 'Giảm 50K',
      discount_type: 'FIXED',
      value: 50000,
      min_order: 200000,
      usage_limit: 100,
      used_count: 12,
      status: 'ACTIVE',
      starts_at: '2026-08-01T00:00:00Z',
      expires_at: '2026-08-31T23:59:59Z',
    });
    assert.equal(fixedItem.type, 'Giảm số tiền');
    assert.match(fixedItem.discount, /50\.000/);
    assert.match(fixedItem.condition, /200\.000/);
    assert.equal(fixedItem.used, 12);
    assert.equal(fixedItem.total, 100);
    assert.ok(fixedItem.time_range.includes('–'));
    assert.equal(fixedItem.status, 'Đang chạy');
    assert.equal(fixedItem.status_type, 'active');

    const percentItem = normalizeSellerVoucherItem({
      voucher_id: 'v-2',
      code: 'PCT10',
      discount_type: 'PERCENT',
      value: 10,
      max_discount_amount: 100000,
      min_order: 0,
      usage_limit: 50,
      used_count: 50,
      status: 'EXPIRED',
    });
    assert.equal(percentItem.type, 'Phần trăm');
    assert.match(percentItem.discount, /10%.*100\.000/);
    assert.equal(percentItem.condition, 'Không giới hạn');
    assert.equal(percentItem.status, 'Đã kết thúc');
    assert.equal(percentItem.status_type, 'expired');

    const decimalPayload = normalizeSellerVoucherPayload(
      {
        code: 'pct105',
        discount_type: 'PERCENT',
        discountValue: '10,5%',
        minOrder: '100.000 ₫',
        usageLimit: 20,
        start_date: '2026-08-01',
        end_date: '2026-08-31',
      },
      true
    );
    assert.equal(decimalPayload.value, 10.5);
    assert.equal(decimalPayload.min_order, 100000);
  });

  it('P1-02: preserves Idempotency-Key on 5xx retry for Seller and Admin voucher mutations', async () => {
    const originalPost = apiClient.post;
    const seenSellerKeys = [];
    const seenAdminKeys = [];
    try {
      let sellerAttempts = 0;
      apiClient.post = async (url, _body, config) => {
        if (url === '/seller/vouchers') {
          seenSellerKeys.push(config?.headers?.['Idempotency-Key']);
          sellerAttempts += 1;
          if (sellerAttempts === 1) {
            const err = new Error('Server error');
            err.response = { status: 503 };
            throw err;
          }
          return { data: { voucher_id: 'sv-1' } };
        }
        seenAdminKeys.push(config?.headers?.['Idempotency-Key']);
        if (seenAdminKeys.length === 1) {
          const err = new Error('Network error');
          throw err;
        }
        return { data: { voucher_id: 'av-1' } };
      };

      const sellerInput = {
        code: 'RETRYSHOP',
        discount_type: 'FIXED',
        value: 20000,
        min_order: 100000,
        usage_limit: 10,
        start_date: '2026-08-01',
        end_date: '2026-08-31',
      };
      await assert.rejects(() => createSellerVoucher(sellerInput));
      await createSellerVoucher(sellerInput);
      assert.ok(seenSellerKeys[0]);
      assert.equal(seenSellerKeys[0], seenSellerKeys[1]);

      const adminInput = {
        code: 'RETRYADMIN',
        scope: 'PLATFORM',
        discount_type: 'FIXED',
        value: 30000,
        min_order: 200000,
        usage_limit: 50,
        starts_at: '2026-08-01T00:00:00Z',
        expires_at: '2026-08-31T23:59:59Z',
      };
      await assert.rejects(() => adminVoucherApi.createAdminVoucher(adminInput, 'mfa-ok'));
      await adminVoucherApi.createAdminVoucher(adminInput, 'mfa-ok');
      assert.ok(seenAdminKeys[0]);
      assert.equal(seenAdminKeys[0], seenAdminKeys[1]);
    } finally {
      apiClient.post = originalPost;
    }
  });

  it('P1-03: canManageAdminVouchers enforces VOUCHER_MANAGE when permissions are present', () => {
    assert.equal(
      canManageAdminVouchers({ roles: ['FINANCE_OPS'], permissions: ['KYC_REVIEW'] }),
      false
    );
    assert.equal(
      canManageAdminVouchers({ roles: ['FINANCE_OPS'], permissions: ['VOUCHER_MANAGE'] }),
      true
    );
    assert.equal(canManageAdminVouchers({ roles: ['SUPER_ADMIN'] }), true);
    assert.equal(canManageAdminVouchers({ roles: ['SUPPORT_VIEWER'] }), false);
  });

  it('P1-04 & P1-11: Mobile checkout next route preserves expiresAt on RETRY_LATER and formats warnings with product name', () => {
    const nextRoute = resolveCheckoutNextRoute(
      {
        checkout_group_id: 'grp-99',
        orders: [{ id: 'ord-99', orderNumber: 'TC-99' }],
        payment_next_action: { type: 'RETRY_LATER', payment_id: null },
        reservation_expires_at: '2026-12-31T10:15:00Z',
      },
      'VNPAY',
      500000
    );
    assert.equal(nextRoute.pathname, '/payment/result');
    assert.equal(nextRoute.params.reason, 'RETRY_LATER');
    assert.equal(nextRoute.params.expiresAt, '2026-12-31T10:15:00Z');

    const itemsById = {
      'item-1': { name: 'Tai nghe Sony WH-1000XM5' },
    };
    const priceMsg = formatMobileCheckoutWarning(
      { code: 'PRICE_CHANGED', item_id: 'item-1', old_price: 7000000, new_price: 7500000 },
      { itemsById }
    );
    assert.match(priceMsg, /Tai nghe Sony WH-1000XM5/);
    assert.match(priceMsg, /7\.000\.000đ/);

    const stockMsg = formatMobileCheckoutWarning(
      { code: 'STOCK_LOW', item_id: 'item-1', available_qty: 2 },
      { itemsById }
    );
    assert.match(stockMsg, /Tai nghe Sony WH-1000XM5/);
    assert.match(stockMsg, /2 sản phẩm/);
  });

  it('P1-NEW-01 & P2-NEW-01: Mobile 409 errors preserve registry messages and deduplicate/cap selected_item_ids <= 100', () => {
    const codErr = {
      response: {
        status: 409,
        data: { error: { code: 'CHECKOUT_COD_UNAVAILABLE' } },
      },
    };
    const codMsg = formatCheckoutSubmitError(codErr);
    assert.match(codMsg, /COD/i);
    assert.match(codMsg, /VNPAY/i);

    const whErr = {
      response: {
        status: 409,
        data: { error: { code: 'CHECKOUT_SHOP_WAREHOUSE_MISSING' } },
      },
    };
    assert.match(formatCheckoutSubmitError(whErr), /kho/i);

    const dedupPreview = buildCheckoutPreviewBody({
      cartId: 'cart-1',
      selectedItemIds: ['item-1', 'item-1', 'item-2'],
      addressId: 'addr-1',
    });
    assert.deepEqual(dedupPreview.selected_item_ids, ['item-1', 'item-2']);

    const tooManyIds = Array.from({ length: 101 }, (_, idx) => `item-${idx + 1}`);
    assert.throws(
      () =>
        buildCheckoutSubmitBody({
          cartId: 'cart-1',
          selectedItemIds: tooManyIds,
          addressId: 'addr-1',
          paymentMethod: 'COD',
        }),
      /100/
    );
  });
});
