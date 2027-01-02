import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import ProductPurchase from '../components/ProductPurchase';
import ProductShopCard from '../components/ProductShopCard';
import ProductContentTabs from '../components/ProductContentTabs';
import ProductReviews from '../components/ProductReviews';
import RecommendationSection from '../../recommendations/components/RecommendationSection';
import { trackProductView } from '../../recommendations/utils/telemetryTracker';
import { productApi } from '../services/product.api';
import { useFavorites } from '../hooks/useFavorites';
import { resolveActiveSku } from '../utils/productSelection';
import { normalizeProduct } from '../../../../../../shared/utils/adapters/product.adapter';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const STOCK_REFETCH_THROTTLE_MS = 3000;

const ProductDetailPage = () => {
  const { id } = useParams();
  const { isFavorite, toggleFavorite } = useFavorites();
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshingStock, setRefreshingStock] = useState(false);
  const [error, setError] = useState(null);
  const abortControllerRef = useRef(null);
  const isMountedRef = useRef(true);
  const lastFetchAtRef = useRef(0);

  const fetchProduct = useCallback((targetId, { silent = false } = {}) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    lastFetchAtRef.current = Date.now();

    if (silent) {
      setRefreshingStock(true);
    } else {
      setLoading(true);
      setError(null);
    }

    productApi.getProductById(targetId, { signal: controller.signal })
      .then(res => {
        if (!isMountedRef.current || controller.signal.aborted) return;
        const raw = res?.data?.data || res?.data || res;
        const normalized = normalizeProduct(raw);
        setProduct(normalized);
        setLoading(false);
        setRefreshingStock(false);
      })
      .catch(err => {
        if (!isMountedRef.current || controller.signal.aborted || isCancellation(err)) return;
        if (silent) {
          // Keep existing product UI intact on silent stock refresh failure
          setRefreshingStock(false);
          return;
        }
        console.error('Failed to load product detail', err);
        setProduct(null);
        setError(getSafeErrorMessage(err, 'Không thể tải thông tin sản phẩm. Vui lòng thử lại!'));
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    fetchProduct(id);
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, [id, fetchProduct]);

  useEffect(() => {
    const maybeSilentRefetch = (force = false) => {
      if (!force && Date.now() - lastFetchAtRef.current < STOCK_REFETCH_THROTTLE_MS) return;
      fetchProduct(id, { silent: true });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        maybeSilentRefetch(false);
      }
    };
    const handleWindowFocus = () => maybeSilentRefetch(false);
    const handleInventoryChanged = () => maybeSilentRefetch(true);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('taca:inventory-changed', handleInventoryChanged);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('taca:inventory-changed', handleInventoryChanged);
    };
  }, [id, fetchProduct]);

  const defaultActiveSku = product?.skus?.length
    ? resolveActiveSku(product.skus, {}, [], product)
    : null;
  const primarySkuId = String(
    defaultActiveSku?.sku_id || defaultActiveSku?.id || product?.id || ''
  ).trim();
  const productCategoryId = String(
    product?.primary_category_id || product?.category_id || ''
  ).trim();
  const productShopId = String(
    product?.shop_id || product?.shop?.shop_id || product?.shop?.id || ''
  ).trim();

  useEffect(() => {
    if (!product?.id) return;
    trackProductView({
      skuId: primarySkuId || product.id,
      productId: String(product.id),
      categoryId: productCategoryId,
      shopId: productShopId,
    });
  }, [product?.id, primarySkuId, productCategoryId, productShopId]);

  if (loading) {
    return (
      <div className="py-6 sm:py-8 animate-pulse" aria-label="Đang tải thông tin sản phẩm">
        <div className="h-4 bg-taca-border rounded-control w-1/3 max-w-[220px] mb-5"></div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-brand-8">
          <div className="lg:col-span-5 aspect-square lg:h-[480px] lg:aspect-auto bg-taca-border rounded-card"></div>
          <div className="lg:col-span-7 flex flex-col gap-4 rounded-card border border-taca-border bg-white p-4 sm:p-6">
            <div className="h-7 bg-taca-border rounded-control w-3/4"></div>
            <div className="h-5 bg-taca-border rounded-control w-2/5"></div>
            <div className="h-16 bg-taca-surface rounded-card w-full"></div>
            <div className="h-24 bg-taca-surface rounded-card w-full"></div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="py-16 text-center">
        <h2 className="text-xl font-bold text-gray-800 mb-2">{error || 'Không tìm thấy sản phẩm'}</h2>
        <div className="flex items-center justify-center gap-4 mt-4">
          <button
            type="button"
            onClick={() => fetchProduct(id)}
            className="px-4 py-2 bg-taca-primary text-white rounded-lg font-medium hover:bg-taca-primary-dark transition-colors cursor-pointer text-sm"
          >
            Thử lại
          </button>
          <Link to="/" className="text-taca-primary font-medium hover:underline text-sm">
            Quay lại trang chủ
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="py-4 sm:py-6 flex flex-col gap-5 sm:gap-brand-6">
      {/* Breadcrumb */}
      <nav className="flex min-w-0 max-w-full items-center gap-1 text-[12px] sm:text-[13px] text-taca-text-muted overflow-hidden" aria-label="Breadcrumb">
        <Link to="/" className="text-taca-text-muted hover:text-taca-primary transition-colors shrink-0">Trang chủ</Link>
        <span className="shrink-0">/</span>
        <Link
          to={product.primary_category_id ? `/category/${product.primary_category_id}` : '/search'}
          className="text-taca-text-muted hover:text-taca-primary transition-colors shrink-0 max-w-[120px] sm:max-w-none truncate"
        >
          {product.category_name || 'Danh mục sản phẩm'}
        </Link>
        <span className="shrink-0">/</span>
        <span className="text-taca-text-main font-semibold min-w-0 truncate">{product.title || product.name}</span>
      </nav>

      <div className="flex flex-col gap-5 sm:gap-brand-6">
        {/* Product Purchase (Gallery & Info) */}
        <ProductPurchase 
          key={product.id}
          product={product} 
          isFavorite={isFavorite(product.id)}
          onToggleFavorite={() => toggleFavorite(product)}
          onRefreshStock={() => fetchProduct(id, { silent: true })}
          refreshingStock={refreshingStock}
        />
        
        {/* Shop Card */}
        {product.shop && <ProductShopCard shop={product.shop} />}
        
        {/* Content Tabs */}
        <ProductContentTabs 
          description={product.description} 
          reviewCount={product.reviewCount}
          brand={product.brand}
          attributes={product.attributes?.length ? product.attributes : product.attribute_definitions}
        />

        {/* Ratings & Comments */}
        <ProductReviews 
          productId={product.id || id}
          rating={product.rating} 
          reviewCount={product.reviewCount} 
        />

        {/* Related Recommendations (PDP) */}
        <RecommendationSection
          placement="PDP"
          title="Có thể bạn sẽ thích"
          subtitle="Gợi ý sản phẩm liên quan dựa trên sản phẩm bạn đang xem"
          seedSku={primarySkuId}
          excludeProductIds={[String(product.id || id)]}
          excludeSkuIds={(product.skus || []).map((s) => String(s?.sku_id || s?.id || '')).filter(Boolean)}
          limit={10}
        />
      </div>
    </div>
  );
};

export default ProductDetailPage;
