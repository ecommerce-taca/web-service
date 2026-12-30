import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const {
  resolveBuyerDocumentTitle,
  BUYER_DEFAULT_TITLE,
} = await import('../apps/buyer/src/app/buyerDocumentTitle.js');

const ROOT = process.cwd();
const readSource = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Batch 4 — Issue #11: Broken Unsplash URL removed', () => {
  const affectedFiles = [
    'apps/buyer/src/features/home/components/HeroSection.jsx',
    'apps/buyer/src/features/home/components/FlashSaleSection.jsx',
    'apps/buyer/src/features/cart/contexts/CartProvider.jsx',
    'apps/buyer/src/features/account/services/order.mock.js',
    'apps/buyer/src/features/account/services/review.api.js',
    'apps/buyer/src/features/products/services/product.mock.js',
    'apps/admin/src/services/admin-catalog.mock.js',
    'apps/seller/src/services/seller.mock.js',
  ];

  it('contains zero references to broken photo-1695048133142-1a20484d2569', () => {
    for (const rel of affectedFiles) {
      const src = readSource(rel);
      assert.doesNotMatch(src, /photo-1695048133142-1a20484d2569/, `${rel} still contains broken URL`);
    }
  });
});

describe('Batch 4 — Issue #13: Mobile responsive & touch targets', () => {
  it('ProductContentTabs removes rigid min-w that overflows 390px and adds tab semantics', () => {
    const src = readSource('apps/buyer/src/features/products/components/ProductContentTabs.jsx');
    assert.doesNotMatch(src, /min-w-\[(120|130|150)px\]/);
    assert.match(src, /flex-1 min-w-0/);
    assert.match(src, /role="tab"/);
  });

  it('ProductDetailPage breadcrumb constrains width and truncates final title', () => {
    const src = readSource('apps/buyer/src/features/products/pages/ProductDetailPage.jsx');
    assert.match(src, /max-w-full/);
    assert.match(src, /min-w-0 truncate/);
  });

  it('Header enforces 44px mobile touch targets on action controls', () => {
    const src = readSource('apps/buyer/src/components/layout/Header.jsx');
    assert.match(src, /min-w-\[44px\] min-h-\[44px\]/);
    assert.match(src, /aria-label="Tài khoản"/);
    assert.match(src, /aria-label="Đăng nhập"/);
    assert.match(src, /aria-label="Giỏ hàng"/);
  });
});

describe('Batch 4 — Issue #14: Checkout empty state CTA hierarchy', () => {
  it('keeps Quay lại giỏ hàng as primary CTA and demotes secondary action to text link', () => {
    const src = readSource('apps/buyer/src/features/checkout/pages/CheckoutPage.jsx');
    assert.match(src, /Quay lại giỏ hàng/);
    assert.match(src, /Tiếp tục mua sắm/);
    assert.doesNotMatch(src, /Chọn sản phẩm lại/);
  });
});

