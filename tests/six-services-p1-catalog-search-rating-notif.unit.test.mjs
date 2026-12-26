import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveNotificationTarget } from '../shared/utils/notification-helpers.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

test('[CAT-P1-02..12] Product Catalog P1 fixes across Seller, Admin, Buyer Web and Mobile', () => {
  const editorHook = readRepoFile(
    'apps/seller/src/features/products/components/editor/hooks/useProductEditorForm.js'
  );
  assert.match(editorHook, /coverImageUrl/);
  assert.match(editorHook, /PRODUCT_VERSION_CONFLICT/);
  assert.match(editorHook, /activeProd\?\.slug \|\| generateSafeSlug/);
  assert.match(editorHook, /20 \* 1024 \* 1024/);

  const basicStep = readRepoFile(
    'apps/seller/src/features/products/components/editor/steps/BasicInfoStep.jsx'
  );
  assert.match(basicStep, /accept="image\/jpeg,image\/png,image\/webp"/);

  const toolbar = readRepoFile(
    'apps/seller/src/features/products/components/SellerProductsToolbar.jsx'
  );
  assert.match(toolbar, /Xuất CSV/);

  const adminCatalogApi = readRepoFile('apps/admin/src/services/admin-catalog.api.js');
  assert.match(adminCatalogApi, /getAdminProducts:\s*async\s*\(params = \{\}, options = \{\}\)/);

  const adminProducts = readRepoFile('apps/admin/src/features/products/pages/AdminProductsPage.jsx');
  assert.match(adminProducts, /item\.status !== 'ARCHIVED'/);

  const adminDetailModal = readRepoFile(
    'apps/admin/src/features/products/components/ProductDetailModal.jsx'
  );
  assert.match(adminDetailModal, /product\?\.status !== 'ARCHIVED'/);

  const auditHook = readRepoFile('apps/admin/src/features/audit/hooks/useAdminAuditLogs.js');
  assert.match(auditHook, /canViewCatalogAudit \? 'CATALOG' : 'SYSTEM'/);
  assert.match(auditHook, /actor_user_id: debouncedActorId/);

  const auditPage = readRepoFile('apps/admin/src/features/audit/pages/AdminAuditLogsPage.jsx');
  assert.match(auditPage, /value="MEDIA"/);

  const purchase = readRepoFile('apps/buyer/src/features/products/components/ProductPurchase.jsx');
  assert.match(purchase, /skuAttrKeySet/);

  const skuSheet = readRepoFile('mobile/src/features/products/components/SkuBottomSheet.jsx');
  assert.match(skuSheet, /partitionProductAttributes/);

  const mobilePdp = readRepoFile('mobile/app/product/[id].jsx');
  assert.doesNotMatch(mobilePdp, /setActionToast\?\.\(\s*'Không thể mở/);
});

test('[SRC-P1-01..07] Search P1 fixes across Admin Reindex, Buyer Web Search/Category and Header', () => {
  const searchAdmin = readRepoFile('apps/admin/src/features/search/pages/AdminSearchIndexPage.jsx');
  assert.match(searchAdmin, /REQUESTED:/);
  assert.match(searchAdmin, /VALIDATING:/);
  assert.match(searchAdmin, /SWAPPED:/);
  assert.doesNotMatch(searchAdmin, /\bCOMPLETED:/);
  assert.match(searchAdmin, /activeJob\.error_code/);
  assert.match(searchAdmin, /setInterval/);
  assert.match(searchAdmin, /auth:logout/);

  const searchPage = readRepoFile('apps/buyer/src/features/search/pages/SearchPage.jsx');
  assert.doesNotMatch(searchPage, /999999999/);
  assert.match(searchPage, /fetchedKey !== requestKey/);

  const sortBar = readRepoFile('apps/buyer/src/features/search/components/SortBar.jsx');
  assert.match(sortBar, /LIVE_SORT_OPTIONS/);

  const catLanding = readRepoFile('apps/buyer/src/features/products/pages/CategoryLandingPage.jsx');
  assert.doesNotMatch(catLanding, /999999999/);
  assert.match(catLanding, /showUnsupportedSearchFilters=\{isMock\}/);

  const searchApi = readRepoFile('apps/buyer/src/features/search/services/search.api.js');
  assert.match(searchApi, /type === 'BRAND'/);

  const header = readRepoFile('apps/buyer/src/components/layout/Header.jsx');
  assert.match(header, /setSuggestions\(\{ keywords: \[\], brands: \[\], categories: \[\], topProducts: \[\] \}\)/);
});

test('[REV-P1-02..07] Rating & Comment P1 fixes across Web, Admin and Mobile', () => {
  const reviewApi = readRepoFile('apps/buyer/src/features/account/services/review.api.js');
  assert.doesNotMatch(reviewApi, /rv-synced-/);
  assert.match(reviewApi, /if \(errCode === 'REVIEW_ALREADY_EXISTS'\)/);

  const reviewsPage = readRepoFile('apps/buyer/src/features/account/pages/ReviewsPage.jsx');
  assert.match(reviewsPage, /status: 'DELIVERED'/);
  assert.match(reviewsPage, /fetchAbortRef/);

  const mobileReviews = readRepoFile('mobile/app/account/reviews.jsx');
  assert.match(mobileReviews, /Không thể xóa đánh giá/);

  const adminReviews = readRepoFile('apps/admin/src/features/reviews/pages/AdminReviewsPage.jsx');
  assert.match(adminReviews, /detailAbortRef/);
  assert.match(adminReviews, /detailError/);

  const useProductReviews = readRepoFile('apps/buyer/src/features/products/hooks/useProductReviews.js');
  assert.match(useProductReviews, /activeAbortRef/);

  const mobilePdp = readRepoFile('mobile/app/product/[id].jsx');
  assert.match(mobilePdp, /'3 sao'/);
  assert.match(mobilePdp, /'1 sao'/);
  assert.match(mobilePdp, /isReviewsLoading/);
  assert.match(mobilePdp, /hasMoreReviews/);
});

test('[NTF-P1-02..07] Notification P1 deep-links (all 6 ReferenceTypes), Seller Settings, Admin Deliveries, polling & pagination', () => {
  // Buyer Web
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'ORDER', id: 'ord-1' } }, { portal: 'buyer' }),
    '/account/orders/ord-1'
  );
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'SHIPMENT', id: 'shp-2' } }, { portal: 'buyer' }),
    '/account/orders'
  );
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'PAYMENT', id: 'pay-1' } }, { portal: 'buyer' }),
    '/account/orders'
  );
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'REVIEW', id: 'rev-1' } }, { portal: 'buyer' }),
    '/account/reviews'
  );
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'SHOP', id: 'shop-1' } }, { portal: 'buyer' }),
    '/shop/shop-1'
  );
  assert.deepEqual(
    resolveNotificationTarget({ reference: { type: 'CONVERSATION', id: 'cv-1' } }, { portal: 'buyer' }),
    { action: 'open_chat', conversationId: 'cv-1' }
  );

  // Seller Web, Admin Web, Mobile
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'CONVERSATION', id: 'cv-1' } }, { portal: 'seller', basePath: '/seller' }),
    '/seller/messages?conversationId=cv-1'
  );
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'REVIEW', id: 'rev-1' } }, { portal: 'admin', basePath: '/admin' }),
    '/admin/reviews'
  );
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'CONVERSATION', id: 'cv-9' } }, { portal: 'mobile' }),
    '/messages/cv-9'
  );
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'SHOP', id: 'shop-9' } }, { portal: 'mobile' }),
    '/shop/shop-9'
  );

  const sellerSettings = readRepoFile('apps/seller/src/features/settings/pages/SettingsPage.jsx');
  assert.match(sellerSettings, /NotificationSettingsTab/);

  const adminDeliveries = readRepoFile(
    'apps/admin/src/features/notifications/pages/AdminNotificationDeliveriesPage.jsx'
  );
  assert.match(adminDeliveries, /recipientHashInput/);
  assert.match(adminDeliveries, /fromDate/);
  assert.match(adminDeliveries, /provider_status/);

  const mobileNotif = readRepoFile('mobile/app/notifications.jsx');
  assert.match(mobileNotif, /'CONVERSATION'/);
  assert.match(mobileNotif, /useInfiniteQuery/);
  assert.match(mobileNotif, /enabled: isAuthenticated/);

  const webNotifHook = readRepoFile('shared/utils/useNotifications.js');
  assert.match(webNotifHook, /UNREAD_POLL_INTERVAL_MS/);
  assert.match(webNotifHook, /loadMore/);

  const notifApi = readRepoFile('shared/utils/notification.api.js');
  assert.match(notifApi, /encodeURIComponent\(notificationId\)/);
});
