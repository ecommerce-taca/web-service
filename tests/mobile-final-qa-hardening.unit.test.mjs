import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import {
  normalizeRemoteProductDetail,
  sanitizeMediaUrl,
} from '../mobile/src/features/home/services/catalog-mapper.js';
import {
  isBlockingCheckoutWarning,
  sanitizeVnpayGatewayUrl,
} from '../mobile/src/features/orders/services/order-mapper.js';
import {
  addGuestCartItem,
  syncGuestCartToServer,
} from '../mobile/src/features/cart/services/guest-cart-sync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const read = (relPath) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

test('[P0] Android main manifest (when present) and app.config.js default usesCleartextTraffic to false', () => {
  const manifestPath = path.join(rootDir, 'mobile/android/app/src/main/AndroidManifest.xml');
  if (fs.existsSync(manifestPath)) {
    const manifest = fs.readFileSync(manifestPath, 'utf8');
    assert.match(manifest, /android:usesCleartextTraffic="false"/);
    assert.doesNotMatch(manifest, /android:usesCleartextTraffic="true"/);
  }

  const appJson = JSON.parse(read('mobile/app.json'));
  const jsonBuildProps = (appJson.expo?.plugins || []).find(
    (p) => Array.isArray(p) && p[0] === 'expo-build-properties'
  );
  assert.equal(jsonBuildProps?.[1]?.android?.usesCleartextTraffic, false);

  const prevProfile = process.env.EAS_BUILD_PROFILE;
  const prevAppEnv = process.env.APP_ENV;
  const prevAllow = process.env.EXPO_PUBLIC_ALLOW_CLEARTEXT;
  delete process.env.EAS_BUILD_PROFILE;
  delete process.env.APP_ENV;
  delete process.env.EXPO_PUBLIC_ALLOW_CLEARTEXT;
  try {
    const appConfigFn = require('../mobile/app.config.js');
    const resolved = appConfigFn({ config: { plugins: [] } });
    const buildProps = resolved.plugins.find(
      (p) => Array.isArray(p) && p[0] === 'expo-build-properties'
    );
    assert.ok(buildProps, 'expo-build-properties plugin must be configured');
    assert.equal(buildProps[1].android.usesCleartextTraffic, false);
  } finally {
    if (prevProfile !== undefined) process.env.EAS_BUILD_PROFILE = prevProfile;
    if (prevAppEnv !== undefined) process.env.APP_ENV = prevAppEnv;
    if (prevAllow !== undefined) process.env.EXPO_PUBLIC_ALLOW_CLEARTEXT = prevAllow;
  }
});

test('[P1] sanitizeMediaUrl is exported cleanly and cart.api.js imports it from product.adapter', () => {
  assert.equal(typeof sanitizeMediaUrl, 'function');
  assert.equal(sanitizeMediaUrl('https://cdn.taca.vn/a.jpg'), 'https://cdn.taca.vn/a.jpg');
  assert.equal(sanitizeMediaUrl('javascript:alert(1)'), '');

  const cartApiSrc = read('mobile/src/features/cart/services/cart.api.js');
  assert.match(
    cartApiSrc,
    /import\s*\{\s*sanitizeMediaUrl\s*\}\s*from\s*'\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/shared\/utils\/adapters\/product\.adapter'/
  );
  // saveItemMeta must not overwrite existing image with empty string
  const saveItemMetaBlock = cartApiSrc.slice(
    cartApiSrc.indexOf('const saveItemMeta'),
    cartApiSrc.indexOf('const readMockCart')
  );
  assert.doesNotMatch(saveItemMetaBlock, /image:\s*meta\.image\s*\|\|\s*''/);
});

test('[P1] isBlockingCheckoutWarning allows sufficient STOCK_LOW while blocking real stock shortages', () => {
  assert.equal(
    isBlockingCheckoutWarning({
      code: 'STOCK_LOW',
      available_qty: 3,
      requested: 1,
    }),
    false
  );
  assert.equal(
    isBlockingCheckoutWarning({
      code: 'STOCK_LOW',
      available_qty: 0,
      requested: 1,
    }),
    true
  );
  assert.equal(
    isBlockingCheckoutWarning({
      code: 'STOCK_LOW',
      available_qty: 1,
      requested: 2,
    }),
    true
  );
  assert.equal(isBlockingCheckoutWarning({ code: 'ITEM_UNAVAILABLE' }), true);
  assert.equal(isBlockingCheckoutWarning({ type: 'PARCEL_DATA_MISSING' }), true);
  assert.equal(isBlockingCheckoutWarning({ code: 'INSUFFICIENT_STOCK' }), true);
});

test('[P1] sanitizeVnpayGatewayUrl permits strictly https URLs and rejects insecure/malicious schemes', () => {
  assert.equal(
    sanitizeVnpayGatewayUrl('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_Amount=100000'),
    'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_Amount=100000'
  );
  assert.equal(sanitizeVnpayGatewayUrl('http://sandbox.vnpayment.vn/pay'), '');
  assert.equal(sanitizeVnpayGatewayUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeVnpayGatewayUrl('taca://payment/result?status=SUCCESS'), '');
  assert.equal(sanitizeVnpayGatewayUrl('not-a-url'), '');
});

