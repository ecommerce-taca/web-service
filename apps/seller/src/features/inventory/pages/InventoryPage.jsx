import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  Package,
  AlertTriangle,
  RefreshCw,
  Edit3,
  Search,
  ChevronLeft,
  ChevronRight,
  Lock,
  X,
  Info,
  Copy,
  Check,
} from 'lucide-react';
import MetricCard from '../../../components/common/MetricCard';
import StatusBadge from '../../../components/common/StatusBadge';
import StockAdjustModal from '../components/StockAdjustModal';
import { getSellerInventory, isValidUuid } from '../services/seller-inventory.api';
import { sellerProductApi } from '../../products/services/seller-product.api';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import {
  formatOptionalNumberVi,
  sumOptionalNumbers,
} from '../../../../../../shared/utils/format';
import {
  createInventoryRefetchController,
  DEFAULT_INVENTORY_POLL_INTERVAL_MS,
  DEFAULT_INVENTORY_REFETCH_THROTTLE_MS,
  isAbortLikeError,
} from '../../../../../../shared/utils/inventory-refetch';

const INVENTORY_REFETCH_THROTTLE_MS = DEFAULT_INVENTORY_REFETCH_THROTTLE_MS;
const INVENTORY_POLL_INTERVAL_MS = DEFAULT_INVENTORY_POLL_INTERVAL_MS;

const FALLBACK_PRODUCT_TITLES = {
  '01912f31-0001-7000-8000-000000000001': 'iPhone 16 Pro Max Chính Hãng VN/A',
  '01912f31-0002-7000-8000-000000000002': 'MacBook Air M3 13 inch 16GB/256GB',
  '01912f31-0003-7000-8000-000000000003': 'Tai nghe Sony WH-1000XM5',
  '01912f31-0004-7000-8000-000000000004': 'Chuột Logitech MX Master 3S',
  '01912f31-0005-7000-8000-000000000005': 'iPad Air M2 11 inch Wi-Fi 128GB',
};

const STATUS_TABS = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'ACTIVE', label: 'Đang bán' },
  { id: 'DISABLED', label: 'Tạm khóa' },
  { id: 'ARCHIVED', label: 'Đã lưu trữ' },
];

const STATUS_DISPLAY_MAP = {
  ACTIVE: { label: 'Đang bán', type: 'active' },
  DISABLED: { label: 'Tạm khóa', type: 'pending' },
  ARCHIVED: { label: 'Đã lưu trữ', type: 'archived' },
};

