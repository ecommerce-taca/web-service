import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Smartphone,
  Laptop,
  UtensilsCrossed,
  Tv,
  BookOpen,
  Shirt,
  Sparkles,
  Tag,
  Layers,
  ArrowRight,
  Package,
} from 'lucide-react';
import { AlertBanner, Button } from '@taca/ui-components';
import { productApi } from '../../products/services/product.api';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const MOCK_FEATURED_CATEGORIES = [
  { id: 'dien-thoai', name: 'Điện thoại', slug: 'dien-thoai', icon: Smartphone, color: 'bg-taca-primary-light text-taca-primary border-taca-border' },
  { id: 'laptop', name: 'Laptop', slug: 'laptop', icon: Laptop, color: 'bg-taca-primary-light text-taca-primary border-taca-border' },
  { id: 'gia-dung', name: 'Gia dụng', slug: 'gia-dung', icon: UtensilsCrossed, color: 'bg-amber-50 text-amber-600 border-amber-200' },
  { id: 'tv-loa', name: 'TV & Loa', slug: 'tv-loa', icon: Tv, color: 'bg-purple-50 text-purple-600 border-purple-200' },
  { id: 'nha-sach', name: 'Nhà sách', slug: 'nha-sach', icon: BookOpen, color: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  { id: 'thoi-trang', name: 'Thời trang', slug: 'thoi-trang', icon: Shirt, color: 'bg-rose-50 text-rose-600 border-rose-200' },
  { id: 'lam-dep', name: 'Làm đẹp', slug: 'lam-dep', icon: Sparkles, color: 'bg-pink-50 text-pink-600 border-pink-200' },
  { id: 'dien-tu', name: 'Phụ kiện', slug: 'phu-kien', icon: Tag, color: 'bg-orange-50 text-orange-600 border-orange-200' },
];

const CATEGORY_ICON_PRESETS = [
  { match: /điện thoại|phone|mobile/i, icon: Smartphone, color: 'bg-taca-primary-light text-taca-primary border-taca-border' },
  { match: /laptop|máy tính|pc/i, icon: Laptop, color: 'bg-taca-primary-light text-taca-primary border-taca-border' },
  { match: /gia dụng|nhà cửa|bếp/i, icon: UtensilsCrossed, color: 'bg-amber-50 text-amber-600 border-amber-200' },
  { match: /tv|loa|âm thanh|điện tử/i, icon: Tv, color: 'bg-purple-50 text-purple-600 border-purple-200' },
  { match: /sách|văn phòng/i, icon: BookOpen, color: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  { match: /thời trang|áo|quần|giày/i, icon: Shirt, color: 'bg-rose-50 text-rose-600 border-rose-200' },
  { match: /làm đẹp|mỹ phẩm|sức khỏe/i, icon: Sparkles, color: 'bg-pink-50 text-pink-600 border-pink-200' },
];

const resolveCategoryVisual = (name = '') => {
  const found = CATEGORY_ICON_PRESETS.find((preset) => preset.match.test(name));
  return found || { icon: Package, color: 'bg-slate-50 text-slate-600 border-slate-200' };
};

const FeaturedCategories = () => {
  const mockActive = isMockMode();
  const [categories, setCategories] = useState(() => (mockActive ? MOCK_FEATURED_CATEGORIES : []));
  const [loading, setLoading] = useState(() => !mockActive);
  const [error, setError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    if (mockActive) return;
    let isMounted = true;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (!isMounted) return;
      setLoading(true);
      setError('');
      productApi
        .getCategories({ signal: controller?.signal })
        .then((res) => {
          if (!isMounted) return;
          const rawList = Array.isArray(res?.data)
            ? res.data
            : Array.isArray(res?.data?.items)
              ? res.data.items
              : [];
          const normalized = rawList
            .filter((cat) => cat && (cat.category_id || cat.id) && (cat.name || cat.title))
            .slice(0, 8)
            .map((cat) => {
              const name = cat.name || cat.title;
              const visual = resolveCategoryVisual(name);
              return {
                id: String(cat.category_id || cat.id),
                name,
                slug: String(cat.category_id || cat.slug || cat.id),
                icon: visual.icon,
                color: visual.color,
              };
            });
          setCategories(normalized);
          setLoading(false);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          setError(getSafeErrorMessage(err, 'Không thể tải danh mục sản phẩm lúc này.'));
          setCategories([]);
          setLoading(false);
        });
    }, 0);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [mockActive, retryNonce]);

  return (
    <section className="relative rounded-panel border border-taca-border bg-white p-4 shadow-brand sm:p-6">
      {/* Title */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-slate-100 border-b">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-control border border-taca-border bg-taca-primary-light text-sm font-extrabold text-taca-primary shadow-brand">
            <Layers className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-[17px] font-black text-slate-900 uppercase tracking-tight m-0">
              DANH MỤC NỔI BẬT
            </h2>
            <p className="text-[11px] text-slate-500 m-0 font-medium">
              Khám phá hàng ngàn sản phẩm phân loại chất lượng cao
            </p>
          </div>
        </div>

        <Link
          to="/category"
          className="flex items-center gap-1 text-[12px] font-bold text-taca-primary transition-colors no-underline hover:text-taca-primary-hover group"
        >
          <span>Tất cả danh mục</span>
          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
        </Link>
      </div>

      {/* Category Grid */}
      {loading ? (
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3.5 lg:grid-cols-8">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-[108px] rounded-panel border border-taca-border bg-slate-50 animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div className="mt-5">
          <AlertBanner
            variant="error"
            title="Không thể tải danh mục nổi bật"
            message={error}
            action={(
              <Button type="button" variant="outline" size="sm" onClick={() => setRetryNonce((n) => n + 1)}>
                Thử lại
              </Button>
            )}
          />
        </div>
      ) : categories.length === 0 ? (
        <div className="mt-5 py-8 text-center text-[13px] text-slate-500 space-y-3">
          <p className="m-0">Chưa có danh mục sản phẩm nào khả dụng.</p>
          <Link
            to="/search"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-taca-primary-light text-taca-primary font-bold text-[12px] no-underline hover:bg-taca-primary hover:text-white transition-colors"
          >
            <span>Khám phá tất cả sản phẩm</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3.5 lg:grid-cols-8">
          {categories.map((cat) => {
            const IconComponent = cat.icon;
            return (
              <Link
                key={cat.id}
                to={`/category/${cat.slug}`}
                className="group flex cursor-pointer flex-col items-center justify-center rounded-panel border border-taca-border bg-taca-surface p-2.5 text-center no-underline shadow-brand transition-all duration-300 hover:-translate-y-1 hover:border-taca-primary hover:bg-white hover:shadow-brand-lg sm:p-3.5"
              >
                <div className={`w-12 h-12 rounded-xl border flex items-center justify-center shadow-2xs group-hover:scale-110 transition-transform duration-300 ${cat.color}`}>
                  <IconComponent className="w-6 h-6" strokeWidth={1.75} />
                </div>
                <span className="mt-2.5 line-clamp-1 text-[12px] font-bold text-taca-text-main transition-colors group-hover:text-taca-primary">
                  {cat.name}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default FeaturedCategories;
