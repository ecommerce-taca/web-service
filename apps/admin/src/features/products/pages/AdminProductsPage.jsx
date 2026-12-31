import { useState, useEffect, useMemo, useRef } from 'react';
import { AlertBanner, useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  Package,
  Search,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Clock,
  Eye,
  Ban,
  Unlock,
  Layers,
  Store,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import adminCatalogApi from '../../../services/admin-catalog.api';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import ProductDetailModal from '../components/ProductDetailModal';
import BlockProductModal from '../components/BlockProductModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import {
  executeAdminUnblock,
  formatVndPrice,
  normalizeAdminProductDetail,
  normalizeAdminProductListItem,
} from '../utils/admin-product-moderation.adapter';

const STATUS_TABS = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'ACTIVE', label: 'Đang bán' },
  { id: 'INACTIVE', label: 'Tạm ẩn' },
  { id: 'BLOCKED', label: 'Đã khóa' },
  { id: 'DRAFT', label: 'Bản nháp' },
  { id: 'ARCHIVED', label: 'Đã lưu trữ' },
];

export default function AdminProductsPage() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState(null);
  const [categoryReloadTrigger, setCategoryReloadTrigger] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [brokenImageIds, setBrokenImageIds] = useState(() => new Set());

  // Full BE Filters & Pagination
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [shopIdFilter, setShopIdFilter] = useState('');
  const [categoryIdFilter, setCategoryIdFilter] = useState('');
  const [updatedFrom, setUpdatedFrom] = useState('');
  const [updatedTo, setUpdatedTo] = useState('');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [meta, setMeta] = useState({ total: 0, total_pages: 1 });
  const [reloadTrigger, setReloadTrigger] = useState(0);

  // Modals state
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedListProduct, setSelectedListProduct] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [productToBlock, setProductToBlock] = useState(null);
  const [isBlockModalOpen, setIsBlockModalOpen] = useState(false);
  const [unblockingId, setUnblockingId] = useState(null);
  const detailRequestIdRef = useRef(0);
  const { toast } = useToast();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    let isMounted = true;
    adminCatalogApi
      .getAdminCategories({ size: 100 })
      .then((res) => {
        if (!isMounted) return;
        setCategories(Array.isArray(res?.data) ? res.data : []);
        setCategoriesError(null);
        setCategoriesLoading(false);
      })
      .catch((err) => {
        if (!isMounted || isCancellation(err)) return;
        setCategoriesError(
          getSafeErrorMessage(err, 'Không thể tải danh mục cho bộ lọc sản phẩm.')
        );
        setCategoriesLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [categoryReloadTrigger]);

  const handleRetryCategories = () => {
    setCategoriesLoading(true);
    setCategoriesError(null);
    setCategoryReloadTrigger((v) => v + 1);
  };

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    adminCatalogApi
      .getAdminProducts(
        {
          page,
          size,
          status: statusFilter,
          q: debouncedSearch || undefined,
          category_id: categoryIdFilter || undefined,
          updated_from: updatedFrom ? new Date(updatedFrom).toISOString() : undefined,
          updated_to: updatedTo ? new Date(`${updatedTo}T23:59:59Z`).toISOString() : undefined,
        },
        { signal: controller.signal }
      )
      .then((res) => {
        if (!isMounted || controller.signal.aborted) return;
        const rows = Array.isArray(res?.data)
          ? res.data.map(normalizeAdminProductListItem).filter(Boolean)
          : [];
        setProducts(rows);
        if (res?.meta) {
          setMeta(res.meta);
        } else {
          setMeta({ total: rows.length, total_pages: 1 });
        }
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted || controller.signal.aborted || isCancellation(err)) return;
        setError(getSafeErrorMessage(err, 'Không thể tải danh sách sản phẩm kiểm duyệt.'));
        setLoading(false);
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [page, size, statusFilter, debouncedSearch, categoryIdFilter, updatedFrom, updatedTo, reloadTrigger]);

  const handleRefresh = () => {
    setLoading(true);
    setError(null);
    setReloadTrigger((v) => v + 1);
  };

  const handleResetFilters = () => {
    setStatusFilter('ALL');
    setSearchQuery('');
    setShopIdFilter('');
    setCategoryIdFilter('');
    setUpdatedFrom('');
    setUpdatedTo('');
    setFlaggedOnly(false);
    setPage(1);
  };

  const showToast = (msg) => {
    toast.success(msg);
  };

  const loadProductDetail = async (prod, { preserveExisting = false } = {}) => {
    if (!prod?.product_id) return;
    const reqId = ++detailRequestIdRef.current;
    setSelectedListProduct(prod);
    if (!preserveExisting) {
      // Xóa ngay chi tiết sản phẩm trước đó để tránh flash stale data khi chuyển SP
      setSelectedProduct(normalizeAdminProductDetail(null, prod, { loadError: false }));
    }
    setDetailLoading(true);
    setDetailError(null);
    setIsDetailModalOpen(true);
    try {
      const res = await adminCatalogApi.getAdminProductById(prod.product_id);
      if (reqId !== detailRequestIdRef.current) return;
      if (!res?.data || typeof res.data !== 'object') {
        throw new Error('Phản hồi chi tiết sản phẩm không hợp lệ.');
      }
      setSelectedProduct(normalizeAdminProductDetail(res.data, prod, { loadError: false }));
      setDetailError(null);
    } catch (err) {
      if (reqId !== detailRequestIdRef.current || isCancellation(err)) return;
      const msg = getSafeErrorMessage(
        err,
        'Không thể tải đầy đủ chi tiết sản phẩm từ máy chủ.'
      );
      setSelectedProduct(normalizeAdminProductDetail(null, prod, { loadError: true }));
      setDetailError(msg);
    } finally {
      if (reqId === detailRequestIdRef.current) {
        setDetailLoading(false);
      }
    }
  };

  const handleOpenDetail = (prod) => {
    loadProductDetail(prod);
  };

  const handleOpenBlockModal = async (prod) => {
    let targetProd = prod;
    if ((prod?.version === undefined || prod?.version === null) && prod?.product_id) {
      try {
        const res = await adminCatalogApi.getAdminProductById(prod.product_id);
        targetProd = normalizeAdminProductDetail(res?.data, prod, { loadError: false });
      } catch {
        // Giữ nguyên prod nếu không lấy được chi tiết
      }
    }
    setProductToBlock(targetProd);
    setIsBlockModalOpen(true);
  };

  const handleBlockConfirm = async ({ productId, version, reason }) => {
    await adminCatalogApi.blockProduct(productId, { version, reason });
    showToast('Đã khóa sản phẩm thành công.');
    handleRefresh();
  };

  const handleUnblockFromModal = async ({ productId, version, reason }) => {
    if (!productId || unblockingId === productId) return;
    setUnblockingId(productId);
    try {
      await executeAdminUnblock({
        productId,
        version,
        reason,
        api: adminCatalogApi,
        throwOnError: true,
        onSuccess: () => {
          showToast('Đã gỡ khóa sản phẩm thành công (chuyển sang trạng thái Tạm ẩn).');
          handleRefresh();
        },
        onConflict: () => {
          handleRefresh();
          // Đồng bộ lại version mới nhất cho modal đang mở để lần retry tiếp theo không bị 409 lặp
          if (isDetailModalOpen && selectedListProduct?.product_id === productId) {
            loadProductDetail(selectedListProduct, { preserveExisting: true });
          }
        },
        onError: (_err, safeMessage) => {
          toast.error(safeMessage);
        },
      });
    } finally {
      setUnblockingId(null);
    }
  };

  const handleQuickUnblock = async ({ productId, version, reason }) => {
    if (!productId || unblockingId === productId) return;
    setUnblockingId(productId);
    try {
      await executeAdminUnblock({
        productId,
        version,
        reason,
        api: adminCatalogApi,
        throwOnError: false,
        onSuccess: () => {
          showToast('Đã gỡ khóa sản phẩm thành công (chuyển sang trạng thái Tạm ẩn).');
          handleRefresh();
        },
        onConflict: () => {
          handleRefresh();
        },
        onError: (_err, safeMessage) => {
          toast.error(safeMessage);
        },
      });
    } finally {
      setUnblockingId(null);
    }
  };

  const displayedProducts = useMemo(() => {
    const shopQ = shopIdFilter.trim().toLowerCase();
    return products.filter((item) => {
      if (shopQ) {
        const sName = String(item.shop_name || '').toLowerCase();
        const sId = String(item.shop_id || '').toLowerCase();
        if (!sName.includes(shopQ) && !sId.includes(shopQ)) return false;
      }
      if (flaggedOnly) {
        return (
          item.risk_level === 'HIGH' ||
          item.risk_level === 'MEDIUM' ||
          (Array.isArray(item.risk_signals) && item.risk_signals.length > 0)
        );
      }
      return true;
    });
  }, [products, shopIdFilter, flaggedOnly]);

  const activeCount = products.filter((p) => p.status === 'ACTIVE').length;
  const blockedCount = products.filter((p) => p.status === 'BLOCKED').length;
  const highRiskCount = products.filter((p) => p.risk_level === 'HIGH').length;

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Mục đích kiểm duyệt sản phẩm sàn"
        description="Theo dõi các sản phẩm đang bán hoặc có dấu hiệu vi phạm chính sách để kịp thời ẩn khỏi gian hàng."
        items={[
          {
            label: 'Sản phẩm có cảnh báo rủi ro',
            detail: 'Những mặt hàng nghi ngờ hàng giả, sai ngành hàng hoặc từ khóa cấm sẽ được đánh dấu để Admin kiểm tra.',
            tone: 'warning',
          },
          {
            label: 'Khóa sản phẩm vi phạm',
            detail: 'Sản phẩm bị khóa sẽ ngừng hiển thị với người mua và thông báo lý do để shop khắc phục.',
          },
          {
            label: 'Mở khóa sau khắc phục',
            detail: 'Sản phẩm được mở khóa sẽ chuyển về trạng thái Tạm ẩn để Người bán kiểm tra lại trước khi mở bán.',
            tone: 'positive',
          },
        ]}
      />

      {/* Real Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tổng sản phẩm (lọc)
          </div>
          <div className="text-[24px] font-black text-slate-900 mt-1">
            {Number(meta.total || 0).toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Trang {page}/{Math.max(1, meta.total_pages || 1)}
          </div>
        </div>

        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Đang bán (trang này)
          </div>
          <div className="text-[24px] font-black text-emerald-600 mt-1">
            {activeCount.toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Trạng thái ACTIVE</div>
        </div>

        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Đã khóa (trang này)
          </div>
          <div className="text-[24px] font-black text-rose-600 mt-1">
            {blockedCount.toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Trạng thái BLOCKED</div>
        </div>

        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Cảnh báo cao (trang này)
          </div>
          <div
            className={`text-[24px] font-black mt-1 ${
              highRiskCount > 0 ? 'text-amber-600' : 'text-slate-900'
            }`}
          >
            {highRiskCount.toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Tín hiệu rủi ro mức HIGH</div>
        </div>
      </div>

      {/* Main Table & Full Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.id);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[12px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFlaggedOnly((prev) => !prev)}
                className={`px-3 py-2 rounded-xl text-[12px] font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 border ${
                  flaggedOnly
                    ? 'bg-rose-50 text-rose-700 border-rose-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chỉ xem có cảnh báo</span>
              </button>

              <button
                type="button"
                onClick={handleRefresh}
                disabled={loading}
                className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-[12px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#0A68FF]' : ''}`} aria-hidden="true" />
                <span>Làm mới</span>
              </button>
            </div>
          </div>

          {/* Search & Extended Catalog Query Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search
                className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm tên SP, mã SPU, từ khóa..."
                aria-label="Tìm sản phẩm theo từ khóa"
                className="w-full pl-8 pr-7 py-2 text-[12px] rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0A68FF]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPage(1);
                  }}
                  aria-label="Xóa từ khóa"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <input
              type="text"
              value={shopIdFilter}
              onChange={(e) => {
                setShopIdFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm theo tên gian hàng (Shop)..."
              aria-label="Tìm theo tên gian hàng"
              className="px-3 py-2 text-[12px] rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0A68FF]"
            />

            <select
              value={categoryIdFilter}
              aria-label="Lọc theo danh mục"
              onChange={(e) => {
                setCategoryIdFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-[12px] font-semibold text-slate-700 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0A68FF]"
            >
              <option value="">
                {categoriesError ? 'Không tải được danh mục' : 'Tất cả danh mục'}
              </option>
              {categories.map((c) => (
                <option key={c.category_id} value={c.category_id}>
                  {c.name}
                </option>
              ))}
            </select>

            <input
              type="date"
              value={updatedFrom}
              aria-label="Cập nhật từ ngày"
              onChange={(e) => {
                setUpdatedFrom(e.target.value);
                setPage(1);
              }}
              title="Cập nhật từ ngày"
              className="px-3 py-2 text-[12px] rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0A68FF]"
            />

            <div className="flex items-center gap-2">
              <input
                type="date"
                value={updatedTo}
                aria-label="Cập nhật đến ngày"
                onChange={(e) => {
                  setUpdatedTo(e.target.value);
                  setPage(1);
                }}
                title="Cập nhật đến ngày"
                className="flex-1 min-w-0 px-3 py-2 text-[12px] rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0A68FF]"
              />
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold cursor-pointer shrink-0"
              >
                Đặt lại
              </button>
            </div>
          </div>

          {categoriesError && (
            <AlertBanner
              variant="warning"
              message={categoriesError}
              action={
                <button
                  type="button"
                  onClick={handleRetryCategories}
                  disabled={categoriesLoading}
                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {categoriesLoading ? 'Đang tải...' : 'Thử lại'}
                </button>
              }
              onDismiss={() => setCategoriesError(null)}
            />
          )}
        </div>

        {/* Table Content */}
        {loading ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-[#0A68FF] border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500 font-medium">Đang tải danh sách sản phẩm...</p>
          </div>
        ) : error ? (
          <div className="p-10 text-center space-y-3">
            <AlertTriangle className="w-9 h-9 text-rose-500 mx-auto" aria-hidden="true" />
            <p className="text-sm font-bold text-slate-900">{error}</p>
            <button
              type="button"
              onClick={handleRefresh}
              className="px-4 py-2 bg-[#0A68FF] text-white rounded-xl text-xs font-bold hover:bg-blue-700 cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : displayedProducts.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Package className="w-9 h-9 text-slate-300 mx-auto" aria-hidden="true" />
            <p className="text-sm font-bold text-slate-800">Không tìm thấy sản phẩm nào</p>
            <p className="text-xs text-slate-500">Thử thay đổi bộ lọc hoặc đặt lại tìm kiếm.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3.5">Sản phẩm / SPU</th>
                  <th className="px-4 py-3.5">Gian hàng</th>
                  <th className="px-4 py-3.5 text-center">SKU</th>
                  <th className="px-4 py-3.5">Tín hiệu rủi ro</th>
                  <th className="px-4 py-3.5">Danh mục</th>
                  <th className="px-4 py-3.5">Cập nhật</th>
                  <th className="px-4 py-3.5 text-center">Trạng thái</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedProducts.map((item) => {
                  const isBlocked = item.status === 'BLOCKED';
                  const safeCoverUrl = sanitizeMediaUrl(
                    item.cover_media_url || item.cover_media?.url
                  );
                  const showCover = Boolean(safeCoverUrl) && !brokenImageIds.has(item.product_id);
                  return (
                    <tr key={item.product_id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {showCover ? (
                            <img
                              src={safeCoverUrl}
                              alt={item.title || 'Ảnh sản phẩm'}
                              width={40}
                              height={40}
                              loading="lazy"
                              decoding="async"
                              onError={() => {
                                setBrokenImageIds((prev) => {
                                  const next = new Set(prev);
                                  next.add(item.product_id);
                                  return next;
                                });
                              }}
                              className="w-10 h-10 object-cover rounded-lg border border-slate-200 shrink-0 bg-slate-50"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                              <Package className="w-4 h-4" aria-hidden="true" />
                            </div>
                          )}
                          <div className="space-y-0.5 max-w-xs">
                            <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                              {item.spu_code || item.product_id}
                            </span>
                            <div className="font-bold text-slate-900 line-clamp-1">{item.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {formatVndPrice(
                                item.price_meta?.display_price ??
                                  item.price_summary?.sale_price ??
                                  item.price_summary?.base_price
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-800 flex items-center gap-1">
                          <Store className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-[140px]">
                            {item.shop_name || 'Chưa có tên gian hàng'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {item.shop_id || '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-center font-bold text-slate-700 font-mono">
                        {item.sku_count !== null && item.sku_count !== undefined
                          ? item.sku_count
                          : '—'}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {item.risk_signals && item.risk_signals.length > 0 ? (
                            item.risk_signals.map((sig, idx) => (
                              <span
                                key={idx}
                                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                                  item.risk_level === 'HIGH'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : item.risk_level === 'MEDIUM'
                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                }`}
                              >
                                {sig}
                              </span>
                            ))
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                          <Layers className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                          <span>
                            {item.category_name ||
                              categories.find((c) => c.category_id === item.category_id)?.name ||
                              (item.category_id ? `Danh mục #${String(item.category_id).slice(0, 8)}` : '—')}
                          </span>
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-slate-500 text-[11px] whitespace-nowrap">
                        {item.updated_at || item.created_at
                          ? new Date(item.updated_at || item.created_at).toLocaleDateString('vi-VN', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '—'}
                      </td>

                      <td className="px-4 py-3.5 text-center">
                        {item.status === 'ACTIVE' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Đang bán
                          </span>
                        )}
                        {item.status === 'BLOCKED' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            <ShieldAlert className="w-3 h-3" aria-hidden="true" /> Đã khóa
                          </span>
                        )}
                        {item.status === 'INACTIVE' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            <Clock className="w-3 h-3" aria-hidden="true" /> Tạm ẩn
                          </span>
                        )}
                        {item.status === 'DRAFT' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            Nháp
                          </span>
                        )}
                        {item.status === 'ARCHIVED' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
                            Đã lưu trữ
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(item)}
                            className="px-2.5 py-1 text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-lg font-bold text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Xem</span>
                          </button>

                          {isBlocked ? (
                            <button
                              type="button"
                              disabled={unblockingId === item.product_id}
                              onClick={() =>
                                handleQuickUnblock({
                                  productId: item.product_id,
                                  version: item.version,
                                })
                              }
                              className="px-2.5 py-1 text-blue-700 hover:text-white hover:bg-blue-600 bg-blue-50 border border-blue-200 rounded-lg font-bold text-[11px] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                            >
                              <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{unblockingId === item.product_id ? 'Đang mở...' : 'Mở'}</span>
                            </button>
                          ) : item.status !== 'ARCHIVED' ? (
                            <button
                              type="button"
                              onClick={() => handleOpenBlockModal(item)}
                              className="px-2.5 py-1 text-rose-700 hover:text-white hover:bg-rose-600 bg-rose-50 border border-rose-200 rounded-lg font-bold text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                            >
                              <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Khóa</span>
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {!loading && !error && meta.total > 0 && (
          <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
            <div>
              Hiển thị <strong>{displayedProducts.length}</strong> / tổng{' '}
              <strong className="text-slate-900">{Number(meta.total).toLocaleString('vi-VN')}</strong> sản phẩm
            </div>
            <div className="flex items-center gap-2">
              <select
                value={size}
                aria-label="Số dòng mỗi trang"
                onChange={(e) => {
                  setSize(Number(e.target.value));
                  setPage(1);
                }}
                className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-xs font-semibold"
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
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="font-semibold px-2">
                Trang {page} / {Math.max(1, meta.total_pages || 1)}
              </span>
              <button
                type="button"
                disabled={page >= (meta.total_pages || 1)}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Trang sau"
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      <ProductDetailModal
        key={selectedProduct?.product_id || selectedListProduct?.product_id || 'detail-empty'}
        isOpen={isDetailModalOpen}
        onClose={() => {
          detailRequestIdRef.current += 1;
          setIsDetailModalOpen(false);
          setDetailLoading(false);
          setDetailError(null);
        }}
        product={selectedProduct}
        detailLoading={detailLoading}
        detailError={detailError}
        onRetryDetail={
          selectedListProduct ? () => loadProductDetail(selectedListProduct) : undefined
        }
        onBlock={handleOpenBlockModal}
        onUnblock={handleUnblockFromModal}
      />

      <BlockProductModal
        isOpen={isBlockModalOpen}
        onClose={() => setIsBlockModalOpen(false)}
        product={productToBlock}
        onConfirm={handleBlockConfirm}
      />
    </div>
  );
}
