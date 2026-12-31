import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const {
  evaluateVoucherSelection,
  formatCompactVoucherBadge,
  normalizeVoucher,
} = await import('../mobile/src/features/orders/services/order-mapper.js');

const readRepoFile = (relPath) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

describe('Mobile Voucher & Checkout Parity with Buyer Web PR #158', () => {
  it('preserves PERCENT discountType for FREESHIP vouchers and computes percentage cap on shippingFee', () => {
    const normalized = normalizeVoucher({
      voucher_id: 'v-ship-pct',
      code: 'SHIP50',
      scope: 'FREESHIP',
      discount_type: 'PERCENT',
      value: 50,
      max_discount_amount: 15000,
      min_order: 100000,
    });
    assert.equal(normalized.scope, 'FREESHIP');
    assert.equal(normalized.discountType, 'PERCENT');
    assert.equal(normalized.value, 50);
    assert.equal(normalized.maxDiscount, 15000);
    assert.match(normalized.title, /Giảm 50% phí vận chuyển tối đa 15\.000đ/);
    assert.equal(formatCompactVoucherBadge(normalized), 'Ship -50%');

    const evalRes = evaluateVoucherSelection(
      [normalized],
      300000,
      40000,
      ['v-ship-pct']
    );
    // 50% of 40,000 = 20,000, capped at 15,000
    assert.equal(evalRes.freeshipDiscount, 15000);
    assert.equal(evalRes.totalSavings, 15000);
    assert.equal(evalRes.grandTotal, 325000);
  });

  it('evaluates stacked Shop -> Platform (post-shop base) -> Freeship in BE/Web order', () => {
    const shopVoucher = {
      voucher_id: 'v-shop',
      code: 'SHOP100K',
      scope: 'SHOP',
      shop_id: 'shop-1',
      discount_type: 'FIXED',
      value: 100000,
      min_order: 200000,
    };
    const platformVoucher = {
      voucher_id: 'v-plat',
      code: 'TACA10',
      scope: 'PLATFORM',
      discount_type: 'PERCENT',
      value: 10,
      min_order: 100000,
    };
    const evalRes = evaluateVoucherSelection(
      [shopVoucher, platformVoucher],
      500000,
      30000,
      ['v-shop', 'v-plat'],
      { shopSubtotals: { 'shop-1': 500000 } }
    );
    // Shop = 100,000 -> post-shop base = 400,000 -> Platform 10% = 40,000 (NOT 50,000)
    assert.equal(evalRes.shopDiscount, 100000);
    assert.equal(evalRes.platformDiscount, 40000);
    assert.equal(evalRes.voucherDiscount, 140000);
    assert.equal(evalRes.grandTotal, 390000);
  });

  it('marks vouchers with future starts_at as ineligible (NOT_STARTED)', () => {
    const futureIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const evalRes = evaluateVoucherSelection(
      [
        {
          voucher_id: 'v-future',
          code: 'NEXTDAY',
          scope: 'PLATFORM',
          discount_type: 'FIXED',
          value: 20000,
          starts_at: futureIso,
        },
      ],
      200000,
      30000,
      ['v-future']
    );
    assert.equal(evalRes.vouchers[0].eligible, false);
    assert.match(evalRes.vouchers[0].ineligibleReason, /chưa đến thời gian áp dụng/i);
    assert.deepEqual(evalRes.appliedVoucherIds, []);
  });

  it('preserves split preview discounts without double-counting freeshipDiscount in order.api.js', () => {
    const apiSrc = readRepoFile('mobile/src/features/orders/services/order.api.js');
    assert.match(apiSrc, /summary\.shop_discount/);
    assert.match(apiSrc, /summary\.platform_discount/);
    assert.match(apiSrc, /summary\.freeship_discount/);
    assert.match(apiSrc, /shop_id:\s*cleanShopId/);
    assert.match(apiSrc, /status:\s*cleanStatus/);
  });

  it('Mobile Checkout refreshes vouchers on modal open, renders split discounts, code chips & estimated savings label', () => {
    const hookSrc = readRepoFile('mobile/src/features/orders/hooks/useMobileCheckout.js');
    assert.match(hookSrc, /handleOpenVoucherModal/);
    assert.match(hookSrc, /refetchVouchers\(\)/);
    assert.match(hookSrc, /status:\s*'AVAILABLE'/);

    const checkoutSrc = readRepoFile('mobile/app/checkout.jsx');
    assert.match(checkoutSrc, /onPress=\{handleOpenVoucherModal\}/);
    assert.match(checkoutSrc, /Giảm giá cửa hàng/);
    assert.match(checkoutSrc, /Voucher Taca toàn sàn/);
    assert.match(checkoutSrc, /Hỗ trợ phí vận chuyển/);
    assert.match(checkoutSrc, /Tiết kiệm ước tính/);
  });

  it('Mobile Vouchers screen supports quick validation, 7-day expiring soon badge, expired disable & cartId', () => {
    const src = readRepoFile('mobile/app/account/vouchers.jsx');
    assert.match(src, /useCart/);
    assert.match(src, /status:\s*'AVAILABLE'/);
    assert.match(src, /handleValidateQuickCode/);
    assert.match(src, /formatCompactVoucherBadge/);
    assert.match(src, /7 \* 24 \* 60 \* 60 \* 1000/);
    assert.match(src, /Sắp hết hạn/);
    assert.match(src, /disabled=\{isExpired\}/);
  });

  it('normalizeVoucher is idempotent when invoked twice (orderApi -> evaluateVoucherSelection)', () => {
    const once = normalizeVoucher({
      voucher_id: 'v-idem',
      code: 'SHOP20',
      scope: 'SHOP',
      shop_id: 'shop-9',
      shop_name: 'Taca Audio',
      discount_type: 'PERCENT',
      value: 20,
      max_discount_amount: 50000,
      min_order: 250000,
      starts_at: '2026-01-01T00:00:00Z',
      expires_at: '2099-12-31T23:59:59Z',
      eligible: false,
      ineligible_reason: 'MIN_ORDER_NOT_MET',
      discount_amount: 0,
    });
    const twice = normalizeVoucher(once);
    assert.deepEqual(twice, once);
  });

  it('Mobile Shop screen fetches live SHOP vouchers via orderApi.getAvailableVouchers', () => {
    const src = readRepoFile('mobile/app/shop/[id].jsx');
    assert.match(src, /orderApi\.getAvailableVouchers/);
    assert.match(src, /scope:\s*'SHOP'/);
    assert.match(src, /status:\s*'AVAILABLE'/);
    assert.match(src, /Clipboard\.setStringAsync/);
  });
});
