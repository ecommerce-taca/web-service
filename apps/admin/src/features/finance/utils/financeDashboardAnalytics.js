import { unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { parseOptionalFiniteNumber } from '../../../../../../shared/utils/format';
import { hasFinanceOpsRole } from '../../../services/admin-auth.api';
import {
  DEFAULT_RECON_META,
  FINANCE_OPS_FORBIDDEN_MESSAGE,
  formatSettlementPeriod,
  normalizeSettlementBatch,
} from './adminFinanceState';
import { computeVersionStatuses, flattenCategoryOptions } from './feeTaxVersioning';

const toSafeMoney = (value, fallback = null) => {
  const num = parseOptionalFiniteNumber(value);
  return num !== null ? num : fallback;
};

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Định dạng ngày đầy đủ chuẩn Việt Nam: dd/MM/yyyy
 */
export const formatDateVi = (value) => {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
};

/**
 * Định dạng ngày giờ đầy đủ: HH:mm · dd/MM/yyyy
 */
export const formatDateTimeVi = (value) => {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())} · ${formatDateVi(date)}`;
};

/**
 * Parse mốc thời gian an toàn từ ISO string hoặc chuỗi dd/MM/yyyy (kể cả legacy dd/MM).
 */
const parseDateToken = (value, fallbackYear = new Date().getFullYear()) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const str = String(value).trim();
  if (!str) return null;

  // Giữ nguyên ngày dương lịch cho chuỗi YYYY-MM-DD hoặc mốc đầu/cuối ngày UTC (tránh lệch +1 ngày tại UTC+7)
  const calendarIsoMatch = str.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:$|T(?:00:00:00|23:59:59)(?:\.\d+)?Z$)/
  );
  if (calendarIsoMatch) {
    const candidate = new Date(
      Number(calendarIsoMatch[1]),
      Number(calendarIsoMatch[2]) - 1,
      Number(calendarIsoMatch[3])
    );
    if (!Number.isNaN(candidate.getTime())) return candidate;
  }

  const isoTs = Date.parse(str);
  if (Number.isFinite(isoTs) && /^\d{4}-\d{2}-\d{2}/.test(str)) {
    return new Date(isoTs);
  }

  const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = dmyMatch[3] ? Number(dmyMatch[3]) : fallbackYear;
    const candidate = new Date(year, month - 1, day);
    if (!Number.isNaN(candidate.getTime())) return candidate;
  }

  return Number.isFinite(isoTs) ? new Date(isoTs) : null;
};

/**
 * Tách mốc ngày/tháng/năm từ 1 đợt quyết toán (Live BE hoặc legacy mock).
 */
export const resolveBatchDateBounds = (batch) => {
  if (!batch || typeof batch !== 'object') {
    return { startDate: null, endDate: null, anchorDate: null, year: null, month: null, quarter: null };
  }

  let startDate = parseDateToken(batch.period_start);
  let endDate = parseDateToken(batch.period_end);
  const createdDate = parseDateToken(batch.created_at) || parseDateToken(batch.closed_at);

  if ((!startDate || !endDate) && typeof batch.period === 'string' && batch.period.trim()) {
    const fallbackYear = createdDate ? createdDate.getFullYear() : new Date().getFullYear();
    const parts = batch.period.split(/\s*[–—-]\s*/).filter(Boolean);
    if (parts.length >= 2) {
      startDate = startDate || parseDateToken(parts[0], fallbackYear);
      endDate = endDate || parseDateToken(parts[1], fallbackYear);
    } else if (parts.length === 1) {
      startDate = startDate || parseDateToken(parts[0], fallbackYear);
      endDate = endDate || startDate;
    }
  }

  const anchorDate = endDate || startDate || createdDate || null;
  const year = anchorDate ? anchorDate.getFullYear() : null;
  const month = anchorDate ? anchorDate.getMonth() + 1 : null;
  const quarter = month ? Math.ceil(month / 3) : null;

  return { startDate, endDate, anchorDate, year, month, quarter };
};

/**
 * Hiển thị kỳ quyết toán rõ ràng, đầy đủ Ngày/Tháng/Năm (không bao giờ cắt cụt chữ).
 */
export const formatFullBatchPeriod = (batch) => {
  const { startDate, endDate, anchorDate } = resolveBatchDateBounds(batch);
  if (startDate && endDate) {
    const startStr = formatDateVi(startDate);
    const endStr = formatDateVi(endDate);
    return startStr === endStr ? startStr : `${startStr} – ${endStr}`;
  }
  if (anchorDate) return formatDateVi(anchorDate);
  return formatSettlementPeriod(batch);
};

/**
 * Tạo nhãn trục X 2 dòng sạch sẽ cho biểu đồ (không cắt ký tự giữa chừng).
 */
export const formatAxisDateLabel = (batch) => {
  const { startDate, endDate, anchorDate } = resolveBatchDateBounds(batch);
  if (startDate && endDate) {
    const sameDay =
      startDate.getDate() === endDate.getDate() &&
      startDate.getMonth() === endDate.getMonth() &&
      startDate.getFullYear() === endDate.getFullYear();
    if (sameDay) {
      return {
        top: `${pad2(endDate.getDate())}/${pad2(endDate.getMonth() + 1)}`,
        bottom: String(endDate.getFullYear()),
      };
    }
    return {
      top: `${pad2(startDate.getDate())}/${pad2(startDate.getMonth() + 1)}–${pad2(endDate.getDate())}/${pad2(endDate.getMonth() + 1)}`,
      bottom: String(endDate.getFullYear()),
    };
  }
  if (anchorDate) {
    return {
      top: `${pad2(anchorDate.getDate())}/${pad2(anchorDate.getMonth() + 1)}`,
      bottom: String(anchorDate.getFullYear()),
    };
  }
  const fallback = formatSettlementPeriod(batch);
  return { top: fallback, bottom: '' };
};

/**
 * Chuẩn hóa AdminFinanceSummaryData từ GET /api/v1/admin/finance/summary (payment-wallet-service)
 */
export const normalizeFinanceSummary = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const grossAmount = toSafeMoney(raw.gross_amount ?? raw.gmv);
  const commissionAmount = toSafeMoney(raw.commission_amount ?? raw.commission_income);
  const taxAmount = toSafeMoney(raw.tax_amount ?? raw.tax_collected);
  const refundedAmount = toSafeMoney(raw.refunded_amount ?? raw.refunded);
  const completedPayoutAmount = toSafeMoney(raw.completed_payout_amount ?? raw.payout_volume);
  const capturedAmount = toSafeMoney(raw.captured_amount);
  const availableBalance = toSafeMoney(raw.available_balance);
  const pendingBalance = toSafeMoney(raw.pending_balance);
  const explicitSellerNet = toSafeMoney(raw.seller_net_amount);
  const sellerNetAmount =
    explicitSellerNet !== null
      ? explicitSellerNet
      : grossAmount !== null && commissionAmount !== null && taxAmount !== null
        ? Math.max(0, grossAmount - commissionAmount - taxAmount)
        : null;

  const netCapturedAmount =
    capturedAmount !== null && refundedAmount !== null
      ? Math.max(0, capturedAmount - refundedAmount)
      : null;

  const totalWalletLiability =
    availableBalance !== null || pendingBalance !== null
      ? (availableBalance ?? 0) + (pendingBalance ?? 0)
      : null;

  const platformRetainedTotal =
    commissionAmount !== null || taxAmount !== null
      ? (commissionAmount ?? 0) + (taxAmount ?? 0)
      : null;

  const allocationDrift =
    grossAmount !== null &&
    commissionAmount !== null &&
    taxAmount !== null &&
    sellerNetAmount !== null
      ? grossAmount - (commissionAmount + taxAmount + sellerNetAmount)
      : null;

  return {
    captured_amount: capturedAmount,
    refunded_amount: refundedAmount,
    gross_amount: grossAmount,
    commission_amount: commissionAmount,
    tax_amount: taxAmount,
    seller_net_amount: sellerNetAmount,
    available_balance: availableBalance,
    pending_balance: pendingBalance,
    completed_payout_amount: completedPayoutAmount,
    net_captured_amount: netCapturedAmount,
    total_wallet_liability: totalWalletLiability,
    platform_retained_total: platformRetainedTotal,
    allocation_drift: allocationDrift,
    as_of: typeof raw.as_of === 'string' && raw.as_of.trim() ? raw.as_of.trim() : null,
  };
};

export const computeRatioPercent = (numerator, denominator) => {
  const num = parseOptionalFiniteNumber(numerator);
  const den = parseOptionalFiniteNumber(denominator);
  if (num === null || den === null || den <= 0) return null;
  return Number(((num / den) * 100).toFixed(2));
};

export const computeGrowthPercent = (current, previous) => {
  const cur = parseOptionalFiniteNumber(current);
  const prev = parseOptionalFiniteNumber(previous);
  if (cur === null || prev === null || prev <= 0) return null;
  return Number((((cur - prev) / prev) * 100).toFixed(1));
};

export const formatPercentVi = (pct) => {
  const num = parseOptionalFiniteNumber(pct);
  if (num === null) return '—';
  return `${num.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
};

