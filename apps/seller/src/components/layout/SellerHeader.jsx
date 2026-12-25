import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import PropTypes from 'prop-types';
import { ExternalLink, ChevronDown, ArrowLeft, Store } from 'lucide-react';
import { BrandLogo, NotificationBell } from '@taca/ui-components';
import { useNotifications } from '../../../../../shared/utils/useNotifications';
import { resolveNotificationTarget } from '../../../../../shared/utils/notification-helpers';
import { getSellerUser, signoutSeller } from '../../services/seller-auth.api';
import SellerLoginModal from '../common/SellerLoginModal';

export default function SellerHeader({ shop = null, shopName, userName: initialUserName }) {
  const location = useLocation();
  const navigate = useNavigate();
  const isShell = location.pathname.startsWith('/seller');
  const basePath = isShell ? '/seller' : '';

  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const userMenuRef = useRef(null);

  const [user, setUser] = useState(() => getSellerUser());
  const notificationProps = useNotifications(Boolean(user), user?.id ?? user?.email ?? null);

  useEffect(() => {
    if (!isUserMenuOpen) return;
    const handleMouseDown = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setIsUserMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUserMenuOpen]);

  useEffect(() => {
    const handleAuthChange = () => {
      setUser(getSellerUser());
    };

    window.addEventListener('auth:login', handleAuthChange);
    window.addEventListener('auth:logout', handleAuthChange);

    return () => {
      window.removeEventListener('auth:login', handleAuthChange);
      window.removeEventListener('auth:logout', handleAuthChange);
    };
  }, []);

  const displayShopName = shop?.name || shopName || 'Gian hàng của bạn';
  const currentUserName = user?.full_name || initialUserName || 'Người bán';
  const isLoggedIn = Boolean(user);
  const publicShopIdentifier = shop?.slug || shop?.id;

  const handleLogout = async () => {
    setIsUserMenuOpen(false);
    await signoutSeller();
  };

  return (
    <>
      <header className="bg-white border-b border-taca-border h-[64px] sm:h-[68px] px-3 sm:px-6 lg:px-12 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left branding & store indicator */}
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <Link to={`${basePath}/`} className="flex items-center gap-1.5 sm:gap-2 group no-underline shrink-0">
            <BrandLogo
              alt="TACA"
              width={204}
              height={46}
              className="h-[30px] sm:h-[34px] w-auto max-w-[112px] sm:max-w-[128px] object-contain"
            />
            <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded bg-indigo-50 text-[#4F46E5] border border-indigo-100">
              Kênh Người Bán
            </span>
          </Link>

          <div className="hidden md:flex items-center gap-2 max-w-[260px] px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 text-caption font-semibold text-slate-800 min-w-0">
            <Store className="w-3.5 h-3.5 text-[#4F46E5] shrink-0" aria-hidden="true" />
            <span className="truncate" title={displayShopName}>
              {displayShopName}
            </span>
          </div>
        </div>

        {/* Right navigation links & user info */}
        <div className="flex items-center gap-1.5 sm:gap-3 lg:gap-5 shrink-0">
          {publicShopIdentifier && (
            <a
              href={`/shop/${publicShopIdentifier}`}
              target="_blank"
              rel="noreferrer"
              className="text-[12px] font-medium text-slate-600 hover:text-[#4F46E5] flex items-center gap-1 transition-colors no-underline"
            >
              <span className="hidden md:inline">Xem gian hàng</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}

          <a
            href="/"
            className="text-[12px] font-medium text-slate-600 hover:text-[#4F46E5] flex items-center gap-1 transition-colors no-underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Kênh người mua</span>
            <span className="sm:hidden text-[11px]">Mua hàng</span>
          </a>

          {/* User Auth Info or Login Button */}
          {isLoggedIn && (
            <NotificationBell
              {...notificationProps}
              onSelectNotification={(item) => {
                const target = resolveNotificationTarget(item, { portal: 'seller', basePath });
                if (typeof target === 'string') navigate(target);
              }}
            />
          )}
          {isLoggedIn ? (
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                aria-expanded={isUserMenuOpen}
                className="flex items-center gap-2 pl-2 pr-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200/80 transition-colors text-[12px] font-semibold text-slate-800 cursor-pointer"
              >
                <div className="w-6 h-6 rounded-full bg-[#4F46E5] text-white flex items-center justify-center text-[10px] font-bold">
                  {currentUserName.charAt(0).toUpperCase()}
                </div>
                <span className="max-w-[120px] truncate">{currentUserName}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              </button>

              {isUserMenuOpen && (
                <div className="absolute right-0 mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50 text-[12px]">
                  <div className="px-3.5 py-2.5 border-b border-slate-100">
                    <p className="font-bold text-slate-800 truncate">{currentUserName}</p>
                    {user?.email && <p className="text-[11px] text-slate-500 truncate">{user.email}</p>}
                  </div>
                  <Link
                    to={`${basePath}/settings`}
                    onClick={() => setIsUserMenuOpen(false)}
                    className="block px-3.5 py-2 text-slate-700 hover:bg-slate-50 transition-colors no-underline"
                  >
                    Cài đặt gian hàng
                  </Link>
                  <Link
                    to={`${basePath}/onboarding`}
                    onClick={() => setIsUserMenuOpen(false)}
                    className="block px-3.5 py-2 text-slate-700 hover:bg-slate-50 transition-colors no-underline"
                  >
                    Hồ sơ pháp lý & KYC
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full text-left px-3.5 py-2 text-rose-600 hover:bg-rose-50 transition-colors border-t border-slate-100 cursor-pointer"
                  >
                    Đăng xuất
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsLoginModalOpen(true)}
                className="px-4 py-1.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white text-[12px] font-bold rounded-lg shadow-sm transition-colors cursor-pointer"
              >
                Đăng nhập Người bán
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Login Modal */}
      <SellerLoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onSuccess={() => {
          setUser(getSellerUser());
          setIsLoginModalOpen(false);
        }}
      />
    </>
  );
}

SellerHeader.propTypes = {
  shop: PropTypes.object,
  shopName: PropTypes.string,
  userName: PropTypes.string,
};
