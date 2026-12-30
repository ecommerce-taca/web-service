import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, useInRouterContext, useLocation, Routes, Route, Navigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Store } from 'lucide-react';
import BuyerLayout from '../layouts/BuyerLayout';
import { AuthProvider } from '../features/auth/contexts/AuthProvider';
import { CartProvider } from '../features/cart/contexts/CartProvider';
import { FavoritesProvider } from '../features/products/contexts/FavoritesProvider';
import { BuyerChatProvider } from '../features/chat/contexts/BuyerChatProvider';
import ScrollToTop from '../components/common/ScrollToTop';
import { ErrorBoundary, ToastProvider, NotFoundPage } from '@taca/ui-components';
import { resolveBuyerDocumentTitle } from './buyerDocumentTitle';

// Lazy-load global overlays so guest initial entry bundle stays lean (PERF-02)
const AuthModal = lazy(() => import('../features/auth/components/AuthModal'));
const BuyerFloatingChatWidget = lazy(() =>
  import('../features/chat/components/BuyerFloatingChatWidget')
);

// Route-level Lazy Loading (AUD-03)
const HomePage = lazy(() => import('../features/home/pages/HomePage'));
const SearchPage = lazy(() => import('../features/search/pages/SearchPage'));
const ProductDetailPage = lazy(() => import('../features/products/pages/ProductDetailPage'));
const CategoryLandingPage = lazy(() => import('../features/products/pages/CategoryLandingPage'));
const ShopPage = lazy(() => import('../features/shops/pages/ShopPage'));
const VerifyEmailPage = lazy(() => import('../features/auth/pages/VerifyEmailPage'));
const ResetPasswordPage = lazy(() => import('../features/auth/pages/ResetPasswordPage'));
const AccountLayout = lazy(() => import('../features/account/layouts/AccountLayout'));
const ProfilePage = lazy(() => import('../features/account/pages/ProfilePage'));
const OrdersPage = lazy(() => import('../features/account/pages/OrdersPage'));
const OrderDetailPage = lazy(() => import('../features/account/pages/OrderDetailPage'));
const ReviewsPage = lazy(() => import('../features/account/pages/ReviewsPage'));
const VouchersPage = lazy(() => import('../features/account/pages/VouchersPage'));
const WishlistPage = lazy(() => import('../features/account/pages/WishlistPage'));
const FollowingShopsPage = lazy(() => import('../features/account/pages/FollowingShopsPage'));
const SellerRegisterPage = lazy(() => import('../features/account/pages/SellerRegisterPage'));
const CartPage = lazy(() => import('../features/cart/pages/CartPage'));
const CheckoutPage = lazy(() => import('../features/checkout/pages/CheckoutPage'));
const VnpayReturnPage = lazy(() => import('../features/payment/pages/VnpayReturnPage'));

function PageLoadingFallback() {
  return (
    <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 p-8">
      <div className="w-8 h-8 border-3 border-taca-primary border-t-transparent rounded-full animate-spin" />
      <span className="text-[13px] font-medium text-slate-500">Đang tải trang...</span>
    </div>
  );
}

