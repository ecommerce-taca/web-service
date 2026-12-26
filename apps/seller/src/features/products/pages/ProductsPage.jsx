import { useState, useCallback, useRef } from 'react';
import { useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { Plus } from 'lucide-react';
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
  const togglingIdsRef = useRef(new Set());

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
        setSearchQuery={setSearchQuery}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        tabs={tabs}
        sort={sort}
        setSort={setSort}
        sortOptions={PRODUCT_SORT_OPTIONS}
        setPage={setPage}
        onOpenImport={() => setIsImportModalOpen(true)}
        onExportExcel={handleExportExcel}
      />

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
        setPage={setPage}
        size={size}
        setSize={setSize}
        onOpenLogin={() => setIsLoginModalOpen(true)}
        onRetry={loadProducts}
        onOpenEdit={handleOpenEditModal}
        onTogglePublish={handleTogglePublish}
        onRequestArchive={setArchiveTarget}
        onOpenCreate={handleOpenCreateModal}
      />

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
