import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { mapCartItemFromApi } from '../mobile/src/features/cart/services/cart-mapper.js';
import {
  CANCEL_ORDER_REASONS,
  resolveCancelOrderReason,
} from '../mobile/src/features/orders/services/order-mapper.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('[P2-Admin] AdminLayout defines Vietnamese headers for /orders, /reviews, /shipments and /dashboard', () => {
  const src = readRepoFile('apps/admin/src/layouts/AdminLayout.jsx');
  assert.match(src, /path\.includes\('\/orders'\)/);
  assert.match(src, /Tra cứu đơn hàng/);
  assert.match(src, /path\.includes\('\/reviews'\)/);
  assert.match(src, /Giám sát đánh giá/);
  assert.match(src, /path\.includes\('\/shipments'\)/);
  assert.match(src, /Tra cứu vận đơn/);
  assert.match(src, /path\.includes\('\/dashboard'\)/);
  assert.match(src, /Tổng quan hệ thống/);
});

test('[Admin-UX] AdminSidebar uses 4 platform-admin groups, merges Shops+KYC, and removes Seller Portal link', () => {
  const sidebarSrc = readRepoFile('apps/admin/src/components/layout/AdminSidebar.jsx');
  assert.match(sidebarSrc, /title:\s*'Tổng quan'/);
  assert.match(sidebarSrc, /title:\s*'Gian hàng & Hàng hóa'/);
  assert.match(sidebarSrc, /title:\s*'Giao dịch & Tài chính sàn'/);
  assert.match(sidebarSrc, /title:\s*'Hệ thống & Phân quyền'/);
  assert.match(sidebarSrc, /label:\s*'Gian hàng & KYC'/);
  assert.doesNotMatch(sidebarSrc, /Kênh Người Bán/);

  const kycSrc = readRepoFile('apps/admin/src/features/kyc/pages/AdminKycPage.jsx');
  assert.match(kycSrc, /AdminShopKycTabs/);

  const shopsSrc = readRepoFile('apps/admin/src/features/shops/pages/AdminShopsPage.jsx');
  assert.match(shopsSrc, /AdminShopKycTabs/);
  assert.doesNotMatch(shopsSrc, /GET \/api\/v1\/admin\/shops/);
  assert.match(shopsSrc, /formatShopStatus/);
  assert.match(shopsSrc, /formatKycStatus/);

  const shipmentsSrc = readRepoFile('apps/admin/src/features/shipments/pages/AdminShipmentsPage.jsx');
  assert.doesNotMatch(shipmentsSrc, /GET \/api\/v1\/admin\/shipments/);
  assert.match(shipmentsSrc, /Modal/);
  assert.match(shipmentsSrc, /getCarrierDisplayName/);
  assert.match(shipmentsSrc, /formatShipmentStatus/);
  assert.match(shipmentsSrc, /detailAbortRef/);
});

test('[P2-Admin] AdminOrdersPage & AdminReviewsPage use shared Modal, no raw API paths and no text star symbol', () => {
  const ordersSrc = readRepoFile('apps/admin/src/features/orders/pages/AdminOrdersPage.jsx');
  const reviewsSrc = readRepoFile('apps/admin/src/features/reviews/pages/AdminReviewsPage.jsx');

  assert.match(ordersSrc, /Modal/);
  assert.doesNotMatch(ordersSrc, /GET \/api\/v1\/admin\/orders/);
  assert.match(ordersSrc, /Đặt lại bộ lọc/);

  assert.match(reviewsSrc, /Modal/);
  assert.doesNotMatch(reviewsSrc, /GET \/api\/v1\/admin\/reviews/);
  assert.doesNotMatch(reviewsSrc, /★/);
  assert.match(reviewsSrc, /Đặt lại bộ lọc/);
});

