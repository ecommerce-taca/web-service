import { useState, useEffect, useCallback, Fragment } from 'react';
import { useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  Plus,
  Search,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Download,
  Lock,
  Zap,
  AlertTriangle,
  Package,
} from 'lucide-react';
import MetricCard from '../../../components/common/MetricCard';
import StatusBadge from '../../../components/common/StatusBadge';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ProductEditorModal from '../components/ProductEditorModal';
import ProductImportModal from '../components/ProductImportModal';
import SellerLoginModal from '../../../components/common/SellerLoginModal';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { quickDemoLogin } from '../../../services/seller-auth.api';
import sellerProductApi from '../services/seller-product.api';
import { getSellerInventory } from '../../inventory/services/seller-inventory.api';
import {
  aggregateInventoryByProduct,
  formatVndPrice,
  resolveSellerProductMediaUrl,
  resolveSellerProductPrice,
  resolveSellerProductSoldCount,
  resolveSellerProductStatus,
  resolveSellerProductStock,
} from '../utils/seller-product-mapper';
import { sanitizeExcelCell } from '../../../../../../shared/utils/security';

const PRODUCT_SORT_OPTIONS = [
  { value: 'updated_at:desc', label: 'Mới cập nhật nhất' },
  { value: 'updated_at:asc', label: 'Cập nhật cũ nhất' },
  { value: 'created_at:desc', label: 'Mới tạo nhất' },
  { value: 'created_at:asc', label: 'Tạo cũ nhất' },
  { value: 'title:asc', label: 'Tên sản phẩm A–Z' },
  { value: 'title:desc', label: 'Tên sản phẩm Z–A' },
];