export const formatBpsAsPercent = (bps) => {
  const num = parseOptionalFiniteNumber(bps);
  if (num === null) return '—';
  return `${(num / 100).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
};

export const computeFinanceKpiRatios = (summary) => {
  if (!summary) {
    return {
      effectiveCommissionRate: null,
      effectiveTaxRate: null,
      sellerShareRate: null,
      refundRate: null,
      payoutCoverageRate: null,
      pendingEscrowShare: null,
    };
  }
  return {
    effectiveCommissionRate: computeRatioPercent(summary.commission_amount, summary.gross_amount),
    effectiveTaxRate: computeRatioPercent(summary.tax_amount, summary.gross_amount),
    sellerShareRate: computeRatioPercent(summary.seller_net_amount, summary.gross_amount),
    refundRate: computeRatioPercent(
      summary.refunded_amount,
      summary.captured_amount ?? summary.gross_amount
    ),
    payoutCoverageRate: computeRatioPercent(
      summary.completed_payout_amount,
      summary.seller_net_amount
    ),
    pendingEscrowShare: computeRatioPercent(
      summary.pending_balance,
      summary.total_wallet_liability
    ),
  };
};

/**
 * Lấy danh sách các năm có phát sinh dữ liệu để phục vụ bộ lọc Tháng/Quý/Năm.
 */
export const getAvailableFinanceYears = (settlements = [], reconciliation = [], nowYear = new Date().getFullYear()) => {
  const years = new Set([nowYear]);
  for (const b of Array.isArray(settlements) ? settlements : []) {
    const { year } = resolveBatchDateBounds(b);
    if (year) years.add(year);
  }
  for (const r of Array.isArray(reconciliation) ? reconciliation : []) {
    const d = parseDateToken(r?.checked_at || r?.created_at);
    if (d) years.add(d.getFullYear());
  }
  return [...years].sort((a, b) => b - a);
};

/**
 * Tạo ranh giới [startMs, endMs] & nhãn đọc dễ hiểu cho bộ lọc thời gian Ngày / Tháng / Quý / Năm.
 */
export const resolveTimeFilterWindow = (timeFilter = { mode: 'ALL' }) => {
  const mode = timeFilter?.mode || 'ALL';
  if (mode === 'ALL') {
    return { mode: 'ALL', startMs: null, endMs: null, label: 'Tất cả thời gian' };
  }

  if (mode === 'YEAR') {
    const year = Number(timeFilter.year) || new Date().getFullYear();
    const start = new Date(year, 0, 1, 0, 0, 0, 0);
    const end = new Date(year, 11, 31, 23, 59, 59, 999);
    return {
      mode,
      startMs: start.getTime(),
      endMs: end.getTime(),
      label: `Năm ${year} (${formatDateVi(start)} – ${formatDateVi(end)})`,
    };
  }

  if (mode === 'QUARTER') {
    const year = Number(timeFilter.year) || new Date().getFullYear();
    const quarter = Math.min(4, Math.max(1, Number(timeFilter.quarter) || 1));
    const startMonth = (quarter - 1) * 3;
    const start = new Date(year, startMonth, 1, 0, 0, 0, 0);
    const end = new Date(year, startMonth + 3, 0, 23, 59, 59, 999);
    return {
      mode,
      startMs: start.getTime(),
      endMs: end.getTime(),
      label: `Quý ${quarter}/${year} (${formatDateVi(start)} – ${formatDateVi(end)})`,
    };
  }

  if (mode === 'MONTH') {
    const year = Number(timeFilter.year) || new Date().getFullYear();
    const month = Math.min(12, Math.max(1, Number(timeFilter.month) || 1));
    const start = new Date(year, month - 1, 1, 0, 0, 0, 0);
    const end = new Date(year, month, 0, 23, 59, 59, 999);
    return {
      mode,
      startMs: start.getTime(),
      endMs: end.getTime(),
      label: `Tháng ${pad2(month)}/${year} (${formatDateVi(start)} – ${formatDateVi(end)})`,
    };
  }

  // DATE_RANGE
  const fromD = parseDateToken(timeFilter.fromDate);
  const toD = parseDateToken(timeFilter.toDate);
  const start = fromD
    ? new Date(fromD.getFullYear(), fromD.getMonth(), fromD.getDate(), 0, 0, 0, 0)
    : null;
  const end = toD
    ? new Date(toD.getFullYear(), toD.getMonth(), toD.getDate(), 23, 59, 59, 999)
    : null;

  let label = 'Khoảng ngày tùy chọn';
  if (start && end) label = `Từ ${formatDateVi(start)} đến ${formatDateVi(end)}`;
  else if (start) label = `Từ ngày ${formatDateVi(start)}`;
  else if (end) label = `Đến ngày ${formatDateVi(end)}`;

  return {
    mode: 'DATE_RANGE',
    startMs: start ? start.getTime() : null,
    endMs: end ? end.getTime() : null,
    label,
  };
};

/**
 * Lọc danh sách đợt quyết toán theo khoảng Ngày / Tháng / Quý / Năm.
 */
export const filterSettlementsByTimeRange = (settlements = [], timeFilter = { mode: 'ALL' }) => {
  const safeList = Array.isArray(settlements) ? settlements : [];
  const window = resolveTimeFilterWindow(timeFilter);
  if (window.mode === 'ALL' || (window.startMs === null && window.endMs === null)) {
    return { items: safeList, window };
  }

  const items = safeList.filter((batch) => {
    const { startDate, endDate, anchorDate } = resolveBatchDateBounds(batch);
    const refStart = (startDate || anchorDate)?.getTime() ?? null;
    const refEnd = (endDate || anchorDate)?.getTime() ?? null;
    if (refStart === null && refEnd === null) return false;

    if (window.startMs !== null && refEnd !== null && refEnd < window.startMs) return false;
    if (window.endMs !== null && refStart !== null && refStart > window.endMs) return false;
    return true;
  });

  return { items, window };
};

/**
 * Lọc bản ghi đối soát VNPAY theo khoảng thời gian kiểm tra.
 */
export const filterReconciliationByTimeRange = (reconciliation = [], timeFilter = { mode: 'ALL' }) => {
  const safeList = Array.isArray(reconciliation) ? reconciliation : [];
  const window = resolveTimeFilterWindow(timeFilter);
  if (window.mode === 'ALL' || (window.startMs === null && window.endMs === null)) {
    return safeList;
  }

  return safeList.filter((row) => {
    const d = parseDateToken(row?.checked_at || row?.created_at);
    if (!d) return false;
    const ts = d.getTime();
    if (window.startMs !== null && ts < window.startMs) return false;
    if (window.endMs !== null && ts > window.endMs) return false;
    return true;
  });
};

/**
 * Tổng hợp phân tích các đợt quyết toán theo đúng thứ tự thời gian (cũ → mới).
 */
export const aggregateSettlementAnalytics = (settlements = []) => {
  const safeList = Array.isArray(settlements)
    ? settlements.map(normalizeSettlementBatch).filter(Boolean)
    : [];

  const totals = {
    batchCount: safeList.length,
    totalShops: 0,
    totalGross: 0,
    totalCommission: 0,
    totalTax: 0,
    totalNet: 0,
    totalReleased: 0,
    totalHeld: 0,
  };

  const statusCounts = {
    COMPLETED: 0,
    PARTIALLY_COMPLETED: 0,
    PROCESSING: 0,
    PENDING_RECONCILIATION: 0,
    OPEN: 0,
    FAILED: 0,
    OTHER: 0,
  };

  for (const batch of safeList) {
    totals.totalShops += Number(batch.shop_count ?? 0) || 0;
    totals.totalGross += Number(batch.total_gross ?? 0) || 0;
    totals.totalCommission += Number(batch.total_commission ?? 0) || 0;
    totals.totalTax += Number(batch.total_tax ?? 0) || 0;
    totals.totalNet += Number(batch.total_net ?? 0) || 0;
    totals.totalReleased += Number(batch.total_released ?? 0) || 0;
    totals.totalHeld += Number(batch.total_held ?? 0) || 0;

    const st = String(batch.status || '').trim().toUpperCase();
    if (st in statusCounts) {
      statusCounts[st] += 1;
    } else {
      statusCounts.OTHER += 1;
    }
  }

  const chronological = [...safeList]
    .map((b, idx) => {
      const bounds = resolveBatchDateBounds(b);
      const axis = formatAxisDateLabel(b);
      return {
        id: b.id || `batch-${idx}`,
        batchId: b.id || `batch-${idx}`,
        label: formatFullBatchPeriod(b),
        axisTop: axis.top,
        axisBottom: axis.bottom,
        sortTs: (bounds.startDate || bounds.anchorDate)?.getTime() ?? 0,
        year: bounds.year,
        month: bounds.month,
        quarter: bounds.quarter,
        status: String(b.status || '').toUpperCase(),
        shopCount: b.shop_count,
        batchCount: 1,
        gross: b.total_gross,
        commission: b.total_commission,
        tax: b.total_tax,
        net: b.total_net,
        released: b.total_released,
        held: b.total_held,
        lastError: b.last_error || '',
        raw: b,
      };
    })
    .sort((a, b) => a.sortTs - b.sortTs);

  const attentionBatches = chronological
    .filter((b) => b.status === 'FAILED' || b.status === 'PARTIALLY_COMPLETED')
    .reverse();

  return {
    totals,
    statusCounts,
    chronological,
    attentionBatches,
    releaseRate: computeRatioPercent(totals.totalReleased, totals.totalNet),
    failedOrPartialCount: statusCounts.FAILED + statusCounts.PARTIALLY_COMPLETED,
    atRiskAmount: attentionBatches.reduce((sum, b) => sum + (Number(b.held || b.net) || 0), 0),
  };
};

/**
 * Gom nhóm dữ liệu biểu đồ theo cấp độ thời gian: Theo từng kỳ | Theo Tháng (MM/yyyy) | Theo Năm (yyyy).
 */
export const groupSettlementsByGranularity = (chronological = [], granularity = 'BATCH') => {
  const safe = Array.isArray(chronological) ? chronological : [];
  if (granularity === 'BATCH') {
    return safe.map((item, idx) => ({
      ...item,
      isClickableBatch: true,
      gmvDeltaPct: idx > 0 ? computeGrowthPercent(item.gross, safe[idx - 1].gross) : null,
    }));
  }

  const buckets = new Map();
  for (const item of safe) {
    const year = item.year || new Date().getFullYear();
    const month = item.month || 1;
    const key = granularity === 'YEAR' ? `${year}` : `${year}-${pad2(month)}`;

    if (!buckets.has(key)) {
      buckets.set(key, {
        id: key,
        batchId: null,
        isClickableBatch: false,
        label: granularity === 'YEAR' ? `Năm ${year}` : `Tháng ${pad2(month)}/${year}`,
        axisTop: granularity === 'YEAR' ? `Năm ${year}` : `Thg ${pad2(month)}`,
        axisBottom: granularity === 'YEAR' ? '' : String(year),
        sortTs: granularity === 'YEAR' ? new Date(year, 0, 1).getTime() : new Date(year, month - 1, 1).getTime(),
        status: 'AGGREGATED',
        shopCount: 0,
        batchCount: 0,
        failedCount: 0,
        gross: 0,
        commission: 0,
        tax: 0,
        net: 0,
        released: 0,
        held: 0,
      });
    }

    const bucket = buckets.get(key);
    bucket.shopCount += Number(item.shopCount ?? 0) || 0;
    bucket.batchCount += 1;
    if (item.status === 'FAILED' || item.status === 'PARTIALLY_COMPLETED') {
      bucket.failedCount += 1;
    }
    bucket.gross += Number(item.gross ?? 0) || 0;
    bucket.commission += Number(item.commission ?? 0) || 0;
    bucket.tax += Number(item.tax ?? 0) || 0;
    bucket.net += Number(item.net ?? 0) || 0;
    bucket.released += Number(item.released ?? 0) || 0;
    bucket.held += Number(item.held ?? 0) || 0;
  }

  const sorted = [...buckets.values()].sort((a, b) => a.sortTs - b.sortTs);
  return sorted.map((item, idx) => ({
    ...item,
    gmvDeltaPct: idx > 0 ? computeGrowthPercent(item.gross, sorted[idx - 1].gross) : null,
  }));
};

/**
 * Tổng hợp cấu hình Biểu phí Hoa hồng & Thuế GTGT đang áp dụng và sắp áp dụng.
 */
export const summarizeFeeTaxRules = ({ fees = [], taxes = [], categories = [], nowMs = Date.now() } = {}) => {
  const categoryMap = new Map();
  for (const cat of categories) {
    const id = String(cat?.id || cat?.category_id || '').trim();
    if (id) categoryMap.set(id, cat.name || cat.title || id);
  }

  const decorate = (list) =>
    computeVersionStatuses(Array.isArray(list) ? list : [], nowMs).map((rule) => ({
      ...rule,
      category_name:
        rule.scope === 'CATEGORY' && rule.category_id
          ? categoryMap.get(String(rule.category_id)) || `Danh mục ${String(rule.category_id).slice(0, 8)}`
          : 'Toàn sàn (Mặc định)',
      rate_percent_label: formatBpsAsPercent(rule.rate_bps),
    }));

  const feeRules = decorate(fees);
  const taxRules = decorate(taxes);

  const activePlatformFee =
    feeRules.find((r) => r.scope === 'PLATFORM' && r.version_status === 'ACTIVE') || null;
  const activeCategoryFees = feeRules.filter(
    (r) => r.scope === 'CATEGORY' && r.version_status === 'ACTIVE'
  );
  const scheduledFees = feeRules.filter((r) => r.version_status === 'SCHEDULED');

  const activePlatformTax =
    taxRules.find((r) => r.scope === 'PLATFORM' && r.version_status === 'ACTIVE') || null;
  const activeCategoryTaxes = taxRules.filter(
    (r) => r.scope === 'CATEGORY' && r.version_status === 'ACTIVE'
  );
  const scheduledTaxes = taxRules.filter((r) => r.version_status === 'SCHEDULED');

  return {
    feeRules,
    taxRules,
    activePlatformFee,
    activeCategoryFees,
    scheduledFees,
    activePlatformTax,
    activeCategoryTaxes,
    scheduledTaxes,
  };
};

/**
 * Tổng hợp thống kê đối soát VNPAY.
 */
export const summarizeReconciliationMetrics = (reconciliation = [], reconMeta = DEFAULT_RECON_META) => {
  const rows = Array.isArray(reconciliation) ? reconciliation : [];
  let pageAmountTotal = 0;
  let pageMatchedAmount = 0;
  let pageMismatchAmount = 0;
  let pageMatchedCount = 0;
  let pageMismatchCount = 0;
  const statusBreakdown = {};

  for (const row of rows) {
    const amt = parseOptionalFiniteNumber(row?.amount) ?? 0;
    pageAmountTotal += amt;
    if (row?.match) {
      pageMatchedCount += 1;
      pageMatchedAmount += amt;
    } else {
      pageMismatchCount += 1;
      pageMismatchAmount += amt;
    }
    const st = String(row?.local_status || 'UNKNOWN').trim().toUpperCase();
    statusBreakdown[st] = (statusBreakdown[st] || 0) + 1;
  }

  const totalCount = Number(reconMeta?.total ?? rows.length) || 0;
  const totalMismatchCount = Number(reconMeta?.mismatch_count ?? pageMismatchCount) || 0;
  const totalMatchedCount = Math.max(0, totalCount - totalMismatchCount);
  const matchRate = computeRatioPercent(totalMatchedCount, totalCount);

  return {
    totalCount,
    totalMatchedCount,
    totalMismatchCount,
    matchRate,
    pageCount: rows.length,
    pageMatchedCount,
    pageMismatchCount,
    pageAmountTotal,
    pageMatchedAmount,
    pageMismatchAmount,
    statusBreakdown,
  };
};

/**
 * Tạo danh sách cảnh báo hành động ưu tiên cho bộ phận Vận hành Tài chính (FINANCE_OPS).
 */
export const buildActionableFinanceAlerts = ({
  summary,
  settlementAnalytics,
  reconMetrics,
  feeTaxSummary,
}) => {
  const alerts = [];

  if (settlementAnalytics?.failedOrPartialCount > 0) {
    const firstIssue = settlementAnalytics.attentionBatches?.[0] || null;
    alerts.push({
      id: 'settlement-issues',
      severity: settlementAnalytics.statusCounts?.FAILED > 0 ? 'critical' : 'warning',
      title: `${settlementAnalytics.failedOrPartialCount} kỳ quyết toán gặp lỗi hoặc giải ngân chưa đủ`,
      detail: firstIssue
        ? `Kỳ gần nhất cần rà soát: ${firstIssue.label} (${firstIssue.shopCount} gian hàng).`
        : 'Cần kiểm tra chi tiết từng gian hàng và thực hiện chạy lại quyết toán.',
      amount: settlementAnalytics.atRiskAmount,
      actionType: firstIssue ? 'OPEN_BATCH' : 'LINK_FINANCE',
      actionLabel: firstIssue ? 'Xem kỳ lỗi ngay' : 'Mở Quyết toán',
      batchId: firstIssue?.id || null,
    });
  }

  if (reconMetrics?.totalMismatchCount > 0) {
    alerts.push({
      id: 'vnpay-mismatch',
      severity: 'critical',
      title: `${reconMetrics.totalMismatchCount} giao dịch lệch đối soát cổng VNPAY`,
      detail:
        'Trạng thái ghi nhận trên hệ thống khác với cổng VNPAY — cần đối chiếu và lập lệnh hoàn tiền/xác nhận kịp thời.',
      amount: reconMetrics.pageMismatchAmount > 0 ? reconMetrics.pageMismatchAmount : null,
      actionType: 'LINK_FINANCE',
      actionLabel: 'Đối soát & Hoàn tiền',
    });
  }

  if (
    summary?.allocation_drift !== null &&
    summary?.allocation_drift !== undefined &&
    Math.abs(summary.allocation_drift) >= 1
  ) {
    alerts.push({
      id: 'ledger-drift',
      severity: 'critical',
      title: 'Phát hiện chênh lệch cân đối sổ cái toàn sàn',
      detail: 'Tổng GMV không khớp với tổng (Seller Net + Hoa hồng + Thuế GTGT). Cần rà soát bút toán.',
      amount: summary.allocation_drift,
      actionType: 'LINK_FINANCE',
      actionLabel: 'Kiểm tra sổ cái',
    });
  }

  const upcomingRules = [
    ...(feeTaxSummary?.scheduledFees || []).map((r) => ({ ...r, kindLabel: 'Biểu phí hoa hồng' })),
    ...(feeTaxSummary?.scheduledTaxes || []).map((r) => ({ ...r, kindLabel: 'Thuế GTGT' })),
  ].sort((a, b) => (Date.parse(a.effective_from) || 0) - (Date.parse(b.effective_from) || 0));

  if (upcomingRules.length > 0) {
    const nextRule = upcomingRules[0];
    alerts.push({
      id: 'upcoming-fee-tax',
      severity: 'info',
      title: `${upcomingRules.length} quy tắc phí/thuế sắp có hiệu lực`,
      detail: `Gần nhất: ${nextRule.kindLabel} ${nextRule.rate_percent_label} (${nextRule.category_name}) áp dụng từ ngày ${formatDateVi(nextRule.effective_from)}.`,
      amount: null,
      actionType: 'LINK_FEES',
      actionLabel: 'Xem lịch phí & thuế',
    });
  }

  return alerts;
};

/**
 * Xây dựng Sổ tổng hợp chi tiết các chỉ tiêu tài chính (100% ngôn ngữ nghiệp vụ kế toán, không lộ đường dẫn API kỹ thuật).
 */
export const buildDetailedFinancialStatement = (summary, settlementAgg, reconStats, periodLabel = '') => {
  const s = summary || {};
  const gross = s.gross_amount;
  const captured = s.captured_amount;
  const periodSuffix = periodLabel && periodLabel !== 'Tất cả thời gian' ? ` · ${periodLabel}` : '';

  return [
    {
      section: 'I. Doanh thu & Dòng tiền thu giữ (Toàn sàn tích lũy)',
      rows: [
        {
          id: 'gross_amount',
          label: 'Tổng giá trị giao dịch gộp (GMV)',
          amount: s.gross_amount,
          ratio: s.gross_amount !== null ? 100 : null,
          ratioBase: 'Mốc chuẩn 100% GMV',
          description: 'Tổng giá trị hàng hóa giao dịch trước khi khấu trừ phí sàn và thuế GTGT.',
          tone: 'default',
        },
        {
          id: 'captured_amount',
          label: 'Tổng tiền thực thu qua cổng thanh toán',
          amount: s.captured_amount,
          ratio: computeRatioPercent(s.captured_amount, gross),
          ratioBase: '% so với GMV',
          description: 'Khoản tiền đã thu thành công từ người mua thông qua cổng thanh toán VNPAY.',
          tone: 'blue',
        },
        {
          id: 'refunded_amount',
          label: 'Tổng giá trị đã hoàn trả cho người mua',
          amount: s.refunded_amount,
          ratio: computeRatioPercent(s.refunded_amount, captured ?? gross),
          ratioBase: '% tỷ lệ hoàn tiền',
          description: 'Các lệnh hoàn tiền do hủy đơn, trả hàng hoặc xử lý khiếu nại đã hoàn tất.',
          tone: 'rose',
        },
        {
          id: 'net_captured_amount',
          label: 'Dòng tiền thực thu ròng sau hoàn tiền',
          amount: s.net_captured_amount,
          ratio: computeRatioPercent(s.net_captured_amount, captured),
          ratioBase: '% giữ lại sau hoàn',
          description: 'Công thức: Tiền thực thu qua cổng thanh toán − Tổng tiền đã hoàn trả.',
          tone: 'emerald',
        },
      ],
    },
    {
      section: 'II. Doanh thu Hoa hồng sàn & Nghĩa vụ Thuế GTGT',
      rows: [
        {
          id: 'commission_amount',
          label: 'Doanh thu hoa hồng sàn',
          amount: s.commission_amount,
          ratio: computeRatioPercent(s.commission_amount, gross),
          ratioBase: 'Hoa hồng hiệu dụng / GMV',
          description: 'Khoản phí dịch vụ sàn thu trên đơn hàng theo biểu phí toàn sàn và ưu đãi từng ngành hàng.',
          tone: 'emerald',
        },
        {
          id: 'tax_amount',
          label: 'Thuế GTGT khấu trừ tại nguồn',
          amount: s.tax_amount,
          ratio: computeRatioPercent(s.tax_amount, gross),
          ratioBase: 'Thuế suất hiệu dụng / GMV',
          description: 'Khoản thuế sàn khấu trừ hộ và kê khai nộp ngân sách theo quy định Thông tư 40/2021/TT-BTC.',
          tone: 'amber',
        },
        {
          id: 'platform_retained_total',
          label: 'Tổng khoản khấu trừ từ GMV (Hoa hồng + Thuế)',
          amount: s.platform_retained_total,
          ratio: computeRatioPercent(s.platform_retained_total, gross),
          ratioBase: '% tổng khấu trừ / GMV',
          description: 'Công thức: Doanh thu hoa hồng sàn + Thuế GTGT khấu trừ tại nguồn.',
          tone: 'default',
        },
      ],
    },
    {
      section: 'III. Công nợ Ví Người bán & Tiến độ Giải ngân',
      rows: [
        {
          id: 'seller_net_amount',
          label: 'Tổng doanh thu ròng thuộc Người bán (Seller Net)',
          amount: s.seller_net_amount,
          ratio: computeRatioPercent(s.seller_net_amount, gross),
          ratioBase: '% chia sẻ cho người bán',
          description: 'Phần doanh thu thực nhận của các gian hàng sau khi đã trừ hoa hồng sàn và thuế GTGT.',
          tone: 'blue',
        },
        {
          id: 'pending_balance',
          label: 'Số dư đang tạm giữ chờ quyết toán (Chu kỳ T+2)',
          amount: s.pending_balance,
          ratio: computeRatioPercent(s.pending_balance, s.total_wallet_liability),
          ratioBase: '% trong tổng số dư ví',
          description: 'Tiền đơn hàng đang trong thời gian bảo vệ người mua, chờ chuyển sang ví khả dụng.',
          tone: 'amber',
        },
        {
          id: 'available_balance',
          label: 'Số dư khả dụng trong ví Người bán',
          amount: s.available_balance,
          ratio: computeRatioPercent(s.available_balance, s.total_wallet_liability),
          ratioBase: '% trong tổng số dư ví',
          description: 'Số dư đã quyết toán thành công, sẵn sàng để người bán tạo lệnh rút về tài khoản ngân hàng.',
          tone: 'emerald',
        },
        {
          id: 'total_wallet_liability',
          label: 'Tổng nghĩa vụ số dư ví toàn hệ thống',
          amount: s.total_wallet_liability,
          ratio: computeRatioPercent(s.total_wallet_liability, s.seller_net_amount),
          ratioBase: '% so với Seller Net',
          description: 'Công thức: Số dư ví khả dụng + Số dư đang tạm giữ T+2 (nghĩa vụ sàn đang giữ hộ shop).',
          tone: 'default',
        },
        {
          id: 'completed_payout_amount',
          label: 'Tổng tiền đã giải ngân thành công về Người bán',
          amount: s.completed_payout_amount,
          ratio: computeRatioPercent(s.completed_payout_amount, s.seller_net_amount),
          ratioBase: '% tiến độ giải ngân',
          description: 'Tổng giá trị các đợt chi trả/rút tiền đã chuyển khoản thành công tới tài khoản shop.',
          tone: 'emerald',
        },
      ],
    },
    {
      section: `IV. Hiệu quả Quyết toán & Đối soát VNPAY${periodSuffix}`,
      rows: [
        {
          id: 'settlement_gross',
          label: `Tổng GMV qua ${settlementAgg.totals.batchCount} kỳ quyết toán (${settlementAgg.totals.totalShops.toLocaleString('vi-VN')} lượt shop)`,
          amount: settlementAgg.totals.totalGross,
          ratio: settlementAgg.totals.totalGross > 0 ? 100 : null,
          ratioBase: 'Tổng phát sinh trong kỳ lọc',
          description: 'Cộng gộp doanh thu các đợt quyết toán thuộc đúng khoảng ngày/tháng/năm đang chọn.',
          tone: 'default',
        },
        {
          id: 'settlement_released',
          label: 'Tổng tiền đã giải ngân trong các kỳ quyết toán đang xem',
          amount: settlementAgg.totals.totalReleased,
          ratio: settlementAgg.releaseRate,
          ratioBase: '% đã giải ngân / Thực chi kỳ',
          description: 'Tỷ lệ tiền đã chuyển vào ví khả dụng của gian hàng trên tổng số phải trả trong kỳ.',
          tone: 'emerald',
        },
        {
          id: 'settlement_held',
          label: 'Tổng tiền đang giữ lại / chưa giải ngân trong các kỳ đang xem',
          amount: settlementAgg.totals.totalHeld,
          ratio: computeRatioPercent(settlementAgg.totals.totalHeld, settlementAgg.totals.totalNet),
          ratioBase: '% đang tạm giữ / Thực chi kỳ',
          description: 'Bao gồm các khoản giữ lại do kỳ lỗi, khiếu nại hoặc chờ rà soát bổ sung.',
          tone: settlementAgg.totals.totalHeld > 0 ? 'amber' : 'default',
        },
        {
          id: 'recon_mismatch',
          label: `Giao dịch lệch đối soát VNPAY (${reconStats.totalMismatchCount}/${reconStats.totalCount} giao dịch)`,
          amount: reconStats.pageMismatchAmount,
          ratio: reconStats.matchRate,
          ratioBase: 'Tỷ lệ khớp toàn hệ thống',
          description: 'Giá trị các giao dịch có sai lệch trạng thái giữa hệ thống Taca và cổng VNPAY cần rà soát.',
          tone: reconStats.totalMismatchCount > 0 ? 'rose' : 'emerald',
        },
      ],
    },
  ];
};

const extractList = (res) => {
  const unwrapped = unwrapApiResponse(res);
  if (Array.isArray(unwrapped)) return unwrapped;
  if (Array.isArray(unwrapped?.items)) return unwrapped.items;
  return null;
};

/**
 * Tải đồng thời 5 nguồn dữ liệu tài chính thật (fail-closed với FINANCE_OPS).
 */
export const loadAdminFinanceDashboardBundle = async ({
  user,
  api,
  fetchCategories,
  mockMode = false,
  mockCategories = [],
  signal,
  isStale = () => false,
}) => {
  if (!hasFinanceOpsRole(user)) {
    return {
      status: 'forbidden',
      stale: false,
      summary: null,
      settlements: [],
      reconciliation: [],
      reconciliationMeta: { ...DEFAULT_RECON_META },
      fees: [],
      taxes: [],
      categories: [],
      sectionHealth: {
        summary: false,
        settlements: false,
        reconciliation: false,
        fees: false,
        taxes: false,
      },
      errorMessage: FINANCE_OPS_FORBIDDEN_MESSAGE,
    };
  }

  const [sumRes, setRes, reconRes, feeRes, taxRes, catRes] = await Promise.allSettled([
    api.getFinanceSummary(undefined, { signal }),
    api.getSettlements(undefined, { signal }),
    api.getPaymentReconciliation({ page: 1, size: 20 }, { signal }),
    api.getFees({ signal }),
    api.getTaxes({ signal }),
    mockMode
      ? Promise.resolve({ data: mockCategories })
      : typeof fetchCategories === 'function'
        ? fetchCategories({ signal })
        : Promise.resolve({ data: [] }),
  ]);

  if (signal?.aborted || isStale()) {
    return { status: 'stale', stale: true };
  }

  const failedSections = [];
  const failedReasons = [];
  const sectionHealth = {
    summary: false,
    settlements: false,
    reconciliation: false,
    fees: false,
    taxes: false,
  };

  let summary = null;
  if (sumRes.status === 'fulfilled') {
    const normalized = normalizeFinanceSummary(unwrapApiResponse(sumRes.value));
    if (normalized) {
      summary = normalized;
      sectionHealth.summary = true;
    } else {
      failedSections.push('tổng hợp tài chính');
      failedReasons.push(new Error('INVALID_FINANCE_SUMMARY_PAYLOAD'));
    }
  } else if (!isCancellation(sumRes.reason)) {
    failedSections.push('tổng hợp tài chính');
    failedReasons.push(sumRes.reason);
  }

  let settlements = [];
  if (setRes.status === 'fulfilled') {
    const list = extractList(setRes.value);
    if (list !== null) {
      settlements = list.map(normalizeSettlementBatch).filter(Boolean);
      sectionHealth.settlements = true;
    } else {
      failedSections.push('đợt quyết toán');
      failedReasons.push(new Error('INVALID_SETTLEMENTS_PAYLOAD'));
    }
  } else if (!isCancellation(setRes.reason)) {
    failedSections.push('đợt quyết toán');
    failedReasons.push(setRes.reason);
  }

  let reconciliation = [];
  let reconciliationMeta = { ...DEFAULT_RECON_META };
  if (reconRes.status === 'fulfilled') {
    const list = extractList(reconRes.value);
    if (list !== null) {
      reconciliation = list;
      const rawMeta = reconRes.value?.meta || reconRes.value?.data?.meta || {};
      const total = Number(rawMeta.total ?? list.length) || 0;
      const size = Number(rawMeta.size ?? 20) || 20;
      reconciliationMeta = {
        page: Number(rawMeta.page) || 1,
        size,
        total,
        total_pages: Math.max(1, Number(rawMeta.total_pages) || Math.ceil(total / size) || 1),
        mismatch_count: Number(rawMeta.mismatch_count ?? list.filter((r) => !r.match).length) || 0,
      };
      sectionHealth.reconciliation = true;
    } else {
      failedSections.push('đối soát VNPAY');
      failedReasons.push(new Error('INVALID_RECONCILIATION_PAYLOAD'));
    }
  } else if (!isCancellation(reconRes.reason)) {
    failedSections.push('đối soát VNPAY');
    failedReasons.push(reconRes.reason);
  }

  let fees = [];
  if (feeRes.status === 'fulfilled') {
    const list = extractList(feeRes.value);
    if (list !== null) {
      fees = list;
      sectionHealth.fees = true;
    } else {
      failedSections.push('biểu phí hoa hồng');
      failedReasons.push(new Error('INVALID_FEES_PAYLOAD'));
    }
  } else if (!isCancellation(feeRes.reason)) {
    failedSections.push('biểu phí hoa hồng');
    failedReasons.push(feeRes.reason);
  }

  let taxes = [];
  if (taxRes.status === 'fulfilled') {
    const list = extractList(taxRes.value);
    if (list !== null) {
      taxes = list;
      sectionHealth.taxes = true;
    } else {
      failedSections.push('biểu thuế GTGT');
      failedReasons.push(new Error('INVALID_TAXES_PAYLOAD'));
    }
  } else if (!isCancellation(taxRes.reason)) {
    failedSections.push('biểu thuế GTGT');
    failedReasons.push(taxRes.reason);
  }

  let categories = mockMode ? mockCategories : [];
  if (catRes.status === 'fulfilled') {
    const rawCats = extractList(catRes.value) || [];
    const flattened = flattenCategoryOptions(rawCats);
    if (flattened.length > 0) categories = flattened;
  }

  const totalStreams = 5;
  let status = 'success';
  let errorMessage = '';
  if (failedSections.length === totalStreams) {
    status = 'error';
    errorMessage = getSafeErrorMessage(
      failedReasons[0],
      'Không thể tải dữ liệu Dashboard Tài chính từ máy chủ. Vui lòng thử lại.'
    );
  } else if (failedSections.length > 0) {
    status = 'partial';
    errorMessage = `Chỉ tải được một phần dữ liệu tài chính (thiếu: ${failedSections.join(', ')}).`;
  }

  return {
    status,
    stale: false,
    summary,
    settlements,
    reconciliation,
    reconciliationMeta,
    fees,
    taxes,
    categories,
    sectionHealth,
    errorMessage,
  };
};

export const deriveAdminFinanceDashboardViewState = ({
  currentAdmin,
  hasFinanceOpsRole: allowed,
  dataSessionKey,
  activeSessionKey,
  summary,
  settlements,
  reconciliation,
  reconciliationMeta,
  fees,
  taxes,
  categories,
  sectionHealth,
  loading,
  loadStatus,
  loadError,
  isExporting,
  selectedBatchDetail,
  isDetailModalOpen,
}) => {
  const sessionMatches = Boolean(
    dataSessionKey && activeSessionKey && dataSessionKey === activeSessionKey
  );
  if (!allowed || !sessionMatches) {
    return {
      summary: null,
      settlements: [],
      reconciliation: [],
      reconciliationMeta: { ...DEFAULT_RECON_META },
      fees: [],
      taxes: [],
      categories: [],
      sectionHealth: {
        summary: false,
        settlements: false,
        reconciliation: false,
        fees: false,
        taxes: false,
      },
      loading: false,
      loadStatus: !allowed ? (currentAdmin ? 'forbidden' : 'idle') : 'idle',
      loadError: !allowed && currentAdmin ? FINANCE_OPS_FORBIDDEN_MESSAGE : '',
      isExporting: false,
      selectedBatchDetail: null,
      isDetailModalOpen: false,
    };
  }
  return {
    summary,
    settlements,
    reconciliation,
    reconciliationMeta,
    fees,
    taxes,
    categories,
    sectionHealth,
    loading,
    loadStatus,
    loadError,
    isExporting,
    selectedBatchDetail,
    isDetailModalOpen,
  };
};
