import apiClient, { isMockMode, unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { SELLER_MOCK_DATA } from '../../../services/seller.mock';

const STORAGE_KEY_SELLER_ORDERS = 'taca_seller_orders_data';

const getStoredMockOrders = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SELLER_ORDERS);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (err) {
    console.warn('Lỗi đọc mock orders từ localStorage:', err);
  }
  return SELLER_MOCK_DATA.orders;
};

const saveStoredMockOrders = (ordersData) => {
  try {
    localStorage.setItem(STORAGE_KEY_SELLER_ORDERS, JSON.stringify(ordersData));
  } catch (err) {
    console.warn('Lỗi ghi mock orders vào localStorage:', err);
  }
};

/**
 * Lấy danh sách đơn hàng cho người bán
 * @param {Object} params - { status, page, size, search }
 */
export const getSellerOrders = async (params = {}) => {
  if (!isMockMode()) {
    const res = await apiClient.get('/seller/orders', { params });
    const raw = res?.data || res || {};
    const items = Array.isArray(raw)
      ? raw
      : Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.orders)
      ? raw.orders
      : Array.isArray(raw.data)
      ? raw.data
      : [];
    const total = Number(raw.total ?? raw.meta?.total ?? items.length) || 0;
    const size = Number(raw.size ?? raw.meta?.size ?? params.size ?? 20) || 20;
    const page = Number(raw.page ?? raw.meta?.page ?? params.page ?? 1) || 1;
    const totalPages = Math.max(1, Number(raw.total_pages ?? raw.meta?.total_pages) || Math.ceil(total / size) || 1);
    return {
      metrics: Array.isArray(raw.metrics) ? raw.metrics : [],
      items,
      total,
      page,
      size,
      total_pages: totalPages,
    };
  }

  // Giả lập độ trễ mạng trong môi trường Mock
  await new Promise((r) => setTimeout(r, 200));

  const currentOrders = getStoredMockOrders();
  const { status, search, sort = 'newest', page = 1, size = 20 } = params;

  let items = [...currentOrders.items];

  if (status && status !== 'all') {
    items = items.filter((item) => item.status_type === status);
  }

  if (search) {
    const q = search.toLowerCase();
    items = items.filter(
      (item) =>
        (item.id || '').toLowerCase().includes(q) ||
        (item.customer || '').toLowerCase().includes(q) ||
        (item.product || '').toLowerCase().includes(q)
    );
  }

  const parseAmountVal = (o) => Number(String(o.cod_amount || o.amount || '0').replace(/\D/g, '')) || 0;
  if (sort === 'amount_desc') {
    items.sort((a, b) => parseAmountVal(b) - parseAmountVal(a));
  } else if (sort === 'amount_asc') {
    items.sort((a, b) => parseAmountVal(a) - parseAmountVal(b));
  } else if (sort === 'oldest') {
    items.reverse();
  }

  const total = items.length;
  const pageNum = Math.max(1, Number(page) || 1);
  const sizeNum = Math.max(1, Number(size) || 20);
  const start = (pageNum - 1) * sizeNum;
  const paged = items.slice(start, start + sizeNum);

  return {
    metrics: currentOrders.metrics,
    items: paged,
    total,
    page: pageNum,
    size: sizeNum,
    total_pages: Math.max(1, Math.ceil(total / sizeNum)),
  };
};

/**
 * Lấy chi tiết đơn hàng
 * @param {string} orderId
 */
export const getSellerOrderById = async (orderId) => {
  if (!isMockMode()) {
    const res = await apiClient.get(`/seller/orders/${orderId}`);
    return res?.data || res;
  }

  const currentOrders = getStoredMockOrders();
  const found = currentOrders.items.find((item) => item.id === orderId);
  if (!found) {
    throw new Error(`Không tìm thấy đơn hàng ${orderId}`);
  }
  return found;
};

/**
 * Xử lý hoặc bàn giao vận chuyển đơn hàng (SLA Fulfill)
 * @param {string} orderId
 * @param {Object} payload - { action: 'ACCEPT'|'SHIP', carrier, version }
 */
