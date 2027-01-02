import { useState, useCallback, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  RefreshCw,
  Download,
  ShieldAlert,
  AlertTriangle,
  Check,
  X,
  Wallet,
  Landmark,
  Receipt,
  Scale,
  Clock,
  CheckCircle2,
  ArrowUpRight,
  Coins,
  BadgePercent,
  RotateCcw,
  Calendar,
  CalendarRange,
  Info,
  BellRing,
} from 'lucide-react';
import { formatCurrencyVnd } from '../../../../../../shared/utils/format';
import { useAdminFinanceDashboard } from '../hooks/useAdminFinanceDashboard';
import {
  formatBpsAsPercent,
  formatDateTimeVi,
  formatPercentVi,
} from '../utils/financeDashboardAnalytics';
import {
  FinanceSettlementChart,
  FinanceAllocationDonut,
} from '../components/FinanceDashboardCharts';
import FinanceDashboardTables from '../components/FinanceDashboardTables';
import SettlementBatchDetailModal from '../components/SettlementBatchDetailModal';

const formatMoneyOrDash = (value) => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return formatCurrencyVnd(value);
};

const TIME_MODES = [
  { id: 'ALL', label: 'Tất cả thời gian' },
  { id: 'DATE_RANGE', label: 'Theo Ngày' },
  { id: 'MONTH', label: 'Theo Tháng' },
  { id: 'QUARTER', label: 'Theo Quý' },
  { id: 'YEAR', label: 'Theo Năm' },
];

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const QUARTERS = [
  { value: 1, label: 'Quý 1 (Thg 01 – 03)' },
  { value: 2, label: 'Quý 2 (Thg 04 – 06)' },
  { value: 3, label: 'Quý 3 (Thg 07 – 09)' },
  { value: 4, label: 'Quý 4 (Thg 10 – 12)' },
];

const ALERT_STYLES = {
  critical: {
    wrap: 'bg-rose-50 border-rose-200 text-rose-950',
    icon: 'text-rose-600',
    btn: 'bg-rose-600 hover:bg-rose-700 text-white',
  },
  warning: {
    wrap: 'bg-amber-50 border-amber-200 text-amber-950',
    icon: 'text-amber-600',
    btn: 'bg-amber-600 hover:bg-amber-700 text-white',
  },
  info: {
    wrap: 'bg-blue-50 border-blue-200 text-slate-900',
    icon: 'text-[#0A68FF]',
    btn: 'bg-white hover:bg-slate-50 text-[#0A68FF] border border-blue-200',
  },
};