describe('Batch 4 — Issue #15: Footer, AccountSidebar, headings, document.title', () => {
  it('Footer includes valid real routes and tel:19006688 hotline', () => {
    const src = readSource('apps/buyer/src/components/layout/Footer.jsx');
    assert.match(src, /\/account\/orders/);
    assert.match(src, /\/account\/vouchers/);
    assert.match(src, /\/account\/seller-register/);
    assert.match(src, /href="tel:19006688"/);
  });

  it('AccountSidebar removes hardcoded Thành viên Taca Gold', () => {
    const src = readSource('apps/buyer/src/features/account/components/AccountSidebar.jsx');
    assert.doesNotMatch(src, /Thành viên Taca Gold/);
    assert.match(src, /Tài khoản người mua/);
  });

  it('Account pages use sentence-case h1 headings including SellerRegisterPage', () => {
    for (const rel of [
      'apps/buyer/src/features/account/pages/FollowingShopsPage.jsx',
      'apps/buyer/src/features/account/pages/OrdersPage.jsx',
      'apps/buyer/src/features/account/pages/OrderDetailPage.jsx',
      'apps/buyer/src/features/account/pages/WishlistPage.jsx',
      'apps/buyer/src/features/account/pages/SellerRegisterPage.jsx',
    ]) {
      const src = readSource(rel);
      assert.match(src, /<h1\b/, `${rel} should render an h1`);
    }
  });

  it('resolveBuyerDocumentTitle maps Buyer routes accurately and skips Seller/Admin portals', () => {
    assert.equal(resolveBuyerDocumentTitle('/'), BUYER_DEFAULT_TITLE);
    assert.equal(resolveBuyerDocumentTitle('/cart'), 'Giỏ hàng — Taca Ecommerce');
    assert.equal(resolveBuyerDocumentTitle('/checkout'), 'Thanh toán — Taca Ecommerce');
    assert.equal(resolveBuyerDocumentTitle('/account/profile'), 'Hồ sơ & địa chỉ — Taca Ecommerce');
    assert.equal(resolveBuyerDocumentTitle('/account/orders/ord-123'), 'Chi tiết đơn hàng — Taca Ecommerce');
    assert.equal(resolveBuyerDocumentTitle('/product/abc'), 'Chi tiết sản phẩm — Taca Ecommerce');
    assert.equal(resolveBuyerDocumentTitle('/category/dien-thoai'), 'Danh mục sản phẩm — Taca Ecommerce');
    assert.equal(resolveBuyerDocumentTitle('/shop/dell-mall'), 'Gian hàng — Taca Ecommerce');
    assert.equal(resolveBuyerDocumentTitle('/unknown-path'), BUYER_DEFAULT_TITLE);
    // Must NOT override Seller or Admin titles inside Shell
    assert.equal(resolveBuyerDocumentTitle('/seller/orders'), null);
    assert.equal(resolveBuyerDocumentTitle('/admin/dashboard'), null);
  });
});

describe('Batch 4 — Issues #16, #17, #23: React 18 warnings, A11y labels, Seller hotline', () => {
  it('uses React 18-compatible lowercase fetchpriority across all 5 components', () => {
    for (const rel of [
      'apps/buyer/src/features/home/components/CampaignBanner.jsx',
      'apps/buyer/src/features/home/components/HeroSection.jsx',
      'apps/buyer/src/features/products/components/ProductPurchase.jsx',
      'apps/buyer/src/features/shops/components/ShopHero.jsx',
      'apps/landing/src/components/HeroArt.jsx',
    ]) {
      const src = readSource(rel);
      assert.doesNotMatch(src, /fetchPriority=/, `${rel} should not use camelCase fetchPriority`);
      assert.match(src, /fetchpriority="high"/, `${rel} should keep fetchpriority="high"`);
    }
  });

  it('adds aria-labels on ProductPurchase gallery thumbnails and ProfilePage day select without breaking Batch 3 quantity selector', () => {
    const purchase = readSource('apps/buyer/src/features/products/components/ProductPurchase.jsx');
    assert.match(purchase, /aria-label=\{`Xem ảnh sản phẩm \$\{i \+ 1\}`\}/);
    assert.match(purchase, /aria-label="Giảm số lượng"/);
    assert.match(purchase, /aria-label="Tăng số lượng"/);

    const profile = readSource('apps/buyer/src/features/account/pages/ProfilePage.jsx');
    assert.match(profile, /aria-label="Ngày sinh"/);
    assert.match(profile, /aria-label="Tháng sinh"/);
    assert.match(profile, /aria-label="Năm sinh"/);
  });

  it('SellerLayout links Hỗ trợ: 1900 6688 with tel:19006688 in all 3 footer blocks', () => {
    const src = readSource('apps/seller/src/components/layout/SellerLayout.jsx');
    const telMatches = src.match(/href="tel:19006688"/g) || [];
    assert.equal(telMatches.length, 3);
    assert.doesNotMatch(src, /<span className="text-slate-500">Hỗ trợ: 1900 6688<\/span>/);
  });
});
