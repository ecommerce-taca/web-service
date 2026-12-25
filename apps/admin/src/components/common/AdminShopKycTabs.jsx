import { Link, useLocation } from 'react-router-dom';
import { ShieldCheck, Building2 } from 'lucide-react';
import { canAccessAdminPath, getAdminUser } from '../../services/admin-auth.api';

export default function AdminShopKycTabs() {
  const location = useLocation();
  const basePath = location.pathname.startsWith('/admin') ? '/admin' : '';
  const user = getAdminUser();

  const kycPath = `${basePath}/shops/kyc`;
  const shopsPath = `${basePath}/shops`;

  const tabs = [
    {
      id: 'kyc',
      label: 'Thẩm định KYC',
      path: kycPath,
      icon: ShieldCheck,
      active: location.pathname.includes('/shops/kyc'),
      allowed: !user || canAccessAdminPath(user, kycPath),
    },
    {
      id: 'shops',
      label: 'Danh sách gian hàng',
      path: shopsPath,
      icon: Building2,
      active: location.pathname.includes('/shops') && !location.pathname.includes('/shops/kyc'),
      allowed: !user || canAccessAdminPath(user, shopsPath),
    },
  ].filter((tab) => tab.allowed);

  if (tabs.length <= 1) return null;

  return (
    <div
      role="tablist"
      aria-label="Phân mục Gian hàng và Thẩm định KYC"
      className="inline-flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-2xs"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <Link
            key={tab.id}
            to={tab.path}
            role="tab"
            aria-selected={tab.active}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-bold transition-colors no-underline ${
              tab.active
                ? 'bg-[#0A68FF] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
