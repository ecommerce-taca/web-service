import { useState, useEffect, useMemo } from 'react';
import { Search, Layers, ShieldCheck, RefreshCw, X } from 'lucide-react';
import { getAuditLogs } from '../../../services/admin-kyc.api';
import adminCatalogApi from '../../../services/admin-catalog.api';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const DEFAULT_CATALOG_LOGS = [
  {
    id: 'aud-001',
    actor_id: 'admin-001',
    actor_name: 'Catalog Moderator',
    actor_email: 'catalog-admin@taca.vn',
    actor_role: 'CATALOG_ADMIN',
    action: 'PUBLISH',
    target_type: 'PRODUCT',
    target_id: 'prod-01912f31',
    target_name: 'iPhone 15 Pro Max 256GB',
    ip_address: '10.0.4.12',
    status: 'SUCCESS',
    details: 'Xuất bản sản phẩm lên sàn (DRAFT -> ACTIVE).',
    created_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
  },
  {
    id: 'aud-002',
    actor_id: 'admin-001',
    actor_name: 'Catalog Moderator',
    actor_email: 'catalog-admin@taca.vn',
    actor_role: 'CATALOG_ADMIN',
    action: 'BLOCK',
    target_type: 'PRODUCT',
    target_id: 'prod-01912f45',
    target_name: 'Tai nghe Bluetooth Air-Pro',
    ip_address: '10.0.4.12',
    status: 'REJECTED',
    details: 'Khóa sản phẩm vi phạm chính sách thương hiệu.',
    created_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
  },
  {
    id: 'aud-003',
    actor_id: 'admin-002',
    actor_name: 'Taxonomy Admin',
    actor_email: 'taxonomy@taca.vn',
    actor_role: 'CATALOG_ADMIN',
    action: 'UPDATE',
    target_type: 'CATEGORY',
    target_id: 'cat-01912f20',
    target_name: 'Điện tử & Công nghệ',
    ip_address: '10.0.4.15',
    status: 'SUCCESS',
    details: 'Cập nhật thuế suất ngành hàng sang 1000 bps (10% VAT).',
    created_at: new Date(Date.now() - 12 * 3600 * 1000).toISOString(),
  },
];

const DEFAULT_DEMO_LOGS = [
  {
    id: 'log-001',
    actor_id: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    actor_name: 'Trần Hoàng',
    actor_email: 'admin@taca.vn',
    actor_role: 'SUPER_ADMIN',
    action: 'KYC_REVIEW_APPROVED',
    target_type: 'SHOP',
    target_id: '01912f31-7a1b-7c12-9c55-8b1c34a6d921',
    target_name: 'Taca Apple Flagship Store',
    ip_address: '14.241.120.45',
    status: 'SUCCESS',
    details: 'Phê duyệt hồ sơ pháp lý CCCD & GPKD gian hàng chính hãng Apple.',
    created_at: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
  },
  {
    id: 'log-002',
    actor_id: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    actor_name: 'Trần Hoàng',
    actor_email: 'admin@taca.vn',
    actor_role: 'SUPER_ADMIN',
    action: 'AUTH_2FA_VERIFIED',
    target_type: 'USER',
    target_id: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    target_name: 'Trần Hoàng',
    ip_address: '14.241.120.45',
    status: 'SUCCESS',
    details: 'Xác thực TOTP 2FA thành công khi đăng nhập Admin Console.',
    created_at: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
  },
];

