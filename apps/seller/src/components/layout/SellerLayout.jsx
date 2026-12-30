import { useState, useEffect, useCallback } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { getSafeErrorMessage, isCancellation } from '../../../../../shared/utils/error-normalizer';
import {
  Check,
  Clock,
  Lock,
  RefreshCw,
  AlertTriangle,
  XCircle,
  FileEdit,
  Store,
  ExternalLink,
  ArrowLeft,
  ArrowRight,
} from 'lucide-react';
import { BrandLogo, Button } from '@taca/ui-components';
import SellerHeader from './SellerHeader';
import SellerNav from './SellerNav';
import SellerPolicyModal from '../common/SellerPolicyModal';
import { getShopProfile } from '../../services/seller-shop.api';
import { getSellerUser, isAuthenticated } from '../../services/seller-auth.api';
import { sellerRealtimeService } from '../../services/seller-realtime.service';

const resolveSellerAuthStatus = () => {
  if (!isAuthenticated()) return 'unauthenticated';
  const user = getSellerUser();
  const roles = Array.isArray(user?.roles) ? user.roles : [];
  const hasAllowedRole =
    roles.length === 0 ||
    roles.some((r) => ['SELLER', 'SELLER_STAFF', 'BUYER', 'SUPER_ADMIN'].includes(r));
  return hasAllowedRole ? 'ok' : 'forbidden';
};

