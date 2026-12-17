import apiClient, { isMockMode, createResponseEnvelope, unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { extractProductCoverUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import { paymentApi } from '../../payment/services/payment.api';
import { getStoredLocalCart } from '../../cart/services/cart.api';

const productCoverCache = new Map();

const STORAGE_KEY = 'taca_user_orders';

const getStoredOrders = () => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Failed to parse orders from localStorage', e);
    return [];
  }
};

const saveStoredOrders = (orders) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  } catch (e) {
    console.error('Failed to save orders to localStorage', e);
  }
};

const generateIdempotencyKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
};

// Default initial demo orders (dữ liệu mẫu dùng trong Mock Mode)
const INITIAL_DEMO_ORDERS = [
  {
    id: 'TACA2408271',
    order_number: 'TC-20260827-0001',
    status: 'COMPLETED',
    total_amount: 29490000,
    shipping_fee: 0,
    discount_amount: 0,
    created_at: '2026-08-27T10:30:00Z',
    shop: { name: 'Taca Apple Flagship Store' },
    shipping_address: {
      name: 'Khách hàng Demo (Mock)',
      phone: '0900 000 001',
      detail_address: 'Địa chỉ mẫu (Mock Mode)'
    },
    order_items: [
      {
        product_id: '1',
        sku_id: 'IP16PM-256-NAT',
        product_name: 'iPhone 16 Pro Max 256GB',
        variant_name: 'Titan tự nhiên - SKU IP16PM-256-NAT',
        unit_price: 29490000,
        quantity: 1,
        product_image: 'https://images.unsplash.com/photo-1695048133142-1a20484d2569?w=300&auto=format&fit=crop&q=80'
      }
    ]
  },
  {
    id: 'TACA2408272',
    order_number: 'TC-20260828-0002',
    status: 'SHIPPING',
    total_amount: 7490000,
    shipping_fee: 30000,
    discount_amount: 10000,
    created_at: '2026-08-28T14:15:00Z',
    shop: { name: 'Sony Official Store' },
    shipping_address: {
      name: 'Khách hàng Demo (Mock)',
      phone: '0900 000 001',
      detail_address: 'Địa chỉ mẫu (Mock Mode)'
    },
    order_items: [
      {
        product_id: '2',
        sku_id: 'SONY-XM5-BLK',
        product_name: 'Tai nghe chụp tai Sony WH-1000XM5',
        variant_name: 'Đen - SKU SONY-XM5-BLK',
        unit_price: 7490000,
        quantity: 1,
        product_image: 'https://images.unsplash.com/photo-1618366712010-f4ae9c647dcb?w=300&auto=format&fit=crop&q=80'
      }
    ]
  }
];

const MOCK_PREVIEW_SHIPPING_FEE = 30000;

const parseStrictMockNumber = (value, { allowZero = true } = {}) => {
  let num;
  if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    num = Number(trimmed);
  } else {
    return null;
  }

  if (!Number.isFinite(num)) return null;
  return allowZero ? (num >= 0 ? num : null) : (num > 0 ? num : null);
};

const resolveStrictMockItemPrice = (item) => {
  if (!item || typeof item !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(item, 'price') && item.price !== undefined) {
    return parseStrictMockNumber(item.price, { allowZero: true });
  }
  if (
    Object.prototype.hasOwnProperty.call(item, 'unit_price_snapshot') &&
    item.unit_price_snapshot !== undefined
  ) {
    return parseStrictMockNumber(item.unit_price_snapshot, { allowZero: true });
  }
  return null;
};

const resolveStrictMockItemQuantity = (item) => {
  if (!item || typeof item !== 'object') return null;
  if (!Object.prototype.hasOwnProperty.call(item, 'quantity') || item.quantity === undefined) {
    return null;
  }
  return parseStrictMockNumber(item.quantity, { allowZero: false });
};

const getMockItemCandidateIds = (item) => {
  if (!item || typeof item !== 'object') return [];
  return [
    item.item_id,
    item.itemId,
    item.id,
    item.sku_id,
    item.skuId,
    item.product_id,
    item.productId,
  ]
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
    .map((v) => String(v).trim());
};

