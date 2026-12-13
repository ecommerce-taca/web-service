import { useState, useEffect, useCallback, useMemo } from 'react';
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
} from 'lucide-react';
import MetricCard from '../../../components/common/MetricCard';
import StatusBadge from '../../../components/common/StatusBadge';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import OrderDetailModal from '../components/OrderDetailModal';
import PrepareShipmentModal from '../components/PrepareShipmentModal';
import CancelOrderModal from '../components/CancelOrderModal';
import {
  getSellerOrders,
  fulfillSellerOrder,
  bulkAcceptSellerOrders,
  exportSellerOrders,
} from '../services/seller-order.api';

const ORDER_TABS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'pending', label: 'Chờ xác nhận' },
  { id: 'preparing', label: 'Chuẩn bị' },
  { id: 'shipping', label: 'Đang giao' },
  { id: 'completed', label: 'Hoàn tất' },
  { id: 'cancelled', label: 'Đã hủy' },
];

const ORDER_SORT_OPTIONS = [
  { value: 'newest', label: 'Mới nhất' },
  { value: 'oldest', label: 'Cũ nhất' },
  { value: 'amount_desc', label: 'Giá trị cao nhất' },
  { value: 'amount_asc', label: 'Giá trị thấp nhất' },
];

export default function OrdersPage() {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = ORDER_TABS.some((t) => t.id === searchParams.get('tab'))
    ? searchParams.get('tab')
    : 'all';

  const [ordersData, setOrdersData] = useState({ metrics: [], items: [], total: 0, page: 1, size: 20, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState(null);
  const [selectedOrderShipment, setSelectedOrderShipment] = useState(null);
  const [selectedOrderCancel, setSelectedOrderCancel] = useState(null);
  const [exporting, setExporting] = useState(false);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getSellerOrders({
        status: activeTab,
        search: searchQuery.trim() || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        sort,
        page,
        size,
      });
      setOrdersData(data);
      setSelectedIds([]);
    } catch (err) {
      if (isCancellation(err)) return;
      console.warn('Lỗi tải danh sách đơn hàng:', err);
      setError(getSafeErrorMessage(err, 'Không thể tải danh sách đơn hàng. Vui lòng thử lại.'));
    } finally {
      setLoading(false);
    }
  }, [activeTab, searchQuery, fromDate, toDate, sort, page, size]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchOrders();
    }, 120);
    return () => clearTimeout(timer);
  }, [fetchOrders]);

  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    setPage(1);
    const nextParams = new URLSearchParams(searchParams);
    if (tabId === 'all') nextParams.delete('tab');
    else nextParams.set('tab', tabId);
    setSearchParams(nextParams, { replace: true });
  };

  const pendingOnPage = useMemo(
    () => (ordersData.items || []).filter((item) => item.status_type === 'pending'),
    [ordersData.items]
  );

  const targetBulkIds = useMemo(() => {
    if (selectedIds.length > 0) return selectedIds;
    return pendingOnPage.map((o) => o.id);
  }, [selectedIds, pendingOnPage]);

  const handleOpenBulkAccept = () => {
    if (targetBulkIds.length === 0) {
      toast.info('Hiện không có đơn hàng nào ở trạng thái Chờ xác nhận trên trang này.');
      return;
    }
    setBulkConfirmOpen(true);
  };

  const handleConfirmBulkAccept = async () => {
    if (targetBulkIds.length === 0 || bulkSubmitting) return;
    setBulkSubmitting(true);
    try {
      const res = await bulkAcceptSellerOrders(targetBulkIds);
      const data = res?.data ?? res;
      const failedCount = res?.meta?.failed_count ?? (Array.isArray(data?.failed) ? data.failed.length : 0);
      const succeededCount = res?.meta?.succeeded_count ?? (Array.isArray(data?.succeeded) ? data.succeeded.length : targetBulkIds.length - failedCount);
      if (failedCount > 0) {
        toast.warning(`Đã xác nhận ${succeededCount} đơn, có ${failedCount} đơn không thể xác nhận.`);
      } else {
        toast.success(
          `Đã xác nhận hàng loạt ${succeededCount} đơn hàng thành công! Đang chuyển sang chuẩn bị hàng.`
        );
      }
      setBulkConfirmOpen(false);
      fetchOrders();
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Lỗi khi thực hiện xác nhận hàng loạt. Vui lòng thử lại.'));
      }
    } finally {
      setBulkSubmitting(false);
    }
  };

  const handleAcceptSingleOrder = async (ord) => {
    setFeedback(null);
    try {
      await fulfillSellerOrder(ord.id, {
        action: 'ACCEPT',
        version: ord.version || 1,
      });
      toast.success(`Đã xác nhận đơn hàng ${ord.id}. Bạn có thể chuẩn bị bàn giao vận chuyển.`);
      fetchOrders();
    } catch (err) {
      if (!isCancellation(err)) {
        setFeedback({
          type: 'error',
          text: getSafeErrorMessage(err, `Không thể xác nhận đơn ${ord.id}. Vui lòng thử lại.`),
        });
      }
    }
  };

  const handleShipmentConfirm = async (ord) => {
    setFeedback(null);
    try {
      await fulfillSellerOrder(ord.id, {
        action: 'SHIP',
        carrier: ord.carrier || 'GHN',
        version: ord.version || 1,
      });
      toast.success(
        `Đơn hàng ${ord.id} đã sẵn sàng bàn giao cho ${ord.carrierName || ord.carrier || 'đơn vị vận chuyển'}!`
      );
      fetchOrders();
    } catch (err) {
      if (!isCancellation(err)) {
        setFeedback({
          type: 'error',
          text: getSafeErrorMessage(err, `Không thể cập nhật trạng thái đơn ${ord.id}. Vui lòng thử lại.`),
        });
      }
    }
  };

  const handleExportOrders = async (format = 'xlsx') => {
    setExporting(true);
    setFeedback(null);
    try {
      const res = await exportSellerOrders({
        status: activeTab !== 'all' ? activeTab : undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        format,
      });

      if (res?.export_url) {
        // Tạo thẻ a ẩn để tải file an toàn
        const link = document.createElement('a');
        link.href = res.export_url;
        link.setAttribute('download', `orders_export_${Date.now()}.${format}`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      toast.success(
        `Đã xuất ${res?.row_count ?? (ordersData.items || []).length} đơn hàng ra file ${format.toUpperCase()} thành công!`
      );
    } catch (err) {
      if (!isCancellation(err)) {
        console.warn('Lỗi xuất đơn hàng:', err);
        setFeedback({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể xuất danh sách đơn hàng. Vui lòng thử lại.'),
        });
      }
    } finally {
      setExporting(false);
    }
  };

  const handleCancelSuccess = (res) => {
    toast.success(
      `Đã hủy đơn hàng ${res.order_id || ''} thành công! Lý do: ${res.reason || 'Yêu cầu người bán'}.`
    );
    fetchOrders();
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold text-slate-900 tracking-tight">
            Xử lý đơn hàng
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Xác nhận, chuẩn bị, bàn giao vận chuyển và hỗ trợ người mua.
          </p>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={fetchOrders}
            disabled={loading}
            className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg font-semibold text-[13px] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={handleOpenBulkAccept}
            className="px-5 py-2 bg-white border border-slate-300 hover:border-slate-400 text-slate-800 rounded-lg font-bold text-[13px] shadow-sm hover:bg-slate-50 transition-colors flex items-center gap-2 cursor-pointer"
          >
            <Package className="w-4 h-4 text-slate-700" aria-hidden="true" />
            <span>
              {selectedIds.length > 0 ? `Xác nhận ${selectedIds.length} đơn đã chọn` : 'Xử lý hàng loạt'}
            </span>
          </button>
        </div>
      </div>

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

      {/* 4 Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {(ordersData.metrics || []).map((m) => (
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

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {ORDER_TABS.map((tab) => (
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

          {/* Search & Export */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-60">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="text"
                placeholder="Mã đơn / khách hàng..."
                aria-label="Tìm theo mã đơn hoặc khách hàng"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[12px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] focus:bg-white transition-all"
              />
            </div>

            <button
              type="button"
              disabled={exporting}
              onClick={() => handleExportOrders('xlsx')}
              className="px-3.5 py-1.5 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-[12px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {exporting ? (
                <div className="w-3.5 h-3.5 border-2 border-slate-600 border-t-transparent rounded-full animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              )}
              <span>Xuất file</span>
            </button>
          </div>
        </div>

        {/* Date range & Sort */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500 font-medium">Thời gian:</span>
            <input
              type="date"
              aria-label="Từ ngày"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1 border border-slate-200 rounded-lg text-[12px] text-slate-700 bg-white"
            />
            <span className="text-slate-400">đến</span>
            <input
              type="date"
              aria-label="Đến ngày"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1 border border-slate-200 rounded-lg text-[12px] text-slate-700 bg-white"
            />
            {(fromDate || toDate || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                  setSearchQuery('');
                  setPage(1);
                }}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline cursor-pointer ml-1"
              >
                Xóa lọc
              </button>
            )}
          </div>

          <select
            value={sort}
            aria-label="Sắp xếp đơn hàng"
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700 focus:outline-none focus:border-[#4F46E5]"
          >
            {ORDER_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Orders Table */}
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
        ) : (ordersData.items || []).length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-[13px]">
            <ClipboardList className="w-10 h-10 mx-auto mb-2 text-slate-300" aria-hidden="true" />
            <p className="font-semibold text-slate-700">Không có đơn hàng nào phù hợp</p>
            <p className="text-[12px] text-slate-400 mt-1">Hãy thử đổi bộ lọc hoặc tìm kiếm mã đơn khác.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                  <th className="py-3.5 pl-5 pr-2 w-10">
                    {pendingOnPage.length > 0 && (
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả đơn chờ xác nhận"
                        checked={
                          pendingOnPage.length > 0 &&
                          pendingOnPage.every((o) => selectedIds.includes(o.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(pendingOnPage.map((o) => o.id));
                          } else {
                            setSelectedIds([]);
                          }
                        }}
                        className="w-4 h-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5]"
                      />
                    )}
                  </th>
                  <th className="py-3.5 px-4">MÃ ĐƠN</th>
                  <th className="py-3.5 px-4">KHÁCH HÀNG</th>
                  <th className="py-3.5 px-4">SẢN PHẨM</th>
                  <th className="py-3.5 px-4">TỔNG TIỀN</th>
                  <th className="py-3.5 px-4">TRẠNG THÁI / SLA</th>
                  <th className="py-3.5 px-4">VẬN CHUYỂN</th>
                  <th className="py-3.5 px-5 text-right">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(ordersData.items || []).map((order) => {
                  const isCancellable = order.status_type === 'pending' || order.status_type === 'preparing';
                  const isPending = order.status_type === 'pending';
                  const isChecked = selectedIds.includes(order.id);
                  return (
                    <tr key={order.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-4 pl-5 pr-2">
                        {isPending && (
                          <input
                            type="checkbox"
                            aria-label={`Chọn đơn ${order.id}`}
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
                      <td className="py-4 px-4 font-bold text-slate-900">{order.id}</td>
                      <td className="py-4 px-4">
                        <div className="font-semibold text-slate-800">{order.customer}</div>
                        <div className="text-[11px] text-slate-400">{order.phone}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-semibold text-slate-900">{order.product}</div>
                        <div className="text-[11px] text-slate-400">
                          {order.sku} · x{order.quantity}
                        </div>
                      </td>
                      <td className="py-4 px-4 font-extrabold text-slate-900">
                        {order.cod_amount || order.amount}
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex flex-col gap-1 items-start">
                          <StatusBadge status={order.status} type={order.status_type} />
                          {order.sla && (
                            <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                              Hạn xử lý: {order.sla}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <span className="text-[12px] font-medium text-slate-700 bg-slate-100 px-2 py-1 rounded">
                          {order.carrier || '—'}
                        </span>
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="flex items-center justify-end gap-2.5">
                          {isCancellable ? (
                            <>
                              {(order.status_type === 'pending' || order.status === 'CONFIRMED') && (
                                <button
                                  type="button"
                                  onClick={() => handleAcceptSingleOrder(order)}
                                  className="px-3 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white rounded-lg text-[12px] font-semibold transition-colors cursor-pointer"
                                >
                                  Xác nhận
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedOrderShipment(order)}
                                className="px-3 py-1 bg-indigo-50 text-[#4F46E5] hover:bg-[#4F46E5] hover:text-white rounded-lg text-[12px] font-semibold transition-colors cursor-pointer"
                              >
                                Chuẩn bị
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedOrderCancel(order)}
                                className="px-2.5 py-1 text-rose-600 hover:bg-rose-50 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer"
                              >
                                Hủy
                              </button>
                            </>
                          ) : null}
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
                  Hiển thị <strong>{(ordersData.items || []).length}</strong> / tổng{' '}
                  <strong>{Number(ordersData.total).toLocaleString('vi-VN')}</strong> đơn hàng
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
        message={`Bạn sắp xác nhận ${targetBulkIds.length} đơn hàng chờ xử lý và chuyển sang trạng thái Chuẩn bị hàng. Tiếp tục?`}
        confirmText="Xác nhận ngay"
        cancelText="Hủy bỏ"
        loading={bulkSubmitting}
        onCancel={() => !bulkSubmitting && setBulkConfirmOpen(false)}
        onConfirm={handleConfirmBulkAccept}
      />

      {/* Order Detail Modal */}
      <OrderDetailModal
        order={selectedOrderDetail}
        isOpen={Boolean(selectedOrderDetail)}
        onClose={() => setSelectedOrderDetail(null)}
        onPrepare={(ord) => {
          setSelectedOrderDetail(null);
          setSelectedOrderShipment(ord);
        }}
        onCancel={(ord) => {
          setSelectedOrderDetail(null);
          setSelectedOrderCancel(ord);
        }}
      />

      {/* Prepare Shipment Modal (MISS-003) */}
      {selectedOrderShipment && (
        <PrepareShipmentModal
          key={selectedOrderShipment.id}
          order={selectedOrderShipment}
          isOpen={Boolean(selectedOrderShipment)}
          onClose={() => setSelectedOrderShipment(null)}
          onConfirm={handleShipmentConfirm}
        />
      )}

      {/* Cancel Order Modal (MISS-007) */}
      {selectedOrderCancel && (
        <CancelOrderModal
          key={selectedOrderCancel.id}
          order={selectedOrderCancel}
          isOpen={Boolean(selectedOrderCancel)}
          onClose={() => setSelectedOrderCancel(null)}
          onSuccess={handleCancelSuccess}
        />
      )}
    </div>
  );
}
