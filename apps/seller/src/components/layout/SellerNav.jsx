import { Link, useLocation } from 'react-router-dom';
import PropTypes from 'prop-types';

export default function SellerNav({ kycStatus = 'APPROVED' }) {
  const location = useLocation();
  const isShell = location.pathname.startsWith('/seller');
  const basePath = isShell ? '/seller' : '';
  const isApproved = kycStatus === 'APPROVED';

  const navItems = [
    { label: 'Tổng quan', path: `${basePath}/`, exact: true },
    { label: 'Sản phẩm', path: `${basePath}/products` },
    { label: 'Kho hàng', path: `${basePath}/inventory` },
    { label: 'Dự báo kho', path: `${basePath}/inventory-forecast` },
    { label: 'Đơn hàng', path: `${basePath}/orders` },
    { label: 'Tin nhắn', path: `${basePath}/messages` },
    { label: 'Voucher', path: `${basePath}/vouchers` },
    { label: 'Tài chính', path: `${basePath}/finance` },
    { label: 'Cài đặt', path: `${basePath}/settings` },
    ...(!isApproved ? [{ label: 'Hồ sơ & KYC', path: `${basePath}/onboarding` }] : []),
  ];

  const isActive = (item) => {
    if (item.exact) {
      return (
        location.pathname === item.path ||
        location.pathname === `${item.path}/` ||
        (basePath && location.pathname === basePath)
      );
    }
    return location.pathname.startsWith(item.path);
  };

  return (
    <nav
      className="bg-white h-[48px] px-4 sm:px-6 lg:px-12 border-t border-slate-100 flex items-center overflow-x-auto no-scrollbar"
      aria-label="Điều hướng Kênh Người Bán"
    >
      <div className="flex items-center gap-1 h-full min-w-max">
        {navItems.map((item) => {
          const active = isActive(item);
          return (
            <Link
              key={item.label}
              to={item.path}
              aria-current={active ? 'page' : undefined}
              className={`relative h-full flex items-center px-3 sm:px-4 text-[13px] font-semibold whitespace-nowrap transition-colors no-underline ${
                active ? 'text-[#4F46E5]' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span>{item.label}</span>
              {active && (
                <span className="absolute bottom-0 left-2 right-2 h-[2.5px] bg-[#4F46E5] rounded-t-full" />
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

SellerNav.propTypes = {
  kycStatus: PropTypes.string,
};