test('[P1] normalizeRemoteProductDetail avoids false OOS and excludes disabled SKU stock', () => {
  // Mixing OOS SKU (stock 0) + ACTIVE IN_STOCK SKU with null qty snapshot must stay IN_STOCK with null totalStock
  const mixed = normalizeRemoteProductDetail({
    product_id: 'prod-1',
    title: 'Áo thun Taca',
    status: 'ACTIVE',
    skus: [
      {
        sku_id: 'sku-oos',
        status: 'ACTIVE',
        price: 100000,
        stock_display: { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 },
      },
      {
        sku_id: 'sku-ok',
        status: 'ACTIVE',
        price: 100000,
        stock_display: { status: 'IN_STOCK', available_qty_snapshot: null },
      },
    ],
  });
  assert.equal(mixed.stock, null);
  assert.equal(mixed.stockStatus, 'IN_STOCK');

  // Disabled SKU stock must NOT be summed into product.stock; missing sku_id must stay empty string
  const withDisabled = normalizeRemoteProductDetail({
    product_id: 'prod-2',
    title: 'Quần jean Taca',
    status: 'ACTIVE',
    skus: [
      {
        sku_id: 'sku-active',
        status: 'ACTIVE',
        price: 200000,
        stock_display: { status: 'IN_STOCK', available_qty_snapshot: 12 },
      },
      {
        status: 'DISABLED',
        price: 200000,
        stock_display: { status: 'IN_STOCK', available_qty_snapshot: 50 },
      },
    ],
  });
  assert.equal(withDisabled.stock, 12);
  assert.equal(withDisabled.skus[1].id, '');
});

test('[P1/P2] syncGuestCartToServer caps synced quantity against existing server cart headroom (max 999)', async () => {
  const store = new Map();
  const mockStorage = {
    getJSON: async (k, fb) => (store.has(k) ? JSON.parse(store.get(k)) : fb),
    setJSON: async (k, v) => {
      store.set(k, JSON.stringify(v));
    },
    remove: async (k) => {
      store.delete(k);
    },
  };

  await addGuestCartItem(mockStorage, {
    productId: 'prod-1',
    skuId: 'sku-1',
    quantity: 20,
    meta: { name: 'Item 1', price: 50000 },
  });
  await addGuestCartItem(mockStorage, {
    productId: 'prod-2',
    skuId: 'sku-full',
    quantity: 5,
    meta: { name: 'Item Full', price: 50000 },
  });

  const addedCalls = [];
  const outcome = await syncGuestCartToServer({
    storage: mockStorage,
    ownerKey: 'user-cap-test',
    getCartApi: async () => ({
      items: [
        { skuId: 'sku-1', quantity: 990 },
        { skuId: 'sku-full', quantity: 999 },
      ],
    }),
    addItemApi: async (body) => {
      addedCalls.push(body);
    },
  });

  assert.equal(addedCalls.length, 1);
  assert.equal(addedCalls[0].skuId, 'sku-1');
  assert.equal(addedCalls[0].quantity, 9);
  assert.equal(outcome.syncedCount, 1);
  assert.equal(outcome.failedItems.length, 1);
  assert.equal(outcome.failedItems[0].code, 'CART_MAX_QUANTITY');
});

test('[P1] Source-level verification of Auth, Payment, Search, Shop, Reviews & Telemetry hardening', () => {
  // AuthLayout uses synchronous ref-backed clearPendingAuthActionIfGuest
  const authLayout = read('mobile/app/(auth)/_layout.jsx');
  assert.match(authLayout, /clearPendingAuthActionIfGuest/);
  assert.doesNotMatch(authLayout, /isAuthRef/);

  // changePassword strict DTO (no all_sessions)
  const authApi = read('mobile/src/features/auth/services/auth.api.js');
  const changePwBlock = authApi.slice(authApi.indexOf('changePassword:'), authApi.indexOf('signOut:'));
  assert.doesNotMatch(changePwBlock, /all_sessions/);

  // Account switch clears CHECKOUT_GROUP_RECOVERY
  const storageSrc = read('mobile/src/lib/storage.js');
  assert.match(storageSrc, /clearAccountCaches[\s\S]*CHECKOUT_GROUP_RECOVERY/);

  // Payment Result prevents 4s redirect loop & VNPAY SUCCESS deep-link spoofing
  const resultSrc = read('mobile/app/payment/result.jsx');
  assert.match(resultSrc, /requiresServerVerifyForVnpaySuccess/);
  assert.match(resultSrc, /Boolean\(paymentIdParam\)/);

  // VNPAY return routes complete web auth sessions
  assert.match(read('mobile/app/payment/vnpay-return.jsx'), /maybeCompleteAuthSession\(\)/);
  assert.match(read('mobile/app/payment/vnpay/return.jsx'), /maybeCompleteAuthSession\(\)/);

  // Shop categories reads all shop product queries instead of nonexistent 'ALL' sort key
  const shopSrc = read('mobile/app/shop/[id].jsx');
  assert.doesNotMatch(shopSrc, /queryKey:\s*\['shop',\s*'products',\s*resolvedShopId,\s*'ALL'\]/);

  // Reviews 409 recovery forces fresh fetch with staleTime: 0
  const reviewsSrc = read('mobile/app/account/reviews.jsx');
  assert.match(reviewsSrc, /fetchQuery\(\{[\s\S]*staleTime:\s*0/);

  // Search waits for category tree on slug & preserves page-1 facets
  const searchHookSrc = read('mobile/src/features/search/hooks/useMobileSearch.js');
  assert.match(searchHookSrc, /isWaitingForCategoryTree/);
  assert.match(searchHookSrc, /firstPage\?\.facets \?\? lastPage\?\.facets/);

  // 2D variant matrix resolves compatible sibling SKU instead of deadlocking
  const skuSheetSrc = read('mobile/src/features/products/components/SkuBottomSheet.jsx');
  assert.match(skuSheetSrc, /resolveNextVariantSelection/);
  assert.match(skuSheetSrc, /isOptionEverInStock/);

  // AuthProvider resets AI telemetry queue/deduper on logout & account switch
  const authProviderSrc = read('mobile/src/providers/AuthProvider.jsx');
  assert.match(authProviderSrc, /resetMobileTelemetryState\(\)/);
});
