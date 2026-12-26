import { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle2,
  Search,
  RefreshCw,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { getKycQueue } from '../../../services/admin-kyc.api';
import KycReviewModal from '../components/KycReviewModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import AdminShopKycTabs from '../../../components/common/AdminShopKycTabs';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { isMockMode } from '../../../../../../shared/utils/api-client';

const LIVE_STATUS_TABS = [
  { key: 'PENDING', label: 'Chờ duyệt' },
  { key: 'NEEDS_INFO', label: 'Cần bổ sung' },
  { key: 'APPROVED', label: 'Đã duyệt' },
  { key: 'REJECTED', label: 'Từ chối' },
  { key: 'EXPIRED', label: 'Hết hạn' },
];

const MOCK_STATUS_TABS = [...LIVE_STATUS_TABS, { key: 'ALL', label: 'Tất cả' }];

const KYC_STATUS_BADGE = {
  PENDING: { label: 'Chờ duyệt', className: 'bg-amber-100 text-amber-800 border-amber-200' },
  NEEDS_INFO: { label: 'Cần bổ sung', className: 'bg-orange-100 text-orange-800 border-orange-200' },
  APPROVED: { label: 'Đã duyệt', className: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  REJECTED: { label: 'Từ chối', className: 'bg-rose-100 text-rose-700 border-rose-200' },
  EXPIRED: { label: 'Hết hạn', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const formatAgeHoursVi = (hours) => {
  const numeric = Number(hours);
  if (!Number.isFinite(numeric) || numeric < 0) return '—';
  if (numeric < 1) return 'Dưới 1 giờ';
  if (numeric < 24) return `${Math.round(numeric)} giờ`;
  const days = Math.floor(numeric / 24);
  const remHours = Math.round(numeric % 24);
  return remHours > 0 ? `${days} ngày ${remHours} giờ` : `${days} ngày`;
};

export default function AdminKycPage() {
  const mockActive = isMockMode();
  const statusTabs = mockActive ? MOCK_STATUS_TABS : LIVE_STATUS_TABS;
  const [activeTab, setActiveTab] = useState('PENDING');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [businessTypeFilter, setBusinessTypeFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);

  const [queue, setQueue] = useState([]);
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedItem, setSelectedItem] = useState(null);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    getKycQueue(
      { status: activeTab, q: debouncedQuery, page, size },
      { signal: controller.signal }
    )
      .then((res) => {
        if (!isMounted) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        const metaObj = res?.meta || res?.metadata || {};
        setQueue(rows);
        setMeta({
          page: Number(metaObj.page ?? page),
          size: Number(metaObj.size ?? size),
          total: Number(metaObj.total ?? rows.length),
          total_pages: Number(metaObj.total_pages ?? 1),
          counts: metaObj.counts || null,
        });
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted || isCancellation(err)) return;
        setError(getSafeErrorMessage(err, 'Không thể tải danh sách hàng đợi KYC.'));
        setLoading(false);
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [activeTab, debouncedQuery, page, size, reloadTrigger]);

  useEffect(() => {
    const handleReload = () => setReloadTrigger((v) => v + 1);
    const handleStorage = (evt) => {
      const key = evt?.key;
      if (
        !key ||
        key === 'taca_access_token' ||
        key === 'taca_user' ||
        key.startsWith('taca_admin_kyc')
      ) {
        handleReload();
      }
    };
    window.addEventListener('taca:kyc_updated', handleReload);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('taca:kyc_updated', handleReload);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const displayedQueue = useMemo(() => {
    return queue.filter((item) => {
      if (riskFilter !== 'ALL' && item.risk_level !== riskFilter) {
        return false;
      }
      if (businessTypeFilter !== 'ALL' && item.business_type !== businessTypeFilter) {
        return false;
      }
      return true;
    });
  }, [queue, riskFilter, businessTypeFilter]);

  const businessTypes = useMemo(() => {
    const set = new Set(queue.map((i) => i.business_type).filter(Boolean));
    return Array.from(set);
  }, [queue]);

  const highRiskCount = useMemo(
    () => queue.filter((i) => i.risk_level === 'HIGH').length,
    [queue]
  );

  const handleOpenReview = (item) => {
    setSelectedItem(item);
    setIsReviewOpen(true);
  };

  const handleDecisionSuccess = (shopId, decision) => {
    setQueue((prev) =>
      prev.map((item) => (item.shop_id === shopId ? { ...item, status: decision } : item))
    );
    setReloadTrigger((v) => v + 1);
  };

  const handleResetFilters = () => {
    setActiveTab('PENDING');
    setSearchQuery('');
    setRiskFilter('ALL');
    setBusinessTypeFilter('ALL');
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <AdminShopKycTabs />
      <AdminPageGuide
        title="Quy trình thẩm định hồ sơ người bán (KYC)"
        description="Kiểm tra thông tin pháp lý (CCCD, Giấy phép kinh doanh, Mã số thuế) của chủ shop đăng ký mới trước khi cho phép mở bán."
        items={[
          {
            label: 'Chờ duyệt & Cần bổ sung',
            detail: 'Hồ sơ mới gửi hoặc đang đợi shop nộp lại ảnh giấy tờ rõ nét hơn.',
          },
          {
            label: 'Chỉ báo rủi ro cao',
            detail: 'Ưu tiên rà soát kỹ chứng từ đối với các hồ sơ có cảnh báo trùng lặp thông tin.',
            tone: 'warning',
          },
          {
            label: 'Khi Phê duyệt / Từ chối',
            detail: 'Phê duyệt sẽ tự động kích hoạt quyền bán hàng cho tài khoản; Từ chối cần ghi rõ lý do và xác thực 2FA.',
            tone: 'positive',
          },
        ]}
      />

      {/* Real Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Hồ sơ theo bộ lọc
          </div>
          <div className="text-[24px] font-black text-slate-900 mt-1">
            {Number(meta.total || 0).toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Trang {meta.page}/{Math.max(1, meta.total_pages || 1)}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Đang hiển thị
          </div>
          <div className="text-[24px] font-black text-[#0A68FF] mt-1">
            {displayedQueue.length.toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {mockActive ? 'Sau lọc rủi ro & loại hình' : 'Trên trang hiện tại'}
          </div>
        </div>

        {mockActive && (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Rủi ro cao (trang này)
            </div>
            <div
              className={`text-[24px] font-black mt-1 ${
                highRiskCount > 0 ? 'text-rose-600' : 'text-slate-900'
              }`}
            >
              {highRiskCount.toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Ưu tiên kiểm tra kỹ chứng từ</div>
          </div>
        )}

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Chờ duyệt hệ thống
          </div>
          <div className="text-[24px] font-black text-amber-600 mt-1">
            {meta.counts?.PENDING !== undefined
              ? meta.counts.PENDING.toLocaleString('vi-VN')
              : activeTab === 'PENDING'
              ? Number(meta.total || 0).toLocaleString('vi-VN')
              : '—'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Hàng đợi chờ duyệt</div>
        </div>
      </div>

      {/* Main Queue Container */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Toolbar: Tabs + Filters */}
        <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
              {statusTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setLoading(true);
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

            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setReloadTrigger((v) => v + 1);
              }}
              disabled={loading}
              className="self-start lg:self-auto px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-[12px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#0A68FF]' : ''}`} aria-hidden="true" />
              <span>Làm mới</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative sm:col-span-2 lg:col-span-1">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="admin-kyc-search"
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={mockActive ? 'Tìm tên shop, MST, người đại diện...' : 'Tìm tên cửa hàng...'}
                aria-label={mockActive ? 'Tìm tên shop, mã số thuế hoặc người đại diện' : 'Tìm theo tên cửa hàng'}
                className="w-full pl-8 pr-7 py-2 text-[12px] bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#0A68FF] focus:bg-white"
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

            {mockActive && (
              <>
                <select
                  value={riskFilter}
                  aria-label="Lọc theo mức độ rủi ro"
                  onChange={(e) => setRiskFilter(e.target.value)}
                  className="px-3 py-2 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0A68FF]"
                >
                  <option value="ALL">Mức rủi ro: Tất cả</option>
                  <option value="HIGH">Rủi ro cao</option>
                  <option value="MEDIUM">Rủi ro trung bình</option>
                  <option value="LOW">Rủi ro thấp</option>
                </select>

                <select
                  value={businessTypeFilter}
                  aria-label="Lọc theo loại hình kinh doanh"
                  onChange={(e) => setBusinessTypeFilter(e.target.value)}
                  className="px-3 py-2 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0A68FF]"
                >
                  <option value="ALL">Loại hình: Tất cả</option>
                  {businessTypes.map((bt) => (
                    <option key={bt} value={bt}>
                      {bt}
                    </option>
                  ))}
                </select>
              </>
            )}

            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold cursor-pointer"
            >
              Đặt lại bộ lọc
            </button>
          </div>
        </div>

        {/* Table Content */}
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-[13px] font-medium animate-pulse">
            Đang tải danh sách hàng đợi KYC...
          </div>
        ) : error ? (
          <div className="p-10 text-center space-y-3">
            <AlertTriangle className="w-9 h-9 text-rose-500 mx-auto" aria-hidden="true" />
            <div className="text-[14px] font-bold text-slate-900">Lỗi tải dữ liệu KYC</div>
            <div className="text-[12px] text-rose-700">{error}</div>
            <button
              type="button"
              onClick={() => setReloadTrigger((v) => v + 1)}
              className="px-4 py-2 bg-[#0A68FF] hover:bg-blue-700 text-white rounded-xl text-[12px] font-bold cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : displayedQueue.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-[13px] space-y-3">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" aria-hidden="true" />
            <div className="font-bold text-slate-700">Không có hồ sơ KYC phù hợp</div>
            <div className="text-[12px]">Thử đổi trạng thái hoặc đặt lại bộ lọc tìm kiếm.</div>
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-bold cursor-pointer"
            >
              Đặt lại bộ lọc
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-6">Cửa hàng</th>
                  {mockActive ? (
                    <>
                      <th className="py-3 px-4">Loại hình</th>
                      <th className="py-3 px-4">MST / CCCD</th>
                      <th className="py-3 px-4">Rủi ro</th>
                    </>
                  ) : (
                    <>
                      <th className="py-3 px-4">Trạng thái</th>
                      <th className="py-3 px-4">Tài liệu</th>
                      <th className="py-3 px-4">Thời gian chờ</th>
                    </>
                  )}
                  <th className="py-3 px-4">Nộp lúc</th>
                  <th className="py-3 px-6 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedQueue.map((item) => {
                  const statusInfo = KYC_STATUS_BADGE[item.status] || {
                    label: item.status || '—',
                    className: 'bg-slate-100 text-slate-600 border-slate-200',
                  };
                  return (
                    <tr key={item.shop_id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-4 px-6">
                        <div className="font-bold text-slate-900">{item.shop_name}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-xs">
                          {item.legal_rep || (item.shop_id ? `Mã shop: ${String(item.shop_id).slice(0, 8)}...` : '—')}
                        </div>
                      </td>
                      {mockActive ? (
                        <>
                          <td className="py-4 px-4 text-slate-700 font-medium">
                            {item.business_type || '—'}
                          </td>
                          <td className="py-4 px-4 font-mono text-slate-800 font-semibold">
                            {item.tax_code_masked || item.tax_code || '—'}
                          </td>
                          <td className="py-4 px-4">
                            {item.risk_level === 'HIGH' ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-100 text-rose-700 border border-rose-200">
                                Rủi ro cao
                              </span>
                            ) : item.risk_level === 'MEDIUM' ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 text-amber-800 border border-amber-200">
                                Rủi ro TB
                              </span>
                            ) : item.risk_level === 'LOW' ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                Thấp
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[12px]">—</span>
                            )}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-4 px-4">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${statusInfo.className}`}
                            >
                              {statusInfo.label}
                            </span>
                          </td>
                          <td className="py-4 px-4 text-slate-700 font-semibold">
                            {Number.isFinite(Number(item.document_count))
                              ? `${item.document_count} tệp`
                              : '—'}
                          </td>
                          <td className="py-4 px-4 text-slate-600 text-[12px]">
                            {formatAgeHoursVi(item.age_hours)}
                          </td>
                        </>
                      )}
                      <td className="py-4 px-4 text-slate-500 text-[12px]">
                        {item.submitted_at
                          ? new Date(item.submitted_at).toLocaleDateString('vi-VN')
                          : '—'}
                        {mockActive && item.age_hours ? (
                          <span className="block text-[10px] text-slate-400">
                            {formatAgeHoursVi(item.age_hours)} trước
                          </span>
                        ) : null}
                      </td>
                      <td className="py-4 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => handleOpenReview(item)}
                          className="px-3.5 py-1.5 rounded-xl bg-[#0A68FF] hover:bg-[#0855D2] text-white text-[12px] font-bold transition-all shadow-xs cursor-pointer"
                        >
                          {item.status === 'PENDING' ? 'Xem xét KYC' : 'Xem hồ sơ'}
                        </button>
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
          <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600">
            <div>
              Hiển thị <strong>{displayedQueue.length}</strong> / tổng{' '}
              <strong>{Number(meta.total).toLocaleString('vi-VN')}</strong> hồ sơ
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

      {isReviewOpen && (
        <KycReviewModal
          isOpen={isReviewOpen}
          onClose={() => setIsReviewOpen(false)}
          item={selectedItem}
          onDecisionSuccess={handleDecisionSuccess}
        />
      )}
    </div>
  );
}
