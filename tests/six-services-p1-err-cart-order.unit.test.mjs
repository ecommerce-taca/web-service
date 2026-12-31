import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { lookupBusinessError } from '../shared/utils/error-registry.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

test('[ERR-P1] shared/utils/error-registry registers all 73+ verified BE error codes across 6 services', () => {
  const requiredCodes = [
    // Order
    'ORDER_FORBIDDEN',
    // Product Catalog (31+ real codes)
    'PRODUCT_INVALID_INPUT',
    'PRODUCT_UNAUTHENTICATED',
    'PRODUCT_FORBIDDEN',
    'PRODUCT_STATE_INVALID',
    'PRODUCT_VERSION_CONFLICT',
    'PRODUCT_SLUG_CONFLICT',
    'PRODUCT_ARCHIVED',
    'PRODUCT_BLOCKED',
    'PRODUCT_KYC_REQUIRED',
    'PRODUCT_SHOP_SUSPENDED',
    'PRODUCT_CATEGORY_INVALID',
    'PRODUCT_CATEGORY_REQUIRED',
    'CATEGORY_NOT_FOUND',
    'CATEGORY_SLUG_CONFLICT',
    'CATEGORY_DEPTH_EXCEEDED',
    'CATEGORY_CYCLE_DETECTED',
    'CATEGORY_HAS_CHILDREN',
    'CATEGORY_HAS_PRODUCTS',
    'CATEGORY_ARCHIVED',
    'PRODUCT_ATTRIBUTE_INVALID',
    'PRODUCT_SKU_DUPLICATE',
    'PRODUCT_SKU_REQUIRED',
    'PRODUCT_SKU_INVALID',
    'PRODUCT_SKU_LIMIT_EXCEEDED',
    'PRODUCT_TITLE_REQUIRED',
    'PRODUCT_DESCRIPTION_INVALID',
    'PRODUCT_PRICE_INVALID',
    'PRODUCT_MEDIA_REQUIRED',
    'PRODUCT_MEDIA_INVALID',
    'PRODUCT_MEDIA_LIMIT_EXCEEDED',
    'PRODUCT_EXPORT_TOO_LARGE',
    'PRODUCT_IMPORT_INVALID_FILE',
    'PRODUCT_IMPORT_JOB_RUNNING',
    'PRODUCT_IMPORT_JOB_NOT_FOUND',
    'PRODUCT_IMPORT_SERVICE_UNAVAILABLE',
    'PRODUCT_INTERNAL_ERROR',
    // Rating & Comment (14/14)
    'REVIEW_INVALID_INPUT',
    'REVIEW_MEDIA_INVALID',
    'REVIEW_UNAUTHENTICATED',
    'REVIEW_FORBIDDEN',
    'REVIEW_NOT_FOUND',
    'REVIEW_REPLY_NOT_FOUND',
    'REVIEW_NOT_ELIGIBLE',
    'REVIEW_ALREADY_EXISTS',
    'REVIEW_EDIT_EXPIRED',
    'REVIEW_REPLY_ALREADY_EXISTS',
    'REVIEW_MEDIA_LIMIT_EXCEEDED',
    'REVIEW_VERSION_CONFLICT',
    'REVIEW_DEPENDENCY_UNAVAILABLE',
    'REVIEW_INTERNAL_ERROR',
    // Search & Reindex (11 + 6)
    'SEARCH_INVALID_INPUT',
    'SEARCH_QUERY_TOO_LONG',
    'SEARCH_UNAVAILABLE',
    'SEARCH_TIMEOUT',
    'SEARCH_INDEX_NOT_READY',
    'SEARCH_ADMIN_FORBIDDEN',
    'SEARCH_REINDEX_CONFLICT',
    'SEARCH_REINDEX_NOT_FOUND',
    'SEARCH_EVENT_INVALID',
    'SEARCH_EVENT_VERSION_OLD',
    'SEARCH_INTERNAL_ERROR',
    'REINDEX_GATE_COUNT_MISMATCH',
    'REINDEX_GATE_VERSION_REGRESSION',
    'REINDEX_GATE_SMOKE_FAILED',
    'REINDEX_SOURCE_UNAVAILABLE',
    'REINDEX_TIMEOUT',
    'REINDEX_WORKER_ERROR',
    // Notification (11/11)
    'NOTIFICATION_INVALID_INPUT',
    'NOTIFICATION_UNAUTHENTICATED',
    'NOTIFICATION_FORBIDDEN',
    'NOTIFICATION_NOT_FOUND',
    'NOTIFICATION_TEMPLATE_NOT_FOUND',
    'NOTIFICATION_CHANNEL_DISABLED',
    'NOTIFICATION_PREFERENCE_LOCKED',
    'NOTIFICATION_PROVIDER_UNAVAILABLE',
    'NOTIFICATION_DELIVERY_FAILED',
    'NOTIFICATION_IDEMPOTENCY_CONFLICT',
    'NOTIFICATION_INTERNAL_ERROR',
  ];

  for (const code of requiredCodes) {
    const entry = lookupBusinessError(code);
    assert.ok(entry && typeof entry.message === 'string' && entry.message.length > 0, `Missing error code: ${code}`);
  }
});

