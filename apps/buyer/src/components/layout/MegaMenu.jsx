import { useState } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import {
  Smartphone,
  Laptop,
  Home,
  Tv,
  BookOpen,
  Shirt,
  Sparkles,
  Headphones,
  Layers,
  ChevronRight,
  ArrowRight,
  ShieldCheck,
  Zap,
  RotateCcw,
} from 'lucide-react';

const CATEGORY_ICON_KEYS = new Set([
  'dien-thoai-tablet',
  'dien-thoai',
  'laptop-may-tinh',
  'laptop-pc',
  'laptop',
  'am-thanh',
  'nha-cua-doi-song',
  'gia-dung',
  'tv-dien-may',
  'nha-sach-taca',
  'nha-sach',
  'thoi-trang',
  'lam-dep-suc-khoe',
]);

const getCategoryIconKey = (cat) => {
  if (!cat) return '';
  if (cat.slug && CATEGORY_ICON_KEYS.has(cat.slug)) return cat.slug;
  if (cat.key && CATEGORY_ICON_KEYS.has(cat.key)) return cat.key;
  if (cat.id && CATEGORY_ICON_KEYS.has(cat.id)) return cat.id;
  return '';
};

const CategoryIcon = ({ category, className }) => {
  switch (getCategoryIconKey(category)) {
    case 'dien-thoai-tablet':
    case 'dien-thoai':
      return <Smartphone className={className} />;
    case 'laptop-may-tinh':
    case 'laptop-pc':
    case 'laptop':
      return <Laptop className={className} />;
    case 'am-thanh':
      return <Headphones className={className} />;
    case 'nha-cua-doi-song':
    case 'gia-dung':
      return <Home className={className} />;
    case 'tv-dien-may':
      return <Tv className={className} />;
    case 'nha-sach-taca':
    case 'nha-sach':
      return <BookOpen className={className} />;
    case 'thoi-trang':
      return <Shirt className={className} />;
    case 'lam-dep-suc-khoe':
      return <Sparkles className={className} />;
    default:
      return <Layers className={className} />;
  }
};

CategoryIcon.propTypes = {
  category: PropTypes.shape({
    id: PropTypes.string,
    key: PropTypes.string,
    slug: PropTypes.string,
  }),
  className: PropTypes.string,
};

