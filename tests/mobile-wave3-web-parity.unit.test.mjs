import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  __resetPendingGuestCartSyncForTests,
  addGuestCartItem,
  readGuestCart,
  removeGuestCartItem,
  syncGuestCartToServer,
  updateGuestCartItemQuantity,
} from '../mobile/src/features/cart/services/guest-cart-sync.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const createMemoryStorage = () => {
  const store = new Map();
  return {
    getJSON: async (key, fallback = null) =>
      store.has(key) ? JSON.parse(store.get(key)) : fallback,
    setJSON: async (key, value) => {
      store.set(key, JSON.stringify(value));
    },
    remove: async (key) => {
      store.delete(key);
    },
  };
};

test('[PARITY-GAP-02] Mobile Guest Cart CRUD deduplicates SKU, caps qty at 999, updates and removes cleanly', async () => {
  const storage = createMemoryStorage();
  await addGuestCartItem(storage, {
    productId: 'prod-1',
    skuId: 'sku-1',
    quantity: 2,
    meta: { name: 'Tai nghe', price: 500000 },
  });
  const afterMerge = await addGuestCartItem(storage, {
    productId: 'prod-1',
    skuId: 'sku-1',
    quantity: 999,
  });
  assert.equal(afterMerge.items.length, 1);
  assert.equal(afterMerge.items[0].quantity, 999);

  const afterUpdate = await updateGuestCartItemQuantity(
    storage,
    afterMerge.items[0].itemId,
    3
  );
  assert.equal(afterUpdate.items[0].quantity, 3);

  const afterRemove = await removeGuestCartItem(storage, afterMerge.items[0].itemId);
  assert.equal(afterRemove.items.length, 0);
});

test('[PARITY-GAP-02] Guest -> Auth Sync deduplicates concurrent sync calls (single-flight) and preserves Idempotency-Key on partial failure', async () => {
  __resetPendingGuestCartSyncForTests();
  const storage = createMemoryStorage();

  await addGuestCartItem(storage, { productId: 'p1', skuId: 's1', quantity: 1 });
  await addGuestCartItem(storage, { productId: 'p2', skuId: 's2', quantity: 2 });

  const calls = [];
  let failSecondOnce = true;

  const addItemApi = async (payload, options) => {
    calls.push({ payload, idempotencyKey: options.idempotencyKey });
    await new Promise((r) => setTimeout(r, 15));
    if (payload.productId === 'p2' && failSecondOnce) {
      failSecondOnce = false;
      const err = new Error('Network error');
      err.status = 503;
      throw err;
    }
    return { ok: true };
  };

  // Fire 2 concurrent syncs for same user -> must share single-flight promise
  const [resA, resB] = await Promise.all([
    syncGuestCartToServer({ storage, ownerKey: 'user-A', addItemApi }),
    syncGuestCartToServer({ storage, ownerKey: 'user-A', addItemApi }),
  ]);

  assert.equal(resA, resB);
  assert.equal(resA.syncedCount, 1);
  assert.equal(resA.failedItems.length, 1);
  assert.equal(calls.length, 2, 'Concurrent syncs must not duplicate POST /cart/items');

  const remainingBeforeRetry = await readGuestCart(storage);
  assert.equal(remainingBeforeRetry.length, 1);
  assert.equal(remainingBeforeRetry[0].product_id, 'p2');
  const firstAttemptKeyForP2 = calls[1].idempotencyKey;

  // Retry sync -> p1 is NOT resent; p2 reuses the exact same Idempotency-Key
  const retryRes = await syncGuestCartToServer({
    storage,
    ownerKey: 'user-A',
    addItemApi,
  });
  assert.equal(retryRes.syncedCount, 1);
  assert.equal(retryRes.failedItems.length, 0);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].payload.productId, 'p2');
  assert.equal(calls[2].idempotencyKey, firstAttemptKeyForP2);
  assert.equal((await readGuestCart(storage)).length, 0);
});

test('[PARITY-GAP-01] Google Sign-In SDK & Link Google wired across Mobile Auth and Profile', () => {
  const pkg = JSON.parse(read('mobile/package.json'));
  assert.ok(
    pkg.dependencies['@react-native-google-signin/google-signin'],
    'Expected @react-native-google-signin/google-signin in mobile/package.json'
  );
  assert.match(read('mobile/src/features/auth/services/google-auth.js'), /requestGoogleIdToken/);
  assert.match(
    read('mobile/src/features/auth/services/auth.api.js'),
    /\/auth\/identities\/google\/link/
  );
  assert.match(read('mobile/src/providers/AuthProvider.jsx'), /loginWithGoogle/);
  assert.match(read('mobile/app/(auth)/login.jsx'), /Tiếp tục với Google/);
  assert.match(read('mobile/app/(auth)/register.jsx'), /Đăng ký nhanh với Google/);
  assert.match(read('mobile/app/account/profile.jsx'), /Liên kết tài khoản Google/);
});

test('[PARITY-GAP-03..11 & BE/INFRA-07] Orders actions, Vouchers redemptions/fallback, Shop categories, Chat badge/lightbox, Reviews tab & Docker hygiene', () => {
  const ordersSrc = read('mobile/app/(tabs)/orders.jsx');
  assert.match(ordersSrc, /Đơn hàng #\$\{order\.orderNumber\}/);
  assert.match(ordersSrc, /const showPayVnpay = canPayOrderWithVnpay\(order\)/);
  assert.match(ordersSrc, /const showReview = isDeliveredStatus\(order\.status\)/);

  assert.match(read('mobile/src/features/orders/services/order.api.js'), /degradedFreeshipFallback/);
  assert.match(read('mobile/src/features/orders/services/order.api.js'), /\/vouchers\/redemptions/);
  assert.match(read('mobile/app/checkout.jsx'), /degradedFreeshipFallback/);
  assert.match(read('mobile/app/account/vouchers.jsx'), /VOUCHER_TABS/);

  assert.match(read('mobile/app/shop/[id].jsx'), /selectedCategoryId/);
  assert.match(read('mobile/app/(tabs)/index.jsx'), /unreadChatCount/);
  assert.match(read('mobile/app/messages/[id].jsx'), /lightboxImageUrl/);
  assert.match(read('mobile/app/account/reviews.jsx'), /Chờ đánh giá/);
  assert.match(read('mobile/app/account/reviews.jsx'), /Phản hồi từ gian hàng/);

  assert.match(read('mobile/Dockerfile'), /USER node/);
  assert.match(read('mobile/.gitignore'), /^\.env$/m);
});
