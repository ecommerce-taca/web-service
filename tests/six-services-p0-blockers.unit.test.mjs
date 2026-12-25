import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  canAccessAdminPath,
  getAdminRoleLabel,
} from '../apps/admin/src/services/admin-auth.api.js';
import {
  normalizeError,
  getSafeErrorMessage,
} from '../shared/utils/error-normalizer.js';
import { normalizeProduct } from '../shared/utils/adapters/product.adapter.js';
import {
  hydrateNotificationPreferences,
  normalizeDateBoundaryIso,
} from '../shared/utils/notification-helpers.js';
import { normalizeOrder } from '../mobile/src/features/orders/services/order-mapper.js';
import { buildSearchQueryParams } from '../mobile/src/features/home/services/catalog-mapper.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

test('[ORD-P0-01] Mobile normalizeOrder preserves version 0 instead of clamping to 1', () => {
  const newOrder = normalizeOrder({
    order_id: '01912f53-0001-7000-8000-000000000001',
    status: 'PENDING_PAYMENT',
    version: 0,
    amounts: { grand_total: 250000 },
  });
  assert.equal(newOrder.version, 0);

  const updatedOrder = normalizeOrder({
    order_id: '01912f53-0001-7000-8000-000000000002',
    status: 'PROCESSING',
    version: 3,
    amounts: { grand_total: 250000 },
  });
  assert.equal(updatedOrder.version, 3);

  const summaryWithoutVersion = normalizeOrder({
    order_id: '01912f53-0001-7000-8000-000000000003',
    status: 'CONFIRMED',
    amounts: { grand_total: 250000 },
  });
  assert.equal(summaryWithoutVersion.version, 1);
});

test('[ORD-P0-04] error-normalizer resolves 409 ORDER_STATE_INVALID with details.reason SHOP_WAREHOUSE_MISSING', () => {
  const axiosErr = {
    response: {
      status: 409,
      data: {
        error: {
          code: 'ORDER_STATE_INVALID',
          message: 'Shop warehouse address missing',
          details: { reason: 'SHOP_WAREHOUSE_MISSING' },
        },
      },
    },
  };
  const normalized = normalizeError(axiosErr);
  assert.equal(normalized.reason, 'SHOP_WAREHOUSE_MISSING');
  assert.match(normalized.userMessage, /kho lấy hàng/i);
  assert.match(getSafeErrorMessage(axiosErr, 'Fallback'), /kho lấy hàng/i);

  const modalSrc = readRepoFile('apps/seller/src/features/orders/components/PrepareShipmentModal.jsx');
  assert.match(modalSrc, /errReason === 'SHOP_WAREHOUSE_MISSING'/);
});

test('[ORD-P0-02] Seller CancelOrderModal and OrdersPage fetch fresh version when order is summary-only', () => {
  const cancelModalSrc = readRepoFile('apps/seller/src/features/orders/components/CancelOrderModal.jsx');
  assert.match(cancelModalSrc, /getSellerOrderById/);
  assert.match(cancelModalSrc, /resolvedVersion/);

  const ordersPageSrc = readRepoFile('apps/seller/src/features/orders/pages/OrdersPage.jsx');
  assert.match(ordersPageSrc, /ord\.isSummaryOnly/);
  assert.match(ordersPageSrc, /getSellerOrderById\(ord\.id\)/);
});

