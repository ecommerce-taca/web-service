import { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck, Star, Search, X, SlidersHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import FilterSidebar from '../components/FilterSidebar';
import SortBar from '../components/SortBar';
import ProductCard from '../../products/components/ProductCard';
import { productApi, PRODUCTS_CATALOG } from '../../products/services/product.api';
import {
  computeDataPriceBounds,
  formatPriceFilterLabel,
  normalizePriceRange,
  resolveEffectivePriceBounds,
} from '../utils/priceRange';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { useFavorites } from '../../products/hooks/useFavorites';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUGGESTED_KEYWORDS = [
  'iPhone 16 Pro Max', 'MacBook Air M3', 'Củ sạc Anker 65W', 'Atomic Habits', 'Nồi chiên Lock&Lock', 'Tai nghe Sony WH-1000XM5'
];

const SearchPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  // URL state (giới hạn chặt theo SearchProductsQueryDto của search-service)
  const query = (searchParams.get('q') || '').slice(0, 200);
  const category = searchParams.get('category') || 'all';
  const brand = searchParams.get('brand') || '';
  const { minPrice, maxPrice } = normalizePriceRange(
    searchParams.get('minPrice'),
    searchParams.get('maxPrice')
  );
  const hasPriceFilter = minPrice !== undefined || maxPrice !== undefined;
  const priceDisplayLabel = formatPriceFilterLabel(minPrice, maxPrice);
  const sort = searchParams.get('sort') || 'popular';
  const isOfficial = searchParams.get('official') === 'true';
  const minRating = Number(searchParams.get('rating')) || 0;
  const pageSize = 20;
  const maxAllowedPage = Math.floor(10000 / pageSize);
  const parsedPage = Number(searchParams.get('page'));
  const page = Number.isFinite(parsedPage)
    ? Math.max(1, Math.min(maxAllowedPage, Math.trunc(parsedPage)))
    : 1;

  const attributeParamsEntries = [];
  searchParams.forEach((value, key) => {
    if (key.startsWith('attr_') && value) {
      attributeParamsEntries.push([key.slice(5), value]);
    }
  });
  const attributesKey = attributeParamsEntries.map(([k, v]) => `${k}=${v}`).sort().join('&');
  const selectedAttributes = Object.fromEntries(attributeParamsEntries);

  // Local state for fetched products
  const [products, setProducts] = useState([]);
  const [facets, setFacets] = useState(null);
  const [totalCount, setTotalCount] = useState(0);
  const [fetchedKey, setFetchedKey] = useState('');
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [baselinePriceState, setBaselinePriceState] = useState({ key: '', bounds: null });
  const isMock = isMockMode();
  const priceContextKey = `${query}|${category}|${brand}|${attributesKey}`;
  const requestKey = `${query}|${category}|${brand}|${minPrice ?? ''}:${maxPrice ?? ''}|${sort}|${isOfficial}|${minRating}|${page}|${attributesKey}|${retryCount}`;
  const loading = fetchedKey !== requestKey;

  // Favorites hook integration
  const { isFavorite, toggleFavorite } = useFavorites();

  // Fetch products whenever search params change
  useEffect(() => {
    const controller = new AbortController();

    const attrsObj = {};
    if (attributesKey) {
      attributesKey.split('&').forEach((pair) => {
        const idx = pair.indexOf('=');
        if (idx > 0) {
          attrsObj[pair.slice(0, idx)] = pair.slice(idx + 1);
        }
      });
    }
    const params = {
      q: query,
      category: category !== 'all' ? category : undefined,
      brand: brand || undefined,
      minPrice,
      maxPrice,
      sort,
      page,
      size: pageSize,
      attributes: Object.keys(attrsObj).length > 0 ? attrsObj : undefined,
      isOfficial: isOfficial || undefined,
      rating: minRating || undefined,
    };

    productApi.searchProducts(params, { signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted) return;
        const items = res.data?.items || [];
        const nextFacets = res?.meta?.facets || null;
        setProducts(items);
        setFacets(nextFacets);
        setTotalCount(res.data?.total || items.length);
        setError(null);

        const nextDataBounds = computeDataPriceBounds({
          facets: nextFacets,
          products: items,
          fallbackProducts: isMock && !hasPriceFilter ? PRODUCTS_CATALOG : [],
        });
        setBaselinePriceState((prev) => {
          const sameContext = prev.key === priceContextKey;
          // Keep unfiltered baseline stable while dragging/filtering price or paginating without facets
          if (sameContext && prev.bounds && (hasPriceFilter || (page > 1 && !nextFacets?.price))) {
            return prev;
          }
          if (!hasPriceFilter || !sameContext) {
            return { key: priceContextKey, bounds: nextDataBounds };
          }
          return prev;
        });

        setFetchedKey(requestKey);
      })
      .catch(err => {
        if (controller.signal.aborted || isCancellation(err) || err.name === 'AbortError' || err.code === 'ERR_CANCELED') {
          return; // Request was aborted on purpose, do not clear products or show error
        }
        console.error('Failed to search products', err);
        setProducts([]);
        setTotalCount(0);
        setError(getSafeErrorMessage(err, 'Không thể tìm kiếm sản phẩm. Vui lòng thử lại.'));
        setFetchedKey(requestKey);
      });

    return () => {
      controller.abort();
    };
  }, [query, category, brand, minPrice, maxPrice, hasPriceFilter, sort, page, isOfficial, minRating, attributesKey, retryCount, requestKey, priceContextKey, isMock]);

  const latestDataBounds = useMemo(
    () =>
      computeDataPriceBounds({
        facets,
        products,
        fallbackProducts: isMock && !hasPriceFilter ? PRODUCTS_CATALOG : [],
      }),
    [facets, products, isMock, hasPriceFilter]
  );

  const effectivePriceBounds = useMemo(
    () =>
      resolveEffectivePriceBounds({
        baselineBounds: baselinePriceState.key === priceContextKey ? baselinePriceState.bounds : null,
        dataBounds: latestDataBounds,
        selectedMin: minPrice,
        selectedMax: maxPrice,
      }),
    [baselinePriceState, priceContextKey, latestDataBounds, minPrice, maxPrice]
  );

  const priceBoundsLoading =
    loading && !(baselinePriceState.key === priceContextKey && baselinePriceState.bounds);

  // Helper to update specific param while keeping other params intact
  const updateParam = (key, value) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (value === undefined || value === null || value === '' || value === 'all' || value === false) {
        next.delete(key);
      } else {
        next.set(key, String(value));
      }
      if (key !== 'page') {
        next.delete('page');
      }
      return next;
    });
  };

  const updatePriceRange = ({ minPrice: nextMin, maxPrice: nextMax } = {}) => {
    const normalized = normalizePriceRange(nextMin, nextMax);
    const dropZeroMin = normalized.minPrice === 0 && normalized.maxPrice === undefined;
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('priceRange');
      if (normalized.minPrice === undefined || dropZeroMin) {
        next.delete('minPrice');
      } else {
        next.set('minPrice', String(normalized.minPrice));
      }
      if (normalized.maxPrice === undefined) {
        next.delete('maxPrice');
      } else {
        next.set('maxPrice', String(normalized.maxPrice));
      }
      next.delete('page');
      return next;
    });
  };

  const handleResetFilters = () => {
    setSearchParams(prev => {
      const next = new URLSearchParams();
      if (prev.get('q')) next.set('q', prev.get('q'));
      return next;
    });
  };

  useEffect(() => {
    if (!isMobileFilterOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsMobileFilterOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isMobileFilterOpen]);

  return (
    <div className="py-4 sm:py-5 flex flex-col gap-5 sm:gap-6">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-taca-text-muted">
        <Link to="/" className="text-taca-text-muted no-underline hover:text-taca-primary transition-colors">
          Trang chủ
        </Link>
        <span>/</span>
        <span className="text-taca-text-main font-bold">Tìm kiếm sản phẩm</span>
        {query && (
          <>
            <span>/</span>
            <span className="text-taca-primary font-bold break-all">"{query}"</span>
          </>
        )}
      </nav>

      {/* Page Title & Stats */}
      <div className="bg-white p-4 sm:p-5 rounded-[12px] border border-taca-border shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-[20px] sm:text-[22px] font-black text-taca-text-main m-0 mb-1 tracking-tight">
            {query ? (
              <>Kết quả tìm kiếm cho: <span className="text-taca-primary font-extrabold break-all">"{query}"</span></>
            ) : (
              'Tất cả sản phẩm trên Taca'
            )}
          </h1>
          <div className="text-[13px] text-taca-text-muted font-medium">
            Tìm thấy <span className="font-extrabold text-taca-text-main">{totalCount}</span> sản phẩm phù hợp
          </div>
        </div>

        {/* Active Filters Pills */}
        {(brand || category !== 'all' || hasPriceFilter || isOfficial || minRating > 0 || attributeParamsEntries.length > 0) && (() => {
          const matchedFacetCat = Array.isArray(facets?.categories)
            ? facets.categories.find(
                (c) => String(c.id || c.category_id || c.slug || '') === String(category)
              )
            : null;
          const categoryDisplayLabel =
            matchedFacetCat?.name ||
            matchedFacetCat?.label ||
            (UUID_PATTERN.test(category) ? 'Danh mục đã chọn' : category);
          return (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-bold text-taca-text-muted">Đang lọc:</span>
            {category !== 'all' && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-taca-primary/5 text-taca-primary border border-taca-primary/20 px-3 py-1 rounded-full">
                <span>Danh mục: {categoryDisplayLabel}</span>
                <button type="button" aria-label={`Bỏ filter danh mục ${categoryDisplayLabel}`} onClick={() => updateParam('category', 'all')} className="hover:text-taca-sale cursor-pointer flex items-center">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {brand && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-taca-primary/5 text-taca-primary border border-taca-primary/20 px-3 py-1 rounded-full">
                <span>Hãng: {brand}</span>
                <button type="button" aria-label={`Bỏ filter thương hiệu ${brand}`} onClick={() => updateParam('brand', '')} className="hover:text-taca-sale cursor-pointer flex items-center">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {hasPriceFilter && priceDisplayLabel && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-full">
                <span>Giá: {priceDisplayLabel}</span>
                <button
                  type="button"
                  aria-label={`Bỏ filter giá ${priceDisplayLabel}`}
                  onClick={() => updatePriceRange({ minPrice: undefined, maxPrice: undefined })}
                  className="hover:text-taca-sale cursor-pointer flex items-center"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {attributeParamsEntries.map(([attrKey, attrVal]) => (
              <span
                key={`attr-${attrKey}`}
                className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-1 rounded-full"
              >
                <span>{attrKey}: {attrVal}</span>
                <button
                  type="button"
                  aria-label={`Bỏ bộ lọc ${attrKey}`}
                  onClick={() => {
                    const next = new URLSearchParams(searchParams);
                    next.delete(`attr_${attrKey}`);
                    next.delete('page');
                    setSearchParams(next);
                  }}
                  className="hover:text-taca-sale cursor-pointer flex items-center"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {isOfficial && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-rose-50 text-taca-sale border border-rose-200 px-3 py-1 rounded-full">
                <ShieldCheck className="w-3.5 h-3.5 text-taca-sale" />
                <span>Mall Chính hãng</span>
                <button type="button" aria-label="Bỏ filter Mall chính hãng" onClick={() => updateParam('official', false)} className="hover:text-taca-sale cursor-pointer flex items-center">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {minRating > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-full shadow-2xs">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>Từ {minRating} sao</span>
                <button type="button" aria-label={`Bỏ filter từ ${minRating} sao`} onClick={() => updateParam('rating', 0)} className="hover:text-taca-sale cursor-pointer flex items-center">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-[12px] font-bold text-taca-sale hover:underline ml-1 cursor-pointer transition-colors"
            >
              Xóa tất cả
            </button>
          </div>
          );
        })()}
      </div>

      {/* Main Layout */}
      <div className="flex flex-col lg:flex-row gap-5 lg:gap-6 items-start">
        {/* Left Sidebar Filters */}
        <div className="hidden lg:block w-[260px] flex-shrink-0">
          <FilterSidebar
            selectedCategory={category}
            onCategoryChange={(val) => updateParam('category', val)}
            selectedBrand={brand}
            onBrandChange={(val) => updateParam('brand', val)}
            minPrice={minPrice}
            maxPrice={maxPrice}
            priceBounds={effectivePriceBounds}
            priceBoundsLoading={priceBoundsLoading}
            onPriceRangeApply={updatePriceRange}
            isOfficialOnly={isOfficial}
            onOfficialChange={(val) => updateParam('official', val)}
            minRating={minRating}
            onRatingChange={(val) => updateParam('rating', val)}
            onResetFilters={handleResetFilters}
            facets={facets}
            selectedAttributes={selectedAttributes}
            onAttributeChange={(k, v) => updateParam(`attr_${k}`, v)}
            showUnsupportedSearchFilters={isMock}
          />
        </div>

        {/* Right Content */}
        <div className="flex-1 min-w-0 w-full">
          {/* Mobile Filter Trigger */}
          <div className="lg:hidden mb-3 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setIsMobileFilterOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-taca-border text-[13px] font-bold text-taca-text-main hover:border-taca-primary hover:text-taca-primary transition-colors cursor-pointer shadow-2xs"
            >
              <SlidersHorizontal className="w-4 h-4 text-taca-primary" aria-hidden="true" />
              <span>Bộ lọc tìm kiếm</span>
            </button>
          </div>

          {/* Sorting Bar */}
          <SortBar
            currentSort={sort}
            onSortChange={(newSort) => updateParam('sort', newSort)}
            totalCount={totalCount}
          />
          
          {/* Loading Skeleton */}
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 animate-pulse">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="bg-white border border-taca-border rounded-[12px] p-3 sm:p-4 flex flex-col gap-3">
                  <div className="w-full aspect-square bg-taca-surface rounded-xl"></div>
                  <div className="h-4 bg-taca-surface rounded w-3/4"></div>
                  <div className="h-4 bg-taca-surface rounded w-1/2"></div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="bg-white border border-rose-200 rounded-[16px] px-4 py-10 sm:p-12 text-center flex flex-col items-center justify-center my-2 space-y-3">
              <p className="text-[14px] font-bold text-rose-700 m-0">{error}</p>
              <button
                type="button"
                onClick={() => {
                  setFetchedKey('');
                  setError(null);
                  setRetryCount((v) => v + 1);
                }}
                className="px-5 py-2 bg-taca-primary hover:bg-taca-primary-hover text-white font-bold text-[13px] rounded-control transition-colors cursor-pointer"
              >
                Thử lại
              </button>
            </div>
          ) : products.length > 0 ? (
            /* Products Grid */
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
              {products.map((product) => (
                <ProductCard
                  key={product.id || product.product_id}
                  product={product}
                  id={product.id || product.product_id}
                  name={product.name}
                  price={product.price}
                  originalPrice={product.originalPrice}
                  discount={product.discount}
                  image={product.image}
                  rating={product.rating}
                  soldCount={product.soldCount}
                  tags={product.tags}
                  isOfficial={product.isOfficial}
                  isFavorite={isFavorite(product.id || product.product_id)}
                  onToggleFavorite={() => toggleFavorite(product)}
                />
              ))}
            </div>
          ) : (
            /* Empty State */
            <div className="bg-white border border-dashed border-taca-border rounded-[16px] px-4 py-10 sm:p-12 text-center flex flex-col items-center justify-center my-2">
              <div className="w-16 h-16 bg-taca-primary/5 border border-taca-primary/20 rounded-[12px] flex items-center justify-center text-taca-primary mb-4">
                <Search className="w-8 h-8 text-taca-primary" strokeWidth={1.5} />
              </div>
              <h3 className="text-[18px] font-black text-taca-text-main mb-1">
                Không tìm thấy sản phẩm phù hợp
              </h3>
              <p className="text-[13px] text-taca-text-muted max-w-md mb-6 leading-relaxed">
                Rất tiếc, không có sản phẩm nào khớp với tiêu chí tìm kiếm hoặc bộ lọc hiện tại của bạn.
              </p>

              {/* Suggested keywords */}
              <div className="space-y-3 mb-6">
                <span className="text-[11px] font-bold uppercase tracking-wider text-taca-text-muted">
                  Gợi ý từ khóa tìm kiếm:
                </span>
                <div className="flex flex-wrap justify-center gap-2">
                  {SUGGESTED_KEYWORDS.map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => updateParam('q', kw)}
                      className="px-3.5 py-1.5 rounded-full bg-taca-surface hover:bg-taca-primary/5 hover:text-taca-primary text-[12px] font-semibold text-taca-text-main transition-colors cursor-pointer border border-taca-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
                    >
                      {kw}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleResetFilters}
                className="px-6 py-2.5 bg-taca-primary hover:bg-taca-primary-hover text-white rounded-xl text-[13px] font-bold shadow-sm transition-all cursor-pointer"
              >
                Xóa tất cả bộ lọc & Xem sản phẩm hot
              </button>
            </div>
          )}

          {/* Pagination */}
          {!loading && !error && totalCount > pageSize && (
            <div className="mt-6 flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => updateParam('page', page - 1)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white border border-taca-border text-[13px] font-bold text-taca-text-main hover:border-taca-primary hover:text-taca-primary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>Trang trước</span>
              </button>
              <span className="px-3 py-2 text-[13px] font-bold text-taca-text-muted">
                Trang <strong className="text-taca-text-main">{page}</strong> / {Math.max(1, Math.ceil(totalCount / pageSize))}
              </span>
              <button
                type="button"
                disabled={page >= Math.ceil(totalCount / pageSize)}
                onClick={() => updateParam('page', page + 1)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white border border-taca-border text-[13px] font-bold text-taca-text-main hover:border-taca-primary hover:text-taca-primary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>Trang sau</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {isMobileFilterOpen && (
        <div
          className="fixed inset-0 z-[120] lg:hidden flex bg-black/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Bộ lọc tìm kiếm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsMobileFilterOpen(false);
          }}
        >
          <div className="w-[300px] max-w-[85vw] bg-white h-full overflow-hidden p-4 shadow-2xl flex flex-col gap-3">
            <div className="flex items-center justify-between pb-3 border-b border-taca-border shrink-0">
              <span className="text-[15px] font-extrabold text-taca-text-main">Bộ lọc tìm kiếm</span>
              <button
                type="button"
                onClick={() => setIsMobileFilterOpen(false)}
                aria-label="Đóng bộ lọc"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto min-h-0 pr-0.5">
              <FilterSidebar
              selectedCategory={category}
              onCategoryChange={(val) => {
                updateParam('category', val);
                setIsMobileFilterOpen(false);
              }}
              selectedBrand={brand}
              onBrandChange={(val) => {
                updateParam('brand', val);
                setIsMobileFilterOpen(false);
              }}
              minPrice={minPrice}
              maxPrice={maxPrice}
              priceBounds={effectivePriceBounds}
              priceBoundsLoading={priceBoundsLoading}
              onPriceRangeApply={updatePriceRange}
              isOfficialOnly={isOfficial}
              onOfficialChange={(val) => updateParam('official', val)}
              minRating={minRating}
              onRatingChange={(val) => updateParam('rating', val)}
              onResetFilters={() => {
                handleResetFilters();
                setIsMobileFilterOpen(false);
              }}
              facets={facets}
              selectedAttributes={selectedAttributes}
              onAttributeChange={(k, v) => {
                updateParam(`attr_${k}`, v);
                setIsMobileFilterOpen(false);
              }}
              showUnsupportedSearchFilters={isMock}
              />
            </div>
            <div className="pt-3 border-t border-taca-border shrink-0 bg-white">
              <button
                type="button"
                onClick={() => setIsMobileFilterOpen(false)}
                className="w-full py-2.5 rounded-xl bg-taca-primary text-white font-bold text-[13px] shadow-xs hover:bg-taca-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 transition-colors cursor-pointer"
              >
                Xem kết quả ({totalCount})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SearchPage;
