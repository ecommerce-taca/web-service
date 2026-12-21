import apiClient, { isMockMode } from '../../../../shared/utils/api-client';
import {
  ERROR_CATEGORIES,
  getSafeErrorMessage,
  isCancellation,
  resolveNormalizedError,
} from '../../../../shared/utils/error-normalizer';

const RECONCILIATION_STATUSES = ['MATCHED', 'MISMATCH'];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isValidUuid = (value) =>
  typeof value === 'string' && UUID_REGEX.test(value.trim());

const ADMIN_INVENTORY_ERROR_MESSAGES = {
  INVENTORY_INVALID_INPUT:
    'Bộ lọc đối soát (mã phân loại, mã gian hàng, trạng thái hoặc khoảng thời gian) không hợp lệ.',
  INVENTORY_UNAUTHENTICATED: 'Phiên đăng nhập quản trị đã hết hạn. Vui lòng đăng nhập lại.',
  INVENTORY_FORBIDDEN:
    'Từ chối truy cập: tài khoản không có quyền đối soát tồn kho (yêu cầu quyền đối soát của Quản trị viên).',
  INVENTORY_FORBIDDEN_MFA:
    'Phiên xác thực 2 lớp (2FA) đã hết hạn hoặc chưa được kích hoạt. Vui lòng nhập lại mã OTP 2FA.',
  INVENTORY_DEPENDENCY_UNAVAILABLE: 'Dịch vụ tồn kho tạm thời gián đoạn. Vui lòng thử lại sau.',
  INVENTORY_INTERNAL_ERROR: 'Lỗi hệ thống khi đối soát tồn kho. Vui lòng thử lại sau.',
};

const isMfaStepUpError = (status, apiError, err, baseNormalized) => {
  if (status === 428 || Boolean(baseNormalized?.requiresMfa) || Boolean(err?.requiresMfa)) {
    return true;
  }
  const rawCode = String(apiError?.code || err?.code || '').toUpperCase();
  const rawMessage = String(apiError?.message || err?.response?.data?.message || '').toLowerCase();
  if (rawCode.includes('MFA') || rawCode.includes('STEP_UP')) {
    return true;
  }
  return (
    rawMessage.includes('mfa') ||
    rawMessage.includes('2fa') ||
    rawMessage.includes('step-up') ||
    rawMessage.includes('step_up')
  );
};

export const normalizeAdminInventoryError = (err) => {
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
    else if (status === 403 || status === 428) code = 'INVENTORY_FORBIDDEN';
    else if (status === 400) code = 'INVENTORY_INVALID_INPUT';
    else if (status === 503) code = 'INVENTORY_DEPENDENCY_UNAVAILABLE';
    else code = 'INVENTORY_INTERNAL_ERROR';
  }

  const requiresMfa = isMfaStepUpError(status, apiError, err, baseNormalized);

  const message =
    (code === 'INVENTORY_FORBIDDEN' && requiresMfa
      ? ADMIN_INVENTORY_ERROR_MESSAGES.INVENTORY_FORBIDDEN_MFA
      : ADMIN_INVENTORY_ERROR_MESSAGES[code]) ||
    getSafeErrorMessage(
      err,
      baseNormalized.category === ERROR_CATEGORIES.UNKNOWN
        ? 'Không thể tải dữ liệu đối soát tồn kho.'
        : ''
    );

  const normalized = new Error(message, err !== undefined ? { cause: err } : undefined);
  normalized.code = code;
  normalized.status = status;
  normalized.traceId =
    apiError?.trace_id ?? apiError?.traceId ?? baseNormalized.traceId ?? err?.traceId ?? null;
  normalized.requiresMfa = requiresMfa;
  if (err?.response !== undefined) {
    normalized.response = err.response;
  }
  if (err?.isConcurrencyConflict !== undefined) {
    normalized.isConcurrencyConflict = Boolean(err.isConcurrencyConflict);
  }
  normalized.normalizedError = {
    ...baseNormalized,
    code,
    status: status || baseNormalized.status,
    traceId: normalized.traceId ?? baseNormalized.traceId,
    requiresMfa,
  };
  return normalized;
};

/**
 * Chuẩn hóa query params cho GET /admin/inventory/reconciliation:
 * sku_id?, shop_id?, from? (ISO-8601), to? (ISO-8601), status? (MATCHED|MISMATCH), page, size
 */
