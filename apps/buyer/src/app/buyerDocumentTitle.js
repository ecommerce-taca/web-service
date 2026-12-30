const DEFAULT_TITLE = 'Taca Ecommerce — Mua sắm trực tuyến';

const EXACT_ROUTE_TITLES = [
  ['/', DEFAULT_TITLE],
  ['/search', 'Tìm kiếm sản phẩm — Taca Ecommerce'],
  ['/cart', 'Giỏ hàng — Taca Ecommerce'],
  ['/checkout', 'Thanh toán — Taca Ecommerce'],
  ['/payment/vnpay/return', 'Kết quả thanh toán — Taca Ecommerce'],
  ['/payment/result', 'Kết quả thanh toán — Taca Ecommerce'],
  ['/verify', 'Xác thực email — Taca Ecommerce'],
  ['/verify-email', 'Xác thực email — Taca Ecommerce'],
  ['/reset-password', 'Đặt lại mật khẩu — Taca Ecommerce'],
  ['/account', 'Tài khoản — Taca Ecommerce'],
  ['/account/profile', 'Hồ sơ & địa chỉ — Taca Ecommerce'],
  ['/account/overview', 'Hồ sơ & địa chỉ — Taca Ecommerce'],
  ['/account/orders', 'Đơn mua của tôi — Taca Ecommerce'],
  ['/account/reviews', 'Đánh giá của tôi — Taca Ecommerce'],
  ['/account/vouchers', 'Voucher của tôi — Taca Ecommerce'],
  ['/account/wishlist', 'Sản phẩm yêu thích — Taca Ecommerce'],
  ['/account/following', 'Cửa hàng đang theo dõi — Taca Ecommerce'],
  ['/account/seller-register', 'Đăng ký bán hàng — Taca Ecommerce'],
];

const PREFIX_ROUTE_TITLES = [
  ['/account/orders/', 'Chi tiết đơn hàng — Taca Ecommerce'],
  ['/product/', 'Chi tiết sản phẩm — Taca Ecommerce'],
  ['/products/', 'Chi tiết sản phẩm — Taca Ecommerce'],
  ['/category', 'Danh mục sản phẩm — Taca Ecommerce'],
  ['/shop/', 'Gian hàng — Taca Ecommerce'],
  ['/shops/', 'Gian hàng — Taca Ecommerce'],
];

export const resolveBuyerDocumentTitle = (pathname = '/') => {
  const raw = String(pathname || '/').trim() || '/';
  const clean = raw.length > 1 ? raw.replace(/\/+$/, '') : raw;

  // Không ghi đè document.title của Seller Portal hoặc Admin Portal khi chạy chung trong Shell
  if (clean.startsWith('/seller') || clean.startsWith('/admin')) {
    return null;
  }

  for (const [route, title] of EXACT_ROUTE_TITLES) {
    if (clean === route) return title;
  }
  for (const [prefix, title] of PREFIX_ROUTE_TITLES) {
    if (clean.startsWith(prefix)) return title;
  }
  return DEFAULT_TITLE;
};

export { DEFAULT_TITLE as BUYER_DEFAULT_TITLE };
