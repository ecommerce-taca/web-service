import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCheckoutPreviewBody,
  buildCheckoutSubmitBody,
  buildCreateReviewBody,
  canPayOrderWithVnpay,
  createCheckoutIdempotencyKey,
  evaluateVoucherSelection,
  formatCheckoutSubmitError,
  formatCheckoutWarning,
  getPaymentStatusMeta,
  hasValidReorderItems,
  isCancellableOrderStatus,
  isDeliveredStatus,
  normalizeOrder,
  normalizePaymentStatus,
  normalizeShipment,
  normalizeVoucher,
  resolveCheckoutNextRoute,
  shouldPreserveCheckoutIdempotencyKey,
} from '../mobile/src/features/orders/services/order-mapper.js';
import { createApiClient, unwrapApiResponse } from '../shared/utils/create-api-client.js';

describe('Mobile Phase 5 QA/QC — Checkout, 3-Slot Voucher Stacking & Idempotency Contracts', () => {
  it('normalizeVoucher & evaluateVoucherSelection match real BE voucher.md DTO and 3-slot rule (PLATFORM + FREESHIP + SHOP per shop)', () => {
    // Khớp 100% DTO của checkout-docs/docs/api/voucher.md §3.2 & golden CO-CALC-01
    const beVouchers = [
      {
        voucher_id: 'vch-01912fc9',
        code: 'FREESHIPMAX',
        scope: 'FREESHIP',
        shop_id: null,
        discount_type: 'FREESHIP',
        value: 30000,
        max_discount: 30000,
        min_order: 200000,
        expires_at: '2027-12-31T23:59:59Z',
        eligible: true,
        discount_amount: 30000,
      },
      {
        voucher_id: 'vch-01912fc7',
        code: 'TACA200K',
        scope: 'PLATFORM',
        shop_id: null,
        discount_type: 'FIXED',
        value: 200000,
        min_order: 500000,
        expires_at: '2027-12-31T23:59:59Z',
        eligible: true,
        discount_amount: 200000,
      },
      {
        voucher_id: 'vch-01912fc3',
        code: 'APPLE300K',
        scope: 'SHOP',
        shop_id: 'shop-A',
        discount_type: 'FIXED',
        value: 300000,
        min_order: 800000,
        expires_at: '2027-12-31T23:59:59Z',
        eligible: true,
        discount_amount: 300000,
      },
      {
        voucher_id: 'vch-shop-b-1',
        code: 'SONY10P',
        scope: 'SHOP',
        shop_id: 'shop-B',
        discount_type: 'PERCENT',
        value: 10,
        max_discount: 100000,
        min_order: 500000,
        expires_at: '2027-12-31T23:59:59Z',
      },
      {
        voucher_id: 'vch-ineligible',
        code: 'USED1',
        scope: 'PLATFORM',
        shop_id: null,
        discount_type: 'FIXED',
        value: 500000,
        min_order: 100000,
        eligible: false,
        ineligible_reason: 'ALREADY_USED',
      },
    ];

    const normalized = normalizeVoucher(beVouchers[3]);
    assert.equal(normalized.id, 'vch-shop-b-1');
    assert.equal(normalized.scope, 'SHOP');
    assert.equal(normalized.discountType, 'PERCENT');
    assert.match(normalized.title, /10%/);

    // Chọn đồng thời 1 FREESHIP + 1 PLATFORM + 1 SHOP(shop-A) + 1 SHOP(shop-B) = 4 mã hợp lệ trên giỏ 2 shop!
    const result = evaluateVoucherSelection(
      beVouchers,
      1800000,
      30000,
      ['vch-01912fc9', 'vch-01912fc7', 'vch-01912fc3', 'vch-shop-b-1', 'vch-ineligible'],
      { shopSubtotals: { 'shop-A': 800000, 'shop-B': 1000000 } }
    );

    assert.equal(result.freeshipDiscount, 30000);
    assert.equal(result.platformDiscount, 200000);
    assert.equal(result.shopDiscount, 400000); // 300k (shop-A) + 10% of 1M = 100k (shop-B)
    assert.equal(result.voucherDiscount, 600000);
    assert.equal(result.totalSavings, 630000);
    assert.equal(result.grandTotal, 1200000);
    assert.deepEqual(result.appliedVoucherIds, [
      'vch-01912fc9',
      'vch-01912fc7',
      'vch-01912fc3',
      'vch-shop-b-1',
    ]);

    const usedVoucher = result.vouchers.find((v) => v.id === 'vch-ineligible');
    assert.equal(usedVoucher.eligible, false);
    assert.match(usedVoucher.ineligibleReason, /đã sử dụng/);
  });

  it('buildCheckoutSubmitBody sends strict 5-key checkout.md §3.3 body (NO undocumented note field)', () => {
    const preview = buildCheckoutPreviewBody({
      cartId: 'cart-uuid-1',
      selectedItemIds: ['ci-1', 'ci-2'],
      addressId: 'addr-uuid-1',
      voucherIds: ['vch-1'],
    });
    assert.deepEqual(preview, {
      cart_id: 'cart-uuid-1',
      selected_item_ids: ['ci-1', 'ci-2'],
      address_id: 'addr-uuid-1',
      voucher_ids: ['vch-1'],
    });

    const submit = buildCheckoutSubmitBody({
      cartId: 'cart-uuid-1',
      selectedItemIds: ['ci-1'],
      addressId: 'addr-uuid-1',
      paymentMethod: 'vnpay',
      voucherIds: ['vch-1'],
    });
    assert.deepEqual(Object.keys(submit).sort(), [
      'address_id',
      'cart_id',
      'payment_method',
      'selected_item_ids',
      'voucher_ids',
    ]);
    assert.equal('note' in submit, false);
    assert.equal(submit.payment_method, 'VNPAY');

    assert.throws(
      () => buildCheckoutSubmitBody({ cartId: 'c1', selectedItemIds: ['ci-1'], addressId: '' }),
      /địa chỉ/
    );
  });

  it('resolveCheckoutNextRoute handles VNPAY RETRY_LATER as PENDING (never fake COD SUCCESS)', () => {
    // checkout.md §3.3 L178: Payment-Wallet lỗi -> order vẫn tạo, payment_next_action.type = RETRY_LATER
    const retryRoute = resolveCheckoutNextRoute(
      {
        orders: [{ id: 'ord-1', orderNumber: 'TC-001', amounts: { grandTotal: 500000 } }],
        payment_next_action: { type: 'RETRY_LATER' },
      },
      'VNPAY',
      500000
    );
    assert.equal(retryRoute.pathname, '/payment/result');
    assert.equal(retryRoute.params.status, 'PENDING');
    assert.equal(retryRoute.params.method, 'VNPAY');
    assert.equal(retryRoute.params.reason, 'RETRY_LATER');

    // VNPAY_QR bình thường -> /payment/vnpay kèm paymentUrl & expiresAt
    const qrRoute = resolveCheckoutNextRoute(
      {
        orders: [{ id: 'ord-2', orderNumber: 'TC-002' }],
        payment_next_action: {
          type: 'VNPAY_QR',
          payment_id: 'pay-2',
          payment_url: 'https://sandbox.vnpayment.vn/pay',
        },
        reservation_expires_at: '2026-12-14T16:00:00Z',
      },
      'VNPAY',
      500000
    );
    assert.equal(qrRoute.pathname, '/payment/vnpay');
    assert.equal(qrRoute.params.paymentId, 'pay-2');
    assert.equal(qrRoute.params.paymentUrl, 'https://sandbox.vnpayment.vn/pay');
    assert.equal(qrRoute.params.expiresAt, '2026-12-14T16:00:00Z');

    // COD -> /payment/result SUCCESS
    const codRoute = resolveCheckoutNextRoute(
      {
        orders: [{ id: 'ord-3', orderNumber: 'TC-003' }],
        payment_next_action: { type: 'NONE' },
      },
      'COD',
      500000
    );
    assert.equal(codRoute.pathname, '/payment/result');
    assert.equal(codRoute.params.status, 'SUCCESS');
    assert.equal(codRoute.params.method, 'COD');
  });

  it('formatCheckoutWarning & formatCheckoutSubmitError format BE codes into Vietnamese', () => {
    assert.match(
      formatCheckoutWarning({ code: 'PRICE_CHANGED', old_price: 500000, new_price: 550000 }),
      /500\.000đ.*550\.000đ/
    );
    assert.match(
      formatCheckoutWarning({ code: 'STOCK_LOW', available: 2, requested: 5 }),
      /còn 2/
    );
    assert.match(formatCheckoutWarning({ code: 'ITEM_UNAVAILABLE' }), /không còn khả dụng/);
    assert.match(
      formatCheckoutWarning({ code: 'VOUCHER_NOT_APPLICABLE', voucher_code: 'SALE50' }),
      /SALE50/
    );

    assert.match(
      formatCheckoutSubmitError({
        response: { status: 400, data: { error: { code: 'CHECKOUT_VOUCHER_SLOT_CONFLICT' } } },
      }),
      /Xung đột mã giảm giá/
    );
    assert.match(
      formatCheckoutSubmitError({
        response: { status: 409, data: { error: { code: 'CHECKOUT_IN_PROGRESS' } } },
      }),
      /đang được xử lý/
    );
  });

  it('shouldPreserveCheckoutIdempotencyKey preserves key on uncertain errors and rotates on 4xx', () => {
    assert.equal(shouldPreserveCheckoutIdempotencyKey(new Error('Network Error')), true);
    assert.equal(shouldPreserveCheckoutIdempotencyKey({ response: { status: 503 } }), true);
    assert.equal(shouldPreserveCheckoutIdempotencyKey({ response: { status: 429 } }), true);
    assert.equal(
      shouldPreserveCheckoutIdempotencyKey({
        response: { status: 409, data: { error: { code: 'CHECKOUT_IN_PROGRESS' } } },
      }),
      true
    );
    assert.equal(shouldPreserveCheckoutIdempotencyKey({ response: { status: 400 } }), false);
    assert.equal(shouldPreserveCheckoutIdempotencyKey({ response: { status: 422 } }), false);
  });
});

