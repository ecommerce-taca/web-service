import { useState, useEffect } from 'react';
import {
  Plus,
  Search,
  Edit2,
  Ban,
  AlertCircle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { useToast } from '@taca/ui-components';
import { adminVoucherApi } from '../../../services/admin-voucher.api';
import { getAdminUser, canManageAdminVouchers } from '../../../services/admin-auth.api';
import PlatformVoucherModal from '../components/PlatformVoucherModal';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';

const STATUS_TABS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'ACTIVE', label: 'Đang phát hành' },
  { key: 'EXPIRED', label: 'Đã hết hạn' },
  { key: 'INACTIVE', label: 'Đã ngừng' },
];

const ADMIN_VOUCHER_STATUS_LABELS = {
  ACTIVE: 'Đang phát hành',
  EXPIRED: 'Đã hết hạn',
  INACTIVE: 'Đã ngừng',
};

const formatViShortDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
};

export default function AdminVouchersPage() {
  const { toast } = useToast();
  const canManageVouchers = canManageAdminVouchers(getAdminUser());
  const [activeTab, setActiveTab] = useState('ALL');
  const [scopeFilter, setScopeFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);

  const [vouchers, setVouchers] = useState([]);
  const [meta, setMeta] = useState({
    active_count: null,
    freeship_count: null,
    total_redemptions: null,
    total: 0,
    total_pages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState(null);

  const [deactivatingVoucher, setDeactivatingVoucher] = useState(null);
  const [deactivating, setDeactivating] = useState(false);
  const [isMfaDeactivateOpen, setIsMfaDeactivateOpen] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    const trimmedSearch = searchQuery.trim();
    const params = {
      page,
      size,
      ...(trimmedSearch ? { code: trimmedSearch } : {}),
      ...(activeTab !== 'ALL' ? { status: activeTab } : {}),
      ...(scopeFilter !== 'ALL' ? { scope: scopeFilter } : {}),
    };

    const delayMs = trimmedSearch ? 250 : 0;
    const timer = setTimeout(() => {
      if (!isMounted || controller.signal.aborted) return;
      setLoading(true);
      adminVoucherApi
        .getAdminVouchers(params, { signal: controller.signal })
        .then((res) => {
          if (!isMounted || controller.signal.aborted) return;
          const list = Array.isArray(res?.data) ? res.data : [];
          setVouchers(list);
          if (res?.meta) {
            setMeta({
              ...res.meta,
              total: Number(res.meta.total ?? list.length),
              total_pages: Number(res.meta.total_pages ?? 1),
            });
          } else {
            setMeta((prev) => ({ ...prev, total: list.length, total_pages: 1 }));
          }
          setError(null);
          setLoading(false);
        })
        .catch((err) => {
          if (!isMounted || controller.signal.aborted || isCancellation(err)) return;
          setError(getSafeErrorMessage(err, 'Không thể tải danh sách voucher.'));
          setLoading(false);
        });
    }, delayMs);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [activeTab, scopeFilter, searchQuery, page, size, reloadTrigger]);

  const handleOpenCreate = () => {
    setEditingVoucher(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (voucher) => {
    setEditingVoucher(voucher);
    setIsModalOpen(true);
  };

  const handleModalSuccess = (savedVoucher, isEditing) => {
    toast.success(
      isEditing
        ? `Đã cập nhật voucher ${savedVoucher.code}.`
        : `Đã phát hành voucher ${savedVoucher.code}.`
    );
    setReloadTrigger((v) => v + 1);
  };

  const handlePromptDeactivate = (voucher) => {
    setDeactivatingVoucher(voucher);
    setIsMfaDeactivateOpen(true);
  };

  const executeDeactivate = async (stepUpToken) => {
    if (!deactivatingVoucher || deactivating) return;
    setDeactivating(true);
    try {
      await adminVoucherApi.deleteAdminVoucher(
        deactivatingVoucher.voucher_id,
        { version: deactivatingVoucher.version ?? 1 },
        stepUpToken
      );
      toast.success(`Đã ngừng voucher ${deactivatingVoucher.code}.`);
      setReloadTrigger((v) => v + 1);
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Không thể kết thúc voucher. Vui lòng thử lại.'));
      }
    } finally {
      setDeactivating(false);
      setDeactivatingVoucher(null);
    }
  };

  const handleResetFilters = () => {
    setActiveTab('ALL');
    setScopeFilter('ALL');
    setSearchQuery('');
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Quản lý Voucher toàn sàn & Hỗ trợ vận chuyển"
        description="Tạo mới, chỉnh sửa hoặc ngừng phát hành các mã ưu đãi do sàn tài trợ. Mọi thay đổi mã giảm giá đều cần xác thực 2FA."
        items={[
          {
            label: 'Voucher Toàn sàn',
            detail: 'Giảm trực tiếp vào giá trị đơn hàng (theo số tiền cố định hoặc % đơn).',
          },
          {
            label: 'Voucher Vận chuyển',
            detail: 'Trừ trực tiếp vào phí giao hàng của người mua theo điều kiện đơn tối thiểu.',
            tone: 'positive',
          },
          {
            label: 'Kiểm soát lượt dùng',
            detail: 'Theo dõi tiến độ lượt đã dùng so với giới hạn và chủ động Ngừng mã nếu vượt ngân sách.',
          },
        ]}
      />

      {/* Compact Action Header */}
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={() => setReloadTrigger((v) => v + 1)}
          disabled={loading}
          className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
        {canManageVouchers && (
          <button
            type="button"
            onClick={handleOpenCreate}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Tạo voucher toàn sàn</span>
          </button>
        )}
      </div>

      {!canManageVouchers && (
        <div
          role="alert"
          className="p-3.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-[12px] font-medium flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span>Tài khoản của bạn không có quyền tạo hoặc chỉnh sửa voucher. Đang ở chế độ chỉ xem.</span>
        </div>
      )}

      {/* 4 Real Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tổng voucher (lọc)
          </span>
          <div className="text-[24px] font-black text-slate-900 mt-1">
            {Number(meta.total || 0).toLocaleString('vi-VN')}
          </div>
          <span className="text-[11px] text-slate-400">Trang {page}/{Math.max(1, meta.total_pages || 1)}</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Đang hoạt động
          </span>
          <div className="text-[24px] font-black text-blue-600 mt-1">
            {(meta.active_count ?? vouchers.filter((v) => v.status === 'ACTIVE').length).toLocaleString('vi-VN')}
          </div>
          <span className="text-[11px] text-slate-400">
            {meta.active_count != null ? 'Đang phát hành' : 'Đang hoạt động (trang hiện tại)'}
          </span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Voucher vận chuyển
          </span>
          <div className="text-[24px] font-black text-emerald-600 mt-1">
            {(meta.freeship_count ?? vouchers.filter((v) => v.scope === 'FREESHIP').length).toLocaleString('vi-VN')}
          </div>
          <span className="text-[11px] text-slate-400">
            {meta.freeship_count != null ? 'Hỗ trợ vận chuyển' : 'Hỗ trợ vận chuyển (trang hiện tại)'}
          </span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Lượt đã áp dụng
          </span>
          <div className="text-[24px] font-black text-indigo-600 mt-1">
            {(
              meta.total_redemptions ??
              vouchers.reduce((sum, v) => sum + (Number(v.used_count) || 0), 0)
            ).toLocaleString('vi-VN')}
          </div>
          <span className="text-[11px] text-slate-400">
            {meta.total_redemptions != null ? 'Tổng lượt sử dụng' : 'Trên trang hiện tại'}
          </span>
          {(meta.reserved_count != null || meta.redeemed_count != null || meta.released_count != null) && (
            <div className="text-[10px] text-slate-500 mt-1">
              Giữ: {Number(meta.reserved_count || 0).toLocaleString('vi-VN')} · Dùng:{' '}
              {Number(meta.redeemed_count || 0).toLocaleString('vi-VN')} · Hoàn:{' '}
              {Number(meta.released_count || 0).toLocaleString('vi-VN')}
            </div>
          )}
        </div>
      </div>

      {/* Main Table & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3 bg-slate-50/70">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.key);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[12px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                    activeTab === tab.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="admin-voucher-search"
                  type="text"
                  aria-label="Tìm theo mã voucher"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Tìm mã voucher..."
                  className="pl-8 pr-7 py-1.5 text-[12px] bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600 w-48"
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

              <select
                value={scopeFilter}
                aria-label="Lọc theo phạm vi voucher"
                onChange={(e) => {
                  setScopeFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1.5 text-[12px] font-semibold bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none"
              >
                <option value="ALL">Phạm vi: Tất cả</option>
                <option value="PLATFORM">Toàn sàn</option>
                <option value="FREESHIP">Hỗ trợ vận chuyển</option>
              </select>

              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3 py-1.5 bg-slate-200/70 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold cursor-pointer"
              >
                Đặt lại
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-slate-400 text-[13px] font-medium flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-blue-600" aria-hidden="true" />
            <span>Đang tải danh sách voucher...</span>
          </div>
        ) : error ? (
          <div className="p-10 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" aria-hidden="true" />
            <div className="text-[13px] font-bold text-rose-700">{error}</div>
            <button
              type="button"
              onClick={() => setReloadTrigger((v) => v + 1)}
              className="px-4 py-2 bg-blue-600 text-white rounded-xl text-[12px] font-bold cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : vouchers.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-[13px] space-y-2">
            <AlertCircle className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
            <div className="font-bold text-slate-700">Không tìm thấy voucher nào</div>
            <div className="text-[12px]">Thử thay đổi bộ lọc hoặc tạo voucher mới.</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                  <th className="py-3 px-6">Mã Voucher</th>
                  <th className="py-3 px-6">Tiêu đề & Điều kiện</th>
                  <th className="py-3 px-6 text-right">Mức giảm</th>
                  <th className="py-3 px-6 text-center">Sử dụng</th>
                  <th className="py-3 px-6 text-center">Hiệu lực</th>
                  <th className="py-3 px-6 text-center">Trạng thái</th>
                  <th className="py-3 px-6 text-center">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {vouchers.map((v) => {
                  const isFreeship = v.scope === 'FREESHIP';
                  const hasLimit = v.usage_limit != null && Number(v.usage_limit) > 0;
                  const usagePct = hasLimit
                    ? Math.round(((v.used_count || 0) / Number(v.usage_limit)) * 100)
                    : 0;
                  const displayStatus = v.effective_status || v.status;
                  const isActive = displayStatus === 'ACTIVE';

                  return (
                    <tr key={v.voucher_id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-6">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-black text-blue-600 text-[14px]">
                            {v.code}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase border ${
                              isFreeship
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}
                          >
                            {isFreeship
                              ? 'Miễn phí vận chuyển'
                              : v.scope === 'SHOP'
                              ? 'Voucher Shop'
                              : 'Toàn sàn'}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-6">
                        <div className="font-semibold text-slate-800">{v.title}</div>
                        <div className="text-[11px] text-slate-500">
                          Đơn tối thiểu: {Number(v.min_order || 0).toLocaleString('vi-VN')}₫
                        </div>
                      </td>

                      <td className="py-3.5 px-6 text-right font-extrabold text-slate-900">
                        <div>
                          {v.discount_type === 'PERCENT'
                            ? `${v.value}%`
                            : `${Number(v.value || 0).toLocaleString('vi-VN')}₫`}
                        </div>
                        {v.discount_type === 'PERCENT' && Number(v.max_discount_amount) > 0 && (
                          <div className="text-[10px] font-medium text-slate-500">
                            Tối đa {Number(v.max_discount_amount).toLocaleString('vi-VN')}₫
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-6 text-center">
                        <div className="text-[12px] font-bold text-slate-700">
                          {Number(v.used_count || 0).toLocaleString('vi-VN')}/
                          {hasLimit ? Number(v.usage_limit).toLocaleString('vi-VN') : '∞'}
                        </div>
                        {hasLimit && (
                          <div className="w-20 h-1.5 bg-slate-100 rounded-full mx-auto mt-1 overflow-hidden">
                            <div
                              className="h-full bg-blue-600 rounded-full"
                              style={{ width: `${Math.min(100, usagePct)}%` }}
                            />
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-6 text-center text-[11px] text-slate-600 font-medium whitespace-nowrap">
                        {v.starts_at && v.expires_at
                          ? `${formatViShortDate(v.starts_at)} – ${formatViShortDate(v.expires_at)}`
                          : v.expires_at
                          ? formatViShortDate(v.expires_at)
                          : '—'}
                      </td>

                      <td className="py-3.5 px-6 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-bold ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : displayStatus === 'EXPIRED'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {ADMIN_VOUCHER_STATUS_LABELS[displayStatus] || 'Không xác định'}
                        </span>
                      </td>

                      <td className="py-3.5 px-6 text-center">
                        {canManageVouchers ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(v)}
                              className="px-2.5 py-1 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                            >
                              <Edit2 className="w-3 h-3" aria-hidden="true" />
                              <span>Sửa</span>
                            </button>
                            {isActive && (
                              <button
                                type="button"
                                onClick={() => handlePromptDeactivate(v)}
                                className="px-2.5 py-1 text-rose-600 hover:bg-rose-50 rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                              >
                                <Ban className="w-3 h-3" aria-hidden="true" />
                                <span>Ngừng</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">Chỉ xem</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !error && meta.total > 0 && (
          <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600">
            <div>
              Hiển thị <strong>{vouchers.length}</strong> / tổng{' '}
              <strong>{Number(meta.total).toLocaleString('vi-VN')}</strong> voucher
            </div>
            <div className="flex items-center gap-2">
              <select
                value={size}
                aria-label="Số dòng mỗi trang"
                onChange={(e) => {
                  setSize(Number(e.target.value));
                  setPage(1);
                }}
                className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold"
              >
                <option value={20}>20 / trang</option>
                <option value={50}>50 / trang</option>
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

      {isModalOpen && (
        <PlatformVoucherModal
          key={editingVoucher?.voucher_id || 'create-voucher'}
          isOpen
          onClose={() => {
            setIsModalOpen(false);
            setEditingVoucher(null);
          }}
          voucher={editingVoucher}
          onSuccess={handleModalSuccess}
        />
      )}

      <StepUpMfaModal
        isOpen={isMfaDeactivateOpen}
        onClose={() => {
          setIsMfaDeactivateOpen(false);
          setDeactivatingVoucher(null);
        }}
        onSuccess={executeDeactivate}
        title="Xác thực 2FA Ngừng Voucher"
        description={`Xác nhận ngừng phát hành mã voucher ${deactivatingVoucher?.code || ''}.`}
      />
    </div>
  );
}
