import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const {
  resolveShipmentFeeInfo,
  groupCheckoutItemsBySubOrder,
} = await import('../shared/utils/shipment.js');
const {
  normalizePreviewSummary,
  resolveCheckoutBreakdown,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutSubmission.js');
const { normalizeOrder } = await import('../apps/buyer/src/features/account/utils/orderAdapter.js');
const { normalizeSellerOrder } = await import(
  '../apps/seller/src/features/orders/utils/sellerOrderAdapter.js'
);

describe('Shipping Fee Per Sub-Order (Shared + Buyer + Seller)', () => {
  it('resolveShipmentFeeInfo preserves 0, separates null/missing, and computes quote delta', () => {
    const info = resolveShipmentFeeInfo({
      shipping_fee: 20000,
      checkout_shipping_fee: 25000,
      carrier_quoted_fee: 20000,
      currency: 'VND',
    });
    assert.equal(info.checkoutShippingFee, 25000);
    assert.equal(info.carrierQuotedFee, 20000);
    assert.equal(info.carrierQuoteDelta, -5000);
    assert.equal(info.hasQuoteDelta, true);
    assert.equal(info.carrierActualFee, null);
    assert.equal(info.hasAnyFee, true);

    const zeroFree = resolveShipmentFeeInfo({
      shipping_fee: 0,
      checkout_shipping_fee: 0,
      carrier_quoted_fee: 15000,
      carrier_quote_delta: 15000,
    });
    assert.equal(zeroFree.checkoutShippingFee, 0);
    assert.equal(zeroFree.carrierQuotedFee, 15000);
    assert.equal(zeroFree.carrierQuoteDelta, 15000);

    const empty = resolveShipmentFeeInfo(null);
    assert.equal(empty.hasAnyFee, false);
    assert.equal(empty.shippingFee, null);
  });

  it('groups multi-shop checkout items and binds server-provided per-shop shipping fees without splitting arbitrarily', () => {
    const items = [
      { id: 'i1', shop_id: 'shop-a', shopName: 'Shop A', price: 500000, quantity: 1 },
      { id: 'i2', shop_id: 'shop-b', shopName: 'Shop B', price: 300000, quantity: 1 },
      { id: 'i3', shop_id: 'shop-c', shopName: 'Shop C', price: 200000, quantity: 1 },
    ];
    const previewData = {
      quote_token: 'qt-multi',
      expires_at: '2099-01-01T00:00:00Z',
      summary: {
        subtotal: 1000000,
        shipping_fee: 75000,
        discount: 0,
        tax: 0,
        grand_total: 1075000,
        currency: 'VND',
      },
      shops: [
        { shop_id: 'shop-a', shop_name: 'Shop A', subtotal: 500000, shipping_fee: 25000, grand_total: 525000, cod_enabled: true },
        { shop_id: 'shop-b', shop_name: 'Shop B', subtotal: 300000, shipping_fee: 20000, grand_total: 320000, cod_enabled: true },
        { shop_id: 'shop-c', shop_name: 'Shop C', subtotal: 200000, shipping_fee: 30000, grand_total: 230000, cod_enabled: true },
      ],
    };

    const normalizedPreview = normalizePreviewSummary(previewData);
    const breakdown = resolveCheckoutBreakdown({ items, previewSummary: normalizedPreview });
    const groups = groupCheckoutItemsBySubOrder(items, breakdown.shops);

    assert.equal(groups.length, 3);
    assert.deepEqual(
      groups.map((g) => g.shippingFee),
      [25000, 20000, 30000]
    );
    assert.equal(
      groups.reduce((s, g) => s + g.shippingFee, 0),
      breakdown.shippingFee
    );
    assert.equal(
      groups.reduce((s, g) => s + g.grandTotal, 0),
      breakdown.grandTotal
    );

    // When BE preview does NOT provide per-shop shipping fees, FE leaves shippingFee null (never divides total!)
    const groupsNoPerShopFee = groupCheckoutItemsBySubOrder(items, [
      { shop_id: 'shop-a', cod_enabled: true },
      { shop_id: 'shop-b', cod_enabled: true },
      { shop_id: 'shop-c', cod_enabled: true },
    ]);
    assert.equal(groupsNoPerShopFee[0].shippingFee, null);
    assert.equal(groupsNoPerShopFee[0].hasServerShippingFee, false);
    assert.equal(groupsNoPerShopFee[1].shippingFee, null);
    assert.equal(groupsNoPerShopFee[2].shippingFee, null);
  });

  it('normalizes Buyer & Seller order adapters with hasShippingFee, netShippingFee, and no double freeship subtraction', () => {
    const summaryWithoutShipping = normalizeOrder({
      order_id: 'ord-sum',
      grand_total: 150000,
    });
    assert.equal(summaryWithoutShipping.amounts.hasShippingFee, false);

    const summaryWithShipping = normalizeOrder({
      order_id: 'ord-sum-2',
      subtotal: 300000,
      shipping_fee: 25000,
      freeship_discount: 10000,
      net_shipping_fee: 15000,
      discount: 0,
      grand_total: 315000,
    });
    assert.equal(summaryWithShipping.amounts.hasShippingFee, true);
    assert.equal(summaryWithShipping.amounts.hasSubtotal, true);
    assert.equal(summaryWithShipping.amounts.shippingFee, 25000);
    assert.equal(summaryWithShipping.amounts.netShippingFee, 15000);

    // Fallback grand total when bundled discount already includes freeshipDiscount
    const bundledFallback = normalizeOrder({
      order_id: 'ord-bundled',
      amounts: {
        subtotal: 500000,
        shop_discount: 50000,
        platform_discount: 0,
        shipping_fee: 30000,
        freeship_discount: 15000,
        discount: 65000,
      },
    });
    assert.equal(bundledFallback.amounts.grandTotal, 465000);

    const sellerOrder = normalizeSellerOrder({
      order_id: 'ord-s1',
      subtotal: 300000,
      shipping_fee: 20000,
      freeship_discount: 5000,
      grand_total: 315000,
    });
    assert.equal(sellerOrder.amounts.hasShippingFee, true);
    assert.equal(sellerOrder.amounts.shippingFee, 20000);
    assert.equal(sellerOrder.amounts.netShippingFee, 15000);

    const sellerFreeShip = normalizeSellerOrder({
      order_id: 'ord-s2',
      subtotal: 200000,
      shipping_fee: 0,
      freeship_discount: 0,
      grand_total: 200000,
    });
    assert.equal(sellerFreeShip.amounts.hasShippingFee, true);
    assert.equal(sellerFreeShip.amounts.shippingFee, 0);
    assert.equal(sellerFreeShip.amounts.netShippingFee, 0);
  });

  it('parses real checkout-service preview shops[] using shop_total, gross/net shipping, carrier, and estimate', () => {
    const items = [
      { id: 'i1', shop_id: 'shop-a', shopName: 'Shop A', price: 500000, quantity: 1 },
      { id: 'i2', shop_id: 'shop-b', shopName: 'Shop B', price: 300000, quantity: 1 },
      { id: 'i3', shop_id: 'shop-c', shopName: 'Shop C', price: 200000, quantity: 1 },
    ];
    const realPreviewShape = {
      quote_token: 'qt-real',
      expires_at: '2099-01-01T00:00:00Z',
      summary: {
        subtotal: 1000000,
        shipping_fee: 55000,
        gross_shipping_fee: 55000,
        net_shipping_fee: 33000,
        total_shipping_fee: 33000,
        shop_discount: 0,
        platform_discount: 0,
        freeship_discount: 22000,
        discount: 22000,
        tax: 0,
        grand_total: 1033000,
        currency: 'VND',
      },
      shops: [
        {
          shop_id: 'shop-a',
          shop_name: 'Shop A',
          cod_enabled: true,
          carrier: 'MOCK',
          estimate: { min_days: 1, max_days: 2 },
          subtotal: 500000,
          shipping_fee: 25000,
          gross_shipping_fee: 25000,
          freeship_discount: 10000,
          net_shipping_fee: 15000,
          shop_discount: 0,
          platform_discount: 0,
          discount: 10000,
          shop_total: 515000,
        },
        {
          shop_id: 'shop-b',
          shop_name: 'Shop B',
          cod_enabled: true,
          carrier: 'MOCK',
          estimate: { min_days: 1, max_days: 3 },
          subtotal: 300000,
          shipping_fee: 0,
          gross_shipping_fee: 0,
          freeship_discount: 0,
          net_shipping_fee: 0,
          shop_discount: 0,
          platform_discount: 0,
          discount: 0,
          shop_total: 300000,
        },
        {
          shop_id: 'shop-c',
          shop_name: 'Shop C',
          cod_enabled: true,
          carrier: 'MOCK',
          estimate: { min_days: 2, max_days: 4 },
          subtotal: 200000,
          shipping_fee: 30000,
          gross_shipping_fee: 30000,
          freeship_discount: 12000,
          net_shipping_fee: 18000,
          shop_discount: 0,
          platform_discount: 0,
          discount: 12000,
          shop_total: 218000,
        },
      ],
    };

    const normalizedPreview = normalizePreviewSummary(realPreviewShape);
    const breakdown = resolveCheckoutBreakdown({ items, previewSummary: normalizedPreview });
    const groups = groupCheckoutItemsBySubOrder(items, breakdown.shops);

    assert.equal(groups.every((g) => g.hasServerShippingFee), true);
    assert.deepEqual(groups.map((g) => g.grossShippingFee), [25000, 0, 30000]);
    assert.deepEqual(groups.map((g) => g.netShippingFee), [15000, 0, 18000]);
    assert.deepEqual(groups.map((g) => g.grandTotal), [515000, 300000, 218000]);
    assert.equal(groups[0].carrier, 'MOCK');
    assert.deepEqual(groups[0].estimate, { min_days: 1, max_days: 2 });
    assert.equal(groups.reduce((s, g) => s + g.netShippingFee, 0), 33000);
    assert.equal(groups.reduce((s, g) => s + g.grandTotal, 0), breakdown.grandTotal);
    assert.equal(normalizedPreview.gross_shipping_fee, 55000);
    assert.equal(normalizedPreview.net_shipping_fee, 33000);
    assert.equal(normalizedPreview.total_shipping_fee, 33000);
    assert.equal(breakdown.netShippingFee, 33000);
  });

  it('Batch 1 F-06/F-07/F-08/F-12: empty string shipping_fee, missing subtotal, full freeship, and multi-order checkout submit', async () => {
    const emptyFeeBuyer = normalizeOrder({ order_id: 'b-empty', shipping_fee: '', grand_total: 100000 });
    assert.equal(emptyFeeBuyer.amounts.hasShippingFee, false);
    assert.equal(emptyFeeBuyer.amounts.hasSubtotal, false);

    const emptyFeeSeller = normalizeSellerOrder({ order_id: 's-empty', shipping_fee: '', grand_total: 100000 });
    assert.equal(emptyFeeSeller.amounts.hasShippingFee, false);
    assert.equal(emptyFeeSeller.amounts.hasSubtotal, false);

    const fullFreeship = normalizeOrder({
      order_id: 'b-full-fs',
      subtotal: 200000,
      shipping_fee: 25000,
      freeship_discount: 25000,
      grand_total: 200000,
    });
    assert.equal(fullFreeship.amounts.hasShippingFee, true);
    assert.equal(fullFreeship.amounts.shippingFee, 25000);
    assert.equal(fullFreeship.amounts.freeshipDiscount, 25000);
    assert.equal(fullFreeship.amounts.netShippingFee, 0);

    const { executeCheckoutSubmit } = await import(
      '../apps/buyer/src/features/checkout/utils/checkoutSubmission.js'
    );
    const { createCheckoutAttemptTracker } = await import(
      '../apps/buyer/src/features/checkout/utils/checkoutIdempotency.js'
    );
    let notice = null;
    const result = await executeCheckoutSubmit({
      submittingRef: { current: false },
      items: [
        { item_id: 'i1', price: 300000, quantity: 1 },
        { item_id: 'i2', price: 200000, quantity: 1 },
      ],
      canFetchAccountData: true,
      sessionId: 'buyer-1',
      selectedAddress: { id: 'addr-1' },
      isMockModeFn: () => false,
      cartId: 'cart-1',
      paymentMethod: 'VNPAY QR',
      total: 530000,
      effectiveShippingFee: 30000,
      quoteToken: 'qt-valid',
      quoteExpiresAt: '2099-01-01T00:00:00Z',
      idempotencyTracker: createCheckoutAttemptTracker(),
      setPendingPaymentNotice: (v) => { notice = v; },
      setCheckoutError: () => {},
      orderApi: {
        createOrder: async () => ({
          data: {
            data: {
              checkout_group_id: 'cg-multi-1',
              orders: [
                { order_id: 'ord-1', order_number: 'TC-1', shop_id: 's1', status: 'PENDING_PAYMENT' },
                { order_id: 'ord-2', order_number: 'TC-2', shop_id: 's2', status: 'PENDING_PAYMENT' },
              ],
              payment_next_action: { type: 'RETRY_LATER' },
            },
          },
        }),
      },
    });
    assert.equal(result.status, 'RETRY_LATER');
    assert.equal(result.checkoutGroupId, 'cg-multi-1');
    assert.equal(result.orders.length, 2);
    assert.equal(notice.orders.length, 2);
    assert.match(notice.message, /TC-1/);
    assert.match(notice.message, /TC-2/);
  });
});
