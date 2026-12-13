import { useState, useMemo } from 'react';
import { Check, Search, X, AlertCircle } from 'lucide-react';
import {
  updateUserRole,
  updateUserStatus,
} from '../../../services/admin-kyc.api';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const INITIAL_USERS = [
  {
    id: '01912f31-7a1b-7c12-9c55-8b1c34a6d921',
    full_name: 'Nguyễn Minh Anh',
    email: 'minhanh@example.com',
    phone: '+84901234567',
    roles: ['BUYER', 'SELLER'],
    status: 'ACTIVE',
    created_at: '2026-08-30T09:00:00Z',
  },
  {
    id: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    full_name: 'Trần Hoàng',
    email: 'admin@taca.vn',
    phone: '+84909888999',
    roles: ['SUPER_ADMIN', 'RISK_MANAGER'],
    status: 'ACTIVE',
    created_at: '2026-08-01T08:00:00Z',
  },
  {
    id: '01912f31-7a1b-7c12-9c55-8b1c34a6d925',
    full_name: 'Lê Văn Cường',
    email: 'cuong.le@example.com',
    phone: '+84912345678',
    roles: ['BUYER'],
    status: 'SUSPENDED',
    created_at: '2026-09-12T11:20:00Z',
  },
];

const ROLE_OPTIONS = [
  'BUYER',
  'SELLER',
  'SELLER_STAFF',
  'SUPER_ADMIN',
  'RISK_MANAGER',
  'CATALOG_ADMIN',
  'FINANCE_OPS',
  'SUPPORT_VIEWER',
];

const ROLE_LABELS_VI = {
  BUYER: 'Người mua',
  SELLER: 'Chủ gian hàng',
  SELLER_STAFF: 'Nhân viên gian hàng',
  SUPER_ADMIN: 'Siêu quản trị',
  RISK_MANAGER: 'Quản trị rủi ro',
  CATALOG_ADMIN: 'Quản trị danh mục',
  FINANCE_OPS: 'Vận hành tài chính',
  SUPPORT_VIEWER: 'Hỗ trợ khách hàng',
};

