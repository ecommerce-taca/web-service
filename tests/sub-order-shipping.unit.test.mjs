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
});
