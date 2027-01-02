import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizePreviewSummary,
  resolveCheckoutBreakdown,
} from '../apps/buyer/src/features/checkout/utils/checkoutSubmission.js';
import {
  resolveRecoveryOwnerKey,
  saveCheckoutGroupRecovery,
  loadCheckoutGroupRecovery,
  clearCheckoutGroupRecovery,
} from '../apps/buyer/src/features/checkout/utils/checkoutIntent.js';
import { normalizeOrder, normalizePaymentInfo } from '../apps/buyer/src/features/account/utils/orderAdapter.js';
import { readFileSync } from 'node:fs';
import { normalizeSellerOrder } from '../apps/seller/src/features/orders/utils/sellerOrderAdapter.js';
import { lookupBusinessError } from '../shared/utils/error-registry.js';

test('Batch 3.3 B3-22: preview maps goods_discount, total_discount, freeship_discount and keeps legacy discount', () => {
  const normalized = normalizePreviewSummary({
    summary: {
      subtotal: 500_000,
      shipping_fee: 30_000,
      gross_shipping_fee: 30_000,
      net_shipping_fee: 0,
      shop_discount: 20_000,
      platform_discount: 30_000,
      freeship_discount: 30_000,
      goods_discount: 50_000,
      total_discount: 80_000,
      discount: 80_000,
      grand_total: 450_000,
    },
    shops: [
      {
        shop_id: 'shop-1',
        subtotal: 500_000,
        gross_shipping_fee: 30_000,
        net_shipping_fee: 0,
        freeship_discount: 30_000,
        shop_discount: 20_000,
        platform_discount: 30_000,
        goods_discount: 50_000,
        total_discount: 80_000,
        discount: 80_000,
        grand_total: 450_000,
      },
    ],
  });

  assert.equal(normalized.goods_discount, 50_000);
  assert.equal(normalized.total_discount, 80_000);
  assert.equal(normalized.discount, 80_000);
  assert.equal(normalized.net_shipping_fee, 0);
  assert.equal(normalized.shops[0].goods_discount, 50_000);
  assert.equal(normalized.shops[0].total_discount, 80_000);

  const breakdown = resolveCheckoutBreakdown({ previewSummary: normalized });
  assert.equal(breakdown.goodsDiscount, 50_000);
  assert.equal(breakdown.totalDiscount, 80_000);
  assert.equal(breakdown.netShippingFee, 0);
});

test('Batch 3.3 B3-22: buyer & seller adapters avoid unsafe fallback math and freeship double-counting', () => {
  const buyerOrder = normalizeOrder({
    order_id: 'o-1',
    status: 'CONFIRMED',
    amounts: {
      subtotal: 200_000,
      shipping_fee: 25_000,
      freeship_discount: 25_000,
      shop_discount: 10_000,
      platform_discount: 0,
      goods_discount: 10_000,
      total_discount: 35_000,
      discount: 35_000,
    },
  });
  assert.equal(buyerOrder.amounts.goodsDiscount, 10_000);
  assert.equal(buyerOrder.amounts.totalDiscount, 35_000);
  assert.equal(buyerOrder.amounts.netShippingFee, 0);
  // 200k + 25k - 25k (freeship) - 10k (goodsDiscount) = 190k (NOT 165k!)
  assert.equal(buyerOrder.amounts.grandTotal, 190_000);

  const missingSubtotalBuyer = normalizeOrder({
    order_id: 'o-missing',
    total_amount: 999_000,
  });
  assert.equal(missingSubtotalBuyer.amounts.hasSubtotal, false);
  assert.equal(missingSubtotalBuyer.amounts.subtotal, 0);

  const sellerCodFallback = normalizeSellerOrder({
    order_id: 's-1',
    status: 'CONFIRMED',
    payment_method: 'COD',
    cod_amount: 150_000,
  });
  assert.equal(sellerCodFallback.amounts.hasSubtotal, false);
  assert.equal(sellerCodFallback.amounts.subtotal, 0);
  assert.equal(sellerCodFallback.amounts.hasGrandTotal, false);
  assert.equal(sellerCodFallback.grandTotal, 0);
  assert.equal(sellerCodFallback.cod_amount, 150_000);
});

