import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  RefreshCw,
  Store,
  Building2,
  Package,
  ShieldAlert,
  WalletCards,
  Database,
  Users,
  ShoppingBag,
  Truck,
  Star,
  AlertCircle,
  ArrowRight,
  Lock,
  WifiOff,
  ServerCrash,
  KeyRound,
} from 'lucide-react';
import { getKycQueue } from '../../../services/admin-kyc.api';
import { adminCatalogApi } from '../../../services/admin-catalog.api';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import { adminSearchApi } from '../../../services/admin-search.api';
import { adminOperationsApi } from '../../../services/admin-operations.api';
import { getAdminUser, canAccessAdminPath } from '../../../services/admin-auth.api';
import { getSafeErrorMessage } from '../../../../../../shared/utils/error-normalizer';

const formatCurrency = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${value.toLocaleString('vi-VN')} ₫`;
};

const formatCount = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toLocaleString('vi-VN');
};

const STATUS_META = {
  OK: { label: 'Đang hoạt động', className: 'bg-emerald-100 text-emerald-800' },
  FORBIDDEN: { label: 'Thiếu quyền (403)', className: 'bg-amber-100 text-amber-800' },
  UNAUTHORIZED: { label: 'Cần xác thực (401)', className: 'bg-amber-100 text-amber-800' },
  NOT_DEPLOYED: { label: 'Chưa truy cập được (404)', className: 'bg-orange-100 text-orange-800' },
  MISSING_TOTAL: { label: 'Thiếu dữ liệu tổng', className: 'bg-slate-200 text-slate-700' },
  SERVER_ERROR: { label: 'Lỗi dịch vụ (5xx)', className: 'bg-rose-100 text-rose-800' },
  NETWORK_ERROR: { label: 'Không kết nối được', className: 'bg-rose-100 text-rose-800' },
};

const initialWidget = () => ({ loading: true, data: null, error: null });

const extractError = (reason) => {
  const status = reason?.response?.status;
  if (status === 401) {
    return {
      status,
      kind: 'UNAUTHORIZED',
      title: 'Cần đăng nhập lại',
      message: 'Phiên xác thực hết hạn hoặc thiếu token hợp lệ.',
    };
  }
  if (status === 403) {
    return {
      status,
      kind: 'FORBIDDEN',
      title: 'Không đủ quyền truy cập',
      message: 'Tài khoản hiện tại không có quyền xem mục này.',
    };
  }
  if (status === 404) {
    return {
      status,
      kind: 'NOT_DEPLOYED',
      title: 'Không tìm thấy dữ liệu',
      message: 'Nguồn dữ liệu hiện chưa khả dụng.',
    };
  }
  if (typeof status === 'number' && status >= 500) {
    return {
      status,
      kind: 'SERVER_ERROR',
      title: `Lỗi máy chủ (${status})`,
      message: getSafeErrorMessage(reason, 'Dịch vụ tạm thời gặp sự cố.'),
    };
  }
  if (!reason?.response) {
    return {
      status: 0,
      kind: 'NETWORK_ERROR',
      title: 'Lỗi kết nối mạng',
      message: getSafeErrorMessage(reason, 'Không thể kết nối tới hệ thống. Vui lòng thử lại.'),
    };
  }
  return {
    status,
    kind: 'SERVER_ERROR',
    title: 'Không tải được dữ liệu',
    message: getSafeErrorMessage(reason, 'Lỗi kết nối dịch vụ.'),
  };
};

const extractTotalFromResponse = (res) => {
  const total = res?.meta?.total ?? res?.data?.meta?.total;
  if (typeof total === 'number' && Number.isFinite(total)) {
    return { loading: false, data: total, error: null };
  }
  return {
    loading: false,
    data: null,
    error: {
      status: 200,
      kind: 'MISSING_TOTAL',
      title: 'Thiếu trường tổng',
      message: 'Dữ liệu trả về chưa có tổng số lượng để thống kê.',
    },
  };
};

function ErrorIcon({ kind }) {
  if (kind === 'FORBIDDEN') return <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />;
  if (kind === 'UNAUTHORIZED') return <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />;
  if (kind === 'NETWORK_ERROR') return <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />;
  if (kind === 'SERVER_ERROR') return <ServerCrash className="w-4 h-4 shrink-0" aria-hidden="true" />;
  return <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />;
}

function MetricCard({ title, value, subtitle, icon: Icon, state, linkTo, linkLabel, accent = 'blue', showStatusBadge = false }) {
  const accentMap = {
    blue: 'bg-blue-50 text-[#0A68FF] border-blue-100',
    amber: 'bg-amber-50 text-amber-600 border-amber-100',
    rose: 'bg-rose-50 text-rose-600 border-rose-100',
    emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    slate: 'bg-slate-100 text-slate-500 border-slate-200',
  };

  const { loading, error } = state;
  const badge = loading ? null : error ? STATUS_META[error.kind] || STATUS_META.SERVER_ERROR : STATUS_META.OK;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 flex flex-col justify-between gap-3 min-h-[154px]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-[12px] font-semibold text-slate-500">{title}</p>
            {showStatusBadge && badge && (
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${badge.className}`}>
                {badge.label}
              </span>
            )}
          </div>
          {loading ? (
            <div className="h-8 w-24 bg-slate-100 rounded-lg animate-pulse mt-2" />
          ) : error ? (
            <div className="flex items-center gap-1.5 mt-2 text-rose-600">
              <ErrorIcon kind={error.kind} />
              <span className="text-[12px] font-semibold">{error.title}</span>
            </div>
          ) : (
            <p className="text-[26px] font-black text-slate-900 tracking-tight mt-1 tabular-nums">
              {value}
            </p>
          )}
        </div>
        <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${accentMap[accent] || accentMap.blue}`}>
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
        <span className="text-[11px] text-slate-500 truncate" title={error ? error.message : subtitle}>
          {error ? error.message : subtitle}
        </span>
        {linkTo && (
          <Link
            to={linkTo}
            className="text-[11px] font-bold text-[#0A68FF] hover:text-blue-700 inline-flex items-center gap-1 shrink-0 no-underline"
          >
            {linkLabel || 'Xem'}
            <ArrowRight className="w-3 h-3" aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  );
}

const forbiddenState = (message) => ({
  loading: false,
  data: null,
  error: { status: 403, kind: 'FORBIDDEN', title: 'Không đủ quyền truy cập', message },
});

export default function AdminDashboardPage() {
  const location = useLocation();
  const basePath = location.pathname.startsWith('/admin') ? '/admin' : '';
  const currentUser = useMemo(() => getAdminUser(), []);

  const canKyc = canAccessAdminPath(currentUser, '/shops/kyc');
  const canCatalog = canAccessAdminPath(currentUser, '/products');
  const canFinance = canAccessAdminPath(currentUser, '/finance');
  const canSearch = canAccessAdminPath(currentUser, '/search-index');
  const canUsers = canAccessAdminPath(currentUser, '/users/roles');
  const canShops = canAccessAdminPath(currentUser, '/shops');
  const canOrders = canAccessAdminPath(currentUser, '/orders');
  const canReviews = canAccessAdminPath(currentUser, '/reviews');
  const canShipments = canAccessAdminPath(currentUser, '/shipments');

  // Core Admin APIs (Phase 1/2)
  const [kycPending, setKycPending] = useState(() => (canKyc ? initialWidget() : forbiddenState('Không có quyền xem KYC.')));
  const [productsTotal, setProductsTotal] = useState(() => (canCatalog ? initialWidget() : forbiddenState('Không có quyền xem Sản phẩm.')));
  const [productsBlocked, setProductsBlocked] = useState(() => (canCatalog ? initialWidget() : forbiddenState('Không có quyền xem Sản phẩm.')));
  const [financeSummary, setFinanceSummary] = useState(() => (canFinance ? initialWidget() : forbiddenState('Không có quyền xem Tài chính.')));
  const [searchStatus, setSearchStatus] = useState(() => (canSearch ? initialWidget() : forbiddenState('Không có quyền xem Search Index.')));

  // Phase 3B Admin APIs (Users, Shops, Orders, Reviews, Shipments)
  const [usersTotal, setUsersTotal] = useState(() => (canUsers ? initialWidget() : forbiddenState('Không có quyền xem Người dùng.')));
  const [shopsTotal, setShopsTotal] = useState(() => (canShops ? initialWidget() : forbiddenState('Không có quyền xem Cửa hàng.')));
  const [ordersTotal, setOrdersTotal] = useState(() => (canOrders ? initialWidget() : forbiddenState('Không có quyền xem Đơn hàng.')));
  const [reviewsTotal, setReviewsTotal] = useState(() => (canReviews ? initialWidget() : forbiddenState('Không có quyền xem Đánh giá.')));
  const [shipmentsTotal, setShipmentsTotal] = useState(() => (canShipments ? initialWidget() : forbiddenState('Không có quyền xem Vận đơn.')));

  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const loadDashboard = useCallback(() => {
    setRefreshing(true);
    setKycPending(canKyc ? initialWidget() : forbiddenState('Không có quyền xem KYC.'));
    setProductsTotal(canCatalog ? initialWidget() : forbiddenState('Không có quyền xem Sản phẩm.'));
    setProductsBlocked(canCatalog ? initialWidget() : forbiddenState('Không có quyền xem Sản phẩm.'));
    setFinanceSummary(canFinance ? initialWidget() : forbiddenState('Không có quyền xem Tài chính.'));
    setSearchStatus(canSearch ? initialWidget() : forbiddenState('Không có quyền xem Search Index.'));

    setUsersTotal(canUsers ? initialWidget() : forbiddenState('Không có quyền xem Người dùng.'));
    setShopsTotal(canShops ? initialWidget() : forbiddenState('Không có quyền xem Cửa hàng.'));
    setOrdersTotal(canOrders ? initialWidget() : forbiddenState('Không có quyền xem Đơn hàng.'));
    setReviewsTotal(canReviews ? initialWidget() : forbiddenState('Không có quyền xem Đánh giá.'));
    setShipmentsTotal(canShipments ? initialWidget() : forbiddenState('Không có quyền xem Vận đơn.'));
    setReloadTick((t) => t + 1);
  }, [canKyc, canCatalog, canFinance, canSearch, canUsers, canShops, canOrders, canReviews, canShipments]);

  useEffect(() => {
    let active = true;
    const tasks = [];

    if (canKyc) {
      tasks.push(
        getKycQueue({ status: 'PENDING', page: 1, size: 1 })
          .then((res) => { if (active) setKycPending(extractTotalFromResponse(res)); })
          .catch((err) => { if (active) setKycPending({ loading: false, data: null, error: extractError(err) }); })
      );
    }

    if (canCatalog) {
      tasks.push(
        adminCatalogApi
          .getAdminProducts({ page: 1, size: 1 })
          .then((res) => { if (active) setProductsTotal(extractTotalFromResponse(res)); })
          .catch((err) => { if (active) setProductsTotal({ loading: false, data: null, error: extractError(err) }); })
      );

      tasks.push(
        adminCatalogApi
          .getAdminProducts({ status: 'BLOCKED', page: 1, size: 1 })
          .then((res) => { if (active) setProductsBlocked(extractTotalFromResponse(res)); })
          .catch((err) => { if (active) setProductsBlocked({ loading: false, data: null, error: extractError(err) }); })
      );
    }

    if (canFinance) {
      tasks.push(
        adminFinanceApi
          .getFinanceSummary()
          .then((res) => {
            if (!active) return;
            const payload = res?.data ?? res;
            setFinanceSummary({
              loading: false,
              data: payload && typeof payload === 'object' ? payload : null,
              error: null,
            });
          })
          .catch((err) => { if (active) setFinanceSummary({ loading: false, data: null, error: extractError(err) }); })
      );
    }

    if (canSearch) {
      tasks.push(
        adminSearchApi
          .getSearchStatus()
          .then((res) => {
            if (!active) return;
            const payload = res?.data ?? res;
            setSearchStatus({
              loading: false,
              data: payload && typeof payload === 'object' ? payload : null,
              error: null,
            });
          })
          .catch((err) => { if (active) setSearchStatus({ loading: false, data: null, error: extractError(err) }); })
      );
    }

    // Phase 3B Admin APIs — fetch page=1, size=1 and read meta.total
    if (canUsers) {
      tasks.push(
        adminOperationsApi
          .getAdminUsers({ page: 1, size: 1 })
          .then((res) => { if (active) setUsersTotal(extractTotalFromResponse(res)); })
          .catch((err) => { if (active) setUsersTotal({ loading: false, data: null, error: extractError(err) }); })
      );
    }

    if (canShops) {
      tasks.push(
        adminOperationsApi
          .getAdminShops({ page: 1, size: 1 })
          .then((res) => { if (active) setShopsTotal(extractTotalFromResponse(res)); })
          .catch((err) => { if (active) setShopsTotal({ loading: false, data: null, error: extractError(err) }); })
      );
    }

    if (canOrders) {
      tasks.push(
        adminOperationsApi
          .getAdminOrders({ page: 1, size: 1 })
          .then((res) => { if (active) setOrdersTotal(extractTotalFromResponse(res)); })
          .catch((err) => { if (active) setOrdersTotal({ loading: false, data: null, error: extractError(err) }); })
      );
    }

    if (canReviews) {
      tasks.push(
        adminOperationsApi
          .getAdminReviews({ page: 1, size: 1 })
          .then((res) => { if (active) setReviewsTotal(extractTotalFromResponse(res)); })
          .catch((err) => { if (active) setReviewsTotal({ loading: false, data: null, error: extractError(err) }); })
      );
    }

    if (canShipments) {
      tasks.push(
        adminOperationsApi
          .getAdminShipments({ page: 1, size: 1 })
          .then((res) => { if (active) setShipmentsTotal(extractTotalFromResponse(res)); })
          .catch((err) => { if (active) setShipmentsTotal({ loading: false, data: null, error: extractError(err) }); })
      );
    }

    Promise.allSettled(tasks).then(() => {
      if (active) {
        setLastUpdated(new Date());
        setRefreshing(false);
      }
    });

    return () => {
      active = false;
    };
  }, [canKyc, canCatalog, canFinance, canSearch, canUsers, canShops, canOrders, canReviews, canShipments, reloadTick]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-black text-slate-900 tracking-tight">
            Tổng quan Quản trị
          </h1>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Tổng hợp chỉ số vận hành, kiểm duyệt, tài chính và tình trạng đồng bộ tìm kiếm toàn sàn.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {lastUpdated && (
            <span className="text-[11px] text-slate-400">
              Cập nhật lúc {lastUpdated.toLocaleTimeString('vi-VN')}
            </span>
          )}
          <button
            type="button"
            onClick={loadDashboard}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-[12px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Làm mới
          </button>
        </div>
      </div>

      {/* Core Live KPIs */}
      <section aria-label="Chỉ số hệ thống cốt lõi" className="space-y-3">
        <h2 className="text-[13px] font-bold uppercase tracking-wider text-slate-500">
          Chỉ số cốt lõi
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <MetricCard
            title="Hồ sơ KYC chờ duyệt"
            value={formatCount(kycPending.data)}
            subtitle="Hồ sơ người bán đang chờ thẩm định"
            icon={Store}
            state={kycPending}
            linkTo={`${basePath}/shops/kyc`}
            linkLabel="Duyệt KYC"
            accent="amber"
          />
          <MetricCard
            title="Tổng sản phẩm trên sàn"
            value={formatCount(productsTotal.data)}
            subtitle="Tổng số sản phẩm đang quản lý"
            icon={Package}
            state={productsTotal}
            linkTo={`${basePath}/products`}
            linkLabel="Kiểm duyệt SP"
            accent="blue"
          />
          <MetricCard
            title="Sản phẩm đang bị khóa"
            value={formatCount(productsBlocked.data)}
            subtitle="Sản phẩm đang tạm khóa kiểm duyệt"
            icon={ShieldAlert}
            state={productsBlocked}
            linkTo={`${basePath}/products`}
            linkLabel="Xem SP khóa"
            accent="rose"
          />
          <MetricCard
            title="GMV toàn sàn (tích lũy)"
            value={formatCurrency(financeSummary.data?.gross_amount ?? financeSummary.data?.gmv)}
            subtitle="Tổng giá trị giao dịch tích lũy"
            icon={WalletCards}
            state={financeSummary}
            linkTo={canFinance ? `${basePath}/finance` : undefined}
            linkLabel="Tài chính"
            accent="emerald"
          />
        </div>

        {/* Operational Metrics */}
        <div className="pt-2 space-y-3">
          <h2 className="text-[13px] font-bold uppercase tracking-wider text-slate-500">
            Chỉ số vận hành
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            <MetricCard
              title="Tổng người dùng"
              value={formatCount(usersTotal.data)}
              subtitle="Tài khoản người dùng toàn sàn"
              icon={Users}
              state={usersTotal}
              linkTo={`${basePath}/users/roles`}
              linkLabel="Quản lý"
              accent="blue"
              showStatusBadge
            />
            <MetricCard
              title="Tổng cửa hàng"
              value={formatCount(shopsTotal.data)}
              subtitle="Gian hàng đã đăng ký trên sàn"
              icon={Building2}
              state={shopsTotal}
              linkTo={`${basePath}/shops`}
              linkLabel="Xem shop"
              accent="emerald"
              showStatusBadge
            />
            <MetricCard
              title="Tổng đơn hàng"
              value={formatCount(ordersTotal.data)}
              subtitle="Đơn hàng ghi nhận toàn sàn"
              icon={ShoppingBag}
              state={ordersTotal}
              linkTo={`${basePath}/orders`}
              linkLabel="Xem đơn"
              accent="amber"
              showStatusBadge
            />
            <MetricCard
              title="Tổng đánh giá"
              value={formatCount(reviewsTotal.data)}
              subtitle="Đánh giá sản phẩm từ người mua"
              icon={Star}
              state={reviewsTotal}
              linkTo={`${basePath}/reviews`}
              linkLabel="Xem đánh giá"
              accent="blue"
              showStatusBadge
            />
            <MetricCard
              title="Tổng vận đơn"
              value={formatCount(shipmentsTotal.data)}
              subtitle="Vận đơn đã khởi tạo toàn sàn"
              icon={Truck}
              state={shipmentsTotal}
              linkTo={`${basePath}/shipments`}
              linkLabel="Xem vận đơn"
              accent="slate"
              showStatusBadge
            />
          </div>
        </div>

        {/* Finance Breakdown & Search Index */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <WalletCards className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                <h3 className="text-[14px] font-bold text-slate-900">Chi tiết tài chính tích lũy</h3>
              </div>
              <div className="flex items-center gap-3">
                {canFinance && (
                  <Link
                    to={`${basePath}/finance/dashboard`}
                    className="text-[11px] font-bold text-slate-700 hover:text-[#0A68FF] no-underline"
                  >
                    Dashboard Tài chính
                  </Link>
                )}
                {canFinance && (
                  <Link
                    to={`${basePath}/finance`}
                    className="text-[11px] font-bold text-[#0A68FF] hover:text-blue-700 no-underline"
                  >
                    Mở Tài chính →
                  </Link>
                )}
              </div>
            </div>
            {financeSummary.loading ? (
              <div className="grid grid-cols-2 gap-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-14 bg-slate-100 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : financeSummary.error ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[12px] text-amber-800 flex items-center gap-2">
                <ErrorIcon kind={financeSummary.error.kind} />
                <span>{financeSummary.error.message}</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500">Doanh thu hoa hồng</div>
                  <div className="text-[15px] font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatCurrency(financeSummary.data?.commission_amount ?? financeSummary.data?.commission_income)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500">Thuế thu hộ</div>
                  <div className="text-[15px] font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatCurrency(financeSummary.data?.tax_amount ?? financeSummary.data?.tax_collected)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500">Đã hoàn tiền</div>
                  <div className="text-[15px] font-bold text-rose-600 tabular-nums mt-0.5">
                    {formatCurrency(financeSummary.data?.refunded_amount ?? financeSummary.data?.refunded)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500">Khối lượng chi trả</div>
                  <div className="text-[15px] font-bold text-emerald-700 tabular-nums mt-0.5">
                    {formatCurrency(financeSummary.data?.completed_payout_amount ?? financeSummary.data?.payout_volume)}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#0A68FF]" aria-hidden="true" />
                <h3 className="text-[14px] font-bold text-slate-900">Trạng thái chỉ mục tìm kiếm</h3>
              </div>
              <Link
                to={`${basePath}/search-index`}
                className="text-[11px] font-bold text-[#0A68FF] hover:text-blue-700 no-underline"
              >
                Đồng bộ tìm kiếm →
              </Link>
            </div>
            {searchStatus.loading ? (
              <div className="grid grid-cols-2 gap-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-14 bg-slate-100 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : searchStatus.error ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[12px] text-amber-800 flex items-center gap-2">
                <ErrorIcon kind={searchStatus.error.kind} />
                <span>{searchStatus.error.message}</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500">Số document</div>
                  <div className="text-[15px] font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatCount(searchStatus.data?.document_count)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500">Trạng thái đồng bộ</div>
                  <div className="text-[15px] font-bold text-slate-900 mt-0.5">
                    {({
                      IDLE: 'Sẵn sàng',
                      REQUESTED: 'Đang chờ',
                      RUNNING: 'Đang đồng bộ',
                      VALIDATING: 'Đang kiểm tra',
                      SWAPPED: 'Đã hoàn tất',
                      FAILED: 'Gặp lỗi',
                      CANCELLED: 'Đã hủy',
                    }[searchStatus.data?.reindex_state] ||
                      searchStatus.data?.reindex_state ||
                      '—')}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500">Consumer Lag</div>
                  <div className="text-[15px] font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatCount(
                      searchStatus.data?.consumer_lag && typeof searchStatus.data.consumer_lag === 'object'
                        ? Object.values(searchStatus.data.consumer_lag).reduce(
                            (sum, val) => sum + (Number.isFinite(Number(val)) ? Number(val) : 0),
                            0
                          )
                        : searchStatus.data?.consumer_lag
                    )}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500">Bản ghi DLQ</div>
                  <div
                    className={`text-[15px] font-bold tabular-nums mt-0.5 ${
                      (searchStatus.data?.dlq_count || 0) > 0 ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    {formatCount(searchStatus.data?.dlq_count)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
