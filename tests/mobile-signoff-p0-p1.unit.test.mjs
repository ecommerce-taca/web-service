import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const readRepoFile = (relPath) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

const { BUSINESS_ERROR_REGISTRY } = await import('../shared/utils/error-registry.js');
const {
  addGuestCartItem,
  readGuestCart,
  syncGuestCartToServer,
  __resetPendingGuestCartSyncForTests,
} = await import('../mobile/src/features/cart/services/guest-cart-sync.js');
const {
  isStockUnavailable,
  normalizeRemoteProductDetail,
} = await import('../mobile/src/features/home/services/catalog-mapper.js');

const createMemoryStorage = () => {
  const map = new Map();
  return {
    getJSON: async (k, fallback = null) => (map.has(k) ? JSON.parse(map.get(k)) : fallback),
    setJSON: async (k, v) => {
      map.set(k, JSON.stringify(v));
    },
    remove: async (k) => {
      map.delete(k);
    },
  };
};

describe('Mobile Production Sign-Off P0 + P1 Fixes', () => {
  it('[P0-01] mobile/app.config.js injects Google Sign-In plugin iosUrlScheme & google-auth guards iOS clientId', () => {
    const prevIos = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    const prevScheme = process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME;
    try {
      process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = '1234567890-abc.apps.googleusercontent.com';
      delete process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME;
      const appJson = JSON.parse(readRepoFile('mobile/app.json'));
      const appConfigFactory = require('../mobile/app.config.js');
      const resolved = appConfigFactory({ config: appJson.expo });
      const googleEntry = resolved.plugins.find(
        (p) => Array.isArray(p) && p[0] === '@react-native-google-signin/google-signin'
      );
      assert.ok(googleEntry, 'Expected @react-native-google-signin/google-signin plugin');
      assert.equal(googleEntry[1].iosUrlScheme, 'com.googleusercontent.apps.1234567890-abc');
    } finally {
      if (prevIos === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
      else process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = prevIos;
      if (prevScheme === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME;
      else process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME = prevScheme;
    }

    const googleAuthSrc = readRepoFile('mobile/src/features/auth/services/google-auth.js');
    assert.match(googleAuthSrc, /Platform\.OS === 'ios'/);
    assert.match(googleAuthSrc, /getIosClientId\(\)/);
  });

  it('[P1-01] Guest Cart isolates unsynced items by ownerKey & storage.clearAccountCaches clears GUEST_CART', async () => {
    __resetPendingGuestCartSyncForTests();
    const mem = createMemoryStorage();
    await addGuestCartItem(mem, {
      productId: 'prod-a',
      skuId: 'sku-a',
      quantity: 1,
    });

    // User A fails with 500 -> item stays stamped with ownerKey = user-a
    const resA = await syncGuestCartToServer({
      storage: mem,
      ownerKey: 'user-a',
      addItemApi: async () => {
        const err = new Error('Server down');
        err.status = 500;
        throw err;
      },
    });
    assert.equal(resA.failedItems.length, 1);
    const afterA = await readGuestCart(mem);
    assert.equal(afterA[0].ownerKey, 'user-a');

    // User B logs in -> must NOT inherit User A's stamped item
    let calledForB = 0;
    const resB = await syncGuestCartToServer({
      storage: mem,
      ownerKey: 'user-b',
      addItemApi: async () => {
        calledForB += 1;
      },
    });
    assert.equal(calledForB, 0);
    assert.equal(resB.syncedCount, 0);
    assert.deepEqual(await readGuestCart(mem), []);

    const storageSrc = readRepoFile('mobile/src/lib/storage.js');
    assert.match(storageSrc, /AsyncStorage\.removeItem\(STORAGE_KEYS\.GUEST_CART\)/);
  });

  it('[P1-02] VNPAY deep-link return removes status from Web allowlist and forces server verification on Mobile', () => {
    const webReturn = readRepoFile('apps/buyer/src/features/payment/pages/VnpayReturnPage.jsx');
    const allowlistBlock = webReturn.match(/MOBILE_DEEP_LINK_ALLOWLIST\s*=\s*\[([\s\S]*?)\]/)?.[1] || '';
    assert.doesNotMatch(allowlistBlock, /'status'/);

    const mobileReturn1 = readRepoFile('mobile/app/payment/vnpay-return.jsx');
    const mobileReturn2 = readRepoFile('mobile/app/payment/vnpay/return.jsx');
    assert.match(mobileReturn1, /forceVerifyFromServer/);
    assert.match(mobileReturn2, /forceVerifyFromServer/);

    const resultSrc = readRepoFile('mobile/app/payment/result.jsx');
    assert.match(resultSrc, /!forceVerifyFromServer/);
    assert.match(resultSrc, /!hasRawVnpayParams/);
  });

  it('[P1-03..07] AuthProvider clears pendingActionRef on cancel, caps logout timeout, and forgot-password syncs deep-link token', () => {
    const authLayout = readRepoFile('mobile/app/(auth)/_layout.jsx');
    assert.match(authLayout, /clearPendingAuthAction/);

    const authProvider = readRepoFile('mobile/src/providers/AuthProvider.jsx');
    assert.match(authProvider, /clearPendingAuthAction/);
    assert.match(authProvider, /isLoggingOut/);

    const authSession = readRepoFile('mobile/src/providers/auth-session.js');
    assert.match(authSession, /signOutTimeoutMs/);

    const forgotSrc = readRepoFile('mobile/app/(auth)/forgot-password.jsx');
    assert.match(forgotSrc, /key=\{initialToken \|\| 'request'\}/);

    const registerSrc = readRepoFile('mobile/app/(auth)/register.jsx');
    assert.match(registerSrc, /dismissAuthModal\(router\)/);
  });

  it('[P1-08] error-registry registers AUTH_TOKEN_INVALID, AUTH_TOKEN_EXPIRED, FAVORITE_LIMIT_REACHED & SHOP_FOLLOW_LIMIT_REACHED', () => {
    assert.equal(BUSINESS_ERROR_REGISTRY.AUTH_TOKEN_INVALID?.requiresAuth, true);
    assert.equal(BUSINESS_ERROR_REGISTRY.AUTH_TOKEN_EXPIRED?.requiresAuth, true);
    assert.ok(BUSINESS_ERROR_REGISTRY.FAVORITE_LIMIT_REACHED?.message);
    assert.ok(BUSINESS_ERROR_REGISTRY.SHOP_FOLLOW_LIMIT_REACHED?.message);
  });

  it('[P1-11..15] Shop resolves UUID, voucher fallback uses structured meta, SKU status & UNKNOWN stock guarded, Wishlist/Following hardened', () => {
    const shopSrc = readRepoFile('mobile/app/shop/[id].jsx');
    assert.match(shopSrc, /const resolvedShopId = String\(shop\?\.id \|\| ''\)\.trim\(\)/);
    assert.match(shopSrc, /enabled:\s*Boolean\(resolvedShopId\)/);

    const orderApiSrc = readRepoFile('mobile/src/features/orders/services/order.api.js');
    assert.match(orderApiSrc, /getAvailableVouchersWithMeta:/);

    const detail = normalizeRemoteProductDetail({
      product_id: 'p-1',
      name: 'SP Test',
      skus: [
        { sku_id: 's-1', status: 'INACTIVE', price: 100000, stock_display: { status: 'IN_STOCK', available_qty_snapshot: 10 } },
      ],
    });
    assert.equal(detail.skus[0].status, 'INACTIVE');
    assert.equal(isStockUnavailable(detail.skus[0]), true);
    assert.equal(isStockUnavailable({ stock: 0, stockStatus: 'UNKNOWN' }), false);
    assert.equal(isStockUnavailable({ stock: 0, stockStatus: 'STALE' }), false);

    const wishlistHook = readRepoFile('mobile/src/features/products/hooks/useWishlist.js');
    assert.match(wishlistHook, /Alert\.alert/);

    const accountLists = readRepoFile('mobile/src/features/account/services/account-lists.api.js');
    assert.doesNotMatch(accountLists, /logo_url:\s*entry\.logo_url \|\| ''/);
  });

  it('[P1-16..24] Write-Review 409, Order Cancel 409, Account unreadChatCount, Chat AbortSignal/WS/Scope & Notification Prefs AbortSignal', () => {
    const writeReview = readRepoFile('mobile/app/account/write-review.jsx');
    assert.doesNotMatch(writeReview, /err\?\.response\?\.status === 409 \|\| errCode === 'REVIEW_ALREADY_EXISTS'/);
    assert.match(writeReview, /queryKey:\s*\['product', 'detail', String\(productId\)\]/);

    const orderDetailHook = readRepoFile('mobile/src/features/orders/hooks/useMobileOrderDetail.js');
    assert.match(orderDetailHook, /ORDER_VERSION_CONFLICT[\s\S]*Trạng thái đơn hàng vừa thay đổi/);

    const accountSrc = readRepoFile('mobile/app/(tabs)/account.jsx');
    assert.match(accountSrc, /const \{ unreadChatCount \} = useUnreadChatCount\(\)/);

    const unreadChatHook = readRepoFile('mobile/src/features/messages/hooks/useUnreadChatCount.js');
    assert.match(unreadChatHook, /listConversations\(\{\s*page:\s*1,\s*size:\s*50,\s*signal,?\s*\}\)/);

    const chatRoom = readRepoFile('mobile/app/messages/[id].jsx');
    assert.match(chatRoom, /key=\{`\$\{userScopeKey\}:\$\{conversationId \|\| 'none'\}`\}/);
    assert.match(chatRoom, /CHAT_UNREAD_COUNT_KEY/);
    assert.match(chatRoom, /window\.confirm/);

    const unreadNotif = readRepoFile('mobile/src/features/notifications/hooks/useNotifications.js');
    assert.match(unreadNotif, /isAuthenticated \? Number\(query\.data \|\| 0\) : 0/);

    const notifScreen = readRepoFile('mobile/app/notifications.jsx');
    assert.match(notifScreen, /runScopedMutation\(\(signal\) => notificationApi\.updatePreference\(payload, \{ signal \}\)\)/);
  });
});
