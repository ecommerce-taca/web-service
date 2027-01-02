import { lazy, Suspense } from 'react';
import { BrowserRouter, useInRouterContext, Routes, Route, useLocation } from 'react-router-dom';
import AdminLayout from '../layouts/AdminLayout';
import { ErrorBoundary, ToastProvider, NotFoundPage } from '@taca/ui-components';

// Route-level Lazy Loading (AUD-03)
const AdminDashboardPage = lazy(() => import('../features/dashboard/pages/AdminDashboardPage'));
const AdminKycPage = lazy(() => import('../features/kyc/pages/AdminKycPage'));
const AdminShopsPage = lazy(() => import('../features/shops/pages/AdminShopsPage'));
const AdminOrdersPage = lazy(() => import('../features/orders/pages/AdminOrdersPage'));
const AdminShipmentsPage = lazy(() => import('../features/shipments/pages/AdminShipmentsPage'));
const AdminReviewsPage = lazy(() => import('../features/reviews/pages/AdminReviewsPage'));
const AdminUsersRolesPage = lazy(() => import('../features/users/pages/AdminUsersRolesPage'));
const AdminAuditLogsPage = lazy(() => import('../features/audit/pages/AdminAuditLogsPage'));
const AdminFinancePage = lazy(() => import('../features/finance/pages/AdminFinancePage'));
const AdminFinanceDashboardPage = lazy(() =>
  import('../features/finance/pages/AdminFinanceDashboardPage')
);
const AdminFeesTaxesPage = lazy(() => import('../features/finance/pages/AdminFeesTaxesPage'));
const AdminProductsPage = lazy(() => import('../features/products/pages/AdminProductsPage'));
const AdminInventoryReconciliationPage = lazy(() =>
  import('../features/inventory/pages/AdminInventoryReconciliationPage')
);
const AdminForecastPage = lazy(() => import('../features/forecast/pages/AdminForecastPage'));
const AdminCategoriesPage = lazy(() => import('../features/categories/pages/AdminCategoriesPage'));
const AdminVouchersPage = lazy(() => import('../features/vouchers/pages/AdminVouchersPage'));
const AdminSearchIndexPage = lazy(() => import('../features/search/pages/AdminSearchIndexPage'));
const AdminRecommendationsPage = lazy(() =>
  import('../features/recommendations/pages/AdminRecommendationsPage')
);
const AdminNotificationDeliveriesPage = lazy(() =>
  import('../features/notifications/pages/AdminNotificationDeliveriesPage')
);

function PageLoadingFallback() {
  return (
    <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 p-8">
      <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin" />
      <span className="text-[13px] font-medium text-slate-500">Đang tải Admin Portal...</span>
    </div>
  );
}

function SafeAdminFallback() {
  const location = useLocation();
  const target = location.pathname.startsWith('/admin') ? '/admin/dashboard' : '/dashboard';
  return (
    <NotFoundPage
      title="Không tìm thấy trang Quản trị"
      description="Đường dẫn Admin Portal không tồn tại."
      homeLabel="Về Tổng quan Quản trị"
      homeHref={target}
    />
  );
}

function AppRoutes() {
  return (
    <Suspense fallback={<PageLoadingFallback />}>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route index element={<AdminDashboardPage />} />
          <Route path="dashboard" element={<AdminDashboardPage />} />
          <Route path="shops/kyc" element={<AdminKycPage />} />
          <Route path="shops" element={<AdminShopsPage />} />
          <Route path="products" element={<AdminProductsPage />} />
          <Route path="orders" element={<AdminOrdersPage />} />
          <Route path="shipments" element={<AdminShipmentsPage />} />
          <Route path="reviews" element={<AdminReviewsPage />} />
          <Route path="inventory" element={<AdminInventoryReconciliationPage />} />
          <Route path="forecast-models" element={<AdminForecastPage />} />
          <Route path="categories" element={<AdminCategoriesPage />} />
          <Route path="users/roles" element={<AdminUsersRolesPage />} />
          <Route path="audit-logs" element={<AdminAuditLogsPage />} />
          <Route path="finance/dashboard" element={<AdminFinanceDashboardPage />} />
          <Route path="finance" element={<AdminFinancePage />} />
          <Route path="fees" element={<AdminFeesTaxesPage />} />
          <Route path="vouchers" element={<AdminVouchersPage />} />
          <Route path="search-index" element={<AdminSearchIndexPage />} />
          <Route path="recommendations" element={<AdminRecommendationsPage />} />
          <Route path="notifications" element={<AdminNotificationDeliveriesPage />} />
          <Route path="*" element={<SafeAdminFallback />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export default function App() {
  const inRouter = useInRouterContext();

  return (
    <ToastProvider>
      <ErrorBoundary message="Đã xảy ra sự cố trong Cổng Quản Trị. Vui lòng thử lại hoặc tải lại trang.">
        {inRouter ? (
          <AppRoutes />
        ) : (
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        )}
      </ErrorBoundary>
    </ToastProvider>
  );
}
