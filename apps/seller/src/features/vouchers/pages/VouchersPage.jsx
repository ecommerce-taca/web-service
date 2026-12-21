import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useToast } from '@taca/ui-components';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  X,
  Ticket,
  Plus,
  Search,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import MetricCard from '../../../components/common/MetricCard';
import StatusBadge from '../../../components/common/StatusBadge';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import CreateVoucherModal from '../components/CreateVoucherModal';
import EditVoucherModal from '../components/EditVoucherModal';
import {
  getSellerVouchers,
  createSellerVoucher,
  deleteSellerVoucher,
} from '../services/seller-voucher.api';

const VOUCHER_SORT_OPTIONS = [
  { value: 'newest', label: 'Mới nhất' },
  { value: 'oldest', label: 'Cũ nhất' },
  { value: 'used_desc', label: 'Lượt dùng cao nhất' },
  { value: 'code_asc', label: 'Mã A–Z' },
];

export default function VouchersPage() {
  const { toast } = useToast();
  const [vouchersData, setVouchersData] = useState({ metrics: [], items: [], total: 0, page: 1, size: 20, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [activeTab, setActiveTab] = useState('all');
  const [discountTypeFilter, setDiscountTypeFilter] = useState('ALL');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState(null);
  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [deactivating, setDeactivating] = useState(false);
  const fetchAbortRef = useRef(null);
  const fetchRequestIdRef = useRef(0);

  const liveMode = !isMockMode();

  const fetchVouchers = useCallback(async () => {
    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
    }
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const reqId = ++fetchRequestIdRef.current;

    setLoading(true);
    setError(null);
    try {
      const requestParams = liveMode
        ? {
            status: activeTab !== 'all' ? activeTab : undefined,
            code: searchQuery.trim() || undefined,
            page,
            size,
          }
        : {
            status: activeTab,
            search: searchQuery.trim() || undefined,
            discountType: discountTypeFilter !== 'ALL' ? discountTypeFilter : undefined,
            sort,
            page,
            size,
          };
      const data = await getSellerVouchers(requestParams, { signal: controller.signal });
      if (reqId !== fetchRequestIdRef.current || controller.signal.aborted) return;
      setVouchersData(data);
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted || reqId !== fetchRequestIdRef.current) return;
      console.warn('Lỗi tải danh sách vouchers:', err);
      setError(getSafeErrorMessage(err, 'Không thể tải danh sách voucher. Vui lòng thử lại.'));
    } finally {
      if (reqId === fetchRequestIdRef.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [liveMode, activeTab, searchQuery, discountTypeFilter, sort, page, size]);

  useEffect(() => {
    const delayMs = searchQuery.trim() ? 250 : 0;
    const timer = setTimeout(() => {
      fetchVouchers();
    }, delayMs);
    return () => {
      clearTimeout(timer);
      if (fetchAbortRef.current) {
        fetchAbortRef.current.abort();
      }
    };
  }, [fetchVouchers, searchQuery]);

  const tabs = liveMode
    ? [
        { id: 'all', label: 'Tất cả' },
        { id: 'ACTIVE', label: 'Đang chạy' },
        { id: 'INACTIVE', label: 'Tạm dừng' },
        { id: 'EXPIRED', label: 'Đã kết thúc' },
      ]
    : [
        { id: 'all', label: 'Tất cả' },
        { id: 'active', label: 'Đang chạy' },
        { id: 'upcoming', label: 'Sắp diễn ra' },
        { id: 'expired', label: 'Đã kết thúc' },
      ];

  const displayedItems = useMemo(() => {
    const baseItems = Array.isArray(vouchersData.items) ? [...vouchersData.items] : [];
    if (!liveMode) return baseItems;

    let filtered = baseItems;
    if (discountTypeFilter && discountTypeFilter !== 'ALL') {
      filtered = filtered.filter((item) => {
        const dt = String(item.discount_type || '').toUpperCase();
        return dt === discountTypeFilter;
      });
    }

    if (sort === 'code_asc') {
      filtered.sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));
    } else if (sort === 'used_desc') {
      filtered.sort((a, b) => (Number(b.used ?? b.used_count) || 0) - (Number(a.used ?? a.used_count) || 0));
    } else if (sort === 'oldest') {
      filtered.reverse();
    }
    return filtered;
  }, [vouchersData.items, liveMode, discountTypeFilter, sort]);

  const isClientSideScoped = liveMode && (discountTypeFilter !== 'ALL' || sort !== 'newest');

  const handleCreateVoucher = async (formData) => {
    setFeedback(null);
    await createSellerVoucher(formData);
    toast.success(`Đã tạo thành công voucher "${formData.code || 'Mới'}" cho gian hàng!`);
    fetchVouchers();
  };

  const handleEditSuccess = (updated) => {
    toast.success(`Đã cập nhật cấu hình cho voucher "${updated.code || ''}" thành công!`);
    fetchVouchers();
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget || deactivating) return;
    const code = deactivateTarget.code;
    setDeactivating(true);
    try {
      const voucherId = deactivateTarget.voucher_id || deactivateTarget.id || deactivateTarget.code;
      await deleteSellerVoucher(voucherId, { version: deactivateTarget.version || 1 });
      toast.success(`Đã dừng kích hoạt voucher "${code}" thành công!`);
      setDeactivateTarget(null);
      fetchVouchers();
    } catch (err) {
      if (!isCancellation(err)) {
        console.warn('Lỗi dừng kích hoạt voucher:', err);
        toast.error(getSafeErrorMessage(err, 'Không thể kết thúc voucher vào lúc này. Vui lòng thử lại.'));
      }
    } finally {
      setDeactivating(false);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold text-slate-900 tracking-tight">
            Khuyến mãi & Voucher
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Tạo mã giảm giá theo cửa hàng, sản phẩm, khách hàng và thời gian áp dụng.
          </p>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={fetchVouchers}
            disabled={loading}
            className="px-3.5 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg font-semibold text-[13px] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="px-5 py-2.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-[13px] shadow-sm transition-colors flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Tạo voucher</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-[13px] font-semibold flex items-center justify-between transition-all ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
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

      {/* 4 Metric Cards (chỉ hiển thị khi có dữ liệu metrics) */}
      {Array.isArray(vouchersData.metrics) && vouchersData.metrics.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {vouchersData.metrics.map((m) => (
            <MetricCard
              key={m.id}
              label={m.label}
              value={m.value}
              trend={m.trend}
              isPositive={m.isPositive}
            />
          ))}
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        {/* Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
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

        {/* Search, Type & Sort */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              placeholder={liveMode ? 'Tìm theo mã voucher...' : 'Tìm mã hoặc tên voucher...'}
              aria-label={liveMode ? 'Tìm theo mã voucher' : 'Tìm mã hoặc tên voucher'}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[12px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] focus:bg-white transition-all"
            />
          </div>

          <select
            value={discountTypeFilter}
            aria-label="Lọc theo loại giảm giá"
            onChange={(e) => {
              setDiscountTypeFilter(e.target.value);
              if (!liveMode) setPage(1);
            }}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700 focus:outline-none focus:border-[#4F46E5]"
          >
            <option value="ALL">Tất cả loại</option>
            <option value="FIXED">Giảm số tiền</option>
            <option value="PERCENT">Giảm theo %</option>
            {!liveMode && <option value="SHIPPING">Freeship</option>}
          </select>

          <select
            value={sort}
            aria-label="Sắp xếp voucher"
            onChange={(e) => {
              setSort(e.target.value);
              if (!liveMode) setPage(1);
            }}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700 focus:outline-none focus:border-[#4F46E5]"
          >
            {VOUCHER_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isClientSideScoped && (
        <p className="text-[12px] text-slate-500 -mt-5 px-1">
          Lưu ý: Bộ lọc loại giảm giá và sắp xếp đang áp dụng trên trang hiện tại.
        </p>
      )}

      {/* Vouchers Table */}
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
            <p className="text-[14px] font-bold text-slate-900">Không thể tải danh sách voucher</p>
            <p className="text-[12px] text-rose-700 max-w-md mx-auto">{error}</p>
            <button
              type="button"
              onClick={fetchVouchers}
              className="px-4 py-2 bg-[#4F46E5] hover:bg-indigo-700 text-white rounded-lg text-[12px] font-bold cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-[13px]">
            <Ticket className="w-10 h-10 mx-auto mb-2 text-slate-300" aria-hidden="true" />
            <p className="font-semibold text-slate-700">Chưa có voucher nào</p>
            <p className="text-[12px] text-slate-400 mt-1">Bấm nút Tạo voucher phía trên để thiết lập ưu đãi mới.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                  <th className="py-3.5 px-6">MÃ / TÊN</th>
                  <th className="py-3.5 px-6">LOẠI</th>
                  <th className="py-3.5 px-6">MỨC GIẢM</th>
                  <th className="py-3.5 px-6">ĐIỀU KIỆN</th>
                  <th className="py-3.5 px-6">ĐÃ DÙNG / TỔNG</th>
                  <th className="py-3.5 px-6">THỜI GIAN</th>
                  <th className="py-3.5 px-6">TRẠNG THÁI</th>
                  <th className="py-3.5 px-6 text-right">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedItems.map((v) => {
                  const usedCount = typeof v.used === 'number' ? v.used : (v.used_count || 0);
                  const totalCount = typeof v.total === 'number' && v.total > 0 ? v.total : (v.usage_limit || 1000);
                  const percentUsed = Math.min(100, Math.round((usedCount / totalCount) * 100));
                  const isInactiveOrExpired =
                    v.status_type === 'expired' ||
                    v.status_type === 'inactive' ||
                    v.raw_status === 'EXPIRED' ||
                    v.raw_status === 'INACTIVE' ||
                    v.status === 'Đã kết thúc' ||
                    v.status === 'EXPIRED' ||
                    v.status === 'INACTIVE';

                  return (
                    <tr key={v.voucher_id || v.code} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-4 px-6">
                        <div className="font-mono font-bold text-slate-900 text-[14px]">
                          {v.code}
                        </div>
                        <div className="text-[12px] text-slate-500 mt-0.5">
                          {v.title || v.name}
                        </div>
                      </td>
                      <td className="py-4 px-6 text-slate-700 font-medium">
                        {v.type || (v.discount_type === 'FIXED' ? 'Giảm số tiền' : 'Phần trăm')}
                      </td>
                      <td className="py-4 px-6 font-extrabold text-[#4F46E5]">
                        {v.discount || v.value}
                      </td>
                      <td className="py-4 px-6 text-slate-600 text-[12px]">
                        {v.condition}
                      </td>
                      <td className="py-4 px-6">
                        <div className="font-semibold text-slate-800">
                          {usedCount.toLocaleString()} / {totalCount.toLocaleString()}
                        </div>
                        <div className="w-24 h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                          <div
                            style={{ width: `${percentUsed}%` }}
                            className="h-full bg-[#4F46E5] rounded-full"
                          />
                        </div>
                      </td>
                      <td className="py-4 px-6 text-slate-600 text-[12px] font-medium">
                        {v.time_range}
                      </td>
                      <td className="py-4 px-6">
                        <StatusBadge status={v.status} type={v.status_type} />
                      </td>
                      <td className="py-4 px-6 text-right">
                        <div className="flex items-center justify-end gap-3">
                          <button
                            type="button"
                            onClick={() => setEditingVoucher(v)}
                            className="text-[12px] font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                          >
                            Chỉnh sửa
                          </button>
                          {!isInactiveOrExpired && (
                            <button
                              type="button"
                              onClick={() => setDeactivateTarget(v)}
                              className="text-[12px] font-semibold text-rose-600 hover:underline cursor-pointer"
                            >
                              Dừng
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {vouchersData.total > 0 && (
              <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600">
                <div>
                  Hiển thị <strong>{displayedItems.length}</strong> / tổng{' '}
                  <strong>{Number(vouchersData.total).toLocaleString('vi-VN')}</strong> voucher
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={size}
                    aria-label="Số voucher mỗi trang"
                    onChange={(e) => {
                      setSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700"
                  >
                    <option value={20}>20 / trang</option>
                    <option value={50}>50 / trang</option>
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
                    Trang {vouchersData.page || page} / {Math.max(1, vouchersData.total_pages || 1)}
                  </span>
                  <button
                    type="button"
                    disabled={page >= (vouchersData.total_pages || 1)}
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
        isOpen={Boolean(deactivateTarget)}
        title="Dừng áp dụng voucher"
        message={`Bạn có chắc muốn kết thúc sớm voucher "${deactivateTarget?.code || ''}"? Khách hàng sẽ không thể tiếp tục sử dụng mã này.`}
        confirmText="Dừng voucher"
        cancelText="Giữ nguyên"
        confirmVariant="danger"
        loading={deactivating}
        onCancel={() => !deactivating && setDeactivateTarget(null)}
        onConfirm={handleConfirmDeactivate}
      />

      {/* Create Voucher Modal */}
      <CreateVoucherModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onCreate={handleCreateVoucher}
      />

      {/* Edit Voucher Modal (MISS-008) */}
      {editingVoucher && (
        <EditVoucherModal
          key={editingVoucher.voucher_id || editingVoucher.code}
          voucher={editingVoucher}
          isOpen={Boolean(editingVoucher)}
          onClose={() => setEditingVoucher(null)}
          onSuccess={handleEditSuccess}
        />
      )}
    </div>
  );
}
