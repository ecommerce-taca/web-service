import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import { extractProductCoverUrl } from '../../../../../shared/utils/adapters/product.adapter';
import { mockDelay } from '../../../lib/mock-data';
import { appStorage, STORAGE_KEYS } from '../../../lib/storage';
import {
  buildCheckoutPreviewBody,
  buildCheckoutSubmitBody,
  buildCreateReviewBody,
  createCheckoutIdempotencyKey,
  evaluateVoucherSelection,
  normalizeInvoice,
  normalizeOrder,
  normalizeOrderStatusTimeline,
  normalizePaymentStatus,
  normalizeShipment,
  normalizeVoucher,
} from './order-mapper';

const mobileProductCoverCache = new Map();

// Fixture chuẩn hóa theo MOBILE_UX_BEHAVIOR_SPEC.md (DATA-01)
const DEFAULT_MOCK_VOUCHERS = [
  {
    voucher_id: 'vch-freeship-35',
    code: 'FREESHIP35',
    title: 'Miễn phí vận chuyển tối đa 35.000đ',
    subtitle: 'Đơn từ 300.000đ · Áp dụng toàn sàn',
    scope: 'FREESHIP',
    discount_type: 'FREESHIP',
    value: 35000,
    max_discount: 35000,
    min_order: 300000,
    expires_at: '2027-12-31T23:59:59Z',
  },
  {
    voucher_id: 'vch-taca-1212',
    code: 'TACA1212',
    title: 'Giảm 150.000đ cho đơn từ 2.000.000đ',
    subtitle: 'Voucher Taca Sàn · Áp dụng mọi ngành hàng',
    scope: 'PLATFORM',
    discount_type: 'FIXED',
    value: 150000,
    max_discount: 150000,
    min_order: 2000000,
    expires_at: '2027-12-31T23:59:59Z',
  },
  {
    voucher_id: 'vch-taca-10pct',
    code: 'TACA10P',
    title: 'Giảm 10% tối đa 500.000đ',
    subtitle: 'Đơn từ 5.000.000đ · Thanh toán VNPAY / COD',
    scope: 'PLATFORM',
    discount_type: 'PERCENT',
    value: 10,
    max_discount: 500000,
    min_order: 5000000,
    expires_at: '2027-12-31T23:59:59Z',
  },
  {
    voucher_id: 'vch-shop-audio-100',
    code: 'AUDIO100K',
    title: 'Giảm 100.000đ cho đơn Shop từ 1.000.000đ',
    subtitle: 'Voucher Taca Audio Official · Cộng dồn với Voucher Sàn',
    scope: 'SHOP',
    shop_id: 'shop-taca-audio',
    shop_name: 'Taca Audio Official',
    discount_type: 'FIXED',
    value: 100000,
    min_order: 1000000,
    expires_at: '2027-12-31T23:59:59Z',
  },
];

