import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isStockUnavailable,
  normalizeCatalogCard,
  normalizePublicShop,
  normalizeRemoteProductDetail,
  normalizeSearchItem,
} from '../mobile/src/features/home/services/catalog-mapper.js';
import {
  canBuyerConfirmDelivery,
  formatCheckoutWarning,
  isBlockingCheckoutWarning,
  normalizeOrder,
  resolveCheckoutNextRoute,
} from '../mobile/src/features/orders/services/order-mapper.js';
import { groupCheckoutItemsBySubOrder } from '../shared/utils/shipment.js';
import { lookupBusinessError } from '../shared/utils/error-registry.js';
import { getAuthErrorMessage } from '../mobile/src/features/auth/utils/auth-error.js';
import {
  buildRecommendationQueryParams,
  createTelemetryDeduper,
  mergeHydratedRecommendations,
  sanitizeTelemetryEvent,
} from '../mobile/src/features/recommendations/utils/recommendation-helpers.js';

describe('Mobile Wave 1 — BE & Web Parity Fixes', () => {
  it('normalizeSearchItem maps price_min, in_stock=false, sales_count, status, categoryId, shopId', () => {
    const item = normalizeSearchItem({
      product_id: 'prod-1',
      name: 'Tai nghe Sony WH-1000XM5',
      price_min: 6490000,
      price_max: 7990000,
      in_stock: false,
      sales_count: 142,
      rating_avg: 4.9,
      rating_count: 38,
      category_id: 'cat-audio',
      shop_id: 'shop-sony',
      shop_name: 'Sony Official',
      is_official: true,
      status: 'ACTIVE',
    });

    assert.equal(item.id, 'prod-1');
    assert.equal(item.price, 6490000);
    assert.equal(item.originalPrice, 7990000);
    assert.equal(item.stockStatus, 'OUT_OF_STOCK');
    assert.equal(item.stock, 0);
    assert.equal(item.soldCount, 142);
    assert.equal(item.reviewCount, 38);
    assert.equal(item.categoryId, 'cat-audio');
    assert.equal(item.shopId, 'shop-sony');
    assert.equal(item.isOfficial, true);
    assert.equal(item.status, 'ACTIVE');
  });

  it('normalizeCatalogCard preserves price_min, status, and categoryId', () => {
    const card = normalizeCatalogCard({
      id: 'prod-2',
      name: 'Bàn phím cơ',
      price_min: 1200000,
      price_max: 1500000,
      status: 'DRAFT',
      category_id: 'cat-kb',
    });

    assert.equal(card.price, 1200000);
    assert.equal(card.originalPrice, 1500000);
    assert.equal(card.status, 'DRAFT');
    assert.equal(card.categoryId, 'cat-kb');
  });

  it('normalizeCatalogCard does NOT mark IN_STOCK products as out-of-stock when available_qty_snapshot is omitted by BE list API', () => {
    const inStockCard = normalizeCatalogCard({
      product_id: 'prod-in-stock',
      title: 'Ổ cắm thông minh TP-Link Tapo P110',
      price: { base_price: 250000, sale_price: 210000 },
      stock_display: { status: 'IN_STOCK', as_of: '2026-12-27T10:31:13.288Z' },
    });

    assert.equal(inStockCard.stock, null);
    assert.equal(inStockCard.stockStatus, 'IN_STOCK');
    assert.equal(
      isStockUnavailable({ stock: inStockCard.stock, stockStatus: inStockCard.stockStatus }),
      false
    );

    const oosCard = normalizeCatalogCard({
      product_id: 'prod-oos',
      title: 'Sản phẩm hết hàng',
      stock_display: { status: 'OUT_OF_STOCK', as_of: '2026-12-27T10:31:13.288Z' },
    });
    assert.equal(oosCard.stock, 0);
    assert.equal(
      isStockUnavailable({ stock: oosCard.stock, stockStatus: oosCard.stockStatus }),
      true
    );
  });

  it('normalizeRemoteProductDetail and normalizePublicShop preserve owner_user_id for Buyer-Seller chat', () => {
    const detail = normalizeRemoteProductDetail({
      id: 'prod-3',
      name: 'Áo khoác gió',
      status: 'INACTIVE',
      category_id: 'cat-fashion',
      shop: {
        id: 'shop-1',
        name: 'Coolmate',
        owner_user_id: 'seller-uuid-99',
      },
      skus: [{ sku_id: 'sku-1', price: 299000 }],
    });

    assert.equal(detail.status, 'INACTIVE');
    assert.equal(detail.categoryId, 'cat-fashion');
    assert.equal(detail.shop.owner_user_id, 'seller-uuid-99');
    assert.equal(detail.shop.seller_user_id, 'seller-uuid-99');

    const shop = normalizePublicShop({
      id: 'shop-1',
      name: 'Coolmate',
      seller_user_id: 'seller-uuid-88',
    });
    assert.equal(shop.owner_user_id, 'seller-uuid-88');
    assert.equal(shop.seller_user_id, 'seller-uuid-88');
  });

  it('resolveCheckoutNextRoute forwards orderNumber, qrPayload, and payment_next_action.expires_at to VNPAY screen', () => {
    const route = resolveCheckoutNextRoute(
      {
        checkout_group_id: 'grp-1',
        reservation_expires_at: '2027-01-02T15:00:00Z',
        orders: [
          {
            id: 'ord-uuid-1',
            orderNumber: 'TC-2027-0001',
            amounts: { grandTotal: 550000 },
          },
        ],
        payment_next_action: {
          type: 'VNPAY_QR',
          payment_id: 'pay-uuid-1',
          payment_url: '',
          qr_payload: '000201010212VNPAYQRDATA',
          expires_at: '2027-01-02T15:15:00Z',
        },
      },
      'VNPAY',
      550000
    );

    assert.equal(route.pathname, '/payment/vnpay');
    assert.equal(route.params.paymentId, 'pay-uuid-1');
    assert.equal(route.params.orderNumber, 'TC-2027-0001');
    assert.equal(route.params.qrPayload, '000201010212VNPAYQRDATA');
    assert.equal(route.params.expiresAt, '2027-01-02T15:15:00Z');
  });

  it('getAuthErrorMessage maps context-specific 401/409 auth errors cleanly', () => {
    const err401 = { response: { status: 401, data: {} } };
    const err409 = { response: { status: 409, data: {} } };

    assert.match(getAuthErrorMessage(err401, 'signin'), /mật khẩu không chính xác/i);
    assert.match(getAuthErrorMessage(err401, 'verify'), /mã xác thực không hợp lệ/i);
    assert.match(getAuthErrorMessage(err409, 'signup'), /đã tồn tại/i);
    assert.match(getAuthErrorMessage(err409, 'verify'), /đã được xác thực/i);
  });
});

