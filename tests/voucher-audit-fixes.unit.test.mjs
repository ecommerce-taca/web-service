import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { normalizeVoucher } = await import('../apps/buyer/src/features/account/services/voucher.api.js');
const { normalizePreviewSummary, resolveCheckoutBreakdown } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutSubmission.js'
);
const { getSellerVouchers } = await import(
  '../apps/seller/src/features/vouchers/services/seller-voucher.api.js'
);

describe('Voucher Business Flow Audit Fixes', () => {
  const originalGet = apiClient.get;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
  });

  afterEach(() => {
    apiClient.get = originalGet;
    storage.clear();
  });

  it('preserves PERCENT discount_type for FREESHIP scope vouchers', () => {
    const normalized = normalizeVoucher({
      voucher_id: 'v-ship-pct',
      code: 'SHIP50',
      scope: 'FREESHIP',
      discount_type: 'PERCENT',
      value: 50,
      max_discount_amount: 30000,
      min_order: 150000,
      discount_amount: null,
    });
    assert.equal(normalized.scope, 'FREESHIP');
    assert.equal(normalized.discount_type, 'PERCENT');
    assert.equal(normalized.value, 50);
    assert.equal(normalized.max_discount, 30000);
    assert.equal(normalized.server_discount_amount, null);
  });

  it('preserves shop_discount, platform_discount, and freeship_discount from checkout preview', () => {
    const summary = normalizePreviewSummary({
      summary: {
        subtotal: 500000,
        shipping_fee: 30000,
        shop_discount: 50000,
        platform_discount: 40000,
        freeship_discount: 20000,
        discount: 110000,
        tax: 37273,
        grand_total: 420000,
        currency: 'VND',
      },
      quote_token: 'qt-123',
      expires_at: '2099-01-01T00:00:00Z',
    });
    assert.equal(summary.shop_discount, 50000);
    assert.equal(summary.platform_discount, 40000);
    assert.equal(summary.freeship_discount, 20000);

    const breakdown = resolveCheckoutBreakdown({
      items: [{ price: 500000, quantity: 1 }],
      previewSummary: summary,
    });
    assert.equal(breakdown.shopDiscount, 50000);
    assert.equal(breakdown.platformDiscount, 40000);
    assert.equal(breakdown.freeshipDiscount, 20000);
    assert.equal(breakdown.discount, 110000);
  });

  it('reads top-level res.meta pagination in getSellerVouchers live mode', async () => {
    apiClient.get = async () => ({
      data: [
        {
          voucher_id: 'sv-1',
          code: 'SHOP20K',
          scope: 'SHOP',
          discount_type: 'FIXED',
          value: 20000,
          min_order: 100000,
          usage_limit: 50,
          used_count: 10,
          status: 'ACTIVE',
        },
      ],
      meta: { page: 2, size: 20, total: 35, total_pages: 2 },
    });

    const result = await getSellerVouchers({ page: 2, size: 20 });
    assert.equal(result.items.length, 1);
    assert.equal(result.page, 2);
    assert.equal(result.total, 35);
    assert.equal(result.total_pages, 2);
  });

  it('VoucherCard computes real discount badges and 7-day expiring-soon window', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/account/components/VoucherCard.jsx'),
      'utf8'
    );
    assert.match(src, /formatCompactVnd/);
    assert.match(src, /Ship -\$\{percentValue\}%/);
    assert.match(src, /7 \* 24 \* 60 \* 60 \* 1000/);
    assert.match(src, /\{isExpiringSoon &&/);
    assert.doesNotMatch(src, /\{voucher\.status === 'ACTIVE' &&/);
  });

  it('ShopVouchers reads res.data.data envelope returned by voucherApi.getVouchers', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/shops/components/ShopVouchers.jsx'),
      'utf8'
    );
    assert.match(src, /Array\.isArray\(res\?\.data\?\.data\)/);
  });
});