const DEFAULT_MOCK_ORDERS = [
  {
    order_id: 'ORD-8719',
    order_number: 'ORD-8719',
    status: 'SHIPPED',
    version: 2,
    shop_id: 'shop-anker-vn',
    shop_name: 'Anker Vietnam Flagship',
    payment: {
      method: 'VNPAY',
      status: 'SUCCESS',
      payment_id: 'pay-8719',
      paid_at: '2026-12-13T07:15:00Z',
    },
    amounts: {
      subtotal: 890000,
      shipping_fee: 35000,
      freeship_discount: 35000,
      discount: 0,
      grand_total: 890000,
    },
    address_snapshot: {
      recipient_name: 'Nguyễn Minh Anh',
      phone: '+84909123456',
      detail_address: '268 Lý Thường Kiệt, Phường 14, Quận 10, TP. Hồ Chí Minh',
    },
    items: [
      {
        order_item_id: 'oi-8719-1',
        product_id: 'prod-anker-65w',
        sku_id: 'sku-anker-65w-wht',
        title_snapshot: 'Sạc nhanh Anker Nano 65W GaN II 3 cổng USB-C',
        variant_label_snapshot: 'Trắng · 3 cổng USB-C',
        unit_price_snapshot: 890000,
        quantity: 1,
        line_total: 890000,
        image_url:
          'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?w=400&auto=format&fit=crop&q=80',
      },
    ],
    placed_at: '2026-12-13T07:12:00Z',
  },
  {
    order_id: 'ORD-8502',
    order_number: 'ORD-8502',
    status: 'DELIVERED',
    version: 3,
    shop_id: 'shop-keychron-vn',
    shop_name: 'Keychron Official VN',
    payment: {
      method: 'COD',
      status: 'SUCCESS',
      payment_id: null,
      paid_at: '2026-12-10T10:20:00Z',
    },
    amounts: {
      subtotal: 2190000,
      shipping_fee: 35000,
      freeship_discount: 35000,
      discount: 100000,
      grand_total: 2090000,
    },
    address_snapshot: {
      recipient_name: 'Nguyễn Minh Anh',
      phone: '+84909123456',
      detail_address: '268 Lý Thường Kiệt, Phường 14, Quận 10, TP. Hồ Chí Minh',
    },
    items: [
      {
        order_item_id: 'oi-8502-1',
        product_id: 'prod-keychron-k2-pro',
        sku_id: 'sku-kc-k2pro-brown',
        title_snapshot: 'Bàn phím cơ Keychron K2 Pro QMK/VIA',
        variant_label_snapshot: 'Brown Switch · Nhôm đen',
        unit_price_snapshot: 2190000,
        quantity: 1,
        line_total: 2190000,
        image_url:
          'https://images.unsplash.com/photo-1595225476474-87563907a212?w=400&auto=format&fit=crop&q=80',
      },
    ],
    placed_at: '2026-12-08T09:00:00Z',
  },
];

const readMockOrders = async () => {
  const stored = await appStorage.getJSON(STORAGE_KEYS.MOCK_ORDERS, null);
  if (Array.isArray(stored)) return stored;
  await appStorage.setJSON(STORAGE_KEYS.MOCK_ORDERS, DEFAULT_MOCK_ORDERS);
  return DEFAULT_MOCK_ORDERS;
};

const writeMockOrders = async (list) => {
  await appStorage.setJSON(STORAGE_KEYS.MOCK_ORDERS, list);
  return list;
};

const readMockPayments = async () => {
  const stored = await appStorage.getJSON(STORAGE_KEYS.MOCK_PAYMENTS, {});
  return stored && typeof stored === 'object' ? stored : {};
};

const saveMockPayment = async (paymentId, data) => {
  const current = await readMockPayments();
  current[paymentId] = { ...(current[paymentId] || {}), ...data };
  await appStorage.setJSON(STORAGE_KEYS.MOCK_PAYMENTS, current);
  return current[paymentId];
};

