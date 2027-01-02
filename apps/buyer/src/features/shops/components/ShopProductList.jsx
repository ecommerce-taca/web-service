import { useState, useEffect, useMemo } from 'react';
import PropTypes from 'prop-types';
import ProductCard from '../../products/components/ProductCard';
import { productApi } from '../../products/services/product.api';
import { useFavorites } from '../../products/hooks/useFavorites';
import ShopProductFilter from './ShopProductFilter';
import {
  flattenCategoryMap,
  buildShopCategories,
  filterShopProductsByCategory,
} from '../utils/shopCategories';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const PAGE_SIZE = 20;

const ShopProductList = ({ shopId, profileLoading = false, profileError = false }) => {
  const [products, setProducts] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [shopTotalCount, setShopTotalCount] = useState(null);
  const [shopCategories, setShopCategories] = useState([]);
  const [serverTotalPages, setServerTotalPages] = useState(1);
  const [categoryMap, setCategoryMap] = useState(() => new Map());
  const [selectedCategoryId, setSelectedCategoryId] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const { isFavorite, toggleFavorite } = useFavorites();

  useEffect(() => {
    setSelectedCategoryId('ALL');
    setCurrentPage(1);
    setShopTotalCount(null);
    setShopCategories([]);
  }, [shopId]);

  useEffect(() => {
    let isMounted = true;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

    if (profileError) {
      setProducts([]);
      setTotalItems(0);
      setShopTotalCount(null);
      setShopCategories([]);
      setServerTotalPages(1);
      setLoading(false);
      setError('Không thể tải danh sách sản phẩm gian hàng.');
      return () => {
        isMounted = false;
      };
    }

    if (profileLoading || !shopId) {
      setProducts([]);
      setLoading(true);
      setError(null);
      return () => {
        isMounted = false;
      };
    }

    setLoading(true);
    setError(null);

    const queryParams = {
      page: currentPage,
      size: PAGE_SIZE,
      ...(selectedCategoryId && selectedCategoryId !== 'ALL'
        ? { category_id: selectedCategoryId }
        : {}),
    };

    Promise.all([
      productApi.getShopProducts(shopId, queryParams, { signal: controller?.signal }),
      productApi.getCategories({ signal: controller?.signal }).catch(() => null),
    ])
      .then(([res, categoriesRes]) => {
        if (!isMounted) return;
        const items = res?.data?.items || (Array.isArray(res?.data) ? res.data : []);
        const safeItems = Array.isArray(items) ? items : [];
        const rawTotal = res?.meta?.total ?? res?.data?.total;
        const parsedTotal =
          rawTotal !== null && rawTotal !== undefined && rawTotal !== ''
            ? Number(rawTotal)
            : NaN;
        const hasServerTotal = Number.isFinite(parsedTotal) && parsedTotal >= 0;
        const total = hasServerTotal ? parsedTotal : safeItems.length;
        const totalPgs = Math.max(
          1,
          Number(res?.meta?.total_pages) || Math.ceil(total / PAGE_SIZE) || 1
        );
        const nextCategoryMap = flattenCategoryMap(categoriesRes);
        setProducts(safeItems);
        setTotalItems(total);
        if (selectedCategoryId === 'ALL') {
          setShopTotalCount(hasServerTotal ? parsedTotal : null);
          const { categories: discoveredCategories } = buildShopCategories(
            safeItems,
            nextCategoryMap
          );
          if (currentPage === 1 || discoveredCategories.length > 0) {
            setShopCategories((prev) => {
              if (currentPage === 1 && prev.length === 0) return discoveredCategories;
              const merged = new Map(prev.map((cat) => [cat.id, cat]));
              for (const cat of discoveredCategories) {
                if (!merged.has(cat.id)) {
                  merged.set(cat.id, cat);
                }
              }
              return Array.from(merged.values());
            });
          }
        }
        setServerTotalPages(totalPgs);
        setCategoryMap(nextCategoryMap);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted || isCancellation(err)) return;
        setError(getSafeErrorMessage(err, 'Không thể tải danh sách sản phẩm gian hàng.'));
        setLoading(false);
      });

    return () => {
      isMounted = false;
      controller?.abort();
    };
  }, [shopId, profileLoading, profileError, currentPage, selectedCategoryId, retryNonce]);

  const { validProducts, categories } = useMemo(
    () => buildShopCategories(products, categoryMap),
    [products, categoryMap]
  );

  const filterCategories = shopCategories.length > 0 ? shopCategories : categories;

  const filteredProducts = useMemo(
    () => filterShopProductsByCategory(validProducts, selectedCategoryId),
    [validProducts, selectedCategoryId]
  );

  const totalPages = Math.max(1, serverTotalPages);
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProducts = filteredProducts;

  const handleSelectCategory = (categoryId) => {
    setSelectedCategoryId(categoryId);
    setCurrentPage(1);
  };

  return (
    <div className="flex flex-col gap-4">
      {!error && (
        <ShopProductFilter
          categories={filterCategories}
          totalCount={shopTotalCount}
          showCategoryCounts={false}
          selectedCategoryId={selectedCategoryId}
          onSelectCategory={handleSelectCategory}
          loading={loading}
        />
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-[18px] sm:text-[20px] font-bold text-taca-text-main m-0">
          Sản phẩm của gian hàng
        </h2>
        {!loading && !error && (
          <span className="text-[13px] text-taca-text-muted font-medium">
            {totalItems} sản phẩm
          </span>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 lg:gap-4">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-64 bg-taca-surface border border-taca-border rounded-card animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="py-12 px-4 text-center text-taca-sale text-[14px] bg-taca-surface rounded-card border border-rose-200 space-y-3"
        >
          <p className="m-0 font-semibold">{error}</p>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="px-4 py-2 rounded-control bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-[13px] font-bold cursor-pointer transition-colors"
          >
            Thử lại
          </button>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="py-12 text-center text-taca-text-muted text-[14px] bg-taca-surface rounded-card border border-dashed border-taca-border">
          {validProducts.length === 0
            ? 'Gian hàng hiện chưa có sản phẩm nào.'
            : 'Không có sản phẩm nào thuộc danh mục đã chọn.'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 lg:gap-4">
            {paginatedProducts.map((product) => {
              const productId = product.id || product.product_id;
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

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 pt-4">
              {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                <button
                  key={pageNum}
                  type="button"
                  onClick={() => setCurrentPage(pageNum)}
                  className={`min-w-[36px] h-9 px-3 rounded-lg text-[13px] font-bold border transition-colors cursor-pointer ${
                    pageNum === safePage
                      ? 'bg-taca-primary text-white border-taca-primary'
                      : 'bg-white text-taca-text-main border-taca-border hover:border-taca-primary'
                  }`}
                >
                  {pageNum}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

ShopProductList.propTypes = {
  shopId: PropTypes.string,
  profileLoading: PropTypes.bool,
  profileError: PropTypes.bool,
};

export default ShopProductList;
