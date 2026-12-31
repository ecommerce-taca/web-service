import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const {
  shouldFetchSellerShop,
  fetchSellerRegistrationStatus,
  clearSellerRegistrationInFlight,
} = await import('../apps/buyer/src/features/account/services/seller-register.api.js');

const {
  SELLER_ORDER_TABS,
  getSellerOrderStatusMeta,
  mapSellerTabToBeStatus,
} = await import('../apps/seller/src/features/orders/utils/sellerOrderAdapter.js');

const ROOT = process.cwd();
const readSource = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

const flushMicrotasks = async (turns = 6) => {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
};

describe('Batch 3 — Issue #4: ShopProductList & ShopProductFilter total count', () => {
  it('separates shopTotalCount from current query totalItems and avoids misleading sub-category counts', () => {
    const listSrc = readSource('apps/buyer/src/features/shops/components/ShopProductList.jsx');
    const filterSrc = readSource('apps/buyer/src/features/shops/components/ShopProductFilter.jsx');

    // Must track shopTotalCount separately from totalItems and update only on ALL
    assert.match(listSrc, /const \[shopTotalCount, setShopTotalCount\] = useState\(null\);/);
    assert.match(listSrc, /if \(selectedCategoryId === 'ALL'\)/);
    assert.match(listSrc, /setShopTotalCount\(hasServerTotal \? parsedTotal : null\);/);
    // Must NOT pass validProducts.length as totalCount
    assert.doesNotMatch(listSrc, /totalCount=\{validProducts\.length\}/);
    assert.match(listSrc, /totalCount=\{shopTotalCount\}/);
    assert.match(listSrc, /showCategoryCounts=\{false\}/);
    // Must reset shopTotalCount on shop switch / profile error
    assert.match(listSrc, /setShopTotalCount\(null\);/);
    // Must keep discovered categories when filtering by a sub-category
    assert.match(listSrc, /const \[shopCategories, setShopCategories\] = useState\(\[\]\);/);
    assert.match(listSrc, /const filterCategories = shopCategories\.length > 0 \? shopCategories : categories;/);
    // Must render totalItems directly (supports 0)
    assert.match(listSrc, /\{totalItems\} sản phẩm/);

    // Filter omits count badge when count is null (no partial page-1 counts)
    assert.match(filterSrc, /showCategoryCounts = false/);
    assert.match(filterSrc, /\{cat\.count !== null && \(/);
    assert.match(filterSrc, /typeof totalCount === 'number' && Number\.isFinite\(totalCount\) && totalCount >= 0/);
  });
});

describe('Batch 3 — Issue #5: ProductPurchase quantity selector', () => {
  it('adds quantity selector bounded by [1, min(999, stock)] and passes quantity to addToCart for Add & Buy Now', () => {
    const src = readSource('apps/buyer/src/features/products/components/ProductPurchase.jsx');
    const selectionSrc = readSource('apps/buyer/src/features/products/utils/productSelection.js');

    assert.match(src, /const \[quantity, setQuantity\] = useState\(1\);/);
    assert.match(selectionSrc, /Math\.max\(1, Math\.min\(999, Math\.trunc\(Number\(stockInfo\.qty\)\)\)\)/);
    assert.match(src, /const effectiveQuantity = Math\.max\(1, Math\.min\(maxQuantity,/);
    // Clamp on SKU / stock change
    assert.match(src, /\[maxQuantity, targetSkuId\]/);
    // Reject non-numeric input
    assert.match(src, /\.replace\(\/\\D\/g, ''\)/);
    // Both Add to Cart and Buy Now pass snapshot.qty (effectiveQuantity) and guard !canPurchase / submittingRef
    assert.match(src, /qty:\s*effectiveQuantity,/);
    const qtyCallMatches = src.match(/addToCart\(snapshot\.payloadProduct,\s*snapshot\.qty,/g) || [];
    assert.equal(qtyCallMatches.length, 2);
    const guardMatches = src.match(/if \(!canPurchase \|\| submittingRef\.current\)/g) || [];
    assert.equal(guardMatches.length, 2);
    assert.match(src, /if \(!canPurchase && unavailableReason\) setCartFeedbackError\(unavailableReason\);/);
    // Buttons and input accessibility & disabled guards
    assert.match(src, /aria-label="Giảm số lượng"/);
    assert.match(src, /aria-label="Tăng số lượng"/);
    assert.match(src, /aria-label="Số lượng"/);
    assert.match(src, /disabled=\{!canPurchase \|\| submitting \|\| effectiveQuantity <= 1\}/);
    assert.match(src, /disabled=\{!canPurchase \|\| submitting\}/);
    assert.match(src, /disabled=\{!canPurchase \|\| submitting \|\| effectiveQuantity >= maxQuantity\}/);
  });
});

describe('Batch 3 — Issue #7: SellerRegisterPage & seller-register.api.js dedupe & role guard', () => {
  beforeEach(() => {
    storage.clear();
    clearSellerRegistrationInFlight();
  });

  it('shouldFetchSellerShop skips BUYER-only users and allows SELLER / STAFF / shop_id / shopId / default_shop_id / unknown role', () => {
    assert.equal(shouldFetchSellerShop(null), false);
    assert.equal(shouldFetchSellerShop({ id: 'u1', roles: ['BUYER'] }), false);
    assert.equal(shouldFetchSellerShop({ id: 'u1', role: 'BUYER' }), false);
    assert.equal(shouldFetchSellerShop({ id: 'u1', roles: ['BUYER'], default_shop_id: '   ' }), false);
    assert.equal(shouldFetchSellerShop({ id: 'u1', roles: ['ADMIN'] }), false);
    assert.equal(shouldFetchSellerShop({ id: 'u2', roles: ['BUYER', 'SELLER'] }), true);
    assert.equal(shouldFetchSellerShop({ id: 'u3', role: 'MERCHANT' }), true);
    assert.equal(shouldFetchSellerShop({ id: 'u4', roles: ['SELLER_STAFF'] }), true);
    assert.equal(shouldFetchSellerShop({ id: 'u5', roles: ['BUYER'], shop_id: 'shop-1' }), true);
    assert.equal(shouldFetchSellerShop({ id: 'u5b', roles: ['BUYER'], shopId: 'shop-2' }), true);
    assert.equal(shouldFetchSellerShop({ id: 'u5c', roles: ['BUYER'], default_shop_id: 'shop-3' }), true);
    assert.equal(shouldFetchSellerShop({ id: 'u5d', roles: ['BUYER', 'SELLER'], default_shop_id: 'shop-4' }), true);
    assert.equal(shouldFetchSellerShop({ id: 'u6' }), true);

    const sellerRegSrc = readSource('apps/buyer/src/features/account/pages/SellerRegisterPage.jsx');
    assert.match(sellerRegSrc, /default_shop_id:\s*userDefaultShopId \|\| undefined/);
  });

  it('skips GET /seller/shop for BUYER-only users, dedupes concurrent calls, handles 403/404/500, retry, and account switch', async () => {
    const originalAdapter = apiClient.defaults.adapter;
    let requestCount = 0;
    let pendingResolver = null;
    let nextBehavior = { mode: 'ok', shop: { id: 'shop-1', status: 'DRAFT', kyc_status: 'DRAFT' } };

    try {
      apiClient.defaults.adapter = (config) => {
        requestCount += 1;
        return new Promise((resolve, reject) => {
          pendingResolver = () => {
            if (nextBehavior.mode === 'error') {
              const err = new Error(`HTTP ${nextBehavior.status}`);
              err.response = { status: nextBehavior.status, data: {} };
              reject(err);
              return;
            }
            resolve({
              status: 200,
              statusText: 'OK',
              headers: {},
              config,
              data: { data: nextBehavior.shop },
            });
          };
        });
      };

      // 1. Pure BUYER without shop ID -> 0 requests
      const buyerRes = await fetchSellerRegistrationStatus('buyer-1', {
        user: { id: 'buyer-1', roles: ['BUYER'] },
      });
      assert.deepEqual(buyerRes, {
        hasShop: false,
        shop: null,
        kycStatus: 'NOT_REGISTERED',
        status: null,
      });
      assert.equal(requestCount, 0);

      // 1b. BUYER with default_shop_id -> calls GET /seller/shop
      nextBehavior = { mode: 'ok', shop: { id: 'shop-default-1', status: 'DRAFT', kyc_status: 'DRAFT' } };
      const pDefaultBuyer = fetchSellerRegistrationStatus('buyer-default', {
        user: { id: 'buyer-default', roles: ['BUYER'], default_shop_id: 'shop-default-1' },
      });
      await flushMicrotasks(6);
      assert.equal(requestCount, 1);
      pendingResolver();
      const resDefaultBuyer = await pDefaultBuyer;
      assert.equal(resDefaultBuyer.hasShop, true);
      assert.equal(resDefaultBuyer.shop.id, 'shop-default-1');

      // 1c. BUYER + SELLER with default_shop_id -> calls GET /seller/shop
      nextBehavior = { mode: 'ok', shop: { id: 'shop-default-2', status: 'ACTIVE', kyc_status: 'APPROVED' } };
      const pDefaultSeller = fetchSellerRegistrationStatus('seller-default', {
        user: { id: 'seller-default', roles: ['BUYER', 'SELLER'], default_shop_id: 'shop-default-2' },
      });
      await flushMicrotasks(6);
      assert.equal(requestCount, 2);
      pendingResolver();
      const resDefaultSeller = await pDefaultSeller;
      assert.equal(resDefaultSeller.hasShop, true);
      assert.equal(resDefaultSeller.kycStatus, 'APPROVED');

      // 2. Concurrent callers for same SELLER (simulates StrictMode remount) -> 1 deduped request
      nextBehavior = { mode: 'ok', shop: { id: 'shop-draft', status: 'DRAFT', kyc_status: 'DRAFT' } };
      const p1 = fetchSellerRegistrationStatus('seller-1', {
        user: { id: 'seller-1', roles: ['BUYER', 'SELLER'] },
      });
      const p2 = fetchSellerRegistrationStatus('seller-1', {
        user: { id: 'seller-1', roles: ['BUYER', 'SELLER'] },
      });
      await flushMicrotasks(6);
      assert.equal(requestCount, 3);
      pendingResolver();
      const [r1, r2] = await Promise.all([p1, p2]);
      assert.equal(r1.hasShop, true);
      assert.equal(r1.kycStatus, 'DRAFT');
      assert.equal(r2.shop.id, 'shop-draft');

      // 3. 403 / 404 returns NOT_REGISTERED cleanly
      nextBehavior = { mode: 'error', status: 403 };
      const p403 = fetchSellerRegistrationStatus('seller-2', {
        user: { id: 'seller-2', roles: ['SELLER'] },
      });
      await flushMicrotasks(6);
      pendingResolver();
      const res403 = await p403;
      assert.equal(res403.hasShop, false);
      assert.equal(res403.kycStatus, 'NOT_REGISTERED');

      nextBehavior = { mode: 'error', status: 404 };
      const p404 = fetchSellerRegistrationStatus('seller-2', {
        user: { id: 'seller-2', roles: ['SELLER'] },
      });
      await flushMicrotasks(6);
      pendingResolver();
      const res404 = await p404;
      assert.equal(res404.hasShop, false);

      // 4. 500 throws and clears inFlight so retry succeeds
      nextBehavior = { mode: 'error', status: 500 };
      const p500 = fetchSellerRegistrationStatus('seller-3', {
        user: { id: 'seller-3', roles: ['SELLER'] },
      });
      await flushMicrotasks(6);
      pendingResolver();
      await assert.rejects(() => p500, (err) => err?.response?.status === 500);

      nextBehavior = { mode: 'ok', shop: { id: 'shop-pending', status: 'PENDING', kyc_status: 'PENDING' } };
      const pRetry = fetchSellerRegistrationStatus('seller-3', {
        user: { id: 'seller-3', roles: ['SELLER'] },
      });
      await flushMicrotasks(6);
      pendingResolver();
      const resRetry = await pRetry;
      assert.equal(resRetry.hasShop, true);
      assert.equal(resRetry.kycStatus, 'PENDING');

      // 5. Logout invalidates in-flight response (no cross-account leak)
      nextBehavior = { mode: 'ok', shop: { id: 'shop-user-a', status: 'ACTIVE', kyc_status: 'APPROVED' } };
      const pA = fetchSellerRegistrationStatus('user-a', {
        user: { id: 'user-a', roles: ['SELLER'] },
      });
      await flushMicrotasks(6);
      const staleResolver = pendingResolver;
      clearSellerRegistrationInFlight();
      staleResolver();
      const resA = await pA;
      assert.equal(resA.hasShop, false);
      assert.equal(resA.shop, null);
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }
  });
});

describe('Batch 3 — Issue #9: Buyer App shop routes deduplication', () => {
  it('removes shadowed :shopId duplicate routes while preserving /shop/:id and /shops/:id', () => {
    const appSrc = readSource('apps/buyer/src/app/App.jsx');
    assert.match(appSrc, /<Route path="\/shop\/:id" element=\{<ShopPage \/>\} \/>/);
    assert.match(appSrc, /<Route path="\/shops\/:id" element=\{<ShopPage \/>\} \/>/);
    assert.doesNotMatch(appSrc, /path="\/shop\/:shopId"/);
    assert.doesNotMatch(appSrc, /path="\/shops\/:shopId"/);
  });
});

describe('Batch 3 — Issue #22: Seller Orders removes technical enums from UI', () => {
  it('maps supported statuses to Vietnamese, uses friendly fallback for unknown/null, and keeps BE enum codes', () => {
    assert.equal(getSellerOrderStatusMeta('CONFIRMED').label, 'Chờ xác nhận');
    assert.equal(getSellerOrderStatusMeta('PROCESSING').label, 'Đang chuẩn bị hàng');
    assert.equal(getSellerOrderStatusMeta('SHIPPED').label, 'Đang giao hàng');
    assert.equal(getSellerOrderStatusMeta('DELIVERED').label, 'Đã giao hàng');
    assert.equal(getSellerOrderStatusMeta('CANCELLED').label, 'Đã hủy');
    assert.equal(getSellerOrderStatusMeta('PENDING_PAYMENT').label, 'Chờ thanh toán');
    assert.equal(getSellerOrderStatusMeta('PENDING_INVENTORY').label, 'Đang giữ tồn kho');
    assert.equal(getSellerOrderStatusMeta(null).label, 'Chưa xác định');
    assert.equal(getSellerOrderStatusMeta(undefined).label, 'Chưa xác định');
    assert.equal(getSellerOrderStatusMeta('WEIRD_FUTURE_BE_ENUM').label, 'Chưa xác định');

    // Original BE enum values remain untouched for filtering / API calls
    assert.equal(mapSellerTabToBeStatus('CONFIRMED'), 'CONFIRMED');
    assert.equal(mapSellerTabToBeStatus('PROCESSING'), 'PROCESSING');
    assert.ok(SELLER_ORDER_TABS.some((t) => t.id === 'CONFIRMED'));
    assert.ok(SELLER_ORDER_TABS.some((t) => t.id === 'PROCESSING'));

    // No parenthesized technical enums remain in OrdersPage, useSellerOrders, or CancelOrderModal
    const ordersPage = readSource('apps/seller/src/features/orders/pages/OrdersPage.jsx');
    const ordersHook = readSource('apps/seller/src/features/orders/hooks/useSellerOrders.js');
    const cancelModal = readSource('apps/seller/src/features/orders/components/CancelOrderModal.jsx');

    for (const src of [ordersPage, ordersHook, cancelModal]) {
      assert.doesNotMatch(src, /\((CONFIRMED|PROCESSING|ACCEPT|SHIP|HTTP 202)\)/);
    }
    // Business logic enum payloads stay intact
    assert.match(ordersPage, /action: 'ACCEPT'/);
    assert.match(ordersPage, /action: 'SHIP'/);
  });
});