test('[ERR-P1] PRODUCT_SHOP_SUSPENDED uses a neutral buyer-safe message without seller-only guidance', () => {
  const entry = lookupBusinessError('PRODUCT_SHOP_SUSPENDED');
  assert.ok(entry);
  assert.equal(entry.code, 'PRODUCT_SHOP_SUSPENDED');
  assert.equal(entry.category, 'permission');
  assert.equal(entry.retryable, false);
  assert.equal(entry.message, 'Sản phẩm hiện không khả dụng do cửa hàng đang tạm ngưng hoạt động.');
  assert.doesNotMatch(entry.message, /seller center|đăng bán|cập nhật sản phẩm|vĩnh viễn/i);
});

test('[CRT-P1-01..06] Cart Web & Mobile P1 fixes (sync error UI, pendingBuyNow cleanup, AbortController, idempotency, isolation)', () => {
  const cartPage = readRepoFile('apps/buyer/src/features/cart/pages/CartPage.jsx');
  assert.match(cartPage, /cartSyncError/);
  assert.match(cartPage, /retryCartSync/);

  const cartProvider = readRepoFile('apps/buyer/src/features/cart/contexts/CartProvider.jsx');
  assert.match(cartProvider, /clearPendingBuyNow\(\)/);
  assert.match(cartProvider, /updateAbortControllersRef/);
  assert.match(cartProvider, /inFlightAddKeysRef/);
  assert.match(cartProvider, /pendingAddIdempotencyRef/);
  assert.match(cartProvider, /if \(isMockMode\(\)\) \{\s*saveStoredLocalCart\(items\)/);

  const webCartApi = readRepoFile('apps/buyer/src/features/cart/services/cart.api.js');
  assert.doesNotMatch(webCartApi, /saveStoredCartId\(cartId\);\s*saveStoredLocalCart\(items\);/);

  const mobileUseCart = readRepoFile('mobile/src/features/cart/hooks/useCart.js');
  assert.match(mobileUseCart, /queryFn:\s*(?:async\s*)?\(\{\s*signal\s*\}\)\s*=>[\s\S]*cartApi\.getCart\(\{\s*signal\s*\}\)/);
  assert.match(mobileUseCart, /CART_VERSION_CONFLICT/);

  const mobileStorage = readRepoFile('mobile/src/lib/storage.js');
  assert.match(mobileStorage, /STORAGE_KEYS\.CART_ID/);
  assert.match(mobileStorage, /STORAGE_KEYS\.CART_ITEM_META/);

  const mobileCartScreen = readRepoFile('mobile/app/(tabs)/cart.jsx');
  assert.match(mobileCartScreen, /userScopeKey/);
});

test('[ORD-P1-01..08] Order Web, Mobile, Seller, Admin & Script P1 fixes', () => {
  const mobileOrders = readRepoFile('mobile/app/(tabs)/orders.jsx');
  assert.match(mobileOrders, /useInfiniteQuery/);
  assert.doesNotMatch(mobileOrders, /setPageSize\(\(s\) => s \+ 30\)/);

  const mobileDetailHook = readRepoFile('mobile/src/features/orders/hooks/useMobileOrderDetail.js');
  assert.match(mobileDetailHook, /status === 404/);
  assert.match(mobileDetailHook, /errCode === 'ORDER_VERSION_CONFLICT'/);

  const buyerOrders = readRepoFile('apps/buyer/src/features/account/pages/OrdersPage.jsx');
  assert.match(buyerOrders, /auth:logout/);
  assert.match(buyerOrders, /auth:login/);

  const buyerDetailHook = readRepoFile('apps/buyer/src/features/account/hooks/useOrderDetail.js');
  assert.match(buyerDetailHook, /auth:logout/);
  assert.match(buyerDetailHook, /errCode === 'ORDER_VERSION_CONFLICT'/);

  const sellerOrdersPage = readRepoFile('apps/seller/src/features/orders/pages/OrdersPage.jsx');
  assert.match(sellerOrdersPage, /onRetry=\{\(\) => fetchOrders\(\{ refreshCounts: true \}\)\}/);

  const sellerOrdersHook = readRepoFile('apps/seller/src/features/orders/hooks/useSellerOrders.js');
  assert.match(sellerOrdersHook, /taca_seller_reconciling_orders/);
  assert.match(sellerOrdersHook, /auth:logout/);

  const adminOrdersPage = readRepoFile('apps/admin/src/features/orders/pages/AdminOrdersPage.jsx');
  assert.match(adminOrdersPage, /detailAbortRef/);
  assert.match(adminOrdersPage, /detailError/);
  assert.match(adminOrdersPage, /detail\.address_snapshot/);
  assert.match(adminOrdersPage, /detail\.applied_vouchers/);
  assert.match(adminOrdersPage, /detail\.timeline/);

  const script07 = readRepoFile('scripts/services/07-cart-order.mjs');
  assert.match(script07, /\/admin\/orders/);
});