export default function ProductsPage() {
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [inventoryByProduct, setInventoryByProduct] = useState(() => new Map());
  const [brokenImageIds, setBrokenImageIds] = useState(() => new Set());
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 1 });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [sort, setSort] = useState('updated_at:desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAuthError, setIsAuthError] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [expandedSpuId, setExpandedSpuId] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archiving, setArchiving] = useState(false);

  const tabs = [
    { id: 'ALL', label: 'Tất cả' },
    { id: 'ACTIVE', label: 'Đang bán' },
    { id: 'DRAFT', label: 'Bản nháp' },
    { id: 'OUT_OF_STOCK', label: 'Hết hàng' },
    { id: 'INACTIVE', label: 'Tạm ẩn' },
    { id: 'BLOCKED', label: 'Bị khóa' },
    { id: 'ARCHIVED', label: 'Đã lưu trữ' },
  ];

  // Fetch danh sách sản phẩm qua service (hỗ trợ Dual-Mode mock/live kèm AbortController)
  const loadProducts = useCallback(async (signal) => {
    try {
      setLoading(true);
      setError(null);
      setIsAuthError(false);
      const [productsResult, inventoryResult] = await Promise.allSettled([
        sellerProductApi.getProducts({
          status: activeTab,
          q: searchQuery.trim(),
          sort,
          page,
          size,
          signal
        }),
        getSellerInventory({ page: 1, size: 100 }, { signal }),
      ]);

      if (productsResult.status === 'rejected') {
        throw productsResult.reason;
      }

      const res = productsResult.value;
      const dataItems = Array.isArray(res?.data)
        ? res.data
        : (res?.data?.items || res?.data?.data || []);
      const resMeta = res?.meta || res?.data || {};
      const total = Number(resMeta.total ?? dataItems.length) || 0;
      const totalPages = Math.max(1, Number(resMeta.total_pages) || Math.ceil(total / size) || 1);
      setItems(dataItems);
      setInventoryByProduct(
        inventoryResult.status === 'fulfilled'
          ? aggregateInventoryByProduct(inventoryResult.value?.data)
          : new Map()
      );
      setMeta({ page: Number(resMeta.page) || page, size: Number(resMeta.size) || size, total, total_pages: totalPages });
    } catch (err) {
      if (isCancellation(err) || err?.name === 'CanceledError' || err?.name === 'AbortError') return;
      console.error('Lỗi khi tải danh sách sản phẩm người bán:', err);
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
      setIsLoginModalOpen(true);
    };

    window.addEventListener('auth:login', handleAuthEvent);
    window.addEventListener('auth:logout', handleAuthEvent);
    window.addEventListener('auth:required', handleAuthRequired);

    return () => {
      window.removeEventListener('auth:login', handleAuthEvent);
      window.removeEventListener('auth:logout', handleAuthEvent);
      window.removeEventListener('auth:required', handleAuthRequired);
    };
  }, [loadProducts]);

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

  const handleOpenCreateModal = () => {
    setEditingProduct(null);
    setIsEditorOpen(true);
  };

  const handleOpenEditModal = async (product) => {
    try {
      const productId = product.product_id || product.id || product.productId;
      const res = await sellerProductApi.getProductEditorDetail(productId);
      const detail = res?.data || product;
      setEditingProduct(detail);
      setIsEditorOpen(true);
    } catch (err) {
      console.warn('Lỗi khi tải chi tiết sản phẩm editor:', err);
      setEditingProduct(product);
      setIsEditorOpen(true);
    }
  };

  const handleTogglePublish = async (spu) => {
    try {
      const productId = spu.product_id || spu.id || spu.productId;
      let currentVersion = spu.version;
      if (currentVersion === undefined || currentVersion === null) {
        try {
          const detailRes = await sellerProductApi.getProductEditorDetail(productId);
          const detail = detailRes?.data || detailRes;
          currentVersion = Number(detail?.version) || 1;
        } catch {
          currentVersion = 1;
        }
      }
      if (spu.status === 'ACTIVE') {
        await sellerProductApi.unpublishProduct(productId, currentVersion);
        toast.success(`Đã tạm ẩn sản phẩm "${spu.title || spu.name}".`);
      } else {
        await sellerProductApi.publishProduct(productId, currentVersion);
        toast.success(`Đã đăng bán sản phẩm "${spu.title || spu.name}".`);
      }
      setFeedback(null);
      loadProducts();
    } catch (err) {
      if (isCancellation(err)) return;
      setFeedback({
        type: 'error',
        message: getSafeErrorMessage(err, 'Thao tác thất bại. Vui lòng thử lại.'),
      });
    }
  };

  const handleConfirmArchiveProduct = async () => {
    if (!archiveTarget) return;
    try {
      setArchiving(true);
      const productId = archiveTarget.product_id || archiveTarget.id || archiveTarget.productId;
      let currentVersion = archiveTarget.version;
      if (currentVersion === undefined || currentVersion === null) {
        try {
          const detailRes = await sellerProductApi.getProductEditorDetail(productId);
          const detail = detailRes?.data || detailRes;
          currentVersion = Number(detail?.version) || 1;
        } catch {
          currentVersion = 1;
        }
      }
      await sellerProductApi.archiveProduct(productId, currentVersion);
      toast.success(`Đã chuyển sản phẩm "${archiveTarget.title || archiveTarget.name}" vào lưu trữ.`);
      setFeedback(null);
      setArchiveTarget(null);
      loadProducts();
    } catch (err) {
      if (isCancellation(err)) return;
      setFeedback({
        type: 'error',
        message: getSafeErrorMessage(err, 'Lỗi lưu trữ sản phẩm. Vui lòng thử lại.'),
      });
    } finally {
      setArchiving(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      const exportParams = {
        ...((activeTab !== 'ALL' && activeTab !== 'OUT_OF_STOCK') ? { status: activeTab } : {}),
        ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
      };
      const res = await sellerProductApi.exportProductsExcelUrl(exportParams);
      const downloadUrl = res?.data?.download_url || res?.data?.export_url;
      if (downloadUrl) {
        if (downloadUrl.startsWith('http') || downloadUrl.startsWith('blob:')) {
          const link = document.createElement('a');
          link.href = downloadUrl;
          link.setAttribute('download', `taca_products_export_${Date.now()}.xlsx`);
          document.body.appendChild(link);
          link.click();
          link.remove();
          setFeedback(null);
          toast.success('Đang tải xuống tệp danh sách sản phẩm.');
        } else {
          // Tạo tệp CSV/Excel xuất dữ liệu thực tế cho Seller
          const csvRows = [
            ['Mã sản phẩm', 'Tên sản phẩm', 'Thương hiệu', 'Danh mục', 'Số phân loại', 'Tồn kho', 'Đã bán', 'Trạng thái'],
            ...items.map(p => [
              p.spu_code || p.slug || p.id,
              p.title || p.name,
              p.brand || '',
              p.category_name || p.primary_category_id || '',
              p.sku_count ?? (p.skus ? p.skus.length : 0),
              resolveSellerProductStock(p, inventoryByProduct) ?? '—',
              resolveSellerProductSoldCount(p) ?? '—',
              p.status || 'DRAFT'
            ])
          ];
          const csvContent = '\uFEFF' + csvRows.map(row => row.map(val => `"${String(sanitizeExcelCell(val)).replace(/"/g, '""')}"`).join(',')).join('\n');
          const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.setAttribute('download', `taca_products_export_${new Date().toISOString().slice(0, 10)}.csv`);
          document.body.appendChild(link);
          link.click();
          link.remove();
          URL.revokeObjectURL(url);
          setFeedback(null);
          toast.success('Đã xuất tệp CSV danh sách sản phẩm.');
        }
      } else {
        setFeedback({
          type: 'error',
          message: 'Không nhận được đường dẫn tải xuống từ hệ thống.',
        });
      }
    } catch (err) {
      if (isCancellation(err)) return;
      setFeedback({
        type: 'error',
        message: getSafeErrorMessage(err, 'Lỗi xuất dữ liệu. Vui lòng thử lại.'),
      });
    }
  };

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold text-slate-900 tracking-tight">
            Quản lý sản phẩm
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Quản lý SPU, biến thể SKU, tồn kho, giá và trạng thái hiển thị.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenCreateModal}
          className="px-5 py-2.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-[13px] shadow-sm transition-colors flex items-center gap-2 self-start sm:self-auto cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Thêm sản phẩm</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-[13px] font-semibold flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            Đóng
          </button>
        </div>
      )}

      {/* 4 Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {metrics.map((m) => (
          <MetricCard
            key={m.id}
            label={m.label}
            value={m.value}
            subtitle={m.subtitle}
            trend={m.trend}
            isPositive={m.isPositive}
            isWarning={m.isWarning}
          />
        ))}
      </div>

      {/* Filter and Action Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        {/* Search & Tabs */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1 min-w-0">
          {/* Search Input */}
          <div className="relative w-full sm:w-64 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              placeholder="Tìm tên sản phẩm, mã SKU..."
              aria-label="Tìm tên sản phẩm, mã SKU"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] focus:bg-white transition-all"
            />
          </div>

          {/* Filter Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#4F46E5] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Sort & Excel Import / Export Buttons */}
        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <select
            value={sort}
            aria-label="Sắp xếp sản phẩm"
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700 focus:outline-none focus:border-[#4F46E5]"
          >
            {PRODUCT_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            className="px-3.5 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-[12px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
            <span>Nhập Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-[12px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
            <span>Xuất Excel</span>
          </button>
        </div>
      </div>

      {/* SPU & SKU Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-12 bg-slate-100 rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <div className="py-12 px-6 text-center space-y-3">
            <div className="flex justify-center">
              {isAuthError ? (
                <Lock className="w-8 h-8 text-slate-400" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-8 h-8 text-rose-500" aria-hidden="true" />
              )}
            </div>
            <p className="text-rose-600 font-semibold text-[14px] max-w-lg mx-auto">
              {error}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              {isAuthError ? (
                <>
                  <button
                    type="button"
                    onClick={() => setIsLoginModalOpen(true)}
                    className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-xs shadow-sm transition-colors cursor-pointer"
                  >
                    Đăng nhập Người bán
                  </button>
                  {isMockMode() && (
                    <button
                      type="button"
                      onClick={() => {
                        quickDemoLogin();
                        loadProducts();
                      }}
                      className="px-4 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg font-bold text-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Zap className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      <span>Đăng nhập nhanh Demo</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => loadProducts()}
                  className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-xs shadow-sm transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              )}
            </div>
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="py-16 text-center flex flex-col items-center justify-center gap-3">
            <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
              <Package className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="text-slate-800 font-bold text-[15px]">
              Không tìm thấy sản phẩm nào phù hợp
            </div>
            <div className="text-slate-400 text-[13px] max-w-sm">
              Thử thay đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm để xem kết quả.
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingProduct(null);
                setIsEditorOpen(true);
              }}
              className="mt-1 px-4 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Thêm sản phẩm mới</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                  <th className="py-3.5 px-6">SẢN PHẨM / SPU</th>
                  <th className="py-3.5 px-6">BIẾN THỂ SKU</th>
                  <th className="py-3.5 px-6">GIÁ BÁN</th>
                  <th className="py-3.5 px-6">TỒN KHO</th>
                  <th className="py-3.5 px-6">ĐÃ BÁN</th>
                  <th className="py-3.5 px-6">TRẠNG THÁI</th>
                  <th className="py-3.5 px-6 text-right w-[300px] min-w-[300px]">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedItems.map((spu) => {
                  const spuId = spu.product_id || spu.id || spu.productId;
                  const isExpanded = expandedSpuId === spuId;
                  const stockValue = resolveSellerProductStock(spu, inventoryByProduct);
                  const soldValue = resolveSellerProductSoldCount(spu);
                  const isOutOfStock = stockValue !== null && stockValue === 0;
                  const priceInfo = resolveSellerProductPrice(spu);
                  const statusInfo = resolveSellerProductStatus(spu.status, isOutOfStock);
                  const mediaUrl = resolveSellerProductMediaUrl(spu);
                  const showImage = Boolean(mediaUrl) && !brokenImageIds.has(spuId);

                  return (
                    <Fragment key={spuId}>
                      <tr className="group hover:bg-slate-50/40 transition-colors">
                        {/* SPU column */}
                        <td className="py-4 px-6">
                          <div className="flex items-center gap-3">
                            {showImage ? (
                              <img
                                src={mediaUrl}
                                alt={spu.title || spu.name || 'Ảnh sản phẩm'}
                                width={40}
                                height={40}
                                loading="lazy"
                                decoding="async"
                                onError={() => {
                                  setBrokenImageIds((prev) => {
                                    const next = new Set(prev);
                                    next.add(spuId);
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
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 text-[14px]">
                                {spu.title || spu.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                                {spu.spu_code || spu.code || spu.slug || '—'}
                              </div>
                              {spu.status === 'BLOCKED' && spu.block_reason && (
                                <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded mt-1 font-medium inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" aria-hidden="true" />
                                  <span>Vi phạm: {spu.block_reason}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Variant summary */}
                        <td className="py-4 px-6 text-[#4F46E5] font-medium text-[12px] whitespace-nowrap">
                          {spu.sku_summary || `${spu.sku_count ?? (spu.skus ? spu.skus.length : 0)} SKU`}
                        </td>

                        {/* Price Range */}
                        <td className="py-4 px-6 font-extrabold text-slate-900 whitespace-nowrap">
                          <div>{priceInfo.display}</div>
                          {priceInfo.hasDiscount && (
                            <div className="text-[11px] font-medium text-slate-400 line-through">
                              {formatVndPrice(priceInfo.basePrice)}
                            </div>
                          )}
                        </td>

                        {/* Stock */}
                        <td className="py-4 px-6 whitespace-nowrap">
                          {stockValue !== null ? (
                            <span className={`font-bold ${isOutOfStock ? 'text-rose-600' : 'text-slate-800'}`}>
                              {stockValue.toLocaleString('vi-VN')}
                            </span>
                          ) : (
                            <span
                              title="Chưa có dữ liệu tồn kho cho sản phẩm này"
                              className="font-medium text-slate-400"
                            >
                              —
                            </span>
                          )}
                        </td>

                        {/* Sold */}
                        <td className="py-4 px-6 text-slate-600 font-medium whitespace-nowrap">
                          {soldValue !== null ? (
                            soldValue.toLocaleString('vi-VN')
                          ) : (
                            <span
                              title="Backend chưa cung cấp thống kê số lượng đã bán theo sản phẩm"
                              className="text-slate-400"
                            >
                              —
                            </span>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-4 px-6 whitespace-nowrap">
                          <StatusBadge
                            status={statusInfo.label}
                            type={statusInfo.type}
                          />
                        </td>

                        {/* Actions */}
                        <td className="py-4 px-6 text-right w-[300px] min-w-[300px]">
                          <div className="flex items-center justify-end gap-1.5 flex-nowrap">
                            {spu.skus && spu.skus.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedSpuId(isExpanded ? null : spuId)}
                                className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center gap-1"
                              >
                                <span>{isExpanded ? 'Thu gọn' : 'Xem SKU'}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(spu)}
                              className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-bold text-[#4F46E5] bg-indigo-50/70 hover:bg-indigo-100/80 border border-indigo-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                            >
                              Chỉnh sửa
                            </button>
                            {spu.status === 'BLOCKED' ? (
                              <span
                                title={spu.block_reason || 'Bị khóa bởi quản trị viên'}
                                className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-slate-400 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed inline-flex items-center justify-center"
                              >
                                Bị khóa
                              </span>
                            ) : spu.status === 'DRAFT' ? (
                              <button
                                type="button"
                                onClick={() => handleTogglePublish(spu)}
                                className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                              >
                                Đăng bán
                              </button>
                            ) : spu.status !== 'ARCHIVED' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleTogglePublish(spu)}
                                  className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                                >
                                  {spu.status === 'ACTIVE' ? 'Tạm ẩn' : 'Mở bán'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setArchiveTarget(spu)}
                                  className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-rose-600 bg-rose-50/70 hover:bg-rose-100/80 border border-rose-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                                >
                                  Lưu trữ
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleTogglePublish(spu)}
                                className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100/80 border border-emerald-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                              >
                                Khôi phục
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && spu.skus && spu.skus.length > 0 && (
                        <tr className="bg-slate-50/60">
                          <td colSpan={7} className="py-3 px-8">
                            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
                              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                Danh sách biến thể SKU ({spu.skus.length})
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                                {spu.skus.map((sku) => (
                                  <div key={sku.id || sku.sku_code} className="p-3 border border-slate-200 rounded-xl bg-slate-50/70 flex justify-between items-center text-[12px]">
                                    <div>
                                      <div className="font-semibold text-slate-800">{sku.name || sku.sku_code}</div>
                                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">{sku.sku_code}</div>
                                    </div>
                                    <div className="text-right">
                                      <div className="font-bold text-[#4F46E5]">{Number(sku.price?.sale_price || sku.price || 0).toLocaleString('vi-VN')} ₫</div>
                                      <div className="text-[11px] text-slate-500 mt-0.5">Kho: {sku.stock_display ?? 0}</div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>

            {meta.total > 0 && (
              <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600">
                <div>
                  Hiển thị <strong>{displayedItems.length}</strong> / tổng{' '}
                  <strong>{Number(meta.total).toLocaleString('vi-VN')}</strong> sản phẩm
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={size}
                    aria-label="Số sản phẩm mỗi trang"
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
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(archiveTarget)}
        title="Lưu trữ sản phẩm"
        message={`Bạn có chắc muốn chuyển sản phẩm "${archiveTarget?.title || archiveTarget?.name || ''}" vào danh sách lưu trữ? Sản phẩm sẽ ngừng hiển thị với khách hàng.`}
        confirmText="Chuyển vào lưu trữ"
        cancelText="Hủy bỏ"
        confirmVariant="danger"
        loading={archiving}
        onCancel={() => !archiving && setArchiveTarget(null)}
        onConfirm={handleConfirmArchiveProduct}
      />

      {/* Product SPU/SKU Editor Modal */}
      <ProductEditorModal
        isOpen={isEditorOpen}
        product={editingProduct}
        onClose={() => {
          setIsEditorOpen(false);
          setEditingProduct(null);
        }}
        onSave={() => {
          loadProducts();
        }}
      />

      {/* Product Excel Import Modal (#7b - #7e) */}
      <ProductImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onSuccess={() => {
          loadProducts();
        }}
      />

      {/* Seller Login Modal */}
      <SellerLoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onSuccess={() => {
          setIsLoginModalOpen(false);
          loadProducts();
        }}
      />
    </div>
  );
}
