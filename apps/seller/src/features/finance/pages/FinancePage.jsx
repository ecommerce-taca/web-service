import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Download,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  BarChart3,
} from 'lucide-react';
import MetricCard from '../../../components/common/MetricCard';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import StatusBadge from '../../../components/common/StatusBadge';
import WithdrawModal from '../components/WithdrawModal';
import { sellerFinanceApi } from '../services/seller-finance.api';
import { getShopProfile } from '../../../services/seller-shop.api';
import { isMockMode, unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import {
  evaluateSellerFinanceSettledResults,
  formatOrderCountText,
  formatWalletBalances,
  normalizeBankSummary,
} from '../utils/sellerFinanceState';

function formatVnd(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string' && value.includes('₫')) return value;
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return `${num.toLocaleString('vi-VN')} ₫`;
}

function formatPayoutDateTime(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleString('vi-VN');
}

function formatPayoutBankAccount(payout, fallbackText) {
  const snapshot = payout?.bank_account_snapshot;
  if (typeof snapshot === 'string' && snapshot.trim()) {
    return snapshot.trim();
  }
  if (snapshot && typeof snapshot === 'object') {
    const bankName = snapshot.bank_name || snapshot.bankName || snapshot.bank_code || '';
    const accountNum =
      snapshot.masked_account ||
      snapshot.account_number_masked ||
      snapshot.masked_account_number ||
      snapshot.account_number ||
      snapshot.accountNumber ||
      '';
    const joined = [bankName, accountNum].filter(Boolean).join(' · ');
    if (joined) return joined;
  }
  return payout?.account || payout?.bank_account_masked || fallbackText;
}

const PAYOUT_STATUS_META = {
  REQUESTED: { label: 'Đã tiếp nhận', type: 'processing' },
  PENDING: { label: 'Đang chờ xử lý', type: 'processing' },
  PROCESSING: { label: 'Đang chuyển tiền', type: 'processing' },
  COMPLETED: { label: 'Đã chuyển tiền', type: 'success' },
  PAID: { label: 'Đã chuyển tiền', type: 'success' },
  FAILED: { label: 'Thất bại', type: 'error' },
  CANCELLED: { label: 'Đã hủy', type: 'error' },
};

function getPayoutStatusMeta(payout) {
  const upper = String(payout?.status || '').toUpperCase();
  const mapped = PAYOUT_STATUS_META[upper];
  return {
    label: payout?.status_label || mapped?.label || 'Đang xử lý',
    type: payout?.status_type || mapped?.type || 'processing',
  };
}

function getDefaultDateRange(days = 30) {
  const end = new Date();
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
  };
}

