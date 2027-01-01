import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Zap, Flame, ShieldCheck, ArrowRight } from 'lucide-react';
import { AlertBanner, Button } from '@taca/ui-components';
import ProductCard from '../../products/components/ProductCard';
import productApi from '../../products/services/product.api';
import { useFavorites } from '../../products/hooks/useFavorites';
import { getProductStatusState } from '../../products/utils/productSelection';
import { normalizeProductList } from '../../../../../../shared/utils/adapters/product.adapter';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { useRecommendations } from '../../recommendations/hooks/useRecommendations';
import { TrackedRecommendationCard } from '../../recommendations/components/RecommendationSection';

const TABS = [
  { id: 'all', label: 'Tất cả', icon: null },
  { id: 'bestseller', label: 'Bán chạy', icon: Zap },
  { id: 'deals', label: 'Giảm sâu', icon: Flame },
  { id: 'official', label: 'Chính hãng', icon: ShieldCheck },
];

const RecommendedProducts = () => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [activeTab, setActiveTab] = useState('all');
  const { isFavorite, toggleFavorite } = useFavorites();

  const {
    items: recProducts,
    loading: recLoading,
    isRefreshing: recRefreshing,
    error: recError,
    meta: recMeta,
    retry: retryRecommendations,
  } = useRecommendations({
    placement: 'HOME',
    limit: 15,
  });

  const usingRecommendations = !recError && recProducts.length > 0;
  const shouldLoadCatalogFallback = !recLoading && (Boolean(recError) || recProducts.length === 0);

  useEffect(() => {
    if (!shouldLoadCatalogFallback) return undefined;
    const controller = new AbortController();
    setLoading(true);
    productApi.getProducts({ size: 15 }, { signal: controller.signal })
      .then((res) => {
        const items = res?.data?.items || res?.data || [];
        const normalized = normalizeProductList(Array.isArray(items) ? items : []).filter((p) => {
          const state = getProductStatusState(p);
          return state !== 'UNAVAILABLE' && state !== 'UNKNOWN';
        });
        setProducts(normalized);
        setError('');
      })
      .catch((err) => {
        if (isCancellation(err) || err.name === 'AbortError' || err.code === 'ERR_CANCELED') return;
        console.error('Error loading home products:', err);
        setProducts([]);
        setError(getSafeErrorMessage(err, 'Không thể tải danh sách sản phẩm gợi ý.'));
      })
      .finally(() => {
        setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [shouldLoadCatalogFallback, retryCount]);

  const effectiveProducts = usingRecommendations ? recProducts : products;
  const isSectionLoading = (recLoading && recProducts.length === 0) || (shouldLoadCatalogFallback && loading);

  const filteredProducts = useMemo(() => {
    if (activeTab === 'bestseller') {
      return [...effectiveProducts].sort((a, b) => (b.soldCount || 0) - (a.soldCount || 0));
    }
    if (activeTab === 'deals') {
      return effectiveProducts.filter((p) => {
        const computedDiscount =
          p.originalPrice > p.price && p.price > 0
            ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100)
            : 0;
        return (p.discount || computedDiscount) > 15 || p.isFlashSale;
      });
    }
    if (activeTab === 'official') {
      return effectiveProducts.filter((p) => p.isOfficial || p.shop_projection?.is_official);
    }
    return effectiveProducts;
  }, [effectiveProducts, activeTab]);

  return (
    <section className="relative rounded-panel border border-taca-border bg-white p-4 shadow-brand sm:p-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-control border border-taca-border bg-taca-primary-light text-sm font-extrabold text-taca-primary shadow-brand">
            <Sparkles className="w-4 h-4" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[18px] font-black text-slate-900 uppercase tracking-tight m-0">
                {usingRecommendations ? 'DÀNH RIÊNG CHO BẠN' : 'GỢI Ý HÔM NAY DÀNH CHO BẠN'}
              </h2>
              {recRefreshing && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-taca-primary-light px-2.5 py-0.5 text-[11px] font-semibold text-taca-primary">
                  <span className="h-1.5 w-1.5 rounded-full bg-taca-primary animate-pulse" />
                  Đang cập nhật
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 m-0 font-medium">
              {usingRecommendations
                ? 'Sản phẩm được đề xuất dựa trên xu hướng và mức độ phù hợp với bạn'
                : 'Sản phẩm nổi bật từ danh mục Taca'}
            </p>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {TABS.map((tab) => {
            const IconComponent = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-xl text-[12px] font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-taca-primary text-white shadow-xs'
                    : 'bg-taca-surface text-taca-text-muted hover:bg-taca-primary-light hover:text-taca-primary'
                }`}
              >
                {IconComponent && (
                  <IconComponent className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                )}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Products Grid */}
      {isSectionLoading ? (
        <div className={`mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 transition-opacity duration-200 ${recRefreshing ? "opacity-80" : "opacity-100"}`}>
          {[...Array(10)].map((_, i) => (
            <div key={i} className="h-64 animate-pulse rounded-panel border border-taca-border bg-taca-surface" />
          ))}
        </div>
      ) : !usingRecommendations && error ? (
        <div className="mt-5">
          <AlertBanner
            variant="error"
            title="Không thể tải sản phẩm gợi ý"
            message={error}
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setLoading(true);
                  setError('');
                  retryRecommendations();
                  setRetryCount((v) => v + 1);
                }}
              >
                Thử lại
              </Button>
            }
          />
        </div>
      ) : filteredProducts.length > 0 ? (
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5">
          {filteredProducts.slice(0, 10).map((product) => {
            const productId = product.id || product.product_id;
            if (usingRecommendations) {
              return (
                <TrackedRecommendationCard
                  key={productId}
                  product={product}
                  placement="HOME"
                  requestId={recMeta.requestId}
                  isFavorite={isFavorite(productId)}
                  onToggleFavorite={() => toggleFavorite(product)}
                />
              );
            }
            return (
              <ProductCard
                key={productId}
                product={product}
                isFavorite={isFavorite(productId)}
                onToggleFavorite={() => toggleFavorite(product)}
              />
            );
          })}
        </div>
      ) : (
        <div className="py-12 text-center text-slate-400 text-sm">
          Không có sản phẩm nào trong mục này.
        </div>
      )}

      {/* View More Button */}
      <div className="pt-8 text-center">
        <Link
          to="/search"
          className="inline-flex items-center gap-2 rounded-control border border-taca-border bg-taca-surface px-8 py-3 text-[13px] font-bold text-taca-text-main no-underline shadow-brand transition-all hover:bg-taca-primary-light hover:text-taca-primary hover:shadow-brand"
        >
          <span>Xem thêm nhiều sản phẩm khác</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
};

export default RecommendedProducts;