test('Batch 3.3 B3-13: checkout group recovery persists safely in sessionStorage with owner isolation and TTL', () => {
  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };
  try {
    const saved = saveCheckoutGroupRecovery({
      ownerKey: 'buyer-1',
      checkoutGroupId: 'grp-1',
      paymentId: 'pay-1',
      orders: [
        { orderId: 'o-1', orderNumber: 'TC-1', shopId: 'sh-1' },
        { orderId: 'o-2', orderNumber: 'TC-2', shopId: 'sh-2' },
      ],
      expiresAt: '2027-01-02T15:00:00Z',
      now: 1_000_000,
    });
    assert.ok(saved);
    const loaded = loadCheckoutGroupRecovery({ ownerKey: 'buyer-1', now: 1_000_500 });
    assert.equal(loaded.checkoutGroupId, 'grp-1');
    assert.equal(loaded.paymentId, 'pay-1');
    assert.equal(loaded.orders.length, 2);

    // Owner isolation
    assert.equal(loadCheckoutGroupRecovery({ ownerKey: 'buyer-2', now: 1_000_500 }), null);
    // TTL expiration clears storage
    assert.equal(loadCheckoutGroupRecovery({ ownerKey: 'buyer-1', now: 1_000_000 + 31 * 60 * 1000 }), null);
    assert.equal(loadCheckoutGroupRecovery({ ownerKey: 'buyer-1', now: 1_000_500 }), null);

    saveCheckoutGroupRecovery({ ownerKey: 'buyer-1', checkoutGroupId: 'grp-2', now: 2_000_000 });
    clearCheckoutGroupRecovery();
    assert.equal(loadCheckoutGroupRecovery({ ownerKey: 'buyer-1', now: 2_000_100 }), null);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('Batch 3.3 B3-25: CHECKOUT_QUOTE_EXPIRED is registered in shared error registry', () => {
  const entry = lookupBusinessError('CHECKOUT_QUOTE_EXPIRED');
  assert.ok(entry);
  assert.equal(entry.retryable, true);
  assert.ok(entry.message && entry.message.length > 0);
});

test('Batch 3.3.1 B3-03: normalizePaymentInfo maps authoritative payment.amount without guessing', () => {
  const withAmount = normalizePaymentInfo({
    payment: {
      payment_id: 'pay-multi-1',
      method: 'VNPAY',
      status: 'PENDING',
      amount: 750_000,
    },
    amounts: { grand_total: 250_000 },
  });
  assert.equal(withAmount.paymentId, 'pay-multi-1');
  assert.equal(withAmount.amount, 750_000);

  const missingAmount = normalizePaymentInfo({
    payment: {
      payment_id: 'pay-multi-2',
      method: 'VNPAY',
      status: 'PENDING',
    },
    amounts: { grand_total: 250_000 },
  });
  assert.equal(missingAmount.amount, null);

  const detailPage = readFileSync('apps/buyer/src/features/account/pages/OrderDetailPage.jsx', 'utf8');
  assert.match(detailPage, /amount=\{order\.payment\?\.amount \?\? null\}/);
  assert.doesNotMatch(detailPage, /amount=\{order\.payment\?\.amount \?\? finalTotal\}/);

  const qrModal = readFileSync('apps/buyer/src/features/checkout/components/VnpayQrModal.jsx', 'utf8');
  assert.match(qrModal, /amount = null/);
  assert.match(qrModal, /Đang cập nhật\.\.\./);
  assert.match(qrModal, /Chưa xác định/);

  const paymentApi = readFileSync('apps/buyer/src/features/payment/services/payment.api.js', 'utf8');
  assert.match(paymentApi, /orders:\s*\[/);
  assert.match(paymentApi, /merchandise_amount:/);
  assert.match(paymentApi, /shipping_fee:/);
});

test('Batch 3.3.1 B3-13: recovery owner key rejects email/generic markers and clears safely on logout/terminal', () => {
  assert.equal(resolveRecoveryOwnerKey({ id: 'usr-123', email: 'a@example.com' }), 'usr-123');
  assert.equal(resolveRecoveryOwnerKey({ user_id: 'usr-456', email: 'b@example.com' }), 'usr-456');
  assert.equal(resolveRecoveryOwnerKey({ email: 'only-email@example.com' }), null);
  assert.equal(resolveRecoveryOwnerKey({ id: 'authenticated' }), null);
  assert.equal(resolveRecoveryOwnerKey({ id: 'a@example.com' }), null);
  assert.equal(resolveRecoveryOwnerKey(null), null);

  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };
  try {
    assert.equal(saveCheckoutGroupRecovery({ ownerKey: 'email@example.com', checkoutGroupId: 'grp-x' }), null);
    assert.equal(saveCheckoutGroupRecovery({ ownerKey: 'authenticated', checkoutGroupId: 'grp-y' }), null);
    assert.equal(saveCheckoutGroupRecovery({ ownerKey: null, checkoutGroupId: 'grp-z' }), null);

    saveCheckoutGroupRecovery({ ownerKey: 'usr-A', checkoutGroupId: 'grp-A', now: 1_000_000 });
    // Clearing another user must not wipe usr-A
    clearCheckoutGroupRecovery('usr-B');
    assert.equal(loadCheckoutGroupRecovery({ ownerKey: 'usr-A', now: 1_000_100 })?.checkoutGroupId, 'grp-A');
    // User B cannot load usr-A recovery
    assert.equal(loadCheckoutGroupRecovery({ ownerKey: 'usr-B', now: 1_000_100 }), null);
    // Clearing usr-A removes it
    clearCheckoutGroupRecovery('usr-A');
    assert.equal(loadCheckoutGroupRecovery({ ownerKey: 'usr-A', now: 1_000_100 }), null);
  } finally {
    globalThis.window = prevWindow;
  }

  const authProvider = readFileSync('apps/buyer/src/features/auth/contexts/AuthProvider.jsx', 'utf8');
  assert.match(authProvider, /clearCheckoutGroupRecovery/);

  const returnPage = readFileSync('apps/buyer/src/features/payment/pages/VnpayReturnPage.jsx', 'utf8');
  assert.match(returnPage, /if \(TERMINAL_STATUSES\.has\(nextStatus\)\)\s*\{\s*clearCheckoutGroupRecovery\(\);/);
});
