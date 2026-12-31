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

const formatVndAmount = (value) =>
  `${Math.round(Math.max(0, Number(value) || 0)).toLocaleString('vi-VN')} ₫`;

const formatViShortDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
};

const SELLER_STATUS_MAP = {
  ACTIVE: { label: 'Đang chạy', type: 'active' },
  INACTIVE: { label: 'Tạm dừng', type: 'inactive' },
  EXPIRED: { label: 'Đã kết thúc', type: 'expired' },
  UPCOMING: { label: 'Sắp diễn ra', type: 'upcoming' },
};

/**
 * Chuẩn hóa item trả về từ GET /seller/vouchers (VoucherManagementController.java)
 * để hiển thị nhất quán trên VouchersPage.jsx ở cả Live và Mock mode.
 */
export const normalizeSellerVoucherItem = (raw = {}) => {
  if (!raw || typeof raw !== 'object') return raw;
  const discountType = String(raw.discount_type || '').trim().toUpperCase();
  const isPercent = discountType === 'PERCENT';
  const isShipping = discountType === 'SHIPPING' || discountType === 'FREESHIP' || raw.scope === 'FREESHIP';
  const rawValue = Number(raw.value ?? 0) || 0;
  const maxDiscount = Number(raw.max_discount_amount ?? raw.max_discount ?? 0) || 0;
  const minOrder = Number(raw.min_order ?? 0) || 0;
  const used = Number(raw.used ?? raw.used_count ?? 0) || 0;
  const total = Number(raw.total ?? raw.usage_limit ?? 0) || 0;
  const rawStatus = String(raw.raw_status || raw.status || '').trim().toUpperCase();
  const mappedStatus = SELLER_STATUS_MAP[rawStatus];

  const type =
    raw.type ||
    (isShipping ? 'Hỗ trợ vận chuyển' : isPercent ? 'Phần trăm' : 'Giảm số tiền');

  let discount = raw.discount;
  if (!discount) {
    if (isPercent) {
      discount =
        maxDiscount > 0
          ? `${rawValue}% (tối đa ${formatVndAmount(maxDiscount)})`
          : `${rawValue}%`;
    } else {
      discount = formatVndAmount(rawValue);
    }
  }

  const condition =
    raw.condition ||
    (minOrder > 0 ? `Đơn từ ${formatVndAmount(minOrder)}` : 'Không giới hạn');

  let timeRange = raw.time_range || '';
  if (!timeRange && (raw.starts_at || raw.expires_at)) {
    const startText = formatViShortDate(raw.starts_at);
    const endText = formatViShortDate(raw.expires_at);
    if (startText && endText) {
      timeRange = `${startText} – ${endText}`;
    } else {
      timeRange = startText || endText;
    }
  }

  return {
    ...raw,
    title: raw.title || raw.name || '',
    name: raw.name || raw.title || '',
    type,
    discount,
    condition,
    used,
    total,
    time_range: timeRange,
    raw_status: mappedStatus ? rawStatus : raw.raw_status || raw.status,
    status: mappedStatus ? mappedStatus.label : raw.status,
    status_type: raw.status_type || (mappedStatus ? mappedStatus.type : 'inactive'),
  };
};

/**
 * Lấy danh sách voucher của cửa hàng
 * @param {Object} params - { status, page, size, code, search }
 */
export const getSellerVouchers = async (params = {}, options = {}) => {
  if (!isMockMode()) {
    const liveParams = buildSellerVoucherQueryParams(params);
    const res = await apiClient.get('/seller/vouchers', {
      params: liveParams,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const raw = res?.data || res || {};
    const topMeta = res?.meta || raw.meta || {};
    const rawItems = Array.isArray(raw)
      ? raw
      : Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.vouchers)
      ? raw.vouchers
      : Array.isArray(raw.data)
      ? raw.data
      : [];
    const items = rawItems.map(normalizeSellerVoucherItem);
    const total = Number(raw.total ?? topMeta.total ?? items.length) || 0;
    const size = Number(raw.size ?? topMeta.size ?? liveParams.size ?? 20) || 20;
    const page = Number(raw.page ?? topMeta.page ?? liveParams.page ?? 1) || 1;
    const totalPages = Math.max(1, Number(raw.total_pages ?? topMeta.total_pages) || Math.ceil(total / size) || 1);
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

const sellerVoucherIdempotencyCache = new Map();

const generateVoucherIdempotencyKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `vch-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const shouldPreserveVoucherIdempotencyKey = (err) => {
  if (!err?.response) return true;
  const status = Number(err.response.status);
  return status >= 500 || status === 429;
};

const getStableVoucherIdempotencyKey = (actionKey) => {
  if (!sellerVoucherIdempotencyCache.has(actionKey)) {
    sellerVoucherIdempotencyCache.set(actionKey, generateVoucherIdempotencyKey());
  }
  return sellerVoucherIdempotencyCache.get(actionKey);
};

const clearVoucherIdempotencyKey = (actionKey) => {
  sellerVoucherIdempotencyCache.delete(actionKey);
};

const toNumericAmount = (raw) => {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const digits = String(raw ?? '').replace(/[^0-9]/g, '');
  return digits ? Number(digits) : 0;
};

const toPercentAmount = (raw) => {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const normalized = String(raw ?? '')
    .replace(/%/g, '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^0-9.]/g, '');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : 0;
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
  const rawValueInput = voucherData.value ?? voucherData.discountValue;
  const payload = {
    code: String(voucherData.code || '').trim().toUpperCase(),
    discount_type: discountType,
    value: discountType === 'PERCENT' ? toPercentAmount(rawValueInput) : toNumericAmount(rawValueInput),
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
    const parsedVersion = Number(voucherData.version);
    payload.version = Number.isFinite(parsedVersion) ? parsedVersion : 1;
  }
  return payload;
};

/**
 * Tạo mới voucher cho cửa hàng
 * @param {Object} voucherData
 */
export const createSellerVoucher = async (voucherData) => {
  if (!isMockMode()) {
    const payload = normalizeSellerVoucherPayload(voucherData, false);
    const actionKey = `create:${JSON.stringify(payload)}`;
    try {
      const res = await apiClient.post('/seller/vouchers', payload, {
        headers: { 'Idempotency-Key': getStableVoucherIdempotencyKey(actionKey) },
      });
      clearVoucherIdempotencyKey(actionKey);
      return res?.data || res;
    } catch (err) {
      if (!shouldPreserveVoucherIdempotencyKey(err)) {
        clearVoucherIdempotencyKey(actionKey);
      }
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
    const payload = normalizeSellerVoucherPayload(voucherData, true);
    const actionKey = `update:${voucherId}:${JSON.stringify(payload)}`;
    try {
      const res = await apiClient.put(`/seller/vouchers/${voucherId}`, payload, {
        headers: { 'Idempotency-Key': getStableVoucherIdempotencyKey(actionKey) },
      });
      clearVoucherIdempotencyKey(actionKey);
      return res?.data || res;
    } catch (err) {
      if (!shouldPreserveVoucherIdempotencyKey(err)) {
        clearVoucherIdempotencyKey(actionKey);
      }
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
    const actionKey = `delete:${voucherId}:${version}`;
    try {
      const res = await apiClient.delete(`/seller/vouchers/${voucherId}`, {
        data: { version },
        headers: { 'Idempotency-Key': getStableVoucherIdempotencyKey(actionKey) },
      });
      clearVoucherIdempotencyKey(actionKey);
      return res?.data || res;
    } catch (err) {
      if (!shouldPreserveVoucherIdempotencyKey(err)) {
        clearVoucherIdempotencyKey(actionKey);
      }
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