describe('Mobile Wave 2 — AI Recommendations & Telemetry Helpers', () => {
  it('buildRecommendationQueryParams validates placements, requires seed_sku on PDP, and caps cart_skus at 20', () => {
    assert.equal(buildRecommendationQueryParams({ placement: 'UNKNOWN' }), null);
    assert.equal(buildRecommendationQueryParams({ placement: 'PDP', seedSku: '' }), null);

    const pdpParams = buildRecommendationQueryParams({
      placement: 'pdp',
      seedSku: 'sku-100',
      categoryId: 'cat-1',
      limit: 80,
    });
    assert.deepEqual(pdpParams, {
      placement: 'PDP',
      limit: 50,
      offset: 0,
      seed_sku: 'sku-100',
      category_id: 'cat-1',
    });

    const cartSkus = Array.from({ length: 25 }, (_, i) => `sku-${i + 1}`);
    const cartParams = buildRecommendationQueryParams({
      placement: 'CART',
      cartSkus: [...cartSkus, 'sku-1'],
      limit: 6,
    });
    assert.equal(cartParams.placement, 'CART');
    assert.equal(cartParams.cart_skus.split(',').length, 20);
  });

  it('mergeHydratedRecommendations enforces catalog truth, preserves rank order, and filters unavailable/excluded items', () => {
    const merged = mergeHydratedRecommendations({
      recItems: [
        { product_id: 'p-seed', sku_id: 's-seed', rank: 1, reason_code: 'TRENDING_NOW' },
        { product_id: 'p-oos', sku_id: 's-oos', rank: 2, reason_code: 'TRENDING_NOW' },
        { product_id: 'p-draft', sku_id: 's-draft', rank: 3, reason_code: 'BUDGET_MATCH' },
        {
          product_id: 'p-good-2',
          sku_id: 's-good-2',
          rank: 4,
          reason_code: 'FREQUENTLY_BOUGHT_TOGETHER',
        },
        {
          product_id: 'p-good-1',
          sku_id: 's-good-1',
          rank: 5,
          reason_code: 'SIMILAR_RECENT_VIEW',
        },
      ],
      catalogCards: [
        { id: 'p-seed', name: 'Seed', price: 100000, status: 'ACTIVE', stock: 5 },
        { id: 'p-oos', name: 'OOS', price: 100000, status: 'ACTIVE', stockStatus: 'OUT_OF_STOCK', stock: 0 },
        { id: 'p-draft', name: 'Draft', price: 100000, status: 'DRAFT', stock: 5 },
        {
          id: 'p-good-1',
          name: 'Product 1',
          price: 250000,
          status: 'ACTIVE',
          stock: 10,
          categoryId: 'cat-a',
          shopId: 'shop-a',
        },
        {
          id: 'p-good-2',
          name: 'Product 2',
          price: 350000,
          status: 'ACTIVE',
          stock: 7,
          categoryId: 'cat-b',
          shopId: 'shop-b',
        },
      ],
      excludeProductIds: ['p-seed'],
      limit: 6,
    });

    assert.equal(merged.length, 2);
    assert.equal(merged[0].id, 'p-good-2');
    assert.equal(merged[0]._recMeta.rankPosition, 4);
    assert.equal(merged[0]._recMeta.reasonLabel, 'Thường được mua cùng');
    assert.equal(merged[1].id, 'p-good-1');
    assert.equal(merged[1]._recMeta.skuId, 's-good-1');
  });

  it('sanitizeTelemetryEvent validates required fields and strips unknown keys', () => {
    assert.equal(sanitizeTelemetryEvent({ event_type: 'INVALID', sku_id: 's1' }), null);
    assert.equal(sanitizeTelemetryEvent({ event_type: 'CLICK', sku_id: '' }), null);

    const event = sanitizeTelemetryEvent({
      event_type: 'click',
      sku_id: 'sku-99',
      product_id: 'prod-99',
      placement: 'home',
      request_id: 'req-123',
      rank_position: 2,
      dwell_time_sec: 4.567,
      extra_forbidden_field: 'should-strip',
    });

    assert.equal(event.event_type, 'CLICK');
    assert.equal(event.sku_id, 'sku-99');
    assert.equal(event.product_id, 'prod-99');
    assert.equal(event.placement, 'HOME');
    assert.equal(event.request_id, 'req-123');
    assert.equal(event.rank_position, 2);
    assert.equal(event.dwell_time_sec, 4.57);
    assert.ok(event.event_id);
    assert.ok(event.occurred_at);
    assert.equal('extra_forbidden_field' in event, false);
  });

  it('createTelemetryDeduper prevents duplicate impressions and evicts oldest entry at capacity', () => {
    const deduper = createTelemetryDeduper(2);
    assert.equal(deduper.checkAndMark('k1'), true);
    assert.equal(deduper.checkAndMark('k1'), false);
    assert.equal(deduper.checkAndMark('k2'), true);
    assert.equal(deduper.checkAndMark('k3'), true);
    assert.equal(deduper.has('k1'), false);
    assert.equal(deduper.checkAndMark('k1'), true);
  });
});