function SellerRedirectNotice() {
  const resolveHostBase = () => {
    const configuredShellUrl = import.meta.env?.VITE_SHELL_URL;
    if (configuredShellUrl) {
      return String(configuredShellUrl).replace(/\/+$/, '');
    }
    if (typeof window !== 'undefined' && window.location.port === '5174') {
      return `${window.location.protocol}//${window.location.hostname}:5173`;
    }
    return '';
  };

  const hostUrl = typeof window !== 'undefined'
    ? `${resolveHostBase()}${window.location.pathname}${window.location.search}`
    : '/seller';

  return (
    <div className="py-16 text-center max-w-lg mx-auto space-y-5">
      <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-[#4F46E5] border border-indigo-200 flex items-center justify-center mx-auto shadow-xs">
        <Store className="w-8 h-8 text-[#4F46E5]" />
      </div>
      <div>
        <h2 className="text-xl font-extrabold text-slate-900">
          Chuyển hướng sang Kênh Người Bán
        </h2>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed">
          Bạn đang truy cập trực tiếp từ cổng độc lập <strong>Buyer (Port 5174)</strong>. Toàn bộ Kênh Người Bán và quy trình Onboarding hoạt động trên cổng tổng hợp <strong>Shell (Port 5173)</strong>.
        </p>
      </div>
      <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
        <a
          href={hostUrl}
          className="w-full sm:w-auto px-6 py-3 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-xl font-bold text-sm shadow-sm transition-colors no-underline flex items-center justify-center gap-2"
        >
          <span>Mở tại Kênh Người Bán</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </a>
        <a
          href="/"
          className="w-full sm:w-auto px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-sm transition-colors no-underline inline-flex items-center justify-center gap-2"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại trang chủ</span>
        </a>
      </div>
    </div>
  );
}

function BuyerDocumentTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const nextTitle = resolveBuyerDocumentTitle(pathname);
    if (nextTitle && document.title !== nextTitle) {
      document.title = nextTitle;
    }
  }, [pathname]);
  return null;
}

function AppContent() {
  return (
    <>
      <BuyerDocumentTitle />
      <ScrollToTop />
      <Suspense fallback={null}>
        <AuthModal />
        <BuyerFloatingChatWidget />
      </Suspense>
      <Suspense fallback={<PageLoadingFallback />}>
        <Routes>
          <Route element={<BuyerLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/product/:id" element={<ProductDetailPage />} />
            <Route path="/products/:id" element={<ProductDetailPage />} />
            <Route path="/category/:categorySlug?" element={<CategoryLandingPage />} />
            <Route path="/category/:categorySlug/:subCategorySlug" element={<CategoryLandingPage />} />
            
            {/* Dynamic Shop ID Routing (AUD-02) */}
            <Route path="/shop/:id" element={<ShopPage />} />
            <Route path="/shops/:id" element={<ShopPage />} />

            <Route path="/verify" element={<VerifyEmailPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/payment/vnpay/return" element={<VnpayReturnPage />} />
            <Route path="/payment/result" element={<VnpayReturnPage />} />
            <Route path="/wishlist" element={<Navigate to="/account/wishlist" replace />} />
            
            <Route path="/account" element={<AccountLayout />}>
              <Route index element={<Navigate to="profile" replace />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route path="overview" element={<Navigate to="profile" replace />} />
              <Route path="orders" element={<OrdersPage />} />
              <Route path="orders/:id" element={<OrderDetailPage />} />
              <Route path="reviews" element={<ReviewsPage />} />
              <Route path="vouchers" element={<VouchersPage />} />
              <Route path="wishlist" element={<WishlistPage />} />
              <Route path="following" element={<FollowingShopsPage />} />
              <Route path="seller-register" element={<SellerRegisterPage />} />
            </Route>

            <Route path="/seller/*" element={<SellerRedirectNotice />} />
            <Route
              path="*"
              element={
                <NotFoundPage
                  title="Không tìm thấy trang"
                  description="Sản phẩm hoặc đường dẫn bạn tìm kiếm không tồn tại hoặc đã bị thay đổi."
                  homeLabel="Về trang chủ Taca"
                  homeHref="/"
                />
              }
            />
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}

function App() {
  const inRouter = useInRouterContext();

  return (
    <ToastProvider>
      <AuthProvider>
        <CartProvider>
          <FavoritesProvider>
            <BuyerChatProvider>
              <ErrorBoundary message="Không thể tải trang mua sắm. Vui lòng thử lại hoặc tải lại trang.">
                {inRouter ? (
                  <AppContent />
                ) : (
                  <BrowserRouter>
                    <AppContent />
                  </BrowserRouter>
                )}
              </ErrorBoundary>
            </BuyerChatProvider>
          </FavoritesProvider>
        </CartProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
