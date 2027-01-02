import { Link, useLocation } from 'react-router-dom';
import PropTypes from 'prop-types';
import {
  LayoutDashboard,
  Layers,
  Store,
  Package,
  Boxes,
  ShoppingBag,
  Truck,
  Star,
  Receipt,
  WalletCards,
  BarChart3,
  Ticket,
  Users,
  ScrollText,
  Database,
  Sparkles,
  Bell,
  X,
  KeyRound,
  LogOut,
  ShieldCheck,
  Activity,
} from 'lucide-react';
import { BrandLogo } from '@taca/ui-components';

import {
  canAccessAdminPath,
  getAdminRoleLabel,
} from '../../services/admin-auth.api';

export default function AdminSidebar({ user, onSignOut, onOpen2FA, onClose }) {
  const location = useLocation();

  const isShell = location.pathname.startsWith('/admin');
  const basePath = isShell ? '/admin' : '';

  const kycPath = `${basePath}/shops/kyc`;
  const shopsPath = `${basePath}/shops`;
  const shopEntryPath = !user || canAccessAdminPath(user, kycPath) ? kycPath : shopsPath;

  const navGroups = [
    {
      title: 'Tổng quan',
      items: [
        { label: 'Bảng điều khiển', path: `${basePath}/dashboard`, icon: LayoutDashboard },
      ],
    },
    {
      title: 'Gian hàng & Hàng hóa',
      items: [
        {
          label: 'Gian hàng & KYC',
          path: shopEntryPath,
          matchPaths: [kycPath, shopsPath],
          icon: Store,
        },
        { label: 'Danh mục & VAT', path: `${basePath}/categories`, icon: Layers },
        { label: 'Kiểm duyệt sản phẩm', path: `${basePath}/products`, icon: Package },
        { label: 'Đối soát tồn kho', path: `${basePath}/inventory`, icon: Boxes },
        { label: 'Mô hình dự báo', path: `${basePath}/forecast-models`, icon: Activity },
      ],
    },
    {
      title: 'Giao dịch & Tài chính sàn',
      items: [
        { label: 'Tra cứu đơn hàng', path: `${basePath}/orders`, icon: ShoppingBag },
        { label: 'Tra cứu vận đơn', path: `${basePath}/shipments`, icon: Truck },
        { label: 'Giám sát đánh giá', path: `${basePath}/reviews`, icon: Star },
        { label: 'Voucher sàn', path: `${basePath}/vouchers`, icon: Ticket },
        { label: 'Dashboard Tài chính', path: `${basePath}/finance/dashboard`, icon: BarChart3 },
        { label: 'Phí sàn & Thuế', path: `${basePath}/fees`, icon: Receipt },
        { label: 'Tài chính & Quyết toán', path: `${basePath}/finance`, icon: WalletCards },
      ],
    },
    {
      title: 'Hệ thống & Phân quyền',
      items: [
        { label: 'Người dùng & Quyền', path: `${basePath}/users/roles`, icon: Users },
        { label: 'Đồng bộ tìm kiếm', path: `${basePath}/search-index`, icon: Database },
        { label: 'Gợi ý sản phẩm', path: `${basePath}/recommendations`, icon: Sparkles },
        { label: 'Lịch sử thông báo', path: `${basePath}/notifications`, icon: Bell },
        { label: 'Nhật ký kiểm toán', path: `${basePath}/audit-logs`, icon: ScrollText },
      ],
    },
  ];

  const isItemActive = (item) => {
    const candidates = Array.isArray(item.matchPaths) ? item.matchPaths : [item.path];
    if (candidates.some((candidate) => location.pathname === candidate)) return true;
    if (
      item.path === `${basePath}/dashboard` &&
      (location.pathname === '/admin' || location.pathname === '/admin/' || location.pathname === '/')
    ) {
      return true;
    }
    return false;
  };

  const displayName = user?.full_name || user?.email || 'Quản trị viên';
  const primaryRoleCode =
    Array.isArray(user?.roles) && user.roles.length > 0 ? user.roles[0] : '';
  const primaryRole = getAdminRoleLabel(primaryRoleCode);
  const is2faOn = Boolean(user?.two_factor_enabled);

  const visibleNavGroups = navGroups
    .map((group) => ({
      ...group,
      items: user
        ? group.items.filter((item) => {
            const candidates = Array.isArray(item.matchPaths) ? item.matchPaths : [item.path];
            return candidates.some((candidate) => canAccessAdminPath(user, candidate));
          })
        : group.items,
    }))
    .filter((group) => group.items.length > 0);

  return (
    <aside className="w-[250px] bg-[#0F172A] text-slate-300 flex flex-col shrink-0 h-full min-h-full select-none overflow-hidden no-scrollbar">
      {/* Brand Header */}
      <div className="px-5 py-5 border-b border-slate-800/80 flex items-center justify-between">
        <Link to={`${basePath}/dashboard`} className="flex items-center gap-2 no-underline">
          <span className="bg-white rounded-md px-2 py-1 inline-flex items-center shrink-0">
            <BrandLogo className="h-[18px] w-auto" alt="Taca" />
          </span>
          <span className="text-[10px] font-extrabold tracking-wider uppercase px-2 py-0.5 rounded bg-blue-950 text-[#38BDF8] border border-blue-800/50">
            ADMIN
          </span>
        </Link>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="lg:hidden text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Đóng thanh điều hướng"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Nav Links */}
      <nav
        aria-label="Điều hướng Admin"
        className="flex-1 px-3 py-3 space-y-4 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
      >
        {visibleNavGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-2.5 pb-1 text-[10px] font-bold tracking-wider uppercase text-slate-500">
              {group.title}
            </div>
            {group.items.map((item) => {
              const active = isItemActive(item);
              const IconComponent = item.icon;

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => onClose && onClose()}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13px] font-semibold transition-all duration-150 no-underline ${
                    active
                      ? 'bg-[#0A68FF] text-white shadow-md shadow-blue-500/20'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                  }`}
                >
                  <IconComponent
                    className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Admin User Footer */}
      <div className="p-4 border-t border-slate-800/80 bg-slate-900/60 space-y-2.5">
        {onOpen2FA && (
          <button
            type="button"
            onClick={onOpen2FA}
            className="w-full py-1.5 px-2.5 bg-blue-950/60 hover:bg-blue-900/60 border border-blue-800/40 rounded-xl text-[11px] font-bold text-[#38BDF8] flex items-center justify-between transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cài đặt 2FA</span>
            </span>
            <span className="text-[10px] bg-blue-500/20 px-1.5 py-0.5 rounded text-blue-300">
              {is2faOn ? 'Đã bật' : 'Chưa bật'}
            </span>
          </button>
        )}

        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-full bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-blue-300 font-bold text-[12px] shrink-0">
              {displayName[0]?.toUpperCase() || 'A'}
            </div>
            <div className="overflow-hidden">
              <div className="text-[12px] font-bold text-slate-200 truncate">{displayName}</div>
              <div className="text-[10px] text-slate-400 flex items-center gap-1 font-medium">
                <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
                <span className="truncate">{primaryRole}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            title="Đăng xuất"
            aria-label="Đăng xuất"
            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}

AdminSidebar.propTypes = {
  user: PropTypes.object,
  onSignOut: PropTypes.func.isRequired,
  onOpen2FA: PropTypes.func,
  onClose: PropTypes.func,
};
