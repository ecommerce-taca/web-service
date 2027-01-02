import { Platform } from 'react-native';
import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import { fetchProductCoverMap } from '../../../../../shared/utils/adapters/product.adapter';
import { parseOptionalFiniteNumber } from '../../../../../shared/utils/format';
import { mockDelay } from '../../../lib/mock-data';
import { appStorage, STORAGE_KEYS, tokenStorage } from '../../../lib/storage';
import {
  DEFAULT_MOCK_VOUCHERS,
  readMockOrders,
  writeMockOrders,
  readMockPayments,
  saveMockPayment,
} from './order.mock';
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

const isDependencyUnavailable503 = (err) => {
  const status = err?.response?.status ?? err?.status;
  const code = err?.response?.data?.error?.code || err?.response?.data?.code;
  return status === 503 || code === 'CHECKOUT_DEPENDENCY_UNAVAILABLE';
};

const extractVoucherArray = (response) => {
  const payload = unwrapApiResponse(response);
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.items)
      ? payload.items
      : [];
  return list.map(normalizeVoucher);
};

export const orderApi = {
  /**
   * Lấy danh sách voucher khả dụng: GET /api/v1/vouchers (voucher.md §3.2)
   * Chỉ gửi `item_ids` khi có `cart_id`, tuyệt đối không gửi `product_id` ở Live mode.
   * Fallback gọi song song scope=PLATFORM và scope=SHOP nếu BE trả 503 CHECKOUT_DEPENDENCY_UNAVAILABLE.
   */
  /**
   * Lấy danh sách voucher khả dụng kèm cờ degradedFreeshipFallback (plain object an toàn với React Query structuralSharing).
   */
  getAvailableVouchersWithMeta: async (
    { cartId, itemIds, scope, shopId, status } = {},
    { signal } = {}
  ) => {
    if (isMockMode()) {
      await mockDelay(140);
      let list = DEFAULT_MOCK_VOUCHERS.map(normalizeVoucher);
      if (scope) {
        const targetScope = String(scope).toUpperCase();
        list = list.filter((v) => v.scope === targetScope);
      }
      if (shopId) {
        const targetShop = String(shopId).trim();
        list = list.filter((v) => !v.shopId || String(v.shopId) === targetShop);
      }
      return { items: list, degradedFreeshipFallback: false };
    }

    const cleanCartId = cartId ? String(cartId).trim() : '';
    const cleanShopId = shopId ? String(shopId).trim() : '';
    const cleanStatus = status ? String(status).trim().toUpperCase() : '';
    const cleanItemIds = Array.isArray(itemIds)
      ? itemIds.map((id) => String(id || '').trim()).filter(Boolean)
      : [];
    const params = {
      page: 1,
      size: 50,
      ...(cleanStatus ? { status: cleanStatus } : {}),
      ...(scope ? { scope: String(scope).toUpperCase() } : {}),
      ...(cleanShopId ? { shop_id: cleanShopId } : {}),
      ...(cleanCartId ? { cart_id: cleanCartId } : {}),
      ...(cleanCartId && cleanItemIds.length > 0 ? { item_ids: cleanItemIds.join(',') } : {}),
    };

    const reqConfig = { params, ...(signal ? { signal } : {}) };

    try {
      const response = await apiClient.get('/vouchers', reqConfig);
      return {
        items: extractVoucherArray(response),
        degradedFreeshipFallback: false,
      };
    } catch (err) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
        throw err;
      }
      if (!scope && isDependencyUnavailable503(err)) {
        const [platformRes, shopRes] = await Promise.allSettled([
          apiClient.get('/vouchers', {
            params: { ...params, scope: 'PLATFORM' },
            ...(signal ? { signal } : {}),
          }),
          apiClient.get('/vouchers', {
            params: { ...params, scope: 'SHOP' },
            ...(signal ? { signal } : {}),
          }),
        ]);
        const mergedMap = new Map();
        let anyFulfilled = false;
        [platformRes, shopRes].forEach((result) => {
          if (result.status === 'fulfilled') {
            anyFulfilled = true;
            extractVoucherArray(result.value).forEach((v) => {
              const key = String(v?.id || v?.voucher_id || v?.code || '');
              if (key && !mergedMap.has(key)) {
                mergedMap.set(key, v);
              }
            });
          }
        });
        if (anyFulfilled) {
          return {
            items: Array.from(mergedMap.values()),
            degradedFreeshipFallback: true,
          };
        }
      }
      throw err;
    }
  },

  getAvailableVouchers: async (params = {}, options = {}) => {
    const result = await orderApi.getAvailableVouchersWithMeta(params, options);
    const list = Array.isArray(result?.items) ? [...result.items] : [];
    if (result?.degradedFreeshipFallback) {
      list.degradedFreeshipFallback = true;
    }
    return list;
  },

  getVoucherRedemptions: async ({ page = 1, size = 20 } = {}) => {
    const safePage = Math.max(1, Number(page) || 1);
    const safeSize = Math.max(1, Math.min(50, Number(size) || 20));
    if (isMockMode()) {
      await mockDelay(160);
      return { items: [], total: 0, totalSaved: 0 };
    }
    const response = await apiClient.get('/vouchers/redemptions', {
      params: { page: safePage, size: safeSize },
    });
    const payload = unwrapApiResponse(response);
    const rawItems = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : [];
    const items = rawItems.map((entry, idx) => ({
      id: String(entry.redemption_id || entry.id || `${entry.code || 'rv'}-${idx}`),
      code: String(entry.voucher_code || entry.code || '').toUpperCase(),
      scope: String(entry.scope || 'PLATFORM').toUpperCase(),
      discountAmount: Number(entry.discount_amount ?? entry.amount_saved ?? 0),
      orderId: String(entry.order_id || ''),
      orderNumber: String(entry.order_number || ''),
      redeemedAt: entry.redeemed_at || entry.created_at || '',
      status: String(entry.status || 'APPLIED').toUpperCase(),
    }));
    const meta = response?.meta || payload?.meta || {};
    const totalSaved = Number(
      meta.total_saved ??
        items.reduce((sum, it) => sum + Number(it.discountAmount || 0), 0)
    );
    return {
      items,
      total: Number(meta.total ?? items.length),
      totalSaved: Number.isFinite(totalSaved) ? totalSaved : 0,
    };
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
        shopDiscount: calc.shopDiscount,
        platformDiscount: calc.platformDiscount,
        freeshipDiscount: calc.freeshipDiscount,
        voucherDiscount: calc.voucherDiscount,
        discount: calc.totalSavings,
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
    const rawGrandTotal = summary?.grand_total;
    const parsedGrandTotal =
      rawGrandTotal !== undefined && rawGrandTotal !== null && rawGrandTotal !== ''
        ? Number(rawGrandTotal)
        : NaN;
    if (!Number.isFinite(parsedGrandTotal)) {
      throw new Error('Phản hồi báo giá từ máy chủ không hợp lệ. Vui lòng thử tải lại.');
    }
    const subtotal = Number(summary.subtotal ?? 0);
    const grossShippingFee = parseOptionalFiniteNumber(
      summary.gross_shipping_fee ?? summary.shipping_fee ?? summary.shippingFee
    );
    const shopDiscount = Number(summary.shop_discount ?? summary.shopDiscount ?? 0);
    const platformDiscount = Number(summary.platform_discount ?? summary.platformDiscount ?? 0);
    const freeshipDiscount = Number(summary.freeship_discount ?? summary.freeshipDiscount ?? 0);
    const explicitNetShipping = parseOptionalFiniteNumber(
      summary.net_shipping_fee ?? summary.total_shipping_fee ?? summary.netShippingFee
    );
    const netShippingFee =
      explicitNetShipping !== null
        ? Math.max(0, explicitNetShipping)
        : grossShippingFee !== null
          ? Math.max(0, grossShippingFee - freeshipDiscount)
          : null;
    const hasSplitDiscounts =
      shopDiscount > 0 || platformDiscount > 0 || freeshipDiscount > 0;
    const explicitGoodsDiscount = parseOptionalFiniteNumber(
      summary.goods_discount ?? summary.goodsDiscount
    );
    const totalDiscount = Number(
      summary.total_discount ??
        summary.discount ??
        summary.discount_amount ??
        shopDiscount + platformDiscount + freeshipDiscount
    );
    const goodsDiscount =
      explicitGoodsDiscount !== null
        ? Math.max(0, explicitGoodsDiscount)
        : hasSplitDiscounts
          ? Math.max(0, shopDiscount + platformDiscount)
          : Math.max(0, totalDiscount - freeshipDiscount);
    const voucherDiscount = goodsDiscount;
    const totalSavings = hasSplitDiscounts
      ? Math.max(totalDiscount, shopDiscount + platformDiscount + freeshipDiscount)
      : totalDiscount;
    const tax = Number(summary.tax ?? 0);
    const grandTotal = Math.max(0, parsedGrandTotal);

    const normalizedShops = Array.isArray(data.shops)
      ? data.shops.map((shop) => {
          if (!shop || typeof shop !== 'object') return shop;
          const sGrossShip = parseOptionalFiniteNumber(
            shop.gross_shipping_fee ?? shop.shipping_fee ?? shop.shippingFee
          );
          const sFreeship = parseOptionalFiniteNumber(
            shop.freeship_discount ?? shop.freeshipDiscount
          );
          const explicitShopNet = parseOptionalFiniteNumber(
            shop.net_shipping_fee ?? shop.netShippingFee
          );
          const sNetShip =
            explicitShopNet !== null
              ? Math.max(0, explicitShopNet)
              : sGrossShip !== null
                ? Math.max(0, sGrossShip - (sFreeship ?? 0))
                : null;
          return {
            ...shop,
            shop_id: shop.shop_id ?? shop.shopId ?? null,
            shop_name: shop.shop_name ?? shop.shopName ?? null,
            shipping_fee: sGrossShip,
            gross_shipping_fee: sGrossShip,
            net_shipping_fee: sNetShip,
            freeship_discount: sFreeship,
            grand_total: parseOptionalFiniteNumber(
              shop.grand_total ?? shop.shop_total ?? shop.total
            ),
            carrier: shop.carrier ?? shop.shipping_method ?? null,
            estimate:
              shop.estimate && typeof shop.estimate === 'object' ? shop.estimate : null,
          };
        })
      : [];

    return {
      subtotal,
      shippingFee: grossShippingFee,
      grossShippingFee,
      netShippingFee,
      shopDiscount,
      platformDiscount,
      freeshipDiscount,
      goodsDiscount,
      voucherDiscount,
      discount: totalDiscount,
      totalDiscount,
      tax,
      totalSavings,
      grandTotal,
      quoteToken:
        typeof data.quote_token === 'string' && data.quote_token.trim()
          ? data.quote_token.trim()
          : null,
      expiresAt: typeof data.expires_at === 'string' ? data.expires_at : null,
      blocked: data.blocked === true,
      shops: normalizedShops,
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
      quoteToken = null,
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
      quoteToken,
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
        status: isVnpay ? 'PENDING_PAYMENT' : 'PENDING_INVENTORY',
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

    const numericVersion = Number(version);
    const resolvedVersion =
      Number.isFinite(numericVersion) && numericVersion >= 0
        ? Math.trunc(numericVersion)
        : 1;

    const response = await apiClient.patch(
      `/orders/${encodeURIComponent(orderId)}/cancel`,
      {
        version: resolvedVersion,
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
   * Người mua xác nhận đã nhận được hàng (order-service PR #15):
   * POST /api/v1/orders/{orderId}/confirm-delivery
   */
  confirmDelivery: async (orderId) => {
    if (!orderId) throw new Error('Thiếu mã đơn hàng.');
    if (isMockMode()) {
      await mockDelay(220);
      const nowIso = new Date().toISOString();
      const all = await readMockOrders();
      const next = all.map((o) =>
        String(o.order_id || o.id) === String(orderId)
          ? { ...o, status: 'DELIVERED', delivered_at: nowIso }
          : o
      );
      await writeMockOrders(next);
      return { order_id: String(orderId), status: 'DELIVERED', delivered_at: nowIso };
    }
    const response = await apiClient.post(
      `/orders/${encodeURIComponent(orderId)}/confirm-delivery`
    );
    return unwrapApiResponse(response) || { order_id: String(orderId), status: 'DELIVERED' };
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
  getProductCoverMap: async (productIds = [], options = {}) =>
    fetchProductCoverMap({
      productIds,
      apiClient,
      signal: options.signal,
      cache: mobileProductCoverCache,
      isMock: isMockMode(),
    }),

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
   * Kiểm tra trạng thái phiên checkout sau RETRY_LATER:
   * GET /api/v1/checkout/{checkoutGroupId}/status (checkout.md §3.5)
   */
  getCheckoutStatus: async (checkoutGroupId, { signal } = {}) => {
    if (!checkoutGroupId) return null;
    if (isMockMode()) {
      await mockDelay(160);
      return {
        checkout_group_id: String(checkoutGroupId),
        payment_next_action: { type: 'NONE', payment_id: null },
      };
    }
    const response = await apiClient.get(
      `/checkout/${encodeURIComponent(checkoutGroupId)}/status`,
      { signal }
    );
    return unwrapApiResponse(response);
  },

  /**
   * Kiểm tra hợp lệ mã voucher nhập tay:
   * GET /api/v1/vouchers/validate (voucher.md §3.1)
   */
  validateVoucher: async ({ code, cartId, shopId, selectedItemIds = [] } = {}, { signal } = {}) => {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) {
      throw new Error('Vui lòng nhập mã giảm giá.');
    }
    if (isMockMode()) {
      await mockDelay(180);
      const found = DEFAULT_MOCK_VOUCHERS.find((v) => String(v.code || '').toUpperCase() === cleanCode);
      if (!found) {
        const err = new Error('Mã giảm giá không tồn tại hoặc đã hết hạn.');
        err.response = {
          status: 404,
          data: { error: { code: 'VOUCHER_NOT_FOUND', message: err.message } },
        };
        throw err;
      }
      return { valid: true, voucher: normalizeVoucher(found), candidates: [] };
    }

    const cleanCartId = cartId ? String(cartId).trim() : '';
    if (!cleanCartId) {
      return {
        valid: false,
        ambiguous: false,
        voucher: null,
        candidates: [],
        message: 'Vui lòng đồng bộ giỏ hàng trước khi kiểm tra mã giảm giá.',
      };
    }

    const cleanShopId = shopId ? String(shopId).trim() : '';
    const params = {
      code: cleanCode,
      cart_id: cleanCartId,
      ...(cleanShopId ? { shop_id: cleanShopId } : {}),
      ...(Array.isArray(selectedItemIds) && selectedItemIds.length > 0
        ? { item_ids: selectedItemIds.map(String).join(',') }
        : {}),
    };
    const response = await apiClient.get('/vouchers/validate', { params, signal });
    const data = unwrapApiResponse(response) || {};
    const candidates = Array.isArray(data.candidates)
      ? data.candidates
          .map((raw) => {
            const normalized = normalizeVoucher(raw);
            if (!normalized) return null;
            return {
              ...normalized,
              code: raw?.code || cleanCode,
              shopId: raw?.shop_id ? String(raw.shop_id) : null,
              title: raw?.title || normalized.title || cleanCode,
            };
          })
          .filter(Boolean)
      : [];
    const voucher = data.voucher
      ? normalizeVoucher(data.voucher)
      : data.voucher_id || data.valid === true
        ? normalizeVoucher({ ...data, code: data.code || cleanCode })
        : null;
    const reasonMessages = {
      NOT_FOUND: 'Mã giảm giá không tồn tại hoặc đã hết hiệu lực.',
      EXPIRED: 'Mã giảm giá đã hết hạn sử dụng.',
      NOT_STARTED: 'Mã giảm giá chưa đến thời gian áp dụng.',
      MIN_ORDER_NOT_MET: 'Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã này.',
      USAGE_LIMIT_REACHED: 'Mã giảm giá đã hết lượt sử dụng.',
      SCOPE_MISMATCH: 'Mã giảm giá không áp dụng cho cửa hàng hoặc sản phẩm đã chọn.',
      ALREADY_USED: 'Bạn đã sử dụng mã giảm giá này trước đó.',
      NOT_APPLICABLE: 'Mã giảm giá không áp dụng cho sản phẩm trong giỏ hàng hiện tại.',
      CART_REQUIRED: 'Vui lòng chọn sản phẩm trong giỏ hàng để kiểm tra mã giảm giá.',
      AMBIGUOUS_CODE: 'Có nhiều mã trùng khớp. Vui lòng chọn đúng mã của gian hàng bạn muốn dùng.',
    };
    return {
      valid: data.valid === true || (data.valid !== false && Boolean(voucher?.id)),
      ambiguous: data.reason === 'AMBIGUOUS_CODE' || candidates.length > 1,
      voucher,
      candidates,
      reason: data.reason || null,
      message:
        data.message ||
        (data.reason && reasonMessages[String(data.reason).toUpperCase()]) ||
        '',
    };
  },

  /**
   * Tải PDF hóa đơn điện tử kèm Bearer token:
   * GET /api/v1/orders/{orderId}/invoice/pdf (order.md §3.1)
   */
  downloadOrderInvoicePdf: async (orderId, { signal } = {}) => {
    if (!orderId) throw new Error('Thiếu mã đơn hàng.');
    if (isMockMode()) {
      await mockDelay(180);
      const content = `%PDF-1.4\n% Mock Taca Invoice ${orderId}\n%%EOF`;
      const blob =
        typeof Blob !== 'undefined'
          ? new Blob([content], { type: 'application/pdf' })
          : content;
      return { blob, textContent: content, filename: `invoice-${orderId}.pdf` };
    }
    if (Platform.OS === 'web') {
      const blob = await apiClient.get(
        `/orders/${encodeURIComponent(orderId)}/invoice/pdf`,
        { responseType: 'blob', signal }
      );
      return { blob, filename: `invoice-${orderId}.pdf` };
    }
    const arrayBuffer = await apiClient.get(
      `/orders/${encodeURIComponent(orderId)}/invoice/pdf`,
      { responseType: 'arraybuffer', signal }
    );
    return { arrayBuffer, filename: `invoice-${orderId}.pdf` };
  },

  /**
   * Lấy hành trình vận đơn từ shipment-service:
   * GET /api/v1/orders/{orderId}/shipment (404 -> null)
   */
  getOrderShipment: async (orderId, options = {}) => {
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
        `/orders/${encodeURIComponent(orderId)}/shipment`,
        options?.signal ? { signal: options.signal } : undefined
      );
      return normalizeShipment(unwrapApiResponse(response));
    } catch (err) {
      if (err?.response?.status === 404) {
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
      created = unwrapApiResponse(response);
      if (!created?.review_id) throw new Error('Phản hồi tạo đánh giá không hợp lệ.');
      return created;
    }

    // Mock mode only; live reviews are read from GET /users/me/reviews.
    const currentUser = await tokenStorage.getUser();
    const currentUserId = String(
      currentUser?.user_id || currentUser?.id || currentUser?.sub || ''
    ).trim();
    const stored = await appStorage.getJSON(STORAGE_KEYS.SUBMITTED_REVIEWS, []);
    const record = {
      review_id: String(created.review_id || `rv-${Date.now()}`),
      user_id: currentUserId || null,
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
    const scopedStored = Array.isArray(stored)
      ? stored.filter((r) => {
          if (String(r?.review_id) === record.review_id) return false;
          if (!isMockMode() && currentUserId) {
            return String(r?.user_id || '') === currentUserId;
          }
          return true;
        })
      : [];
    const nextList = [record, ...scopedStored];
    await appStorage.setJSON(STORAGE_KEYS.SUBMITTED_REVIEWS, nextList);
    return record;
  },
};