test('[RBAC-P0] Admin RBAC matches every BE Controller strictly (removes ADMIN on 5 services, adds SEARCH_ADMIN)', () => {
  const genericAdmin = { roles: ['ADMIN'] };
  const superAdmin = { roles: ['SUPER_ADMIN'] };
  const searchAdmin = { roles: ['SEARCH_ADMIN'] };
  const catalogAdmin = { roles: ['CATALOG_ADMIN'] };
  const financeOps = { roles: ['FINANCE_OPS'] };
  const riskManager = { roles: ['RISK_MANAGER'] };
  const supportViewer = { roles: ['SUPPORT_VIEWER'] };

  // [ORD-P0-03] /orders -> SUPER_ADMIN, FINANCE_OPS, SUPPORT_VIEWER
  assert.equal(canAccessAdminPath(genericAdmin, '/admin/orders'), false);
  assert.equal(canAccessAdminPath(financeOps, '/admin/orders'), true);
  assert.equal(canAccessAdminPath(supportViewer, '/admin/orders'), true);
  assert.equal(canAccessAdminPath(superAdmin, '/admin/orders'), true);

  // [CAT-P0-05] /products & /categories -> SUPER_ADMIN, CATALOG_ADMIN
  assert.equal(canAccessAdminPath(genericAdmin, '/admin/products'), false);
  assert.equal(canAccessAdminPath(genericAdmin, '/admin/categories'), false);
  assert.equal(canAccessAdminPath(riskManager, '/admin/products'), false);
  assert.equal(canAccessAdminPath(supportViewer, '/admin/products'), false);
  assert.equal(canAccessAdminPath(catalogAdmin, '/admin/products'), true);
  assert.equal(canAccessAdminPath(catalogAdmin, '/admin/categories'), true);

  // [REV-P0-01] /reviews -> SUPER_ADMIN, RISK_MANAGER, CATALOG_ADMIN, SUPPORT_VIEWER
  assert.equal(canAccessAdminPath(genericAdmin, '/admin/reviews'), false);
  assert.equal(canAccessAdminPath(riskManager, '/admin/reviews'), true);
  assert.equal(canAccessAdminPath(catalogAdmin, '/admin/reviews'), true);
  assert.equal(canAccessAdminPath(supportViewer, '/admin/reviews'), true);

  // [SRC-P0-02] /search-index -> SUPER_ADMIN, SEARCH_ADMIN (role or permission)
  assert.equal(canAccessAdminPath(genericAdmin, '/admin/search-index'), false);
  assert.equal(canAccessAdminPath(catalogAdmin, '/admin/search-index'), false);
  assert.equal(canAccessAdminPath(searchAdmin, '/admin/search-index'), true);
  assert.equal(canAccessAdminPath(searchAdmin, '/admin/dashboard'), true);
  assert.equal(
    canAccessAdminPath({ roles: ['CATALOG_ADMIN'], permissions: ['SEARCH_ADMIN'] }, '/admin/search-index'),
    true
  );
  assert.equal(getAdminRoleLabel('SEARCH_ADMIN'), 'Quản trị tìm kiếm');

  // [NTF-P0-02] /notifications -> SUPER_ADMIN, RISK_MANAGER, CATALOG_ADMIN, FINANCE_OPS, SUPPORT_VIEWER
  assert.equal(canAccessAdminPath(genericAdmin, '/admin/notifications'), false);
  assert.equal(canAccessAdminPath(catalogAdmin, '/admin/notifications'), true);
  assert.equal(canAccessAdminPath(financeOps, '/admin/notifications'), true);
  assert.equal(canAccessAdminPath(riskManager, '/admin/notifications'), true);
  assert.equal(canAccessAdminPath(supportViewer, '/admin/notifications'), true);
});

test('[CAT-P0-01..04] Catalog product adapter, Buyer SKU price, Seller editor & table state guards', () => {
  const normalized = normalizeProduct({
    product_id: '01912f53-0001-7000-8000-000000000010',
    title: 'Áo sơ mi Linen',
    categories: {
      primary_category_id: '01912f53-cat-0001',
      secondary_category_ids: ['01912f53-cat-0002'],
    },
    price_summary: { base_price: 500000, sale_price: 420000 },
    skus: [
      { sku_id: 'sku-1', seller_sku: 'SKU-1', price_override: 450000, attributes: { size: 'L' } },
    ],
  });
  assert.equal(normalized.primary_category_id, '01912f53-cat-0001');
  assert.deepEqual(normalized.secondary_category_ids, ['01912f53-cat-0002']);
  assert.equal(normalized.skus[0].price, 450000);

  const purchaseSrc = readRepoFile('apps/buyer/src/features/products/components/ProductPurchase.jsx');
  assert.match(purchaseSrc, /typeof activeSku\?\.price === 'number'/);

  const editorHookSrc = readRepoFile(
    'apps/seller/src/features/products/components/editor/hooks/useProductEditorForm.js'
  );
  assert.match(editorHookSrc, /product\.categories\?\.primary_category_id/);
  assert.match(editorHookSrc, /if \(activeStatus !== 'ACTIVE'\)/);

  const tableSrc = readRepoFile('apps/seller/src/features/products/components/SellerProductsTable.jsx');
  assert.match(tableSrc, /spu\.status !== 'BLOCKED' && spu\.status !== 'ARCHIVED'/);
  assert.doesNotMatch(tableSrc, />Khôi phục</);
});