const calculateMockPreviewSummary = (previewPayload = {}) => {
  const uniqueSelectedIds = Array.isArray(previewPayload?.selected_item_ids)
    ? Array.from(
        new Set(
          previewPayload.selected_item_ids
            .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
            .map((v) => String(v).trim())
        )
      )
    : [];

  if (uniqueSelectedIds.length === 0) {
    return {
      subtotal: 0,
      shipping_fee: 0,
      discount: 0,
      tax: 0,
      grand_total: 0,
      currency: 'VND',
    };
  }

  const storedItems = getStoredLocalCart();
  const safeCartItems = Array.isArray(storedItems) ? storedItems : [];

  if (safeCartItems.length === 0) {
    return null;
  }

  // Khớp nghiêm ngặt 1-1 cho mọi selected ID duy nhất; từ chối nếu thiếu bất kỳ item nào hoặc cart có duplicate ID
  const matchedItems = [];
  const seenItemObjects = new Set();

  for (const selectedId of uniqueSelectedIds) {
    const matches = safeCartItems.filter((item) =>
      getMockItemCandidateIds(item).includes(selectedId)
    );
    if (matches.length !== 1) {
      return null;
    }
    const matchedItem = matches[0];
    if (!seenItemObjects.has(matchedItem)) {
      seenItemObjects.add(matchedItem);
      matchedItems.push(matchedItem);
    }
  }

  let subtotal = 0;
  for (const item of matchedItems) {
    const price = resolveStrictMockItemPrice(item);
    const qty = resolveStrictMockItemQuantity(item);
    if (price === null || qty === null) {
      return null;
    }
    subtotal += price * qty;
  }

  // Quy tắc mock cố định: 30.000 ₫/đơn có hàng (khớp INITIAL_DEMO_ORDERS & ApplyVoucherModal default 30000)
  const shippingFee = subtotal > 0 ? MOCK_PREVIEW_SHIPPING_FEE : 0;
  const voucherIds = Array.isArray(previewPayload?.voucher_ids)
    ? previewPayload.voucher_ids.map((v) => String(v).trim().toUpperCase())
    : [];

  let shopDiscount = 0;
  let platformDiscount = 0;
  let freeshipDiscount = 0;

  for (const vKey of voucherIds) {
    if ((vKey === 'SHOP_DISCOUNT_APPLE300K' || vKey === 'APPLE300K') && subtotal >= 10000000) {
      shopDiscount = Math.max(shopDiscount, 300000);
    } else if ((vKey === 'SHOP_DISCOUNT_1' || vKey === 'APPLE500') && subtotal >= 20000000) {
      shopDiscount = Math.max(shopDiscount, 500000);
    } else if ((vKey === 'TACA_DISCOUNT_TACA200K' || vKey === 'TACA200K') && subtotal >= 5000000) {
      platformDiscount = Math.max(platformDiscount, 200000);
    } else if ((vKey === 'TACA_DISCOUNT_1' || vKey === 'TACA10') && subtotal >= 500000) {
      platformDiscount = Math.max(platformDiscount, Math.min(Math.floor(subtotal * 0.1), 100000));
    } else if ((vKey === 'TACA_FREESHIP_1' || vKey === 'FREESHIP50K') && subtotal >= 150000) {
      freeshipDiscount = Math.max(freeshipDiscount, Math.min(shippingFee, 50000));
    }
  }

  const cappedProductDiscount = Math.min(subtotal, shopDiscount + platformDiscount);
  const totalDiscount = cappedProductDiscount + freeshipDiscount;
  const grandTotal = Math.max(0, subtotal + shippingFee - totalDiscount);

  return {
    subtotal,
    shipping_fee: shippingFee,
    discount: totalDiscount,
    tax: 0,
    grand_total: grandTotal,
    currency: 'VND',
  };
};