const MegaMenu = ({
  isOpen,
  onClose = () => {},
  categories = [],
  loading = false,
  error = null,
  onRetry = null,
}) => {
  const [activeCategoryId, setActiveCategoryId] = useState('');

  if (!isOpen) return null;

  const list = Array.isArray(categories) ? categories : [];
  const activeCategory = list.find((c) => c.id === activeCategoryId) || list[0] || null;

  return (
    <div
      role="region"
      aria-label="Danh mục sản phẩm mở rộng"
      className="absolute top-[42px] left-0 z-50 flex max-h-[min(560px,calc(100vh-120px))] min-h-[320px] sm:min-h-[440px] w-[min(820px,calc(100vw-32px))] cursor-default flex-col overflow-hidden rounded-card border border-taca-border bg-white shadow-brand-lg transition-all sm:flex-row"
    >
      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-taca-text-muted">
          <div className="w-full max-w-md space-y-3 animate-pulse">
            <div className="h-4 bg-slate-100 rounded w-1/3" />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="h-10 bg-slate-100 rounded" />
              <div className="h-10 bg-slate-100 rounded" />
              <div className="h-10 bg-slate-100 rounded" />
            </div>
          </div>
          <span className="text-[13px] font-medium">Đang tải danh mục sản phẩm...</span>
        </div>
      ) : error ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-[13px] font-semibold text-rose-700 m-0">{error}</p>
          {typeof onRetry === 'function' && (
            <button
              type="button"
              onClick={onRetry}
              className="px-4 py-1.5 rounded-control bg-taca-primary hover:bg-taca-primary-hover text-white text-[12px] font-bold cursor-pointer border-none"
            >
              Thử lại
            </button>
          )}
        </div>
      ) : list.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-8 text-[13px] text-taca-text-muted">
          Chưa có danh mục sản phẩm nào.
        </div>
      ) : (
        <>
          {/* Left Sidebar (Category Rail) */}
          <div className="flex w-full shrink-0 overflow-x-auto border-b border-taca-border bg-taca-surface py-2 sm:w-[210px] sm:flex-col sm:overflow-y-auto sm:border-b-0 sm:border-r lg:w-[250px]">
            {list.map((cat) => {
              const isActive = activeCategory?.id === cat.id;
              return (
                <div
                  key={cat.id}
                  role="button"
                  tabIndex={0}
                  className={`relative flex min-w-[150px] items-center justify-between px-3 py-2.5 cursor-pointer transition-colors select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-taca-primary/30 sm:min-w-0 sm:px-3.5 lg:px-5 ${
                    isActive
                      ? 'bg-white text-taca-primary font-bold shadow-brand'
                      : 'text-taca-text-main hover:bg-white/80 hover:text-taca-primary'
                  }`}
                  onMouseEnter={() => setActiveCategoryId(cat.id)}
                  onClick={() => setActiveCategoryId(cat.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveCategoryId(cat.id);
                    }
                  }}
                >
                  {/* Active Indicator Line */}
                  {isActive && (
                    <div className="absolute left-0 top-0 bottom-0 w-1 bg-taca-primary rounded-r-sm" />
                  )}

                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                    <CategoryIcon
                      category={cat}
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-taca-primary' : 'text-taca-text-muted'}`}
                    />
                    <span className="text-[13px] truncate">
                      {cat.name}
                    </span>
                  </div>
                  <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-taca-primary' : 'text-slate-300'}`} />
                </div>
              );
            })}
          </div>

          {/* Right Content */}
          <div className="flex-1 bg-white relative flex flex-col min-w-0 overflow-y-auto">
            {activeCategory ? (
              <div className="p-5 sm:p-7 h-full flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-5 pb-3 border-b border-slate-100">
                    <h3 className="text-[15px] sm:text-[16px] font-bold text-taca-text-main flex items-center gap-2.5 m-0">
                      <CategoryIcon category={activeCategory} className="w-4 h-4 text-taca-primary shrink-0" />
                      <span>{activeCategory.name}</span>
                    </h3>
                    <Link
                      to={activeCategory.path}
                      onClick={onClose}
                      className="text-[12px] sm:text-[13px] font-semibold text-taca-primary no-underline hover:underline flex items-center gap-1 group"
                    >
                      <span>Xem tất cả</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </Link>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-5">
                    {Array.isArray(activeCategory.children) && activeCategory.children.length > 0 ? (
                      activeCategory.children.map((sub) => (
                        <div key={sub.id} className="flex flex-col gap-2">
                          <Link
                            to={sub.path}
                            onClick={onClose}
                            className="text-[13px] sm:text-[14px] font-bold text-taca-text-main hover:text-taca-primary no-underline transition-colors"
                          >
                            {sub.name}
                          </Link>
                          {Array.isArray(sub.children) && sub.children.length > 0 && (
                            <ul className="flex flex-col gap-1.5 m-0 p-0 list-none">
                              {sub.children.map((item) => (
                                <li key={item.id}>
                                  <Link
                                    to={item.path}
                                    onClick={onClose}
                                    className="text-[12px] sm:text-[13px] text-taca-text-muted no-underline hover:text-taca-primary transition-colors block py-0.5"
                                  >
                                    {item.name}
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="col-span-3 text-[13px] text-taca-text-muted italic py-4">
                        Danh mục này đang được cập nhật thêm...
                      </div>
                    )}
                  </div>
                </div>

                {/* Trust Strip */}
                <div className="mt-6 bg-taca-primary-light rounded-card p-3.5 flex flex-col gap-1.5 border border-taca-border">
                  <div className="flex flex-wrap items-center gap-4 text-[11px] sm:text-[12px] font-bold text-taca-text-main">
                    <span className="flex items-center gap-1.5 text-taca-primary">
                      <ShieldCheck className="w-4 h-4 text-taca-primary shrink-0" />
                      Chính hãng 100%
                    </span>
                    <span className="flex items-center gap-1.5 text-amber-700">
                      <Zap className="w-4 h-4 text-amber-500 fill-amber-500 shrink-0" />
                      Giao nhanh 2H
                    </span>
                    <span className="flex items-center gap-1.5 text-emerald-700">
                      <RotateCcw className="w-4 h-4 text-emerald-600 shrink-0" />
                      Đổi trả 30 ngày
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Taca bảo vệ người mua trong mọi giao dịch với chính sách cam kết chất lượng.
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-slate-400">
                Chọn một danh mục để xem chi tiết
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

const categoryNodeShape = PropTypes.shape({
  id: PropTypes.string.isRequired,
  key: PropTypes.string,
  slug: PropTypes.string,
  name: PropTypes.string.isRequired,
  path: PropTypes.string.isRequired,
  children: PropTypes.array,
});

MegaMenu.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func,
  categories: PropTypes.arrayOf(categoryNodeShape),
  loading: PropTypes.bool,
  error: PropTypes.string,
  onRetry: PropTypes.func,
};

export default MegaMenu;