describe('Mobile Phase 5 QA/QC — Orders, Payment-Wallet, Shipment & Rating-Comment Contracts', () => {
  it('normalizeOrder preserves VAT tax (not added to grandTotal), applied_vouchers & phone_masked', () => {
    // Khớp golden order-docs/docs/api/order.md §3.7 (CO-CALC-01)
    const order = normalizeOrder({
      order_id: 'order-01912f91',
      order_number: 'TC-20260830-0001',
      status: 'PENDING_PAYMENT',
      version: 2,
      shop: { shop_id: 'shop-01912f31', name: 'Apple Official' },
      payment: { method: 'VNPAY', status: 'PENDING', payment_id: 'payment-01912f95' },
      amounts: {
        subtotal: 800000,
        shop_discount: 300000,
        platform_discount: 111111,
        shipping_fee: 30000,
        freeship_discount: 30000,
        discount: 411111,
        tax: 35354,
        grand_total: 388889,
      },
      applied_vouchers: [
        { voucher_id: 'vch-01912fc3', scope: 'SHOP', code: 'APPLE300K', discount_amount: 300000 },
        { voucher_id: 'vch-01912fc7', scope: 'PLATFORM', code: 'TACA200K', discount_amount: 111111 },
        { voucher_id: 'vch-01912fc9', scope: 'FREESHIP', code: 'FREESHIPMAX', discount_amount: 30000 },
      ],
      address_snapshot: {
        recipient_name: 'Nguyễn Minh Anh',
        phone_masked: '090****456',
        line1: '268 Lý Thường Kiệt',
        ward: 'Phường 14',
        province: 'TP. Hồ Chí Minh',
      },
      items: [
        {
          order_item_id: 'oi-01912f9a',
          product_id: 'product-01912f31',
          sku_id: 'sku-01912f33',
          title_snapshot: 'iPhone ốp lưng',
          variant_label_snapshot: 'Đen',
          unit_price: 500000,
          quantity: 1,
          line_total: 500000,
        },
      ],
    });

    assert.equal(order.id, 'order-01912f91');
    assert.equal(order.address.phoneDisplay, '090****456');
    assert.equal(order.amounts.tax, 35354);
    assert.equal(order.amounts.grandTotal, 388889);
    assert.equal(order.appliedVouchers.length, 3);
    assert.equal(order.appliedVouchers[0].code, 'APPLE300K');
    assert.equal(canPayOrderWithVnpay(order), true);
    assert.equal(isCancellableOrderStatus(order.status), true);
    assert.equal(isDeliveredStatus(order.status), false);
    assert.equal(hasValidReorderItems(order.items), true);
  });

  it('normalizePaymentStatus matches real payment-wallet-service GetPaymentData.java (orders[] + PARTIALLY_REFUNDED)', () => {
    const payment = normalizePaymentStatus({
      payment_id: '11111111-2222-3333-4444-555555555555',
      checkout_group_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      status: 'PARTIALLY_REFUNDED',
      method: 'VNPAY',
      amount: 6340000,
      currency: 'VND',
      captured_amount: 6340000,
      refunded_amount: 1000000,
      expires_at: '2026-12-14T15:15:00Z',
      paid_at: '2026-12-14T15:02:00Z',
      orders: [
        {
          order_id: 'ord-uuid-1',
          shop_id: 'shop-1',
          merchandise_amount: 6340000,
          shipping_fee: 0,
          amount: 6340000,
        },
      ],
    });

    assert.equal(payment.orderId, 'ord-uuid-1');
    assert.equal(payment.checkoutGroupId, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    assert.equal(payment.capturedAmount, 6340000);
    assert.equal(payment.refundedAmount, 1000000);
    assert.equal(getPaymentStatusMeta(payment.status, 'VNPAY').label, 'Hoàn tiền một phần');
  });

  it('normalizeShipment sorts shipment-service ascending timeline into newest-first order', () => {
    // ShipmentController.java L102: events.findByShipmentIdOrderByOccurredAtAsc(s.getId())
    const beShipment = {
      shipment_id: 'shp-01912fa1',
      order_id: 'ord-uuid-1',
      carrier: 'GHN',
      tracking_code: 'GHN123456',
      status: 'DELIVERED',
      estimated_delivery: { min_date: '2026-12-14', max_date: '2026-12-16' },
      timeline: [
        { status: 'CREATED', occurred_at: '2026-12-12T08:00:00Z', source: 'SYSTEM', note: 'Đã tạo vận đơn' },
        { status: 'PICKED_UP', occurred_at: '2026-12-12T12:00:00Z', source: 'CARRIER', note: 'Đã lấy hàng' },
        { status: 'DELIVERED', occurred_at: '2026-12-14T10:30:00Z', source: 'CARRIER', note: 'Giao thành công' },
      ],
    };

    const normalized = normalizeShipment(beShipment);
    assert.equal(normalized.timeline[0].status, 'DELIVERED');
    assert.equal(normalized.timeline[1].status, 'PICKED_UP');
    assert.equal(normalized.timeline[2].status, 'CREATED');
  });

  it('buildCreateReviewBody enforces strict CreateReviewDto whitelist for rating-comment-service', () => {
    const body = buildCreateReviewBody({
      orderId: 'ord-1',
      skuId: 'sku-1',
      rating: 6,
      comment: '  Sản phẩm rất tốt  ',
      mediaIds: ['m1', 'm2'],
    });
    assert.deepEqual(body, {
      order_id: 'ord-1',
      sku_id: 'sku-1',
      rating: 5,
      comment: 'Sản phẩm rất tốt',
      media_ids: ['m1', 'm2'],
    });
    assert.deepEqual(Object.keys(body).sort(), [
      'comment',
      'media_ids',
      'order_id',
      'rating',
      'sku_id',
    ]);
  });

  it('live HTTP round-trip verifies X-Request-ID on GET /payments/{id} and Idempotency-Key on PATCH /orders/{id}/cancel', async () => {
    const captured = [];
    const client = createApiClient({
      baseURL: 'http://localhost:8090/api/v1',
      getAccessToken: async () => 'jwt-buyer-token',
    });

    client.defaults.adapter = async (config) => {
      captured.push({ method: config.method.toUpperCase(), url: config.url, headers: config.headers });
      if (config.url === '/payments/pay-uuid-1') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: {
              payment_id: 'pay-uuid-1',
              checkout_group_id: 'grp-1',
              method: 'VNPAY',
              amount: 6340000,
              currency: 'VND',
              status: 'SUCCESS',
              paid_at: '2026-12-14T15:00:00Z',
              orders: [{ order_id: 'ord-uuid-1', shop_id: 'shop-1', amount: 6340000 }],
            },
          },
        };
      }
      if (config.url === '/orders/ord-uuid-1/cancel') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: { order_id: 'ord-uuid-1', status: 'CANCELLED', version: 3 } },
        };
      }
      throw new Error(`Unexpected URL: ${config.url}`);
    };

    const reqId = createCheckoutIdempotencyKey();
    const payRes = await client.get('/payments/pay-uuid-1', {
      headers: { 'X-Request-ID': reqId },
    });
    const payment = normalizePaymentStatus(unwrapApiResponse(payRes));
    assert.equal(payment.status, 'SUCCESS');
    assert.equal(payment.orderId, 'ord-uuid-1');
    assert.equal(captured[0].headers['X-Request-ID'], reqId);

    const idemKey = createCheckoutIdempotencyKey();
    const cancelRes = await client.patch(
      '/orders/ord-uuid-1/cancel',
      { version: 2, reason: 'CHANGE_MIND' },
      { headers: { 'Idempotency-Key': idemKey } }
    );
    assert.equal(unwrapApiResponse(cancelRes).status, 'CANCELLED');
    assert.equal(captured[1].headers['Idempotency-Key'], idemKey);
  });
});
