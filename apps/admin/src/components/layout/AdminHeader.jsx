import PropTypes from 'prop-types';
import { useLocation, useNavigate } from 'react-router-dom';
import { Menu, ShieldCheck } from 'lucide-react';
import { NotificationBell } from '@taca/ui-components';
import { useNotifications } from '../../../../../shared/utils/useNotifications';
import { resolveNotificationTarget } from '../../../../../shared/utils/notification-helpers';
import { getAdminRoleLabel } from '../../services/admin-auth.api';

export default function AdminHeader({
  title = 'Thẩm định KYC',
  subtitle = 'Xác minh người bán, hồ sơ pháp lý và kiểm soát rủi ro gian hàng.',
  user = null,
  onToggleSidebar,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const basePath = location.pathname.startsWith('/admin') ? '/admin' : '';
  const notificationProps = useNotifications(Boolean(user), user?.id ?? user?.email ?? null);
  const displayName = user?.full_name || user?.email || 'Quản trị viên';
  const primaryRoleCode =
    Array.isArray(user?.roles) && user.roles.length > 0 ? user.roles[0] : '';
  const primaryRole = getAdminRoleLabel(primaryRoleCode);

  return (
    <header className="h-[68px] bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between shrink-0 gap-3">
      <div className="flex items-center gap-3 min-w-0">
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="lg:hidden p-2 rounded-xl text-slate-700 hover:bg-slate-100 border border-slate-200 cursor-pointer flex items-center justify-center shrink-0"
            aria-label="Mở thanh điều hướng"
          >
            <Menu className="w-5 h-5 text-slate-700" aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0">
          <h1 className="text-[17px] sm:text-[19px] font-extrabold text-slate-900 tracking-tight truncate m-0">
            {title}
          </h1>
          <p className="text-[11px] sm:text-[12px] text-slate-500 font-medium line-clamp-1 m-0">
            {subtitle}
          </p>
        </div>
      </div>

      {user && (
        <div className="flex items-center gap-2 shrink-0">
          <NotificationBell
            {...notificationProps}
            onSelectNotification={(item) => {
              const target = resolveNotificationTarget(item, { portal: 'admin', basePath });
              if (typeof target === 'string') navigate(target);
            }}
          />
          <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[12px] font-semibold text-slate-700 shrink-0">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
            <span className="truncate max-w-[160px]">{displayName}</span>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700">
              {primaryRole}
            </span>
          </div>
        </div>
      )}
    </header>
  );
}

AdminHeader.propTypes = {
  title: PropTypes.string,
  subtitle: PropTypes.string,
  user: PropTypes.object,
  onToggleSidebar: PropTypes.func,
};
