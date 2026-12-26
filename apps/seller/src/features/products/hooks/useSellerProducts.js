import { useState, useEffect, useCallback } from 'react';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import sellerProductApi from '../services/seller-product.api';
import { getSellerInventory } from '../../inventory/services/seller-inventory.api';
import {
  aggregateInventoryByProduct,
  resolveSellerProductStock,
} from '../utils/seller-product-mapper';

export function useSellerProducts({ onAuthRequired }) {
  const [items, setItems] = useState([]);
  const [inventoryByProduct, setInventoryByProduct] = useState(() => new Map());
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 1 });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [sort, setSort] = useState('updated_at:desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAuthError, setIsAuthError] = useState(false);
  const [activeTab, setActiveTab] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Tách tải tổng hợp tồn kho độc lập với phân trang/tìm kiếm sản phẩm để tránh over-fetch 5 trang/lần (PERF-04)
  const loadInventorySummary = useCallback(async (signal) => {
    try {
      const firstPage = await getSellerInventory({ page: 1, size: 100 }, { signal });
      if (signal?.aborted) return;
      const firstPageItems = Array.isArray(firstPage?.data) ? firstPage.data : [];
      const mergedInventory = [...firstPageItems];
      const invTotalPages = Math.min(5, Number(firstPage?.meta?.total_pages || 1));
      if (invTotalPages > 1) {
        const extraPages = await Promise.allSettled(
          Array.from({ length: invTotalPages - 1 }, (_, idx) =>
            getSellerInventory({ page: idx + 2, size: 100 }, { signal })
          )
        );
        if (signal?.aborted) return;
        extraPages.forEach((pRes) => {
          if (pRes.status === 'fulfilled' && Array.isArray(pRes.value?.data)) {
            mergedInventory.push(...pRes.value.data);
          }
        });
      }
      setInventoryByProduct(aggregateInventoryByProduct(mergedInventory));
    } catch {
      // Giữ snapshot tồn kho hiện có nếu inventory tạm thời lỗi
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      loadInventorySummary(controller.signal);
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadInventorySummary]);

  // Fetch danh sách sản phẩm qua service (hỗ trợ Dual-Mode mock/live kèm AbortController)
  const loadProducts = useCallback(async (signal) => {
    try {
      setLoading(true);
      setError(null);
      setIsAuthError(false);
      const res = await sellerProductApi.getProducts({
        status: activeTab,
        q: searchQuery.trim(),
        sort,
        page,
        size,
        signal,
      });

      const dataItems = Array.isArray(res?.data)
        ? res.data
        : (res?.data?.items || res?.data?.data || []);
      const resMeta = res?.meta || res?.data || {};
      const total = Number(resMeta.total ?? dataItems.length) || 0;
      const totalPages = Math.max(1, Number(resMeta.total_pages) || Math.ceil(total / size) || 1);

      setItems(dataItems);
      setMeta({ page: Number(resMeta.page) || page, size: Number(resMeta.size) || size, total, total_pages: totalPages });
    } catch (err) {
      if (isCancellation(err) || err?.name === 'CanceledError' || err?.name === 'AbortError') return;
      if (err?.response?.status === 401) {
        setIsAuthError(true);
        setError('Phiên đăng nhập đã hết hạn hoặc chưa được xác thực. Vui lòng đăng nhập tài khoản Người bán để tiếp tục.');
      } else {
        setError(getSafeErrorMessage(err, 'Không thể tải danh sách sản phẩm. Vui lòng thử lại!'));
      }
    } finally {
      setLoading(false);
    }
  }, [activeTab, searchQuery, sort, page, size]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      loadProducts(controller.signal);
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadProducts]);

  useEffect(() => {
    const handleAuthEvent = () => {
      loadProducts();
    };
    const handleAuthRequired = () => {
      onAuthRequired?.();
    };

    window.addEventListener('auth:login', handleAuthEvent);
    window.addEventListener('auth:logout', handleAuthEvent);
    window.addEventListener('auth:required', handleAuthRequired);

    return () => {
      window.removeEventListener('auth:login', handleAuthEvent);
      window.removeEventListener('auth:logout', handleAuthEvent);
      window.removeEventListener('auth:required', handleAuthRequired);
    };
  }, [loadProducts, onAuthRequired]);

  const totalOnPage = items.length;
  const totalSpu = Number(meta.total ?? totalOnPage);
  const totalSku = items.reduce(
    (acc, p) => acc + Number(p.sku_count ?? (Array.isArray(p.skus) ? p.skus.length : 0)),
    0
  );
  const activeCount = items.filter(p => p.status === 'ACTIVE').length;
  const lowStockCount = items.filter((p) => {
    const stock = resolveSellerProductStock(p, inventoryByProduct);
    return stock !== null && stock <= 10;
  }).length;

  const metrics = [
    { id: 'spu', label: 'Tổng sản phẩm', value: totalSpu.toLocaleString('vi-VN'), subtitle: 'Theo bộ lọc hiện tại' },
    { id: 'sku', label: 'Tổng phân loại (trang này)', value: totalSku.toLocaleString('vi-VN'), subtitle: `Bình quân ${(totalSku / (totalOnPage || 1)).toFixed(1)} SKU/sản phẩm` },
    { id: 'active', label: 'Đang mở bán (trang này)', value: activeCount.toLocaleString('vi-VN'), isPositive: true, subtitle: `${Math.round((activeCount / (totalOnPage || 1)) * 100)}% trên trang này` },
    { id: 'warning', label: 'Cảnh báo sắp hết', value: lowStockCount.toLocaleString('vi-VN'), trend: lowStockCount > 0 ? 'Cần kiểm tra kho' : 'Ổn định', isWarning: lowStockCount > 0 },
  ];

  const displayedItems = activeTab === 'OUT_OF_STOCK'
    ? items.filter((spu) => {
        const stock = resolveSellerProductStock(spu, inventoryByProduct);
        return stock !== null && stock === 0;
      })
    : items;

  return {
    items,
    inventoryByProduct,
    meta,
    page,
    setPage,
    size,
    setSize,
    sort,
    setSort,
    loading,
    error,
    isAuthError,
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    loadProducts,
    metrics,
    displayedItems,
  };
}

export default useSellerProducts;
