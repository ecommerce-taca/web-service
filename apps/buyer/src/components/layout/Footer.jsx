import { Link } from 'react-router-dom';

const FOOTER_LINKS = [
  { label: 'Khám phá sản phẩm', to: '/search' },
  { label: 'Đơn mua của tôi', to: '/account/orders' },
  { label: 'Voucher & ưu đãi', to: '/account/vouchers' },
  { label: 'Sản phẩm yêu thích', to: '/account/wishlist' },
  { label: 'Đăng ký bán hàng', to: '/account/seller-register' },
];

const Footer = () => {
  return (
    <footer className="mt-auto border-t border-taca-border bg-white">
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 md:px-8 lg:px-[80px] flex flex-col gap-4">
        <nav
          aria-label="Liên kết hỗ trợ và tài khoản"
          className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12px] font-medium text-taca-text-muted"
        >
          {FOOTER_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="text-taca-text-muted hover:text-taca-primary hover:underline no-underline transition-colors"
            >
              {item.label}
            </Link>
          ))}
          <a
            href="tel:19006688"
            className="text-taca-text-muted hover:text-taca-primary hover:underline no-underline transition-colors"
          >
            Hỗ trợ: 1900 6688
          </a>
        </nav>
        <p className="m-0 text-center text-[11px] font-medium leading-5 text-taca-text-muted">
          &copy; {new Date().getFullYear()} Taca Ecommerce. All rights reserved.
        </p>
      </div>
    </footer>
  );
};

export default Footer;