export const fulfillSellerOrder = async (orderId, { action = 'ACCEPT', carrier, version = 1 } = {}) => {
  if (!isMockMode()) {
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `fulfill-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await apiClient.patch(
        `/seller/orders/${orderId}/fulfill`,
        {
          action,
          carrier,
          version,
        },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      return res?.data || res;
    } catch (err) {
      console.warn(`Lỗi gọi PATCH /seller/orders/${orderId}/fulfill:`, err);
      throw err;
    }
  }

  await new Promise((r) => setTimeout(r, 300));
  const currentOrders = getStoredMockOrders();
  const updatedItems = currentOrders.items.map((item) => {
    if (item.id === orderId) {
      if (action === 'SHIP') {
        return {
          ...item,
          status: 'Đang giao',
          status_type: 'shipping',
          carrier: carrier || item.carrier,
          sla: 'Đang giao',
        };
      }
      return {
        ...item,
        status: 'Chuẩn bị hàng',
        status_type: 'preparing',
        carrier: carrier || item.carrier,
      };
    }
    return item;
  });

  const updatedOrders = {
    ...currentOrders,
    items: updatedItems,
  };
  saveStoredMockOrders(updatedOrders);
  return { success: true, orderId, action, carrier };
};

/**
 * Xác nhận đơn hàng hàng loạt
 * @param {Array<string>} orderIds
 */
export const bulkAcceptSellerOrders = async (orderIds = []) => {
  if (!isMockMode()) {
    try {
      const idempotencyKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
      const res = await apiClient.post(
        '/seller/orders/bulk-accept',
        { order_ids: orderIds },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      return res?.data || res;
    } catch (err) {
      console.warn('Lỗi gọi API /seller/orders/bulk-accept:', err);
      throw err;
    }
  }

  await new Promise((r) => setTimeout(r, 400));
  const currentOrders = getStoredMockOrders();
  const updatedItems = currentOrders.items.map((item) => {
    if (orderIds.includes(item.id)) {
      return {
        ...item,
        status: 'Chuẩn bị hàng',
        status_type: 'preparing',
      };
    }
    return item;
  });

  const updatedOrders = {
    ...currentOrders,
    items: updatedItems,
  };
  saveStoredMockOrders(updatedOrders);
  return { success: true, count: orderIds.length };
};

/**
 * Lấy thông tin vận đơn của đơn hàng phía Seller: GET /api/v1/seller/orders/{orderId}/shipment
 * @param {string} orderId
 * @param {Object} options - { signal }
 */
export const getSellerOrderShipment = async (orderId, options = {}) => {
  if (!orderId) return null;
  if (!isMockMode()) {
    try {
      const res = await apiClient.get(`/seller/orders/${orderId}/shipment`, {
        signal: options.signal,
      });
      return unwrapApiResponse(res) || null;
    } catch (err) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
        throw err;
      }
      if (err?.response?.status === 404) {
        return null;
      }
      throw err;
    }
  }

  await new Promise((r) => setTimeout(r, 150));
  return {
    shipment_id: `shp-${orderId}`,
    order_id: String(orderId),
    shop_id: 'shop-01',
    carrier: 'GHN',
    tracking_code: `GHN${String(orderId).replace(/\D/g, '').padEnd(9, '240827')}`,
    status: 'IN_TRANSIT',
    shipping_fee: 32000,
    checkout_shipping_fee: 32000,
    carrier_quoted_fee: 32000,
    currency: 'VND',
    estimated_delivery: { min_date: '2026-09-01', max_date: '2026-09-03' },
    version: 1,
    timeline: [
      {
        status: 'CREATED',
        occurred_at: '2026-08-28T14:30:00Z',
        source: 'SYSTEM',
        note: 'Đã tạo vận đơn',
      },
      {
        status: 'IN_TRANSIT',
        occurred_at: '2026-08-29T10:15:00Z',
        source: 'CARRIER',
        note: 'Đang luân chuyển đến người nhận',
      },
    ],
    created_at: '2026-08-28T14:30:00Z',
  };
};

/**
 * Lấy danh sách hãng vận chuyển và so sánh biểu phí trước khi giao hàng (MISS-003)
 * @param {string} orderId
 */
export const getShipmentCarriers = async (orderId) => {
  if (!isMockMode()) {
    const res = await apiClient.get(`/seller/orders/${orderId}/shipment/carriers`);
    return res?.data || res;
  }

  await new Promise((r) => setTimeout(r, 250));
  return {
    order_id: orderId,
    carriers: [
      {
        carrier: 'GHN',
        name: 'Giao Hàng Nhanh (GHN Express)',
        available: true,
        fee: 32000,
        currency: 'VND',
        estimate: { min_days: 2, max_days: 4 },
      },
      {
        carrier: 'SPX',
        name: 'Shopee Express (SPX Express)',
        available: true,
        fee: 28000,
        currency: 'VND',
        estimate: { min_days: 3, max_days: 5 },
      },
      {
        carrier: 'J&T',
        name: 'J&T Express',
        available: false,
        fee: null,
        currency: 'VND',
        estimate: null,
        unavailable_reason: 'REGION_NOT_COVERED',
      },
    ],
    quote_expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  };
};

/**
 * Xuất danh sách đơn hàng ra file Excel hoặc CSV (MISS-006)
 * @param {Object} params - { status, from, to, format }
 */
export const exportSellerOrders = async (params = {}) => {
  const exportFormat = params.format || 'xlsx';
  if (!isMockMode()) {
    const res = await apiClient.get('/seller/orders/export', {
      params: {
        ...params,
        format: exportFormat,
      },
    });
    return res?.data || res;
  }

  await new Promise((r) => setTimeout(r, 500));
  const currentOrders = getStoredMockOrders();
  const count = currentOrders?.items?.length || 0;

  // Tạo mock signed download URL
  return {
    export_url: `https://storage.example/signed-download/orders-export-${Date.now()}.${exportFormat}`,
    format: exportFormat,
    row_count: count,
    generated_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  };
};

/**
 * Hủy đơn hàng phía người bán theo quy định (MISS-007)
 * @param {string} orderId
 * @param {Object} payload - { reason, version }
 */
export const cancelSellerOrder = async (orderId, { reason = 'SELLER_REQUEST', version = 1 } = {}) => {
  if (!isMockMode()) {
    try {
      const idempotencyKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
      const res = await apiClient.post(
        `/seller/orders/${orderId}/cancel`,
        { reason, version },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      return res?.data || res;
    } catch (err) {
      console.warn(`Lỗi gọi POST /seller/orders/${orderId}/cancel:`, err);
      throw err;
    }
  }

  await new Promise((r) => setTimeout(r, 350));
  const currentOrders = getStoredMockOrders();
  const updatedItems = currentOrders.items.map((item) => {
    if (item.id === orderId) {
      return {
        ...item,
        status: 'Đã hủy',
        status_type: 'cancelled',
        cancel_reason: reason,
        version: (item.version || 1) + 1,
      };
    }
    return item;
  });

  const updatedOrders = {
    ...currentOrders,
    items: updatedItems,
  };
  saveStoredMockOrders(updatedOrders);
  return {
    order_id: orderId,
    status: 'CANCELLED',
    reason,
    version: version + 1,
  };
};