export default function AdminUsersRolesPage() {
  const [users, setUsers] = useState(INITIAL_USERS);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [toastMessage, setToastMessage] = useState('');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [mfaModalConfig, setMfaModalConfig] = useState({
    isOpen: false,
    title: '',
    description: '',
    onConfirm: null,
  });

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3000);
  };

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && !u.roles.includes(roleFilter)) return false;
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (q) {
        const hay = `${u.full_name || ''} ${u.email || ''} ${u.phone || ''} ${u.id || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  const handleToggleStatus = (user) => {
    const newStatus = user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const isSuspending = newStatus === 'SUSPENDED';

    setMfaModalConfig({
      isOpen: true,
      title: isSuspending
        ? `Xác thực Đình chỉ Tài khoản ${user.full_name}`
        : `Xác thực Mở khóa Tài khoản ${user.full_name}`,
      description: `Thao tác ${isSuspending ? 'đình chỉ' : 'khôi phục'} tài khoản người dùng yêu cầu nhập mã xác thực 2FA.`,
      onConfirm: async (stepUpToken) => {
        const reason = isSuspending
          ? 'Khóa tài khoản theo chính sách nền tảng'
          : 'Mở khóa tài khoản người dùng';
        setLoading(true);
        try {
          await updateUserStatus(user.id, { status: newStatus, reason }, stepUpToken);
          setUsers((prev) =>
            prev.map((u) => (u.id === user.id ? { ...u, status: newStatus } : u))
          );
          showToast(`Đã cập nhật trạng thái user thành ${newStatus}`);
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

  const handleToggleRole = (user, roleToToggle) => {
    const hasRole = user.roles.includes(roleToToggle);
    const action = hasRole ? 'REVOKE' : 'GRANT';

    setMfaModalConfig({
      isOpen: true,
      title: `Xác thực ${action === 'GRANT' ? 'Cấp' : 'Thu hồi'} Role ${roleToToggle}`,
      description: 'Thao tác thay đổi vai trò của người dùng yêu cầu nhập mã xác thực 2FA.',
      onConfirm: async (stepUpToken) => {
        setLoading(true);
        try {
          await updateUserRole(
            user.id,
            {
              action,
              role: roleToToggle,
              reason: `${action === 'GRANT' ? 'Cấp' : 'Thu hồi'} quyền ${roleToToggle}`,
            },
            stepUpToken
          );
          setUsers((prev) =>
            prev.map((u) => {
              if (u.id !== user.id) return u;
              const updatedRoles = hasRole
                ? u.roles.filter((r) => r !== roleToToggle)
                : [...u.roles, roleToToggle];
              return { ...u, roles: updatedRoles };
            })
          );
          showToast(`Đã ${action === 'GRANT' ? 'cấp' : 'thu hồi'} role ${roleToToggle}`);
        } catch (err) {
          if (!isCancellation(err)) {
            setErrorMessage(getSafeErrorMessage(err, 'Cập nhật role thất bại'));
          }
        } finally {
          setLoading(false);
        }
      },
    });
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setRoleFilter('ALL');
    setStatusFilter('ALL');
  };

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Quản lý tài khoản & phân quyền vận hành"
        description="Tìm kiếm người dùng theo tên, email hoặc SĐT để xem quyền hiện có, cấp/thu hồi vai trò hoặc tạm khóa tài khoản vi phạm (có xác thực 2FA)."
      />

      {toastMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-[12px] font-bold flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-[12px] font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage('')}
            className="text-xs underline cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Main Users & Filters Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên, email hoặc SĐT..."
              aria-label="Tìm người dùng theo tên, email hoặc số điện thoại"
              className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[12px] focus:outline-none focus:border-[#0A68FF] focus:bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Xóa từ khóa"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={roleFilter}
            aria-label="Lọc theo vai trò"
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 focus:outline-none"
          >
            <option value="ALL">Vai trò: Tất cả</option>
            {ROLE_OPTIONS.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            aria-label="Lọc theo trạng thái tài khoản"
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 focus:outline-none"
          >
            <option value="ALL">Trạng thái: Tất cả</option>
            <option value="ACTIVE">Đang hoạt động (ACTIVE)</option>
            <option value="SUSPENDED">Đình chỉ (SUSPENDED)</option>
          </select>

          <button
            type="button"
            onClick={handleResetFilters}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold cursor-pointer"
          >
            Đặt lại bộ lọc
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-3 px-6">Người dùng</th>
                <th className="py-3 px-4">Liên hệ</th>
                <th className="py-3 px-4">Vai trò hiện tại</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-6 text-right">Thao tác (2FA)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan="5" className="py-10 text-center text-slate-400 text-[12px]">
                    Không có người dùng nào phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => (
                  <tr key={user.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-4 px-6">
                      <div className="font-bold text-slate-900">{user.full_name}</div>
                    </td>
                    <td className="py-4 px-4 text-slate-700">
                      <div>{user.email}</div>
                      <div className="text-[11px] text-slate-400">{user.phone}</div>
                    </td>
                    <td className="py-4 px-4">
                      <div className="flex flex-wrap gap-1">
                        {user.roles.map((r) => (
                          <span
                            key={r}
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              r.includes('ADMIN') || r === 'RISK_MANAGER' || r === 'FINANCE_OPS'
                                ? 'bg-blue-100 text-blue-800'
                                : r === 'SELLER' || r === 'SELLER_STAFF'
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {ROLE_LABELS_VI[r] || r}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      {user.status === 'ACTIVE' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                          Đang hoạt động
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">
                          Đang bị khóa
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-6 text-right space-x-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleToggleRole(user, 'SELLER_STAFF')}
                        className="px-2.5 py-1 text-[11px] font-bold rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        {user.roles.includes('SELLER_STAFF') ? '- Nhân viên' : '+ Nhân viên'}
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleToggleStatus(user)}
                        className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors cursor-pointer ${
                          user.status === 'ACTIVE'
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                            : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {user.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <StepUpMfaModal
        isOpen={mfaModalConfig.isOpen}
        title={mfaModalConfig.title}
        description={mfaModalConfig.description}
        onClose={() => setMfaModalConfig((prev) => ({ ...prev, isOpen: false }))}
        onSuccess={(stepUpToken) => {
          if (mfaModalConfig.onConfirm) {
            mfaModalConfig.onConfirm(stepUpToken);
          }
        }}
      />
    </div>
  );
}
