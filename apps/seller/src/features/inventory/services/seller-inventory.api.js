import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import {
  ERROR_CATEGORIES,
  getSafeErrorMessage,
  isCancellation,
  resolveNormalizedError,
} from '../../../../../../shared/utils/error-normalizer';

const INVENTORY_ITEM_STATUSES = ['ACTIVE', 'DISABLED', 'ARCHIVED'];
export const INVENTORY_QTY_MAX = 999_999_999;
export const INVENTORY_REASON_MAX_LENGTH = 255;
export const INVENTORY_IDEMPOTENCY_KEY_MAX_LENGTH = 128;

const INVENTORY_ERROR_MESSAGES = {
  INVENTORY_INVALID_INPUT: 'Thông tin lọc hoặc mã định danh không hợp lệ. Vui lòng kiểm tra lại.',
  INVENTORY_ADJUSTMENT_INVALID:
    'Dữ liệu điều chỉnh không hợp lệ. Số lượng thay đổi phải khác 0, tồn kho sau điều chỉnh từ 0 đến 999.999.999 và lý do tối đa 255 ký tự.',
  INVENTORY_UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn hoặc chưa được xác thực.',
  INVENTORY_FORBIDDEN: 'Bạn không có quyền truy cập hoặc phân loại này không thuộc gian hàng của bạn.',
  INVENTORY_SKU_NOT_FOUND: 'Không tìm thấy phân loại sản phẩm trong hệ thống tồn kho.',
  INVENTORY_SKU_DISABLED: 'Phân loại này đang tạm khóa hoặc đã lưu trữ nên không thể điều chỉnh tồn kho.',
  INVENTORY_STOCK_INSUFFICIENT: 'Số lượng giảm trừ vượt quá tồn kho khả dụng hiện tại.',
  INVENTORY_RESERVATION_NOT_FOUND: 'Không tìm thấy bản ghi giữ hàng.',
  INVENTORY_RESERVATION_STATE_INVALID: 'Trạng thái giữ hàng không hợp lệ cho thao tác hiện tại.',
  INVENTORY_RESERVATION_EXPIRED: 'Lệnh giữ hàng đã hết hạn.',
  INVENTORY_IDEMPOTENCY_CONFLICT:
    'Yêu cầu điều chỉnh bị trùng mã giao dịch với nội dung khác. Vui lòng bấm xác nhận lại.',
  INVENTORY_CONCURRENCY_CONFLICT:
    'Tồn kho vừa được cập nhật ở một phiên khác. Vui lòng tải lại dữ liệu mới nhất trước khi điều chỉnh.',
  INVENTORY_DEPENDENCY_UNAVAILABLE: 'Dịch vụ tồn kho đang tạm thời bận. Vui lòng thử lại sau ít phút.',
  INVENTORY_INTERNAL_ERROR: 'Hệ thống tồn kho đang gặp sự cố. Vui lòng thử lại sau.',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isValidUuid = (value) =>
  typeof value === 'string' && UUID_REGEX.test(value.trim());

/**
 * Chuẩn hóa lỗi từ Inventory Service GlobalExceptionHandler:
 * { error: { code, message, details, trace_id } }
 */
export const normalizeInventoryError = (err) => {
  const baseNormalized = resolveNormalizedError(err);

  if (isCancellation(err) || baseNormalized.category === ERROR_CATEGORIES.CANCELLATION) {
    if (err instanceof Error) {
      return err;
    }
    const canceled = new Error('Request canceled', err !== undefined ? { cause: err } : undefined);
    canceled.name = err?.name || 'CanceledError';
    canceled.code = err?.code || 'ERR_CANCELED';
    canceled.normalizedError = baseNormalized;
    if (err?.response !== undefined) {
      canceled.response = err.response;
    }
    return canceled;
  }

  const status = err?.response?.status ?? err?.status ?? baseNormalized.status ?? 0;
  const apiError = err?.response?.data?.error;
  let code = apiError?.code || err?.code || baseNormalized.code;

  if (!code) {
    if (status === 401) code = 'INVENTORY_UNAUTHENTICATED';
    else if (status === 403) code = 'INVENTORY_FORBIDDEN';
    else if (status === 404) code = 'INVENTORY_SKU_NOT_FOUND';
    else if (status === 409) code = 'INVENTORY_CONCURRENCY_CONFLICT';
    else if (status === 400) code = 'INVENTORY_INVALID_INPUT';
    else if (status === 503) code = 'INVENTORY_DEPENDENCY_UNAVAILABLE';
    else code = 'INVENTORY_INTERNAL_ERROR';
  }

  const mappedMessage = INVENTORY_ERROR_MESSAGES[code];
  const message =
    mappedMessage ||
    getSafeErrorMessage(
      err,
      baseNormalized.category === ERROR_CATEGORIES.UNKNOWN
        ? 'Không thể kết nối dịch vụ tồn kho.'
        : ''
    );
  const normalized = new Error(message, err !== undefined ? { cause: err } : undefined);
  normalized.code = code;
  normalized.status = status;
  normalized.details = apiError?.details ?? err?.details ?? null;
  normalized.traceId =
    apiError?.trace_id ?? apiError?.traceId ?? baseNormalized.traceId ?? err?.traceId ?? null;
  normalized.isConcurrencyConflict =
    code === 'INVENTORY_CONCURRENCY_CONFLICT' || Boolean(err?.isConcurrencyConflict);
  if (err?.response !== undefined) {
    normalized.response = err.response;
  }
  if (err?.requiresMfa !== undefined || baseNormalized.requiresMfa) {
    normalized.requiresMfa = Boolean(err?.requiresMfa ?? baseNormalized.requiresMfa);
  }
  normalized.normalizedError = {
    ...baseNormalized,
    code,
    status: status || baseNormalized.status,
    traceId: normalized.traceId ?? baseNormalized.traceId,
  };
  return normalized;
};

/**
 * Whitelist các query params được BE SellerInventoryController hỗ trợ:
 * sku_id, product_id, status (ACTIVE|DISABLED|ARCHIVED), page (>=1), size (1..100)
 */
export const buildSellerInventoryQuery = (params = {}) => {
  const query = {};
  const pageNum = Number(params.page);
  const sizeNum = Number(params.size);

  query.page = Number.isFinite(pageNum) && pageNum >= 1 ? Math.trunc(pageNum) : 1;
  query.size =
    Number.isFinite(sizeNum) && sizeNum >= 1
      ? Math.min(100, Math.trunc(sizeNum))
      : 20;

  if (typeof params.sku_id === 'string' && params.sku_id.trim()) {
    const trimmed = params.sku_id.trim();
    if (!isValidUuid(trimmed)) {
      const invalidErr = new Error('Mã sku_id phải đúng định dạng UUID.');
      invalidErr.code = 'INVENTORY_INVALID_INPUT';
      invalidErr.status = 400;
      throw invalidErr;
    }
    query.sku_id = trimmed;
  }

  if (typeof params.product_id === 'string' && params.product_id.trim()) {
    const trimmed = params.product_id.trim();
    if (!isValidUuid(trimmed)) {
      const invalidErr = new Error('Mã product_id phải đúng định dạng UUID.');
      invalidErr.code = 'INVENTORY_INVALID_INPUT';
      invalidErr.status = 400;
      throw invalidErr;
    }
    query.product_id = trimmed;
  }

  if (typeof params.status === 'string' && params.status.trim()) {
    const normalizedStatus = params.status.trim().toUpperCase();
    if (INVENTORY_ITEM_STATUSES.includes(normalizedStatus)) {
      query.status = normalizedStatus;
    }
  }

  return query;
};

export const generateInventoryIdempotencyKey = (prefix = 'seller-adj') => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

/**
 * Mock Data chuẩn khớp DTO SellerInventoryItemResponse từ inventory-services
 * Fields: sku_id, product_id, seller_sku, available_qty, reserved_qty, status, low_stock, version, updated_at
 */
const DEFAULT_MOCK_INVENTORY = [
  {
    sku_id: '01912f33-0001-7000-8000-000000000101',
    product_id: '01912f31-0001-7000-8000-000000000001',
    seller_sku: 'IP16PM-256-NAT',
    available_qty: 38,
    reserved_qty: 4,
    status: 'ACTIVE',
    low_stock: false,
    version: 5,
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    sku_id: '01912f33-0001-7000-8000-000000000102',
    product_id: '01912f31-0001-7000-8000-000000000001',
    seller_sku: 'IP16PM-512-BLK',
    available_qty: 3,
    reserved_qty: 2,
    status: 'ACTIVE',
    low_stock: true,
    version: 8,
    updated_at: '2026-12-01T08:45:00Z',
  },
  {
    sku_id: '01912f33-0002-7000-8000-000000000201',
    product_id: '01912f31-0002-7000-8000-000000000002',
    seller_sku: 'MBA-M3-16-256',
    available_qty: 12,
    reserved_qty: 1,
    status: 'ACTIVE',
    low_stock: false,
    version: 3,
    updated_at: '2026-11-30T14:20:00Z',
  },
  {
    sku_id: '01912f33-0003-7000-8000-000000000301',
    product_id: '01912f31-0003-7000-8000-000000000003',
    seller_sku: 'SONY-XM5-BLK',
    available_qty: 0,
    reserved_qty: 3,
    status: 'ACTIVE',
    low_stock: true,
    version: 14,
    updated_at: '2026-12-01T07:10:00Z',
  },
  {
    sku_id: '01912f33-0004-7000-8000-000000000401',
    product_id: '01912f31-0004-7000-8000-000000000004',
    seller_sku: 'LOGI-MX3S-GRY',
    available_qty: 5,
    reserved_qty: 0,
    status: 'DISABLED',
    low_stock: true,
    version: 4,
    updated_at: '2026-11-28T11:30:00Z',
  },
  {
    sku_id: '01912f33-0005-7000-8000-000000000501',
    product_id: '01912f31-0005-7000-8000-000000000005',
    seller_sku: 'IPAD-AIR-M2-128',
    available_qty: 0,
    reserved_qty: 0,
    status: 'ARCHIVED',
    low_stock: true,
    version: 9,
    updated_at: '2026-11-20T16:00:00Z',
  },
];

let mockInventoryStore = DEFAULT_MOCK_INVENTORY.map((item) => ({ ...item }));
const mockAdjustIdempotencyStore = new Map();

export const resetMockInventoryStore = () => {
  mockInventoryStore = DEFAULT_MOCK_INVENTORY.map((item) => ({ ...item }));
  mockAdjustIdempotencyStore.clear();
};

/**
 * Lấy danh sách tồn kho SKU của Seller hiện tại:
 * GET /api/v1/seller/inventory
 * Trả về { data: SellerInventoryItemResponse[], meta: { request_id, page, size, total, total_pages } }
 */
export const getSellerInventory = async (params = {}, options = {}) => {
  const query = buildSellerInventoryQuery(params);

  if (!isMockMode()) {
    try {
      const res = await apiClient.get('/seller/inventory', {
        params: query,
        signal: options.signal || params.signal,
      });

      const items = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
      const total = Number(res?.meta?.total ?? items.length);
      const totalPages = Number(
        res?.meta?.total_pages ?? (total > 0 ? Math.ceil(total / query.size) : 0)
      );

      return {
        data: items,
        meta: {
          request_id: res?.meta?.request_id || null,
          page: Number(res?.meta?.page ?? query.page),
          size: Number(res?.meta?.size ?? query.size),
          total,
          total_pages: totalPages,
        },
      };
    } catch (err) {
      throw normalizeInventoryError(err);
    }
  }

  await new Promise((r) => setTimeout(r, 150));
  let filtered = [...mockInventoryStore];

  if (query.sku_id) {
    filtered = filtered.filter((item) => item.sku_id.toLowerCase() === query.sku_id.toLowerCase());
  }
  if (query.product_id) {
    filtered = filtered.filter((item) => item.product_id.toLowerCase() === query.product_id.toLowerCase());
  }
  if (query.status) {
    filtered = filtered.filter((item) => item.status === query.status);
  }

  const total = filtered.length;
  const totalPages = total > 0 ? Math.ceil(total / query.size) : 0;
  const offset = (query.page - 1) * query.size;
  const pagedItems = filtered.slice(offset, offset + query.size);

  return {
    data: pagedItems.map((item) => ({ ...item })),
    meta: {
      request_id: `req-mock-inv-${Date.now()}`,
      page: query.page,
      size: query.size,
      total,
      total_pages: totalPages,
    },
  };
};

/**
 * Điều chỉnh số lượng tồn kho khả dụng (Delta):
 * PATCH /api/v1/seller/inventory/{skuId}/adjust
 * Header: Idempotency-Key
 * Body: { delta_available, reason, version }
 * Response: { data: { sku_id, available_qty, reserved_qty, version }, meta: { request_id } }
 */
export const adjustSellerInventory = async (
  skuId,
  { delta_available, reason, version },
  options = {}
) => {
  const cleanSkuId = typeof skuId === 'string' ? skuId.trim() : '';
  if (!cleanSkuId) {
    const err = new Error('Thiếu mã SKU cần điều chỉnh.');
    err.code = 'INVENTORY_ADJUSTMENT_INVALID';
    err.status = 400;
    throw err;
  }
  if (!isMockMode() && !isValidUuid(cleanSkuId)) {
    const err = new Error('Mã sku_id phải đúng định dạng UUID.');
    err.code = 'INVENTORY_INVALID_INPUT';
    err.status = 400;
    throw err;
  }

  const delta = Number(delta_available);
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > INVENTORY_QTY_MAX) {
    const err = new Error('Giá trị delta_available phải là số nguyên khác 0.');
    err.code = 'INVENTORY_ADJUSTMENT_INVALID';
    err.status = 400;
    throw err;
  }

  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (!cleanReason || cleanReason.length > INVENTORY_REASON_MAX_LENGTH) {
    const err = new Error(
      `Lý do điều chỉnh bắt buộc nhập và tối đa ${INVENTORY_REASON_MAX_LENGTH} ký tự.`
    );
    err.code = 'INVENTORY_ADJUSTMENT_INVALID';
    err.status = 400;
    throw err;
  }

  const ver = Number(version);
  if (!Number.isInteger(ver) || ver < 1) {
    const err = new Error('Version optimistic lock phải là số nguyên >= 1.');
    err.code = 'INVENTORY_ADJUSTMENT_INVALID';
    err.status = 400;
    throw err;
  }

  const idempotencyKey =
    typeof options.idempotencyKey === 'string' && options.idempotencyKey.trim()
      ? options.idempotencyKey.trim()
      : generateInventoryIdempotencyKey('seller-adj');

  if (idempotencyKey.length > INVENTORY_IDEMPOTENCY_KEY_MAX_LENGTH) {
    const err = new Error(
      `Khóa chống trùng giao dịch không được vượt quá ${INVENTORY_IDEMPOTENCY_KEY_MAX_LENGTH} ký tự.`
    );
    err.code = 'INVENTORY_ADJUSTMENT_INVALID';
    err.status = 400;
    throw err;
  }

  const payload = {
    delta_available: delta,
    reason: cleanReason,
    version: ver,
  };

  if (!isMockMode()) {
    try {
      const res = await apiClient.patch(
        `/seller/inventory/${encodeURIComponent(cleanSkuId)}/adjust`,
        payload,
        {
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        }
      );

      return {
        data: res?.data ?? res,
        meta: res?.meta ?? { request_id: null },
      };
    } catch (err) {
      throw normalizeInventoryError(err);
    }
  }

  await new Promise((r) => setTimeout(r, 200));
  const payloadHash = JSON.stringify({ skuId: cleanSkuId, ...payload });
  const existingReplay = mockAdjustIdempotencyStore.get(idempotencyKey);
  if (existingReplay) {
    if (existingReplay.payloadHash !== payloadHash) {
      const conflictErr = new Error(INVENTORY_ERROR_MESSAGES.INVENTORY_IDEMPOTENCY_CONFLICT);
      conflictErr.code = 'INVENTORY_IDEMPOTENCY_CONFLICT';
      conflictErr.status = 409;
      throw conflictErr;
    }
    return existingReplay.response;
  }

  const idx = mockInventoryStore.findIndex((item) => item.sku_id === cleanSkuId);
  if (idx === -1) {
    const notFoundErr = new Error(INVENTORY_ERROR_MESSAGES.INVENTORY_SKU_NOT_FOUND);
    notFoundErr.code = 'INVENTORY_SKU_NOT_FOUND';
    notFoundErr.status = 404;
    throw notFoundErr;
  }

  const target = mockInventoryStore[idx];
  if (target.status !== 'ACTIVE') {
    const disabledErr = new Error(INVENTORY_ERROR_MESSAGES.INVENTORY_SKU_DISABLED);
    disabledErr.code = 'INVENTORY_SKU_DISABLED';
    disabledErr.status = 409;
    throw disabledErr;
  }

  if (Number(target.version) !== ver) {
    const conflictErr = new Error(INVENTORY_ERROR_MESSAGES.INVENTORY_CONCURRENCY_CONFLICT);
    conflictErr.code = 'INVENTORY_CONCURRENCY_CONFLICT';
    conflictErr.status = 409;
    conflictErr.isConcurrencyConflict = true;
    throw conflictErr;
  }

  const newAvailable = target.available_qty + delta;
  if (newAvailable < 0) {
    const insufficientErr = new Error(INVENTORY_ERROR_MESSAGES.INVENTORY_STOCK_INSUFFICIENT);
    insufficientErr.code = 'INVENTORY_STOCK_INSUFFICIENT';
    insufficientErr.status = 409;
    throw insufficientErr;
  }
  if (newAvailable > INVENTORY_QTY_MAX) {
    const overflowErr = new Error(INVENTORY_ERROR_MESSAGES.INVENTORY_ADJUSTMENT_INVALID);
    overflowErr.code = 'INVENTORY_ADJUSTMENT_INVALID';
    overflowErr.status = 400;
    throw overflowErr;
  }

  const nextVersion = target.version + 1;
  const updatedItem = {
    ...target,
    available_qty: newAvailable,
    low_stock: newAvailable <= 5,
    version: nextVersion,
    updated_at: new Date().toISOString(),
  };

  mockInventoryStore[idx] = updatedItem;

  const response = {
    data: {
      sku_id: updatedItem.sku_id,
      available_qty: updatedItem.available_qty,
      reserved_qty: updatedItem.reserved_qty,
      version: updatedItem.version,
    },
    meta: {
      request_id: `req-mock-adj-${Date.now()}`,
    },
  };

  mockAdjustIdempotencyStore.set(idempotencyKey, { payloadHash, response });
  return response;
};
