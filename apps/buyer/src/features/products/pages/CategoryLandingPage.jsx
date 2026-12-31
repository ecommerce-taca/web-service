import { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, Link, useSearchParams, useNavigate } from 'react-router-dom';
import {
  Flame,
  Zap,
  Sparkles,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Smartphone,
  Laptop,
  Utensils,
  Shirt,
  BookOpen,
  Layers,
  ArrowRight,
  ShieldCheck,
  SlidersHorizontal,
  X,
  Star,
} from 'lucide-react';
import ProductCard from '../components/ProductCard';
import FilterSidebar from '../../search/components/FilterSidebar';
import {
  computeDataPriceBounds,
  formatPriceFilterLabel,
  normalizePriceRange,
  resolveEffectivePriceBounds,
} from '../../search/utils/priceRange';
import { productApi, PRODUCTS_CATALOG } from '../services/product.api';
import { normalizeProductList } from '../../../../../../shared/utils/adapters/product.adapter';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { useFavorites } from '../hooks/useFavorites';

import {
  CATEGORY_UUID_REGEX as UUID_REGEX,
  extractCategoryNodes,
  findCategoryInTree,
  resolveCategoryResolution,
} from '../utils/categoryHelpers';

const USE_CASES = [
  'Chụp ảnh đẹp', 'Gaming & Đồ họa', 'Pin trâu', 'Học tập & Văn phòng', '5G Siêu tốc', 'Gập cao cấp'
];

const BRANDS = [
  'Apple', 'Samsung', 'Xiaomi', 'OPPO', 'vivo', 'Sony', 'Anker'
];

const CHIPS = [
  { id: 'newest', label: 'Mới nhất', icon: Sparkles },
  { id: 'price-asc', label: 'Giá thấp đến cao', icon: ArrowUp },
  { id: 'price-desc', label: 'Giá cao đến thấp', icon: ArrowDown },
  { id: 'popular', label: 'Phổ biến', icon: Flame, mockOnly: true },
  { id: 'sales', label: 'Bán chạy', icon: Zap, mockOnly: true },
];

const CATEGORY_THEMES = {
  'dien-thoai': {
    title: 'ĐIỆN THOẠI & PHỤ KIỆN CHÍNH HÃNG',
    subtitle: 'Apple, Samsung, Xiaomi, OPPO · Trả góp 0% · Giao nhanh 2H',
    bgGradient: 'from-[#F4F8FF] via-[#EEF5FF] to-white',
    icon: Smartphone,
  },
  'laptop': {
    title: 'LAPTOP & MÁY TÍNH XÁCH TAY',
    subtitle: 'MacBook, Dell, Asus, Lenovo · Hiệu năng vượt trội · Bảo hành 24T',
    bgGradient: 'from-[#F4F8FF] via-[#EEF5FF] to-white',
    icon: Laptop,
  },
  'gia-dung': {
    title: 'GIA DỤNG & NHÀ BẾP THÔNG MINH',
    subtitle: 'Lock&Lock, Philips, Tefal · Tiện nghi cuộc sống gia đình',
    bgGradient: 'from-[#F4F8FF] via-[#F7FBFA] to-white',
    icon: Utensils,
  },
  'thoi-trang': {
    title: 'THỜI TRANG & PHỤ KIỆN XUÂN HÈ',
    subtitle: 'Quần áo, Giày dép, Túi xách · Xu hướng mới nhất 2026',
    bgGradient: 'from-[#FFF7F8] via-[#FFF9F7] to-white',
    icon: Shirt,
  },
  'nha-sach': {
    title: 'NHÀ SÁCH & VĂN PHÒNG PHẨM',
    subtitle: 'Sách kinh tế, Kỹ năng sống, Văn học · Tuyển chọn tinh hoa tri thức',
    bgGradient: 'from-[#FFF9ED] via-[#FFFBF4] to-white',
    icon: BookOpen,
  },
};