export const orderApi = {
  /**
   * Lấy danh sách voucher khả dụng: GET /api/v1/vouchers (voucher.md §3.2)
   * Truyền `cart_id` và `item_ids` (CSV) khi gọi từ Checkout để BE tính `eligible` & `discount_amount`.
   */
  getAvailableVouchers: async ({ cartId, itemIds } = {}) => {
    if (isMockMode()) {
      await mockDelay(140);
      return DEFAULT_MOCK_VOUCHERS.map(normalizeVoucher);
    }

    try {
      const cleanItemIds = Array.isArray(itemIds)
        ? itemIds.map((id) => String(id || '').trim()).filter(Boolean)
        : [];
      const params = {
        page: 1,
        size: 50,
        ...(cartId ? { cart_id: String(cartId) } : {}),
        ...(cleanItemIds.length > 0 ? { item_ids: cleanItemIds.join(',') } : {}),
      };
      const response = await apiClient.get('/vouchers', { params });
      const payload = unwrapApiResponse(response);
      const list = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.items)
          ? payload.items
          : [];
      return list.map(normalizeVoucher);
    } catch (err) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
        throw err;
      }
      throw err;
    }
  },

  previewCheckout: async (
    { cartId, selectedItemIds, addressId, voucherIds = [], items = [], vouchers = [] } = {},
    { signal } = {}
  ) => {
    if (!isMockMode() && !cartId) {
      throw new Error('CART_ID_REQUIRED');
    }
    const body = buildCheckoutPreviewBody({
      cartId: cartId || 'mock-cart-local',
      selectedItemIds,
      addressId,
      voucherIds,
    });

    if (isMockMode()) {
      await mockDelay(180);
      const subtotal = items.reduce(
        (sum, item) => sum + Number(item.lineTotal ?? item.price * item.quantity),
        0
      );
      const shopSubtotals = items.reduce((acc, item) => {
        if (item?.shopId) {
          acc[item.shopId] =
            (acc[item.shopId] || 0) + Number(item.lineTotal ?? item.price * item.quantity);
        }
        return acc;
      }, {});
      const shopCount = Math.max(1, new Set(items.map((i) => i.shopId)).size);
      const shippingFee = shopCount * 35000;
      const calc = evaluateVoucherSelection(
        vouchers.length > 0 ? vouchers : DEFAULT_MOCK_VOUCHERS,
        subtotal,
        shippingFee,
        voucherIds,
        { shopSubtotals }
      );
      return {
        subtotal: calc.subtotal,
        shippingFee: calc.shippingFee,
        freeshipDiscount: calc.freeshipDiscount,
        voucherDiscount: calc.voucherDiscount,
        tax: 0,
        totalSavings: calc.totalSavings,
        grandTotal: calc.grandTotal,
        warnings: [],
      };
    }

    const response = await apiClient.post('/checkout/preview', body, {
      ...(signal ? { signal } : {}),
    });
    const data = unwrapApiResponse(response) || {};
    const summary = data.summary || data;
    const subtotal = Number(summary.subtotal ?? 0);
    const shippingFee = Number(summary.shipping_fee ?? 0);
    const freeshipDiscount = Number(summary.freeship_discount ?? 0);
    const voucherDiscount = Number(
      summary.discount ??
        Number(summary.shop_discount ?? 0) + Number(summary.platform_discount ?? 0)
    );
    const tax = Number(summary.tax ?? 0);
    const grandTotal = Number(
      summary.grand_total ??
        Math.max(0, subtotal + shippingFee - freeshipDiscount - voucherDiscount)
    );

    return {
      subtotal,
      shippingFee,
      freeshipDiscount,
      voucherDiscount,
      tax,
      totalSavings: freeshipDiscount + voucherDiscount,
      grandTotal,
      warnings: Array.isArray(data.warnings) ? data.warnings : [],
    };
  },

  submitCheckout: async (
    {
      cartId,
      selectedItemIds,
      addressId,
      addressSummary,
      paymentMethod = 'COD',
      voucherIds = [],
      items = [],
      previewTotals = null,
    } = {},
    { idempotencyKey } = {}
  ) => {
    if (!isMockMode() && !cartId) {
      throw new Error('Thiếu mã giỏ hàng (cart_id). Vui lòng đồng bộ lại giỏ hàng trước khi đặt hàng.');
    }
    const body = buildCheckoutSubmitBody({
      cartId: cartId || 'mock-cart-local',
      selectedItemIds,
      addressId,
      paymentMethod,
      voucherIds,
    });
    const resolvedKey = idempotencyKey || createCheckoutIdempotencyKey();

    if (isMockMode()) {
      await mockDelay(350);
      const isVnpay = body.payment_method === 'VNPAY';
      const now = Date.now();
      const shortNum = String(now).slice(-4);
      const orderId = `ORD-${shortNum}`;
      const paymentId = isVnpay ? `pay-${shortNum}` : null;
      const expiresAt = isVnpay
        ? new Date(now + 15 * 60 * 1000).toISOString()
        : null;

      const subtotal =
        previewTotals?.subtotal ??
        items.reduce(
          (sum, item) => sum + Number(item.lineTotal ?? item.price * item.quantity),
          0
        );
      const shippingFee = previewTotals?.shippingFee ?? 35000;
      const freeshipDiscount = previewTotals?.freeshipDiscount ?? 0;
      const discount = previewTotals?.voucherDiscount ?? 0;
      const grandTotal =
        previewTotals?.grandTotal ??
        Math.max(0, subtotal + shippingFee - freeshipDiscount - discount);

      const newOrder = {
        order_id: orderId,
        order_number: orderId,
        status: isVnpay ? 'PENDING_PAYMENT' : 'CONFIRMED',
        version: 1,
        shop_id: items[0]?.shopId || 'shop-taca-audio',
        shop_name: items[0]?.shopName || 'Taca Audio Official',
        payment: {
          method: body.payment_method,
          status: isVnpay ? 'PENDING' : 'PENDING_COD',
          payment_id: paymentId,
          paid_at: null,
        },
        amounts: {
          subtotal,
          shipping_fee: shippingFee,
          freeship_discount: freeshipDiscount,
          discount,
          grand_total: grandTotal,
        },
        address_snapshot: addressSummary || {
          recipient_name: 'Nguyễn Minh Anh',
          phone: '+84909123456',
          detail_address: '268 Lý Thường Kiệt, Phường 14, TP. Hồ Chí Minh',
        },
        items: items.map((item, idx) => ({
          order_item_id: `oi-${shortNum}-${idx}`,
          product_id: item.productId,
          sku_id: item.skuId,
          title_snapshot: item.name,
          variant_label_snapshot: item.variant,
          unit_price_snapshot: item.price,
          quantity: item.quantity,
          line_total: item.lineTotal ?? item.price * item.quantity,
          image_url: item.image || '',
        })),
        placed_at: new Date(now).toISOString(),
        reservation_expires_at: expiresAt,
      };

      const existingOrders = await readMockOrders();
      await writeMockOrders([newOrder, ...existingOrders]);

      // Dọn các món vừa đặt ra khỏi mock cart
      const cartItems = await appStorage.getJSON(STORAGE_KEYS.GUEST_CART, []);
      if (Array.isArray(cartItems)) {
        const checkedOutSet = new Set(body.selected_item_ids);
        await appStorage.setJSON(
          STORAGE_KEYS.GUEST_CART,
          cartItems.filter((ci) => !checkedOutSet.has(String(ci.item_id)))
        );
      }

      if (isVnpay && paymentId) {
        await saveMockPayment(paymentId, {
          payment_id: paymentId,
          order_id: orderId,
          method: 'VNPAY',
          amount: grandTotal,
          status: 'PENDING',
          payment_url: `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=${paymentId}`,
          qr_payload: `00020101021238580010A00000072701280006970454011400011234567890208QRIBFTTA53037045408${grandTotal}5802VN6304${shortNum}`,
          expires_at: expiresAt,
        });
      }

      return {
        checkout_group_id: `grp-${shortNum}`,
        orders: [normalizeOrder(newOrder)],
        payment_next_action: {
          type: isVnpay ? 'VNPAY_QR' : 'NONE',
          payment_id: paymentId,
        },
        reservation_expires_at: expiresAt,
      };
    }

    const response = await apiClient.post('/checkout', body, {
      headers: {
        'Idempotency-Key': resolvedKey,
      },
    });
    const data = unwrapApiResponse(response) || {};
    const rawOrders = Array.isArray(data.orders) ? data.orders : [];
    return {
      checkout_group_id: data.checkout_group_id || null,
      orders: rawOrders.map(normalizeOrder),
      payment_next_action: data.payment_next_action || { type: 'NONE', payment_id: null },
      reservation_expires_at: data.reservation_expires_at || null,
    };
  },

  getOrders: async ({ page = 1, size = 20, status = 'ALL' } = {}) => {
    if (isMockMode()) {
      await mockDelay(180);
      const all = (await readMockOrders()).map(normalizeOrder);
      const filtered =
        status && status !== 'ALL'
          ? all.filter((o) => {
              if (status === 'SHIPPED') return o.status === 'SHIPPED' || o.status === 'SHIPPING';
              if (status === 'DELIVERED') return o.status === 'DELIVERED' || o.status === 'COMPLETED';
              return o.status === status;
            })
          : all;
      return {
        items: filtered,
        total: filtered.length,
        pendingPaymentCount: all.filter((o) => o.status === 'PENDING_PAYMENT').length,
      };
    }

    const params = {
      page,
      size,
      ...(status && status !== 'ALL' ? { status } : {}),
    };
    const response = await apiClient.get('/orders', { params });
    const payload = unwrapApiResponse(response);
    const list = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.data)
          ? payload.data
          : [];
    const items = list.map(normalizeOrder);
    const total = Number(response?.meta?.total ?? items.length);
    const totalPages = Math.max(
      1,
      Number(response?.meta?.total_pages) || Math.ceil(total / size) || 1
    );
    return {
      items,
      total,
      page: Number(response?.meta?.page) || page,
      totalPages,
      pendingPaymentCount: items.filter((o) => o.status === 'PENDING_PAYMENT').length,
    };
  },

  getOrderDetail: async (orderId) => {
    if (isMockMode()) {
      await mockDelay(160);
      const all = await readMockOrders();
      const found = all.find(
        (o) =>
          String(o.order_id || o.id) === String(orderId) ||
          String(o.order_number) === String(orderId)
      );
      if (!found) {
        throw new Error('Không tìm thấy đơn hàng.');
      }
      return normalizeOrder(found);
    }

    const response = await apiClient.get(`/orders/${encodeURIComponent(orderId)}`);
    const payload = unwrapApiResponse(response);
    return normalizeOrder(payload);
  },

  cancelOrder: async (orderId, { version = 1, reason = 'CHANGE_MIND', idempotencyKey } = {}) => {
    const cleanReason = String(reason || 'BUYER_CANCEL').trim().slice(0, 500) || 'BUYER_CANCEL';
    const resolvedKey = idempotencyKey || createCheckoutIdempotencyKey();

    if (isMockMode()) {
      await mockDelay(250);
      const all = await readMockOrders();
      const next = all.map((o) =>
        String(o.order_id || o.id) === String(orderId)
          ? { ...o, status: 'CANCELLED', version: Number(o.version || 1) + 1 }
          : o
      );
      await writeMockOrders(next);
      return { success: true };
    }

    const response = await apiClient.patch(
      `/orders/${encodeURIComponent(orderId)}/cancel`,
      {
        version: Math.max(0, Math.trunc(Number(version) || 1)),
        reason: cleanReason,
      },
      {
        headers: {
          'Idempotency-Key': resolvedKey,
        },
      }
    );
    return unwrapApiResponse(response) || { success: true };
  },

  /**
   * Lịch sử chuyển trạng thái đơn hàng: GET /api/v1/orders/{orderId}/status
   */
  getOrderStatusTimeline: async (orderId) => {
    if (!orderId) return [];
    if (isMockMode()) {
      await mockDelay(120);
      const all = await readMockOrders();
      const found = all.find((o) => String(o.order_id || o.id) === String(orderId));
      if (!found) return [];
      return normalizeOrderStatusTimeline({
        timeline: [{ status: found.status, occurred_at: found.created_at, source: 'ORDER' }],
      });
    }
    const response = await apiClient.get(`/orders/${encodeURIComponent(orderId)}/status`);
    return normalizeOrderStatusTimeline(unwrapApiResponse(response));
  },

  /**
   * Thông tin hóa đơn điện tử: GET /api/v1/orders/{orderId}/invoice
   */
  getOrderInvoice: async (orderId) => {
    if (!orderId) return null;
    if (isMockMode()) {
      await mockDelay(140);
      const all = await readMockOrders();
      const found = all.find((o) => String(o.order_id || o.id) === String(orderId));
      const st = String(found?.status || '').toUpperCase();
      if (!found || ['PENDING_INVENTORY', 'PENDING_PAYMENT', 'CANCELLED'].includes(st)) {
        const err = new Error('Hóa đơn chưa phát hành');
        err.response = {
          status: 409,
          data: { error: { code: 'ORDER_INVOICE_NOT_READY', message: 'Hóa đơn chưa phát hành' } },
        };
        throw err;
      }
      return normalizeInvoice({
        invoice_id: `inv-${orderId}`,
        order_id: String(orderId),
        status: 'ISSUED',
        invoice_number: `INV-${String(found.order_number || orderId).slice(-8)}`,
        total_amount: found.amounts?.grand_total ?? found.total_amount ?? 0,
        tax_breakdown: { vat_amount: found.amounts?.tax ?? 0 },
        pdf_url: `/api/v1/orders/${orderId}/invoice/pdf`,
        issued_at: found.created_at || new Date().toISOString(),
      });
    }
    const response = await apiClient.get(`/orders/${encodeURIComponent(orderId)}/invoice`);
    return normalizeInvoice(unwrapApiResponse(response));
  },

  /**
   * Bổ sung ảnh cover cho item trong chi tiết đơn: GET /api/v1/products/{productId}
   */
  getProductCoverMap: async (productIds = []) => {
    const uniqueIds = Array.from(
      new Set((productIds || []).map((id) => String(id || '').trim()).filter(Boolean))
    );
    if (uniqueIds.length === 0) return {};

    const result = {};
    const missing = [];
    for (const id of uniqueIds) {
      if (mobileProductCoverCache.has(id)) {
        result[id] = mobileProductCoverCache.get(id);
      } else {
        missing.push(id);
      }
    }
    if (missing.length === 0 || isMockMode()) return result;

    const settled = await Promise.allSettled(
      missing.map((id) => apiClient.get(`/products/${encodeURIComponent(id)}`))
    );
    missing.forEach((id, idx) => {
      const entry = settled[idx];
      if (entry.status === 'fulfilled') {
        const cover = extractProductCoverUrl(entry.value);
        if (cover) mobileProductCoverCache.set(id, cover);
        result[id] = cover || '';
      } else {
        result[id] = '';
      }
    });
    return result;
  },

  /**
   * Kiểm tra trạng thái thanh toán thật từ payment-wallet-service:
   * GET /api/v1/payments/{paymentId}
   */
  getPaymentStatus: async (paymentId, { signal } = {}) => {
    if (!paymentId) throw new Error('Thiếu mã giao dịch thanh toán (paymentId).');

    if (isMockMode()) {
      await mockDelay(220);
      const payments = await readMockPayments();
      const existing = payments[paymentId];
      if (existing) {
        return normalizePaymentStatus(existing);
      }
      return normalizePaymentStatus({
        payment_id: paymentId,
        order_id: `ORD-${String(paymentId).replace(/\D/g, '').slice(-4) || '8841'}`,
        method: 'VNPAY',
        amount: 0,
        status: 'PENDING',
        payment_url: `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=${paymentId}`,
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      });
    }

    const response = await apiClient.get(`/payments/${encodeURIComponent(paymentId)}`, {
      signal,
      headers: {
        'X-Request-ID': createCheckoutIdempotencyKey(),
      },
    });
    const payload = unwrapApiResponse(response);
    return normalizePaymentStatus(payload);
  },

  /**
   * CHỈ dùng trong Mock Mode để kiểm thử giao diện chuyển trạng thái VNPAY.
   * Ở Live Mode tuyệt đối bị chặn — phải xác nhận qua GET /payments/{paymentId}.
   */
  confirmMockPaymentSuccess: async (paymentId) => {
    if (!isMockMode()) {
      throw new Error('Không được phép giả lập xác nhận thanh toán khi nối Backend thật.');
    }
    await mockDelay(300);
    const paidAt = new Date().toISOString();
    const updatedPayment = await saveMockPayment(paymentId, {
      status: 'SUCCESS',
      paid_at: paidAt,
      bank_code: 'VCB',
      provider_ref_masked: `VNP****${String(Date.now()).slice(-4)}`,
    });

    if (updatedPayment?.order_id) {
      const orders = await readMockOrders();
      const nextOrders = orders.map((o) =>
        String(o.order_id || o.id) === String(updatedPayment.order_id)
          ? {
              ...o,
              status: 'CONFIRMED',
              payment: {
                ...(o.payment || {}),
                status: 'SUCCESS',
                paid_at: paidAt,
              },
            }
          : o
      );
      await writeMockOrders(nextOrders);
    }

    return normalizePaymentStatus(updatedPayment);
  },

  /**
   * Lấy hành trình vận đơn từ shipment-service:
   * GET /api/v1/orders/{orderId}/shipment (404 -> null)
   */
  getOrderShipment: async (orderId) => {
    if (!orderId) return null;

    if (isMockMode()) {
      await mockDelay(160);
      const orders = await readMockOrders();
      const order = orders.find((o) => String(o.order_id || o.id) === String(orderId));
      const orderStatus = String(order?.status || '').toUpperCase();
      const shippedStatuses = new Set(['SHIPPED', 'SHIPPING', 'DELIVERED', 'COMPLETED']);
      if (!order || !shippedStatuses.has(orderStatus)) {
        return null;
      }
      const isDelivered = orderStatus === 'DELIVERED' || orderStatus === 'COMPLETED';
      return normalizeShipment({
        shipment_id: `shp-${orderId}`,
        order_id: String(orderId),
        carrier: 'GHN',
        tracking_code: `TACA${String(orderId).replace(/\D/g, '').padStart(6, '9')}`,
        status: isDelivered ? 'DELIVERED' : 'IN_TRANSIT',
        estimated_delivery: { min_date: '2026-12-14', max_date: '2026-12-16' },
        timeline: [
          {
            status: 'CREATED',
            occurred_at: '2026-12-13T08:05:00Z',
            note: 'Đã tạo vận đơn thành công',
          },
          {
            status: 'PICKED_UP',
            occurred_at: '2026-12-13T11:20:00Z',
            note: 'Bưu tá GHN đã lấy hàng tại kho người bán',
          },
          {
            status: 'IN_TRANSIT',
            occurred_at: '2026-12-13T16:45:00Z',
            note: 'Đơn hàng đang trên đường giao đến bạn (Bưu cục Quận 10)',
          },
          ...(isDelivered
            ? [
                {
                  status: 'DELIVERED',
                  occurred_at: '2026-12-14T10:15:00Z',
                  note: 'Giao hàng thành công — Người nhận đã ký nhận',
                },
              ]
            : []),
        ],
      });
    }

    try {
      const response = await apiClient.get(
        `/orders/${encodeURIComponent(orderId)}/shipment`
      );
      return normalizeShipment(unwrapApiResponse(response));
    } catch (err) {
      if (err?.response?.status === 404 || err?.response?.status === 403) {
        return null;
      }
      throw err;
    }
  },

  /**
   * Gửi đánh giá sản phẩm đã mua lên rating-comment-service:
   * POST /api/v1/products/{productId}/reviews (strict CreateReviewDto)
   */
  submitProductReview: async (
    productId,
    { orderId, skuId, rating, comment, mediaIds, productName, variantLabel, shopName } = {}
  ) => {
    const body = buildCreateReviewBody({ orderId, skuId, rating, comment, mediaIds });

    let created = null;
    if (isMockMode()) {
      await mockDelay(280);
      created = {
        review_id: `rv-${Date.now()}`,
        product_id: String(productId),
        ...body,
        version: 1,
        created_at: new Date().toISOString(),
        edited_at: null,
      };
    } else {
      const response = await apiClient.post(
        `/products/${encodeURIComponent(productId)}/reviews`,
        body
      );
      created = unwrapApiResponse(response) || {
        review_id: `rv-${Date.now()}`,
        product_id: String(productId),
        ...body,
        version: 1,
        created_at: new Date().toISOString(),
      };
    }

    // Lưu bản ghi cục bộ để hiển thị ngay trong màn "Đánh giá của tôi"
    const stored = await appStorage.getJSON(STORAGE_KEYS.SUBMITTED_REVIEWS, []);
    const record = {
      review_id: String(created.review_id || `rv-${Date.now()}`),
      product_id: String(created.product_id || productId),
      order_id: body.order_id,
      sku_id: body.sku_id,
      product_name: productName || 'Sản phẩm đã mua',
      variant_label: variantLabel || '',
      shop_name: shopName || 'Gian hàng Taca',
      rating: Number(created.rating ?? body.rating),
      comment: created.comment ?? body.comment ?? '',
      version: Number(created.version ?? 1),
      created_at: created.created_at || new Date().toISOString(),
      edited_at: null,
    };
    const nextList = [
      record,
      ...(Array.isArray(stored)
        ? stored.filter((r) => String(r.review_id) !== record.review_id)
        : []),
    ];
    await appStorage.setJSON(STORAGE_KEYS.SUBMITTED_REVIEWS, nextList);
    return record;
  },
};
