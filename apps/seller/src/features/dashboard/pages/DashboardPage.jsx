import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  CheckCircle2,
  AlertTriangle,
  ClipboardList,
  X,
  Download,
  ShieldCheck,
  ClipboardCheck,
  ExternalLink,
  ArrowRight,
  RefreshCw,
  ShoppingBag,
  BarChart3,
} from 'lucide-react';
import { Button, EmptyState, useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import MetricCard from '../../../components/common/MetricCard';
import StatusBadge from '../../../components/common/StatusBadge';
import OrderDetailModal from '../../orders/components/OrderDetailModal';
import { SELLER_MOCK_DATA } from '../../../services/seller.mock';
import { getSellerUser } from '../../../services/seller-auth.api';
import { getOnboardingProgress } from '../../../services/seller-shop.api';
import { useSellerRealtimeStatus } from '../../../hooks/useSellerRealtimeStatus';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSellerOrders } from '../../orders/services/seller-order.api';
import { sellerFinanceApi } from '../../finance/services/seller-finance.api';
import { sellerProductApi } from '../../products/services/seller-product.api';
import { getSellerInventory } from '../../inventory/services/seller-inventory.api';
import { formatCurrencyVnd } from '../../../../../../shared/utils/format';

const getRecent7DaysRange = () => {
  const to = new Date();
  const from = new Date();
  from.setDate(to.getDate() - 6);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
};

const KYC_STATUS_LABELS = {
  APPROVED: 'Đã xác thực',
  PENDING: 'Đang chờ duyệt',
  NEEDS_INFO: 'Cần bổ sung',
  REJECTED: 'Cần chỉnh sửa',
  DRAFT: 'Đang thiết lập',
};

const STEP_LABELS = {
  PROFILE: 'Hồ sơ gian hàng',
  KYC: 'Giấy tờ pháp lý',
  WAREHOUSE: 'Kho lấy hàng',
  BANK: 'Tài khoản ngân hàng',
};

const mapOrderStatusType = (statusType, status) => {
  if (statusType) return statusType;
  const s = String(status || '').toUpperCase();
  if (s === 'DELIVERED' || s === 'COMPLETED') return 'completed';
  if (s === 'CANCELLED') return 'danger';
  if (s === 'SHIPPED' || s === 'SHIPPING') return 'shipping';
  if (s === 'CONFIRMED' || s === 'PREPARING') return 'preparing';
  return 'pending';
};