export const buildReconciliationQuery = (params = {}) => {
  const pageNum = Number(params.page);
  const sizeNum = Number(params.size);

  const query = {
    page: Number.isFinite(pageNum) && pageNum >= 1 ? Math.trunc(pageNum) : 1,
    size: Number.isFinite(sizeNum) && sizeNum >= 1 ? Math.min(100, Math.trunc(sizeNum)) : 20,
  };

  if (typeof params.sku_id === 'string' && params.sku_id.trim()) {
    const trimmed = params.sku_id.trim();
    if (!isValidUuid(trimmed)) {
      const err = new Error('Mã định danh phân loại không đúng định dạng hợp lệ.');
      err.code = 'INVENTORY_INVALID_INPUT';
      err.status = 400;
      throw err;
    }
    query.sku_id = trimmed;
  }

  if (typeof params.shop_id === 'string' && params.shop_id.trim()) {
    const trimmed = params.shop_id.trim();
    if (!isValidUuid(trimmed)) {
      const err = new Error('Mã định danh gian hàng không đúng định dạng hợp lệ.');
      err.code = 'INVENTORY_INVALID_INPUT';
      err.status = 400;
      throw err;
    }
    query.shop_id = trimmed;
  }

  if (typeof params.status === 'string' && params.status.trim()) {
    const normalizedStatus = params.status.trim().toUpperCase();
    if (!RECONCILIATION_STATUSES.includes(normalizedStatus)) {
      const err = new Error('Trạng thái đối soát không hợp lệ.');
      err.code = 'INVENTORY_INVALID_INPUT';
      err.status = 400;
      throw err;
    }
    query.status = normalizedStatus;
  }

  let fromIso = null;
  let toIso = null;
  if (typeof params.from === 'string' && params.from.trim()) {
    const d = new Date(params.from.trim());
    if (Number.isNaN(d.getTime())) {
      const err = new Error('Thời điểm bắt đầu không hợp lệ.');
      err.code = 'INVENTORY_INVALID_INPUT';
      err.status = 400;
      throw err;
    }
    fromIso = d.toISOString();
    query.from = fromIso;
  }

  if (typeof params.to === 'string' && params.to.trim()) {
    const d = new Date(params.to.trim());
    if (Number.isNaN(d.getTime())) {
      const err = new Error('Thời điểm kết thúc không hợp lệ.');
      err.code = 'INVENTORY_INVALID_INPUT';
      err.status = 400;
      throw err;
    }
    toIso = d.toISOString();
    query.to = toIso;
  }

  if (fromIso && toIso && new Date(fromIso).getTime() > new Date(toIso).getTime()) {
    const err = new Error('Thời điểm bắt đầu không được lớn hơn thời điểm kết thúc.');
    err.code = 'INVENTORY_INVALID_INPUT';
    err.status = 400;
    throw err;
  }

  return query;
};

const MOCK_RECONCILIATION_ITEMS = [
  {
    sku_id: '01912f33-0001-7000-8000-000000000101',
    shop_id: '01912f31-7a1b-7c12-9c55-8b1c34a6d921',
    balance: { available_qty: 38, reserved_qty: 4 },
    movement_sum: { delta_available: 38, delta_reserved: 4 },
    active_reservations: 2,
    difference: 0,
    reconciliation_status: 'MATCHED',
    as_of: '2026-12-01T09:00:00Z',
  },
  {
    sku_id: '01912f33-0001-7000-8000-000000000102',
    shop_id: '01912f31-7a1b-7c12-9c55-8b1c34a6d921',
    balance: { available_qty: 15, reserved_qty: 0 },
    movement_sum: { delta_available: 10, delta_reserved: 0 },
    active_reservations: 0,
    difference: 5,
    reconciliation_status: 'MISMATCH',
    as_of: '2026-12-01T09:00:00Z',
  },
  {
    sku_id: '01912f33-0002-7000-8000-000000000201',
    shop_id: '01912f31-7a1b-7c12-9c55-8b1c34a6d929',
    balance: { available_qty: 12, reserved_qty: 1 },
    movement_sum: { delta_available: 12, delta_reserved: 1 },
    active_reservations: 1,
    difference: 0,
    reconciliation_status: 'MATCHED',
    as_of: '2026-12-01T09:00:00Z',
  },
];

/**
 * Đối soát số dư kho với sổ cái movement (Read-Only):
 * GET /api/v1/admin/inventory/reconciliation
 * Header: X-MFA-Step-Up (token 2FA Step-Up)
 */
export const getInventoryReconciliation = async (
  params = {},
  { stepUpToken = '', stepUpVerified = false, signal } = {}
) => {
  const query = buildReconciliationQuery(params);

  if (!isMockMode()) {
    const cleanToken = typeof stepUpToken === 'string' ? stepUpToken.trim() : '';
    if (!cleanToken && !stepUpVerified) {
      const err = new Error('Vui lòng hoàn tất xác thực 2 lớp (2FA) trước khi xem đối soát tồn kho.');
      err.code = 'INVENTORY_FORBIDDEN';
      err.status = 403;
      err.requiresMfa = true;
      throw err;
    }

    try {
      const headers = cleanToken ? { 'X-MFA-Step-Up': cleanToken } : undefined;
      const res = await apiClient.get('/admin/inventory/reconciliation', {
        params: query,
        signal,
        ...(headers ? { headers } : {}),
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
      throw normalizeAdminInventoryError(err);
    }
  }

  await new Promise((r) => setTimeout(r, 150));
  let filtered = [...MOCK_RECONCILIATION_ITEMS];
  if (query.sku_id) {
    filtered = filtered.filter((r) => r.sku_id.toLowerCase() === query.sku_id.toLowerCase());
  }
  if (query.shop_id) {
    filtered = filtered.filter((r) => r.shop_id.toLowerCase() === query.shop_id.toLowerCase());
  }
  if (query.status) {
    filtered = filtered.filter((r) => r.reconciliation_status === query.status);
  }

  const total = filtered.length;
  const totalPages = total > 0 ? Math.ceil(total / query.size) : 0;
  const offset = (query.page - 1) * query.size;
  const paged = filtered.slice(offset, offset + query.size);

  return {
    data: paged,
    meta: {
      request_id: `req-mock-recon-${Date.now()}`,
      page: query.page,
      size: query.size,
      total,
      total_pages: totalPages,
    },
  };
};
