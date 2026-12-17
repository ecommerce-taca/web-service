import apiClient, { isMockMode, unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { extractProductCoverUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import { SELLER_MOCK_DATA } from '../../../services/seller.mock';
import {
  formatExportDateToUtcIso,
  mapSellerTabToBeStatus,
  normalizeSellerOrder,
  parseInvoiceTaxBreakdown,
} from '../utils/sellerOrderAdapter';

const STORAGE_KEY_SELLER_ORDERS = 'taca_seller_orders_data';
const productCoverCache = new Map();

const generateIdempotencyKey = (prefix = 'ord') =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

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
 * Lấy danh sách đơn hàng cho người bán: GET /api/v1/seller/orders
 * Chỉ gửi các query params mà BE `OrderReadController` thực sự hỗ trợ: shop_id, status, page, size.
 */
export const getSellerOrders = async (params = {}) => {
  const beStatus = mapSellerTabToBeStatus(params.status);

  if (!isMockMode()) {
    const queryParams = {
      page: params.page || 1,
      size: params.size || 20,
      ...(beStatus ? { status: beStatus } : {}),
      ...(params.shop_id ? { shop_id: params.shop_id } : {}),
    };
    const res = await apiClient.get('/seller/orders', {
      params: queryParams,
      ...(params.signal ? { signal: params.signal } : {}),
    });
    const raw = res?.data || res || {};
    const rawItems = Array.isArray(raw)
      ? raw
      : Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.orders)
      ? raw.orders
      : Array.isArray(raw.data)
      ? raw.data
      : [];

    const items = rawItems.map(normalizeSellerOrder);
    const total = Number(raw.total ?? res?.meta?.total ?? raw.meta?.total ?? items.length) || 0;
    const size = Number(raw.size ?? res?.meta?.size ?? raw.meta?.size ?? queryParams.size) || 20;
    const page = Number(raw.page ?? res?.meta?.page ?? raw.meta?.page ?? queryParams.page) || 1;
    const totalPages = Math.max(
      1,
      Number(raw.total_pages ?? res?.meta?.total_pages ?? raw.meta?.total_pages) ||
        Math.ceil(total / size) ||
        1
    );

    return {
      metrics: Array.isArray(raw.metrics) ? raw.metrics : [],
      items,
      total,
      page,
      size,
      total_pages: totalPages,
      meta: res?.meta || raw.meta || { page, size, total, total_pages: totalPages },
    };
  }

  await new Promise((r) => setTimeout(r, 200));

  const currentOrders = getStoredMockOrders();
  const { search, sort = 'newest', page = 1, size = 20 } = params;

  let items = (currentOrders.items || []).map(normalizeSellerOrder);

  if (beStatus) {
    items = items.filter((item) => item.status === beStatus);
  }

  if (search) {
    const q = search.toLowerCase();
    items = items.filter(
      (item) =>
        (item.id || '').toLowerCase().includes(q) ||
        (item.orderNumber || '').toLowerCase().includes(q) ||
        (item.buyerNameMasked || '').toLowerCase().includes(q) ||
        (item.product || '').toLowerCase().includes(q)
    );
  }

  if (sort === 'amount_desc') {
    items.sort((a, b) => b.grandTotal - a.grandTotal);
  } else if (sort === 'amount_asc') {
    items.sort((a, b) => a.grandTotal - b.grandTotal);
  } else if (sort === 'oldest') {
    items.reverse();
  }

  const total = items.length;
  const pageNum = Math.max(1, Number(page) || 1);
  const sizeNum = Math.max(1, Number(size) || 20);
  const start = (pageNum - 1) * sizeNum;
  const paged = items.slice(start, start + sizeNum);

  return {
    metrics: currentOrders.metrics || [],
    items: paged,
    total,
    page: pageNum,
    size: sizeNum,
    total_pages: Math.max(1, Math.ceil(total / sizeNum)),
  };
};

/**
 * Lấy số lượng đơn thực tế theo từng trạng thái cho 4 thẻ tổng quan từ meta.total của GET /seller/orders.
 */
export const getSellerOrderStatusCounts = async (shopId) => {
  const targetStatuses = ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED'];

  if (isMockMode()) {
    const currentOrders = getStoredMockOrders();
    const normalized = (currentOrders.items || []).map(normalizeSellerOrder);
    return targetStatuses.reduce((acc, st) => {
      acc[st] = normalized.filter((o) => o.status === st).length;
      return acc;
    }, {});
  }

  const settled = await Promise.allSettled(
    targetStatuses.map((status) =>
      getSellerOrders({ status, page: 1, size: 1, ...(shopId ? { shop_id: shopId } : {}) })
    )
  );

  return targetStatuses.reduce((acc, st, idx) => {
    const entry = settled[idx];
    acc[st] = entry.status === 'fulfilled' ? Number(entry.value?.total ?? 0) : null;
    return acc;
  }, {});
};

/**
 * Lấy chi tiết đơn hàng: GET /api/v1/seller/orders/{orderId}
 */
export const getSellerOrderById = async (orderId, options = {}) => {
  if (!isMockMode()) {
    const res = await apiClient.get(`/seller/orders/${encodeURIComponent(orderId)}`, {
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const detail = unwrapApiResponse(res);
    return detail ? normalizeSellerOrder(detail) : null;
  }

  const currentOrders = getStoredMockOrders();
  const found = currentOrders.items.find((item) => item.id === orderId || item.order_number === orderId);
  if (!found) {
    throw new Error(`Không tìm thấy đơn hàng ${orderId}`);
  }
  return normalizeSellerOrder(found);
};

/**
 * Lấy thông tin hóa đơn điện tử phía người bán: GET /api/v1/seller/orders/{orderId}/invoice
 * Lưu ý: InvoiceDownloadController `/orders/{id}/invoice/pdf` hiện chỉ cấp quyền Buyer;
 * Seller chỉ đọc JSON metadata từ endpoint này.
 */
export const getSellerOrderInvoice = async (orderId, options = {}) => {
  if (!isMockMode()) {
    const res = await apiClient.get(`/seller/orders/${encodeURIComponent(orderId)}/invoice`, {
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const data = unwrapApiResponse(res);
    if (!data) return null;
    return {
      ...data,
      taxBreakdownParsed: parseInvoiceTaxBreakdown(data.tax_breakdown),
    };
  }

  await new Promise((r) => setTimeout(r, 150));
  const detail = await getSellerOrderById(orderId);
  if (['PENDING_INVENTORY', 'PENDING_PAYMENT', 'CANCELLED'].includes(detail.status)) {
    const err = new Error('Hóa đơn chưa phát hành');
    err.response = {
      status: 409,
      data: { error: { code: 'ORDER_INVOICE_NOT_READY', message: 'Hóa đơn chưa phát hành' } },
    };
    throw err;
  }
  return {
    invoice_id: `inv-${orderId}`,
    order_id: detail.id,
    status: 'ISSUED',
    invoice_number: `INV-${String(detail.orderNumber || orderId).replace(/[^A-Z0-9]/gi, '').slice(-8)}`,
    total_amount: detail.grandTotal,
    tax_breakdown: JSON.stringify({ vat_rate: '8%', tax_amount: detail.amounts.tax || 0 }),
    taxBreakdownParsed: { vat_rate: '8%', tax_amount: detail.amounts.tax || 0 },
    pdf_url: `/api/v1/orders/${detail.id}/invoice/pdf`,
    issued_at: detail.createdAt || new Date().toISOString(),
  };
};

/**
 * Lấy ảnh cover sản phẩm bổ sung từ Product Catalog Service (`GET /api/v1/products/{productId}`).
 * Không làm lỗi chi tiết đơn hàng nếu sản phẩm đã bị ẩn/xóa hoặc mạng chậm.
 */
export const getProductCoverMap = async (productIds = [], options = {}) => {
  const uniqueIds = Array.from(
    new Set((productIds || []).map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return {};

  const result = {};
  const missingIds = [];

  for (const id of uniqueIds) {
    if (productCoverCache.has(id)) {
      result[id] = productCoverCache.get(id);
    } else {
      missingIds.push(id);
    }
  }

  if (missingIds.length === 0) return result;

  if (isMockMode()) {
    const mockProducts = SELLER_MOCK_DATA.products?.items || [];
    for (const id of missingIds) {
      const matched = mockProducts.find((p) => p.id === id || p.code === id);
      const url = matched?.image || '';
      if (url) productCoverCache.set(id, url);
      result[id] = url;
    }
    return result;
  }

  const settled = await Promise.allSettled(
    missingIds.map((id) =>
      apiClient.get(`/products/${encodeURIComponent(id)}`, {
        ...(options.signal ? { signal: options.signal } : {}),
      })
    )
  );

  missingIds.forEach((id, idx) => {
    const entry = settled[idx];
    if (entry.status === 'fulfilled') {
      const cover = extractProductCoverUrl(entry.value);
      if (cover) {
        productCoverCache.set(id, cover);
      }
      result[id] = cover || '';
    } else {
      result[id] = '';
    }
  });

  return result;
};

/**
 * Xử lý hoặc bàn giao vận chuyển đơn hàng: PATCH /api/v1/seller/orders/{orderId}/fulfill
 * - ACCEPT: CONFIRMED -> PROCESSING
 * - SHIP: PROCESSING -> SHIPPED (HTTP 200) hoặc PENDING_RECONCILIATION (HTTP 202)
 */
export const fulfillSellerOrder = async (
  orderId,
  { action = 'ACCEPT', carrier, version = 1, idempotencyKey } = {}
) => {
  const cleanAction = String(action || 'ACCEPT').trim().toUpperCase();
  const body =
    cleanAction === 'SHIP'
      ? { action: 'SHIP', carrier, version }
      : { action: 'ACCEPT', version };

  if (!isMockMode()) {
    try {
      const resolvedKey = idempotencyKey || generateIdempotencyKey('fulfill');
      const res = await apiClient.patch(
        `/seller/orders/${encodeURIComponent(orderId)}/fulfill`,
        body,
        { headers: { 'Idempotency-Key': resolvedKey } }
      );
      const payload = unwrapApiResponse(res) || res;
      const isPendingReconciliation = payload?.status === 'PENDING_RECONCILIATION';
      return {
        ...payload,
        isPendingReconciliation,
        idempotencyKey: resolvedKey,
      };
    } catch (err) {
      console.warn(`Lỗi gọi PATCH /seller/orders/${orderId}/fulfill:`, err);
      throw err;
    }
  }

  await new Promise((r) => setTimeout(r, 300));
  const currentOrders = getStoredMockOrders();
  const updatedItems = currentOrders.items.map((item) => {
    if (item.id === orderId) {
      if (cleanAction === 'SHIP') {
        return {
          ...item,
          status: 'SHIPPED',
          status_type: 'shipping',
          carrier: carrier || item.carrier,
          version: (item.version || 1) + 1,
        };
      }
      return {
        ...item,
        status: 'PROCESSING',
        status_type: 'preparing',
        carrier: carrier || item.carrier,
        version: (item.version || 1) + 1,
      };
    }
    return item;
  });

  saveStoredMockOrders({ ...currentOrders, items: updatedItems });
  return {
    order_id: orderId,
    status: cleanAction === 'SHIP' ? 'SHIPPED' : 'PROCESSING',
    version: version + 1,
    isPendingReconciliation: false,
  };
};

/**
 * Xác nhận đơn hàng hàng loạt: POST /api/v1/seller/orders/bulk-accept
 */
export const bulkAcceptSellerOrders = async (orderIds = [], { idempotencyKey } = {}) => {
  if (!isMockMode()) {
    try {
      const resolvedKey = idempotencyKey || generateIdempotencyKey('bulk');
      const res = await apiClient.post(
        '/seller/orders/bulk-accept',
        { order_ids: orderIds },
        { headers: { 'Idempotency-Key': resolvedKey } }
      );
      const inner = res?.data && typeof res.data === 'object' ? res.data : res;
      const succeeded = Array.isArray(inner?.succeeded) ? inner.succeeded : [];
      const failed = Array.isArray(inner?.failed) ? inner.failed : [];
      const meta = res?.meta || {
        requested: orderIds.length,
        succeeded_count: succeeded.length,
        failed_count: failed.length,
      };
      return {
        ...res,
        succeeded,
        failed,
        meta,
        idempotencyKey: resolvedKey,
      };
    } catch (err) {
      console.warn('Lỗi gọi API /seller/orders/bulk-accept:', err);
      throw err;
    }
  }

  await new Promise((r) => setTimeout(r, 400));
  const currentOrders = getStoredMockOrders();
  const succeeded = [];
  const updatedItems = currentOrders.items.map((item) => {
    if (orderIds.includes(item.id)) {
      succeeded.push({ order_id: item.id, status: 'PROCESSING', version: (item.version || 1) + 1 });
      return {
        ...item,
        status: 'PROCESSING',
        status_type: 'preparing',
        version: (item.version || 1) + 1,
      };
    }
    return item;
  });

  saveStoredMockOrders({ ...currentOrders, items: updatedItems });
  return {
    data: { succeeded, failed: [] },
    succeeded,
    failed: [],
    meta: { requested: orderIds.length, succeeded_count: succeeded.length, failed_count: 0 },
  };
};

/**
 * Lấy thông tin vận đơn của đơn hàng phía Seller: GET /api/v1/seller/orders/{orderId}/shipment
 */
export const getSellerOrderShipment = async (orderId, options = {}) => {
  if (!orderId) return null;
  if (!isMockMode()) {
    try {
      const res = await apiClient.get(`/seller/orders/${encodeURIComponent(orderId)}/shipment`, {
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
 * Lấy danh sách hãng vận chuyển và biểu phí: GET /api/v1/seller/orders/{orderId}/shipment/carriers
 */
export const getShipmentCarriers = async (orderId, options = {}) => {
  if (!isMockMode()) {
    const res = await apiClient.get(
      `/seller/orders/${encodeURIComponent(orderId)}/shipment/carriers`,
      ...(options.signal ? [{ signal: options.signal }] : [])
    );
    return unwrapApiResponse(res) || res;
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
 * Xuất danh sách đơn hàng ra file Excel hoặc CSV: GET /api/v1/seller/orders/export
 */
export const exportSellerOrders = async (params = {}) => {
  const exportFormat = String(params.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
  const beStatus = mapSellerTabToBeStatus(params.status);
  const fromIso = formatExportDateToUtcIso(params.from, false);
  const toIso = formatExportDateToUtcIso(params.to, true);

  if (!isMockMode()) {
    const res = await apiClient.get('/seller/orders/export', {
      params: {
        ...(params.shop_id ? { shop_id: params.shop_id } : {}),
        ...(beStatus ? { status: beStatus } : {}),
        ...(fromIso ? { from: fromIso } : {}),
        ...(toIso ? { to: toIso } : {}),
        format: exportFormat,
      },
    });
    return unwrapApiResponse(res) || res;
  }

  await new Promise((r) => setTimeout(r, 500));
  const currentOrders = getStoredMockOrders();
  const count = currentOrders?.items?.length || 0;

  return {
    export_url: `https://storage.example/signed-download/orders-export-${Date.now()}.${exportFormat}`,
    format: exportFormat,
    row_count: count,
    generated_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  };
};

/**
 * Hủy đơn hàng phía người bán: POST /api/v1/seller/orders/{orderId}/cancel
 * Strict payload: { reason, version } kèm Idempotency-Key.
 */
export const cancelSellerOrder = async (
  orderId,
  { reason = 'SELLER_REQUEST', version = 1, idempotencyKey } = {}
) => {
  const cleanReason = String(reason || 'SELLER_REQUEST').trim().slice(0, 500) || 'SELLER_REQUEST';

  if (!isMockMode()) {
    try {
      const resolvedKey = idempotencyKey || generateIdempotencyKey('cancel');
      const res = await apiClient.post(
        `/seller/orders/${encodeURIComponent(orderId)}/cancel`,
        { reason: cleanReason, version },
        { headers: { 'Idempotency-Key': resolvedKey } }
      );
      return unwrapApiResponse(res) || res;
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
        status: 'CANCELLED',
        status_type: 'cancelled',
        cancel_reason: cleanReason,
        version: (item.version || 1) + 1,
      };
    }
    return item;
  });

  saveStoredMockOrders({ ...currentOrders, items: updatedItems });
  return {
    order_id: orderId,
    status: 'CANCELLED',
    reason: 'SELLER_REQUEST',
    version: version + 1,
  };
};
