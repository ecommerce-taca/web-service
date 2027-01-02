import { useState, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { lookupBusinessError } from '../../../../../../shared/utils/error-registry';
import {
  Package,
  X,
  Download,
  RefreshCw,
} from 'lucide-react';
import MetricCard from '../../../components/common/MetricCard';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import OrderDetailModal from '../components/OrderDetailModal';
import PrepareShipmentModal from '../components/PrepareShipmentModal';
import CancelOrderModal from '../components/CancelOrderModal';
import SellerOrdersToolbar from '../components/SellerOrdersToolbar';
import SellerOrdersTable from '../components/SellerOrdersTable';
import {
  SELLER_ORDER_TABS,
  normalizeSellerTabKey,
} from '../utils/sellerOrderAdapter';
import { useSellerOrders } from '../hooks/useSellerOrders';
import {
  fulfillSellerOrder,
  bulkAcceptSellerOrders,
  exportSellerOrders,
  getSellerOrderById,
} from '../services/seller-order.api';
const ORDER_SORT_OPTIONS = [
  { value: 'newest', label: 'Mới nhất (trang hiện tại)' },
  { value: 'oldest', label: 'Cũ nhất (trang hiện tại)' },
  { value: 'amount_desc', label: 'Giá trị cao nhất' },
  { value: 'amount_asc', label: 'Giá trị thấp nhất' },
];

const createBulkKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `bulk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export default function OrdersPage() {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = normalizeSellerTabKey(searchParams.get('tab'));


  const {
    ordersData,
    loading,
    error,
    reconcilingIds,
    setReconcilingIds,
    selectedIds,
    setSelectedIds,
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    sort,
    setSort,
    page,
    setPage,
    size,
    setSize,
    fetchOrders,
    summaryCards,
  } = useSellerOrders({ initialTab });

  const [feedback, setFeedback] = useState(null);
  const [bulkFailures, setBulkFailures] = useState([]);
  const [inFlightAcceptIds, setInFlightAcceptIds] = useState({});
  const inFlightAcceptRef = useRef(new Set());
  // Export panel state (from/to phục vụ riêng GET /seller/orders/export)
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFromDate, setExportFromDate] = useState('');
  const [exportToDate, setExportToDate] = useState('');
  const [exportFormat, setExportFormat] = useState('xlsx');
  const [exporting, setExporting] = useState(false);

  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const bulkKeyRef = useRef(createBulkKey());

  const [selectedOrderDetail, setSelectedOrderDetail] = useState(null);
  const [selectedOrderShipment, setSelectedOrderShipment] = useState(null);
  const [selectedOrderCancel, setSelectedOrderCancel] = useState(null);

  const handleSelectTab = (tabId) => {
    const normalized = normalizeSellerTabKey(tabId);
    setActiveTab(normalized);
    setPage(1);
    const nextParams = new URLSearchParams(searchParams);
    if (normalized === 'ALL') nextParams.delete('tab');
    else nextParams.set('tab', normalized);
    setSearchParams(nextParams, { replace: true });
  };

  // Lọc và sắp xếp client-side trên dữ liệu của trang hiện tại (vì GET /seller/orders chưa có search/sort)
  const visibleItems = useMemo(() => {
    let list = [...(ordersData.items || [])];
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (item) =>
          (item.orderNumber || '').toLowerCase().includes(q) ||
          (item.id || '').toLowerCase().includes(q) ||
          (item.buyerNameMasked || '').toLowerCase().includes(q) ||
          (item.statusLabel || '').toLowerCase().includes(q)
      );
    }
    if (sort === 'amount_desc') {
      list.sort((a, b) => (b.grandTotal || 0) - (a.grandTotal || 0));
    } else if (sort === 'amount_asc') {
      list.sort((a, b) => (a.grandTotal || 0) - (b.grandTotal || 0));
    } else if (sort === 'oldest') {
      list.sort(
        (a, b) =>
          new Date(a.placedAt || 0).getTime() - new Date(b.placedAt || 0).getTime()
      );
    }
    return list;
  }, [ordersData.items, searchQuery, sort]);

  const acceptableOnPage = useMemo(
    () => visibleItems.filter((item) => item.canAccept && !reconcilingIds[item.id]),
    [visibleItems, reconcilingIds]
  );

  const targetBulkIds = useMemo(() => {
    if (selectedIds.length > 0) return selectedIds;
    return acceptableOnPage.map((o) => o.id);
  }, [selectedIds, acceptableOnPage]);

  const handleOpenBulkAccept = () => {
    if (targetBulkIds.length === 0) {
      toast.info('Hiện không có đơn hàng nào ở trạng thái Chờ xác nhận trên trang này.');
      return;
    }
    bulkKeyRef.current = createBulkKey();
    setBulkConfirmOpen(true);
  };

  const handleConfirmBulkAccept = async () => {
    if (targetBulkIds.length === 0 || bulkSubmitting) return;
    setBulkSubmitting(true);
    setBulkFailures([]);
    try {
      const res = await bulkAcceptSellerOrders(targetBulkIds, {
        idempotencyKey: bulkKeyRef.current,
      });
      const data = res?.data ?? res;
      const failedList = Array.isArray(data?.failed)
        ? data.failed
        : Array.isArray(res?.failed)
        ? res.failed
        : [];
      const failedCount = res?.meta?.failed_count ?? failedList.length;
      const succeededCount =
        res?.meta?.succeeded_count ??
        (Array.isArray(data?.succeeded) ? data.succeeded.length : targetBulkIds.length - failedCount);

      if (failedCount > 0) {
        setBulkFailures(failedList);
        toast.warning(`Đã xác nhận ${succeededCount} đơn, có ${failedCount} đơn không thể xác nhận.`);
      } else {
        toast.success(
          `Đã xác nhận hàng loạt ${succeededCount} đơn hàng thành công! Các đơn đã chuyển sang Đang chuẩn bị.`
        );
      }
      setBulkConfirmOpen(false);
      fetchOrders({ refreshCounts: true });
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Lỗi khi thực hiện xác nhận hàng loạt. Vui lòng thử lại.'));
      }
    } finally {
      setBulkSubmitting(false);
    }
  };

  const handleAcceptSingleOrder = async (ord) => {
    if (!ord?.id || inFlightAcceptRef.current.has(ord.id)) return;
    inFlightAcceptRef.current.add(ord.id);
    setInFlightAcceptIds((prev) => ({ ...prev, [ord.id]: true }));
    setFeedback(null);
    try {
      let targetVersion = ord.version ?? 1;
      if (ord.isSummaryOnly) {
        const freshOrder = await getSellerOrderById(ord.id);
        if (freshOrder && freshOrder.version !== undefined && freshOrder.version !== null) {
          targetVersion = freshOrder.version;
        }
      }
      await fulfillSellerOrder(ord.id, {
        action: 'ACCEPT',
        version: targetVersion,
      });
      toast.success(`Đã xác nhận đơn #${ord.orderNumber || ord.id}. Bây giờ bạn có thể chuẩn bị bàn giao vận chuyển.`);
      fetchOrders({ refreshCounts: true });
    } catch (err) {
      if (!isCancellation(err)) {
        const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
        const errReason =
          err?.response?.data?.error?.details?.reason || err?.response?.data?.details?.reason;
        if (
          errCode === 'ORDER_VERSION_CONFLICT' ||
          (err?.response?.status === 409 &&
            errReason !== 'SHOP_WAREHOUSE_MISSING' &&
            errCode !== 'ORDER_STATE_INVALID' &&
            errCode !== 'ORDER_IDEMPOTENCY_CONFLICT')
        ) {
          toast.warning('Trạng thái đơn hàng vừa thay đổi trên máy chủ. Đã làm mới danh sách để đồng bộ.');
          fetchOrders({ refreshCounts: true });
        } else {
          toast.error(getSafeErrorMessage(err, `Không thể xác nhận đơn ${ord.orderNumber || ord.id}.`));
        }
      }
    } finally {
      inFlightAcceptRef.current.delete(ord.id);
      setInFlightAcceptIds((prev) => {
        const next = { ...prev };
        delete next[ord.id];
        return next;
      });
    }
  };

  const handleShipmentConfirm = async (ord) => {
    setFeedback(null);
    const result = await fulfillSellerOrder(ord.id, {
      action: 'SHIP',
      carrier: ord.carrier,
      version: ord.version ?? 1,
      idempotencyKey: ord.idempotencyKey,
    });

    if (result?.isPendingReconciliation) {
      setReconcilingIds((prev) => ({ ...prev, [ord.id]: true }));
      toast.warning(
        `Đơn #${ord.orderNumber || ord.id} đang chờ đối soát tạo vận đơn. Vui lòng kiểm tra lại sau giây lát.`
      );
      fetchOrders({ refreshCounts: true });
      return result;
    }

    toast.success(
      `Đơn hàng #${ord.orderNumber || ord.id} đã bàn giao cho ${ord.carrierName || ord.carrier}!`
    );
    fetchOrders({ refreshCounts: true });
    return result;
  };

  const handleExportOrders = async (e) => {
    e?.preventDefault();
    if (exportFromDate && exportToDate && exportFromDate > exportToDate) {
      setFeedback({
        type: 'error',
        text: 'Ngày bắt đầu không được lớn hơn ngày kết thúc.',
      });
      return;
    }

    setExporting(true);
    setFeedback(null);
    try {
      const res = await exportSellerOrders({
        status: activeTab !== 'ALL' ? activeTab : undefined,
        from: exportFromDate || undefined,
        to: exportToDate || undefined,
        format: exportFormat,
      });

      if (res?.export_url) {
        const link = document.createElement('a');
        link.href = res.export_url;
        link.setAttribute('download', `orders_export_${Date.now()}.${exportFormat}`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        toast.success(
          `Đã xuất ${res?.row_count ?? visibleItems.length} đơn hàng ra file ${exportFormat.toUpperCase()} thành công!`
        );
        setExportOpen(false);
      } else {
        toast.warning(
          'Máy chủ đã tiếp nhận yêu cầu xuất file nhưng chưa trả về đường dẫn tải xuống. Vui lòng thử lại sau.'
        );
      }
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Không thể xuất danh sách đơn hàng. Vui lòng thử lại.'));
      }
    } finally {
      setExporting(false);
    }
  };

  const handleCancelSuccess = (res) => {
    const matched = (ordersData?.items || []).find((o) => o.id === res?.order_id);
    const label = res?.order_number || res?.orderNumber || matched?.orderNumber || '';
    toast.success(label ? `Đã hủy đơn hàng #${label} thành công!` : 'Đã hủy đơn hàng thành công!');
    fetchOrders({ refreshCounts: true });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold text-slate-900 tracking-tight">
            Xử lý đơn hàng
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Theo dõi trạng thái, xác nhận đơn, chuẩn bị vận chuyển và xuất báo cáo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => fetchOrders({ refreshCounts: true })}
            disabled={loading}
            className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg font-semibold text-[13px] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={() => setExportOpen((v) => !v)}
            className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg font-semibold text-[13px] transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <span>Xuất báo cáo</span>
          </button>
          <button
            type="button"
            onClick={handleOpenBulkAccept}
            className="px-4 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-[13px] shadow-sm transition-colors flex items-center gap-2 cursor-pointer"
          >
            <Package className="w-4 h-4" aria-hidden="true" />
            <span>
              {selectedIds.length > 0 ? `Xác nhận ${selectedIds.length} đơn đã chọn` : 'Xác nhận hàng loạt'}
            </span>
          </button>
        </div>
      </div>

      {/* Export Form Drawer (from/to UTC riêng cho /seller/orders/export) */}
      {exportOpen && (
        <form
          onSubmit={handleExportOrders}
          className="bg-white rounded-xl border border-indigo-200 p-4 shadow-sm space-y-3"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[14px] font-bold text-slate-900">
                Xuất danh sách đơn hàng (tối đa 10.000 dòng)
              </h2>
              <p className="text-[12px] text-slate-500">
                Đang áp dụng bộ lọc trạng thái: <strong>{SELLER_ORDER_TABS.find((t) => t.id === activeTab)?.label}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExportOpen(false)}
              aria-label="Đóng khung xuất file"
              className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-3 text-[12px]">
            <div>
              <label htmlFor="export-from-date" className="block font-semibold text-slate-700 mb-1">
                Từ ngày
              </label>
              <input
                id="export-from-date"
                type="date"
                value={exportFromDate}
                onChange={(e) => setExportFromDate(e.target.value)}
                className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-800"
              />
            </div>
            <div>
              <label htmlFor="export-to-date" className="block font-semibold text-slate-700 mb-1">
                Đến ngày
              </label>
              <input
                id="export-to-date"
                type="date"
                value={exportToDate}
                onChange={(e) => setExportToDate(e.target.value)}
                className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-800"
              />
            </div>
            <div>
              <label htmlFor="export-format" className="block font-semibold text-slate-700 mb-1">
                Định dạng
              </label>
              <select
                id="export-format"
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value)}
                className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-800 font-semibold"
              >
                <option value="xlsx">Excel (.xlsx)</option>
                <option value="csv">CSV (.csv)</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={exporting}
              className="px-4 py-1.5 bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 text-white rounded-lg font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{exporting ? 'Đang tạo file...' : 'Tải file xuống'}</span>
            </button>
          </div>
        </form>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-[13px] font-semibold flex items-center justify-between transition-all ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-indigo-50 border-indigo-200 text-indigo-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Đóng thông báo"
            className="text-slate-400 hover:text-slate-600 p-1 ml-3 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {bulkFailures.length > 0 && (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-bold text-amber-900">
              Một số đơn không thể xác nhận hàng loạt ({bulkFailures.length}):
            </span>
            <button
              type="button"
              onClick={() => setBulkFailures([])}
              className="text-amber-700 hover:text-amber-900 p-1 cursor-pointer"
              aria-label="Đóng danh sách lỗi"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <ul className="text-[12px] text-amber-800 space-y-1 pl-4 list-disc m-0">
            {bulkFailures.map((f, idx) => {
              const matched = (ordersData?.items || []).find((o) => o.id === f.order_id);
              const label = f.order_number || matched?.orderNumber || `đơn #${idx + 1}`;
              return (
                <li key={`${f.order_id}-${idx}`}>
                  <span className="font-semibold">{label}</span>:{' '}
                  {f.message || lookupBusinessError(f.error_code)?.message || 'Không thể xác nhận đơn hàng'}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* 4 Live Status Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {summaryCards.map((m) => (
          <MetricCard
            key={m.id}
            label={m.label}
            value={m.value}
            trend={m.trend}
            isPositive={m.isPositive}
            isWarning={m.isWarning}
          />
        ))}
      </div>

      <SellerOrdersToolbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        sort={sort}
        setSort={setSort}
        sortOptions={ORDER_SORT_OPTIONS}
        ordersData={ordersData}
      />

      <SellerOrdersTable
        loading={loading}
        error={error}
        visibleItems={visibleItems}
        searchQuery={searchQuery}
        ordersData={ordersData}
        sort={sort}
        acceptableOnPage={acceptableOnPage}
        selectedIds={selectedIds}
        setSelectedIds={setSelectedIds}
        inFlightAcceptIds={inFlightAcceptIds}
        reconcilingIds={reconcilingIds}
        page={page}
        setPage={setPage}
        size={size}
        setSize={setSize}
        onRetry={() => fetchOrders({ refreshCounts: true })}
        onViewDetail={setSelectedOrderDetail}
        onAcceptSingle={handleAcceptSingleOrder}
        onPrepareShipment={setSelectedOrderShipment}
        onCancelOrder={setSelectedOrderCancel}
      />

      <ConfirmDialog
        isOpen={bulkConfirmOpen}
        title="Xác nhận đơn hàng hàng loạt"
        message={`Bạn sắp xác nhận ${targetBulkIds.length} đơn hàng ở trạng thái Chờ xác nhận sang Đang chuẩn bị. Tiếp tục?`}
        confirmText="Xác nhận ngay"
        cancelText="Hủy bỏ"
        loading={bulkSubmitting}
        onCancel={() => !bulkSubmitting && setBulkConfirmOpen(false)}
        onConfirm={handleConfirmBulkAccept}
      />

      {selectedOrderDetail && (
        <OrderDetailModal
          key={selectedOrderDetail.id}
          order={selectedOrderDetail}
          isOpen={Boolean(selectedOrderDetail)}
          isReconcilingExternal={Boolean(reconcilingIds[selectedOrderDetail.id])}
          onClose={() => setSelectedOrderDetail(null)}
          onAccept={(ord) => {
            setSelectedOrderDetail(null);
            handleAcceptSingleOrder(ord);
          }}
          onPrepare={(ord) => {
            setSelectedOrderDetail(null);
            setSelectedOrderShipment(ord);
          }}
          onCancel={(ord) => {
            setSelectedOrderDetail(null);
            setSelectedOrderCancel(ord);
          }}
          onRefreshOrder={fetchOrders}
        />
      )}

      {selectedOrderShipment && (
        <PrepareShipmentModal
          key={selectedOrderShipment.id}
          order={selectedOrderShipment}
          isOpen={Boolean(selectedOrderShipment)}
          onClose={() => setSelectedOrderShipment(null)}
          onConfirm={handleShipmentConfirm}
          onCheckStatus={() => fetchOrders()}
        />
      )}

      {selectedOrderCancel && (
        <CancelOrderModal
          key={selectedOrderCancel.id}
          order={selectedOrderCancel}
          isOpen={Boolean(selectedOrderCancel)}
          onClose={() => setSelectedOrderCancel(null)}
          onSuccess={handleCancelSuccess}
          onRefreshOrder={fetchOrders}
        />
      )}
    </div>
  );
}