test('[P2-Admin] admin-catalog.api.js does not log raw Axios errors to console.error & AdminSearchIndexPage guards mapping_version=1 in Live mode', () => {
  const catalogApiSrc = readRepoFile('apps/admin/src/services/admin-catalog.api.js');
  assert.doesNotMatch(catalogApiSrc, /console\.error\(/);

  const searchPageSrc = readRepoFile('apps/admin/src/features/search/pages/AdminSearchIndexPage.jsx');
  assert.match(searchPageSrc, /resolvedVersion !== 1/);
  assert.match(searchPageSrc, /max=\{isMockMode\(\) \? undefined : 1\}/);
});

test('[P2-Web] ProductShopCard renders logo_url and removes hardcoded Official Store', () => {
  const src = readRepoFile('apps/buyer/src/features/products/components/ProductShopCard.jsx');
  assert.match(src, /shop\.logo_url/);
  assert.doesNotMatch(src, /Official Store/);
});

test('[P2-Web] CartPage removes nested Link>Button, adds role="alert", wraps Select All in label and displays shopName', () => {
  const src = readRepoFile('apps/buyer/src/features/cart/pages/CartPage.jsx');
  assert.doesNotMatch(src, /<Link to="\/">\s*<Button/);
  assert.match(src, /<label className="flex items-center/);
  assert.match(src, /item\.shopName/);
  const alertMatches = src.match(/role="alert"/g) || [];
  assert.ok(alertMatches.length >= 4, 'Expected role="alert" on all cart error/sync banners');
});

test('[P2-Web] ShopProductList, FeaturedCategories, CategoryLandingPage and ProductReviews include Retry/CTA and A11y polish', () => {
  const shopListSrc = readRepoFile('apps/buyer/src/features/shops/components/ShopProductList.jsx');
  assert.match(shopListSrc, /Thử lại/);
  assert.match(shopListSrc, /setRetryNonce/);

  const featuredSrc = readRepoFile('apps/buyer/src/features/home/components/FeaturedCategories.jsx');
  assert.match(featuredSrc, /Khám phá tất cả sản phẩm/);

  const catSrc = readRepoFile('apps/buyer/src/features/products/pages/CategoryLandingPage.jsx');
  assert.match(catSrc, /onPriceRangeApply=\{updatePriceRange\}/);
  assert.match(catSrc, /document\.body\.style\.overflow = 'hidden'/);
  assert.match(catSrc, /aria-label="Đóng bộ lọc"/);
  assert.match(catSrc, /Xóa bộ lọc/);

  const revSrc = readRepoFile('apps/buyer/src/features/products/components/ProductReviews.jsx');
  assert.match(revSrc, /Xem tất cả đánh giá/);
});

test('[P2-Web] SearchSuggestDropdown and Header add combobox/listbox A11y and avoid showing 0 ₫', () => {
  const dropSrc = readRepoFile('apps/buyer/src/features/search/components/SearchSuggestDropdown.jsx');
  assert.match(dropSrc, /role="listbox"/);
  assert.match(dropSrc, /Number\(prd\.price \|\| 0\) > 0/);

  const headerSrc = readRepoFile('apps/buyer/src/components/layout/Header.jsx');
  assert.match(headerSrc, /role="combobox"/);
  assert.match(headerSrc, /aria-controls="search-suggest-dropdown"/);
});

test('[P2-Mobile] Cart UNKNOWN status emits no yellow warning badge & cancel reason sends Vietnamese text', () => {
  const item = mapCartItemFromApi({
    item_id: 'it-1',
    product_id: 'prd-1',
    sku_id: 'sku-1',
    quantity: 1,
    unit_price_snapshot: 100000,
    availability_status: 'UNKNOWN',
  });
  assert.equal(item.availabilityStatus, 'UNKNOWN');
  assert.equal(item.availabilityMessage, null);

  assert.equal(
    resolveCancelOrderReason('CHANGE_ADDRESS'),
    CANCEL_ORDER_REASONS[0].label
  );
  assert.equal(
    resolveCancelOrderReason('OTHER', 'Đặt nhầm kích thước sản phẩm'),
    'Đặt nhầm kích thước sản phẩm'
  );
  assert.equal(resolveCancelOrderReason('OTHER', '   '), 'Lý do khác');
});

test('[P2-Mobile] Product detail removes hardcoded 4.9/98% shop fallbacks & reviews modal adds KeyboardAvoidingView + maxLength=5000', () => {
  const pdpSrc = readRepoFile('mobile/app/product/[id].jsx');
  assert.doesNotMatch(pdpSrc, /product\.shop\.rating \|\| 4\.9/);
  assert.doesNotMatch(pdpSrc, /product\.shop\.response_rate \|\| '98%'/);

  const reviewsSrc = readRepoFile('mobile/app/account/reviews.jsx');
  assert.match(reviewsSrc, /KeyboardAvoidingView/);
  assert.match(reviewsSrc, /maxLength=\{5000\}/);
});

test('[Mobile-Chat] Home Chat button navigates to /messages, Stack registers messages routes and AuthProvider syncs currentUserId', () => {
  const homeSrc = readRepoFile('mobile/app/(tabs)/index.jsx');
  assert.match(homeSrc, /router\.push\('\/messages'\)/);
  assert.doesNotMatch(homeSrc, /sẽ được mở ở Phase 6/);

  const layoutSrc = readRepoFile('mobile/app/_layout.jsx');
  assert.match(layoutSrc, /name="messages\/index"/);
  assert.match(layoutSrc, /name="messages\/\[id\]"/);

  const authSrc = readRepoFile('mobile/src/providers/AuthProvider.jsx');
  assert.match(authSrc, /setMobileMessageCurrentUserId/);
});

test('[P2-Docs] All 5 API service specs exist and reflect verified BE contracts', () => {
  const notifDoc = readRepoFile('docs/api/services/notification.md');
  assert.match(notifDoc, /NOTIFICATION_PREFERENCE_LOCKED/);
  assert.match(notifDoc, /\/api\/v1\/admin\/notifications\/deliveries/);

  const orderDoc = readRepoFile('docs/api/services/order-commerce.md');
  assert.match(orderDoc, /version = 0/);
  assert.match(orderDoc, /SHOP_WAREHOUSE_MISSING/);
  assert.match(orderDoc, /\/api\/v1\/admin\/orders/);

  const ratingDoc = readRepoFile('docs/api/services/rating-comment.md');
  assert.match(ratingDoc, /REVIEW_EDIT_EXPIRED/);
  assert.match(ratingDoc, /501 NotImplementedException/);
  assert.match(ratingDoc, /\/api\/v1\/admin\/reviews/);

  const searchDoc = readRepoFile('docs/api/services/search.md');
  assert.match(searchDoc, /SEARCH_ADMIN/);
  assert.match(searchDoc, /@Equals\(1\)/);
  assert.match(searchDoc, /REINDEX_GATE_COUNT_MISMATCH/);

  const cartDoc = readRepoFile('docs/api/services/cart.md');
  assert.match(cartDoc, /CART_VERSION_CONFLICT/);
  assert.match(cartDoc, /taca_pending_buy_now/);
});