export default function FinancePage() {
  const initialRange = useMemo(() => getDefaultDateRange(30), []);
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [wallet, setWallet] = useState(null);
  const [walletNotInitialized, setWalletNotInitialized] = useState(false);
  const [bankAccount, setBankAccount] = useState(null);
  const [shopKycStatus, setShopKycStatus] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [payouts, setPayouts] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [ledgerMeta, setLedgerMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 1 });
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerType, setLedgerType] = useState('');
  const [activeTab, setActiveTab] = useState('PAYOUTS');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [loadStatus, setLoadStatus] = useState('idle');
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState(null);

  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [granularity, setGranularity] = useState('DAY');
  const fetchAbortRef = useRef(null);
  const exportNoticeTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  const showExportNotice = useCallback((nextNotice) => {
    if (exportNoticeTimerRef.current) {
      clearTimeout(exportNoticeTimerRef.current);
      exportNoticeTimerRef.current = null;
    }
    setExportNotice(nextNotice);
    if (nextNotice) {
      exportNoticeTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) setExportNotice(null);
        exportNoticeTimerRef.current = null;
      }, 4000);
    }
  }, []);

  const ledgerAbortRef = useRef(null);
  const ledgerPageRef = useRef(ledgerPage);
  const ledgerTypeRef = useRef(ledgerType);
  const hasLoadedOverviewRef = useRef(false);

  useEffect(() => {
    ledgerPageRef.current = ledgerPage;
    ledgerTypeRef.current = ledgerType;
  }, [ledgerPage, ledgerType]);

  const fetchFinanceData = useCallback(async () => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    const currentLedgerPage = ledgerPageRef.current;
    const currentLedgerType = ledgerTypeRef.current;

    setLoading(true);
    setError(null);
    try {
      const [walletRes, revenueRes, ledgerRes, payoutsRes, bankRes] = await Promise.allSettled([
        sellerFinanceApi.getWallet({ signal: controller.signal }),
        sellerFinanceApi.getRevenue({ from: fromDate, to: toDate, granularity }, { signal: controller.signal }),
        sellerFinanceApi.getLedger({
          page: currentLedgerPage,
          size: 20,
          from: fromDate,
          to: toDate,
          ...(currentLedgerType ? { type: currentLedgerType } : {}),
        }, { signal: controller.signal }),
        sellerFinanceApi.getPayouts({ page: 1, size: 20 }, { signal: controller.signal }),
        getShopProfile({ signal: controller.signal }),
      ]);
      if (!isMountedRef.current || controller.signal.aborted) return;

      const evaluated = evaluateSellerFinanceSettledResults({
        walletRes,
        revenueRes,
        ledgerRes,
        payoutsRes,
        bankRes,
        ledgerPage: currentLedgerPage,
      });

      if (evaluated.wallet !== undefined) setWallet(evaluated.wallet);
      setWalletNotInitialized(Boolean(evaluated.walletNotInitialized));
      if (evaluated.revenue !== undefined) setRevenue(evaluated.revenue);
      if (evaluated.ledger !== undefined) setLedger(evaluated.ledger);
      if (evaluated.ledgerMeta !== undefined) setLedgerMeta(evaluated.ledgerMeta);
      if (evaluated.payouts !== undefined) setPayouts(evaluated.payouts);
      if (evaluated.bankAccount !== undefined) {
        setBankAccount(evaluated.bankAccount);
      } else if (!evaluated.failedKeys?.includes('bank')) {
        setBankAccount(null);
      }
      if (evaluated.bankShopKycStatus) {
        setShopKycStatus(evaluated.bankShopKycStatus);
      }

      hasLoadedOverviewRef.current = true;
      setLoadStatus(evaluated.status);
      setError(evaluated.errorMessage || null);
    } catch (err) {
      if (isCancellation(err) || !isMountedRef.current || controller.signal.aborted) return;
      setLoadStatus('error');
      setError(getSafeErrorMessage(err, 'Không thể tải dữ liệu tài chính.'));
    } finally {
      if (isMountedRef.current && fetchAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [fromDate, toDate, granularity]);

  useEffect(() => {
    if (!hasLoadedOverviewRef.current) return undefined;
    ledgerAbortRef.current?.abort();
    const controller = new AbortController();
    ledgerAbortRef.current = controller;

    sellerFinanceApi
      .getLedger(
        {
          page: ledgerPage,
          size: 20,
          from: fromDate,
          to: toDate,
          ...(ledgerType ? { type: ledgerType } : {}),
        },
        { signal: controller.signal }
      )
      .then((res) => {
        if (!isMountedRef.current || controller.signal.aborted) return;
        const rows = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
        const meta = res?.meta || {};
        setLedger(rows);
        setLedgerMeta({
          page: Number(meta.page ?? ledgerPage) || 1,
          size: Number(meta.size ?? 20) || 20,
          total: Number(meta.total ?? rows.length) || 0,
          total_pages: Number(meta.total_pages ?? 1) || 1,
        });
      })
      .catch(() => {});

    return () => controller.abort();
  }, [ledgerPage, ledgerType, fromDate, toDate]);

  useEffect(() => {
    isMountedRef.current = true;
    const timer = setTimeout(() => {
      fetchFinanceData();
    }, 80);
    return () => {
      isMountedRef.current = false;
      clearTimeout(timer);
      fetchAbortRef.current?.abort();
    };
  }, [fetchFinanceData]);

  useEffect(() => {
    return () => {
      if (exportNoticeTimerRef.current) clearTimeout(exportNoticeTimerRef.current);
    };
  }, []);

  const handlePresetPeriod = (preset) => {
    if (preset === 'DAY') {
      const today = getDefaultDateRange(0);
      setFromDate(today.from);
      setToDate(today.to);
      setGranularity('DAY');
    } else if (preset === 'WEEK') {
      const week = getDefaultDateRange(7);
      setFromDate(week.from);
      setToDate(week.to);
      setGranularity('DAY');
    } else {
      const month = getDefaultDateRange(90);
      setFromDate(month.from);
      setToDate(month.to);
      setGranularity('MONTH');
    }
    setLedgerPage(1);
  };

  const handleExport = async () => {
    if (!isMockMode()) {
      showExportNotice({
        type: 'error',
        text: 'Tính năng xuất báo cáo doanh thu hiện chưa được mở trên hệ thống.',
      });
      return;
    }
    try {
      setIsExporting(true);
      setExportNotice(null);
      const res = await sellerFinanceApi.exportRevenue({
        from: fromDate,
        to: toDate,
        granularity,
        format: 'xlsx',
      });
      const payload = unwrapApiResponse(res);
      const url = payload?.export_url;
      if (!url) {
        throw new Error('EXPORT_URL_MISSING');
      }
      if (!url.startsWith('blob:')) {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      showExportNotice({
        type: 'success',
        text: `Đã xuất báo cáo doanh thu (${payload?.format?.toUpperCase() || 'CSV'}) thành công.`,
      });
    } catch (err) {
      if (!isCancellation(err) && isMountedRef.current) {
        showExportNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể xuất báo cáo lúc này. Vui lòng thử lại.'),
        });
      }
    } finally {
      if (isMountedRef.current) setIsExporting(false);
    }
  };

  const availableNumeric =
    walletNotInitialized || wallet?.available_balance == null
      ? 0
      : Number(wallet.available_balance);
  const { available: displayBalance, pending: displayPending } = formatWalletBalances(
    wallet,
    walletNotInitialized
  );

  const resolvedBank = normalizeBankSummary(wallet?.bank_account) || bankAccount;
  const displayBankInfo = resolvedBank?.bank_name
    ? `${resolvedBank.bank_name}${resolvedBank.account_number ? ` · ${resolvedBank.account_number}` : ''}`
    : shopKycStatus === 'APPROVED'
      ? 'Chưa có thông tin ngân hàng'
      : 'Chưa liên kết ngân hàng';

  const summary = revenue?.summary || {};
  const grossVal = summary.gross ?? revenue?.total_gmv ?? revenue?.monthly_revenue;
  const commissionVal = summary.commission ?? revenue?.platform_fee;
  const taxVal = summary.tax;
  const refundedVal = summary.refunded;
  const netVal = summary.net ?? revenue?.net_revenue;
  const rawOrderCount = revenue ? (summary.orderCount ?? summary.order_count) : null;
  const orderCount =
    rawOrderCount !== null && rawOrderCount !== undefined && Number.isFinite(Number(rawOrderCount))
      ? Number(rawOrderCount)
      : null;

  const chartBuckets = useMemo(() => {
    const raw = Array.isArray(revenue?.buckets) ? revenue.buckets : [];
    return raw.map((b) => ({
      period: b.period || b.date || '—',
      gross: Number(b.gross) || 0,
      net: Number(b.net) || 0,
      orderCount: Number(b.orderCount ?? b.order_count ?? 0),
    }));
  }, [revenue]);

  const maxBucketGross = useMemo(
    () => Math.max(...chartBuckets.map((b) => b.gross), 1),
    [chartBuckets]
  );

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold text-slate-900 tracking-tight">
            Ví doanh thu & Rút tiền
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Đối soát doanh thu, phí sàn, hoàn tiền và lịch sử giao dịch ví.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap self-start sm:self-auto">
          <button
            type="button"
            onClick={fetchFinanceData}
            disabled={loading}
            className="px-3.5 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg font-semibold text-[13px] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
          {isMockMode() && (
            <button
              type="button"
              disabled={isExporting}
              onClick={handleExport}
              className="px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-lg font-bold text-[13px] shadow-sm transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span>{isExporting ? 'Đang xuất...' : 'Tải báo cáo'}</span>
            </button>
          )}
          {isMockMode() ? (
            <button
              type="button"
              onClick={() => setIsWithdrawOpen(true)}
              className="px-5 py-2.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-[13px] shadow-sm transition-colors flex items-center gap-2 cursor-pointer"
            >
              <CreditCard className="w-4 h-4 text-white" aria-hidden="true" />
              <span>Yêu cầu rút tiền</span>
            </button>
          ) : (
            <span
              title="Theo chính sách ADR-003, doanh thu được đối soát và giải ngân tự động theo chu kỳ T+2."
              className="px-3.5 py-2 bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-lg font-semibold text-[12px] inline-flex items-center gap-1.5"
            >
              <CreditCard className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
              <span>Giải ngân tự động T+2</span>
            </span>
          )}
        </div>
      </div>

      {exportNotice && (
        <div
          className={`p-3 rounded-xl text-[12px] font-semibold flex items-center gap-2 border ${
            exportNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{exportNotice.text}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className={`p-4 border rounded-xl flex items-center justify-between gap-3 text-[13px] ${
            loadStatus === 'partial'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${loadStatus === 'partial' ? 'text-amber-600' : 'text-rose-600'}`}
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchFinanceData}
            className="px-3 py-1.5 bg-white border border-current/25 hover:bg-slate-50 rounded-lg text-[12px] font-bold cursor-pointer shrink-0"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Top Section: Hero Balance + 2 Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold uppercase tracking-wider text-slate-500">
                SỐ DƯ KHẢ DỤNG
              </span>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                  walletNotInitialized
                    ? 'text-amber-700 bg-amber-50'
                    : 'text-emerald-600 bg-emerald-50'
                }`}
              >
                {walletNotInitialized
                  ? 'Chưa khởi tạo'
                  : wallet?.status === 'ACTIVE'
                    ? 'Đang hoạt động'
                    : 'Sẵn sàng'}
              </span>
            </div>
            {loading && !wallet ? (
              <div className="h-10 w-48 bg-slate-100 rounded-lg animate-pulse mt-2" />
            ) : (
              <div className="text-[34px] font-black text-slate-900 mt-2 tracking-tight">
                {displayBalance}
              </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[12px]">
            <div className="text-slate-500">
              Đang chờ đối soát:{' '}
              <strong className="text-slate-800 font-bold">{displayPending}</strong>
            </div>
            <div className="text-slate-500 font-medium">{displayBankInfo}</div>
          </div>
        </div>

        <div className="lg:col-span-3">
          <MetricCard
            label="Tổng doanh thu kỳ"
            value={loading && !revenue ? '...' : formatVnd(grossVal)}
            subtitle={formatOrderCountText(orderCount, 'đơn hàng')}
            isPositive={true}
          />
        </div>
        <div className="lg:col-span-3">
          <MetricCard
            label="Phí sàn & Hoa hồng"
            value={loading && !revenue ? '...' : formatVnd(commissionVal)}
            subtitle={revenue?.platform_fee_rate || 'Theo kỳ đang lọc'}
          />
        </div>
      </div>

      {/* Middle Section: Net Revenue & Reconciliation Details */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-gradient-to-br from-indigo-900 to-slate-900 text-white rounded-xl p-8 shadow-sm flex flex-col justify-between">
          <div>
            <span className="text-[12px] font-bold uppercase tracking-wider text-indigo-200">
              DOANH THU THỰC NHẬN
            </span>
            <p className="text-[12px] text-indigo-300 mt-1">
              Kỳ {fromDate} đến {toDate} · sau phí sàn, thuế và hoàn tiền
            </p>
            <div className="text-[36px] font-black text-white mt-6 tracking-tight">
              {loading && !revenue ? '...' : formatVnd(netVal)}
            </div>
          </div>

          <div className="mt-8 pt-4 border-t border-white/10 flex items-center justify-between text-[12px] text-indigo-200">
            <span>Chu kỳ giải ngân: {wallet?.settlement_cycle || 'T+2 định kỳ'}</span>
            <span className="font-semibold text-white">
              {formatOrderCountText(orderCount, 'đơn hoàn tất')}
            </span>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
          <span className="text-[12px] font-bold uppercase tracking-wider text-slate-800 mb-4 block">
            CHI TIẾT ĐỐI SOÁT KỲ ĐANG CHỌN
          </span>

          <div className="space-y-3.5 text-[13px]">
            <div className="flex justify-between items-center text-slate-600">
              <span>Doanh thu gộp</span>
              <span className="font-bold text-slate-900">{formatVnd(grossVal)}</span>
            </div>
            <div className="flex justify-between items-center text-slate-600">
              <span>Phí nền tảng & hoa hồng</span>
              <span className="font-bold text-rose-600">
                {commissionVal != null ? `−${formatVnd(commissionVal)}` : '—'}
              </span>
            </div>
            <div className="flex justify-between items-center text-slate-600">
              <span>Thuế khấu trừ</span>
              <span className="font-bold text-rose-600">
                {taxVal != null ? `−${formatVnd(taxVal)}` : '—'}
              </span>
            </div>
            <div className="flex justify-between items-center text-slate-600">
              <span>Hoàn hàng / Hủy đơn</span>
              <span className="font-bold text-rose-600">
                {refundedVal != null ? `−${formatVnd(refundedVal)}` : '—'}
              </span>
            </div>
            <div className="pt-3 border-t border-slate-200 flex justify-between items-center font-bold text-[14px]">
              <span className="text-slate-900">Doanh thu thực nhận</span>
              <span className="text-[#4F46E5] text-[16px]">{formatVnd(netVal)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Revenue Chart Section */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-[13px] font-bold uppercase tracking-wider text-slate-900">
              BIỂU ĐỒ DOANH THU THEO THỜI GIAN
            </h3>
            <p className="text-[12px] text-slate-500 mt-0.5">
              So sánh doanh thu gộp và doanh thu thực nhận theo dữ liệu thực tế
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-[12px]">
              <input
                type="date"
                aria-label="Từ ngày"
                value={fromDate}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setFromDate(nextFrom);
                  if (toDate && nextFrom > toDate) setToDate(nextFrom);
                  setLedgerPage(1);
                }}
                className="px-2.5 py-1 border border-slate-200 rounded-lg text-[12px] text-slate-700 bg-white"
              />
              <span className="text-slate-400">–</span>
              <input
                type="date"
                aria-label="Đến ngày"
                value={toDate}
                onChange={(e) => {
                  const nextTo = e.target.value;
                  setToDate(nextTo);
                  if (fromDate && nextTo < fromDate) setFromDate(nextTo);
                  setLedgerPage(1);
                }}
                className="px-2.5 py-1 border border-slate-200 rounded-lg text-[12px] text-slate-700 bg-white"
              />
            </div>

            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => handlePresetPeriod('DAY')}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                  granularity === 'DAY' && fromDate === toDate
                    ? 'bg-white text-[#4F46E5] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Hôm nay
              </button>
              <button
                type="button"
                onClick={() => handlePresetPeriod('WEEK')}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                  granularity === 'DAY' && fromDate !== toDate
                    ? 'bg-white text-[#4F46E5] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Theo ngày
              </button>
              <button
                type="button"
                onClick={() => handlePresetPeriod('MONTH')}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                  granularity === 'MONTH'
                    ? 'bg-white text-[#4F46E5] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Theo tháng
              </button>
            </div>
          </div>
        </div>

        {loading && chartBuckets.length === 0 ? (
          <div className="h-44 flex items-center justify-center bg-slate-50 rounded-xl animate-pulse text-slate-400 text-[12px]">
            Đang tải biểu đồ doanh thu...
          </div>
        ) : chartBuckets.length === 0 ? (
          <div className="h-44 flex flex-col items-center justify-center bg-slate-50 rounded-xl text-slate-500 text-[13px] gap-1.5">
            <BarChart3 className="w-8 h-8 text-slate-300" aria-hidden="true" />
            <p className="font-semibold text-slate-700">Chưa có dữ liệu doanh thu trong khoảng thời gian này</p>
            <p className="text-[12px] text-slate-400">Thử mở rộng khoảng ngày để xem thống kê chi tiết.</p>
          </div>
        ) : (
          <>
            <div className="h-48 flex items-end gap-3 pt-6 pb-2 border-b border-slate-100 overflow-x-auto">
              {chartBuckets.map((bar, i) => {
                const grossPct = Math.max(4, Math.round((bar.gross / maxBucketGross) * 100));
                const netPct = Math.max(4, Math.round((bar.net / maxBucketGross) * 100));
                return (
                  <div key={`${bar.period}-${i}`} className="flex-1 flex flex-col items-center gap-1.5 min-w-[56px]">
                    <span className="text-[10px] font-bold text-slate-700 whitespace-nowrap">
                      {bar.gross >= 1000000
                        ? `${(bar.gross / 1000000).toFixed(1)} tr`
                        : `${bar.gross.toLocaleString('vi-VN')} ₫`}
                    </span>
                    <div className="w-full flex gap-1 items-end h-28 justify-center">
                      <div
                        style={{ height: `${grossPct}%` }}
                        className="w-3.5 bg-indigo-200 hover:bg-indigo-300 rounded-t-sm transition-all"
                        title={`Doanh thu gộp: ${bar.gross.toLocaleString('vi-VN')} ₫`}
                      />
                      <div
                        style={{ height: `${netPct}%` }}
                        className="w-3.5 bg-[#4F46E5] hover:bg-indigo-700 rounded-t-sm transition-all"
                        title={`Doanh thu thực nhận: ${bar.net.toLocaleString('vi-VN')} ₫`}
                      />
                    </div>
                    <span className="text-[11px] text-slate-500 font-medium whitespace-nowrap">
                      {bar.period}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-6 pt-3 text-[12px] text-slate-600">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 bg-indigo-200 rounded-sm" />
                <span>Doanh thu gộp</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 bg-[#4F46E5] rounded-sm" />
                <span>Doanh thu thực nhận</span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Bottom Section: Transaction & Ledger Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('PAYOUTS')}
              className={`px-4 py-2 rounded-lg text-[13px] font-bold transition-colors cursor-pointer ${
                activeTab === 'PAYOUTS'
                  ? 'bg-white text-[#4F46E5] shadow-sm border border-slate-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              LỊCH SỬ RÚT TIỀN ({payouts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('LEDGER')}
              className={`px-4 py-2 rounded-lg text-[13px] font-bold transition-colors cursor-pointer ${
                activeTab === 'LEDGER'
                  ? 'bg-white text-[#4F46E5] shadow-sm border border-slate-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              SỔ CÁI GIAO DỊCH
            </button>
          </div>

          {activeTab === 'LEDGER' ? (
            <select
              value={ledgerType}
              aria-label="Lọc loại giao dịch sổ cái"
              onChange={(e) => {
                setLedgerType(e.target.value);
                setLedgerPage(1);
              }}
              className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700"
            >
              <option value="">Tất cả loại bút toán</option>
              <option value="CREDIT">Ghi có (+)</option>
              <option value="DEBIT">Ghi nợ (−)</option>
            </select>
          ) : (
            <span className="text-[12px] text-slate-500 hidden sm:inline">Quyết toán định kỳ về tài khoản liên kết</span>
          )}
        </div>

        {activeTab === 'PAYOUTS' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                  <th className="py-3.5 px-6">MÃ GIAO DỊCH</th>
                  <th className="py-3.5 px-6">THỜI GIAN</th>
                  <th className="py-3.5 px-6">TÀI KHOẢN NHẬN</th>
                  <th className="py-3.5 px-6">SỐ TIỀN</th>
                  <th className="py-3.5 px-6">PHÍ</th>
                  <th className="py-3.5 px-6">TRẠNG THÁI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && payouts.length === 0 ? (
                  Array.from({ length: 3 }).map((_, idx) => (
                    <tr key={`payout-skel-${idx}`} className="animate-pulse">
                      <td colSpan="6" className="py-4 px-6">
                        <div className="h-4 bg-slate-100 rounded w-full" />
                      </td>
                    </tr>
                  ))
                ) : payouts.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-10 text-center text-slate-400">
                      Chưa có giao dịch rút tiền hoặc quyết toán nào.
                    </td>
                  </tr>
                ) : (
                  payouts.map((w) => {
                    const statusMeta = getPayoutStatusMeta(w);
                    return (
                    <tr key={w.id || w.payout_id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-4 px-6 font-mono font-bold text-slate-900">
                        {w.id || w.payout_id}
                      </td>
                      <td className="py-4 px-6 text-slate-600">
                        {formatPayoutDateTime(w.requested_at || w.created_at)}
                      </td>
                      <td className="py-4 px-6 font-medium text-slate-800">
                        {formatPayoutBankAccount(w, displayBankInfo)}
                      </td>
                      <td className="py-4 px-6 font-extrabold text-slate-900">
                        {formatVnd(w.amount)}
                      </td>
                      <td className="py-4 px-6 text-emerald-600 font-semibold">
                        {w.fee ? formatVnd(w.fee) : '0 ₫'}
                      </td>
                      <td className="py-4 px-6">
                        <StatusBadge
                          status={statusMeta.label}
                          type={statusMeta.type}
                        />
                        {w.failure_reason && (
                          <div className="text-[11px] text-rose-600 mt-1 max-w-[240px]">
                            {w.failure_reason}
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                    <th className="py-3.5 px-6">MÃ BÚT TOÁN</th>
                    <th className="py-3.5 px-6">PHÂN LOẠI</th>
                    <th className="py-3.5 px-6">SỐ TIỀN</th>
                    <th className="py-3.5 px-6">SỐ DƯ SAU</th>
                    <th className="py-3.5 px-6">DIỄN GIẢI</th>
                    <th className="py-3.5 px-6">THỜI GIAN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && ledger.length === 0 ? (
                    Array.from({ length: 3 }).map((_, idx) => (
                      <tr key={`ledger-skel-${idx}`} className="animate-pulse">
                        <td colSpan="6" className="py-4 px-6">
                          <div className="h-4 bg-slate-100 rounded w-full" />
                        </td>
                      </tr>
                    ))
                  ) : ledger.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="py-10 text-center text-slate-400">
                        Chưa có bút toán nào trong sổ cái theo bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    ledger.map((entry) => (
                      <tr key={entry.entry_id || entry.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-4 px-6 font-mono font-bold text-slate-900">
                          {entry.entry_id || entry.id}
                        </td>
                        <td className="py-4 px-6">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              entry.entry_type === 'CREDIT'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {entry.entry_type === 'CREDIT' ? '+ Ghi có' : '− Ghi nợ'}
                          </span>
                        </td>
                        <td className="py-4 px-6 font-extrabold text-slate-900">
                          {formatVnd(entry.amount)}
                        </td>
                        <td className="py-4 px-6 font-semibold text-slate-700">
                          {formatVnd(entry.balance_after)}
                        </td>
                        <td className="py-4 px-6 text-slate-600">{entry.description || '—'}</td>
                        <td className="py-4 px-6 text-slate-500 text-[12px]">
                          {entry.created_at ? new Date(entry.created_at).toLocaleString('vi-VN') : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {ledgerMeta.total > 0 && (
              <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between text-[12px] text-slate-600">
                <span>
                  Hiển thị <strong>{ledger.length}</strong> / tổng{' '}
                  <strong>{ledgerMeta.total.toLocaleString('vi-VN')}</strong> bút toán
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={ledgerPage <= 1}
                    onClick={() => setLedgerPage((p) => Math.max(1, p - 1))}
                    aria-label="Trang trước"
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span className="font-semibold px-2">
                    Trang {ledgerMeta.page} / {ledgerMeta.total_pages}
                  </span>
                  <button
                    type="button"
                    disabled={ledgerPage >= ledgerMeta.total_pages}
                    onClick={() => setLedgerPage((p) => p + 1)}
                    aria-label="Trang sau"
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Withdraw Modal */}
      <WithdrawModal
        isOpen={isWithdrawOpen}
        onClose={() => setIsWithdrawOpen(false)}
        onConfirm={() => fetchFinanceData()}
        balance={displayBalance}
        availableBalance={availableNumeric}
        bankAccount={resolvedBank}
      />
    </div>
  );
}