export default function AdminFinanceDashboardPage() {
  const location = useLocation();
  const basePath = location.pathname.startsWith('/admin') ? '/admin' : '';

  const [notice, setNotice] = useState(null);
  const noticeTimerRef = useRef(null);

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
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const {
    hasFinanceOpsRole,
    summary,
    reconciliation,
    loading,
    loadStatus,
    loadError,
    isExporting,
    selectedBatchDetail,
    isDetailModalOpen,
    setIsDetailModalOpen,
    timeFilter,
    timeWindow,
    availableYears,
    chartGranularity,
    setChartGranularity,
    handleChangeTimeMode,
    handleUpdateTimeFilter,
    handleResetTimeFilter,
    kpiRatios,
    settlementAnalytics,
    chartSeries,
    feeTaxSummary,
    reconMetrics,
    actionableAlerts,
    statementSections,
    loadDashboard,
    handleExport,
    handleViewBatchDetail,
  } = useAdminFinanceDashboard({ showNotice, setNotice });

  const asOfLabel = summary?.as_of ? formatDateTimeVi(summary.as_of) : null;

  const gmvTotal = Math.max(0, Number(summary?.gross_amount ?? 0) || 0);
  const sellerSharePct =
    gmvTotal > 0 ? Math.min(100, ((Number(summary?.seller_net_amount ?? 0) || 0) / gmvTotal) * 100) : 0;
  const commSharePct =
    gmvTotal > 0 ? Math.min(100 - sellerSharePct, ((Number(summary?.commission_amount ?? 0) || 0) / gmvTotal) * 100) : 0;
  const taxSharePct =
    gmvTotal > 0
      ? Math.max(0, Math.min(100 - sellerSharePct - commSharePct, ((Number(summary?.tax_amount ?? 0) || 0) / gmvTotal) * 100))
      : 0;

  const isBalanced =
    summary?.allocation_drift !== null &&
    summary?.allocation_drift !== undefined &&
    Math.abs(summary.allocation_drift) < 1;

  const isTimeFiltered = timeFilter.mode !== 'ALL';

  return (
    <div className="space-y-5">
      {/* Header Control Strip: Clear Purpose & Audience for FINANCE_OPS */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#0F172A] text-white">
              <Landmark className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
              Trung tâm Điều hành Tài chính · FINANCE_OPS
            </span>
            <span className="text-[12px] text-slate-600 font-semibold">
              {asOfLabel ? `Số liệu cập nhật lúc ${asOfLabel}` : 'Dữ liệu sổ cái thời gian thực'}
            </span>
          </div>
          <p className="text-[12px] text-slate-500">
            Dành cho Kế toán &amp; Vận hành Tài chính: giám sát dòng tiền toàn sàn, doanh thu hoa hồng, nghĩa vụ thuế GTGT, công nợ ví shop và xử lý sớm sai lệch quyết toán/VNPAY.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to={`${basePath}/finance`}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Quyết toán &amp; Đối soát</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
          </Link>
          <Link
            to={`${basePath}/fees`}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Phí sàn &amp; Thuế</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
          </Link>
          <button
            type="button"
            disabled={loading || !hasFinanceOpsRole}
            onClick={loadDashboard}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            disabled={isExporting || !hasFinanceOpsRole}
            onClick={handleExport}
            className="px-4 py-2 rounded-xl bg-[#0A68FF] hover:bg-blue-700 text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isExporting ? 'Đang xuất...' : 'Xuất CSV'}</span>
          </button>
        </div>
      </div>

      {/* Inline Notice Banner */}
      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-xl border text-[12px] font-semibold flex items-center justify-between gap-3 ${
            notice.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {notice.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{notice.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Đóng thông báo"
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Strict FINANCE_OPS RBAC Guard */}
      {!hasFinanceOpsRole ? (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-200 rounded-2xl p-6 flex items-start gap-3.5 text-amber-950"
        >
          <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-[15px] font-bold">
              Không đủ quyền truy cập Dashboard Tài chính
            </h2>
            <p className="text-[13px] text-amber-900/90 leading-relaxed">
              Dịch vụ Tài chính &amp; Ví yêu cầu vai trò chuyên trách <strong>Vận hành tài chính (FINANCE_OPS)</strong>. Tài khoản hiện tại không có vai trò này nên hệ thống đã khóa toàn bộ luồng đọc số liệu, biểu đồ và xuất báo cáo.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Error / Partial Warning Banner */}
          {loadError && (
            <div
              role="alert"
              className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                loadStatus === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-start gap-2.5 text-[12px] font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={loadDashboard}
                className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 text-[12px] font-bold inline-flex items-center gap-1.5 self-start sm:self-center cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Thử lại</span>
              </button>
            </div>
          )}

          {/* Actionable Operational Alert Center: What FINANCE_OPS Needs to Act On RIGHT NOW */}
          {!loading && (
            actionableAlerts.length > 0 ? (
              <section
                aria-label="Cảnh báo và tác vụ tài chính cần xử lý"
                className="space-y-2"
              >
                <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 px-1">
                  <BellRing className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
                  <span>Tác vụ ưu tiên cần Finance Ops theo dõi ({actionableAlerts.length})</span>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                  {actionableAlerts.map((alert) => {
                    const style = ALERT_STYLES[alert.severity] || ALERT_STYLES.info;
                    return (
                      <div
                        key={alert.id}
                        className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${style.wrap}`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          {alert.severity === 'info' ? (
                            <Info className={`w-4 h-4 shrink-0 mt-0.5 ${style.icon}`} aria-hidden="true" />
                          ) : (
                            <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${style.icon}`} aria-hidden="true" />
                          )}
                          <div className="min-w-0">
                            <div className="text-[12px] font-bold leading-snug">{alert.title}</div>
                            <p className="text-[11px] opacity-85 mt-0.5 leading-snug">{alert.detail}</p>
                            {alert.amount !== null && alert.amount !== undefined && (
                              <div className="text-[11px] font-extrabold tabular-nums mt-1">
                                Giá trị ảnh hưởng: {formatCurrencyVnd(alert.amount)}
                              </div>
                            )}
                          </div>
                        </div>

                        {alert.actionType === 'OPEN_BATCH' && alert.batchId ? (
                          <button
                            type="button"
                            onClick={() => handleViewBatchDetail(alert.batchId)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 self-start sm:self-center cursor-pointer transition-colors ${style.btn}`}
                          >
                            {alert.actionLabel}
                          </button>
                        ) : (
                          <Link
                            to={alert.actionType === 'LINK_FEES' ? `${basePath}/fees` : `${basePath}/finance`}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 self-start sm:self-center inline-flex items-center gap-1 transition-colors ${style.btn}`}
                          >
                            <span>{alert.actionLabel}</span>
                            <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : summary ? (
              <div className="px-4 py-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[12px] font-semibold flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>
                    Hệ thống tài chính vận hành ổn định — 0 kỳ quyết toán lỗi · 0 giao dịch lệch VNPAY · Sổ cái cân đối.
                  </span>
                </span>
              </div>
            ) : null
          )}

          {/* Detailed Time Filter Bar: Day / Month / Quarter / Year */}
          <section
            aria-label="Bộ lọc thời gian theo ngày, tháng, quý, năm"
            className="bg-white border border-slate-200 rounded-2xl shadow-2xs p-4 space-y-3"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-slate-800 mr-1">
                  <CalendarRange className="w-4 h-4 text-[#0A68FF]" aria-hidden="true" />
                  <span>Kỳ báo cáo:</span>
                </span>
                <div
                  role="group"
                  aria-label="Chế độ lọc thời gian"
                  className="inline-flex flex-wrap items-center bg-slate-100 p-1 rounded-xl gap-0.5"
                >
                  {TIME_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleChangeTimeMode(m.id)}
                      aria-pressed={timeFilter.mode === m.id}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        timeFilter.mode === m.id
                          ? 'bg-[#0F172A] text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Dynamic Date / Month / Quarter / Year Pickers */}
              <div className="flex flex-wrap items-center gap-2">
                {timeFilter.mode === 'DATE_RANGE' && (
                  <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#0A68FF] shrink-0" aria-hidden="true" />
                    <label className="text-[11px] font-semibold text-slate-500">
                      Từ ngày
                      <input
                        type="date"
                        value={timeFilter.fromDate}
                        onChange={(e) => handleUpdateTimeFilter({ fromDate: e.target.value })}
                        className="ml-1.5 text-[12px] font-bold text-slate-800 bg-transparent border-0 focus:outline-none cursor-pointer"
                      />
                    </label>
                    <span className="text-slate-400">–</span>
                    <label className="text-[11px] font-semibold text-slate-500">
                      Đến ngày
                      <input
                        type="date"
                        value={timeFilter.toDate}
                        onChange={(e) => handleUpdateTimeFilter({ toDate: e.target.value })}
                        className="ml-1.5 text-[12px] font-bold text-slate-800 bg-transparent border-0 focus:outline-none cursor-pointer"
                      />
                    </label>
                  </div>
                )}

                {timeFilter.mode === 'MONTH' && (
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Chọn tháng"
                      value={timeFilter.month}
                      onChange={(e) => handleUpdateTimeFilter({ month: Number(e.target.value) })}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[12px] font-bold text-slate-800"
                    >
                      {MONTHS.map((m) => (
                        <option key={m} value={m}>
                          Tháng {String(m).padStart(2, '0')}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Chọn năm"
                      value={timeFilter.year}
                      onChange={(e) => handleUpdateTimeFilter({ year: Number(e.target.value) })}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[12px] font-bold text-slate-800"
                    >
                      {availableYears.map((y) => (
                        <option key={y} value={y}>
                          Năm {y}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {timeFilter.mode === 'QUARTER' && (
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Chọn quý"
                      value={timeFilter.quarter}
                      onChange={(e) => handleUpdateTimeFilter({ quarter: Number(e.target.value) })}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[12px] font-bold text-slate-800"
                    >
                      {QUARTERS.map((q) => (
                        <option key={q.value} value={q.value}>
                          {q.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Chọn năm"
                      value={timeFilter.year}
                      onChange={(e) => handleUpdateTimeFilter({ year: Number(e.target.value) })}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[12px] font-bold text-slate-800"
                    >
                      {availableYears.map((y) => (
                        <option key={y} value={y}>
                          Năm {y}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {timeFilter.mode === 'YEAR' && (
                  <select
                    aria-label="Chọn năm báo cáo"
                    value={timeFilter.year}
                    onChange={(e) => handleUpdateTimeFilter({ year: Number(e.target.value) })}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[12px] font-bold text-slate-800"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        Năm {y}
                      </option>
                    ))}
                  </select>
                )}

                {isTimeFiltered && (
                  <button
                    type="button"
                    onClick={handleResetTimeFilter}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-600 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Đặt lại</span>
                  </button>
                )}
              </div>
            </div>

            {/* Period-Scoped Summary Strip (Shows exact totals for the selected Day / Month / Quarter / Year) */}
            {isTimeFiltered && (
              <div className="pt-3 border-t border-slate-100 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-[#0A68FF]">
                    Phát sinh quyết toán trong {timeWindow.label}
                  </span>
                  <span className="text-slate-500">
                    {settlementAnalytics.totals.batchCount} kỳ quyết toán ·{' '}
                    {settlementAnalytics.totals.totalShops.toLocaleString('vi-VN')} lượt gian hàng
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 tabular-nums">
                  <PeriodMetricCell label="GMV trong kỳ" value={settlementAnalytics.totals.totalGross} tone="text-slate-900" />
                  <PeriodMetricCell label="Hoa hồng kỳ" value={settlementAnalytics.totals.totalCommission} tone="text-indigo-700" />
                  <PeriodMetricCell label="Thuế GTGT kỳ" value={settlementAnalytics.totals.totalTax} tone="text-amber-700" />
                  <PeriodMetricCell label="Thực chi Shop" value={settlementAnalytics.totals.totalNet} tone="text-[#0A68FF]" />
                  <PeriodMetricCell label="Đã giải ngân" value={settlementAnalytics.totals.totalReleased} tone="text-emerald-700" />
                  <PeriodMetricCell
                    label="Đang tạm giữ"
                    value={settlementAnalytics.totals.totalHeld}
                    tone={settlementAnalytics.totals.totalHeld > 0 ? 'text-rose-700' : 'text-slate-600'}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Hero Treasury Band (Cumulative System-Wide Ledger Snapshot) */}
          <section
            aria-label="Sổ cái tích lũy toàn sàn"
            className="grid grid-cols-1 xl:grid-cols-12 gap-4"
          >
            {/* Left Dark Treasury Ledger Card (7 cols) */}
            <div className="xl:col-span-7 bg-[#0F172A] text-white rounded-2xl p-6 shadow-sm border border-slate-800 flex flex-col justify-between gap-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Tổng giá trị giao dịch gộp toàn sàn (GMV tích lũy)
                  </span>
                  {loading && !summary ? (
                    <div className="h-10 w-56 bg-slate-800 rounded-lg animate-pulse mt-2" />
                  ) : (
                    <div className="text-[30px] sm:text-[34px] font-black tracking-tight tabular-nums mt-1 leading-tight">
                      {formatMoneyOrDash(summary?.gross_amount)}
                    </div>
                  )}
                  {asOfLabel && (
                    <div className="text-[11px] text-slate-400 mt-1">
                      Chốt sổ cái tính đến {asOfLabel}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 sm:text-right">
                  <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl px-3.5 py-2.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Thực thu VNPAY
                    </div>
                    <div className="text-[14px] font-extrabold text-[#38BDF8] tabular-nums mt-0.5">
                      {formatMoneyOrDash(summary?.captured_amount)}
                    </div>
                  </div>
                  <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl px-3.5 py-2.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Thực thu ròng
                    </div>
                    <div className="text-[14px] font-extrabold text-emerald-400 tabular-nums mt-0.5">
                      {formatMoneyOrDash(summary?.net_captured_amount)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Stacked Proportional Allocation Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span className="font-semibold">Phân bổ từ GMV</span>
                  <span className="tabular-nums text-slate-400">
                    Seller Net {formatPercentVi(kpiRatios.sellerShareRate)} · Hoa hồng{' '}
                    {formatPercentVi(kpiRatios.effectiveCommissionRate)} · Thuế{' '}
                    {formatPercentVi(kpiRatios.effectiveTaxRate)}
                  </span>
                </div>
                <div
                  className="h-3 w-full rounded-full bg-slate-800 overflow-hidden flex"
                  role="img"
                  aria-label="Thanh tỷ trọng phân bổ GMV gồm thực chi người bán, hoa hồng sàn và thuế GTGT"
                >
                  <div className="h-full bg-[#38BDF8] transition-all duration-300" style={{ width: `${sellerSharePct}%` }} />
                  <div className="h-full bg-emerald-400 transition-all duration-300" style={{ width: `${commSharePct}%` }} />
                  <div className="h-full bg-amber-400 transition-all duration-300" style={{ width: `${taxSharePct}%` }} />
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300 pt-0.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#38BDF8]" aria-hidden="true" />
                    Thực chi Người bán
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400" aria-hidden="true" />
                    Hoa hồng sàn
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" aria-hidden="true" />
                    Thuế GTGT khấu trừ
                  </span>
                </div>
              </div>

              {/* 4 Live Financial Efficiency Ratios */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-800">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Hoa hồng hiệu dụng
                  </div>
                  <div className="text-[16px] font-extrabold text-emerald-400 tabular-nums mt-0.5">
                    {formatPercentVi(kpiRatios.effectiveCommissionRate)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Thuế suất hiệu dụng
                  </div>
                  <div className="text-[16px] font-extrabold text-amber-300 tabular-nums mt-0.5">
                    {formatPercentVi(kpiRatios.effectiveTaxRate)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Tỷ lệ hoàn tiền
                  </div>
                  <div className="text-[16px] font-extrabold text-rose-300 tabular-nums mt-0.5">
                    {formatPercentVi(kpiRatios.refundRate)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Tỷ lệ giải ngân
                  </div>
                  <div className="text-[16px] font-extrabold text-[#38BDF8] tabular-nums mt-0.5">
                    {formatPercentVi(kpiRatios.payoutCoverageRate)}
                  </div>
                </div>
              </div>
            </div>

            {/* Right 3 Focused Pillars: Commission / Tax / Refund & Reconciliation */}
            <div className="xl:col-span-5 grid grid-cols-1 gap-3">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    <Coins className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Doanh thu Hoa hồng sàn</span>
                  </div>
                  <div className="text-[22px] font-black text-slate-900 tabular-nums mt-1">
                    {formatMoneyOrDash(summary?.commission_amount)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Mức chuẩn:{' '}
                    <strong className="text-slate-800">
                      {feeTaxSummary.activePlatformFee
                        ? formatBpsAsPercent(feeTaxSummary.activePlatformFee.rate_bps)
                        : '—'}
                    </strong>
                    {' · '}
                    <strong className="text-slate-800">{feeTaxSummary.activeCategoryFees.length}</strong>{' '}
                    ngành hàng áp mức riêng
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[12px] font-extrabold tabular-nums shrink-0">
                  {formatPercentVi(kpiRatios.effectiveCommissionRate)}
                </span>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-700">
                    <Receipt className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Thuế GTGT khấu trừ tại nguồn</span>
                  </div>
                  <div className="text-[22px] font-black text-slate-900 tabular-nums mt-1">
                    {formatMoneyOrDash(summary?.tax_amount)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Thuế suất chuẩn:{' '}
                    <strong className="text-slate-800">
                      {feeTaxSummary.activePlatformTax
                        ? formatBpsAsPercent(feeTaxSummary.activePlatformTax.rate_bps)
                        : '—'}
                    </strong>
                    {' · '}
                    <strong className="text-slate-800">
                      {feeTaxSummary.scheduledFees.length + feeTaxSummary.scheduledTaxes.length}
                    </strong>{' '}
                    lịch thay đổi sắp tới
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 text-[12px] font-extrabold tabular-nums shrink-0">
                  {formatPercentVi(kpiRatios.effectiveTaxRate)}
                </span>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-rose-700">
                    <BadgePercent className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Hoàn tiền &amp; Đối soát VNPAY</span>
                  </div>
                  <div className="text-[22px] font-black text-slate-900 tabular-nums mt-1">
                    {formatMoneyOrDash(summary?.refunded_amount)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Khớp VNPAY:{' '}
                    <strong className="text-slate-800">
                      {formatPercentVi(reconMetrics.matchRate)}
                    </strong>
                    {' · '}
                    {reconMetrics.totalMismatchCount > 0 ? (
                      <strong className="text-rose-700">
                        {reconMetrics.totalMismatchCount} giao dịch lệch cần xử lý
                      </strong>
                    ) : (
                      <strong className="text-emerald-700">0 giao dịch lệch</strong>
                    )}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-xl border text-[12px] font-extrabold tabular-nums shrink-0 ${
                    reconMetrics.totalMismatchCount > 0
                      ? 'bg-rose-50 border-rose-200 text-rose-700'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  }`}
                >
                  {reconMetrics.totalMatchedCount}/{reconMetrics.totalCount}
                </span>
              </div>
            </div>
          </section>

          {/* Wallet, Escrow & Payout Position Strip */}
          <section
            aria-label="Vị thế ví người bán và tiến độ giải ngân"
            className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              <div className="p-4">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <Wallet className="w-3.5 h-3.5 text-[#0A68FF]" aria-hidden="true" />
                  <span>Thực chi Người bán (Seller Net)</span>
                </div>
                <div className="text-[20px] font-black text-slate-900 tabular-nums mt-1.5">
                  {formatMoneyOrDash(summary?.seller_net_amount)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Chiếm <strong>{formatPercentVi(kpiRatios.sellerShareRate)}</strong> trên tổng GMV
                </div>
              </div>

              <div className="p-4">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <Clock className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                  <span>Đang tạm giữ (Chu kỳ T+2)</span>
                </div>
                <div className="text-[20px] font-black text-amber-700 tabular-nums mt-1.5">
                  {formatMoneyOrDash(summary?.pending_balance)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Chiếm <strong>{formatPercentVi(kpiRatios.pendingEscrowShare)}</strong> tổng số dư ví
                </div>
              </div>

              <div className="p-4">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <Scale className="w-3.5 h-3.5 text-[#0A68FF]" aria-hidden="true" />
                  <span>Số dư khả dụng (Chờ shop rút)</span>
                </div>
                <div className="text-[20px] font-black text-[#0A68FF] tabular-nums mt-1.5">
                  {formatMoneyOrDash(summary?.available_balance)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Tổng nghĩa vụ ví:{' '}
                  <strong className="text-slate-700 tabular-nums">
                    {formatMoneyOrDash(summary?.total_wallet_liability)}
                  </strong>
                </div>
              </div>

              <div className="p-4">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Đã giải ngân thành công</span>
                </div>
                <div className="text-[20px] font-black text-emerald-700 tabular-nums mt-1.5">
                  {formatMoneyOrDash(summary?.completed_payout_amount)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Đạt <strong>{formatPercentVi(kpiRatios.payoutCoverageRate)}</strong> tổng Seller Net
                </div>
              </div>
            </div>

            {summary && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 text-slate-600">
                  <span className="font-bold text-slate-700">Kiểm tra cân đối sổ cái:</span>
                  <span>
                    GMV = Thực chi Người bán + Hoa hồng sàn + Thuế GTGT (Tổng khấu trừ:{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {formatMoneyOrDash(summary.platform_retained_total)}
                    </strong>
                    )
                  </span>
                </div>
                {summary.allocation_drift !== null && (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold self-start sm:self-center ${
                      isBalanced
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}
                  >
                    {isBalanced ? (
                      <>
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        Khớp hạch toán (0 ₫ lệch)
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                        Chênh lệch {formatCurrencyVnd(summary.allocation_drift)}
                      </>
                    )}
                  </span>
                )}
              </div>
            )}
          </section>

          {/* Interactive SVG Analytics Row (7/5 Split) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7">
              <FinanceSettlementChart
                seriesItems={chartSeries}
                granularity={chartGranularity}
                onChangeGranularity={setChartGranularity}
                periodLabel={timeWindow.label}
                loading={loading && chartSeries.length === 0}
                onSelectBatch={handleViewBatchDetail}
              />
            </div>
            <div className="xl:col-span-5">
              <FinanceAllocationDonut
                summary={summary}
                statusCounts={settlementAnalytics.statusCounts}
                periodLabel={timeWindow.label}
                loading={loading && !summary}
              />
            </div>
          </div>

          {/* Detailed Tabbed Accounting Tables */}
          <FinanceDashboardTables
            statementSections={statementSections}
            settlementAnalytics={settlementAnalytics}
            feeTaxSummary={feeTaxSummary}
            reconciliation={reconciliation}
            reconMetrics={reconMetrics}
            periodLabel={timeWindow.label}
            loading={loading && statementSections.length === 0}
            basePath={basePath}
            onViewBatchDetail={handleViewBatchDetail}
            onResetTimeFilter={handleResetTimeFilter}
          />
        </>
      )}

      {/* Settlement Batch Drill-Down Modal (Strict FINANCE_OPS guard) */}
      <SettlementBatchDetailModal
        isOpen={hasFinanceOpsRole && isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        batchDetail={hasFinanceOpsRole ? selectedBatchDetail : null}
        hasFinanceOpsRole={hasFinanceOpsRole}
      />
    </div>
  );
}

function PeriodMetricCell({ label, value, tone = 'text-slate-900' }) {
  return (
    <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`text-[13px] font-extrabold mt-0.5 ${tone}`}>{formatCurrencyVnd(value)}</div>
    </div>
  );
}