export default function InventoryPage() {
  const { toast } = useToast();
  const location = useLocation();
  const basePath = location.pathname.startsWith('/seller') ? '/seller' : '';
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 0 });
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const [statusTab, setStatusTab] = useState('ALL');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [onlyLowStockOnPage, setOnlyLowStockOnPage] = useState(false);
  const [productDirectory, setProductDirectory] = useState(() =>
    isMockMode() ? { ...FALLBACK_PRODUCT_TITLES } : {}
  );
  const [copiedSkuId, setCopiedSkuId] = useState('');
  const [authEpoch, setAuthEpoch] = useState(0);
  const copyTimerRef = useRef(null);
  const silentRefreshRef = useRef(false);
  const refetchControllerRef = useRef(null);

  const [adjustModalItem, setAdjustModalItem] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const trimmedSearch = searchKeyword.trim();
  const serverSkuId = isValidUuid(trimmedSearch) ? trimmedSearch : '';

  const queryParams = useMemo(
    () => ({
      statusTab,
      page,
      size,
      selectedProductId,
      serverSkuId,
    }),
    [statusTab, page, size, selectedProductId, serverSkuId]
  );

  useEffect(() => {
    const controller = createInventoryRefetchController({
      throttleMs: INVENTORY_REFETCH_THROTTLE_MS,
      pollIntervalMs: INVENTORY_POLL_INTERVAL_MS,
      isCancelled: (err) => isCancellation(err) || isAbortLikeError(err),
      onLoadingChange: setLoading,
      onRefreshingChange: setIsRefreshing,
      fetcher: async ({ signal, silent, isCurrent, args }) => {
        const query = args || {};
        const params = { page: query.page, size: query.size };
        if (query.statusTab && query.statusTab !== 'ALL') {
          params.status = query.statusTab;
        }
        if (query.selectedProductId && isValidUuid(query.selectedProductId)) {
          params.product_id = query.selectedProductId;
        }
        if (query.serverSkuId) {
          params.sku_id = query.serverSkuId;
        }

        try {
          const res = await getSellerInventory(params, { signal });
          if (!isCurrent()) return;

          setItems(Array.isArray(res?.data) ? res.data : []);
          setMeta(
            res?.meta || {
              page: query.page,
              size: query.size,
              total: Array.isArray(res?.data) ? res.data.length : 0,
              total_pages: 1,
            }
          );
          if (silent) {
            setError(null);
          }
        } catch (err) {
          if (!isCurrent() || isCancellation(err) || isAbortLikeError(err)) {
            return;
          }
          if (!silent) {
            setError(getSafeErrorMessage(err, 'Không thể tải dữ liệu tồn kho.'));
          }
        }
      },
    });
    refetchControllerRef.current = controller;

    const handleLogout = () => {
      controller.reset();
      setItems([]);
      setMeta({ page: 1, size: 20, total: 0, total_pages: 0 });
      setProductDirectory(isMockMode() ? { ...FALLBACK_PRODUCT_TITLES } : {});
      setAdjustModalItem(null);
      setError(null);
      setAuthEpoch((e) => e + 1);
    };
    const handleLogin = () => {
      setAuthEpoch((e) => e + 1);
      setRefreshTick((t) => t + 1);
    };
    window.addEventListener('auth:logout', handleLogout);
    window.addEventListener('auth:login', handleLogin);
    return () => {
      controller.destroy();
      refetchControllerRef.current = null;
      window.removeEventListener('auth:logout', handleLogout);
      window.removeEventListener('auth:login', handleLogin);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopySkuCode = useCallback(async (text, key) => {
    if (!text) return;
    try {
      await navigator.clipboard?.writeText(String(text));
      setCopiedSkuId(key);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedSkuId(''), 1800);
    } catch {
      // Clipboard API không khả dụng
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    sellerProductApi
      .getProducts({ page: 1, size: 100, signal: controller.signal })
      .then((res) => {
        if (cancelled) return;
        const rawList = Array.isArray(res?.data)
          ? res.data
          : Array.isArray(res?.data?.items)
          ? res.data.items
          : [];
        if (rawList.length === 0) return;

        setProductDirectory((prev) => {
          const next = { ...prev };
          rawList.forEach((product) => {
            const pid = product?.product_id || product?.productId || product?.id;
            const title = product?.title || product?.name;
            if (pid && title) {
              next[pid] = title;
            }
          });
          return next;
        });
      })
      .catch(() => {
        // Bỏ qua lỗi phụ khi tải danh mục sản phẩm — vẫn giữ bảng tồn kho hoạt động
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [authEpoch]);

  useEffect(() => {
    const controller = refetchControllerRef.current;
    if (!controller) return undefined;
    const isSilent = silentRefreshRef.current;
    silentRefreshRef.current = false;
    controller.setDebouncePending(true);
    const timer = setTimeout(() => {
      controller.run({ silent: isSilent, args: queryParams });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.setDebouncePending(false);
      controller.abort();
    };
  }, [queryParams, refreshTick]);

  useEffect(() => {
    const controller = refetchControllerRef.current;
    if (!controller) return undefined;
    return controller.startAutoRefresh({
      getArgs: () => queryParams,
    });
  }, [queryParams]);

  const productOptions = useMemo(() => {
    const map = new Map();
    Object.entries(productDirectory).forEach(([pid, title]) => {
      if (isValidUuid(pid) && title) {
        map.set(pid, title);
      }
    });
    items.forEach((item) => {
      if (item.product_id && !map.has(item.product_id)) {
        map.set(
          item.product_id,
          item.product_title ||
            productDirectory[item.product_id] ||
            `Sản phẩm (${item.seller_sku || item.product_id.slice(0, 8)})`
        );
      }
    });
    return Array.from(map.entries())
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title, 'vi'));
  }, [productDirectory, items]);

  const displayedItems = useMemo(() => {
    let list = items;
    if (onlyLowStockOnPage) {
      list = list.filter((i) => Boolean(i.low_stock) || i.available_qty === 0);
    }
    if (selectedProductId) {
      list = list.filter((i) => i.product_id === selectedProductId);
    }
    if (searchKeyword.trim()) {
      const q = searchKeyword.trim().toLowerCase();
      list = list.filter((i) => {
        const productTitle = (i.product_title || productDirectory[i.product_id] || '').toLowerCase();
        return (
          (i.seller_sku && i.seller_sku.toLowerCase().includes(q)) ||
          productTitle.includes(q) ||
          (i.sku_id && i.sku_id.toLowerCase().includes(q)) ||
          (i.product_id && i.product_id.toLowerCase().includes(q))
        );
      });
    }
    return list;
  }, [items, onlyLowStockOnPage, selectedProductId, searchKeyword, productDirectory]);

  const pageAvailableTotal = useMemo(
    () => items.reduce((acc, i) => acc + (Number(i.available_qty) || 0), 0),
    [items]
  );
  const pageReservedTotal = useMemo(
    () => sumOptionalNumbers(items, (i) => i?.reserved_qty),
    [items]
  );
  const pageLowStockCount = useMemo(
    () => items.filter((i) => Boolean(i.low_stock)).length,
    [items]
  );

  const handleAdjustSuccess = (updatedData) => {
    let matchedSkuCode = '';
    setItems((prev) =>
      prev.map((item) => {
        if (item.sku_id === updatedData.sku_id) {
          matchedSkuCode = item.seller_sku || '';
          const nextAvailable = Number(updatedData.available_qty ?? item.available_qty ?? 0);
          return {
            ...item,
            available_qty: nextAvailable,
            ...(updatedData.reserved_qty !== undefined
              ? { reserved_qty: updatedData.reserved_qty }
              : {}),
            low_stock: nextAvailable <= 5,
            version: updatedData.version,
            updated_at: new Date().toISOString(),
          };
        }
        return item;
      })
    );
    toast.success(
      `Đã cập nhật tồn kho ${matchedSkuCode ? `SKU ${matchedSkuCode}` : 'phân loại'} → Khả dụng: ${Number(updatedData.available_qty ?? 0).toLocaleString('vi-VN')}.`
    );
    silentRefreshRef.current = true;
    setRefreshTick((t) => t + 1);
  };

  const isClientSearchOnMultiPage =
    Boolean(trimmedSearch) && !serverSkuId && Number(meta.total || 0) > items.length;

  const handleResetFilters = () => {
    setStatusTab('ALL');
    setSelectedProductId('');
    setSearchKeyword('');
    setOnlyLowStockOnPage(false);
    setPage(1);
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] sm:text-heading font-bold text-taca-text-main tracking-tight flex items-center gap-2.5">
            <Package className="w-6 h-6 text-[#4F46E5]" aria-hidden="true" />
            <span>Quản lý tồn kho SKU</span>
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Theo dõi số dư khả dụng, tồn kho đang giữ cho đơn hàng và điều chỉnh số lượng theo từng phân loại.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRefreshTick((t) => t + 1)}
          disabled={loading}
          className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-[13px] font-semibold flex items-center gap-2 shadow-sm transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-50"
        >
          <RefreshCw
            className={`w-4 h-4 ${loading || isRefreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Làm mới</span>
        </button>
      </div>

      {/* KPI Cards computed strictly from real BE response */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Tổng phân loại toàn shop"
          value={Number(meta.total || 0).toLocaleString('vi-VN')}
          subtitle={`Trang ${meta.page || 1}/${Math.max(1, meta.total_pages || 1)}`}
        />
        <MetricCard
          label="Khả dụng (trang này)"
          value={pageAvailableTotal.toLocaleString('vi-VN')}
          isPositive
          subtitle={`Trên ${items.length} phân loại đang hiển thị`}
        />
        <MetricCard
          label="Đang giữ cho đơn chờ (trang này)"
          value={formatOptionalNumberVi(pageReservedTotal)}
          subtitle="Tự làm mới mỗi 30 giây & khi quay lại tab"
        />
        <MetricCard
          label="Cảnh báo sắp hết (trang này)"
          value={pageLowStockCount.toLocaleString('vi-VN')}
          isWarning={pageLowStockCount > 0}
          trend={pageLowStockCount > 0 ? 'Cần nhập thêm hàng' : 'Ổn định'}
        />
      </div>

      {/* Filters & Table Card */}
      <div className="bg-white rounded-card border border-taca-border shadow-brand overflow-hidden">
        {/* Status Tabs + Server/Client Filters */}
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl flex-wrap">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={statusTab === tab.id}
                  onClick={() => {
                    setStatusTab(tab.id);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[12px] font-bold transition-all cursor-pointer ${
                    statusTab === tab.id
                      ? 'bg-white text-[#4F46E5] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-2 text-[12px] font-semibold text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyLowStockOnPage}
                onChange={(e) => setOnlyLowStockOnPage(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5]"
              />
              <span>Chỉ hiện cảnh báo sắp hết / hết hàng (trang hiện tại)</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative md:col-span-2">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchKeyword}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setSearchKeyword(nextVal);
                  if (isValidUuid(nextVal.trim()) || isValidUuid(searchKeyword.trim())) {
                    setPage(1);
                  }
                }}
                placeholder="Lọc mã SKU / tên SP (trang hiện tại) hoặc dán UUID SKU để tìm toàn kho..."
                aria-label="Lọc theo mã SKU hoặc tên sản phẩm trên trang hiện tại, hoặc nhập UUID SKU để tìm toàn kho"
                className="w-full pl-9 pr-8 py-2 border border-slate-200 rounded-xl text-[12px] text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
              {searchKeyword && (
                <button
                  type="button"
                  onClick={() => {
                    const wasUuid = isValidUuid(searchKeyword.trim());
                    setSearchKeyword('');
                    if (wasUuid) setPage(1);
                  }}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={selectedProductId}
              onChange={(e) => {
                setSelectedProductId(e.target.value);
                setPage(1);
              }}
              aria-label="Lọc theo sản phẩm trên máy chủ"
              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 bg-white focus:outline-none focus:border-[#4F46E5]"
            >
              <option value="">Tất cả sản phẩm (lọc toàn kho)</option>
              {productOptions.map((prod) => (
                <option key={prod.id} value={prod.id}>
                  {prod.title}
                </option>
              ))}
            </select>
          </div>

          {isClientSearchOnMultiPage && (
            <div className="px-3 py-2 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-[11px] flex items-start gap-2">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Từ khóa văn bản chỉ lọc trên <strong>{items.length} dòng của trang hiện tại</strong> (tổng {Number(meta.total).toLocaleString('vi-VN')} phân loại). Hãy chọn Sản phẩm ở bộ lọc bên cạnh, tăng số dòng lên 100/trang hoặc dán UUID SKU để tìm toàn kho.
              </span>
            </div>
          )}
        </div>

        {/* Table / 4 States */}
        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-8 space-y-3 animate-pulse">
              {[1, 2, 3, 4].map((row) => (
                <div key={row} className="h-12 bg-slate-100 rounded-xl" />
              ))}
            </div>
          ) : error ? (
            <div className="p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-600">
                <AlertTriangle className="w-6 h-6" aria-hidden="true" />
              </div>
              <p className="text-[14px] font-bold text-slate-900">Không thể tải dữ liệu tồn kho</p>
              <p className="text-[13px] text-rose-700 max-w-md mx-auto">{error}</p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRefreshTick((t) => t + 1)}
                  className="px-4 py-2 bg-[#4F46E5] hover:bg-indigo-700 text-white rounded-xl text-[12px] font-bold cursor-pointer"
                >
                  Thử lại
                </button>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              </div>
            </div>
          ) : displayedItems.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Package className="w-10 h-10 text-slate-300 mx-auto" aria-hidden="true" />
              <p className="text-[14px] font-bold text-slate-800">Không có bản ghi tồn kho phù hợp</p>
              <p className="text-[12px] text-slate-500 max-w-md mx-auto">
                {isClientSearchOnMultiPage
                  ? 'Không có kết quả khớp từ khóa ở trang hiện tại. Thử chuyển trang, chọn 100 dòng/trang hoặc chọn sản phẩm để tìm toàn kho.'
                  : 'Các SKU mới tạo trong mục Sản phẩm sẽ xuất hiện tại đây sau khi được đồng bộ.'}
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-bold cursor-pointer"
              >
                Xóa bộ lọc
              </button>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                  <th className="py-3.5 px-5">MÃ SKU</th>
                  <th className="py-3.5 px-4">SẢN PHẨM</th>
                  <th className="py-3.5 px-4 text-right">KHẢ DỤNG</th>
                  <th className="py-3.5 px-4 text-right">ĐANG GIỮ CHO ĐƠN</th>
                  <th className="py-3.5 px-4">TRẠNG THÁI & CẢNH BÁO</th>
                  <th className="py-3.5 px-4">CẬP NHẬT LẦN CUỐI</th>
                  <th className="py-3.5 px-5 text-right">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedItems.map((item) => {
                  const statusCfg = STATUS_DISPLAY_MAP[item.status] || {
                    label: 'Không xác định',
                    type: 'default',
                  };
                  const isActive = item.status === 'ACTIVE';
                  const isLow = Boolean(item.low_stock);
                  const isOut = Number(item.available_qty) === 0;
                  const displaySku = item.seller_sku || item.sku_id?.slice(0, 8) || '—';

                  return (
                    <tr key={item.sku_id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="font-mono font-bold text-slate-900 text-[13px]"
                            title={item.sku_id}
                          >
                            {displaySku}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopySkuCode(item.seller_sku || item.sku_id, item.sku_id)
                            }
                            title={`Sao chép ${item.seller_sku ? 'mã SKU' : 'UUID SKU'}`}
                            aria-label={`Sao chép mã ${displaySku}`}
                            className="p-1 rounded text-slate-400 hover:text-[#4F46E5] hover:bg-indigo-50 cursor-pointer"
                          >
                            {copiedSkuId === item.sku_id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div
                          className="font-semibold text-slate-900 text-[13px]"
                          title={item.product_id}
                        >
                          {item.product_title ||
                            productDirectory[item.product_id] ||
                            `Sản phẩm (${item.seller_sku || item.product_id?.slice(0, 8) || '—'})`}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <span
                          className={`text-[15px] font-extrabold ${
                            isOut
                              ? 'text-rose-600'
                              : isLow
                              ? 'text-amber-600'
                              : 'text-slate-900'
                          }`}
                        >
                          {Number(item.available_qty ?? 0).toLocaleString('vi-VN')}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right font-semibold text-slate-600">
                        {formatOptionalNumberVi(item.reserved_qty)}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={statusCfg.label} type={statusCfg.type} />
                          {isOut ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              <span>Hết hàng</span>
                            </span>
                          ) : isLow ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              <span>Sắp hết hàng</span>
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="text-[12px] text-slate-600">
                          {item.updated_at
                            ? new Date(item.updated_at).toLocaleString('vi-VN')
                            : '—'}
                        </div>
                      </td>

                      <td className="py-3.5 px-5 text-right">
                        {isActive ? (
                          <button
                            type="button"
                            onClick={() => setAdjustModalItem(item)}
                            className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-[#4F46E5] border border-indigo-200 rounded-lg text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Điều chỉnh kho</span>
                          </button>
                        ) : (
                          <div className="inline-flex flex-col items-end gap-1">
                            <span
                              title="Chỉ có thể điều chỉnh tồn kho cho phân loại đang ở trạng thái Đang bán"
                              className="px-3 py-1.5 bg-slate-100 text-slate-400 border border-slate-200 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-not-allowed"
                            >
                              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{statusCfg.label}</span>
                            </span>
                            <Link
                              to={`${basePath}/products`}
                              className="text-[11px] font-medium text-[#4F46E5] hover:underline no-underline"
                            >
                              Mở bán lại tại Sản phẩm
                            </Link>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        {!loading && !error && meta.total > 0 && (
          <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600">
            <div>
              Hiển thị <strong>{displayedItems.length}</strong> / tổng{' '}
              <strong>{Number(meta.total).toLocaleString('vi-VN')}</strong> SKU
            </div>

            <div className="flex items-center gap-2">
              <select
                value={size}
                aria-label="Số dòng mỗi trang"
                onChange={(e) => {
                  setSize(Number(e.target.value));
                  setPage(1);
                }}
                className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700"
              >
                <option value={20}>20 / trang</option>
                <option value={50}>50 / trang</option>
                <option value={100}>100 / trang</option>
              </select>

              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Trang trước"
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>

              <span className="font-semibold px-2">
                Trang {meta.page || page} / {Math.max(1, meta.total_pages || 1)}
              </span>

              <button
                type="button"
                disabled={page >= (meta.total_pages || 1)}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Trang sau"
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Adjust Stock Modal */}
      {adjustModalItem && (
        <StockAdjustModal
          key={`${adjustModalItem.sku_id}-v${adjustModalItem.version}`}
          isOpen
          item={adjustModalItem}
          onClose={() => setAdjustModalItem(null)}
          onSuccess={handleAdjustSuccess}
          onReloadInventory={() => {
            setAdjustModalItem(null);
            setRefreshTick((t) => t + 1);
          }}
        />
      )}
    </div>
  );
}
