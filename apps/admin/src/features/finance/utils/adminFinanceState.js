import { unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { hasFinanceOpsRole } from '../../../services/admin-auth.api';

export const FINANCE_OPS_FORBIDDEN_MESSAGE =
  'Chức năng này yêu cầu vai trò Vận hành tài chính (FINANCE_OPS). Tài khoản hiện tại chưa được cấp quyền truy cập.';

export const SETTLEMENT_STATUS_META = {
  OPEN: { label: 'Đang mở kỳ', className: 'bg-sky-50 text-sky-700 border border-sky-200' },
  PROCESSING: { label: 'Đang xử lý', className: 'bg-blue-50 text-blue-700 border border-blue-200' },
  PENDING_RECONCILIATION: {
    label: 'Chờ đối soát',
    className: 'bg-amber-50 text-amber-700 border border-amber-200',
  },
  COMPLETED: {
    label: 'Đã quyết toán',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  PARTIALLY_COMPLETED: {
    label: 'Hoàn tất một phần',
    className: 'bg-amber-50 text-amber-700 border border-amber-200',
  },
  FAILED: {
    label: 'Thất bại',
    className: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
};

export const MOCK_FINANCE_CATEGORIES = [
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d901', name: 'Điện thoại & Máy tính bảng' },
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d902', name: 'Mỹ phẩm & Làm đẹp' },
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d903', name: 'Laptop & Thiết bị tin học' },
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d904', name: 'Nhà cửa & Đời sống' },
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d905', name: 'Thời trang & Phụ kiện' },
];

export const triggerBlobDownload = (downloaded, fallbackFilename) => {
  if (!downloaded?.blob) return;
  const blobUrl = URL.createObjectURL(downloaded.blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = downloaded.filename || fallbackFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
};

export const DEFAULT_RECON_META = {
  page: 1,
  size: 20,
  total: 0,
  total_pages: 1,
  mismatch_count: 0,
};

const extractListPayload = (resValue) => {
  const unwrapped = unwrapApiResponse(resValue);
  if (Array.isArray(unwrapped)) return unwrapped;
  if (Array.isArray(unwrapped?.items)) return unwrapped.items;
  return null;
};

const formatDateShortVi = (value) => {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

/**
 * Chuẩn hóa kỳ quyết toán từ DTO Live BE (period_start, period_end) hoặc mock (period).
 */
export const formatSettlementPeriod = (batch) => {
  if (!batch || typeof batch !== 'object') return '—';
  if (typeof batch.period === 'string' && batch.period.trim()) {
    return batch.period.trim();
  }
  const start = formatDateShortVi(batch.period_start);
  const end = formatDateShortVi(batch.period_end);
  if (start && end) return `${start} – ${end}`;
  return start || end || '—';
};

/**
 * Chuẩn hóa 1 bản ghi đợt quyết toán từ AdminSettlementBatchData (payment-wallet-service@main)
 * hoặc dữ liệu mock cũ để UI luôn đọc nhất quán.
 */
export const normalizeSettlementBatch = (batch) => {
  if (!batch || typeof batch !== 'object') return null;
  const resolvedId = batch.id || batch.batch_id || '';
  return {
    ...batch,
    id: resolvedId,
    batch_id: resolvedId,
    period: formatSettlementPeriod(batch),
    shop_count: Number(batch.shop_count ?? batch.sellers_count ?? 0) || 0,
    sellers_count: Number(batch.shop_count ?? batch.sellers_count ?? 0) || 0,
    total_gross: Number(batch.total_gross ?? 0) || 0,
    total_commission: Number(batch.total_commission ?? 0) || 0,
    total_tax: Number(batch.total_tax ?? 0) || 0,
    total_net: Number(batch.total_net ?? 0) || 0,
    total_released: Number(batch.total_released ?? 0) || 0,
    total_held: Number(batch.total_held ?? 0) || 0,
  };
};

/**
 * Chuẩn hóa chi tiết đợt quyết toán từ AdminSettlementDetailData (payment-wallet-service@main)
 * (BE trả id + items[] thay vì batch_id + shops[]).
 */
export const normalizeSettlementDetail = (detail) => {
  if (!detail || typeof detail !== 'object') return null;
  const resolvedId = detail.id || detail.batch_id || '';
  const rawItems = Array.isArray(detail.items)
    ? detail.items
    : Array.isArray(detail.shops)
      ? detail.shops
      : [];

  const normalizedItems = rawItems.map((item, idx) => ({
    ...item,
    id: item.id || item.shop_id || `item-${idx}`,
    shop_id: item.shop_id || '',
    shop_name: item.shop_name || (item.shop_id ? `Gian hàng ${String(item.shop_id).slice(0, 8)}` : 'Gian hàng'),
    wallet_id: item.wallet_id || '',
    bank_masked: item.bank_masked || (item.wallet_id ? `Ví ${String(item.wallet_id).slice(0, 8)}...` : 'Ví người bán'),
    gross: Number(item.gross ?? 0) || 0,
    commission: Number(item.commission ?? 0) || 0,
    tax: Number(item.tax ?? 0) || 0,
    net: Number(item.net ?? 0) || 0,
    released_amount: Number(item.released_amount ?? 0) || 0,
    held_amount: Number(item.held_amount ?? 0) || 0,
    status: item.status || 'PENDING',
    lines_count: Array.isArray(item.lines) ? item.lines.length : 0,
  }));

  return {
    ...detail,
    id: resolvedId,
    batch_id: resolvedId,
    period: formatSettlementPeriod(detail),
    shop_count: Number(detail.shop_count ?? detail.sellers_count ?? normalizedItems.length) || 0,
    total_gross: Number(detail.total_gross ?? 0) || 0,
    total_commission: Number(detail.total_commission ?? 0) || 0,
    total_tax: Number(detail.total_tax ?? 0) || 0,
    total_net: Number(detail.total_net ?? 0) || 0,
    total_released: Number(detail.total_released ?? 0) || 0,
    total_held: Number(detail.total_held ?? 0) || 0,
    items: normalizedItems,
    shops: normalizedItems,
  };
};

/**
 * Evaluate Promise.allSettled results for AdminFinancePage without discarding partial data
 * or silently ignoring rejected requests.
 */
export const evaluateAdminFinanceSettledResults = ({ sumRes, reconRes, setRes, reconPage = 1 }) => {
  const failedSections = [];
  const failedReasons = [];

  let summary = undefined;
  let reconciliation = undefined;
  let reconciliationMeta = undefined;
  let settlements = undefined;

  if (sumRes?.status === 'fulfilled') {
    const unwrapped = unwrapApiResponse(sumRes.value);
    if (unwrapped && typeof unwrapped === 'object' && !Array.isArray(unwrapped)) {
      summary = unwrapped;
    } else {
      failedSections.push('tổng quan tài chính');
      failedReasons.push(new Error('INVALID_FINANCE_SUMMARY_PAYLOAD'));
    }
  } else {
    failedSections.push('tổng quan tài chính');
    failedReasons.push(sumRes?.reason);
  }

  if (reconRes?.status === 'fulfilled') {
    const list = extractListPayload(reconRes.value);
    if (list !== null) {
      reconciliation = list;
      const rawMeta = reconRes.value?.meta || reconRes.value?.data?.meta || {};
      const total = Number(rawMeta.total ?? list.length) || 0;
      const size = Number(rawMeta.size ?? 20) || 20;
      reconciliationMeta = {
        page: Number(rawMeta.page) || reconPage,
        size,
        total,
        total_pages: Math.max(1, Number(rawMeta.total_pages) || Math.ceil(total / size) || 1),
        mismatch_count: Number(rawMeta.mismatch_count ?? list.filter((r) => !r.match).length) || 0,
      };
    } else {
      failedSections.push('đối soát VNPAY');
      failedReasons.push(new Error('INVALID_RECONCILIATION_PAYLOAD'));
    }
  } else {
    failedSections.push('đối soát VNPAY');
    failedReasons.push(reconRes?.reason);
  }

  if (setRes?.status === 'fulfilled') {
    const list = extractListPayload(setRes.value);
    if (list !== null) {
      settlements = list.map(normalizeSettlementBatch).filter(Boolean);
    } else {
      failedSections.push('đợt quyết toán');
      failedReasons.push(new Error('INVALID_SETTLEMENTS_PAYLOAD'));
    }
  } else {
    failedSections.push('đợt quyết toán');
    failedReasons.push(setRes?.reason);
  }

  const totalCount = 3;
  if (failedSections.length === 0) {
    return {
      status: 'success',
      summary,
      reconciliation,
      reconciliationMeta,
      settlements,
      failedSections,
      errorMessage: '',
    };
  }

  if (failedSections.length === totalCount) {
    return {
      status: 'error',
      summary,
      reconciliation,
      reconciliationMeta,
      settlements,
      failedSections,
      errorMessage: getSafeErrorMessage(
        failedReasons[0],
        'Không thể tải dữ liệu tài chính từ máy chủ. Vui lòng thử lại.'
      ),
    };
  }

  return {
    status: 'partial',
    summary,
    reconciliation,
    reconciliationMeta,
    settlements,
    failedSections,
    errorMessage: `Chỉ tải được một phần dữ liệu tài chính (không thể tải: ${failedSections.join(', ')}). Dữ liệu hiển thị có thể chưa đầy đủ.`,
  };
};

/**
 * Tải dữ liệu tổng quan Tài chính, Đối soát & Quyết toán.
 * Tuyệt đối không gọi bất kỳ Finance API nào nếu user không có vai trò FINANCE_OPS.
 */
export const loadAdminFinanceBundle = async ({
  user,
  api,
  summaryParams,
  reconPage = 1,
  signal,
  isStale = () => false,
}) => {
  if (!hasFinanceOpsRole(user)) {
    return {
      status: 'forbidden',
      stale: false,
      summary: null,
      reconciliation: [],
      reconciliationMeta: { ...DEFAULT_RECON_META },
      settlements: [],
      errorMessage: FINANCE_OPS_FORBIDDEN_MESSAGE,
    };
  }

  const [sumRes, reconRes, setRes] = await Promise.allSettled([
    api.getFinanceSummary(summaryParams, { signal }),
    api.getPaymentReconciliation({ page: reconPage, size: 20 }, { signal }),
    api.getSettlements(undefined, { signal }),
  ]);

  if (signal?.aborted || isStale()) {
    return { status: 'stale', stale: true };
  }

  return {
    stale: false,
    ...evaluateAdminFinanceSettledResults({
      sumRes,
      reconRes,
      setRes,
      reconPage,
    }),
  };
};

/**
 * Tải cấu hình Biểu phí & Thuế.
 * Tuyệt đối không gọi API nếu user không có vai trò FINANCE_OPS.
 */
export const loadAdminFeesAndTaxesBundle = async ({
  user,
  api,
  mockMode = false,
  mockCategories = [],
  fetchCategories,
  signal,
  isStale = () => false,
}) => {
  if (!hasFinanceOpsRole(user)) {
    return {
      status: 'forbidden',
      stale: false,
      fees: [],
      taxes: [],
      categories: [],
      errorMessage: FINANCE_OPS_FORBIDDEN_MESSAGE,
    };
  }

  const [feeRes, taxRes, catRes] = await Promise.allSettled([
    api.getFees({ signal }),
    api.getTaxes({ signal }),
    mockMode
      ? Promise.resolve({ data: mockCategories })
      : fetchCategories({ signal }),
  ]);

  if (signal?.aborted || isStale()) {
    return { status: 'stale', stale: true };
  }

  const failedMessages = [];
  let fees = undefined;
  let taxes = undefined;
  let rawCategories = undefined;

  if (feeRes.status === 'fulfilled' && feeRes.value?.data) {
    fees = Array.isArray(feeRes.value.data) ? feeRes.value.data : [];
  } else if (feeRes.status === 'rejected' && !isCancellation(feeRes.reason)) {
    failedMessages.push(getSafeErrorMessage(feeRes.reason, 'Không thể tải danh sách biểu phí.'));
  }

  if (taxRes.status === 'fulfilled' && taxRes.value?.data) {
    taxes = Array.isArray(taxRes.value.data) ? taxRes.value.data : [];
  } else if (taxRes.status === 'rejected' && !isCancellation(taxRes.reason)) {
    failedMessages.push(getSafeErrorMessage(taxRes.reason, 'Không thể tải cấu hình thuế.'));
  }

  if (catRes.status === 'fulfilled') {
    const rawCats = catRes.value?.data?.items || catRes.value?.data || [];
    rawCategories = Array.isArray(rawCats) ? rawCats : [];
  }

  return {
    status: failedMessages.length > 0 ? 'error' : 'success',
    stale: false,
    fees,
    taxes,
    rawCategories,
    errorMessage: failedMessages.join(' '),
  };
};

/**
 * Thực thi luồng xuất báo cáo tài chính với AbortSignal và kiểm tra quyền/session chặt chẽ.
 */
export const runFinanceExport = async ({
  getCurrentUser,
  api,
  exportParams,
  isMock = false,
  signal,
  isStale = () => false,
  openExternal,
  downloadBlob,
}) => {
  if (!hasFinanceOpsRole(getCurrentUser())) {
    return {
      status: 'forbidden',
      errorMessage: FINANCE_OPS_FORBIDDEN_MESSAGE,
    };
  }

  const res = await api.exportFinanceSummary(exportParams, { signal });
  if (signal?.aborted || isStale()) {
    return { status: 'stale' };
  }

  const payload = unwrapApiResponse(res);
  const url = payload?.download_url || payload?.export_url;
  if (!url) {
    throw new Error('EXPORT_URL_MISSING');
  }

  if (isMock || /^https?:\/\//i.test(url)) {
    if (signal?.aborted || isStale()) {
      return { status: 'stale' };
    }
    if (!hasFinanceOpsRole(getCurrentUser())) {
      return {
        status: 'forbidden',
        errorMessage: FINANCE_OPS_FORBIDDEN_MESSAGE,
      };
    }
    openExternal?.(url);
    return { status: 'success', mode: 'external', url };
  }

  const downloaded = await api.downloadFinanceExport(url, { signal });
  if (signal?.aborted || isStale()) {
    return { status: 'stale' };
  }
  if (!hasFinanceOpsRole(getCurrentUser())) {
    return {
      status: 'forbidden',
      errorMessage: FINANCE_OPS_FORBIDDEN_MESSAGE,
    };
  }

  if (downloaded?.externalUrl) {
    openExternal?.(downloaded.externalUrl);
    return { status: 'success', mode: 'external', url: downloaded.externalUrl };
  }
  if (downloaded?.blob) {
    downloadBlob?.(downloaded);
    return { status: 'success', mode: 'blob', filename: downloaded.filename };
  }
  return { status: 'success', mode: 'empty' };
};

/**
 * Bảo vệ callback mutation sau bước xác thực MFA:
 * re-check FINANCE_OPS và session key trước & sau khi gọi API.
 */
export const runFinanceOpsMfaMutation = async ({
  getCurrentUser,
  initialSessionKey,
  getSessionKey,
  execute,
  isStale = () => false,
}) => {
  const beforeUser = getCurrentUser();
  if (!hasFinanceOpsRole(beforeUser)) {
    return {
      status: 'forbidden',
      errorMessage: FINANCE_OPS_FORBIDDEN_MESSAGE,
    };
  }
  if (
    typeof getSessionKey === 'function' &&
    initialSessionKey !== undefined &&
    getSessionKey(beforeUser) !== initialSessionKey
  ) {
    return { status: 'stale' };
  }

  const data = await execute();
  if (isStale()) {
    return { status: 'stale' };
  }

  const afterUser = getCurrentUser();
  if (!hasFinanceOpsRole(afterUser)) {
    return {
      status: 'forbidden',
      errorMessage: FINANCE_OPS_FORBIDDEN_MESSAGE,
    };
  }
  if (
    typeof getSessionKey === 'function' &&
    initialSessionKey !== undefined &&
    getSessionKey(afterUser) !== initialSessionKey
  ) {
    return { status: 'stale' };
  }

  return { status: 'success', data };
};

/**
 * Quyết định hiển thị SettlementBatchDetailModal theo nguyên tắc fail-closed:
 * thiếu prop hoặc hasFinanceOpsRole !== true đều phải bị khóa.
 */
export const canRenderSettlementBatchDetailModal = ({
  isOpen,
  batchDetail,
  hasFinanceOpsRole = false,
} = {}) => Boolean(isOpen) && Boolean(batchDetail) && hasFinanceOpsRole === true;

/**
 * Suy diễn state hiển thị cho useAdminFinance theo nguyên tắc fail-closed:
 * nếu thiếu FINANCE_OPS hoặc dữ liệu không khớp session hiện tại thì ẩn ngay dữ liệu cũ
 * mà không cần gọi setState đồng bộ trong useEffect.
 */
export const deriveAdminFinanceViewState = ({
  currentAdmin,
  hasFinanceOpsRole,
  summary,
  reconciliation,
  reconMeta,
  settlements,
  selectedBatchDetail,
  isDetailModalOpen,
  isExporting,
  retryBatchId,
  isRetryMfaOpen,
  isRefundModalOpen,
  selectedPaymentForRefund,
  loadingSummary,
  loadStatus,
  loadError,
  dataSessionKey,
  activeSessionKey,
}) => {
  const sessionMatches = Boolean(dataSessionKey && activeSessionKey && dataSessionKey === activeSessionKey);
  if (!hasFinanceOpsRole || !sessionMatches) {
    return {
      summary: null,
      reconciliation: [],
      reconMeta: { ...DEFAULT_RECON_META },
      settlements: [],
      selectedBatchDetail: null,
      isDetailModalOpen: false,
      isExporting: false,
      retryBatchId: null,
      isRetryMfaOpen: false,
      isRefundModalOpen: false,
      selectedPaymentForRefund: null,
      loadingSummary: false,
      loadStatus: !hasFinanceOpsRole
        ? (currentAdmin ? 'forbidden' : 'idle')
        : 'idle',
      loadError: !hasFinanceOpsRole && currentAdmin
        ? FINANCE_OPS_FORBIDDEN_MESSAGE
        : '',
    };
  }

  return {
    summary,
    reconciliation,
    reconMeta,
    settlements,
    selectedBatchDetail,
    isDetailModalOpen,
    isExporting,
    retryBatchId,
    isRetryMfaOpen,
    isRefundModalOpen,
    selectedPaymentForRefund,
    loadingSummary,
    loadStatus,
    loadError,
  };
};

/**
 * Suy diễn state hiển thị cho AdminFeesTaxesPage theo nguyên tắc fail-closed:
 * ẩn ngay biểu phí/thuế/modal cũ khi mất quyền hoặc lệch session mà không cần setState trong effect.
 */
export const deriveAdminFeesTaxesViewState = ({
  currentAdmin,
  hasFinanceOpsRole,
  fees,
  taxes,
  categories,
  fallbackCategories = [],
  isCreateModalOpen,
  selectedFeeTemplate,
  isTaxModalOpen,
  selectedTax,
  loading,
  loadError,
  dataSessionKey,
  activeSessionKey,
}) => {
  const sessionMatches = Boolean(dataSessionKey && activeSessionKey && dataSessionKey === activeSessionKey);
  if (!hasFinanceOpsRole || !sessionMatches) {
    return {
      fees: [],
      taxes: [],
      categories: fallbackCategories,
      isCreateModalOpen: false,
      selectedFeeTemplate: null,
      isTaxModalOpen: false,
      selectedTax: null,
      loading: false,
      loadError: !hasFinanceOpsRole && currentAdmin
        ? FINANCE_OPS_FORBIDDEN_MESSAGE
        : '',
    };
  }

  return {
    fees,
    taxes,
    categories,
    isCreateModalOpen,
    selectedFeeTemplate,
    isTaxModalOpen,
    selectedTax,
    loading,
    loadError,
  };
};
