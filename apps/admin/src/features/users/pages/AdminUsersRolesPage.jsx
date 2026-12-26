import { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  AlertCircle,
  Shield,
  Loader2,
  Search,
  Copy,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from 'lucide-react';
import {
  getUserRoles,
  updateUserRole,
  updateUserStatus,
} from '../../../services/admin-kyc.api';
import { adminOperationsApi } from '../../../services/admin-operations.api';
import {
  getAdminRoleLabel,
  getAdminUser,
} from '../../../services/admin-auth.api';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { ConfirmDialog, useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const USER_STATUS_OPTIONS = [
  { value: 'ALL', label: 'Trạng thái: Tất cả' },
  { value: 'ACTIVE', label: 'Đang hoạt động' },
  { value: 'LOCKED', label: 'Tạm khóa' },
  { value: 'SUSPENDED', label: 'Đang đình chỉ' },
  { value: 'DELETED', label: 'Đã xóa' },
];

// BE AdminRoleAssignmentPolicy chỉ cho phép gán/thu hồi SELLER_STAFF (+ UUID shop_id) và 5 vai trò Admin
const MUTABLE_ROLE_OPTIONS = [
  'SELLER_STAFF',
  'SUPER_ADMIN',
  'RISK_MANAGER',
  'CATALOG_ADMIN',
  'FINANCE_OPS',
  'SUPPORT_VIEWER',
];

const READONLY_ROLE_OPTIONS = ['BUYER', 'SELLER'];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_BADGE = {
  ACTIVE: { label: 'Đang hoạt động', className: 'bg-emerald-100 text-emerald-800' },
  LOCKED: { label: 'Tạm khóa', className: 'bg-amber-100 text-amber-800' },
  SUSPENDED: { label: 'Đang đình chỉ', className: 'bg-rose-100 text-rose-800' },
  DELETED: { label: 'Đã xóa', className: 'bg-slate-200 text-slate-600' },
};

const normalizeUserRow = (row) => {
  const userId = row.id || row.user_id;
  const assignments = Array.isArray(row.assignments)
    ? row.assignments
    : Array.isArray(row.roles)
    ? row.roles.map((r) => (typeof r === 'string' ? { role: r, scope_type: null, shop_id: null } : r))
    : [];
  return {
    user_id: userId,
    email: row.email || '',
    full_name: row.full_name || '',
    phone: row.phone || '',
    email_verified: Boolean(row.email_verified),
    status: row.status || null,
    created_at: row.created_at || null,
    assignments,
    assignments_loaded: Array.isArray(row.assignments),
  };
};

export default function AdminUsersRolesPage() {
  const currentAdmin = getAdminUser();
  const canMutateRolesAndStatus = Boolean(currentAdmin?.roles?.includes('SUPER_ADMIN'));

  const [users, setUsers] = useState([]);
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 1 });
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [listLoading, setListLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [roleEditorUser, setRoleEditorUser] = useState(null);
  const [staffShopId, setStaffShopId] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [modalError, setModalError] = useState('');
  const abortRef = useRef(null);
  const { toast } = useToast();

  // Debounce search input (350ms) and reset pagination to page 1
  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = setTimeout(() => {
      if (UUID_REGEX.test(trimmed)) return; // UUID handled via direct lookup submit
      setDebouncedQuery((prev) => {
        if (prev !== trimmed) setPage(1);
        return trimmed;
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const [reloadTick, setReloadTick] = useState(0);

  const loadUsers = useCallback(() => {
    setListLoading(true);
    setErrorMessage('');
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    adminOperationsApi.getAdminUsers(
        {
          page,
          size: 20,
          status: statusFilter,
          q: debouncedQuery,
        },
        { signal: controller.signal }
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        const rows = Array.isArray(res?.data) ? res.data.map(normalizeUserRow) : [];
        setUsers(rows);
        if (res?.meta) {
          setMeta(res.meta);
        } else {
          setMeta({ page, size: 20, total: rows.length, total_pages: 1 });
        }
        setErrorMessage('');
      })
      .catch((err) => {
        if (!isCancellation(err) && !controller.signal.aborted) {
          setUsers([]);
          setErrorMessage(getSafeErrorMessage(err, 'Không thể tải danh sách người dùng.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setListLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [page, statusFilter, debouncedQuery, reloadTick]);

  useEffect(() => {
    if (!roleEditorUser) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !loading) {
        setRoleEditorUser(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [roleEditorUser, loading]);

  const [mfaModalConfig, setMfaModalConfig] = useState({
    isOpen: false,
    title: '',
    description: '',
    onConfirm: null,
  });
  const [statusConfirmTarget, setStatusConfirmTarget] = useState(null);

  const showToast = (msg) => {
    toast.success(msg);
  };

  const handleCopyId = async (id) => {
    try {
      await navigator.clipboard.writeText(id);
      showToast('Đã sao chép User ID.');
    } catch {
      setErrorMessage('Không thể sao chép User ID vào clipboard.');
    }
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setStatusFilter('ALL');
    setPage(1);
    setErrorMessage('');
  };

  const hasActiveFilters = Boolean(searchInput.trim()) || statusFilter !== 'ALL';

  const handleOpenRoleEditor = async (user) => {
    setStaffShopId('');
    setModalError('');
    setRoleEditorUser(user);
    if (!user.assignments_loaded) {
      setLookupLoading(true);
      try {
        const res = await getUserRoles(user.user_id);
        const payload = res?.data || res || {};
        const assignments = Array.isArray(payload.assignments) ? payload.assignments : [];
        const updated = { ...user, assignments, assignments_loaded: true };
        setUsers((prev) => prev.map((u) => (u.user_id === user.user_id ? updated : u)));
        setRoleEditorUser(updated);
      } catch (err) {
        if (!isCancellation(err)) {
          setModalError(getSafeErrorMessage(err, 'Không thể tải chi tiết phân quyền.'));
        }
      } finally {
        setLookupLoading(false);
      }
    }
  };

  const handleUpdateStatus = (user, newStatus) => {
    if (!canMutateRolesAndStatus) {
      setErrorMessage('Chỉ Siêu quản trị (SUPER_ADMIN) mới có quyền đình chỉ hoặc khôi phục tài khoản.');
      return;
    }
    if (currentAdmin?.id && user.user_id === currentAdmin.id) {
      setErrorMessage('Bạn không thể tự thay đổi trạng thái tài khoản quản trị của chính mình.');
      return;
    }
    setStatusConfirmTarget({ user, newStatus });
  };

  const handleConfirmUpdateStatus = () => {
    if (!statusConfirmTarget) return;
    const { user, newStatus } = statusConfirmTarget;
    setStatusConfirmTarget(null);
    const isSuspending = newStatus === 'SUSPENDED';

    setMfaModalConfig({
      isOpen: true,
      skipAlreadyVerified: true,
      title: isSuspending
        ? `Xác thực đình chỉ tài khoản ${user.user_id.slice(0, 8)}...`
        : `Xác thực khôi phục tài khoản ${user.user_id.slice(0, 8)}...`,
      description: `Thao tác ${isSuspending ? 'đình chỉ' : 'khôi phục'} tài khoản người dùng yêu cầu nhập mã xác thực 2FA.`,
      onConfirm: async (stepUpToken) => {
        const reason = isSuspending
          ? 'Đình chỉ tài khoản theo chính sách nền tảng'
          : 'Khôi phục tài khoản người dùng hợp lệ';
        setLoading(true);
        try {
          await updateUserStatus(user.user_id, { status: newStatus, reason }, stepUpToken);
          setUsers((prev) =>
            prev.map((u) => (u.user_id === user.user_id ? { ...u, status: newStatus } : u))
          );
          showToast(
            `Đã cập nhật trạng thái tài khoản thành ${newStatus === 'ACTIVE' ? 'Đang hoạt động' : 'Đang bị đình chỉ'}`
          );
        } catch (err) {
          if (!isCancellation(err)) {
            setErrorMessage(getSafeErrorMessage(err, 'Cập nhật trạng thái thất bại'));
          }
        } finally {
          setLoading(false);
        }
      },
    });
  };

  const handleToggleRole = (user, roleToToggle, targetShopId = null) => {
    setModalError('');
    if (!canMutateRolesAndStatus) {
      setModalError('Chỉ Siêu quản trị (SUPER_ADMIN) mới có quyền cấp hoặc thu hồi vai trò.');
      return;
    }
    if (currentAdmin?.id && user.user_id === currentAdmin.id) {
      setModalError('Bạn không thể tự cấp hoặc thu hồi vai trò của chính mình.');
      return;
    }
    if (!MUTABLE_ROLE_OPTIONS.includes(roleToToggle)) {
      setModalError('Vai trò Người mua / Chủ gian hàng được quản lý tự động qua đăng ký và thẩm định KYC.');
      return;
    }

    const normalizedTargetShop = targetShopId ? String(targetShopId).trim() : null;
    let resolvedShopId = null;
    let existingAssignment = null;

    if (roleToToggle === 'SELLER_STAFF') {
      resolvedShopId = (normalizedTargetShop || staffShopId).trim();
      if (!UUID_REGEX.test(resolvedShopId)) {
        setModalError('Vai trò Nhân viên gian hàng yêu cầu mã gian hàng (Shop ID) đúng định dạng UUID hợp lệ.');
        return;
      }
      existingAssignment = user.assignments.find(
        (a) => a.role === 'SELLER_STAFF' && a.shop_id === resolvedShopId
      );
    } else {
      existingAssignment = user.assignments.find((a) => a.role === roleToToggle);
    }

    const action = existingAssignment ? 'REVOKE' : 'GRANT';
    const roleLabel = getAdminRoleLabel(roleToToggle);

    setMfaModalConfig({
      isOpen: true,
      skipAlreadyVerified: true,
      title: `Xác thực ${action === 'GRANT' ? 'cấp' : 'thu hồi'} vai trò ${roleLabel}`,
      description: 'Thao tác thay đổi vai trò của người dùng yêu cầu nhập mã xác thực 2FA.',
      onConfirm: async (stepUpToken) => {
        setLoading(true);
        setModalError('');
        try {
          await updateUserRole(
            user.user_id,
            {
              action,
              role: roleToToggle,
              shop_id: resolvedShopId,
              reason: `${action === 'GRANT' ? 'Cấp mới' : 'Thu hồi'} vai trò ${roleToToggle} từ cổng quản trị`,
            },
            stepUpToken
          );
          const applyRoleUpdate = (u) => {
            if (u.user_id !== user.user_id) return u;
            const nextAssignments = existingAssignment
              ? u.assignments.filter((a) =>
                  roleToToggle === 'SELLER_STAFF'
                    ? !(a.role === 'SELLER_STAFF' && a.shop_id === resolvedShopId)
                    : a.role !== roleToToggle
                )
              : [
                  ...u.assignments,
                  {
                    role: roleToToggle,
                    scope_type: resolvedShopId ? 'SHOP' : 'SYSTEM',
                    shop_id: resolvedShopId,
                  },
                ];
            return { ...u, assignments: nextAssignments };
          };
          setUsers((prev) => prev.map(applyRoleUpdate));
          setRoleEditorUser((prev) => (prev ? applyRoleUpdate(prev) : null));
          if (roleToToggle === 'SELLER_STAFF' && action === 'GRANT') {
            setStaffShopId('');
          }
          showToast(`Đã ${action === 'GRANT' ? 'cấp' : 'thu hồi'} vai trò ${roleLabel}`);
        } catch (err) {
          if (!isCancellation(err)) {
            const msg = getSafeErrorMessage(err, 'Cập nhật vai trò thất bại');
            setModalError(msg);
            setErrorMessage(msg);
          }
        } finally {
          setLoading(false);
        }
      },
    });
  };

  const handleSearchSubmit = async (e) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    if (!UUID_REGEX.test(trimmed)) {
      setPage(1);
      setDebouncedQuery(trimmed);
      return;
    }

    // Direct UUID lookup via GET /admin/users/{userId}/roles
    setLookupLoading(true);
    setErrorMessage('');
    try {
      const res = await getUserRoles(trimmed);
      const payload = res?.data || res || {};
      const assignments = Array.isArray(payload.assignments) ? payload.assignments : [];
      const fetchedUser = normalizeUserRow({
        user_id: payload.user_id || trimmed,
        assignments,
        status: null,
      });
      setUsers((prev) => {
        const exists = prev.some((u) => u.user_id === fetchedUser.user_id);
        return exists
          ? prev.map((u) => (u.user_id === fetchedUser.user_id ? { ...u, ...fetchedUser } : u))
          : [fetchedUser, ...prev];
      });
      showToast('Đã tải thông tin phân quyền của người dùng theo UUID.');
    } catch (err) {
      if (!isCancellation(err)) {
        setErrorMessage(
          getSafeErrorMessage(err, 'Không tìm thấy người dùng hoặc lỗi khi tra cứu phân quyền.')
        );
      }
    } finally {
      setLookupLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Quản lý tài khoản & phân quyền vận hành"
        description={
          canMutateRolesAndStatus
            ? 'Tự động tải danh sách người dùng từ hệ thống. Tìm theo tên, email, SĐT hoặc nhập chính xác UUID để tra cứu phân quyền trực tiếp (thao tác thay đổi yêu cầu xác thực 2FA).'
            : 'Bạn đang xem ở chế độ chỉ đọc. Các thao tác thay đổi vai trò và trạng thái chỉ dành cho Siêu quản trị.'
        }
      />

      {errorMessage && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-[12px] font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button type="button" onClick={loadUsers} className="text-xs font-bold underline cursor-pointer">
              Thử lại
            </button>
            <button type="button" onClick={() => setErrorMessage('')} className="text-xs underline cursor-pointer">
              Đóng
            </button>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <form
        onSubmit={handleSearchSubmit}
        className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3"
      >
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo tên, email, số điện thoại hoặc dán UUID chính xác..."
            aria-label="Tìm kiếm người dùng"
            className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[12px] focus:outline-none focus:border-[#0A68FF] focus:bg-white"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Xóa nội dung tìm kiếm"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        <select
          value={statusFilter}
          aria-label="Lọc theo trạng thái tài khoản"
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 focus:outline-none"
        >
          {USER_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="submit"
            disabled={lookupLoading}
            className="px-4 py-2 bg-[#0A68FF] hover:bg-[#0855D2] text-white rounded-xl text-[12px] font-bold transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            {lookupLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>Tìm</span>
          </button>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Đặt lại
            </button>
          )}
          <button
            type="button"
            onClick={loadUsers}
            disabled={listLoading}
            aria-label="Làm mới danh sách"
            className="p-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${listLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </form>

      {/* Main Users Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-3 px-4">Người dùng</th>
                <th className="py-3 px-4">User ID</th>
                <th className="py-3 px-4">Vai trò</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Ngày tạo</th>
                <th className="py-3 px-4 text-right">Thao tác (2FA)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {listLoading ? (
                <tr>
                  <td colSpan="6" className="py-10 text-center text-slate-500 text-[12px]">
                    <div className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#0A68FF]" aria-hidden="true" />
                      <span>Đang tải danh sách người dùng...</span>
                    </div>
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-10 text-center text-slate-400 text-[12px]">
                    {hasActiveFilters
                      ? 'Không có người dùng nào phù hợp bộ lọc hiện tại.'
                      : 'Chưa có dữ liệu người dùng.'}
                  </td>
                </tr>
              ) : (
                users.map((user) => {
                  const statusInfo = STATUS_BADGE[user.status];
                  return (
                    <tr key={user.user_id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{user.full_name || '—'}</div>
                        <div className="text-[11px] text-slate-500">{user.email || '—'}</div>
                        {user.phone && <div className="text-[11px] text-slate-400">{user.phone}</div>}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-600">
                          <span title={user.user_id}>{user.user_id.slice(0, 8)}…</span>
                          <button
                            type="button"
                            onClick={() => handleCopyId(user.user_id)}
                            aria-label="Sao chép User ID"
                            className="p-1 text-slate-400 hover:text-[#0A68FF] rounded cursor-pointer"
                          >
                            <Copy className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1.5">
                          {user.assignments.length === 0 ? (
                            <span className="text-[12px] text-slate-400">Chưa có vai trò</span>
                          ) : (
                            user.assignments.map((a, idx) => (
                              <span
                                key={`${a.role}-${a.shop_id || idx}`}
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  a.role.includes('ADMIN') ||
                                  a.role === 'RISK_MANAGER' ||
                                  a.role === 'FINANCE_OPS'
                                    ? 'bg-blue-100 text-blue-800'
                                    : a.role === 'SELLER' || a.role === 'SELLER_STAFF'
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {getAdminRoleLabel(a.role)}
                                {a.shop_id ? ` · ${a.shop_id.slice(0, 8)}…` : ''}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {statusInfo ? (
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusInfo.className}`}>
                            {statusInfo.label}
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                            Chưa xác định
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-[12px] text-slate-500">
                        {user.created_at ? new Date(user.created_at).toLocaleDateString('vi-VN') : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                        {!canMutateRolesAndStatus ? (
                          <span className="text-[11px] font-semibold text-slate-400">Chỉ xem</span>
                        ) : currentAdmin?.id && user.user_id === currentAdmin.id ? (
                          <span className="text-[11px] font-semibold text-slate-400">
                            Tài khoản hiện tại
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => handleOpenRoleEditor(user)}
                              className="px-2.5 py-1 text-[11px] font-bold rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer inline-flex items-center gap-1"
                            >
                              <Shield className="w-3 h-3 text-slate-600" aria-hidden="true" />
                              <span>Phân quyền</span>
                            </button>
                            {user.status !== 'SUSPENDED' && (
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() => handleUpdateStatus(user, 'SUSPENDED')}
                                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors cursor-pointer"
                              >
                                Đình chỉ
                              </button>
                            )}
                            {user.status !== 'ACTIVE' && (
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() => handleUpdateStatus(user, 'ACTIVE')}
                                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition-colors cursor-pointer"
                              >
                                Khôi phục
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
          <span>
            Tổng: <strong>{(meta.total || 0).toLocaleString('vi-VN')}</strong> người dùng
            <span className="ml-2 text-[11px] text-slate-400">
              (Lọc theo vai trò toàn hệ thống &amp; sắp xếp chờ Backend bổ sung query params.)
            </span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || listLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
              aria-label="Trang trước"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span>
              Trang {meta.page || page} / {meta.total_pages || 1}
            </span>
            <button
              type="button"
              disabled={page >= (meta.total_pages || 1) || listLoading}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
              aria-label="Trang sau"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {roleEditorUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Phân quyền tài khoản"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-[15px] font-extrabold text-slate-900">
                  Phân quyền người dùng
                </h3>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                  {roleEditorUser.email || roleEditorUser.user_id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRoleEditorUser(null)}
                aria-label="Đóng hộp thoại phân quyền"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[65vh] overflow-y-auto">
              {lookupLoading && (
                <div className="flex items-center gap-2 text-[12px] text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0A68FF]" aria-hidden="true" />
                  <span>Đang tải chi tiết phân quyền từ hệ thống...</span>
                </div>
              )}
              {modalError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[12px] font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" aria-hidden="true" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                <div className="text-[11px] font-bold text-slate-500">
                  Vai trò mặc định (tự động cấp qua đăng ký / KYC):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {READONLY_ROLE_OPTIONS.map((role) => {
                    const hasRole = roleEditorUser.assignments.some((a) => a.role === role);
                    return (
                      <span
                        key={role}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          hasRole ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200/70 text-slate-500'
                        }`}
                      >
                        {getAdminRoleLabel(role)} {hasRole ? '· Đang có' : '· Chưa có'}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="staff-shop-id" className="block text-[11px] font-bold text-slate-600 mb-1">
                  Mã gian hàng (Shop ID — UUID bắt buộc khi cấp Nhân viên gian hàng)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="staff-shop-id"
                    type="text"
                    value={staffShopId}
                    onChange={(e) => {
                      setStaffShopId(e.target.value);
                      if (modalError) setModalError('');
                    }}
                    placeholder="Nhập UUID gian hàng..."
                    className="flex-1 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-mono focus:outline-none focus:border-[#0A68FF] focus:bg-white"
                  />
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleToggleRole(roleEditorUser, 'SELLER_STAFF', staffShopId)}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-[#0A68FF] border border-blue-200 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    Cấp NV Shop
                  </button>
                </div>
                {roleEditorUser.assignments.filter((a) => a.role === 'SELLER_STAFF').length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {roleEditorUser.assignments
                      .filter((a) => a.role === 'SELLER_STAFF')
                      .map((a) => (
                        <div
                          key={`staff-${a.shop_id}`}
                          className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-indigo-50/70 border border-indigo-200 text-[11px]"
                        >
                          <span className="font-mono text-indigo-900 truncate mr-2">
                            Nhân viên shop · {a.shop_id}
                          </span>
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => handleToggleRole(roleEditorUser, 'SELLER_STAFF', a.shop_id)}
                            className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold shrink-0 cursor-pointer"
                          >
                            Thu hồi
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>
              <div className="space-y-2">
                {MUTABLE_ROLE_OPTIONS.filter((r) => r !== 'SELLER_STAFF').map((role) => {
                  const assigned = roleEditorUser.assignments.some((a) => a.role === role);
                  return (
                    <div
                      key={role}
                      className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"
                    >
                      <span className="text-[12px] font-semibold text-slate-800">
                        {getAdminRoleLabel(role)}
                      </span>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleToggleRole(roleEditorUser, role)}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                          assigned
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                            : 'bg-blue-50 hover:bg-blue-100 text-[#0A68FF] border border-blue-200'
                        }`}
                      >
                        {assigned ? 'Thu hồi' : 'Cấp quyền'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(statusConfirmTarget)}
        onClose={() => setStatusConfirmTarget(null)}
        onConfirm={handleConfirmUpdateStatus}
        title={
          statusConfirmTarget?.newStatus === 'SUSPENDED'
            ? 'Xác nhận đình chỉ tài khoản'
            : 'Xác nhận khôi phục tài khoản'
        }
        description={
          statusConfirmTarget?.newStatus === 'SUSPENDED'
            ? `Bạn chuẩn bị đình chỉ tài khoản ${statusConfirmTarget?.user?.user_id?.slice(0, 8) || ''}... Người dùng này sẽ bị thu hồi quyền truy cập cho tới khi được mở lại.`
            : `Bạn chuẩn bị khôi phục trạng thái hoạt động cho tài khoản ${statusConfirmTarget?.user?.user_id?.slice(0, 8) || ''}...`
        }
        confirmText={statusConfirmTarget?.newStatus === 'SUSPENDED' ? 'Tiếp tục xác thực 2FA' : 'Khôi phục'}
        tone={statusConfirmTarget?.newStatus === 'SUSPENDED' ? 'danger' : 'info'}
      />

      <StepUpMfaModal
        isOpen={mfaModalConfig.isOpen}
        challengeId={mfaModalConfig.challengeId || ''}
        skipAlreadyVerified={Boolean(mfaModalConfig.skipAlreadyVerified)}
        title={mfaModalConfig.title}
        description={mfaModalConfig.description}
        onClose={() => setMfaModalConfig((prev) => ({ ...prev, isOpen: false, challengeId: '' }))}
        onSuccess={async (stepUpToken) => {
          if (mfaModalConfig.onConfirm) {
            await mfaModalConfig.onConfirm(stepUpToken);
          }
        }}
      />
    </div>
  );
}