describe('Mobile Wave 3 — Latest BE/Web Production Parity (PR #172/#173, Order #15/#16/#17, Checkout #16)', () => {
  it('canBuyerConfirmDelivery enables button only when order is SHIPPED and carrier reported DELIVERED', () => {
    assert.equal(
      canBuyerConfirmDelivery({ status: 'SHIPPED', shipment: { status: 'DELIVERED' } }),
      true
    );
    assert.equal(
      canBuyerConfirmDelivery(
        { status: 'SHIPPED', shipment: { status: 'IN_TRANSIT' } },
        { status: 'DELIVERED' }
      ),
      true
    );
    assert.equal(
      canBuyerConfirmDelivery({ status: 'SHIPPED', shipment: { status: 'IN_TRANSIT' } }),
      false
    );
    assert.equal(
      canBuyerConfirmDelivery({ status: 'DELIVERED', shipment: { status: 'DELIVERED' } }),
      false
    );
    assert.equal(
      canBuyerConfirmDelivery({ status: 'PROCESSING', shipment: { status: 'DELIVERED' } }),
      false
    );
  });

  it('resolveCheckoutNextRoute uses payment_next_action.amount for multi-order VNPAY and never fabricates single-order fallback', () => {
    const multiWithGroupTotal = resolveCheckoutNextRoute(
      {
        checkout_group_id: 'grp-multi-1',
        orders: [
          { id: 'ord-1', orderNumber: 'TC-001', amounts: { grandTotal: 200000 } },
          { id: 'ord-2', orderNumber: 'TC-002', amounts: { grandTotal: 300000 } },
        ],
        payment_next_action: {
          type: 'VNPAY_QR',
          payment_id: 'pay-grp-1',
          amount: 500000,
          payment_url: 'https://sandbox.vnpayment.vn/pay',
        },
      },
      'VNPAY',
      200000
    );

    assert.equal(multiWithGroupTotal.pathname, '/payment/vnpay');
    assert.equal(multiWithGroupTotal.params.amount, '500000');
    const parsedOrders = JSON.parse(multiWithGroupTotal.params.ordersJson);
    assert.equal(parsedOrders.length, 2);

    const multiWithoutAmount = resolveCheckoutNextRoute(
      {
        checkout_group_id: 'grp-multi-2',
        orders: [
          { id: 'ord-1', orderNumber: 'TC-001', amounts: { grandTotal: 200000 } },
          { id: 'ord-2', orderNumber: 'TC-002', amounts: { grandTotal: 300000 } },
        ],
        payment_next_action: {
          type: 'VNPAY_QR',
          payment_id: 'pay-grp-2',
          payment_url: 'https://sandbox.vnpayment.vn/pay',
        },
      },
      'VNPAY',
      200000
    );
    assert.equal(multiWithoutAmount.params.amount, '');
  });

  it('normalizeOrder avoids double-subtracting bundled freeship_discount and preserves shipment + owner_user_id', () => {
    const normalized = normalizeOrder({
      order_id: 'ord-100',
      order_number: 'TC-100',
      checkout_group_id: 'grp-100',
      status: 'SHIPPED',
      shop: {
        shop_id: 'shop-1',
        shop_name: 'Shop Alpha',
        owner_user_id: 'seller-owner-1',
      },
      payment: {
        method: 'VNPAY',
        status: 'SUCCESS',
        payment_id: 'pay-100',
        amount: 500000,
      },
      shipment: {
        shipment_id: 'ship-100',
        status: 'DELIVERED',
        carrier: 'GHN',
        tracking_code: 'GHN12345',
        delivered_at: '2027-01-02T10:00:00Z',
      },
      amounts: {
        subtotal: 200000,
        shipping_fee: 30000,
        freeship_discount: 30000,
        shop_discount: 20000,
        platform_discount: 0,
        discount: 50000,
      },
    });

    assert.equal(normalized.amounts.goodsDiscount, 20000);
    assert.equal(normalized.amounts.netShippingFee, 0);
    assert.equal(normalized.amounts.grandTotal, 180000);
    assert.equal(normalized.shopOwnerUserId, 'seller-owner-1');
    assert.equal(normalized.payment.amount, 500000);
    assert.equal(normalized.shipment.status, 'DELIVERED');
    assert.equal(normalized.shipment.deliveredAt, '2027-01-02T10:00:00Z');
  });

  it('formatCheckoutWarning handles PARCEL_DATA_MISSING cleanly without leaking raw error code', () => {
    const warning = {
      code: 'PARCEL_DATA_MISSING',
      item_id: 'item-1',
      missing_fields: ['WEIGHT', 'DIMENSIONS'],
    };
    const msg = formatCheckoutWarning(warning, {
      itemsById: { 'item-1': { name: 'Loa Bluetooth' } },
    });
    assert.match(msg, /Loa Bluetooth/);
    assert.match(msg, /khối lượng và kích thước đóng gói/);
    assert.equal(msg.includes('PARCEL_DATA_MISSING'), false);
    assert.equal(isBlockingCheckoutWarning(warning), true);
  });

  it('groupCheckoutItemsBySubOrder and error-registry support latest shipment/checkout contracts', () => {
    const groups = groupCheckoutItemsBySubOrder(
      [
        { id: 'i1', shopId: 's1', shopName: 'Shop 1', price: 100000, quantity: 2 },
        { id: 'i2', shopId: 's2', shopName: 'Shop 2', price: 50000, quantity: 1 },
      ],
      [
        {
          shop_id: 's1',
          shop_name: 'Shop 1',
          carrier: 'GHN',
          estimate: { min_days: 2, max_days: 3 },
          gross_shipping_fee: 30000,
          freeship_discount: 30000,
          net_shipping_fee: 0,
          grand_total: 200000,
        },
      ]
    );

    assert.equal(groups.length, 2);
    assert.equal(groups[0].carrier, 'GHN');
    assert.equal(groups[0].netShippingFee, 0);
    assert.equal(groups[0].hasServerShippingFee, true);
    assert.equal(groups[1].hasServerShippingFee, false);

    assert.ok(lookupBusinessError('ORDER_DELIVERY_NOT_READY')?.message);
    assert.ok(lookupBusinessError('CHECKOUT_PARCEL_DATA_MISSING')?.message);
    assert.ok(lookupBusinessError('CHECKOUT_QUOTE_EXPIRED')?.message);
    assert.ok(lookupBusinessError('SHIPMENT_PARCEL_DATA_MISSING')?.message);
  });

  it('resolveCheckoutNextRoute enforces PR #173 authoritative amount > 0 even for single-order VNPAY', () => {
    const singleWithoutActionAmount = resolveCheckoutNextRoute(
      {
        checkout_group_id: 'grp-single-1',
        orders: [{ id: 'ord-1', orderNumber: 'TC-001', amounts: { grandTotal: 250000 } }],
        payment_next_action: {
          type: 'VNPAY_QR',
          payment_id: 'pay-single-1',
          payment_url: 'https://sandbox.vnpayment.vn/pay',
        },
      },
      'VNPAY',
      250000
    );
    assert.equal(singleWithoutActionAmount.pathname, '/payment/vnpay');
    assert.equal(singleWithoutActionAmount.params.amount, '');
  });

  it('formatCheckoutWarning & isBlockingCheckoutWarning support warning.type payloads and getAuthErrorMessage preserves isUserFacing errors', () => {
    const voucherMsg = formatCheckoutWarning({
      type: 'VOUCHER_NOT_APPLICABLE',
      code: 'SAVE10',
    });
    assert.match(voucherMsg, /SAVE10/);
    assert.match(voucherMsg, /không đủ điều kiện/i);

    assert.equal(
      isBlockingCheckoutWarning({ type: 'PARCEL_DATA_MISSING', missing_fields: ['WEIGHT'] }),
      true
    );

    const clientErr = new Error('Thiết bị chưa cài đặt hoặc cần cập nhật Google Play Services.');
    clientErr.isUserFacing = true;
    assert.equal(
      getAuthErrorMessage(clientErr, 'google'),
      'Thiết bị chưa cài đặt hoặc cần cập nhật Google Play Services.'
    );
  });
});
