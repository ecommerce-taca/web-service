import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { lookupBusinessError } = await import('../shared/utils/error-registry.js');
const { default: apiClient } = await import('../shared/utils/api-client.js');

const {
  buildSellerVoucherQueryParams,
  normalizeSellerVoucherPayload,
} = await import('../apps/seller/src/features/vouchers/services/seller-voucher.api.js');

const {
  buildAdminVoucherQueryParams,
  buildAdminVoucherLivePayload,
} = await import('../apps/admin/src/services/admin-voucher.api.js');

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
});
