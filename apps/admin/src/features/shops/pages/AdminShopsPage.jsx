import { useState, useEffect, useCallback, useRef } from 'react';
import { Search, RefreshCw, AlertCircle, Building2, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import AdminShopKycTabs from '../../../components/common/AdminShopKycTabs';
import { adminOperationsApi } from '../../../services/admin-operations.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const SHOP_STATUS_OPTIONS = ['ALL', 'DRAFT', 'ACTIVE', 'SUSPENDED', 'DELETED'];
const KYC_STATUS_OPTIONS = ['ALL', 'DRAFT', 'PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'EXPIRED'];

const SHOP_STATUS_LABELS = {
  DRAFT: 'Bản nháp',
  ACTIVE: 'Đang hoạt động',
  SUSPENDED: 'Tạm đình chỉ',
  DELETED: 'Đã đóng / Xóa',
};

const KYC_STATUS_LABELS = {
  DRAFT: 'Chưa gửi KYC',
  PENDING: 'Chờ thẩm định',
  NEEDS_INFO: 'Cần bổ sung',
  APPROVED: 'Đã duyệt KYC',
  REJECTED: 'Đã từ chối',
  EXPIRED: 'Hết hạn KYC',
};

const formatShopStatus = (s) => SHOP_STATUS_LABELS[String(s || '').toUpperCase()] || s || '—';
const formatKycStatus = (s) => KYC_STATUS_LABELS[String(s || '').toUpperCase()] || s || '—';

const STATUS_BADGE = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  DRAFT: 'bg-slate-100 text-slate-600 border-slate-200',
  SUSPENDED: 'bg-rose-50 text-rose-700 border-rose-200',
  DELETED: 'bg-slate-200 text-slate-500 border-slate-300',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  NEEDS_INFO: 'bg-blue-50 text-blue-700 border-blue-200',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  EXPIRED: 'bg-slate-100 text-slate-500 border-slate-200',
};

export default function AdminShopsPage() {

  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 1 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('ALL');
  const [kycStatus, setKycStatus] = useState('ALL');
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const abortRef = useRef(null);

  useEffect(() => {
    const trimmed = queryInput.trim();
    const timer = setTimeout(() => {
      setQuery((prev) => {
        if (prev !== trimmed) setPage(1);
        return trimmed;
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const [reloadTick, setReloadTick] = useState(0);

  const loadShops = useCallback(() => {
    setLoading(true);
    setError('');
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    adminOperationsApi
      .getAdminShops(
        {
          page,
          size: 20,
          status,
          kyc_status: kycStatus,
          q: query,
        },
        { signal: controller.signal }
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setItems(Array.isArray(res?.data) ? res.data : []);
        if (res?.meta) setMeta(res.meta);
        setError('');
      })
      .catch((err) => {
        if (!isCancellation(err) && !controller.signal.aborted) {
          setItems([]);
          setError(getSafeErrorMessage(err, 'Không thể tải danh sách cửa hàng.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [page, status, kycStatus, query, reloadTick]);

  const handleReset = () => {
    setQueryInput('');
    setQuery('');
    setStatus('ALL');
    setKycStatus('ALL');
    setPage(1);
  };
  const hasFilters = Boolean(queryInput.trim()) || status !== 'ALL' || kycStatus !== 'ALL';

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    setQuery(queryInput.trim());
  };

  return (
    <div className="space-y-5">
      <AdminShopKycTabs />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-black text-slate-900 tracking-tight">Danh sách gian hàng</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Tra cứu trạng thái hoạt động và tình trạng thẩm định KYC của toàn bộ gian hàng trên sàn.
          </p>
        </div>
        <button
          type="button"
          onClick={loadShops}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-[12px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Làm mới
        </button>
      </div>

      {/* Filters */}
      <form onSubmit={handleSearch} className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Tìm theo tên gian hàng, đường dẫn, tên doanh nghiệp..."
            aria-label="Tìm kiếm gian hàng"
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>
        <select
          value={status}
          aria-label="Lọc theo trạng thái gian hàng"
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-[13px] bg-white"
        >
          {SHOP_STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s === 'ALL' ? 'Mọi trạng thái gian hàng' : formatShopStatus(s)}</option>
          ))}
        </select>
        <select
          value={kycStatus}
          aria-label="Lọc theo trạng thái KYC"
          onChange={(e) => { setKycStatus(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-[13px] bg-white"
        >
          {KYC_STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s === 'ALL' ? 'Mọi trạng thái KYC' : `KYC: ${formatKycStatus(s)}`}</option>
          ))}
        </select>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-[#0A68FF] text-white text-[13px] font-bold hover:bg-blue-700 cursor-pointer"
        >
          Tìm kiếm
        </button>
        {hasFilters && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[13px] font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Đặt lại
          </button>
        )}
      </form>

      {/* Error */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-[13px] text-rose-700">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {error}
          </span>
          <button type="button" onClick={loadShops} className="font-bold underline cursor-pointer">Thử lại</button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Cửa hàng</th>
                <th className="py-3 px-4">Doanh nghiệp</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">KYC</th>
                <th className="py-3 px-4">Ngày tạo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {loading ? (
                <tr><td colSpan={5} className="py-10 text-center text-slate-400">Đang tải danh sách cửa hàng...</td></tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400 space-y-2">
                    <Building2 className="w-7 h-7 mx-auto text-slate-300" aria-hidden="true" />
                    <div>Không có gian hàng phù hợp với bộ lọc hiện tại.</div>
                    {hasFilters && (
                      <button
                        type="button"
                        onClick={handleReset}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-bold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Đặt lại bộ lọc
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                items.map((shop) => (
                  <tr key={shop.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{shop.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{shop.slug}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{shop.business_name || '—'}</td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_BADGE[shop.status] || STATUS_BADGE.DRAFT}`}>
                        {formatShopStatus(shop.status)}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_BADGE[shop.kyc_status] || STATUS_BADGE.DRAFT}`}>
                        {formatKycStatus(shop.kyc_status)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[12px] text-slate-500">
                      {shop.created_at ? new Date(shop.created_at).toLocaleString('vi-VN') : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
          <span>Tổng: <strong>{(meta.total || 0).toLocaleString('vi-VN')}</strong> cửa hàng</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
              aria-label="Trang trước"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span>Trang {meta.page || page} / {meta.total_pages || 1}</span>
            <button
              type="button"
              disabled={page >= (meta.total_pages || 1) || loading}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
              aria-label="Trang sau"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