export const orderApi = {
  /**
   * Lấy danh sách đơn hàng của Buyer: GET /orders (khớp order-commerce-service spec)
   * @param {Object} params - Query params (page, size, status)
   */
  getOrders: async (params = { page: 1, size: 20 }, options = {}) => {
    if (!isMockMode()) {
      const response = await apiClient.get('/orders', {
        params,
        signal: options?.signal,
      });
      // Xử lý cả 2 chuẩn response envelope: { data: [...], meta } hoặc { data: { data: [...] } }
      const rawList = Array.isArray(response?.data) 
        ? response.data 
        : (Array.isArray(response?.data?.data) ? response.data.data : response?.data?.items);

      if (Array.isArray(rawList)) {
        return createResponseEnvelope(rawList, {
          total: response?.meta?.total || rawList.length,
          page: response?.meta?.page || params.page || 1,
          size: response?.meta?.size || params.size || 20,
          total_pages: response?.meta?.total_pages || 1,
        });
      }
      return createResponseEnvelope(rawList || [], { total: 0, page: 1, size: 20 });
    }
    
    const stored = getStoredOrders();
    const all = [...stored, ...INITIAL_DEMO_ORDERS];
    let filtered = all;
    if (params.status) {
      filtered = filtered.filter(o => o.status === params.status);
    }

    return createResponseEnvelope(filtered, {
      total: filtered.length,
      page: params.page || 1,
      size: params.size || 20
    });
  },

  /**
   * Lấy chi tiết đơn hàng: GET /orders/{orderId}
   * @param {string} orderId - ID của đơn hàng
   * @param {Object} [options] - { signal }
   */
  getOrderDetail: async (orderId, options = {}) => {
    if (!isMockMode()) {
      const response = await apiClient.get(`/orders/${encodeURIComponent(orderId)}`, {
        signal: options.signal,
      });
      const orderData = unwrapApiResponse(response);
      if (orderData) {
        return createResponseEnvelope(orderData);
      }
      throw new Error('Không tìm thấy dữ liệu đơn hàng từ máy chủ');
    }

    const stored = getStoredOrders();
    const all = [...stored, ...INITIAL_DEMO_ORDERS];
    const order = all.find(o => o.id === orderId || o.order_number === orderId);
    if (order) {
      return createResponseEnvelope(order);
    }
    throw new Error('Không tìm thấy đơn hàng');
  },

  /**
   * Tính toán trước đơn hàng và kiểm tra cảnh báo tồn kho/giá: POST /checkout/preview
   * Hợp đồng order-commerce-service spec §3.4
   * @param {Object} previewPayload - { cart_id, selected_item_ids, address_id, voucher_codes }
   * @param {Object} [options] - { signal }
   */
  previewCheckout: async (previewPayload, options = {}) => {
    if (!isMockMode()) {
      const config = options?.signal ? { signal: options.signal } : undefined;
      const response = await apiClient.post('/checkout/preview', previewPayload, config);
      const data = unwrapApiResponse(response);
      return createResponseEnvelope(data);
    }

    const summary = calculateMockPreviewSummary(previewPayload);
    if (!summary) {
      throw new Error('MOCK_CART_ITEMS_UNAVAILABLE');
    }

    return createResponseEnvelope({
      summary,
      ...summary,
      warnings: [],
    });
  },

  /**
   * Checkout chuẩn Backend: POST /checkout kèm Idempotency-Key bắt buộc
   * @param {Object} checkoutPayload - { cart_id, selected_item_ids, address_id, payment_method, voucher_ids }
   * @param {Object} [options] - { idempotencyKey }
   */
  checkout: async (checkoutPayload, options = {}) => {
    const idempotencyKey = options.idempotencyKey || generateIdempotencyKey();

    if (!isMockMode()) {
      return apiClient.post('/checkout', checkoutPayload, {
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
      });
    }

    // Mock response chuẩn Backend order-commerce-service §3.5
    const timestamp = Date.now().toString().slice(-6);
    const mockOrderNumber = `TC-${new Date().getFullYear()}${timestamp}`;
    const isVnpay = checkoutPayload.payment_method === 'VNPAY';

    return {
      data: {
        checkout_group_id: `group-${Date.now()}`,
        orders: [
          {
            order_id: `order-${Date.now()}`,
            order_number: mockOrderNumber,
            shop_id: 'shop-01',
            status: isVnpay ? 'PENDING_PAYMENT' : 'CONFIRMED',
            reservation_id: `res-${Date.now()}`,
            payment_status: isVnpay ? 'PENDING' : 'PENDING_COD',
          }
        ],
        payment_next_action: {
          type: isVnpay ? 'VNPAY_QR' : 'NONE',
          payment_id: isVnpay ? `pay-${Date.now()}` : null,
        },
        reservation_expires_at: isVnpay ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null,
      },
      meta: { request_id: `req-${Date.now()}` }
    };
  },

  /**
   * Tạo đơn hàng / Checkout thích ứng (tương thích cả giao diện cũ và backend mới)
   * @param {Object} orderData
   * @param {Object} [options] - { idempotencyKey }
   */
  createOrder: async (orderData, options = {}) => {
    const timestamp = Date.now().toString().slice(-6);
    const orderNum = `TC-${new Date().getFullYear().toString().slice(-2)}${timestamp}`;
    const paymentMethodStandard = orderData.payment_method === 'VNPAY QR' ? 'VNPAY' : (orderData.payment_method || 'COD');

    // Chuẩn hóa payload theo đúng hợp đồng Backend POST /checkout (checkout-docs §3.3)
    const voucherIds = Array.isArray(orderData.voucher_ids) && orderData.voucher_ids.length > 0
      ? orderData.voucher_ids.filter(Boolean).map(String)
      : isMockMode() && Array.isArray(orderData.voucher_codes)
        ? orderData.voucher_codes.filter(Boolean).map(String)
        : [];

    const addressId = orderData.address_id || orderData.shipping_address?.id || null;
    if (!isMockMode() && !addressId) {
      throw new Error('ADDRESS_ID_REQUIRED');
    }

    const resolvedCartId =
      orderData.cart_id ||
      (typeof window !== 'undefined' ? localStorage.getItem('taca_cart_id') : null) ||
      null;
    if (!isMockMode() && !resolvedCartId) {
      throw new Error('CART_ID_REQUIRED');
    }

    const checkoutPayload = {
      cart_id: resolvedCartId || 'mock-cart',
      selected_item_ids: Array.isArray(orderData.selected_item_ids)
        ? orderData.selected_item_ids.map(String)
        : (orderData.items || [])
            .map((item) => item?.item_id || item?.itemId || item?.id || item?.sku_id || item?.skuId || item?.product_id)
            .filter(Boolean)
            .map(String),
      address_id: addressId || 'addr-mock',
      payment_method: paymentMethodStandard,
      voucher_ids: voucherIds,
    };

    if (!isMockMode()) {
      // Gọi trực tiếp POST /checkout qua API Gateway kèm Idempotency-Key ổn định theo phiên thử
      const res = await orderApi.checkout(checkoutPayload, {
        idempotencyKey: options.idempotencyKey,
      });
      const resData = res?.data?.data || res?.data || {};
      const orders = resData?.orders || (resData?.data ? [resData.data] : []);
      if (orders.length > 0) {
        const current = getStoredOrders();
        saveStoredOrders([...orders, ...current]);
      }
      return res;
    }

    // Mock Mode tạo bản ghi local order chuẩn specs
    const newOrder = {
      id: `TACA${new Date().getFullYear().toString().slice(-2)}${timestamp}`,
      order_number: orderNum,
      status: paymentMethodStandard === 'VNPAY' ? 'PENDING_PAYMENT' : 'CONFIRMED',
      created_at: new Date().toISOString(),
      total_amount: orderData.total_amount || orderData.total || 0,
      shipping_fee: orderData.shipping_fee || 0,
      discount_amount: orderData.discount_amount || 0,
      payment_method: paymentMethodStandard,
      shop: { name: orderData.shopName || (orderData.items && orderData.items[0]?.shopName) || 'Taca Official Mall' },
      shipping_address: orderData.shipping_address || null,
      order_items: (orderData.items || []).map(item => ({
        product_id: item.product_id || item.productId || item.id || '',
        sku_id: item.sku_id || item.skuId || item.sku || item.id || '',
        product_name: item.name || item.title,
        variant_name: item.variant || item.sku || 'Tiêu chuẩn',
        unit_price: item.price,
        quantity: item.quantity,
        product_image: item.image || ''
      }))
    };

    const current = getStoredOrders();
    saveStoredOrders([newOrder, ...current]);

    return {
      data: {
        checkout_group_id: `group-${Date.now()}`,
        orders: [
          {
            order_id: newOrder.id,
            order_number: newOrder.order_number,
            shop_id: 'shop-01',
            status: paymentMethodStandard === 'VNPAY' ? 'PENDING_PAYMENT' : 'CONFIRMED',
            reservation_id: `res-${Date.now()}`,
            payment_status: paymentMethodStandard === 'VNPAY' ? 'PENDING' : 'PENDING_COD',
          }
        ],
        payment_next_action: {
          type: paymentMethodStandard === 'VNPAY' ? 'VNPAY_QR' : 'NONE',
          payment_id: paymentMethodStandard === 'VNPAY' ? `pay-${Date.now()}` : null,
        },
        reservation_expires_at: paymentMethodStandard === 'VNPAY' ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null,
      },
      meta: { request_id: `req-${Date.now()}` }
    };
  },

  /**
   * Kiểm tra trạng thái thanh toán từ Backend Payment: GET /payments/{paymentId}
   * Tái sử dụng paymentApi.getPaymentStatus thay vì gọi sai endpoint /status.
   * @param {string} paymentId
   */
  getPaymentStatus: async (paymentId, options = {}) => {
    return paymentApi.getPaymentStatus(paymentId, options);
  },

  /**
   * Lịch sử trạng thái đơn hàng: GET /orders/{orderId}/status
   */
  getOrderStatusTimeline: async (orderId, options = {}) => {
    if (!orderId) return null;
    if (!isMockMode()) {
      const response = await apiClient.get(`/orders/${encodeURIComponent(orderId)}/status`, {
        signal: options.signal,
      });
      return unwrapApiResponse(response);
    }

    const stored = getStoredOrders();
    const all = [...stored, ...INITIAL_DEMO_ORDERS];
    const order = all.find((o) => o.id === orderId || o.order_number === orderId);
    if (!order) return { order_id: orderId, status: 'CONFIRMED', timeline: [] };
    const createdAt = order.created_at || new Date().toISOString();
    const timeline = [{ status: order.status, occurred_at: createdAt, source: 'ORDER' }];
    return { order_id: order.id, status: order.status, timeline };
  },

  /**
   * Thông tin hóa đơn điện tử: GET /orders/{orderId}/invoice
   */
  getOrderInvoice: async (orderId, options = {}) => {
    if (!orderId) return null;
    if (!isMockMode()) {
      const response = await apiClient.get(`/orders/${encodeURIComponent(orderId)}/invoice`, {
        signal: options.signal,
      });
      const data = unwrapApiResponse(response);
      if (!data) return null;
      let taxBreakdownParsed = data.tax_breakdown;
      if (typeof data.tax_breakdown === 'string') {
        try {
          taxBreakdownParsed = JSON.parse(data.tax_breakdown);
        } catch {
          taxBreakdownParsed = null;
        }
      }
      return { ...data, taxBreakdownParsed };
    }

    await new Promise((r) => setTimeout(r, 150));
    const detailRes = await orderApi.getOrderDetail(orderId);
    const order = unwrapApiResponse(detailRes);
    const st = String(order?.status || '').toUpperCase();
    if (['PENDING_INVENTORY', 'PENDING_PAYMENT', 'CANCELLED'].includes(st)) {
      const err = new Error('Hóa đơn chưa phát hành');
      err.response = {
        status: 409,
        data: { error: { code: 'ORDER_INVOICE_NOT_READY', message: 'Hóa đơn chưa phát hành' } },
      };
      throw err;
    }
    const total = Number(order?.amounts?.grand_total ?? order?.total_amount ?? 0);
    return {
      invoice_id: `inv-${orderId}`,
      order_id: order?.id || orderId,
      status: 'ISSUED',
      invoice_number: `INV-${String(order?.order_number || orderId).slice(-8)}`,
      total_amount: total,
      taxBreakdownParsed: { vat_amount: Number(order?.amounts?.tax ?? 0) },
      pdf_url: `/api/v1/orders/${order?.id || orderId}/invoice/pdf`,
      issued_at: order?.created_at || new Date().toISOString(),
    };
  },

  /**
   * Tải PDF hóa đơn (authenticated blob): GET /orders/{orderId}/invoice/pdf
   */
  downloadOrderInvoicePdf: async (orderId, options = {}) => {
    if (!orderId) throw new Error('ORDER_ID_REQUIRED');
    if (!isMockMode()) {
      const blob = await apiClient.get(`/orders/${encodeURIComponent(orderId)}/invoice/pdf`, {
        responseType: 'blob',
        signal: options.signal,
      });
      return { blob, filename: `invoice-${orderId}.pdf` };
    }

    await new Promise((r) => setTimeout(r, 150));
    const content = `%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% Mock Taca Invoice ${orderId}\n%%EOF`;
    const blob =
      typeof Blob !== 'undefined'
        ? new Blob([content], { type: 'application/pdf' })
        : content;
    return { blob, filename: `invoice-${orderId}.pdf` };
  },

  /**
   * Bổ sung ảnh cover từ Product Catalog Service (GET /products/{productId}) cho OrderDetail.
   */
  getProductCoverMap: async (productIds = [], options = {}) => {
    const uniqueIds = Array.from(
      new Set((productIds || []).map((id) => String(id || '').trim()).filter(Boolean))
    );
    if (uniqueIds.length === 0) return {};

    const result = {};
    const missing = [];
    for (const id of uniqueIds) {
      if (productCoverCache.has(id)) {
        result[id] = productCoverCache.get(id);
      } else {
        missing.push(id);
      }
    }
    if (missing.length === 0 || isMockMode()) return result;

    const settled = await Promise.allSettled(
      missing.map((id) =>
        apiClient.get(`/products/${encodeURIComponent(id)}`, {
          ...(options.signal ? { signal: options.signal } : {}),
        })
      )
    );
    missing.forEach((id, idx) => {
      const entry = settled[idx];
      if (entry.status === 'fulfilled') {
        const cover = extractProductCoverUrl(entry.value);
        if (cover) productCoverCache.set(id, cover);
        result[id] = cover || '';
      } else {
        result[id] = '';
      }
    });
    return result;
  },

  /**
   * Hủy đơn hàng: PATCH /orders/{orderId}/cancel
   * @param {string} orderId
   * @param {number} version - Phiên bản đơn hàng (Optimistic Concurrency)
   * @param {string} reason - Lý do hủy
   * @param {Object} [options] - { idempotencyKey }
   */
  cancelOrder: async (orderId, version = 1, reason = 'BUYER_CANCEL', options = {}) => {
    const cleanReason = String(reason || 'BUYER_CANCEL').trim().slice(0, 500) || 'BUYER_CANCEL';
    const resolvedKey = options?.idempotencyKey || generateIdempotencyKey();

    if (!isMockMode()) {
      const res = await apiClient.patch(
        `/orders/${encodeURIComponent(orderId)}/cancel`,
        {
          reason: cleanReason,
          version,
        },
        {
          headers: {
            'Idempotency-Key': resolvedKey,
          },
        }
      );
      const data = unwrapApiResponse(res);
      return createResponseEnvelope(data ?? res);
    }

    const stored = getStoredOrders();
    const updated = stored.map((o) =>
      o.id === orderId || o.order_number === orderId ? { ...o, status: 'CANCELLED' } : o
    );
    saveStoredOrders(updated);
    return { data: { success: true } };
  },

  /**
   * Cập nhật trạng thái đơn hàng khi thanh toán thành công (kiểm tra trạng thái qua Backend Payment API)
   * @param {string} orderId
   * @param {string} paymentId
   */
  markOrderPaid: async (orderId, paymentId) => {
    if (!isMockMode()) {
      if (!paymentId) {
        throw new Error('PAYMENT_ID_REQUIRED');
      }
      const res = await paymentApi.getPaymentStatus(paymentId);
      const statusData = unwrapApiResponse(res) || {};
      if (statusData.status === 'SUCCESS') {
        const stored = getStoredOrders();
        const updated = stored.map(o => {
          if (o.id === orderId || o.order_id === orderId || o.order_number === orderId) {
            return {
              ...o,
              status: 'CONFIRMED',
              payment_status: 'SUCCESS',
              payment_id: paymentId,
              payment: {
                ...(o.payment || {}),
                payment_id: paymentId,
                status: 'SUCCESS',
              },
              paid_at: new Date().toISOString()
            };
          }
          return o;
        });
        saveStoredOrders(updated);
      }
      return createResponseEnvelope(statusData);
    }

    const stored = getStoredOrders();
    const updated = stored.map(o => {
      if (o.id === orderId || o.order_number === orderId) {
        return {
          ...o,
          status: 'CONFIRMED',
          payment_status: 'SUCCESS',
          payment_id: paymentId,
          paid_at: new Date().toISOString()
        };
      }
      return o;
    });
    saveStoredOrders(updated);
    return { data: { success: true } };
  }
};

export default orderApi;