export default function SellerLayout() {
  const location = useLocation();
  const isShell = location.pathname.startsWith('/seller');
  const buyerOrigin =
    !isShell && typeof window !== 'undefined' && window.location.port === '5175'
      ? import.meta.env.VITE_BUYER_URL || `http://${window.location.hostname}:5173`
      : '';
  const buyerHomeUrl = buyerOrigin ? `${buyerOrigin}/` : '/';
  const buyerRegisterUrl = buyerOrigin
    ? `${buyerOrigin}/account/seller-register`
    : '/account/seller-register';

  const [shop, setShop] = useState(null);
  const [authStatus, setAuthStatus] = useState(() => resolveSellerAuthStatus());
  const [loading, setLoading] = useState(() => resolveSellerAuthStatus() === 'ok');
  const [shopError, setShopError] = useState(null);
  const [isPolicyModalOpen, setIsPolicyModalOpen] = useState(false);

  const checkSellerSession = useCallback(() => {
    const nextStatus = resolveSellerAuthStatus();
    setAuthStatus(nextStatus);
    if (nextStatus !== 'ok') {
      setLoading(false);
      return false;
    }
    return true;
  }, []);

  const fetchShopData = useCallback(async () => {
    if (!checkSellerSession()) return;
    setLoading(true);
    setShopError(null);
    try {
      const data = await getShopProfile();
      setShop(data);
    } catch (err) {
      if (isCancellation(err)) return;
      const status = err?.response?.status || err?.status;
      if (status === 401) {
        setAuthStatus('unauthenticated');
      } else if (status === 403) {
        setAuthStatus('forbidden');
      } else if (status === 404) {
        setShop(null);
      } else {
        setShopError(getSafeErrorMessage(err, 'Không thể tải thông tin gian hàng. Vui lòng thử lại.'));
      }
    } finally {
      setLoading(false);
    }
  }, [checkSellerSession]);

  useEffect(() => {
    let ignore = false;

    if (resolveSellerAuthStatus() === 'ok') {
      getShopProfile()
        .then((data) => {
          if (!ignore) {
            setShop(data);
            setShopError(null);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (!ignore) {
            if (isCancellation(err)) return;
            const status = err?.response?.status || err?.status;
            if (status === 401) {
              setAuthStatus('unauthenticated');
            } else if (status === 403) {
              setAuthStatus('forbidden');
            } else if (status === 404) {
              setShop(null);
            } else {
              setShopError(getSafeErrorMessage(err, 'Không thể tải thông tin gian hàng. Vui lòng thử lại.'));
            }
            setLoading(false);
          }
        });
    }

    const handleKycUpdated = () => {
      if (!checkSellerSession()) return;
      getShopProfile()
        .then((data) => {
          if (!ignore) {
            setShop(data);
            setShopError(null);
          }
        })
        .catch(() => {});
    };

    const handleAuthLogout = () => {
      if (!ignore) {
        setShop(null);
        setAuthStatus('unauthenticated');
      }
    };

    const handleStorage = (evt) => {
      const key = evt?.key;
      if (
        !key ||
        key === 'taca_access_token' ||
        key === 'taca_user' ||
        key.startsWith('taca_seller_')
      ) {
        handleKycUpdated();
      }
    };

    window.addEventListener('taca:kyc_updated', handleKycUpdated);
    window.addEventListener('auth:login', handleKycUpdated);
    window.addEventListener('auth:logout', handleAuthLogout);
    window.addEventListener('storage', handleStorage);

    return () => {
      ignore = true;
      window.removeEventListener('taca:kyc_updated', handleKycUpdated);
      window.removeEventListener('auth:login', handleKycUpdated);
      window.removeEventListener('auth:logout', handleAuthLogout);
      window.removeEventListener('storage', handleStorage);
    };
  }, [checkSellerSession]);

  const kycStatus = shop?.kyc_status || 'NOT_REGISTERED';
  const isApproved = kycStatus === 'APPROVED';
  const isOnboarding = location.pathname.endsWith('/onboarding') || location.pathname.includes('/onboarding');

  // Tự động đồng bộ realtime khi người bán đang đứng ở màn hình chờ Admin duyệt (PENDING)
  useEffect(() => {
    if (kycStatus !== 'PENDING') return undefined;
    return sellerRealtimeService.subscribe(() => {});
  }, [kycStatus]);

  // Loading skeleton
  if (loading) {
    return (
      <div className="seller-page-shell flex items-center justify-center px-4">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-[#4F46E5] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-body text-taca-text-muted font-medium">Đang tải thông tin gian hàng...</p>
        </div>
      </div>
    );
  }

  // Auth / Role Guard trước khi hiển thị Kênh Người Bán
  if (authStatus === 'unauthenticated' || authStatus === 'forbidden') {
    const isForbidden = authStatus === 'forbidden';
    return (
      <div className="seller-page-shell flex flex-col">
        <SellerHeader shop={null} />
        <main className="flex-1 w-full max-w-[560px] mx-auto px-4 py-12 flex flex-col justify-center">
          <div className="bg-white rounded-panel border border-taca-border shadow-brand p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center mx-auto text-[#4F46E5]">
              <Lock className="w-7 h-7" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">
              {isForbidden ? 'Tài khoản chưa có quyền Kênh Người Bán' : 'Vui lòng đăng nhập để tiếp tục'}
            </h1>
            <p className="text-[13px] text-slate-600">
              {isForbidden
                ? 'Tài khoản hiện tại không có quyền truy cập Kênh Người Bán. Vui lòng đăng ký mở gian hàng hoặc đổi tài khoản.'
                : 'Phiên đăng nhập chưa có hoặc đã hết hạn. Hãy đăng nhập trên Kênh Người Mua để truy cập gian hàng của bạn.'}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <a
                href={isForbidden ? buyerRegisterUrl : buyerHomeUrl}
                className="px-4 py-2 rounded-lg bg-[#4F46E5] hover:bg-indigo-700 text-white text-[12px] font-bold no-underline inline-flex items-center gap-1.5"
              >
                <span>{isForbidden ? 'Đăng ký bán hàng' : 'Về trang đăng nhập'}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Error loading shop profile (do not treat network/auth error as NOT_REGISTERED)
  if (shopError && !shop) {
    return (
      <div className="seller-page-shell flex flex-col">
        <SellerHeader shop={null} />
        <main className="flex-1 w-full max-w-[560px] mx-auto px-4 py-12 flex flex-col justify-center">
          <div className="bg-white rounded-panel border border-taca-border shadow-brand p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-600">
              <AlertTriangle className="w-7 h-7" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">Không thể kết nối Kênh Người Bán</h1>
            <p className="text-[13px] text-slate-600">{shopError}</p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button variant="primary" size="sm" onClick={fetchShopData}>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Thử lại
              </Button>
              <a
                href={buyerHomeUrl}
                className="px-4 py-2 rounded-lg border border-slate-200 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 no-underline inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Về Kênh Người Mua</span>
              </a>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Cho phép người bán có shop DRAFT, NEEDS_INFO, REJECTED hoặc EXPIRED vào trang Onboarding để hoàn thiện/nộp lại
  const canAccessOnboarding = ['DRAFT', 'NEEDS_INFO', 'REJECTED', 'EXPIRED'].includes(kycStatus) && isOnboarding;
  if (canAccessOnboarding) {
    return (
      <div className="seller-page-shell flex flex-col">
        <header className="bg-white border-b border-taca-border min-h-[64px] sm:h-[68px] px-3 sm:px-6 lg:px-12 flex items-center justify-between sticky top-0 z-50">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <BrandLogo
              alt="TACA"
              width={204}
              height={46}
              className="h-[30px] sm:h-[34px] w-auto object-contain"
            />
            <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded-pill bg-indigo-50 text-indigo-700 border border-indigo-200">
              Hồ sơ gian hàng
            </span>
          </div>
          <a
            href={buyerHomeUrl}
            className="text-[13px] font-semibold text-slate-600 hover:text-[#4F46E5] flex items-center gap-1.5 transition-colors no-underline"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Kênh người mua</span>
          </a>
        </header>
        <main className="flex-1 max-w-[1200px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8">
          <Outlet />
        </main>
        <footer className="seller-footer">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4">
            <p>© 2026 Taca Ecommerce System. Kênh Người Bán & Quản lý vận hành.</p>
            <div className="flex items-center justify-center flex-wrap gap-x-4 gap-y-2 sm:gap-x-6">
              <button
                type="button"
                onClick={() => setIsPolicyModalOpen(true)}
                className="hover:text-slate-700 cursor-pointer text-[12px] text-slate-500 hover:underline"
              >
                Chính sách người bán
              </button>
              <button
                type="button"
                onClick={() => setIsPolicyModalOpen(true)}
                className="hover:text-slate-700 cursor-pointer text-[12px] text-slate-500 hover:underline"
              >
                Quy chế hoạt động
              </button>
              <a href="tel:19006688" className="text-slate-500 hover:text-slate-700 hover:underline no-underline">Hỗ trợ: 1900 6688</a>
            </div>
          </div>
        </footer>
        <SellerPolicyModal
          isOpen={isPolicyModalOpen}
          onClose={() => setIsPolicyModalOpen(false)}
        />
      </div>
    );
  }

  // Approval Gate: Nếu chưa được Admin phê duyệt, chặn vào Kênh Người Bán
  if (!isApproved) {
    return (
      <div className="seller-page-shell flex flex-col">
        {/* Minimal Gate Header */}
        <header className="bg-white border-b border-taca-border min-h-[64px] sm:h-[68px] px-3 sm:px-6 lg:px-12 flex items-center justify-between">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <BrandLogo
              alt="TACA"
              width={204}
              height={46}
              className="h-[30px] sm:h-[34px] w-auto object-contain"
            />
            <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded-pill bg-amber-50 text-amber-700 border border-amber-200">
              Xét duyệt gian hàng
            </span>
          </div>

          <a
            href={buyerHomeUrl}
            className="text-[13px] font-semibold text-slate-600 hover:text-[#4F46E5] flex items-center gap-1.5 transition-colors no-underline"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Kênh người mua</span>
          </a>
        </header>

        {/* Main Gate Body */}
        <main className="flex-1 w-full max-w-[800px] mx-auto px-3 sm:px-4 py-6 sm:py-12 flex flex-col justify-center">
          <div className="bg-white rounded-panel border border-taca-border shadow-brand p-4 sm:p-8 lg:p-10 text-center">
            {kycStatus === 'PENDING' ? (
              <>
                <div className="w-16 h-16 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-center mx-auto mb-5 text-amber-600">
                  <Clock className="w-8 h-8 text-amber-600" aria-hidden="true" />
                </div>
                <div className="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold uppercase tracking-wider mb-3">
                  Đang chờ xét duyệt
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-3 tracking-tight">
                  Hồ sơ gian hàng đang được xét duyệt
                </h1>
                <p className="text-slate-600 text-sm max-w-lg mx-auto leading-relaxed mb-8">
                  Yêu cầu đăng ký người bán của bạn đã được gửi thành công tới Ban Quản Trị sàn Taca. 
                  Theo quy định hệ thống, <strong>chỉ sau khi Admin phê duyệt tài khoản</strong>, bạn mới có thể truy cập và sử dụng các tính năng của Kênh Người Bán.
                </p>

                {/* Shop summary card */}
                {shop && (
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-5 max-w-md mx-auto text-left mb-8 space-y-2.5 text-xs">
                    <div className="flex justify-between items-center py-1 border-b border-slate-200">
                      <span className="text-slate-500 font-medium">Tên gian hàng:</span>
                      <span className="font-bold text-slate-800">{shop.name || 'Gian hàng mới'}</span>
                    </div>
                    {shop.business_name && (
                      <div className="flex justify-between items-center py-1 border-b border-slate-200">
                        <span className="text-slate-500 font-medium">Tên doanh nghiệp / Hộ KD:</span>
                        <span className="font-semibold text-slate-800">{shop.business_name}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center py-1 border-b border-slate-200">
                      <span className="text-slate-500 font-medium">Mã số thuế:</span>
                      <span className="font-mono font-semibold text-slate-800">{shop.tax_code_masked || shop.tax_code || '---'}</span>
                    </div>
                    <div className="flex justify-between items-center py-1">
                      <span className="text-slate-500 font-medium">Trạng thái phê duyệt:</span>
                      <span className="font-bold text-amber-600 flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                        Đang chờ xét duyệt
                      </span>
                    </div>
                  </div>
                )}

                {/* Flow Stepper */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-lg mx-auto mb-8 text-left">
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                    <span className="font-bold block">1. Đăng ký tại Buyer</span>
                    <span className="text-[11px] text-emerald-700 flex items-center gap-1">
                      <Check className="w-3 h-3 inline" aria-hidden="true" />
                      <span>Đã nộp thành công</span>
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-800 text-xs ring-2 ring-amber-400/30">
                    <span className="font-bold block">2. Admin phê duyệt</span>
                    <span className="text-[11px] text-amber-700 flex items-center gap-1">
                      <Clock className="w-3 h-3 inline" aria-hidden="true" />
                      <span>Đang xử lý hồ sơ</span>
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-100 border border-slate-200 text-slate-500 text-xs">
                    <span className="font-bold block">3. Kênh Người Bán</span>
                    <span className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Lock className="w-3 h-3 inline" aria-hidden="true" />
                      <span>Mở sau khi duyệt</span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                  <a
                    href={buyerHomeUrl}
                    className="w-full sm:w-auto px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all no-underline inline-flex items-center justify-center gap-2"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Quay về Kênh Người Mua</span>
                  </a>
                  <button
                    type="button"
                    onClick={fetchShopData}
                    className="w-full sm:w-auto px-6 py-3 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold rounded-xl transition-all cursor-pointer inline-flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Kiểm tra lại trạng thái</span>
                  </button>
                </div>
              </>
            ) : kycStatus === 'REJECTED' || kycStatus === 'NEEDS_INFO' || kycStatus === 'EXPIRED' ? (
              <>
                <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5 ${
                  kycStatus === 'NEEDS_INFO' || kycStatus === 'EXPIRED'
                    ? 'bg-amber-50 border border-amber-200 text-amber-600'
                    : 'bg-rose-50 border border-rose-200 text-rose-600'
                }`}>
                  {kycStatus === 'NEEDS_INFO' || kycStatus === 'EXPIRED' ? (
                    <AlertTriangle className="w-8 h-8 text-amber-600" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-8 h-8 text-rose-600" aria-hidden="true" />
                  )}
                </div>
                <div className={`inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider mb-3 ${
                  kycStatus === 'NEEDS_INFO' || kycStatus === 'EXPIRED'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-rose-100 text-rose-800'
                }`}>
                  {kycStatus === 'NEEDS_INFO'
                    ? 'Cần bổ sung thông tin'
                    : kycStatus === 'EXPIRED'
                      ? 'Hồ sơ đã hết hạn'
                      : 'Hồ sơ cần chỉnh sửa'}
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-3 tracking-tight">
                  {kycStatus === 'NEEDS_INFO'
                    ? 'Hồ sơ gian hàng cần bổ sung thông tin'
                    : kycStatus === 'EXPIRED'
                      ? 'Hồ sơ đăng ký gian hàng đã hết hạn'
                      : 'Hồ sơ đăng ký chưa được phê duyệt'}
                </h1>
                <p className="text-slate-600 text-sm max-w-lg mx-auto leading-relaxed mb-6">
                  Toàn bộ thông tin bạn đã nhập trước đó vẫn được lưu giữ. Bạn có thể mở lại trang hồ sơ để cập nhật chứng từ và gửi xét duyệt lại.
                </p>

                <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-4 max-w-lg mx-auto text-left mb-6 text-xs text-rose-900">
                  <span className="font-bold block mb-1">Phản hồi từ Ban Quản Trị:</span>
                  <p className="font-medium bg-white p-3 rounded-lg border border-rose-100 text-slate-800">
                    "{shop?.kyc_decision_reason || shop?.reject_reason || (kycStatus === 'EXPIRED'
                      ? 'Hồ sơ KYC đã quá thời hạn hiệu lực. Vui lòng kiểm tra lại tài liệu pháp lý và gửi lại.'
                      : 'Tài liệu hoặc thông tin định danh chưa khớp với hồ sơ đăng ký. Vui lòng kiểm tra lại giấy tờ pháp lý.')}"
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                  <a
                    href={isShell ? '/seller/onboarding' : '/onboarding'}
                    className="w-full sm:w-auto px-6 py-3 bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-bold rounded-xl transition-all no-underline inline-flex items-center justify-center gap-2"
                  >
                    <span>Cập nhật hồ sơ & gửi lại</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                  <a
                    href={buyerHomeUrl}
                    className="w-full sm:w-auto px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all no-underline inline-flex items-center justify-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Về Kênh Người Mua</span>
                  </a>
                </div>
              </>
            ) : kycStatus === 'SUSPENDED' ? (
              <>
                <div className="w-16 h-16 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-center mx-auto mb-5 text-rose-600">
                  <XCircle className="w-8 h-8 text-rose-600" aria-hidden="true" />
                </div>
                <div className="inline-block px-3 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-bold uppercase tracking-wider mb-3">
                  Gian hàng tạm đình chỉ
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-3 tracking-tight">
                  Gian hàng của bạn hiện đang tạm đình chỉ
                </h1>
                <p className="text-slate-600 text-sm max-w-lg mx-auto leading-relaxed mb-8">
                  Vui lòng liên hệ bộ phận hỗ trợ đối tác Taca để kiểm tra nguyên nhân và hướng dẫn khôi phục hoạt động gian hàng.
                </p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                  <a
                    href={buyerHomeUrl}
                    className="w-full sm:w-auto px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all no-underline inline-flex items-center justify-center gap-2"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Quay về Kênh Người Mua</span>
                  </a>
                </div>
              </>
            ) : kycStatus === 'DRAFT' ? (
              <>
                <div className="w-16 h-16 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-center justify-center mx-auto mb-5 text-[#4F46E5]">
                  <FileEdit className="w-8 h-8 text-[#4F46E5]" aria-hidden="true" />
                </div>
                <div className="inline-block px-3 py-1 rounded-full bg-indigo-100 text-indigo-800 text-xs font-bold uppercase tracking-wider mb-3">
                  Hoàn thiện hồ sơ gian hàng
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-3 tracking-tight">
                  Gian hàng đang trong quá trình thiết lập
                </h1>
                <p className="text-slate-600 text-sm max-w-lg mx-auto leading-relaxed mb-8">
                  Gian hàng <strong>{shop?.name}</strong> đã được khởi tạo. Bạn cần hoàn tất tải lên giấy phép kinh doanh, tài khoản ngân hàng và địa chỉ kho để gửi xét duyệt.
                </p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                  <a
                    href={isShell ? '/seller/onboarding' : '/onboarding'}
                    className="w-full sm:w-auto px-6 py-3 bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-bold rounded-xl transition-all no-underline inline-flex items-center justify-center gap-2"
                  >
                    <span>Tiếp tục hoàn thiện hồ sơ</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                  <a
                    href={buyerHomeUrl}
                    className="w-full sm:w-auto px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all no-underline inline-flex items-center justify-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Về Kênh Người Mua</span>
                  </a>
                </div>
              </>
            ) : (
              <>
                <div className="w-16 h-16 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-center justify-center mx-auto mb-5 text-[#4F46E5]">
                  <Store className="w-8 h-8 text-[#4F46E5]" aria-hidden="true" />
                </div>
                <div className="inline-block px-3 py-1 rounded-full bg-indigo-100 text-indigo-800 text-xs font-bold uppercase tracking-wider mb-3">
                  Chưa đăng ký bán hàng
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-3 tracking-tight">
                  Bạn chưa đăng ký tài khoản Người Bán
                </h1>
                <p className="text-slate-600 text-sm max-w-lg mx-auto leading-relaxed mb-8">
                  Vui lòng hoàn tất đăng ký gian hàng tại <strong>Kênh Người Mua</strong> và chờ phê duyệt để truy cập các công cụ quản lý bán hàng.
                </p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                  <a
                    href={buyerRegisterUrl}
                    className="w-full sm:w-auto px-6 py-3 bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-bold rounded-xl transition-all no-underline inline-flex items-center justify-center gap-2"
                  >
                    <span>Đăng ký mở gian hàng</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                  <a
                    href={buyerHomeUrl}
                    className="w-full sm:w-auto px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all no-underline inline-flex items-center justify-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Về Kênh Người Mua</span>
                  </a>
                </div>
              </>
            )}
          </div>
        </main>

        <footer className="seller-footer">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4">
            <p>© 2026 Taca Ecommerce System. Kênh Người Bán & Quản lý vận hành.</p>
            <div className="flex items-center justify-center flex-wrap gap-x-4 gap-y-2 sm:gap-x-6">
              <button
                type="button"
                onClick={() => setIsPolicyModalOpen(true)}
                className="hover:text-slate-700 cursor-pointer text-[12px] text-slate-500 hover:underline"
              >
                Chính sách người bán
              </button>
              <button
                type="button"
                onClick={() => setIsPolicyModalOpen(true)}
                className="hover:text-slate-700 cursor-pointer text-[12px] text-slate-500 hover:underline"
              >
                Quy chế hoạt động
              </button>
              <a href="tel:19006688" className="text-slate-500 hover:text-slate-700 hover:underline no-underline">Hỗ trợ: 1900 6688</a>
            </div>
          </div>
        </footer>
        <SellerPolicyModal
          isOpen={isPolicyModalOpen}
          onClose={() => setIsPolicyModalOpen(false)}
        />
      </div>
    );
  }

  return (
    <div className="seller-page-shell flex flex-col">
      {/* Unified Sticky Navigation Bar */}
      <div className="sticky top-0 z-30 bg-white shadow-sm">
        <SellerHeader shop={shop} shopName={shop?.name} />
        <SellerNav kycStatus={kycStatus} />
      </div>

      {/* Main Content Area */}
      <main className="seller-content flex-1">
        <Outlet />
      </main>

      {/* Seller Portal Footer */}
      <footer className="seller-footer">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4">
          <p>© 2026 Taca Ecommerce. Kênh Người Bán.</p>
          <div className="flex items-center justify-center flex-wrap gap-x-4 gap-y-2 sm:gap-x-6">
            <button
              type="button"
              onClick={() => setIsPolicyModalOpen(true)}
              className="hover:text-slate-700 cursor-pointer text-[12px] text-slate-500 hover:underline"
            >
              Chính sách người bán
            </button>
            <button
              type="button"
              onClick={() => setIsPolicyModalOpen(true)}
              className="hover:text-slate-700 cursor-pointer text-[12px] text-slate-500 hover:underline"
            >
              Quy chế hoạt động
            </button>
            <a href="tel:19006688" className="text-slate-500 hover:text-slate-700 hover:underline no-underline">Hỗ trợ: 1900 6688</a>
          </div>
        </div>
      </footer>

      {/* Modal Quy chế hoạt động người bán */}
      <SellerPolicyModal
        isOpen={isPolicyModalOpen}
        onClose={() => setIsPolicyModalOpen(false)}
      />
    </div>
  );
}