test('[SRC-P0-01..06] Search consumer_lag summing, MFA skipAlreadyVerified, Live mock guard & bounds clamping', () => {
  const searchAdminSrc = readRepoFile('apps/admin/src/features/search/pages/AdminSearchIndexPage.jsx');
  assert.match(searchAdminSrc, /typeof status\.consumer_lag === 'object'/);
  assert.match(searchAdminSrc, /skipAlreadyVerified/);

  const dashboardSrc = readRepoFile('apps/admin/src/features/dashboard/pages/AdminDashboardPage.jsx');
  assert.match(dashboardSrc, /typeof searchStatus\.data\.consumer_lag === 'object'/);

  // [SRC-P0-06] buildSearchQueryParams clamps q, price <= 10^12, swaps min > max, caps page * size <= 10000
  const built = buildSearchQueryParams({
    q: 'a'.repeat(300),
    minPrice: 5_000_000,
    maxPrice: 1_000_000,
    page: 9999,
    size: 20,
  });
  assert.equal(built.q.length, 200);
  assert.equal(built.min_price, 1_000_000);
  assert.equal(built.max_price, 5_000_000);
  assert.equal(built.page, 500);
  assert.equal(built.size, 20);
  assert.ok(built.page * built.size <= 10000);

  const overflowPrice = buildSearchQueryParams({ maxPrice: 9_999_999_999_999 });
  assert.equal(overflowPrice.max_price, 1_000_000_000_000);
});

test('[NTF-P0-01 & NTF-P0-03] Notification preference matrix hydration & safe UTC boundary conversion', () => {
  const hydratedEmpty = hydrateNotificationPreferences([]);
  assert.equal(hydratedEmpty.length, 16);
  const securityEmail = hydratedEmpty.find((p) => p.category === 'SECURITY' && p.channel === 'EMAIL');
  assert.equal(securityEmail?.status, 'ENABLED');
  assert.equal(securityEmail?.locked, true);

  const hydratedOverride = hydrateNotificationPreferences([
    { category: 'MARKETING', channel: 'EMAIL', status: 'DISABLED', locked: false },
  ]);
  const marketingEmail = hydratedOverride.find(
    (p) => p.category === 'MARKETING' && p.channel === 'EMAIL'
  );
  assert.equal(marketingEmail?.status, 'DISABLED');

  // ISO input must never throw RangeError
  const isoPassthrough = normalizeDateBoundaryIso('2026-12-25T10:30:00.000Z', 'start');
  assert.equal(isoPassthrough, '2026-12-25T10:30:00.000Z');

  // YYYY-MM-DD converts from local timezone cleanly
  const localStart = normalizeDateBoundaryIso('2026-12-25', 'start');
  const localEnd = normalizeDateBoundaryIso('2026-12-25', 'end');
  assert.equal(localStart, new Date(2026, 11, 25, 0, 0, 0, 0).toISOString());
  assert.equal(localEnd, new Date(2026, 11, 25, 23, 59, 59, 999).toISOString());
  assert.equal(normalizeDateBoundaryIso('not-a-date', 'start'), undefined);
});

test('[CRT-P0-01 & REV-P0-02 & Scripts] Cart refreshCart SyntheticEvent guard, Mobile review isolation & Live scripts DTOs', () => {
  const cartPageSrc = readRepoFile('apps/buyer/src/features/cart/pages/CartPage.jsx');
  assert.doesNotMatch(cartPageSrc, /onClick=\{refreshCart\}/);

  const cartProviderSrc = readRepoFile('apps/buyer/src/features/cart/contexts/CartProvider.jsx');
  assert.match(cartProviderSrc, /typeof expectedEpoch === 'number' && Number\.isFinite\(expectedEpoch\)/);

  const mobileStorageSrc = readRepoFile('mobile/src/lib/storage.js');
  assert.match(mobileStorageSrc, /STORAGE_KEYS\.SUBMITTED_REVIEWS/);

  const catalogScript = readRepoFile('scripts/services/03-product-catalog.mjs');
  assert.doesNotMatch(catalogScript, /\blimit\s*:/);
  assert.match(catalogScript, /primary_category_id:/);
  assert.match(catalogScript, /seller_sku:/);

  const searchScript = readRepoFile('scripts/services/05-search.mjs');
  assert.match(searchScript, /params:\s*\{\s*prefix,\s*limit:\s*5\s*\}/);
  assert.match(searchScript, /params:\s*\{\s*q,\s*page:\s*1,\s*size:\s*10\s*\}/);

  const ratingScript = readRepoFile('scripts/services/10-rating-comment.mjs');
  assert.match(ratingScript, /params:\s*\{\s*page:\s*1,\s*size:\s*10\s*\}/);
});
