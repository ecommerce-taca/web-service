import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Download,
  Check,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Calendar,
  Filter,
  RotateCcw,
  RotateCw,
  Search,
  X,
} from 'lucide-react';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import SettlementBatchDetailModal from '../components/SettlementBatchDetailModal';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import CreateRefundModal from '../components/CreateRefundModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { evaluateAdminFinanceSettledResults } from '../utils/adminFinanceState';

export default function AdminFinancePage() {
  const [summary, setSummary] = useState(null);
  const [reconciliation, setReconciliation] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [selectedBatchDetail, setSelectedBatchDetail] = useState(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState('xlsx');
  const [notice, setNotice] = useState(null);
  const noticeTimerRef = useRef(null);
  const loadAbortRef = useRef(null);
  const detailAbortRef = useRef(null);
  const isMountedRef = useRef(true);

  const showNotice = useCallback((nextNotice, durationMs = 4000) => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNotice(nextNotice);
    if (nextNotice && durationMs > 0) {
      noticeTimerRef.current = setTimeout(() => {
        setNotice(null);
        noticeTimerRef.current = null;
      }, durationMs);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      loadAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);
  const [loadError, setLoadError] = useState('');
  const [loadStatus, setLoadStatus] = useState('idle');
  const [retryBatchId, setRetryBatchId] = useState(null);
  const [isRetryMfaOpen, setIsRetryMfaOpen] = useState(false);
  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);
  const [selectedPaymentForRefund, setSelectedPaymentForRefund] = useState(null);

  // Filters for Settlement Batches & VNPAY Reconciliation
  const [batchSearch, setBatchSearch] = useState('');
  const [batchStatusFilter, setBatchStatusFilter] = useState('ALL');
  const [reconSearch, setReconSearch] = useState('');
  const [reconMatchFilter, setReconMatchFilter] = useState('ALL');

  const today = new Date().toISOString().slice(0, 10);

  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [loadingSummary, setLoadingSummary] = useState(false);

  const getPresetRange = useCallback((preset) => {
    const now = new Date();
    const to = now.toISOString().slice(0, 10);
    let from = to;
    if (preset === '7d') {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      from = d.toISOString().slice(0, 10);
    } else if (preset === '30d') {
      const d = new Date();
      d.setDate(d.getDate() - 30);
      from = d.toISOString().slice(0, 10);
    } else if (preset === 'month') {
      const d = new Date(now.getFullYear(), now.getMonth(), 1);
      from = d.toISOString().slice(0, 10);
    }
    return { from, to };
  }, []);

  const isPresetActive = useCallback(
    (presetKey) => {
      const { from, to } = getPresetRange(presetKey);
      return fromDate === from && toDate === to;
    },
    [fromDate, toDate, getPresetRange]
  );

  const loadData = useCallback(
    async (customParams = null) => {
      loadAbortRef.current?.abort();
      const controller = new AbortController();
      loadAbortRef.current = controller;

      try {
        setLoadingSummary(true);
        setLoadError('');
        const summaryParams = customParams || { from: fromDate, to: toDate };
        const [sumRes, reconRes, setRes] = await Promise.allSettled([
          adminFinanceApi.getFinanceSummary(summaryParams, { signal: controller.signal }),
          adminFinanceApi.getPaymentReconciliation(undefined, { signal: controller.signal }),
          adminFinanceApi.getSettlements(undefined, { signal: controller.signal }),
        ]);
        if (!isMountedRef.current || controller.signal.aborted) return;

        const evaluated = evaluateAdminFinanceSettledResults({ sumRes, reconRes, setRes });
        if (evaluated.summary !== undefined) {
          setSummary(evaluated.summary);
        }
        if (evaluated.reconciliation !== undefined) {
          setReconciliation(evaluated.reconciliation);
        }
        if (evaluated.settlements !== undefined) {
          setSettlements(evaluated.settlements);
        }

        setLoadStatus(evaluated.status);
        setLoadError(evaluated.errorMessage);
      } catch (err) {
        if (!isCancellation(err) && isMountedRef.current && !controller.signal.aborted) {
          setLoadStatus('error');
          setLoadError(getSafeErrorMessage(err, 'Không thể tải dữ liệu tài chính. Vui lòng thử lại.'));
        }
      } finally {
        if (isMountedRef.current && loadAbortRef.current === controller) {
          setLoadingSummary(false);
        }
      }
    },
    [fromDate, toDate]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const filteredSettlements = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return settlements.filter((b) => {
      if (batchStatusFilter !== 'ALL' && b.status !== batchStatusFilter) return false;
      if (q) {
        const hay = `${b.batch_id || ''} ${b.period || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [settlements, batchSearch, batchStatusFilter]);

  const filteredReconciliation = useMemo(() => {
    const q = reconSearch.trim().toLowerCase();
    return reconciliation.filter((r) => {
      if (reconMatchFilter === 'MATCHED' && !r.match) return false;
      if (reconMatchFilter === 'MISMATCH' && r.match) return false;
      if (q) {
        const hay = `${r.payment_id || ''} ${r.provider || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reconciliation, reconSearch, reconMatchFilter]);

  const reconMatchedCount = useMemo(
    () => reconciliation.filter((r) => r.match).length,
    [reconciliation]
  );

  const handleFromDateChange = (val) => {
    const nextFrom = val > today ? today : val;
    setFromDate(nextFrom);
    if (toDate && nextFrom > toDate) {
      setToDate(nextFrom);
    }
  };

  const handleToDateChange = (val) => {
    const nextTo = val > today ? today : val;
    setToDate(nextTo);
    if (fromDate && nextTo < fromDate) {
      setFromDate(nextTo);
    }
  };

  const handleSelectPreset = (presetKey) => {
    const { from, to } = getPresetRange(presetKey);
    setFromDate(from);
    setToDate(to);
    loadData({ from, to });
  };

  const handleFilter = (e) => {
    e.preventDefault();
    const validTo = toDate > today ? today : toDate;
    const validFrom = fromDate > validTo ? validTo : fromDate;
    setToDate(validTo);
    setFromDate(validFrom);
    loadData({ from: validFrom, to: validTo });
  };

  const handleResetFilter = () => {
    const { from, to } = getPresetRange('30d');
    setFromDate(from);
    setToDate(to);
    loadData({ from, to });
  };

  const handleExport = async () => {
    try {
      setIsExporting(true);
      setNotice(null);
      const res = await adminFinanceApi.exportFinanceSummary({
        from: fromDate,
        to: toDate,
        format: exportFormat,
      });
      const payload = unwrapApiResponse(res);
      const url = payload?.download_url || payload?.export_url;
      if (!url) {
        throw new Error('EXPORT_URL_MISSING');
      }
      window.open(url, '_blank', 'noopener,noreferrer');
      showNotice({ type: 'success', text: `Đã xuất báo cáo tài chính (.${exportFormat}).` }, 4000);
    } catch (err) {
      if (!isCancellation(err)) {
        showNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể xuất báo cáo tài chính lúc này. Vui lòng thử lại.'),
        }, 5000);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleViewBatchDetail = async (batchId) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    try {
      const res = await adminFinanceApi.getSettlementDetail(batchId, { signal: controller.signal });
      if (!isMountedRef.current || controller.signal.aborted) return;
      const detail = unwrapApiResponse(res);
      if (detail) {
        setSelectedBatchDetail(detail);
        setIsDetailModalOpen(true);
      } else {
        showNotice({ type: 'error', text: 'Không tìm thấy chi tiết đợt quyết toán.' }, 4000);
      }
    } catch (err) {
      if (!isCancellation(err) && isMountedRef.current && !controller.signal.aborted) {
        showNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể tải chi tiết đợt quyết toán. Vui lòng thử lại.'),
        }, 5000);
      }
    }
  };

  const handleOpenRetryMfa = (batchId) => {
    setRetryBatchId(batchId);
    setIsRetryMfaOpen(true);
  };

  const handleConfirmRetrySettlement = async (stepUpToken) => {
    if (!retryBatchId) return;
    try {
      await adminFinanceApi.retrySettlement(retryBatchId, stepUpToken);
      showNotice(
        { type: 'success', text: `Đã gửi yêu cầu xử lý lại lô quyết toán #${retryBatchId}.` },
        4000
      );
      loadData();
      if (isDetailModalOpen) setIsDetailModalOpen(false);
    } catch (err) {
      if (!isCancellation(err)) {
        showNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể thử lại lô quyết toán. Vui lòng kiểm tra mã 2FA.'),
        }, 5000);
      }
    } finally {
      setRetryBatchId(null);
      setIsRetryMfaOpen(false);
    }
  };

  const formatMoneySummary = (val) => {
    if (val === undefined || val === null || val === '') return '—';
    const numeric = Number(val);
    if (!Number.isFinite(numeric)) return '—';
    if (Math.abs(numeric) >= 1_000_000_000) {
      return `${(numeric / 1_000_000_000).toFixed(2)} tỷ ₫`;
    }
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(numeric);
  };

  return (
    <div className="space-y-6">
      <AdminPageGuide
        title="Tổng quan Tài chính, Quyết toán Shop & Đối soát VNPAY"
        description="Giám sát dòng tiền toàn sàn theo khoảng thời gian, chi trả doanh thu định kỳ cho gian hàng và kiểm tra chênh lệch với cổng thanh toán."
        items={[
          {
            label: 'Đợt quyết toán người bán',
            detail: 'Tổng hợp các đơn hàng đủ điều kiện để chuyển tiền từ trạng thái chờ sang ví khả dụng của shop.',
          },
          {
            label: 'Đối soát cổng VNPAY',
            detail: 'So sánh số tiền thực thu từ VNPAY với ghi nhận trên hệ thống để phát hiện giao dịch lệch.',
            tone: 'warning',
          },
          {
            label: 'Xử lý hoàn tiền',
            detail: 'Với các giao dịch cần hoàn lại cho người mua, Admin tạo lệnh hoàn tiền có xác thực 2FA.',
            tone: 'positive',
          },
        ]}
      />

      {/* Compact Date Toolbar + Export */}
      <div className="p-3.5 bg-white border border-slate-200 rounded-2xl shadow-2xs flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              { key: 'today', label: 'Hôm nay' },
              { key: '7d', label: '7 ngày' },
              { key: '30d', label: '30 ngày' },
              { key: 'month', label: 'Tháng này' },
            ].map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => handleSelectPreset(p.key)}
                className={`px-3 py-1.5 rounded-xl text-[12px] font-bold transition-all cursor-pointer ${
                  isPresetActive(p.key)
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleFilter}
            className="flex items-center gap-2 flex-wrap sm:flex-nowrap bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200"
          >
            <Calendar className="w-3.5 h-3.5 text-indigo-600 shrink-0" aria-hidden="true" />
            <input
              type="date"
              max={toDate < today ? toDate : today}
              aria-label="Từ ngày"
              value={fromDate}
              onChange={(e) => handleFromDateChange(e.target.value)}
              className="text-[12px] font-medium text-slate-800 bg-transparent border-0 focus:outline-none cursor-pointer"
            />
            <span className="text-slate-400 text-[12px]">→</span>
            <input
              type="date"
              max={today}
              min={fromDate}
              aria-label="Đến ngày"
              value={toDate}
              onChange={(e) => handleToDateChange(e.target.value)}
              className="text-[12px] font-medium text-slate-800 bg-transparent border-0 focus:outline-none cursor-pointer"
            />
            <button
              type="submit"
              disabled={loadingSummary}
              className="px-3 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer border border-indigo-200/50"
            >
              <Filter className="w-3 h-3" aria-hidden="true" />
              <span>{loadingSummary ? 'Đang lọc...' : 'Áp dụng'}</span>
            </button>
            <button
              type="button"
              onClick={handleResetFilter}
              title="Đặt lại 30 ngày gần nhất"
              aria-label="Đặt lại 30 ngày gần nhất"
              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </form>
        </div>

        <div className="flex items-center gap-2 self-start xl:self-auto">
          <select
            aria-label="Định dạng xuất báo cáo tài chính"
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold focus:outline-none"
          >
            <option value="xlsx">Excel (.xlsx)</option>
            <option value="csv">CSV (.csv)</option>
          </select>
          <button
            type="button"
            disabled={isExporting}
            onClick={handleExport}
            className="px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-slate-600" aria-hidden="true" />
            <span>{isExporting ? 'Đang xuất...' : 'Xuất báo cáo'}</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className={`p-3.5 rounded-xl border text-[12px] font-semibold flex items-center justify-between gap-3 ${
            loadStatus === 'partial'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => loadData()}
            disabled={loadingSummary}
            className="px-3 py-1 bg-white border border-current/20 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 hover:bg-slate-50"
          >
            Thử lại
          </button>
        </div>
      )}

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 border rounded-xl text-[12px] font-semibold flex items-center justify-between gap-2 ${
            notice.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
            ) : (
              <Check className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
            )}
            <span>{typeof notice === 'string' ? notice : notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Đóng thông báo"
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Real Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            GMV trong kỳ
          </span>
          <div className="text-[24px] font-black text-slate-900 mt-1">
            {formatMoneySummary(summary?.gmv)}
          </div>
          <span className="text-[11px] text-slate-400">Tổng giá trị đơn hàng</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Doanh số giải ngân
          </span>
          <div className="text-[24px] font-black text-indigo-600 mt-1">
            {formatMoneySummary(summary?.payout_volume)}
          </div>
          <span className="text-[11px] text-slate-400">Payout Seller</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Thuế khấu trừ
          </span>
          <div className="text-[24px] font-black text-amber-600 mt-1">
            {formatMoneySummary(summary?.tax_collected)}
          </div>
          <span className="text-[11px] text-slate-400">VAT khấu trừ theo kỳ</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Hoàn tiền
          </span>
          <div className="text-[24px] font-black text-rose-600 mt-1">
            {formatMoneySummary(summary?.refunded)}
          </div>
          <span className="text-[11px] text-slate-400">Refund trong kỳ</span>
        </div>
      </div>

      {/* Table 1: Settlement Batches with Search & Status Filter */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-[14px] font-bold text-slate-900 m-0">
              Đợt quyết toán cho Seller ({filteredSettlements.length})
            </h2>
            <p className="text-[11px] text-slate-500 m-0 mt-0.5">
              Tiến trình tự động T+2; cho phép xem chi tiết và thử lại (2FA) lô bị lỗi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={batchSearch}
                onChange={(e) => setBatchSearch(e.target.value)}
                placeholder="Tìm mã Batch, kỳ..."
                aria-label="Tìm lô quyết toán"
                className="pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-xl text-[12px] w-44 focus:outline-none focus:border-indigo-500"
              />
              {batchSearch && (
                <button
                  type="button"
                  onClick={() => setBatchSearch('')}
                  aria-label="Xóa tìm kiếm lô"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={batchStatusFilter}
              aria-label="Lọc trạng thái lô quyết toán"
              onChange={(e) => setBatchStatusFilter(e.target.value)}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 focus:outline-none"
            >
              <option value="ALL">Trạng thái: Tất cả</option>
              <option value="PENDING_RECONCILIATION">Chờ đối soát</option>
              <option value="COMPLETED">Đã quyết toán</option>
              <option value="FAILED">Lỗi (cần thử lại)</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                <th className="py-3 px-6">Batch</th>
                <th className="py-3 px-6">Kỳ</th>
                <th className="py-3 px-6 text-center">Seller</th>
                <th className="py-3 px-6 text-right">GMV</th>
                <th className="py-3 px-6 text-right">Phí</th>
                <th className="py-3 px-6 text-right">Net Payout</th>
                <th className="py-3 px-6 text-center">Trạng thái</th>
                <th className="py-3 px-6 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredSettlements.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-10 text-center text-slate-400 text-[12px]">
                    Không có lô quyết toán nào khớp bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredSettlements.map((batch) => {
                  const isFailed = batch.status === 'FAILED';
                  const isCompleted = batch.status === 'COMPLETED';
                  return (
                    <tr key={batch.batch_id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-6 font-mono font-bold text-indigo-600">
                        <button
                          type="button"
                          onClick={() => handleViewBatchDetail(batch.batch_id)}
                          className="hover:underline font-bold text-indigo-700 cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                          <span>{batch.batch_id}</span>
                        </button>
                      </td>
                      <td className="py-3.5 px-6 font-medium text-slate-700">{batch.period}</td>
                      <td className="py-3.5 px-6 text-center font-bold text-slate-800">
                        {Number(batch.sellers_count ?? 0).toLocaleString('vi-VN')}
                      </td>
                      <td className="py-3.5 px-6 text-right font-bold text-slate-900">
                        {(Number(batch.total_gross || 0) / 1_000_000_000).toFixed(2)} tỷ
                      </td>
                      <td className="py-3.5 px-6 text-right font-bold text-rose-600">
                        {(Number(batch.total_commission || 0) / 1_000_000_000).toFixed(2)} tỷ
                      </td>
                      <td className="py-3.5 px-6 text-right font-extrabold text-indigo-600">
                        {(Number(batch.total_net || 0) / 1_000_000_000).toFixed(2)} tỷ
                      </td>
                      <td className="py-3.5 px-6 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-bold ${
                            isCompleted
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : isFailed
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {batch.status_label ||
                            (isCompleted
                              ? 'Đã quyết toán'
                              : isFailed
                              ? 'Lỗi'
                              : 'Chờ đối soát')}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {isFailed && (
                            <button
                              type="button"
                              onClick={() => handleOpenRetryMfa(batch.batch_id)}
                              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                            >
                              <span>Thử lại (2FA)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleViewBatchDetail(batch.batch_id)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-semibold cursor-pointer"
                          >
                            Chi tiết
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Table 2: Payment Reconciliation with Search & Match Filter */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-[14px] font-bold text-slate-900 m-0 flex items-center gap-2">
              <span>Đối soát cổng thanh toán VNPAY</span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                Khớp {reconMatchedCount}/{reconciliation.length}
              </span>
            </h2>
            <p className="text-[11px] text-slate-500 m-0 mt-0.5">
              So khớp giao dịch nội bộ và phản hồi cổng thanh toán.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={reconSearch}
                onChange={(e) => setReconSearch(e.target.value)}
                placeholder="Tìm mã thanh toán, cổng..."
                aria-label="Tìm giao dịch đối soát"
                className="pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-xl text-[12px] w-44 focus:outline-none focus:border-indigo-500"
              />
              {reconSearch && (
                <button
                  type="button"
                  onClick={() => setReconSearch('')}
                  aria-label="Xóa tìm kiếm giao dịch"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={reconMatchFilter}
              aria-label="Lọc kết quả đối soát"
              onChange={(e) => setReconMatchFilter(e.target.value)}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 focus:outline-none"
            >
              <option value="ALL">Kết quả: Tất cả</option>
              <option value="MATCHED">Khớp dữ liệu</option>
              <option value="MISMATCH">Lệch dữ liệu</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setSelectedPaymentForRefund(null);
                setIsRefundModalOpen(true);
              }}
              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <RotateCw className="w-3 h-3" aria-hidden="true" />
              <span>Tạo hoàn tiền (2FA)</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                <th className="py-3 px-6">Mã Payment</th>
                <th className="py-3 px-6">Cổng thanh toán</th>
                <th className="py-3 px-6">Trạng thái Taca</th>
                <th className="py-3 px-6">Trạng thái VNPAY</th>
                <th className="py-3 px-6 text-right">Số tiền</th>
                <th className="py-3 px-6 text-center">Đối soát</th>
                <th className="py-3 px-6 text-right">Thời gian</th>
                <th className="py-3 px-6 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loadingSummary && filteredReconciliation.length === 0 ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={`recon-skel-${idx}`} className="animate-pulse">
                    <td colSpan="8" className="py-4 px-6">
                      <div className="h-4 bg-slate-100 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : filteredReconciliation.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-10 text-center text-slate-400 text-[12px]">
                    Không có giao dịch đối soát nào phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredReconciliation.map((r, i) => {
                  const getStatusBadgeStyle = (st) => {
                    const upper = String(st || '').toUpperCase();
                    if (upper === 'SUCCESS' || upper === 'COMPLETED') {
                      return 'bg-emerald-50 text-emerald-700';
                    }
                    if (upper === 'FAILED' || upper === 'ERROR' || upper === 'EXPIRED') {
                      return 'bg-rose-50 text-rose-700';
                    }
                    return 'bg-amber-50 text-amber-700';
                  };
                  const numericAmt = Number(r.amount);
                  return (
                  <tr key={r.payment_id || i} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-6 font-mono font-bold text-slate-900">
                      {r.payment_id}
                    </td>
                    <td className="py-3.5 px-6 font-semibold text-slate-700">{r.provider}</td>
                    <td className="py-3.5 px-6">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${getStatusBadgeStyle(r.local_status)}`}>
                        {r.local_status || '—'}
                      </span>
                    </td>
                    <td className="py-3.5 px-6">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${getStatusBadgeStyle(r.provider_status)}`}>
                        {r.provider_status || '—'}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 text-right font-extrabold text-slate-900">
                      {Number.isFinite(numericAmt)
                        ? new Intl.NumberFormat('vi-VN', {
                            style: 'currency',
                            currency: 'VND',
                          }).format(numericAmt)
                        : '—'}
                    </td>
                    <td className="py-3.5 px-6 text-center">
                      {r.match ? (
                        <span className="inline-flex items-center gap-1.5 font-bold text-emerald-600 text-[12px]">
                          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Khớp</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-bold text-rose-600 text-[12px]">
                          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Lệch ({r.mismatch_reason || 'N/A'})</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right text-slate-500 text-[12px]">
                      {r.checked_at ? new Date(r.checked_at).toLocaleString('vi-VN') : '—'}
                    </td>
                    <td className="py-3.5 px-6 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPaymentForRefund(r);
                          setIsRefundModalOpen(true);
                        }}
                        className="px-2.5 py-1 text-rose-600 hover:bg-rose-50 rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <RotateCw className="w-3 h-3" aria-hidden="true" />
                        <span>Hoàn tiền</span>
                      </button>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SettlementBatchDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        batchDetail={selectedBatchDetail}
        onRetry={handleOpenRetryMfa}
      />

      <StepUpMfaModal
        isOpen={isRetryMfaOpen}
        onClose={() => {
          setIsRetryMfaOpen(false);
          setRetryBatchId(null);
        }}
        onSuccess={handleConfirmRetrySettlement}
        title="Xác thực 2FA Thử lại Quyết toán"
        description={`Xác thực OTP 2FA để xử lý lại đợt quyết toán #${retryBatchId || ''}.`}
      />

      <CreateRefundModal
        isOpen={isRefundModalOpen}
        onClose={() => {
          setIsRefundModalOpen(false);
          setSelectedPaymentForRefund(null);
        }}
        paymentId={selectedPaymentForRefund?.payment_id}
        defaultAmount={selectedPaymentForRefund?.amount}
        onSuccess={(refundData) => {
          showNotice(
            {
              type: 'success',
              text: `Đã tạo lệnh hoàn tiền #${refundData?.refund_id || 'REF'} thành công.`,
            },
            5000
          );
          loadData();
        }}
      />
    </div>
  );
}
