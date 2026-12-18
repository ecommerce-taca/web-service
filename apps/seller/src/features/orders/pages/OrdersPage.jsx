import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  Package,
  X,
  ClipboardList,
  Download,
  Search,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Clock,
} from 'lucide-react';
import MetricCard from '../../../components/common/MetricCard';
import StatusBadge from '../../../components/common/StatusBadge';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import OrderDetailModal from '../components/OrderDetailModal';
import PrepareShipmentModal from '../components/PrepareShipmentModal';
import CancelOrderModal from '../components/CancelOrderModal';
import {
  SELLER_ORDER_TABS,
  normalizeSellerTabKey,
} from '../utils/sellerOrderAdapter';
import {
  getSellerOrders,
  getSellerOrderStatusCounts,
  fulfillSellerOrder,
  bulkAcceptSellerOrders,
  exportSellerOrders,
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

  const [ordersData, setOrdersData] = useState({
    metrics: [],
    items: [],
    total: 0,
    page: 1,
    size: 20,
    total_pages: 1,
  });
  const [statusCounts, setStatusCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [bulkFailures, setBulkFailures] = useState([]);
  const [reconcilingIds, setReconcilingIds] = useState({});
  const [inFlightAcceptIds, setInFlightAcceptIds] = useState({});
  const inFlightAcceptRef = useRef(new Set());

  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);

  // Export panel state (from/to phục vụ riêng GET /seller/orders/export)
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFromDate, setExportFromDate] = useState('');
  const [exportToDate, setExportToDate] = useState('');
  const [exportFormat, setExportFormat] = useState('xlsx');
  const [exporting, setExporting] = useState(false);

  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const bulkKeyRef = useRef(createBulkKey());

  const [selectedOrderDetail, setSelectedOrderDetail] = useState(null);
  const [selectedOrderShipment, setSelectedOrderShipment] = useState(null);
  const [selectedOrderCancel, setSelectedOrderCancel] = useState(null);

  const statusCountsLoadedRef = useRef(false);
  const fetchAbortRef = useRef(null);
  const isMountedRef = useRef(true);

  const fetchOrders = useCallback(async ({ refreshCounts = false } = {}) => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const shouldFetchCounts = refreshCounts || !statusCountsLoadedRef.current;
      const listPromise = getSellerOrders({
        status: activeTab,
        page,
        size,
        signal: controller.signal,
      });
      const countsPromise = shouldFetchCounts
        ? getSellerOrderStatusCounts(undefined, { signal: controller.signal })
        : Promise.resolve(null);

      const [listData, countsData] = await Promise.all([listPromise, countsPromise]);
      if (!isMountedRef.current || controller.signal.aborted) return;

      setOrdersData(listData);
      if (countsData) {
        statusCountsLoadedRef.current = true;
        setStatusCounts(countsData);
      }
      setSelectedIds([]);
      setReconcilingIds((prev) => {
        if (Object.keys(prev).length === 0) return prev;
        const next = { ...prev };
        for (const item of listData.items || []) {
          if (item.status === 'SHIPPED' || item.status === 'DELIVERED' || item.status === 'CANCELLED') {
            delete next[item.id];
          }
        }
        return next;
      });
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted || !isMountedRef.current) return;
      setError(getSafeErrorMessage(err, 'Không thể tải danh sách đơn hàng. Vui lòng thử lại.'));
    } finally {
      if (isMountedRef.current && fetchAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [activeTab, page, size]);

  useEffect(() => {
    isMountedRef.current = true;
    const timer = setTimeout(() => {
      fetchOrders({ refreshCounts: false });
    }, 100);
    return () => {
      isMountedRef.current = false;
      clearTimeout(timer);
      fetchAbortRef.current?.abort();
    };
  }, [fetchOrders]);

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
      toast.info('Hiện không có đơn hàng nào ở trạng thái Chờ xác nhận (CONFIRMED) trên trang này.');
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
      await fulfillSellerOrder(ord.id, {
        action: 'ACCEPT',
        version: ord.version ?? 1,
      });
      toast.success(`Đã xác nhận đơn #${ord.orderNumber || ord.id}. Bây giờ bạn có thể chuẩn bị bàn giao vận chuyển.`);
      fetchOrders({ refreshCounts: true });
    } catch (err) {
      if (!isCancellation(err)) {
        const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
        if (err?.response?.status === 409 || errCode === 'ORDER_VERSION_CONFLICT') {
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
        `Đơn #${ord.orderNumber || ord.id} đang chờ đối soát tạo vận đơn (HTTP 202). Vui lòng kiểm tra lại sau giây lát.`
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
    toast.success(`Đã hủy đơn hàng ${res.order_id || ''} thành công!`);
    fetchOrders({ refreshCounts: true });
  };

  const summaryCards = useMemo(() => {
    const counts = statusCounts || {};
    return [
      {
        id: 'CONFIRMED',
        label: 'CHỜ XÁC NHẬN',
        value: counts.CONFIRMED !== null && counts.CONFIRMED !== undefined ? String(counts.CONFIRMED) : '—',
        trend: 'Cần xác nhận xử lý (ACCEPT)',
        isWarning: (counts.CONFIRMED || 0) > 0,
      },
      {
        id: 'PROCESSING',
        label: 'ĐANG CHUẨN BỊ HÀNG',
        value: counts.PROCESSING !== null && counts.PROCESSING !== undefined ? String(counts.PROCESSING) : '—',
        trend: 'Sẵn sàng bàn giao vận chuyển (SHIP)',
        isPositive: false,
      },
      {
        id: 'SHIPPED',
        label: 'ĐANG GIAO HÀNG',
        value: counts.SHIPPED !== null && counts.SHIPPED !== undefined ? String(counts.SHIPPED) : '—',
        trend: 'Đang vận chuyển qua đối tác',
        isPositive: true,
      },
      {
        id: 'DELIVERED',
        label: 'ĐÃ GIAO THÀNH CÔNG',
        value: counts.DELIVERED !== null && counts.DELIVERED !== undefined ? String(counts.DELIVERED) : '—',
        trend: 'Tổng đơn hoàn tất',
        isPositive: true,
      },
    ];
  }, [statusCounts]);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold text-slate-900 tracking-tight">
            Xử lý đơn hàng
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Theo dõi trạng thái, xác nhận đơn (CONFIRMED), chuẩn bị vận chuyển (PROCESSING) và xuất báo cáo.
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
            {bulkFailures.map((f, idx) => (
              <li key={`${f.order_id}-${idx}`}>
                <span className="font-mono font-semibold">{f.order_id}</span>:{' '}
                {f.message || f.error_code || 'Không hợp lệ'}
              </li>
            ))}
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

      {/* Filter Tabs + Quick client-side search/sort on current page */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {SELLER_ORDER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectTab(tab.id)}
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

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="text"
                placeholder="Tìm nhanh mã đơn / khách hàng trên trang này..."
                aria-label="Tìm nhanh trên trang hiện tại"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[12px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] focus:bg-white transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa từ khóa tìm nhanh"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <span className="text-[11px] text-slate-400 hidden md:inline">
              (Lọc trên {ordersData.items?.length || 0} đơn trang hiện tại)
            </span>
          </div>

          <select
            value={sort}
            aria-label="Sắp xếp trang hiện tại"
            onChange={(e) => setSort(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700 focus:outline-none focus:border-[#4F46E5]"
          >
            {ORDER_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Orders Table (Summary schema khớp 100% GET /seller/orders) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-12 bg-slate-100 rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <div className="p-10 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" aria-hidden="true" />
            <p className="text-[14px] font-bold text-slate-900">Không thể tải danh sách đơn hàng</p>
            <p className="text-[12px] text-rose-700 max-w-md mx-auto">{error}</p>
            <button
              type="button"
              onClick={fetchOrders}
              className="px-4 py-2 bg-[#4F46E5] hover:bg-indigo-700 text-white rounded-lg text-[12px] font-bold cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-[13px]">
            <ClipboardList className="w-10 h-10 mx-auto mb-2 text-slate-300" aria-hidden="true" />
            <p className="font-semibold text-slate-700">Không có đơn hàng nào phù hợp</p>
            <p className="text-[12px] text-slate-400 mt-1">
              {searchQuery
                ? 'Hãy thử xóa từ khóa tìm nhanh hoặc chuyển sang trang/trạng thái khác.'
                : 'Chưa có đơn hàng nào trong trạng thái này.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                  <th className="py-3.5 pl-5 pr-2 w-10">
                    {acceptableOnPage.length > 0 && (
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả đơn chờ xác nhận"
                        checked={
                          acceptableOnPage.length > 0 &&
                          acceptableOnPage.every((o) => selectedIds.includes(o.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(acceptableOnPage.map((o) => o.id));
                          } else {
                            setSelectedIds([]);
                          }
                        }}
                        className="w-4 h-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5]"
                      />
                    )}
                  </th>
                  <th className="py-3.5 px-4">MÃ ĐƠN & THỜI GIAN</th>
                  <th className="py-3.5 px-4">KHÁCH HÀNG</th>
                  <th className="py-3.5 px-4">THANH TOÁN</th>
                  <th className="py-3.5 px-4">TỔNG TIỀN</th>
                  <th className="py-3.5 px-4">TRẠNG THÁI</th>
                  <th className="py-3.5 px-5 text-right">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleItems.map((order) => {
                  const isReconciling = Boolean(order.isReconciling || reconcilingIds[order.id]);
                  const canAccept = Boolean(order.canAccept && !isReconciling);
                  const canShip = Boolean(order.canShip && !isReconciling);
                  const canCancel = Boolean(order.canCancel && !isReconciling);
                  const isChecked = selectedIds.includes(order.id);

                  return (
                    <tr key={order.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-4 pl-5 pr-2">
                        {canAccept && (
                          <input
                            type="checkbox"
                            aria-label={`Chọn đơn ${order.orderNumber || order.id}`}
                            checked={isChecked}
                            onChange={(e) => {
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, order.id]
                                  : prev.filter((id) => id !== order.id)
                              );
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5]"
                          />
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-bold text-slate-900">
                          #{order.orderNumber || order.id}
                        </div>
                        {order.placedAt && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {new Date(order.placedAt).toLocaleString('vi-VN')}
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-semibold text-slate-800">{order.buyerNameMasked}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-[12px] font-semibold text-slate-700">
                            {order.payment?.methodLabel || '—'}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              order.payment?.statusClass || 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {order.payment?.statusLabel || 'Chưa xác định'}
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-4 font-extrabold text-slate-900 whitespace-nowrap">
                        {(order.grandTotal || 0).toLocaleString('vi-VN')} ₫
                      </td>
                      <td className="py-4 px-4">
                        <StatusBadge
                          status={isReconciling ? 'Chờ đối soát vận đơn' : order.statusLabel}
                          type={isReconciling ? 'warning' : order.badgeType}
                        />
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {canAccept && (
                            <button
                              type="button"
                              disabled={Boolean(inFlightAcceptIds[order.id])}
                              onClick={() => handleAcceptSingleOrder(order)}
                              className="px-3 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed rounded-lg text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {inFlightAcceptIds[order.id] ? 'Đang xác nhận...' : 'Xác nhận đơn'}
                            </button>
                          )}
                          {canShip && (
                            <button
                              type="button"
                              onClick={() => setSelectedOrderShipment(order)}
                              className="px-3 py-1 bg-indigo-50 text-[#4F46E5] hover:bg-[#4F46E5] hover:text-white rounded-lg text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Chuẩn bị & Giao
                            </button>
                          )}
                          {isReconciling && (
                            <button
                              type="button"
                              onClick={fetchOrders}
                              className="px-3 py-1 bg-amber-50 text-amber-800 hover:bg-amber-100 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              <span>Kiểm tra đồng bộ</span>
                            </button>
                          )}
                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => setSelectedOrderCancel(order)}
                              className="px-2.5 py-1 text-rose-600 hover:bg-rose-50 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer"
                            >
                              Hủy
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedOrderDetail(order)}
                            className="text-[12px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Chi tiết
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {ordersData.total > 0 && (
              <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600">
                <div>
                  {searchQuery.trim() || sort !== 'newest' ? (
                    <>
                      Đang lọc <strong>{visibleItems.length}</strong> đơn trên trang hiện tại (Tổng trên máy chủ:{' '}
                      <strong>{Number(ordersData.total).toLocaleString('vi-VN')}</strong>)
                    </>
                  ) : (
                    <>
                      Hiển thị <strong>{visibleItems.length}</strong> / tổng{' '}
                      <strong>{Number(ordersData.total).toLocaleString('vi-VN')}</strong> đơn hàng
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={size}
                    aria-label="Số đơn mỗi trang"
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
                    Trang {ordersData.page || page} / {Math.max(1, ordersData.total_pages || 1)}
                  </span>
                  <button
                    type="button"
                    disabled={page >= (ordersData.total_pages || 1)}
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
        isOpen={bulkConfirmOpen}
        title="Xác nhận đơn hàng hàng loạt"
        message={`Bạn sắp xác nhận ${targetBulkIds.length} đơn hàng ở trạng thái Chờ xác nhận (CONFIRMED) sang Đang chuẩn bị (PROCESSING). Tiếp tục?`}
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