export default function DashboardPage() {
  const location = useLocation();
  const isShell = location.pathname.startsWith('/seller');
  const basePath = isShell ? '/seller' : '';
  const sellerUser = getSellerUser();
  const displayName = sellerUser?.full_name || 'Nhà bán hàng';

  const [loading, setLoading] = useState(() => !isMockMode());
  const [loadError, setLoadError] = useState(null);
  const [metrics, setMetrics] = useState(() =>
    isMockMode() ? SELLER_MOCK_DATA.dashboard.metrics : []
  );
  const [revenueSummary, setRevenueSummary] = useState(() =>
    isMockMode()
      ? SELLER_MOCK_DATA.dashboard.revenue7Days
      : { total: formatCurrencyVnd(0), growth: '', chart: [] }
  );
  const [actionQueue, setActionQueue] = useState(() =>
    isMockMode()
      ? SELLER_MOCK_DATA.dashboard.actionQueue.filter((i) => i.path !== '/chat')
      : []
  );
  const [recentOrders, setRecentOrders] = useState(() =>
    isMockMode() ? SELLER_MOCK_DATA.dashboard.recentOrders : []
  );

  const { toast } = useToast();
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [onboardingProgress, setOnboardingProgress] = useState(null);
  const isMountedRef = useRef(true);

  const { notification, dismissNotification } = useSellerRealtimeStatus();

  useEffect(() => {
    let ignore = false;
    isMountedRef.current = true;
    const loadProgress = () => {
      getOnboardingProgress()
        .then((data) => {
          if (!ignore) setOnboardingProgress(data);
        })
        .catch(() => {});
    };

    loadProgress();
    window.addEventListener('taca:kyc_updated', loadProgress);
    window.addEventListener('storage', loadProgress);

    return () => {
      ignore = true;
      isMountedRef.current = false;
      window.removeEventListener('taca:kyc_updated', loadProgress);
      window.removeEventListener('storage', loadProgress);
    };
  }, []);

  const fetchDashboardData = useCallback(async () => {
    if (isMockMode()) return;

    setLoading(true);
    setLoadError(null);

    try {
      const { from, to } = getRecent7DaysRange();
      const [revenueRes, walletRes, ordersRes, productsRes, inventoryRes] = await Promise.allSettled([
        sellerFinanceApi.getRevenue({ from, to, granularity: 'DAY' }),
        sellerFinanceApi.getWallet(),
        getSellerOrders({ page: 1, size: 5 }),
        sellerProductApi.getProducts({ page: 1, size: 1, status: 'ACTIVE' }),
        getSellerInventory({ page: 1, size: 100 }),
      ]);

      const allFailed = [revenueRes, walletRes, ordersRes, productsRes].every(
        (r) => r.status === 'rejected'
      );
      if (allFailed) {
        setLoadError('Không thể tải số liệu tổng quan. Vui lòng kiểm tra kết nối và thử lại.');
        setLoading(false);
        return;
      }

      const revData = revenueRes.status === 'fulfilled' ? revenueRes.value?.data || {} : {};
      const revSummary = revData.summary || {};
      const gross7Days = Number(revData.total_gmv ?? revSummary.gross ?? 0);
      const orderCount7Days = Number(revSummary.orderCount ?? revSummary.order_count ?? 0);
      const buckets = Array.isArray(revData.buckets) ? revData.buckets : [];

      const walletData = walletRes.status === 'fulfilled' ? walletRes.value?.data || {} : {};
      const availableBalance = Number(walletData.available_balance ?? 0);
      const pendingBalance = Number(walletData.pending_balance ?? 0);

      const ordersVal = ordersRes.status === 'fulfilled' ? ordersRes.value : {};
      const rawOrders = Array.isArray(ordersVal?.items)
        ? ordersVal.items
        : Array.isArray(ordersVal?.data?.items)
        ? ordersVal.data.items
        : Array.isArray(ordersVal?.data)
        ? ordersVal.data
        : [];
      const orderMetrics = ordersVal?.metrics || {};
      const pendingOrdersCount =
        orderMetrics.pending_count ??
        rawOrders.filter((o) =>
          o.canAccept || ['CONFIRMED', 'pending'].includes(o.status)
        ).length;

      const productsVal = productsRes.status === 'fulfilled' ? productsRes.value : {};
      const activeProductsCount =
        productsVal?.data?.total ?? productsVal?.meta?.total ?? productsVal?.total ?? 0;

      const invItems =
        inventoryRes.status === 'fulfilled' && Array.isArray(inventoryRes.value?.data)
          ? inventoryRes.value.data
          : [];
      const invTotal =
        inventoryRes.status === 'fulfilled'
          ? Number(inventoryRes.value?.meta?.total ?? invItems.length)
          : invItems.length;
      const isInvSampled = invTotal > invItems.length;
      const lowStockCount = invItems.filter(
        (sku) => Boolean(sku.low_stock) || Number(sku.available_qty) === 0
      ).length;
      const lowStockCountText = isInvSampled ? `${lowStockCount}+` : String(lowStockCount);

      setMetrics([
        {
          id: 'rev',
          label: 'DOANH THU 7 NGÀY',
          value: formatCurrencyVnd(gross7Days),
          trend: revData.monthly_growth ? `Tăng trưởng ${revData.monthly_growth}%` : `${orderCount7Days} đơn phát sinh`,
          isPositive: true,
        },
        {
          id: 'ord',
          label: 'ĐƠN HÀNG TRONG KỲ',
          value: `${orderCount7Days || rawOrders.length} đơn`,
          trend: pendingOrdersCount > 0 ? `${pendingOrdersCount} đơn chờ xử lý` : 'Đã xử lý gọn',
          isWarning: pendingOrdersCount > 0,
        },
        {
          id: 'spu',
          label: 'SẢN PHẨM ĐANG BÁN',
          value: Number(activeProductsCount).toLocaleString('vi-VN'),
          trend:
            lowStockCount > 0
              ? `${lowStockCountText} phân loại sắp hết`
              : isInvSampled
                ? 'Ổn định (100 SKU đầu)'
                : 'Tồn kho ổn định',
          isWarning: lowStockCount > 0,
        },
        {
          id: 'wallet',
          label: 'SỐ DƯ KHẢ DỤNG',
          value: formatCurrencyVnd(availableBalance),
          trend: `Chờ đối soát: ${formatCurrencyVnd(pendingBalance)}`,
          isPositive: availableBalance > 0,
        },
      ]);

      setRevenueSummary({
        total: formatCurrencyVnd(gross7Days),
        growth: revData.monthly_growth ? `+${revData.monthly_growth}%` : `${buckets.length} ngày`,
        chart: buckets.map((b) => ({
          day: b.period ? String(b.period).slice(-5) : '—',
          rawValue: Number(b.gross ?? b.net ?? 0),
          amount:
            Number(b.gross ?? b.net ?? 0) >= 1_000_000
              ? `${(Number(b.gross ?? b.net ?? 0) / 1_000_000).toFixed(1)}M`
              : `${Math.round(Number(b.gross ?? b.net ?? 0) / 1000)}K`,
        })),
      });

      setActionQueue([
        {
          id: 'aq-pending-orders',
          label: 'Đơn hàng chờ xác nhận',
          count: pendingOrdersCount,
          urgent: pendingOrdersCount > 0,
          path: '/orders?tab=CONFIRMED',
        },
        {
          id: 'aq-low-stock',
          label: 'Phân loại hàng sắp hết / hết kho',
          count: lowStockCount,
          urgent: lowStockCount > 0,
          path: '/inventory',
        },
        {
          id: 'aq-products',
          label: 'Danh sách sản phẩm gian hàng',
          count: activeProductsCount,
          urgent: false,
          path: '/products',
        },
        {
          id: 'aq-finance',
          label: 'Đối soát ví & dòng tiền',
          count: formatCurrencyVnd(pendingBalance),
          urgent: false,
          path: '/finance',
        },
      ]);

      setRecentOrders(
        rawOrders.slice(0, 5).map((order) => {
          const totalAmount = order.total_amount ?? order.total ?? 0;
          return {
            ...order,
            id: order.id || order.order_id || 'TC-ORDER',
            customer: order.buyer_name || order.customer || order.buyer?.name || 'Khách hàng',
            product: order.product || order.items?.[0]?.product_name || 'Sản phẩm gian hàng',
            amount:
              typeof totalAmount === 'number'
                ? formatCurrencyVnd(totalAmount)
                : String(totalAmount),
            status: order.status_label || order.status || 'Chờ xử lý',
            statusType: mapOrderStatusType(order.status_type, order.status),
          };
        })
      );
    } catch {
      setLoadError('Đã xảy ra lỗi khi tải dữ liệu tổng quan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDashboardData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchDashboardData]);

  const handleDownloadReport = async () => {
    setExporting(true);
    try {
      const { from, to } = getRecent7DaysRange();
      const res = await sellerFinanceApi.exportRevenue({ from, to, format: 'csv' });
      const exportUrl = res?.data?.export_url || res?.export_url;
      if (exportUrl && exportUrl !== '#') {
        window.open(exportUrl, '_blank', 'noopener,noreferrer');
      }
      toast.success('Đã tải báo cáo doanh thu (.csv)');
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Không thể xuất báo cáo lúc này. Vui lòng thử lại.'));
      }
    } finally {
      if (isMountedRef.current) {
        setExporting(false);
      }
    }
  };

  const maxChartValue = Math.max(
    1,
    ...revenueSummary.chart.map((c) => Number(c.rawValue || 0))
  );

  return (
    <div className="space-y-6">
      {/* Realtime Notification Banner */}
      {notification && (
        <div
          className={`p-4 rounded-xl border flex items-start justify-between gap-4 shadow-sm ${
            notification.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notification.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex gap-3">
            <span className="shrink-0 mt-0.5">
              {notification.type === 'success' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-hidden="true" />
              ) : notification.type === 'error' ? (
                <AlertTriangle className="w-5 h-5 text-rose-600" aria-hidden="true" />
              ) : (
                <ClipboardList className="w-5 h-5 text-amber-600" aria-hidden="true" />
              )}
            </span>
            <div>
              <h4 className="font-bold text-[14px] m-0">{notification.title}</h4>
              <p className="text-[13px] mt-0.5 opacity-90">{notification.message}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismissNotification}
            className="text-slate-400 hover:text-slate-600 font-bold text-sm cursor-pointer p-1"
            aria-label="Đóng thông báo"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-extrabold text-slate-900 tracking-tight">
            Xin chào, {displayName}
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Theo dõi doanh thu, đơn hàng và các đầu việc cần xử lý của gian hàng.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            variant="secondary"
            size="sm"
            onClick={fetchDashboardData}
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Làm mới
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleDownloadReport}
            loading={exporting}
          >
            <Download className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            Xuất báo cáo
          </Button>
        </div>
      </div>

      {/* Onboarding & KYC Status Banner (hiển thị khi chưa APPROVED hoặc vừa cập nhật) */}
      {onboardingProgress && onboardingProgress.kyc_status !== 'APPROVED' && (
        <div className="bg-indigo-50/70 rounded-xl border border-indigo-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-white border border-indigo-100 flex items-center justify-center shrink-0">
              {onboardingProgress.kyc_status === 'APPROVED' ? (
                <ShieldCheck className="w-5 h-5 text-indigo-600" aria-hidden="true" />
              ) : (
                <ClipboardCheck className="w-5 h-5 text-indigo-600" aria-hidden="true" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[13px] font-bold text-slate-900">
                  Tiến độ thiết lập gian hàng
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                  {KYC_STATUS_LABELS[onboardingProgress.kyc_status] || 'Đang xử lý'}
                </span>
              </div>
              <p className="text-[12px] text-slate-600 mt-0.5">
                {onboardingProgress.kyc_status === 'PENDING'
                  ? 'Hồ sơ pháp lý đang được Ban Quản Trị xét duyệt.'
                  : onboardingProgress.kyc_status === 'NEEDS_INFO'
                  ? 'Ban Quản Trị yêu cầu bổ sung chứng từ định danh gian hàng.'
                  : onboardingProgress.kyc_status === 'REJECTED'
                  ? 'Hồ sơ chưa được phê duyệt. Vui lòng cập nhật lại thông tin.'
                  : `Bước hiện tại: ${STEP_LABELS[onboardingProgress.current_step] || 'Hoàn thiện hồ sơ'}.`}
              </p>
            </div>
          </div>

          <Link
            to={`${basePath}/onboarding`}
            className="px-4 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-[#4F46E5] rounded-lg font-bold text-[12px] whitespace-nowrap self-start sm:self-auto transition-colors no-underline inline-flex items-center gap-1.5"
          >
            <span>
              {onboardingProgress.kyc_status === 'PENDING' ? 'Xem tiến độ' : 'Cập nhật hồ sơ'}
            </span>
            {onboardingProgress.kyc_status === 'PENDING' ? (
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </Link>
        </div>
      )}

      {loadError ? (
        <div className="bg-white rounded-xl border border-rose-200 p-8 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" aria-hidden="true" />
          <p className="text-[14px] font-bold text-slate-900">Không thể tải dữ liệu tổng quan</p>
          <p className="text-[13px] text-slate-600">{loadError}</p>
          <Button variant="primary" size="sm" onClick={fetchDashboardData}>
            Thử lại
          </Button>
        </div>
      ) : loading ? (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 bg-white rounded-xl border border-slate-200 p-5" />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 h-72 bg-white rounded-xl border border-slate-200" />
            <div className="lg:col-span-4 h-72 bg-white rounded-xl border border-slate-200" />
          </div>
        </div>
      ) : (
        <>
          {/* 4 Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {metrics.map((m) => (
              <MetricCard
                key={m.id}
                label={m.label}
                value={m.value}
                trend={m.trend}
                isPositive={m.isPositive}
                isWarning={m.isWarning}
              />
            ))}
          </div>

          {/* Two Column Layout: Revenue Chart & Action Queue */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Revenue Chart */}
            <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Doanh thu 7 ngày gần nhất
                  </span>
                  <div className="text-[24px] font-extrabold text-slate-900 mt-1 tracking-tight">
                    {revenueSummary.total}
                  </div>
                </div>
                {revenueSummary.growth && (
                  <span className="text-[12px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                    {revenueSummary.growth}
                  </span>
                )}
              </div>

              {revenueSummary.chart.length === 0 ? (
                <div className="mt-6 pt-6 border-t border-slate-100">
                  <EmptyState
                    icon={BarChart3}
                    title="Chưa có dữ liệu doanh thu 7 ngày qua"
                    description="Doanh thu phát sinh từ các đơn hàng hoàn tất sẽ được tổng hợp tại biểu đồ này."
                    className="py-8"
                  />
                </div>
              ) : (
                <div className="mt-8 pt-4 border-t border-slate-100 flex items-end justify-between gap-3 h-[220px] px-2">
                  {revenueSummary.chart.map((bar) => {
                    const heightPercent = bar.rawValue
                      ? Math.max(8, Math.round((bar.rawValue / maxChartValue) * 100))
                      : bar.heightPercent || 12;

                    return (
                      <div
                        key={bar.day}
                        className="flex-1 flex flex-col items-center gap-2 group h-full justify-end"
                      >
                        <div className="text-[11px] font-semibold text-slate-500 group-hover:text-[#4F46E5] transition-colors">
                          {bar.amount}
                        </div>
                        <div
                          style={{ height: `${heightPercent}%` }}
                          className="w-full max-w-[52px] bg-indigo-100 group-hover:bg-[#4F46E5] rounded-t-md transition-all duration-200"
                        />
                        <div className="text-[12px] font-bold text-slate-600">{bar.day}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Action Queue */}
            <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-6 shadow-sm flex flex-col">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-3 block">
                Việc cần xử lý
              </span>

              <div className="divide-y divide-slate-100 flex-1 flex flex-col justify-between">
                {actionQueue.map((item) => (
                  <Link
                    key={item.id}
                    to={`${basePath}${item.path}`}
                    className="py-3.5 flex items-center justify-between hover:bg-slate-50 px-2 rounded-lg transition-colors group no-underline"
                  >
                    <span className="text-[13px] font-medium text-slate-700 group-hover:text-slate-900">
                      {item.label}
                    </span>
                    <span
                      className={`text-[12px] font-bold px-2.5 py-0.5 rounded-full ${
                        item.urgent
                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                          : 'bg-indigo-50 text-[#4F46E5] border border-indigo-100'
                      }`}
                    >
                      {item.count}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Bottom Section: Recent Orders Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="text-[13px] font-bold uppercase tracking-wider text-slate-800">
                Đơn hàng gần đây
              </span>
              <Link
                to={`${basePath}/orders`}
                className="text-[12px] font-semibold text-[#4F46E5] hover:underline inline-flex items-center gap-1 no-underline"
              >
                <span>Xem tất cả</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            {recentOrders.length === 0 ? (
              <EmptyState
                icon={ShoppingBag}
                title="Chưa có đơn hàng gần đây"
                description="Khi có khách đặt hàng từ gian hàng của bạn, đơn hàng mới nhất sẽ hiển thị tại đây."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                      <th className="py-3.5 px-6">Mã đơn</th>
                      <th className="py-3.5 px-6">Khách hàng</th>
                      <th className="py-3.5 px-6">Sản phẩm</th>
                      <th className="py-3.5 px-6">Tổng tiền</th>
                      <th className="py-3.5 px-6">Trạng thái</th>
                      <th className="py-3.5 px-6 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentOrders.map((order) => (
                      <tr key={order.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-4 px-6 font-bold text-slate-900">{order.id}</td>
                        <td className="py-4 px-6 font-medium text-slate-700">{order.customer}</td>
                        <td className="py-4 px-6 text-slate-800 max-w-[280px] truncate" title={order.product}>
                          {order.product}
                        </td>
                        <td className="py-4 px-6 font-extrabold text-slate-900">{order.amount}</td>
                        <td className="py-4 px-6">
                          <StatusBadge status={order.status} type={order.statusType} />
                        </td>
                        <td className="py-4 px-6 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="text-[12px] font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                          >
                            Xem chi tiết
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Order Detail Modal */}
      <OrderDetailModal
        key={selectedOrder?.id || 'none'}
        order={selectedOrder}
        isOpen={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
      />
    </div>
  );
}