const CategoryLandingPage = () => {
  const { categorySlug, subCategorySlug } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const brand = searchParams.get('brand') || '';
  const { minPrice, maxPrice } = normalizePriceRange(
    searchParams.get('minPrice'),
    searchParams.get('maxPrice')
  );
  const hasPriceFilter = minPrice !== undefined || maxPrice !== undefined;
  const priceDisplayLabel = formatPriceFilterLabel(minPrice, maxPrice);
  const isOfficial = searchParams.get('official') === 'true';
  const minRating = Number(searchParams.get('rating')) || 0;
  const parsedPage = Number(searchParams.get('page'));
  const currentPage = Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.trunc(parsedPage) : 1;

  const [products, setProducts] = useState([]);
  const [facets, setFacets] = useState(null);
  const [totalProducts, setTotalProducts] = useState(0);
  const [categoryInfo, setCategoryInfo] = useState(null);
  const [categoryNotFound, setCategoryNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [activeChip, setActiveChip] = useState(() => (isMockMode() ? 'popular' : 'newest'));
  const [baselinePriceState, setBaselinePriceState] = useState({ key: '', bounds: null });
  const resolvedCategoryRef = useRef({ target: null, id: null, info: null });
  const priceContextKey = `${categorySlug || ''}|${subCategorySlug || ''}|${brand}|${isOfficial}|${minRating}`;

  const updateParam = (key, value) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (value === undefined || value === null || value === '' || value === 'all' || value === false || value === 0) {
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
    setSearchParams(new URLSearchParams());
  };

  const handleCategoryChange = (newCatId) => {
    if (newCatId === 'all') {
      navigate('/search');
    } else {
      navigate(`/category/${newCatId}`);
    }
  };

  const rawTargetSlug = subCategorySlug || categorySlug || 'all';
  const currentTheme =
    CATEGORY_THEMES[rawTargetSlug] ||
    CATEGORY_THEMES[categorySlug] ||
    CATEGORY_THEMES[categoryInfo?.id] ||
    (rawTargetSlug === 'all'
      ? {
          title: 'TẤT CẢ SẢN PHẨM',
          subtitle: 'Khám phá toàn bộ sản phẩm chính hãng trên Taca',
          bgGradient: 'from-[#F4F8FF] via-[#EEF5FF] to-white',
          icon: Layers,
        }
      : {
          title: 'DANH MỤC SẢN PHẨM',
          subtitle: 'Cam kết 100% hàng thật · Ưu đãi độc quyền hôm nay',
          bgGradient: 'from-[#F4F8FF] via-[#EEF5FF] to-white',
          icon: Layers,
        });
  const ThemeIcon = currentTheme.icon;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const rawTarget = subCategorySlug || categorySlug || 'all';

    const loadCategoryAndProducts = async () => {
      const mockActive = isMockMode();
      setLoading(true);
      setError(null);
      setCategoryNotFound(false);

      let resolvedCatObj = null;
      let lookupFailed = false;
      let lookupErrorMessage = '';

      if (rawTarget !== 'all') {
        if (
          resolvedCategoryRef.current.target === rawTarget &&
          resolvedCategoryRef.current.isMock === mockActive &&
          resolvedCategoryRef.current.info
        ) {
          resolvedCatObj = resolvedCategoryRef.current.info;
        } else {
          if (UUID_REGEX.test(rawTarget)) {
            try {
              const catRes = await productApi.getCategoryById(rawTarget, { signal });
              resolvedCatObj = catRes?.data || null;
            } catch (err) {
              if (signal.aborted || isCancellation(err)) return;
              const status = err?.status ?? err?.response?.status;
              if (status === 404) {
                resolvedCatObj = null;
              } else {
                lookupFailed = true;
                lookupErrorMessage = getSafeErrorMessage(err, 'Không thể tải thông tin danh mục.');
                console.warn('[CategoryLandingPage] Lỗi lấy thông tin danh mục:', err);
              }
            }
          } else {
            try {
              const treeRes = await productApi.getCategories();
              const tree = extractCategoryNodes(treeRes);
              resolvedCatObj = findCategoryInTree(tree, rawTarget);
            } catch (err) {
              if (signal.aborted || isCancellation(err)) return;
              lookupFailed = true;
              lookupErrorMessage = getSafeErrorMessage(err, 'Không thể tải thông tin danh mục.');
              console.warn('[CategoryLandingPage] Lỗi tra cứu danh mục từ slug:', err);
            }
          }
          if (signal.aborted) return;
          if (!lookupFailed && resolvedCatObj) {
            resolvedCategoryRef.current = {
              target: rawTarget,
              isMock: mockActive,
              id: resolvedCatObj.category_id || resolvedCatObj.id || rawTarget,
              info: resolvedCatObj,
            };
          } else if (resolvedCategoryRef.current.target === rawTarget) {
            resolvedCategoryRef.current = { target: null, isMock: mockActive, id: null, info: null };
          }
        }
      }

      if (signal.aborted) return;

      const resolution = resolveCategoryResolution({
        rawTarget,
        matchedCategory: resolvedCatObj,
        isMock: mockActive,
        lookupFailed,
      });

      setCategoryInfo(resolution.resolvedCatObj);

      if (resolution.categoryNotFound) {
        setProducts([]);
        setFacets(null);
        setTotalProducts(0);
        setCategoryNotFound(true);
        setError(null);
        setLoading(false);
        return;
      }

      if (!resolution.shouldFetchProducts) {
        setProducts([]);
        setFacets(null);
        setTotalProducts(0);
        setCategoryNotFound(false);
        setError(lookupErrorMessage || 'Không thể tải thông tin danh mục.');
        setLoading(false);
        return;
      }

      const resolvedCatId = resolution.resolvedCatId;
      const validLiveCategoryId =
        resolvedCatId !== 'all' && UUID_REGEX.test(String(resolvedCatId)) ? String(resolvedCatId) : undefined;
      const useSearchService = !mockActive && (Boolean(brand) || activeChip === 'rating_desc');
      try {
        const res = useSearchService
          ? await productApi.searchProducts(
              {
                category: validLiveCategoryId,
                brand: brand || undefined,
                minPrice,
                maxPrice,
                sort: activeChip,
                page: currentPage,
                size: 16,
              },
              { signal }
            )
          : await productApi.getProducts(
              {
                category_id: validLiveCategoryId,
                category: mockActive && resolvedCatId !== 'all' ? resolvedCatId : undefined,
                brand: brand || undefined,
                minPrice,
                maxPrice,
                isOfficial: mockActive ? isOfficial || undefined : undefined,
                rating: mockActive ? minRating || undefined : undefined,
                sort: activeChip,
                page: currentPage,
                size: 16,
              },
              { signal }
            );
        if (signal.aborted) return;
        const rawList = Array.isArray(res?.data) ? res.data : (res?.data?.items || []);
        const normalizedList = useSearchService ? rawList : normalizeProductList(rawList);
        const nextFacets = res?.meta?.facets || null;
        const total = Number(res?.meta?.total ?? res?.data?.total ?? rawList.length);
        setTotalProducts(Number.isFinite(total) ? total : rawList.length);
        setProducts(normalizedList);
        setFacets(nextFacets);

        const nextDataBounds = computeDataPriceBounds({
          facets: nextFacets,
          products: normalizedList,
          fallbackProducts: mockActive && !hasPriceFilter ? PRODUCTS_CATALOG : [],
        });
        setBaselinePriceState((prev) => {
          const sameContext = prev.key === priceContextKey;
          if (sameContext && prev.bounds && (hasPriceFilter || currentPage > 1)) {
            return prev;
          }
          if (!hasPriceFilter || !sameContext) {
            return { key: priceContextKey, bounds: nextDataBounds };
          }
          return prev;
        });

        setError(null);
        setLoading(false);
      } catch (err) {
        if (signal.aborted || isCancellation(err)) return;
        setProducts([]);
        setFacets(null);
        setTotalProducts(0);
        setError(getSafeErrorMessage(err, 'Không thể tải danh sách sản phẩm trong danh mục.'));
        setLoading(false);
      }
    };

    loadCategoryAndProducts();

    return () => {
      controller.abort();
    };
  }, [categorySlug, subCategorySlug, brand, minPrice, maxPrice, hasPriceFilter, isOfficial, minRating, activeChip, currentPage, retryCount, priceContextKey]);
  
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const { isFavorite, toggleFavorite } = useFavorites();

  useEffect(() => {
    if (!isMobileFilterOpen || typeof document === 'undefined') return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isMobileFilterOpen]);

  const isMock = isMockMode();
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

  const filteredProducts = isMock
    ? products.filter((product) => {
        if (brand && String(product.brand || '').toLowerCase() !== brand.toLowerCase()) {
          return false;
        }
        if (isOfficial && !product.isOfficial) {
          return false;
        }
        if (minRating > 0 && Number(product.rating || 0) < minRating) {
          return false;
        }
        return true;
      })
    : products;

  return (
    <div className="py-4 sm:py-6 flex flex-col gap-brand-6">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-taca-text-muted">
        <Link to="/" className="text-taca-text-muted no-underline hover:text-taca-primary transition-colors">
          Trang chủ
        </Link>
        <span>/</span>
        <Link to="/category" className="text-taca-text-muted no-underline hover:text-taca-primary transition-colors">
          Danh mục
        </Link>
        <span>/</span>
        <span className="text-taca-text-main font-bold">
          {loading
            ? 'Đang tải...'
            : categoryNotFound
              ? 'Không tìm thấy danh mục'
              : categoryInfo?.name || (rawTargetSlug === 'all' ? 'Tất cả sản phẩm' : currentTheme.title)}
        </span>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Sidebar Filters */}
        <div className="hidden lg:block w-[250px] flex-shrink-0">
          <FilterSidebar 
            selectedCategory={categorySlug || 'dien-thoai'}
            onCategoryChange={handleCategoryChange}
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
            showUnsupportedSearchFilters={isMock}
          />
        </div>

        {/* Main Content */}
        <div className="flex-1 flex flex-col gap-6 min-w-0 w-full">
          {/* Category Hero Banner */}
          <div className={`w-full min-h-[220px] bg-gradient-to-r ${currentTheme.bgGradient} rounded-panel p-5 sm:p-8 flex flex-col sm:flex-row items-center justify-between overflow-hidden relative shadow-brand border border-taca-border`}>
            <div className="flex flex-col gap-2.5 z-10 max-w-xl">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-pill bg-white text-taca-primary text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1.5 border border-taca-border">
                  <ShieldCheck className="w-3.5 h-3.5 text-taca-primary" />
                  CHÍNH HÃNG 100%
                </span>
                <span className="px-2.5 py-1 rounded-pill bg-taca-warning text-white text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 fill-white" />
                  FREESHIP 0Đ
                </span>
              </div>

              <h1 className="text-taca-text-main text-[26px] sm:text-[32px] font-black uppercase m-0 leading-tight tracking-tight">
                {loading ? (
                  <span
                    className="inline-block h-8 sm:h-9 w-56 sm:w-72 max-w-full rounded bg-slate-200/80 animate-pulse align-middle"
                    aria-label="Đang tải danh mục"
                  />
                ) : categoryNotFound ? (
                  'Không tìm thấy danh mục'
                ) : (
                  categoryInfo?.name || currentTheme.title
                )}
              </h1>

              <p className="text-taca-text-muted text-[13px] font-medium leading-relaxed m-0">
                {loading
                  ? ''
                  : categoryNotFound
                    ? 'Danh mục bạn đang tìm không tồn tại hoặc đã bị thay đổi.'
                    : currentTheme.subtitle}
              </p>

              <div className="pt-2">
                <Link
                  to="/search?q=deal"
                  className="inline-flex items-center gap-2 bg-taca-primary text-white font-extrabold text-[12px] px-6 py-2.5 rounded-control hover:bg-taca-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 transition-colors shadow-brand no-underline w-fit cursor-pointer group"
                >
                  <span>Khám phá Deal Hôm Nay</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </Link>
              </div>
            </div>

            {/* Icon Graphic */}
            <div className="hidden md:flex w-28 h-28 rounded-panel bg-white/80 border border-taca-border items-center justify-center shadow-brand text-taca-primary">
              <ThemeIcon className="w-14 h-14 text-taca-primary" strokeWidth={1.5} />
            </div>
          </div>

          {/* Nhu cầu sử dụng & Thương hiệu (chỉ hiển thị chip demo ở Mock mode) */}
          {isMock && (
          <div className="bg-white p-4 sm:p-5 rounded-card border border-taca-border shadow-brand space-y-4">
            {/* Nhu cầu sử dụng */}
            <div>
              <div className="text-[12px] font-extrabold text-taca-text-muted uppercase tracking-wider mb-2">
                Nhu cầu sử dụng nổi bật
              </div>
              <div className="flex flex-wrap gap-2">
                {USE_CASES.map(useCase => (
                  <Link
                    key={useCase}
                    to={`/search?q=${encodeURIComponent(useCase)}`}
                    className="px-3.5 py-1.5 bg-taca-surface hover:bg-taca-primary-light border border-taca-border hover:border-taca-primary/40 rounded-control text-[12px] text-taca-text-main hover:text-taca-primary font-semibold transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
                  >
                    {useCase}
                  </Link>
                ))}
              </div>
            </div>

            {/* Thương hiệu */}
            <div>
              <div className="text-[12px] font-extrabold text-taca-text-muted uppercase tracking-wider mb-2">
                Thương hiệu hàng đầu
              </div>
              <div className="flex flex-wrap gap-2">
                {BRANDS.map(brand => (
                  <Link
                    key={brand}
                    to={`/search?brand=${brand}`}
                    className="px-4 py-1.5 bg-white hover:bg-taca-primary-light border border-taca-border hover:border-taca-primary/40 rounded-control text-[12px] font-bold text-taca-text-main hover:text-taca-primary transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
                  >
                    {brand}
                  </Link>
                ))}
              </div>
            </div>
          </div>
          )}

          {/* Section: Danh sách sản phẩm */}
          <div className="space-y-4">
            {/* Header: Sắp xếp theo chip & Nút mở lọc trên mobile */}
            <div className="bg-white p-3 sm:p-4 rounded-card border border-taca-border shadow-brand flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-extrabold text-taca-text-main">
                  Sản phẩm trong ngành ({totalProducts})
                </span>
                <button
                  type="button"
                  onClick={() => setIsMobileFilterOpen(true)}
                  className="lg:hidden px-3 py-1.5 text-[12px] rounded-control font-bold transition-colors cursor-pointer flex items-center gap-1.5 bg-taca-primary-light text-taca-primary hover:bg-taca-primary/10 border border-taca-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Bộ lọc</span>
                </button>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {CHIPS.filter((chip) => isMock || !chip.mockOnly).map(chip => {
                  const ChipIcon = chip.icon;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => {
                        setActiveChip(chip.id);
                        if (currentPage > 1) updateParam('page', 1);
                      }}
                      className={`px-3 py-1.5 text-[12px] rounded-control font-bold transition-colors cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 ${
                        activeChip === chip.id 
                          ? 'bg-taca-primary text-white shadow-xs' 
                          : 'bg-taca-surface text-taca-text-muted hover:bg-taca-primary-light hover:text-taca-primary border border-transparent hover:border-taca-primary/20'
                      }`}
                    >
                      <ChipIcon className={`w-3.5 h-3.5 ${activeChip === chip.id ? 'text-white' : 'text-taca-text-muted'}`} />
                      <span>{chip.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Filters Badges */}
            {(brand || hasPriceFilter || isOfficial || minRating > 0) && (
              <div className="flex flex-wrap items-center gap-2 p-3 bg-white rounded-control border border-taca-border shadow-brand">
                <span className="text-[12px] font-bold text-taca-text-muted">Đang lọc:</span>
                {brand && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-taca-primary-light text-taca-primary border border-taca-primary/20 px-3 py-1 rounded-pill">
                    <span>Hãng: {brand}</span>
                    <button type="button" onClick={() => updateParam('brand', '')} className="hover:text-rose-600 cursor-pointer flex items-center bg-transparent border-none p-0">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {hasPriceFilter && priceDisplayLabel && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-full shadow-2xs">
                    <span>Giá: {priceDisplayLabel}</span>
                    <button
                      type="button"
                      aria-label="Bỏ lọc khoảng giá"
                      onClick={() => updatePriceRange({ minPrice: undefined, maxPrice: undefined })}
                      className="hover:text-rose-600 cursor-pointer flex items-center bg-transparent border-none p-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {isOfficial && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-taca-primary-light text-taca-primary border border-taca-primary/20 px-3 py-1 rounded-pill">
                    <ShieldCheck className="w-3.5 h-3.5 text-taca-primary" />
                    <span>Mall Chính hãng</span>
                    <button type="button" onClick={() => updateParam('official', false)} className="hover:text-rose-600 cursor-pointer flex items-center bg-transparent border-none p-0">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {minRating > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-full shadow-2xs">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    <span>Từ {minRating} sao</span>
                    <button type="button" onClick={() => updateParam('rating', 0)} className="hover:text-rose-600 cursor-pointer flex items-center bg-transparent border-none p-0">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="text-[12px] font-bold text-rose-600 hover:text-rose-700 hover:underline ml-1 cursor-pointer transition-colors bg-transparent border-none p-0"
                >
                  Xóa tất cả
                </button>
              </div>
            )}

            {/* Product Grid */}
            {loading ? (
              <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 animate-pulse">
                {[...Array(8)].map((_, i) => (
                  <div key={i} className="bg-white border border-taca-border rounded-card p-4 flex flex-col gap-3 shadow-brand">
                    <div className="w-full aspect-square bg-taca-surface rounded-control"></div>
                    <div className="h-4 bg-taca-surface rounded w-3/4"></div>
                    <div className="h-4 bg-taca-surface rounded w-1/2"></div>
                  </div>
                ))}
              </div>
            ) : categoryNotFound ? (
              <div className="text-center py-12 px-4 text-taca-text-muted bg-white rounded-card border border-dashed border-taca-border space-y-3">
                <p className="m-0 text-[15px] font-bold text-taca-text-main">
                  Không tìm thấy danh mục
                </p>
                <p className="m-0 text-[13px] text-taca-text-muted">
                  Danh mục bạn truy cập không tồn tại hoặc đã ngừng kinh doanh.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <Link
                    to="/"
                    className="px-4 py-2 rounded-control border border-taca-border bg-white text-taca-text-main hover:border-taca-primary hover:text-taca-primary text-[13px] font-bold no-underline transition-colors"
                  >
                    Về trang chủ
                  </Link>
                  <Link
                    to="/category/all"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-taca-primary text-white hover:bg-taca-primary-hover text-[13px] font-bold no-underline transition-colors"
                  >
                    <span>Xem tất cả sản phẩm</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            ) : error ? (
              <div className="text-center py-12 bg-white rounded-card border border-rose-200 space-y-3">
                <p className="text-[14px] font-bold text-rose-700 m-0">{error}</p>
                <button
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    setError(null);
                    setRetryCount((v) => v + 1);
                  }}
                  className="px-5 py-2 bg-taca-primary hover:bg-taca-primary-hover text-white font-bold text-[13px] rounded-control transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : filteredProducts.length > 0 ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {filteredProducts.map(product => (
                    <ProductCard
                      key={product.id || product.product_id}
                      product={product}
                      id={product.id || product.product_id}
                      name={product.name}
                      price={product.price}
                      originalPrice={product.originalPrice}
                      discount={product.discount}
                      isOfficial={product.isOfficial}
                      image={product.image}
                      rating={product.rating}
                      soldCount={product.soldCount}
                      tags={product.tags}
                      isFavorite={isFavorite(product.id || product.product_id)}
                      onToggleFavorite={() => toggleFavorite(product)}
                    />
                  ))}
                </div>
                {totalProducts > 16 && (
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => updateParam('page', Math.max(1, currentPage - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-control border border-taca-border bg-white text-[12px] font-bold text-taca-text-main hover:border-taca-primary disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                      <span>Trang trước</span>
                    </button>
                    <span className="text-[12px] font-semibold text-taca-text-muted">
                      Trang {currentPage} / {Math.max(1, Math.ceil(totalProducts / 16))}
                    </span>
                    <button
                      type="button"
                      disabled={currentPage >= Math.ceil(totalProducts / 16)}
                      onClick={() => updateParam('page', currentPage + 1)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-control border border-taca-border bg-white text-[12px] font-bold text-taca-text-main hover:border-taca-primary disabled:opacity-40 cursor-pointer"
                    >
                      <span>Trang sau</span>
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center py-12 px-4 text-taca-text-muted bg-white rounded-card border border-dashed border-taca-border space-y-3">
                <p className="m-0 text-[14px] font-medium">
                  Chưa có sản phẩm nào phù hợp trong danh mục này.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  {(brand || hasPriceFilter || isOfficial || minRating > 0) && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="px-4 py-2 rounded-control border border-taca-border bg-white text-taca-text-main hover:border-taca-primary hover:text-taca-primary text-[13px] font-bold cursor-pointer transition-colors"
                    >
                      Xóa bộ lọc
                    </button>
                  )}
                  <Link
                    to="/search"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-taca-primary text-white hover:bg-taca-primary-hover text-[13px] font-bold no-underline transition-colors"
                  >
                    <span>Khám phá tất cả sản phẩm</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            )}
          </div>
          
          {/* Deal theo thương hiệu — chỉ hiển thị trong chế độ Mock */}
          {isMockMode() && (
          <div className="space-y-3 pt-2">
            <h2 className="text-[16px] font-black text-taca-text-main m-0 uppercase tracking-tight">
              ƯU ĐÃI THƯƠNG HIỆU HÀNG ĐẦU
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Link
                to="/search?brand=Apple"
                className="min-h-[128px] p-4 rounded-card bg-white text-taca-text-main flex flex-col justify-between shadow-brand hover:shadow-brand-md transition-shadow no-underline group border border-taca-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
              >
                <div>
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-pill bg-taca-primary-light text-taca-primary">
                    APPLE WEEK
                  </span>
                  <div className="text-[15px] font-black mt-2 group-hover:text-taca-primary transition-colors">
                    Giảm Đến 5 Triệu Đồng
                  </div>
                </div>
                <span className="text-[11px] font-bold text-taca-text-muted mt-3 flex items-center gap-1 group-hover:text-taca-primary transition-colors">
                  <span>Xem sản phẩm</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </span>
              </Link>

              <Link
                to="/search?brand=Samsung"
                className="min-h-[128px] p-4 rounded-card bg-white text-taca-text-main flex flex-col justify-between shadow-brand hover:shadow-brand-md transition-shadow no-underline group border border-taca-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
              >
                <div>
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-pill bg-taca-primary-light text-taca-primary">
                    SAMSUNG GALAXY AI
                  </span>
                  <div className="text-[15px] font-black mt-2 group-hover:text-taca-primary transition-colors">
                    Tặng Quà Lên Đến 3 Triệu
                  </div>
                </div>
                <span className="text-[11px] font-bold text-taca-text-muted mt-3 flex items-center gap-1 group-hover:text-taca-primary transition-colors">
                  <span>Xem sản phẩm</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </span>
              </Link>

              <Link
                to="/search?brand=Anker"
                className="min-h-[128px] p-4 rounded-card bg-white text-taca-text-main flex flex-col justify-between shadow-brand hover:shadow-brand-md transition-shadow no-underline group border border-taca-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
              >
                <div>
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-pill bg-taca-primary-light text-taca-primary">
                    ANKER GANPRIME
                  </span>
                  <div className="text-[15px] font-black mt-2 group-hover:text-taca-primary transition-colors">
                    Sạc Siêu Nhanh Freeship 0Đ
                  </div>
                </div>
                <span className="text-[11px] font-bold text-taca-text-muted mt-3 flex items-center gap-1 group-hover:text-taca-primary transition-colors">
                  <span>Xem sản phẩm</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </span>
              </Link>
            </div>
          </div>
          )}
          
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {isMobileFilterOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bộ lọc tìm kiếm"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setIsMobileFilterOpen(false);
          }}
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div 
            className="fixed inset-0 bg-taca-text-main/35 transition-opacity"
            onClick={() => setIsMobileFilterOpen(false)}
          />
          <div className="relative ml-auto w-full max-w-[min(320px,calc(100vw-24px))] bg-white h-full shadow-brand-lg p-5 overflow-y-auto flex flex-col z-10 animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-taca-border mb-4">
              <h3 className="text-[16px] font-bold text-taca-text-main m-0 flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-taca-primary" />
                <span>Bộ lọc tìm kiếm</span>
              </h3>
              <button
                type="button"
                aria-label="Đóng bộ lọc"
                onClick={() => setIsMobileFilterOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-taca-text-muted hover:text-taca-primary hover:bg-taca-primary-light transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1">
              <FilterSidebar 
                selectedCategory={categorySlug || 'dien-thoai'}
                onCategoryChange={(val) => {
                  handleCategoryChange(val);
                  setIsMobileFilterOpen(false);
                }}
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
                showUnsupportedSearchFilters={isMock}
                onResetFilters={handleResetFilters}
              />
            </div>
            <div className="pt-4 border-t border-taca-border mt-4">
              <button
                type="button"
                onClick={() => setIsMobileFilterOpen(false)}
                className="w-full py-2.5 rounded-control bg-taca-primary text-white font-bold text-[13px] shadow-brand hover:bg-taca-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 transition-colors cursor-pointer"
              >
                Xem kết quả
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CategoryLandingPage;
