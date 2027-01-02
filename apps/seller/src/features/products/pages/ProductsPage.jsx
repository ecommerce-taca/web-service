import { useState, useCallback, useMemo, useRef } from 'react';
import { useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { CheckCircle2, AlertTriangle, Plus, Send, EyeOff, X } from 'lucide-react';
import MetricCard from '../../../components/common/MetricCard';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ProductEditorModal from '../components/ProductEditorModal';
import ProductImportModal from '../components/ProductImportModal';
import SellerProductsToolbar from '../components/SellerProductsToolbar';
import SellerProductsTable from '../components/SellerProductsTable';
import SellerLoginModal from '../../../components/common/SellerLoginModal';
import sellerProductApi from '../services/seller-product.api';
import { useSellerProducts } from '../hooks/useSellerProducts';
import {
  getSellerProductId,
  partitionBulkPublishSelection,
  partitionBulkUnpublishSelection,
  resolveSellerProductSoldCount,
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
  const [brokenImageIds, setBrokenImageIds] = useState(() => new Set());
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [expandedSpuId, setExpandedSpuId] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archiving, setArchiving] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkPublishing, setBulkPublishing] = useState(false);
  const [bulkUnpublishConfirmOpen, setBulkUnpublishConfirmOpen] = useState(false);
  const [bulkUnpublishing, setBulkUnpublishing] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const togglingIdsRef = useRef(new Set());
  const archivingRef = useRef(false);
  const bulkUnpublishRef = useRef(false);

  const handleAuthRequired = useCallback(() => {
    setIsLoginModalOpen(true);
  }, []);

  const {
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
  } = useSellerProducts({ onAuthRequired: handleAuthRequired });

  const tabs = [
    { id: 'ALL', label: 'Tất cả' },
    { id: 'ACTIVE', label: 'Đang bán' },
    { id: 'DRAFT', label: 'Bản nháp' },
    { id: 'OUT_OF_STOCK', label: 'Hết hàng' },
    { id: 'INACTIVE', label: 'Tạm ẩn' },
    { id: 'BLOCKED', label: 'Bị khóa' },
    { id: 'ARCHIVED', label: 'Đã lưu trữ' },
  ];

  const clearSelection = useCallback(() => {
    setSelectedIds([]);
  }, []);

  const handlePageChange = useCallback(
    (nextPage) => {
      setPage(nextPage);
      clearSelection();
    },
    [setPage, clearSelection]
  );

  const handleSizeChange = useCallback(
    (nextSize) => {
      setSize(nextSize);
      clearSelection();
    },
    [setSize, clearSelection]
  );

  const handleSortChange = useCallback(
    (nextSort) => {
      setSort(nextSort);
      clearSelection();
    },
    [setSort, clearSelection]
  );

  const handleTabChange = useCallback(
    (nextTab) => {
      setActiveTab(nextTab);
      clearSelection();
    },
    [setActiveTab, clearSelection]
  );

  const handleSearchChange = useCallback(
    (nextQuery) => {
      setSearchQuery(nextQuery);
      clearSelection();
    },
    [setSearchQuery, clearSelection]
  );

  const selectedProducts = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const idSet = new Set(selectedIds);
    return displayedItems.filter((spu) => idSet.has(getSellerProductId(spu)));
  }, [selectedIds, displayedItems]);

  const {
    eligibleItems: eligibleSelectedItems,
    ineligibleItems: ineligibleSelectedItems,
  } = useMemo(() => partitionBulkPublishSelection(selectedProducts), [selectedProducts]);

  const {
    eligibleItems: eligibleUnpublishItems,
    ineligibleItems: ineligibleUnpublishItems,
  } = useMemo(() => partitionBulkUnpublishSelection(selectedProducts), [selectedProducts]);

  const handleToggleSelect = useCallback((productId, checked) => {
    if (!productId) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(productId);
      else next.delete(productId);
      return Array.from(next);
    });
  }, []);

  const handleToggleSelectAll = useCallback((checked, visibleIds = []) => {
    setSelectedIds(checked ? Array.from(new Set(visibleIds.filter(Boolean))) : []);
  }, []);

  const handleOpenBulkPublishConfirm = () => {
    if (bulkPublishing || selectedProducts.length === 0) return;
    if (eligibleSelectedItems.length === 0) {
      toast.warning('Không có sản phẩm nào đủ điều kiện đăng bán trong lựa chọn hiện tại.');
      return;
    }
    setBulkConfirmOpen(true);
  };

  const handleConfirmBulkPublish = async () => {
    if (bulkPublishing || selectedProducts.length === 0 || eligibleSelectedItems.length === 0) {
      return;
    }
    setBulkPublishing(true);
    setBulkResult(null);
    setFeedback(null);
    try {
      const result = await sellerProductApi.bulkPublishProducts(selectedProducts, {
        concurrency: 3,
      });
      const succeeded = Array.isArray(result?.succeeded) ? result.succeeded : [];
      const failed = Array.isArray(result?.failed) ? result.failed : [];
      const skipped = Array.isArray(result?.skipped) ? result.skipped : [];

      setBulkResult({ succeeded, failed, skipped });
      setBulkConfirmOpen(false);
      setSelectedIds([]);

      if (failed.length === 0 && skipped.length === 0 && succeeded.length > 0) {
        toast.success(`Đã đăng bán thành công ${succeeded.length} sản phẩm.`);
      } else if (succeeded.length > 0) {
        const parts = [`Đã đăng bán ${succeeded.length} sản phẩm`];
        if (failed.length > 0) parts.push(`${failed.length} thất bại`);
        if (skipped.length > 0) parts.push(`${skipped.length} bỏ qua`);
        toast.warning(`${parts.join(', ')}. Vui lòng xem chi tiết kết quả.`);
      } else {
        toast.error('Không thể đăng bán các sản phẩm đã chọn. Vui lòng xem chi tiết nguyên nhân.');
      }

      loadProducts();
    } catch (err) {
      if (isCancellation(err)) return;
      setBulkConfirmOpen(false);
      setFeedback({
        type: 'error',
        message: getSafeErrorMessage(err, 'Không thể thực hiện đăng bán hàng loạt. Vui lòng thử lại.'),
      });
    } finally {
      setBulkPublishing(false);
    }
  };

  const handleOpenBulkUnpublishConfirm = () => {
    if (bulkPublishing || bulkUnpublishing || selectedProducts.length === 0) return;
    if (eligibleUnpublishItems.length === 0) {
      toast.warning('Không có sản phẩm nào đang bán để tạm ẩn trong lựa chọn hiện tại.');
      return;
    }
    setBulkUnpublishConfirmOpen(true);
  };

  const handleConfirmBulkUnpublish = async () => {
    if (
      bulkUnpublishRef.current ||
      bulkPublishing ||
      bulkUnpublishing ||
      selectedProducts.length === 0 ||
      eligibleUnpublishItems.length === 0
    ) {
      return;
    }
    bulkUnpublishRef.current = true;
    setBulkUnpublishing(true);
    setBulkResult(null);
    setFeedback(null);
    try {
      const result = await sellerProductApi.bulkUnpublishProducts(selectedProducts, {
        concurrency: 3,
      });
      const succeeded = Array.isArray(result?.succeeded) ? result.succeeded : [];
      const failed = Array.isArray(result?.failed) ? result.failed : [];
      const skipped = Array.isArray(result?.skipped) ? result.skipped : [];

      setBulkResult({ action: 'unpublish', succeeded, failed, skipped });
      setBulkUnpublishConfirmOpen(false);
      setSelectedIds([]);

      if (failed.length === 0 && skipped.length === 0 && succeeded.length > 0) {
        toast.success(`Đã tạm ẩn ${succeeded.length} sản phẩm.`);
      } else if (succeeded.length > 0) {
        const parts = [`Đã tạm ẩn ${succeeded.length} sản phẩm`];
        if (failed.length > 0) parts.push(`${failed.length} thất bại`);
        if (skipped.length > 0) parts.push(`${skipped.length} bỏ qua`);
        toast.warning(`${parts.join(', ')}. Vui lòng xem chi tiết kết quả.`);
      } else {
        toast.error('Không thể tạm ẩn các sản phẩm đã chọn. Vui lòng xem chi tiết nguyên nhân.');
      }

      loadProducts();
    } catch (err) {
      if (isCancellation(err)) return;
      setBulkUnpublishConfirmOpen(false);
      setFeedback({
        type: 'error',
        message: getSafeErrorMessage(err, 'Không thể thực hiện tạm ẩn hàng loạt. Vui lòng thử lại.'),
      });
    } finally {
      bulkUnpublishRef.current = false;
      setBulkUnpublishing(false);
    }
  };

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
    const status = String(spu?.status || '').toUpperCase();
    if (status === 'BLOCKED' || status === 'ARCHIVED') {
      toast.warning(
        status === 'BLOCKED'
          ? 'Sản phẩm đang bị khóa bởi quản trị viên nên không thể đăng bán.'
          : 'Sản phẩm đã lưu trữ vĩnh viễn và không thể khôi phục.'
      );
      return;
    }
    const productId = spu.product_id || spu.id || spu.productId;
    if (!productId || togglingIdsRef.current.has(productId)) return;
    togglingIdsRef.current.add(productId);
    try {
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
      const errStatus = err?.response?.status;
      const errCode = String(err?.response?.data?.error?.code || '').toUpperCase();
      if (errStatus === 409 || errCode.includes('VERSION_CONFLICT')) {
        loadProducts();
      }
      setFeedback({
        type: 'error',
        message: getSafeErrorMessage(err, 'Thao tác thất bại. Vui lòng thử lại.'),
      });
    } finally {
      togglingIdsRef.current.delete(productId);
    }
  };

  const handleConfirmArchiveProduct = async () => {
    if (!archiveTarget || archivingRef.current) return;
    const isDraftArchive = archiveTarget.status === 'DRAFT';
    archivingRef.current = true;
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
      toast.success(
        isDraftArchive
          ? 'Đã lưu trữ bản nháp thành công'
          : `Đã chuyển sản phẩm "${archiveTarget.title || archiveTarget.name}" vào lưu trữ.`
      );
      setSelectedIds((prev) => prev.filter((id) => id !== productId));
      setFeedback(null);
      setArchiveTarget(null);
      if (isDraftArchive && activeTab === 'DRAFT' && items.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        loadProducts();
      }
    } catch (err) {
      if (isCancellation(err)) return;
      setFeedback({
        type: 'error',
        message: getSafeErrorMessage(err, 'Lỗi lưu trữ sản phẩm. Vui lòng thử lại.'),
      });
    } finally {
      archivingRef.current = false;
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
          const ext = String(res?.data?.format || 'csv').toLowerCase();
          const link = document.createElement('a');
          link.href = downloadUrl;
          link.setAttribute('download', `taca_products_export_${Date.now()}.${ext}`);
          link.setAttribute('target', '_blank');
          link.setAttribute('rel', 'noopener noreferrer');
          document.body.appendChild(link);
          link.click();
          link.remove();
          setFeedback(null);
          toast.success('Đang tải xuống tệp danh sách sản phẩm (CSV).');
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

      <SellerProductsToolbar
        searchQuery={searchQuery}
        setSearchQuery={handleSearchChange}
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        tabs={tabs}
        sort={sort}
        setSort={handleSortChange}
        sortOptions={PRODUCT_SORT_OPTIONS}
        setPage={handlePageChange}
        onOpenImport={() => setIsImportModalOpen(true)}
        onExportExcel={handleExportExcel}
      />

      {bulkResult && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-[13px] space-y-2.5 ${
            bulkResult.failed.length > 0
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : bulkResult.skipped.length > 0
                ? 'bg-indigo-50/70 border-indigo-200 text-slate-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 font-bold">
              {bulkResult.failed.length > 0 ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              )}
              <span>
                {bulkResult.action === 'unpublish'
                  ? 'Kết quả tạm ẩn hàng loạt: '
                  : 'Kết quả đăng bán hàng loạt: '}
                {bulkResult.succeeded.length} thành công
                {bulkResult.failed.length > 0 ? ` · ${bulkResult.failed.length} thất bại` : ''}
                {bulkResult.skipped.length > 0 ? ` · ${bulkResult.skipped.length} bỏ qua` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setBulkResult(null)}
              aria-label="Đóng kết quả đăng bán hàng loạt"
              className="text-slate-500 hover:text-slate-800 cursor-pointer shrink-0 p-0.5"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {bulkResult.succeeded.length > 0 && (
            <div className="text-[12px] text-emerald-800">
              <strong>Thành công ({bulkResult.succeeded.length}):</strong>{' '}
              {bulkResult.succeeded.slice(0, 5).map((item) => item.title).join(', ')}
              {bulkResult.succeeded.length > 5
                ? ` và ${bulkResult.succeeded.length - 5} sản phẩm khác.`
                : '.'}
            </div>
          )}

          {bulkResult.failed.length > 0 && (
            <div className="space-y-1 text-[12px] text-rose-800">
              <div className="font-bold">Thất bại ({bulkResult.failed.length}):</div>
              <ul className="list-disc pl-5 space-y-0.5">
                {bulkResult.failed.map((item) => (
                  <li key={item.productId}>
                    <strong>{item.title}</strong>: {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {bulkResult.skipped.length > 0 && (
            <div className="space-y-1 text-[12px] text-slate-700">
              <div className="font-bold">Bỏ qua do không đủ điều kiện ({bulkResult.skipped.length}):</div>
              <ul className="list-disc pl-5 space-y-0.5">
                {bulkResult.skipped.map((item) => (
                  <li key={item.productId}>
                    <strong>{item.title}</strong>: {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {selectedProducts.length > 0 && (
        <div
          role="region"
          aria-label="Thao tác hàng loạt sản phẩm"
          className="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3 shadow-sm space-y-2"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center flex-wrap gap-2 text-[13px]">
              <span className="font-bold text-indigo-950">
                Đã chọn {selectedProducts.length} sản phẩm
              </span>
              {ineligibleSelectedItems.length > 0 && (
                <span className="text-[12px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                  {eligibleSelectedItems.length} đủ điều kiện · {ineligibleSelectedItems.length} bỏ qua
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={bulkPublishing || bulkUnpublishing || eligibleSelectedItems.length === 0}
                onClick={handleOpenBulkPublishConfirm}
                title={
                  eligibleSelectedItems.length === 0
                    ? 'Không có sản phẩm nào đủ điều kiện đăng bán'
                    : 'Đăng bán các sản phẩm đủ điều kiện'
                }
                className="px-4 py-1.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-[12px] shadow-sm transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {bulkPublishing
                    ? 'Đang đăng bán...'
                    : eligibleSelectedItems.length > 0
                      ? `Đăng bán (${eligibleSelectedItems.length})`
                      : 'Đăng bán'}
                </span>
              </button>
              <button
                type="button"
                disabled={bulkUnpublishing || bulkPublishing || eligibleUnpublishItems.length === 0}
                onClick={handleOpenBulkUnpublishConfirm}
                title={
                  eligibleUnpublishItems.length === 0
                    ? 'Không có sản phẩm nào đang bán để tạm ẩn'
                    : 'Tạm ẩn các sản phẩm đang bán đã chọn'
                }
                className="px-4 py-1.5 bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 rounded-lg font-bold text-[12px] shadow-sm transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {bulkUnpublishing
                    ? 'Đang tạm ẩn...'
                    : 'Tạm ẩn'}
                </span>
              </button>
              <button
                type="button"
                disabled={bulkPublishing || bulkUnpublishing}
                onClick={clearSelection}
                className="px-3.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg font-semibold text-[12px] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Bỏ chọn
              </button>
            </div>
          </div>

          {eligibleSelectedItems.length === 0 && ineligibleSelectedItems.length > 0 && (
            <div className="text-[12px] text-amber-900 bg-amber-50/80 border border-amber-200 rounded-lg px-3 py-2 space-y-1">
              <div className="font-semibold">
                Không thể đăng bán các sản phẩm đã chọn:
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {ineligibleSelectedItems.slice(0, 5).map((item) => (
                  <li key={item.productId}>
                    <strong>{item.title}</strong>: {item.reason}
                  </li>
                ))}
                {ineligibleSelectedItems.length > 5 && (
                  <li>và {ineligibleSelectedItems.length - 5} sản phẩm không đủ điều kiện khác.</li>
                )}
              </ul>
            </div>
          )}
        </div>
      )}

      {activeTab === 'OUT_OF_STOCK' && meta.total_pages > 1 && (
        <p className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 m-0">
          Tab <strong>Hết hàng</strong> đang lọc theo dữ liệu tồn kho trên trang hiện tại ({items.length}/{meta.total} sản phẩm). Chuyển trang bên dưới để kiểm tra thêm.
        </p>
      )}

      <SellerProductsTable
        loading={loading}
        error={error}
        isAuthError={isAuthError}
        displayedItems={displayedItems}
        inventoryByProduct={inventoryByProduct}
        brokenImageIds={brokenImageIds}
        setBrokenImageIds={setBrokenImageIds}
        expandedSpuId={expandedSpuId}
        setExpandedSpuId={setExpandedSpuId}
        meta={meta}
        page={page}
        setPage={handlePageChange}
        size={size}
        setSize={handleSizeChange}
        selectedIds={selectedIds}
        onToggleSelect={handleToggleSelect}
        onToggleSelectAll={handleToggleSelectAll}
        selectionDisabled={bulkPublishing || bulkUnpublishing}
        onOpenLogin={() => setIsLoginModalOpen(true)}
        onRetry={loadProducts}
        onOpenEdit={handleOpenEditModal}
        onTogglePublish={handleTogglePublish}
        onRequestArchive={setArchiveTarget}
        onOpenCreate={handleOpenCreateModal}
      />

      <ConfirmDialog
        isOpen={bulkConfirmOpen}
        title="Xác nhận đăng bán hàng loạt"
        tone="info"
        description={
          <div className="space-y-2.5">
            <p className="m-0">
              Bạn có chắc muốn đăng bán <strong>{eligibleSelectedItems.length} sản phẩm</strong> đủ điều kiện?
            </p>
            {eligibleSelectedItems.length > 0 && (
              <ul className="list-disc pl-5 text-[12px] space-y-0.5 m-0">
                {eligibleSelectedItems.slice(0, 5).map((item) => (
                  <li key={getSellerProductId(item)}>
                    {item.title || item.name || getSellerProductId(item)}
                  </li>
                ))}
                {eligibleSelectedItems.length > 5 && (
                  <li>và {eligibleSelectedItems.length - 5} sản phẩm khác.</li>
                )}
              </ul>
            )}
            {ineligibleSelectedItems.length > 0 && (
              <div className="text-[12px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-2.5 space-y-1">
                <div className="font-semibold">
                  Sẽ bỏ qua {ineligibleSelectedItems.length} sản phẩm không đủ điều kiện:
                </div>
                <ul className="list-disc pl-4 space-y-0.5 m-0">
                  {ineligibleSelectedItems.slice(0, 5).map((item) => (
                    <li key={item.productId}>
                      <strong>{item.title}</strong>: {item.reason}
                    </li>
                  ))}
                  {ineligibleSelectedItems.length > 5 && (
                    <li>và {ineligibleSelectedItems.length - 5} sản phẩm khác.</li>
                  )}
                </ul>
              </div>
            )}
            <p className="text-[11px] text-slate-600 m-0">
              Hệ thống sẽ kiểm tra đầy đủ điều kiện xuất bản (mô tả, ảnh bìa, danh mục, SKU, giá bán và KYC gian hàng) cho từng sản phẩm khi gửi yêu cầu.
            </p>
          </div>
        }
        confirmText={`Đăng bán ${eligibleSelectedItems.length} sản phẩm`}
        cancelText="Hủy bỏ"
        loading={bulkPublishing}
        onCancel={() => !bulkPublishing && setBulkConfirmOpen(false)}
        onConfirm={handleConfirmBulkPublish}
      />

      <ConfirmDialog
        isOpen={bulkUnpublishConfirmOpen}
        title="Tạm ẩn sản phẩm?"
        tone="warning"
        description={
          <div className="space-y-2.5">
            <p className="m-0">
              Bạn có chắc chắn muốn tạm ẩn <strong>{eligibleUnpublishItems.length} sản phẩm</strong> đã chọn? Các sản phẩm này sẽ không còn hiển thị công khai trên gian hàng.
            </p>
            {ineligibleUnpublishItems.length > 0 && (
              <div className="text-[12px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-2.5 space-y-1">
                <div className="font-semibold">
                  Sẽ bỏ qua {ineligibleUnpublishItems.length} sản phẩm không đủ điều kiện:
                </div>
                <ul className="list-disc pl-4 space-y-0.5 m-0">
                  {ineligibleUnpublishItems.slice(0, 5).map((item) => (
                    <li key={item.productId}>
                      <strong>{item.title}</strong>: {item.reason}
                    </li>
                  ))}
                  {ineligibleUnpublishItems.length > 5 && (
                    <li>và {ineligibleUnpublishItems.length - 5} sản phẩm khác.</li>
                  )}
                </ul>
              </div>
            )}
          </div>
        }
        confirmText="Xác nhận tạm ẩn"
        cancelText="Hủy"
        loading={bulkUnpublishing}
        onCancel={() => !bulkUnpublishing && setBulkUnpublishConfirmOpen(false)}
        onConfirm={handleConfirmBulkUnpublish}
      />

      <ConfirmDialog
        isOpen={Boolean(archiveTarget)}
        title={archiveTarget?.status === 'DRAFT' ? 'Lưu trữ bản nháp?' : 'Lưu trữ sản phẩm'}
        message={
          archiveTarget?.status === 'DRAFT'
            ? `Sản phẩm "${archiveTarget?.title || archiveTarget?.name || ''}" sẽ được chuyển vào danh sách đã lưu trữ. Theo chức năng hiện tại, sản phẩm đã lưu trữ không thể khôi phục hoặc tiếp tục chỉnh sửa. Bạn có chắc chắn muốn tiếp tục?`
            : `Bạn có chắc muốn chuyển sản phẩm "${archiveTarget?.title || archiveTarget?.name || ''}" vào danh sách lưu trữ? Sản phẩm sẽ ngừng hiển thị với khách hàng.`
        }
        confirmText={archiveTarget?.status === 'DRAFT' ? 'Lưu trữ' : 'Chuyển vào lưu trữ'}
        cancelText={archiveTarget?.status === 'DRAFT' ? 'Hủy' : 'Hủy bỏ'}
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
