import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, Store, User as UserIcon, ShoppingCart, Menu, ChevronDown } from 'lucide-react';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { useCart } from '../../features/cart/hooks/useCart';
import { getSellerRegistrationStatus } from '../../features/account/services/seller-register.api';
import searchApi from '../../features/search/services/search.api';
import productApi from '../../features/products/services/product.api';
import { extractCategoryNodes, normalizeCategoryTree } from '../../features/products/utils/categoryHelpers';
import SearchSuggestDropdown from '../../features/search/components/SearchSuggestDropdown';
import { BrandLogo, NotificationBell } from '@taca/ui-components';
import { useNotifications } from '../../../../../shared/utils/useNotifications';
import { resolveNotificationTarget } from '../../../../../shared/utils/notification-helpers';
import MegaMenu from './MegaMenu';

const getSellerUrl = (path = '/seller') => {
  if (typeof window !== 'undefined' && window.location.port === '5174') {
    return `http://${window.location.hostname}:5173${path}`;
  }
  return path;
};

const Header = () => {
  const { user, openAuthModal } = useAuth();
  const notificationProps = useNotifications(Boolean(user), user?.id ?? user?.email ?? null);
  const { cartCount } = useCart();
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState({ keywords: [], categories: [], topProducts: [] });
  const [isSuggestOpen, setIsSuggestOpen] = useState(false);
  const [isSuggestLoading, setIsSuggestLoading] = useState(false);
  const [isMegaMenuOpen, setIsMegaMenuOpen] = useState(false);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState(null);
  const [sellerStatus, setSellerStatus] = useState(() => getSellerRegistrationStatus(user?.id));
  const navigate = useNavigate();
  const megaMenuRef = useRef(null);
  const searchContainerRef = useRef(null);
  const isMountedRef = useRef(true);

  const loadCategories = useCallback(async () => {
    setCategoriesLoading(true);
    setCategoriesError(null);
    try {
      const res = await productApi.getCategories();
      if (!isMountedRef.current) return;
      const tree = normalizeCategoryTree(extractCategoryNodes(res));
      setCategories(tree);
      setCategoriesLoading(false);
    } catch {
      if (!isMountedRef.current) return;
      setCategories([]);
      setCategoriesError('Không thể tải danh mục sản phẩm lúc này.');
      setCategoriesLoading(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    loadCategories();
    return () => {
      isMountedRef.current = false;
    };
  }, [loadCategories]);

  // Đóng MegaMenu khi click ra ngoài hoặc bấm Escape
  useEffect(() => {
    if (!isMegaMenuOpen) return;

    const handleClickOutside = (event) => {
      if (megaMenuRef.current && !megaMenuRef.current.contains(event.target)) {
        setIsMegaMenuOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsMegaMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMegaMenuOpen]);

  useEffect(() => {
    setSellerStatus(getSellerRegistrationStatus(user?.id));
    const handleUpdate = () => {
      setSellerStatus(getSellerRegistrationStatus(user?.id));
    };
    window.addEventListener('storage', handleUpdate);
    window.addEventListener('taca:kyc_updated', handleUpdate);
    return () => {
      window.removeEventListener('storage', handleUpdate);
      window.removeEventListener('taca:kyc_updated', handleUpdate);
    };
  }, [user]);

  // Kiểm tra trạng thái Shop để định tuyến thông minh (Khớp yêu cầu)
  const sellerNav = useMemo(() => {
    if (!user) {
      return {
        title: 'Kênh Người Bán',
        subText: 'Bán hàng cùng Taca',
        url: '/seller',
        badge: null
      };
    }
    if (user?.role === 'SELLER' || user?.role === 'MERCHANT') {
      return {
        title: 'Kênh Người Bán',
        subText: 'Truy cập Kênh Quản Trị Gian Hàng',
        url: '/seller',
        badge: 'Đang bán'
      };
    }
    const { hasShop, kycStatus } = sellerStatus;
    if (!hasShop || kycStatus === 'NOT_REGISTERED') {
      return {
        title: 'Kênh Người Bán',
        subText: 'Đăng ký mở gian hàng',
        url: '/account/seller-register',
        badge: 'Đăng ký'
      };
    }
    if (kycStatus === 'PENDING') {
      return {
        title: 'Kênh Người Bán',
        subText: 'Hồ sơ đang chờ Admin xét duyệt',
        url: '/seller',
        badge: 'Đang duyệt'
      };
    }
    if (kycStatus === 'DRAFT' || kycStatus === 'NEEDS_INFO' || kycStatus === 'REJECTED') {
      return {
        title: 'Kênh Người Bán',
        subText: 'Hoàn thiện hồ sơ Onboarding',
        url: '/seller/onboarding',
        badge: kycStatus === 'REJECTED' ? 'Cần sửa' : 'Tiếp tục'
      };
    }
    // APPROVED hoặc ACTIVE
    return {
      title: 'Kênh Người Bán',
      subText: 'Truy cập Kênh Quản Trị Gian Hàng',
      url: '/seller',
      badge: 'Đang bán'
    };
  }, [user, sellerStatus]);

  // Debounce 250ms gọi API gợi ý tức thì GET /search/suggest?q=... (MISS-001)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSuggestions({ keywords: [], categories: [], topProducts: [] });
      setIsSuggestOpen(false);
      setIsSuggestLoading(false);
      return;
    }

    const controller = new AbortController();
    setIsSuggestLoading(true);

    const timer = setTimeout(async () => {
      try {
        const res = await searchApi.getSuggestions(trimmed, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const data = res?.data || res;
        if (data) {
          setSuggestions(data);
          setIsSuggestOpen(true);
        }
      } catch (err) {
        if (err?.name !== 'CanceledError' && err?.name !== 'AbortError' && err?.code !== 'ERR_CANCELED') {
          setSuggestions({ keywords: [], brands: [], categories: [], topProducts: [] });
          setIsSuggestOpen(false);
          console.warn('Failed to fetch search suggestions', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSuggestLoading(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  // Đóng Search Suggest Dropdown khi click ra ngoài hoặc bấm Escape
  useEffect(() => {
    if (!isSuggestOpen) return;

    const handleClickOutside = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setIsSuggestOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsSuggestOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSuggestOpen]);

  const handleSearch = (e) => {
    e.preventDefault();
    setIsSuggestOpen(false);
    if (searchQuery.trim()) {
      navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
    } else {
      navigate('/search');
    }
  };

  const handleSelectNotification = (item) => {
    const target = resolveNotificationTarget(item, { portal: 'buyer' });
    if (target && typeof target === 'object' && target.action === 'open_chat') {
      window.dispatchEvent(
        new CustomEvent('taca:buyer-chat:open', {
          detail: { conversationId: target.conversationId || undefined },
        })
      );
      return;
    }
    navigate(typeof target === 'string' ? target : '/account/orders');
  };

  return (
    <header className="sticky top-0 z-50">
      {/* Main Header Bar - TACA pastel blue background */}
      <div className="bg-[linear-gradient(180deg,#F4F8FF_0%,#EAF4FF_58%,#FFFFFF_100%)] min-h-[64px] sm:h-[78px] py-2 sm:py-0 border-b border-taca-border/70">
        <div className="max-w-[1440px] mx-auto h-full flex items-center px-2 sm:px-6 lg:px-[80px] gap-1 sm:gap-6 lg:gap-8">
          {/* Logo */}
          <Link
            to="/"
            aria-label="Taca - Trang chủ"
            className="no-underline flex-shrink-0 inline-flex items-center min-h-[44px] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-white"
          >
            <BrandLogo
              alt=""
              decorative
              width={204}
              height={46}
              className="w-[72px] sm:w-[112px] lg:w-[128px] max-h-[36px] object-contain"
            />
          </Link>

          {/* Search Bar - Responsive, centered & balanced with auto-suggest dropdown */}
          <div className="relative flex-1 min-w-0 max-w-[640px] h-[44px]" ref={searchContainerRef}>
            <form onSubmit={handleSearch} className="flex items-center bg-white h-full w-full rounded-control border border-taca-primary/25 focus-within:border-taca-primary/50 focus-within:ring-2 focus-within:ring-taca-primary/15 overflow-hidden shadow-brand transition-all">
              <div className="pl-3 sm:pl-3.5 pr-1 flex items-center text-slate-400">
                <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              </div>
              <input
                id="header-search-input"
                name="q"
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={isSuggestOpen}
                aria-controls="search-suggest-dropdown"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => {
                  if (searchQuery.trim().length >= 2) {
                    setIsSuggestOpen(true);
                  }
                }}
                placeholder="Bạn tìm gì hôm nay? (iPhone, Laptop, Sách…)"
                aria-label="Tìm kiếm sản phẩm"
                autoComplete="off"
                className="flex-1 min-w-0 h-full px-2 sm:px-2.5 border-none outline-none text-[12px] sm:text-[13px] font-normal text-taca-text-main bg-transparent placeholder:text-gray-400"
              />
              <button
                type="submit"
                aria-label="Tìm kiếm"
                className="min-w-[40px] sm:min-w-0 h-[36px] px-2.5 sm:px-5 mr-1 bg-taca-primary text-white border-none text-[11px] sm:text-[12px] font-bold cursor-pointer hover:bg-taca-primary-hover transition-colors rounded-lg shrink-0 flex items-center justify-center"
              >
                <span className="hidden sm:inline">Tìm kiếm</span>
                <Search className="w-3.5 h-3.5 sm:hidden" />
              </button>
            </form>

            <SearchSuggestDropdown
              query={searchQuery}
              suggestions={suggestions}
              loading={isSuggestLoading}
              isOpen={isSuggestOpen}
              onSelectKeyword={(kw) => {
                setSearchQuery(kw);
                setIsSuggestOpen(false);
                navigate(`/search?q=${encodeURIComponent(kw)}`);
              }}
              onSelectCategory={(cat) => {
                setIsSuggestOpen(false);
                navigate(`/search?q=${encodeURIComponent(searchQuery || cat.name)}&category=${encodeURIComponent(cat.id || cat.slug)}`);
              }}
              onSelectProduct={(prd) => {
                setIsSuggestOpen(false);
                navigate(`/product/${prd.id}`);
              }}
            />
          </div>

          {/* Right Action Group - Căn phải chuẩn đẹp */}
          <div className="ml-auto flex items-center gap-0.5 sm:gap-4 flex-shrink-0">
            {/* Smart Seller Portal Link — hiển thị cả trên mobile dạng icon gọn */}
            {sellerNav.url.startsWith('/account/') ? (
              <Link
                to={sellerNav.url}
                title={sellerNav.subText}
                aria-label={sellerNav.title}
                className="flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 px-1.5 sm:px-3 py-1.5 rounded-xl text-taca-text-main hover:bg-white/80 transition-all no-underline group cursor-pointer border border-transparent hover:border-taca-border"
              >
                <Store className="w-4 h-4 text-taca-primary shrink-0" />
                <span className="hidden lg:inline text-[13px] font-bold text-taca-text-main group-hover:text-taca-primary transition-colors whitespace-nowrap">
                  {sellerNav.title}
                </span>
                {sellerNav.badge && (
                  <span
                    className={`hidden md:inline px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase shadow-2xs whitespace-nowrap ${
                      sellerNav.badge === 'Đang bán'
                        ? 'bg-emerald-400 text-slate-950'
                        : sellerNav.badge === 'Đang duyệt'
                        ? 'bg-amber-400 text-slate-950'
                        : sellerNav.badge === 'Cần sửa'
                        ? 'bg-rose-400 text-white'
                        : 'bg-taca-primary-light text-taca-primary'
                    }`}
                  >
                    {sellerNav.badge}
                  </span>
                )}
              </Link>
            ) : (
              <a
                href={getSellerUrl(sellerNav.url)}
                title={sellerNav.subText}
                aria-label={sellerNav.title}
                className="flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 px-1.5 sm:px-3 py-1.5 rounded-xl text-taca-text-main hover:bg-white/80 transition-all no-underline group cursor-pointer border border-transparent hover:border-taca-border"
              >
                <Store className="w-4 h-4 text-taca-primary shrink-0" />
                <span className="hidden lg:inline text-[13px] font-bold text-taca-text-main group-hover:text-taca-primary transition-colors whitespace-nowrap">
                  {sellerNav.title}
                </span>
                {sellerNav.badge && (
                  <span
                    className={`hidden md:inline px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase shadow-2xs whitespace-nowrap ${
                      sellerNav.badge === 'Đang bán'
                        ? 'bg-emerald-400 text-slate-950'
                        : sellerNav.badge === 'Đang duyệt'
                        ? 'bg-amber-400 text-slate-950'
                        : sellerNav.badge === 'Cần sửa'
                        ? 'bg-rose-400 text-white'
                        : 'bg-taca-primary-light text-taca-primary'
                    }`}
                  >
                    {sellerNav.badge}
                  </span>
                )}
              </a>
            )}

            <span className="hidden sm:block h-5 w-px bg-taca-border" />

            {user && (
              <NotificationBell
                {...notificationProps}
                onSelectNotification={handleSelectNotification}
              />
            )}

            {/* User / Đăng nhập */}
            {user ? (
              <Link
                to="/account"
                aria-label="Tài khoản"
                className="flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 px-1.5 sm:px-3 py-1.5 rounded-xl text-taca-text-main hover:bg-white/80 transition-all no-underline cursor-pointer group border border-transparent hover:border-taca-border"
              >
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white flex items-center justify-center text-[12px] sm:text-[13px] font-extrabold text-taca-primary border border-taca-primary/20 shadow-xs shrink-0">
                  {user.full_name ? user.full_name.charAt(0).toUpperCase() : <UserIcon className="w-4 h-4 text-taca-primary" />}
                </div>
                <div className="hidden sm:flex flex-col text-left leading-tight">
                  <span className="text-[10px] text-taca-text-muted font-medium">Tài khoản</span>
                  <span className="text-[12px] font-bold text-taca-text-main max-w-[120px] truncate group-hover:text-taca-primary transition-colors flex items-center gap-1">
                    <span>{user.full_name || user.name || 'Người dùng'}</span>
                    <ChevronDown className="w-3 h-3 text-taca-text-muted" />
                  </span>
                </div>
              </Link>
            ) : (
              <button
                type="button"
                aria-label="Đăng nhập"
                onClick={() => openAuthModal()}
                className="flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 px-1.5 sm:px-3 py-1.5 rounded-xl text-taca-text-main hover:bg-white/80 transition-all cursor-pointer group border border-transparent hover:border-taca-border bg-transparent"
              >
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white flex items-center justify-center border border-taca-primary/20 shadow-xs shrink-0">
                  <UserIcon className="w-4 h-4 text-taca-primary" />
                </div>
                <div className="hidden sm:flex flex-col text-left leading-tight">
                  <span className="text-[10px] text-taca-text-muted font-medium">Xin chào</span>
                  <span className="text-[12px] font-bold text-taca-text-main group-hover:text-taca-primary transition-colors whitespace-nowrap">
                    Đăng nhập
                  </span>
                </div>
              </button>
            )}

            <span className="hidden sm:block h-5 w-px bg-taca-border" />

            {/* Cart */}
            <Link
              to="/cart"
              aria-label="Giỏ hàng"
              className="flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 px-1.5 sm:px-3 py-1.5 rounded-xl text-taca-text-main hover:bg-white/80 transition-all no-underline flex-shrink-0 group cursor-pointer border border-transparent hover:border-taca-border"
            >
              <div className="relative flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white border border-taca-primary/20 group-hover:border-taca-primary/40 transition-colors shrink-0">
                <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-taca-primary" />
                {cartCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 bg-taca-sale text-white text-[10px] font-extrabold px-1.5 py-0.2 rounded-full min-w-[18px] text-center border-2 border-white shadow-xs">
                    {cartCount}
                  </span>
                )}
              </div>
              <span className="hidden sm:inline text-[13px] font-bold text-taca-text-main group-hover:text-taca-primary transition-colors whitespace-nowrap">
                Giỏ hàng
              </span>
            </Link>
          </div>
        </div>
      </div>

      {/* Category Navigation Bar - White background */}
      <div className="bg-white border-b border-taca-border min-h-[44px] sm:h-[42px] relative z-40">
        <div className="max-w-[1440px] mx-auto h-full flex items-center px-3 sm:px-6 lg:px-[80px] gap-1.5 sm:gap-2">
          <div 
            ref={megaMenuRef}
            className="relative h-full flex items-center mr-2 sm:mr-8 shrink-0"
            onMouseEnter={() => setIsMegaMenuOpen(true)}
            onMouseLeave={() => setIsMegaMenuOpen(false)}
          >
            <button 
              type="button"
              id="category-menu-button"
              onClick={() => setIsMegaMenuOpen((prev) => !prev)}
              aria-expanded={isMegaMenuOpen}
              aria-haspopup="true"
              className="bg-transparent border-none text-[11px] font-extrabold text-taca-text-main cursor-pointer hover:text-taca-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 rounded-control transition-colors py-2 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Menu className="w-3.5 h-3.5 text-taca-primary shrink-0" />
              <span className="hidden xs:inline">DANH MỤC</span>
              <span className="hidden md:inline">SẢN PHẨM</span>
              <ChevronDown className={`w-3 h-3 text-slate-500 transition-transform duration-200 ${isMegaMenuOpen ? 'rotate-180 text-taca-primary' : ''}`} />
            </button>
            <MegaMenu
              isOpen={isMegaMenuOpen}
              onClose={() => setIsMegaMenuOpen(false)}
              categories={categories}
              loading={categoriesLoading}
              error={categoriesError}
              onRetry={loadCategories}
            />
          </div>
          
          <nav className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden py-1">
            {categoriesLoading ? (
              <>
                {[1, 2, 3, 4].map((idx) => (
                  <span
                    key={idx}
                    aria-hidden="true"
                    className="h-5 w-20 rounded-control bg-slate-100 animate-pulse shrink-0 mx-1"
                  />
                ))}
              </>
            ) : (
              categories.map((cat) => (
                <Link
                  key={cat.id || cat.key}
                  to={cat.path}
                  className="text-[12px] font-medium text-taca-text-muted px-2.5 sm:px-3.5 py-1 rounded-control hover:text-taca-primary hover:bg-taca-primary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 transition-colors no-underline whitespace-nowrap shrink-0"
                >
                  {cat.name}
                </Link>
              ))
            )}
            <Link
              to="/account/vouchers"
              className="text-[12px] font-medium text-taca-text-muted px-2.5 sm:px-3.5 py-1 rounded-control hover:text-taca-primary hover:bg-taca-primary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 transition-colors no-underline whitespace-nowrap shrink-0"
            >
              Voucher
            </Link>
          </nav>
        </div>
      </div>

    </header>
  );
};

export default Header;
