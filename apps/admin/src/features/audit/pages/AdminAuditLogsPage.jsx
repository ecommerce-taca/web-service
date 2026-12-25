import {
  Search,
  Layers,
  ShieldCheck,
  RefreshCw,
  X,
  AlertTriangle,
  Eye,
  Download,
  ArrowRight,
} from 'lucide-react';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { formatTargetType, isRiskyLog } from '../utils/auditLog.adapter';
import { useAdminAuditLogs } from '../hooks/useAdminAuditLogs';
import AuditActionBadge from '../components/AuditActionBadge';
import AuditLogDetailModal from '../components/AuditLogDetailModal';

export default function AdminAuditLogsPage() {
  const {
    scope,
    setScope,
    canViewSystemAudit,
    loading,
    error,
    search,
    setSearch,
    actionFilter,
    setActionFilter,
    actorIdFilter,
    setActorIdFilter,
    targetIdFilter,
    setTargetIdFilter,
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    onlyWarnings,
    setOnlyWarnings,
    selectedLog,
    setSelectedLog,
    page,
    setPage,
    total,
    totalPages,
    displayedLogs,
    warningCount,
    triggerReload,
    handleResetFilters,
    applyDatePreset,
    handleExportCsv,
  } = useAdminAuditLogs();

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Nhật ký kiểm toán & truy vết thao tác quản trị"
        description="Theo dõi ai đã thực hiện thao tác gì, vào thời điểm nào trên hệ thống sản phẩm, danh mục, hồ sơ KYC và phân quyền để đảm bảo minh bạch vận hành."
      />

      {/* Real Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tổng sự kiện
          </div>
          <div className="text-[24px] font-black text-slate-900 mt-1">
            {Number(total || 0).toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400">Trang {page}</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Đang hiển thị
          </div>
          <div className="text-[24px] font-black text-[#0A68FF] mt-1">
            {displayedLogs.length.toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400">Sau bộ lọc hiện tại</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Khóa / Từ chối (trang)
          </div>
          <div
            className={`text-[24px] font-black mt-1 ${
              warningCount > 0 ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            {warningCount.toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400">Chặn / Từ chối / Cảnh báo</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Phạm vi đang xem
          </div>
          <div className="text-[20px] font-black text-indigo-600 mt-1.5">
            {scope === 'CATALOG' ? 'Catalog' : 'Hệ thống'}
          </div>
          <div className="text-[11px] text-slate-400">
            {scope === 'CATALOG' ? 'Sản phẩm & Danh mục' : 'Auth, KYC & Phân quyền'}
          </div>
        </div>
      </div>

      {/* Scope Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setScope('CATALOG');
              setActionFilter('ALL');
              setPage(1);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 border ${
              scope === 'CATALOG'
                ? 'bg-[#0A68FF] text-white border-[#0A68FF] shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
            <span>Kiểm toán Catalog</span>
          </button>

          {canViewSystemAudit && (
            <button
              type="button"
              onClick={() => {
                setScope('SYSTEM');
                setActionFilter('ALL');
                setPage(1);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 border ${
                scope === 'SYSTEM'
                  ? 'bg-[#0A68FF] text-white border-[#0A68FF] shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Kiểm toán Hệ thống & KYC</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={displayedLogs.length === 0}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Xuất CSV</span>
          </button>
          <button
            type="button"
            onClick={triggerReload}
            disabled={loading}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm nhanh theo từ khóa, lý do..."
                aria-label="Tìm kiếm nhật ký kiểm toán"
                className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-800 outline-none focus:border-[#0A68FF] focus:bg-white"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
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
              value={actionFilter}
              aria-label="Lọc theo hành động hoặc đối tượng"
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] font-medium text-slate-700 outline-none focus:border-[#0A68FF]"
            >
              {scope === 'CATALOG' ? (
                <>
                  <option value="ALL">Tất cả loại đối tượng</option>
                  <option value="PRODUCT">Sản phẩm</option>
                  <option value="CATEGORY">Danh mục ngành hàng</option>
                  <option value="SKU">Biến thể SKU</option>
                  <option value="MEDIA">Hình ảnh / Media</option>
                </>
              ) : (
                <>
                  <option value="ALL">Tất cả loại đối tượng</option>
                  <option value="KYC">Thẩm định KYC gian hàng</option>
                  <option value="ROLE">Cấp / Thu hồi quyền</option>
                  <option value="USER">Tài khoản người dùng</option>
                  <option value="SHOP">Gian hàng</option>
                </>
              )}
            </select>

            <input
              type="text"
              value={actorIdFilter}
              onChange={(e) => {
                setActorIdFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Lọc người thực hiện (tên / email)..."
              aria-label="Lọc theo tên hoặc email người thực hiện"
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] outline-none focus:border-[#0A68FF]"
            />

            <input
              type="text"
              value={targetIdFilter}
              onChange={(e) => {
                setTargetIdFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Lọc đối tượng (tên SP, gian hàng)..."
              aria-label="Lọc theo tên đối tượng"
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] outline-none focus:border-[#0A68FF]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyWarnings((v) => !v)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  onlyWarnings
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-rose-50/70 text-rose-700 border-rose-200 hover:bg-rose-100'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chỉ xem cảnh báo / Khóa / Từ chối</span>
              </button>

              {scope === 'SYSTEM' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyDatePreset(0)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    Hôm nay
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDatePreset(7)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    7 ngày qua
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDatePreset(30)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    30 ngày qua
                  </button>
                  <input
                    type="date"
                    value={fromDate}
                    aria-label="Từ ngày"
                    onChange={(e) => {
                      setFromDate(e.target.value);
                      setPage(1);
                    }}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] outline-none focus:border-[#0A68FF]"
                  />
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <input
                    type="date"
                    value={toDate}
                    aria-label="Đến ngày"
                    onChange={(e) => {
                      setToDate(e.target.value);
                      setPage(1);
                    }}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] outline-none focus:border-[#0A68FF]"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold cursor-pointer shrink-0"
            >
              Đặt lại bộ lọc
            </button>
          </div>
        </div>

        {/* Table View */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-100 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Người thực hiện</th>
                <th className="py-3 px-4">Hành động</th>
                <th className="py-3 px-4">Đối tượng</th>
                <th className="py-3 px-4">Địa chỉ IP</th>
                <th className="py-3 px-4">Chi tiết</th>
                <th className="py-3 px-4 text-right">Xem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    <div className="inline-block w-6 h-6 border-2 border-[#0A68FF] border-t-transparent rounded-full animate-spin mb-2" />
                    <div>Đang tải dữ liệu kiểm toán...</div>
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center space-y-2">
                    <div className="text-rose-600 font-semibold">{error}</div>
                    <button
                      type="button"
                      onClick={triggerReload}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0A68FF] text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                    >
                      Thử lại
                    </button>
                  </td>
                </tr>
              ) : displayedLogs.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    Không tìm thấy bản ghi kiểm toán nào phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                displayedLogs.map((log) => {
                  const date = new Date(log.created_at);
                  const formattedTime = Number.isNaN(date.getTime())
                    ? '—'
                    : date.toLocaleTimeString('vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      });
                  const formattedDate = Number.isNaN(date.getTime())
                    ? ''
                    : date.toLocaleDateString('vi-VN', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      });
                  const risky = isRiskyLog(log);

                  return (
                    <tr
                      key={log.id}
                      onClick={() => setSelectedLog(log)}
                      className={`cursor-pointer transition-colors ${
                        risky ? 'bg-rose-50/25 hover:bg-rose-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                        <div className="font-semibold text-slate-800">{formattedTime}</div>
                        <div className="text-[10px] text-slate-400">{formattedDate}</div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{log.actor_name}</div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <AuditActionBadge action={log.action} status={log.status} />
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">{log.target_name}</div>
                        <div className="text-[11px] text-slate-400">
                          {formatTargetType(log.target_type)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                        {log.ip_address || '—'}
                      </td>

                      <td className="py-3.5 px-4 max-w-xs text-slate-600">
                        <p className="line-clamp-2 m-0 text-[12px] leading-relaxed">{log.details}</p>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLog(log);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-[#0A68FF] text-slate-700 text-[11px] font-bold cursor-pointer transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Chi tiết</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-[11px] text-slate-500">
          <div>
            Hiển thị <span className="font-bold text-slate-700">{displayedLogs.length}</span> / tổng{' '}
            <span className="font-bold text-slate-700">{total}</span> sự kiện
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-600 disabled:opacity-40 cursor-pointer hover:bg-slate-50"
            >
              Trang trước
            </button>
            <span className="px-2 font-bold text-slate-700">{page}</span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-600 disabled:opacity-40 cursor-pointer hover:bg-slate-50"
            >
              Trang sau
            </button>
          </div>
        </div>
      </div>

      <AuditLogDetailModal log={selectedLog} onClose={() => setSelectedLog(null)} />
    </div>
  );
}
