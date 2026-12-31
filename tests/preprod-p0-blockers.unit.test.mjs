import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { normalizePreviewSummary } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutSubmission.js'
);
const { orderApi } = await import('../apps/buyer/src/features/account/services/order.api.js');
const { buildCheckoutSubmitBody } = await import(
  '../mobile/src/features/orders/services/order-mapper.js'
);
const { adminVoucherApi } = await import('../apps/admin/src/services/admin-voucher.api.js');
const { adminFinanceApi } = await import('../apps/admin/src/services/admin-finance.api.js');
const { getAdminUser } = await import('../apps/admin/src/services/admin-auth.api.js');
const { searchApi } = await import('../apps/buyer/src/features/search/services/search.api.js');
const { getCartErrorMessage } = await import('../mobile/src/features/cart/services/cart-mapper.js');

const makeAxiosResponse = (config, status, data, headers = {}) => ({
  status,
  statusText: String(status),
  headers,
  config,
  data,
});

const makeFakeJwt = (payloadObj) => {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  return `${header}.${payload}.sig`;
};

describe('Pre-Production P0 Blocker Fixes', () => {
  let originalAdapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('P0-01: preserves quote_token from checkout preview and forwards it on POST /checkout (Web & Mobile)', async () => {
    const summary = normalizePreviewSummary({
      quote_token: 'qt-live-123',
      summary: { subtotal: 500000, shipping_fee: 30000, discount: 0, tax: 0, grand_total: 530000 },
    });
    assert.equal(summary.quote_token, 'qt-live-123');

    let postedBody = null;
    apiClient.defaults.adapter = async (config) => {
      postedBody = JSON.parse(config.data);
      return makeAxiosResponse(config, 201, { data: { orders: [{ order_id: 'o-1' }] } });
    };

    await orderApi.createOrder(
      {
        cart_id: 'cart-1',
        selected_item_ids: ['item-1'],
        address_id: 'addr-1',
        payment_method: 'COD',
        voucher_ids: [],
        quote_token: 'qt-live-123',
      },
      { idempotencyKey: 'idem-qt-1' }
    );
    assert.equal(postedBody.quote_token, 'qt-live-123');

    const mobileBody = buildCheckoutSubmitBody({
      cartId: 'cart-1',
      selectedItemIds: ['item-1'],
      addressId: 'addr-1',
      paymentMethod: 'COD',
      voucherIds: [],
      quoteToken: 'qt-mobile-456',
    });
    assert.equal(mobileBody.quote_token, 'qt-mobile-456');

    const mobileBodyNoQuote = buildCheckoutSubmitBody({
      cartId: 'cart-1',
      selectedItemIds: ['item-1'],
      addressId: 'addr-1',
      paymentMethod: 'COD',
      voucherIds: [],
    });
    assert.equal('quote_token' in mobileBodyNoQuote, false);
  });

  it('P0-02: adminVoucherApi preserves FREESHIP/PERCENT discount_type for scope=FREESHIP', async () => {
    let sent = null;
    apiClient.defaults.adapter = async (config) => {
      sent = JSON.parse(config.data);
      return makeAxiosResponse(config, 201, { data: { voucher_id: 'v-1' } });
    };

    await adminVoucherApi.createAdminVoucher(
      {
        code: 'FREESHIP30K',
        scope: 'FREESHIP',
        discount_type: 'FREESHIP',
        value: 30000,
        min_order: 150000,
        usage_limit: 500,
        starts_at: '2026-09-01T00:00:00.000Z',
        expires_at: '2026-09-30T23:59:59.000Z',
      },
      'mfa-tok'
    );
    assert.equal(sent.scope, 'FREESHIP');
    assert.equal(sent.discount_type, 'FREESHIP');
  });

  it('P0-05: adminFinanceApi.updateFees and updateTaxes send strict 5-field BE DTO with PLATFORM scope', async () => {
    const sentPayloads = [];
    apiClient.defaults.adapter = async (config) => {
      sentPayloads.push(JSON.parse(config.data));
      return makeAxiosResponse(config, 200, { data: { id: 'cfg-1' } });
    };

    await adminFinanceApi.updateFees(
      {
        name: 'Extra UI field',
        scope: 'GLOBAL',
        scope_label: 'Extra',
        category_id: 'cat-ignored',
        rate_bps: 500,
        payment_rate_bps: 150,
        vat_rate_bps: 1000,
        effective_from: '2026-09-01T00:00:00.000Z',
        note: 'Fee note',
        status: 'ACTIVE',
      },
      'mfa-tok'
    );

    await adminFinanceApi.updateTaxes(
      {
        scope: 'GLOBAL',
        category_id: null,
        rate_bps: 100,
        effective_from: '2026-09-01T00:00:00.000Z',
        note: 'Tax note',
      },
      'mfa-tok'
    );

    assert.deepEqual(Object.keys(sentPayloads[0]).sort(), [
      'category_id',
      'effective_from',
      'note',
      'rate_bps',
      'scope',
    ]);
    assert.equal(sentPayloads[0].scope, 'PLATFORM');
    assert.equal(sentPayloads[0].category_id, null);
    assert.equal(sentPayloads[1].scope, 'PLATFORM');
  });

  it('P0-07: searchApi.getSuggestions hydrates PRODUCT suggestions with real thumbnail and price', async () => {
    const requestedUrls = [];
    apiClient.defaults.adapter = async (config) => {
      requestedUrls.push(config.url);
      if (config.url === '/search/suggest') {
        return makeAxiosResponse(config, 200, {
          data: [
            { text: 'iphone 16', type: 'QUERY' },
            { text: 'iPhone 16 Pro Max', type: 'PRODUCT', product_id: 'prd-16' },
          ],
        });
      }
      if (config.url === '/products') {
        return makeAxiosResponse(config, 200, {
          data: [
            {
              product_id: 'prd-16',
              cover_media: { url: 'https://cdn.taca.vn/iphone16.jpg' },
              price: { base_price: 34990000, sale_price: 31990000 },
            },
          ],
        });
      }
      return makeAxiosResponse(config, 404, {});
    };

    const res = await searchApi.getSuggestions('iphone');
    assert.ok(requestedUrls.includes('/products'));
    assert.equal(res.data.topProducts.length, 1);
    assert.equal(res.data.topProducts[0].thumbnail, 'https://cdn.taca.vn/iphone16.jpg');
    assert.equal(res.data.topProducts[0].price, 31990000);
  });

  it('P0-08: getAdminUser retains admin session on expired access_token when refresh_token exists', () => {
    const expiredToken = makeFakeJwt({
      sub: 'admin-1',
      roles: ['SUPER_ADMIN'],
      exp: Math.floor(Date.now() / 1000) - 120,
    });
    storage.setItem('taca_access_token', expiredToken);

    // Without refresh token -> returns null
    assert.equal(getAdminUser(), null);

    // With refresh token -> preserves admin user so apiClient can auto-refresh on 401
    storage.setItem('taca_refresh_token', 'valid-refresh-token');
    const admin = getAdminUser();
    assert.ok(admin);
    assert.ok(admin.roles.includes('SUPER_ADMIN'));
  });

  it('P0-11: mobile getCartErrorMessage never leaks raw Axios/HTTP error messages', () => {
    const msg = getCartErrorMessage(
      { message: 'Request failed with status code 500', response: { status: 500, data: {} } },
      'Không thể cập nhật giỏ hàng.'
    );
    assert.doesNotMatch(msg, /Request failed with status code/i);
    assert.doesNotMatch(msg, /status code 500/i);
  });

  it('P0-03/04/06/09/10: source guards hold for Seller EditVoucher, AdminFinance, ProductPurchase, Mobile Auth & VNPAY', () => {
    const editVoucherSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/seller/src/features/vouchers/components/EditVoucherModal.jsx'),
      'utf8'
    );
    assert.match(editVoucherSrc, /starts_at:\s*startsAtIso/);
    assert.match(editVoucherSrc, /expires_at:\s*expiresAtIso/);

    const adminFinanceSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/admin/src/features/finance/pages/AdminFinancePage.jsx'),
      'utf8'
    );
    assert.match(adminFinanceSrc, /summary\?\.gross_amount\s*\?\?\s*summary\?\.gmv/);
    assert.match(adminFinanceSrc, /summary\?\.completed_payout_amount/);

    const purchaseSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/products/components/ProductPurchase.jsx'),
      'utf8'
    );
    const selectionSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/products/utils/productSelection.js'),
      'utf8'
    );
    assert.match(purchaseSrc, /resolveActiveSku\(product\?\.skus,\s*selectedAttributes,\s*attributeDefinitions,\s*product\)/);
    assert.doesNotMatch(purchaseSrc, /product\.skus\[0\]/);
    assert.match(selectionSrc, /if \(!Array\.isArray\(skus\) \|\| skus\.length === 0\) return null;/);
    assert.match(selectionSrc, /if \(!Array\.isArray\(attributeDefinitions\) \|\| attributeDefinitions\.length === 0\)/);
    assert.match(selectionSrc, /\}\)\s*\|\|\s*null/);
    assert.doesNotMatch(selectionSrc, /\}\)\s*\|\|\s*skus\[0\]/);

    const detailSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/products/pages/ProductDetailPage.jsx'),
      'utf8'
    );
    assert.match(detailSrc, /<ProductPurchase[\s\S]*?key=\{product\.id\}/);

    const mobileAuthSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/src/features/auth/services/auth.api.js'),
      'utf8'
    );
    assert.match(mobileAuthSrc, /pendingVerificationAccessToken\s*=\s*session\.accessToken/);

    const mobileResultSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/app/payment/result.jsx'),
      'utf8'
    );
    // Explicit status is honored, deep-link with paymentId verifies via BE starting at LOADING,
    // and missing both status/paymentId (without checkoutGroupId) resolves to UNVERIFIABLE (never PENDING/SUCCESS).
    assert.match(mobileResultSrc, /const hasExplicitStatus =[\s\S]*?typeof params\.status === 'string'/);
    assert.match(mobileResultSrc, /const shouldVerifyPaymentOnMount = Boolean\(paymentIdParam\) && !hasExplicitStatus;/);
    assert.match(mobileResultSrc, /shouldVerifyPaymentOnMount[\s\S]*?\?\s*'LOADING'[\s\S]*?:\s*checkoutGroupId[\s\S]*?\?\s*'PENDING'[\s\S]*?:\s*'UNVERIFIABLE'/);
    assert.match(mobileResultSrc, /orderApi\.getPaymentStatus\(paymentIdParam,/);
    assert.doesNotMatch(mobileResultSrc, /vnp_ResponseCode\s*===\s*'00'/);
    assert.match(mobileResultSrc, /const isUnverifiable = normalizedStatus === 'UNVERIFIABLE'/);

    assert.equal(
      fs.existsSync(path.resolve(process.cwd(), 'mobile/app/payment/vnpay/return.jsx')),
      true
    );
    assert.equal(
      fs.existsSync(path.resolve(process.cwd(), 'mobile/app/payment/vnpay-return.jsx')),
      true
    );
  });

  it('Mobile favorites & following expose truncation metadata and render 1,000-item notices', () => {
    const favoritesApiSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/src/features/products/services/favorites.api.js'),
      'utf8'
    );
    assert.match(favoritesApiSrc, /export const MAX_FAVORITES_PAGES = 10;/);
    assert.match(favoritesApiSrc, /getFavoriteIdsWithMeta:\s*async/);
    assert.match(favoritesApiSrc, /reportedPages > MAX_FAVORITES_PAGES[\s\S]*?truncated = true/);

    const accountListsApiSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/src/features/account/services/account-lists.api.js'),
      'utf8'
    );
    assert.match(accountListsApiSrc, /export const MAX_FOLLOWING_PAGES = 10;/);
    assert.match(accountListsApiSrc, /getWishlistProductsWithMeta:\s*async/);
    assert.match(accountListsApiSrc, /getFollowingShopsWithMeta:\s*async/);
    assert.match(accountListsApiSrc, /favResult\.truncated \|\| favoriteIds\.length > 1000/);
    assert.match(accountListsApiSrc, /reportedPages > MAX_FOLLOWING_PAGES[\s\S]*?truncated = true/);

    const wishlistSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/app/account/wishlist.jsx'),
      'utf8'
    );
    assert.match(wishlistSrc, /getWishlistProductsWithMeta\(\)/);
    assert.match(wishlistSrc, /Danh sách có thể chưa đầy đủ\./);

    const followingSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'mobile/app/account/following.jsx'),
      'utf8'
    );
    assert.match(followingSrc, /getFollowingShopsWithMeta\(\)/);
    assert.match(followingSrc, /Danh sách có thể chưa đầy đủ\./);
  });
});