export default function AdminAuditLogsPage() {
  const [scope, setScope] = useState('CATALOG'); // 'CATALOG' | 'SYSTEM'
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  // Full filters
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [actorIdFilter, setActorIdFilter] = useState('');
  const [targetIdFilter, setTargetIdFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  const effectiveSystemSearch = scope === 'SYSTEM' ? search.trim() : '';

  const triggerReload = () => {
    setLoading(true);
    setError(null);
    setReloadTrigger((v) => v + 1);
  };

  useEffect(() => {
    let isMounted = true;

    if (scope === 'CATALOG') {
      const params = {
        page,
        size: 15,
        target_type: actionFilter !== 'ALL' ? actionFilter : undefined,
      };

      adminCatalogApi
        .getCatalogAudits(params)
        .then((res) => {
          if (!isMounted) return;
          const list = Array.isArray(res?.data) ? res.data : [];
          const mapped = list.map((item, idx) => ({
            id: item._id || item.audit_id || `aud-${idx}`,
            actor_id: item.actor_user_id || item.actor_id || 'admin-system',
            actor_name: item.actor_name || item.actor_email || item.actor_user_id || 'Catalog Admin',
            actor_email: item.actor_email || item.actor_user_id || 'admin@taca.vn',
            actor_role: item.actor_role || 'CATALOG_ADMIN',
            action: item.action || 'UPDATE',
            target_type: item.target_type || item.entity_type || 'PRODUCT',
            target_id: item.target_id || item.entity_id || '',
            target_name: item.target_name || item.target_id || item.entity_id || 'Mục Catalog',
            ip_address: item.ip_address || 'Gateway-Proxy',
            status: item.action === 'BLOCK' ? 'REJECTED' : 'SUCCESS',
            details:
              item.reason ||
              (typeof item.changes === 'object' && item.changes !== null
                ? JSON.stringify(item.changes)
                : item.details || 'Thay đổi cấu hình sản phẩm / danh mục'),
            created_at: item.occurred_at || item.created_at || new Date().toISOString(),
          }));
          setLogs(mapped);
          setTotal(res?.meta?.total ?? mapped.length);
          setLoading(false);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          if (isMockMode()) {
            setLogs(DEFAULT_CATALOG_LOGS);
            setTotal(DEFAULT_CATALOG_LOGS.length);
          } else {
            setLogs([]);
            setTotal(0);
            setError(getSafeErrorMessage(err, 'Không thể tải nhật ký kiểm toán Catalog.'));
          }
          setLoading(false);
        });
    } else {
      const params = {
        page,
        size: 15,
        action: actionFilter !== 'ALL' ? actionFilter : undefined,
        from_date: fromDate || undefined,
        to_date: toDate || undefined,
        search: effectiveSystemSearch || undefined,
      };

      getAuditLogs(params)
        .then((res) => {
          if (!isMounted) return;
          const list = res?.data || [];
          if (list.length === 0 && isMockMode()) {
            const filtered = DEFAULT_DEMO_LOGS.filter((log) => {
              const matchAction = actionFilter === 'ALL' || log.action.includes(actionFilter);
              const qLower = effectiveSystemSearch.toLowerCase();
              const matchSearch =
                !effectiveSystemSearch ||
                log.actor_email.toLowerCase().includes(qLower) ||
                log.target_name.toLowerCase().includes(qLower) ||
                log.details.toLowerCase().includes(qLower);
              return matchAction && matchSearch;
            });
            setLogs(filtered);
            setTotal(filtered.length);
          } else {
            setLogs(list);
            setTotal(res?.meta?.total || list.length);
          }
          setLoading(false);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          if (isMockMode()) {
            setLogs(DEFAULT_DEMO_LOGS);
            setTotal(DEFAULT_DEMO_LOGS.length);
          } else {
            setLogs([]);
            setTotal(0);
            setError(getSafeErrorMessage(err, 'Không thể tải nhật ký kiểm toán hệ thống.'));
          }
          setLoading(false);
        });
    }

    return () => {
      isMounted = false;
    };
  }, [scope, page, actionFilter, fromDate, toDate, reloadTrigger, effectiveSystemSearch]);

  const displayedLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const actorQ = actorIdFilter.trim().toLowerCase();
    const targetQ = targetIdFilter.trim().toLowerCase();

    return logs.filter((log) => {
      if (scope === 'CATALOG' && q) {
        const hay = `${log.actor_email || ''} ${log.actor_name || ''} ${log.target_name || ''} ${log.action || ''} ${log.details || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (actorQ) {
        const actorHay = `${log.actor_name || ''} ${log.actor_email || ''} ${log.actor_id || ''}`.toLowerCase();
        if (!actorHay.includes(actorQ)) return false;
      }
      if (targetQ) {
        const targetHay = `${log.target_name || ''} ${log.target_type || ''} ${log.target_id || ''}`.toLowerCase();
        if (!targetHay.includes(targetQ)) return false;
      }
      return true;
    });
  }, [scope, logs, search, actorIdFilter, targetIdFilter]);

  const warningCount = useMemo(
    () =>
      displayedLogs.filter(
        (l) => l.status === 'REJECTED' || l.status === 'WARNING' || l.action?.includes('BLOCK')
      ).length,
    [displayedLogs]
  );

  const handleResetFilters = () => {
    setSearch('');
    setActionFilter('ALL');
    setActorIdFilter('');
    setTargetIdFilter('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const getActionBadge = (action, status) => {
    if (action.includes('APPROVED') || status === 'SUCCESS') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          {action}
        </span>
      );
    }
    if (action.includes('REJECTED') || status === 'REJECTED') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          {action}
        </span>
      );
    }
    if (action.includes('SUSPENDED') || status === 'WARNING') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
          {action}
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#0A68FF] border border-blue-200">
        {action}
      </span>
    );
  };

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
          <div className="text-[11px] text-slate-400">BLOCK / REJECTED / WARNING</div>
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
        </div>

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

      {/* Main Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Full Filter Toolbar */}
        <div className="p-4 sm:p-5 border-b border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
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
              placeholder="Tìm email, đối tượng, lý do..."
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
                <option value="ALL">Tất cả đối tượng</option>
                <option value="PRODUCT">Sản phẩm (PRODUCT)</option>
                <option value="CATEGORY">Danh mục (CATEGORY)</option>
                <option value="SKU">Biến thể (SKU)</option>
              </>
            ) : (
              <>
                <option value="ALL">Tất cả hành động</option>
                <option value="KYC">Kiểm duyệt KYC</option>
                <option value="ROLE">Thay đổi vai trò</option>
                <option value="USER_STATUS">Khóa / Mở tài khoản</option>
                <option value="AUTH">Xác thực & 2FA</option>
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
            placeholder="Người thực hiện (tên / email)..."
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
            placeholder="Đối tượng (tên SP, shop)..."
            aria-label="Lọc theo tên đối tượng"
            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] outline-none focus:border-[#0A68FF]"
          />

          <div className="flex items-center gap-2">
            {scope === 'SYSTEM' && (
              <>
                <input
                  type="date"
                  value={fromDate}
                  aria-label="Từ ngày"
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setPage(1);
                  }}
                  title="Từ ngày"
                  className="flex-1 min-w-0 px-2 py-2 bg-white border border-slate-200 rounded-xl text-[11px] outline-none focus:border-[#0A68FF]"
                />
                <input
                  type="date"
                  value={toDate}
                  aria-label="Đến ngày"
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setPage(1);
                  }}
                  title="Đến ngày"
                  className="flex-1 min-w-0 px-2 py-2 bg-white border border-slate-200 rounded-xl text-[11px] outline-none focus:border-[#0A68FF]"
                />
              </>
            )}
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold cursor-pointer shrink-0"
            >
              Đặt lại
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
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan="6" className="py-12 text-center text-slate-400">
                    <div className="inline-block w-6 h-6 border-2 border-[#0A68FF] border-t-transparent rounded-full animate-spin mb-2" />
                    <div>Đang tải dữ liệu kiểm toán...</div>
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan="6" className="py-12 text-center space-y-2">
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
                  <td colSpan="6" className="py-12 text-center text-slate-400">
                    Không tìm thấy bản ghi kiểm toán nào phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                displayedLogs.map((log) => {
                  const date = new Date(log.created_at);
                  const formattedTime = date.toLocaleTimeString('vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  });
                  const formattedDate = date.toLocaleDateString('vi-VN', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                  });

                  return (
                    <tr key={log.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                        <div className="font-semibold text-slate-700">{formattedTime}</div>
                        <div className="text-[10px] text-slate-400">{formattedDate}</div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{log.actor_name}</div>
                        <div className="text-[11px] text-slate-400">{log.actor_email}</div>
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-600">
                          {log.actor_role}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {getActionBadge(log.action, log.status)}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">{log.target_name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {log.target_type} • {log.target_id?.slice(0, 8)}...
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                        {log.ip_address}
                      </td>

                      <td className="py-3.5 px-4 max-w-xs text-slate-600">
                        <p className="line-clamp-2 m-0 text-[11px]">{log.details}</p>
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
              disabled={logs.length < 15}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-600 disabled:opacity-40 cursor-pointer hover:bg-slate-50"
            >
              Trang sau
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
