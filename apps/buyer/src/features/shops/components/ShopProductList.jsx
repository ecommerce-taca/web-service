import { useState, useEffect, useMemo } from 'react';
import PropTypes from 'prop-types';
import ProductCard from '../../products/components/ProductCard';
import { productApi } from '../../products/services/product.api';
import ShopProductFilter from './ShopProductFilter';
import {
  flattenCategoryMap,
  buildShopCategories,
  filterShopProductsByCategory,
} from '../utils/shopCategories';

const PAGE_SIZE = 20;

const fetchAllShopProducts = async (shopId) => {
  const firstRes = await productApi.getShopProducts(shopId, { page: 1, size: 100 });
  const firstItems =
    firstRes?.data?.items || (Array.isArray(firstRes?.data) ? firstRes.data : []);
  const totalPages = Math.min(5, Number(firstRes?.meta?.total_pages ?? 1) || 1);

  if (totalPages <= 1) {
    return firstItems;
  }

  const extraPages = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, idx) =>
      productApi.getShopProducts(shopId, { page: idx + 2, size: 100 })
    )
  );

  const merged = [...firstItems];
  for (const pageRes of extraPages) {
    const pageItems =
      pageRes?.data?.items || (Array.isArray(pageRes?.data) ? pageRes.data : []);
    merged.push(...pageItems);
  }
  return merged;
};

const ShopProductList = ({ shopId, profileLoading = false, profileError = false }) => {
  const [products, setProducts] = useState([]);
  const [categoryMap, setCategoryMap] = useState(() => new Map());
  const [selectedCategoryId, setSelectedCategoryId] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    setSelectedCategoryId('ALL');
    setCurrentPage(1);
  }, [shopId]);

  useEffect(() => {
    let isMounted = true;

    if (profileError) {
      setProducts([]);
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

    Promise.all([
      fetchAllShopProducts(shopId),
      productApi.getCategories().catch(() => null),
    ])
      .then(([items, categoriesRes]) => {
        if (!isMounted) return;
        setProducts(Array.isArray(items) ? items : []);
        setCategoryMap(flattenCategoryMap(categoriesRes));
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        console.error('[ShopProductList] Lỗi khi tải sản phẩm gian hàng:', err);
        setError('Không thể tải danh sách sản phẩm gian hàng.');
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [shopId, profileLoading, profileError]);

  const { validProducts, categories } = useMemo(
    () => buildShopCategories(products, categoryMap),
    [products, categoryMap]
  );

  const filteredProducts = useMemo(
    () => filterShopProductsByCategory(validProducts, selectedCategoryId),
    [validProducts, selectedCategoryId]
  );

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage]);

  const handleSelectCategory = (categoryId) => {
    setSelectedCategoryId(categoryId);
    setCurrentPage(1);
  };

  return (
    <div className="flex flex-col gap-4">
      {!error && (
        <ShopProductFilter
          categories={categories}
          totalCount={validProducts.length}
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
            {filteredProducts.length} sản phẩm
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
        <div className="py-12 text-center text-taca-sale text-[14px] bg-taca-surface rounded-card">
          {error}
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
            {paginatedProducts.map((product) => (
              <ProductCard
                key={product.id || product.product_id}
                product={product}
              />
            ))}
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
