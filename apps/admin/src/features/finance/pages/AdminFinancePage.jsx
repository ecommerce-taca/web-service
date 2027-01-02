import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Download,
  Check,
  AlertTriangle,
  Calendar,
  Filter,
  RotateCcw,
  RefreshCw,
  X,
  ArrowRight,
  ShieldAlert,
  BarChart3,
} from 'lucide-react';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { useAdminFinance } from '../hooks/useAdminFinance';
import SettlementBatchesTable from '../components/SettlementBatchesTable';
import VnpayReconciliationTable from '../components/VnpayReconciliationTable';
import SettlementBatchDetailModal from '../components/SettlementBatchDetailModal';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import CreateRefundModal from '../components/CreateRefundModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';

export default function AdminFinancePage() {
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
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const {
    summary,
    reconciliation,
    reconPage,
    setReconPage,
    reconMeta,
    hasFinanceOpsRole,
    selectedBatchDetail,
    isDetailModalOpen,
    setIsDetailModalOpen,
    isExporting,
    exportFormat,
    setExportFormat,
    loadError,
    loadStatus,
    retryBatchId,
    setRetryBatchId,
    isRetryMfaOpen,
    setIsRetryMfaOpen,
    isRefundModalOpen,
    setIsRefundModalOpen,
    selectedPaymentForRefund,
    setSelectedPaymentForRefund,
    batchSearch,
    setBatchSearch,
    batchStatusFilter,
    setBatchStatusFilter,
    reconSearch,
    setReconSearch,
    reconMatchFilter,
    setReconMatchFilter,
    today,
    fromDate,
    toDate,
    loadingSummary,
    isPresetActive,
    loadData,
    filteredSettlements,
    filteredReconciliation,
    reconMatchedCount,
    handleFromDateChange,
    handleToDateChange,
    handleSelectPreset,
    handleFilter,
    handleResetFilter,
    handleExport,
    handleViewBatchDetail,
    handleOpenRetryMfa,
    handleConfirmRetrySettlement,
  } = useAdminFinance({ showNotice, setNotice });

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

      {/* Compact Date Toolbar (Mock) / Snapshot Bar (Live) + Export */}
      <div className="p-3.5 bg-white border border-slate-200 rounded-2xl shadow-2xs flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {isMockMode() ? (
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
              <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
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
        ) : (
          <div className="flex flex-wrap items-center gap-2.5 text-[12px] text-slate-600">
            <Calendar className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
            <span>
              Ảnh chụp tổng hợp toàn sàn
              {summary?.as_of
                ? ` tính đến ${new Date(summary.as_of).toLocaleString('vi-VN')}`
                : ' (tích lũy hiện tại)'}
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 self-start xl:self-auto">
          {hasFinanceOpsRole && (
            <Link
              to={`${basePath}/finance/dashboard`}
              className="px-3.5 py-2 bg-[#0F172A] hover:bg-slate-800 text-white rounded-xl font-bold text-[12px] inline-flex items-center gap-1.5 transition-colors"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
              <span>Dashboard Tài chính</span>
            </Link>
          )}
          {!isMockMode() && (
            <button
              type="button"
              disabled={loadingSummary || !hasFinanceOpsRole}
              onClick={() => loadData()}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSummary ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Làm mới</span>
            </button>
          )}
          {isMockMode() && (
            <select
              aria-label="Định dạng xuất báo cáo tài chính"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold focus:outline-none"
            >
              <option value="xlsx">Excel (.xlsx)</option>
              <option value="csv">CSV (.csv)</option>
            </select>
          )}
          <button
            type="button"
            disabled={isExporting || !hasFinanceOpsRole}
            onClick={handleExport}
            className="px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-slate-600" aria-hidden="true" />
            <span>{isExporting ? 'Đang xuất...' : 'Xuất báo cáo'}</span>
          </button>
        </div>
      </div>

      {!hasFinanceOpsRole && (
        <div
          role="alert"
          className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-[12px] font-semibold flex items-start gap-2.5"
        >
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Dịch vụ Tài chính &amp; Ví yêu cầu vai trò <strong>Vận hành tài chính (FINANCE_OPS)</strong>. Tài khoản hiện tại chưa có quyền này nên hệ thống đã khóa các thao tác tải dữ liệu và phê duyệt.
          </span>
        </div>
      )}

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
            disabled={loadingSummary || !hasFinanceOpsRole}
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
            Tổng giá trị giao dịch
          </span>
          <div className="text-[24px] font-black text-slate-900 mt-1">
            {formatMoneySummary(summary?.gross_amount ?? summary?.gmv)}
          </div>
          <span className="text-[11px] text-slate-400">Tổng giá trị đơn hàng</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Doanh số giải ngân
          </span>
          <div className="text-[24px] font-black text-indigo-600 mt-1">
            {formatMoneySummary(summary?.completed_payout_amount ?? summary?.payout_volume)}
          </div>
          <span className="text-[11px] text-slate-400">Đã chi trả cho cửa hàng</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Thuế khấu trừ
          </span>
          <div className="text-[24px] font-black text-amber-600 mt-1">
            {formatMoneySummary(summary?.tax_amount ?? summary?.tax_collected)}
          </div>
          <span className="text-[11px] text-slate-400">Thuế GTGT khấu trừ tại nguồn</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Hoàn tiền
          </span>
          <div className="text-[24px] font-black text-rose-600 mt-1">
            {formatMoneySummary(summary?.refunded_amount ?? summary?.refunded)}
          </div>
          <span className="text-[11px] text-slate-400">Tổng giá trị đã hoàn trả</span>
        </div>
      </div>

      <SettlementBatchesTable
        filteredSettlements={filteredSettlements}
        batchSearch={batchSearch}
        setBatchSearch={setBatchSearch}
        batchStatusFilter={batchStatusFilter}
        setBatchStatusFilter={setBatchStatusFilter}
        hasFinanceOpsRole={hasFinanceOpsRole}
        onViewDetail={handleViewBatchDetail}
        onRetry={handleOpenRetryMfa}
      />

      <VnpayReconciliationTable
        reconciliation={reconciliation}
        filteredReconciliation={filteredReconciliation}
        reconMatchedCount={reconMatchedCount}
        reconSearch={reconSearch}
        setReconSearch={setReconSearch}
        reconMatchFilter={reconMatchFilter}
        setReconMatchFilter={setReconMatchFilter}
        reconPage={reconPage}
        setReconPage={setReconPage}
        reconMeta={reconMeta}
        loadingSummary={loadingSummary}
        hasFinanceOpsRole={hasFinanceOpsRole}
        onOpenRefund={(payment) => {
          if (!hasFinanceOpsRole) return;
          setSelectedPaymentForRefund(payment);
          setIsRefundModalOpen(true);
        }}
      />

      <SettlementBatchDetailModal
        isOpen={hasFinanceOpsRole && isDetailModalOpen}
        hasFinanceOpsRole={hasFinanceOpsRole}
        onClose={() => setIsDetailModalOpen(false)}
        batchDetail={selectedBatchDetail}
        onRetry={handleOpenRetryMfa}
      />

      <StepUpMfaModal
        isOpen={hasFinanceOpsRole && isRetryMfaOpen}
        onClose={() => {
          setIsRetryMfaOpen(false);
          setRetryBatchId(null);
        }}
        onSuccess={handleConfirmRetrySettlement}
        title="Xác thực 2FA Thử lại Quyết toán"
        description={`Xác thực OTP 2FA để xử lý lại đợt quyết toán #${retryBatchId || ''}.`}
      />

      <CreateRefundModal
        isOpen={hasFinanceOpsRole && isRefundModalOpen}
        onClose={() => {
          setIsRefundModalOpen(false);
          setSelectedPaymentForRefund(null);
        }}
        paymentId={selectedPaymentForRefund?.payment_id}
        defaultAmount={selectedPaymentForRefund?.amount}
        onSuccess={(refundData) => {
          if (!hasFinanceOpsRole) return;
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
