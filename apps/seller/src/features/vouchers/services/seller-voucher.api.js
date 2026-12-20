import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import { SELLER_MOCK_DATA } from '../../../services/seller.mock';

const STORAGE_KEY_SELLER_VOUCHERS = 'taca_seller_vouchers_data';

const getStoredMockVouchers = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SELLER_VOUCHERS);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (err) {
    console.warn('Lỗi đọc mock vouchers từ localStorage:', err);
  }
  return SELLER_MOCK_DATA.vouchers;
};

const saveStoredMockVouchers = (vouchersData) => {
  try {
    localStorage.setItem(STORAGE_KEY_SELLER_VOUCHERS, JSON.stringify(vouchersData));
  } catch (err) {
    console.warn('Lỗi ghi mock vouchers vào localStorage:', err);
  }
};

const ALLOWED_SELLER_VOUCHER_STATUSES = new Set(['ACTIVE', 'INACTIVE', 'EXPIRED']);

/**
 * Chuẩn hóa query params cho GET /seller/vouchers ở Live mode (VoucherManagementController.java).
 * Chỉ cho phép: status (ACTIVE|INACTIVE|EXPIRED), code, page, size.
 */
export const buildSellerVoucherQueryParams = (params = {}) => {
  const query = {};
  const rawStatus = String(params.status || '').trim().toUpperCase();
  if (ALLOWED_SELLER_VOUCHER_STATUSES.has(rawStatus)) {
    query.status = rawStatus;
  }
  const rawCode = String(params.code ?? params.search ?? '').trim();
  if (rawCode) {
    query.code = rawCode;
  }
  const pageNum = Math.max(1, Number(params.page) || 1);
  const sizeNum = Math.min(100, Math.max(1, Number(params.size) || 20));
  query.page = pageNum;
  query.size = sizeNum;
  return query;
};

/**
 * Lấy danh sách voucher của cửa hàng
 * @param {Object} params - { status, page, size, code, search }
 */
export const getSellerVouchers = async (params = {}) => {
  if (!isMockMode()) {
    const liveParams = buildSellerVoucherQueryParams(params);
    const res = await apiClient.get('/seller/vouchers', { params: liveParams });
    const raw = res?.data || res || {};
    const items = Array.isArray(raw)
      ? raw
      : Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.vouchers)
      ? raw.vouchers
      : Array.isArray(raw.data)
      ? raw.data
      : [];
    const total = Number(raw.total ?? raw.meta?.total ?? items.length) || 0;
    const size = Number(raw.size ?? raw.meta?.size ?? liveParams.size ?? 20) || 20;
    const page = Number(raw.page ?? raw.meta?.page ?? liveParams.page ?? 1) || 1;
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

  await new Promise((r) => setTimeout(r, 200));

  const currentVouchers = getStoredMockVouchers();
  const { status, search, discountType, sort = 'newest', page = 1, size = 20 } = params;

  let items = [...currentVouchers.items];

  if (status && status !== 'all') {
    items = items.filter((item) => item.status_type === status);
  }

  if (discountType && discountType !== 'ALL') {
    items = items.filter((item) => {
      if (item.discount_type) return item.discount_type === discountType;
      const t = (item.type || '').toLowerCase();
      if (discountType === 'FIXED') return t.includes('đơn') || t.includes('tiền');
      if (discountType === 'PERCENT') return t.includes('%') || t.includes('phần trăm');
      if (discountType === 'SHIPPING') return t.includes('ship');
      return true;
    });
  }

  if (search) {
    const q = search.toLowerCase();
    items = items.filter(
      (item) =>
        (item.code || '').toLowerCase().includes(q) ||
        (item.name || '').toLowerCase().includes(q)
    );
  }

  if (sort === 'code_asc') {
    items.sort((a, b) => (a.code || '').localeCompare(b.code || ''));
  } else if (sort === 'used_desc') {
    items.sort((a, b) => (Number(b.used || b.used_count) || 0) - (Number(a.used || a.used_count) || 0));
  } else if (sort === 'oldest') {
    items.reverse();
  }

  const total = items.length;
  const pageNum = Math.max(1, Number(page) || 1);
  const sizeNum = Math.max(1, Number(size) || 20);
  const start = (pageNum - 1) * sizeNum;
  const paged = items.slice(start, start + sizeNum);

  return {
    metrics: currentVouchers.metrics,
    items: paged,
    total,
    page: pageNum,
    size: sizeNum,
    total_pages: Math.max(1, Math.ceil(total / sizeNum)),
  };
};

const generateVoucherIdempotencyKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `vch-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const toNumericAmount = (raw) => {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const digits = String(raw ?? '').replace(/[^0-9]/g, '');
  return digits ? Number(digits) : 0;
};

const toIsoTimestamp = (raw, endOfDay = false) => {
  if (!raw) return undefined;
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return `${str}T${endOfDay ? '23:59:59Z' : '00:00:00Z'}`;
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};

export const normalizeSellerVoucherPayload = (voucherData = {}, includeVersion = false) => {
  const rawType = String(voucherData.discount_type || voucherData.discountType || 'FIXED').toUpperCase();
  const discountType = rawType === 'PERCENT' ? 'PERCENT' : 'FIXED';
  const payload = {
    code: String(voucherData.code || '').trim().toUpperCase(),
    discount_type: discountType,
    value: toNumericAmount(voucherData.value ?? voucherData.discountValue),
    min_order: toNumericAmount(voucherData.min_order ?? voucherData.minOrder),
    usage_limit: Number(voucherData.usage_limit ?? voucherData.usageLimit ?? 100) || 100,
    starts_at: toIsoTimestamp(voucherData.starts_at ?? voucherData.start_date, false),
    expires_at: toIsoTimestamp(voucherData.expires_at ?? voucherData.end_date, true),
  };
  const rawTitle = String(voucherData.title ?? voucherData.name ?? '').trim();
  if (rawTitle) {
    payload.title = rawTitle.slice(0, 128);
  }
  const maxDiscount = toNumericAmount(voucherData.max_discount_amount ?? voucherData.maxDiscountAmount);
  if (discountType === 'PERCENT' && maxDiscount > 0) {
    payload.max_discount_amount = maxDiscount;
  }
  if (includeVersion) {
    payload.version = Number(voucherData.version) || 1;
  }
  return payload;
};

/**
 * Tạo mới voucher cho cửa hàng
 * @param {Object} voucherData
 */
export const createSellerVoucher = async (voucherData) => {
  if (!isMockMode()) {
    try {
      const payload = normalizeSellerVoucherPayload(voucherData, false);
      const res = await apiClient.post('/seller/vouchers', payload, {
        headers: { 'Idempotency-Key': generateVoucherIdempotencyKey() },
      });
      return res?.data || res;
    } catch (err) {
      console.warn('Lỗi khi gọi POST /seller/vouchers:', err);
      throw err;
    }
  }

  await new Promise((r) => setTimeout(r, 300));
  const currentVouchers = getStoredMockVouchers();

  const newVoucher = {
    code: voucherData.code || `PROMO_${Date.now()}`,
    name: voucherData.name || 'Voucher khuyến mãi',
    discount_type: voucherData.discountType || 'FIXED',
    type:
      voucherData.discountType === 'FIXED'
        ? 'Giảm số tiền'
        : voucherData.discountType === 'SHIPPING'
        ? 'Hỗ trợ vận chuyển'
        : 'Phần trăm',
    discount: voucherData.discountValue || '0 ₫',
    condition: `Đơn từ ${voucherData.minOrder || '0 ₫'}`,
    used: 0,
    total: Number(voucherData.usageLimit) || 1000,
    time_range: voucherData.dateRange || '',
    status: 'Đang chạy',
    status_type: 'active',
  };

  const updatedVouchers = {
    ...currentVouchers,
    items: [newVoucher, ...currentVouchers.items],
  };

  saveStoredMockVouchers(updatedVouchers);
  return newVoucher;
};

/**
 * Cập nhật voucher cửa hàng (MISS-008)
 * @param {string} voucherId
 * @param {Object} voucherData
 */
export const updateSellerVoucher = async (voucherId, voucherData = {}) => {
  if (!isMockMode()) {
    try {
      const payload = normalizeSellerVoucherPayload(voucherData, true);
      const res = await apiClient.put(`/seller/vouchers/${voucherId}`, payload, {
        headers: { 'Idempotency-Key': generateVoucherIdempotencyKey() },
      });
      return res?.data || res;
    } catch (err) {
      console.warn(`Lỗi khi gọi PUT /seller/vouchers/${voucherId}:`, err);
      throw err;
    }
  }

  await new Promise((r) => setTimeout(r, 300));
  const currentVouchers = getStoredMockVouchers();
  const updatedItems = currentVouchers.items.map((item) => {
    const id = item.voucher_id || item.id || item.code;
    if (id === voucherId || item.code === voucherId) {
      return {
        ...item,
        name: voucherData.name || item.name,
        discount: voucherData.discountValue || item.discount,
        condition: voucherData.minOrder ? `Đơn từ ${voucherData.minOrder}` : item.condition,
        total: voucherData.usageLimit || voucherData.total || item.total,
        time_range: voucherData.dateRange || item.time_range,
        version: (item.version || 1) + 1,
      };
    }
    return item;
  });

  const updatedVouchers = {
    ...currentVouchers,
    items: updatedItems,
  };
  saveStoredMockVouchers(updatedVouchers);
  return { success: true, voucherId, ...voucherData };
};

/**
 * Kết thúc sớm / dừng kích hoạt voucher cửa hàng (MISS-008)
 * @param {string} voucherId
 * @param {Object} options - { version }
 */
export const deleteSellerVoucher = async (voucherId, { version = 1 } = {}) => {
  if (!isMockMode()) {
    try {
      const res = await apiClient.delete(`/seller/vouchers/${voucherId}`, {
        data: { version },
        headers: { 'Idempotency-Key': generateVoucherIdempotencyKey() },
      });
      return res?.data || res;
    } catch (err) {
      console.warn(`Lỗi khi gọi DELETE /seller/vouchers/${voucherId}:`, err);
      throw err;
    }
  }

  await new Promise((r) => setTimeout(r, 300));
  const currentVouchers = getStoredMockVouchers();
  const updatedItems = currentVouchers.items.map((item) => {
    const id = item.voucher_id || item.id || item.code;
    if (id === voucherId || item.code === voucherId) {
      return {
        ...item,
        status: 'Đã kết thúc',
        status_type: 'expired',
        version: (item.version || 1) + 1,
      };
    }
    return item;
  });

  const updatedVouchers = {
    ...currentVouchers,
    items: updatedItems,
  };
  saveStoredMockVouchers(updatedVouchers);
  return { data: { voucher_id: voucherId, status: 'INACTIVE' } };
};
