import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildSearchQueryParams } from '../mobile/src/features/home/services/catalog-mapper.js';
import { resolveNotificationTarget } from '../shared/utils/notification-helpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('[MOB-P1-01..08] Auth, Profile, Address, Wishlist & Following P1 fixes', () => {
  // P1-01: verifyEmail clears pendingVerificationAccessToken only AFTER POST resolves
  const authApiSrc = readRepoFile('mobile/src/features/auth/services/auth.api.js');
  const postIdx = authApiSrc.indexOf("apiClient.post('/auth/email/verify'");
  const clearIdx = authApiSrc.indexOf('pendingVerificationAccessToken = null;', postIdx);
  assert.ok(postIdx > -1 && clearIdx > postIdx, 'pendingVerificationAccessToken must clear after verify POST resolves');

  // P1-02 & P1-05: addresses.jsx has no nested Modal, checks 20-limit in openCreateForm & validates VN phone
  const addrSrc = readRepoFile('mobile/app/account/addresses.jsx');
  const modalMatches = addrSrc.match(/<Modal\b/g) || [];
  assert.equal(modalMatches.length, 1, 'addresses.jsx must not nest a second <Modal>');
  assert.match(addrSrc, /isValidVietnamesePhone\(form\.phone\.trim\(\)\)/);
  assert.match(addrSrc, /addresses\.length >= 20/);
  assert.match(addrSrc, /if \(!isAuthenticated\)/);

  // P1-03: Auth navigation avoids duplicate [login, login] stack
  const loginSrc = readRepoFile('mobile/app/(auth)/login.jsx');
  const forgotSrc = readRepoFile('mobile/app/(auth)/forgot-password.jsx');
  const verifySrc = readRepoFile('mobile/app/(auth)/verify-email.jsx');
  assert.match(loginSrc, /router\.dismissAll|dismissAuthModal/);
  assert.match(forgotSrc, /router\.dismissTo/);
  assert.match(verifySrc, /router\.dismissTo/);

  // P1-04 & P1-08: profile.jsx guards !isAuthenticated & resyncs getCurrentUser after OTP
  const profileSrc = readRepoFile('mobile/app/account/profile.jsx');
  assert.match(profileSrc, /if \(!isAuthenticated\)/);
  assert.match(profileSrc, /const freshUser = await authApi\.getCurrentUser\(\)\.catch\(\(\) => null\)/);

  // P1-06: wishlist.jsx removes setTimeout(300) & useWishlist invalidates wishlist-products
  const wishSrc = readRepoFile('mobile/app/account/wishlist.jsx');
  assert.doesNotMatch(wishSrc, /setTimeout\(/);
  assert.match(wishSrc, /enabled:\s*isAuthenticated/);
  const useWishSrc = readRepoFile('mobile/src/features/products/hooks/useWishlist.js');
  assert.match(useWishSrc, /\['account', 'wishlist-products', userScopeKey\]/);

  // P1-07: following.jsx handles unfollow onError & invalidates shop profile
  const followSrc = readRepoFile('mobile/app/account/following.jsx');
  assert.match(followSrc, /onError:/);
  assert.match(followSrc, /\['shop', 'profile', String\(shopId\)\]/);
  assert.match(followSrc, /enabled:\s*isAuthenticated/);
});

test('[MOB-P1-09..16] Catalog, Search, PDP, Shop & Reviews P1 fixes', () => {
  // P1-09 & P1-14: catalog.api.js returns total/page/size for reviews & routes filters to /products/search
  const catalogApiSrc = readRepoFile('mobile/src/features/home/services/catalog.api.js');
  assert.match(catalogApiSrc, /total:\s*Number\(response\?\.meta\?\.total/);
  assert.match(catalogApiSrc, /getShopProductsPage:/);
  assert.match(catalogApiSrc, /hasCategory \|\|\s*hasShopId/);

  // P1-11 & P1-14: buildSearchQueryParams supports shop_id and attribute[key]
  const qParams = buildSearchQueryParams({
    shopId: 'shop-123',
    category: 'cat-1',
    attributes: { color: 'Đen', ram: '16GB' },
    sort: 'relevance',
    page: 1,
    size: 20,
  });
  assert.equal(qParams.shop_id, 'shop-123');
  assert.equal(qParams.category_id, 'cat-1');
  assert.equal(qParams['attribute[color]'], 'Đen');
  assert.equal(qParams['attribute[ram]'], '16GB');

  // P1-10, P1-11, P1-15: shop/[id].jsx infinite pagination, ErrorState, shopId search, live voucher guard
  const shopSrc = readRepoFile('mobile/app/shop/[id].jsx');
  assert.match(shopSrc, /useInfiniteQuery/);
  assert.match(shopSrc, /isProductsError/);
  assert.match(shopSrc, /shopId:\s*String\(shop\?\.id \|\| shopId \|\| ''\)/);
  assert.match(shopSrc, /if \(!isMockMode\(\)\)/);

  // P1-12 & P1-13: SkuBottomSheet case-insensitive matching & partitionProductAttributes + PDP stock/discount
  const skuSrc = readRepoFile('mobile/src/features/products/components/SkuBottomSheet.jsx');
  assert.match(skuSrc, /export const partitionProductAttributes/);
  assert.match(skuSrc, /getAttrValueCaseInsensitive/);
  const pdpSrc = readRepoFile('mobile/app/product/[id].jsx');
  assert.match(pdpSrc, /formatStockLabel\(/);
  assert.match(pdpSrc, /activeDiscountPercent/);
  assert.match(pdpSrc, /specAttributes\.length > 0/);

  // P1-16: Reviews invalidate PDP caches and read the server-side account list
  const accListSrc = readRepoFile('mobile/src/features/account/services/account-lists.api.js');
  assert.match(accListSrc, /apiClient\.get\('\/users\/me\/reviews'/);
  const revSrc = readRepoFile('mobile/app/account/reviews.jsx');
  assert.match(revSrc, /\['product', 'reviews'\]/);
});

test('[MOB-P1-17..25] Cart, Checkout, VNPAY, Chat & Notifications P1 fixes', () => {
  // P1-17: AMBIGUOUS_CODE re-validates with shop_id & maps reason messages
  const orderApiSrc = readRepoFile('mobile/src/features/orders/services/order.api.js');
  assert.match(orderApiSrc, /shop_id:\s*cleanShopId/);
  assert.match(orderApiSrc, /MIN_ORDER_NOT_MET/);
  const checkoutHookSrc = readRepoFile('mobile/src/features/orders/hooks/useMobileCheckout.js');
  assert.match(checkoutHookSrc, /handleSelectVoucherCandidate/);

  // P1-18: payment/result.jsx handles PENDING_COD, REFUNDED, PARTIALLY_REFUNDED, PAID, CANCELLED
  const resultSrc = readRepoFile('mobile/app/payment/result.jsx');
  assert.match(resultSrc, /PENDING_COD/);
  assert.match(resultSrc, /PARTIALLY_REFUNDED/);
  assert.match(resultSrc, /CANCELLED/);

  // P1-19: vnpay.jsx stops polling when expired with bounded backoff
  const vnpaySrc = readRepoFile('mobile/app/payment/vnpay.jsx');
  assert.match(vnpaySrc, /expMs <= Date\.now\(\)/);
  assert.match(vnpaySrc, /pollAttemptsRef/);

  // P1-20: Cart addItem preserves Idempotency-Key & sync busyItemIdsRef lock
  const pdpHookSrc = readRepoFile('mobile/src/features/products/hooks/useMobileProductDetail.js');
  assert.match(pdpHookSrc, /addIdempotencyRef/);
  assert.match(pdpHookSrc, /addingToCartRef/);
  const cartSrc = readRepoFile('mobile/app/(tabs)/cart.jsx');
  assert.match(cartSrc, /busyItemIdsRef/);

  // P1-21: SHIPMENT notification deep-link never passes shipment_id as orderId
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'SHIPMENT', id: 'shp-123' } }, { portal: 'mobile' }),
    '/(tabs)/orders'
  );
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'SHIPMENT', id: 'shp-123' } }, { portal: 'buyer' }),
    '/account/orders'
  );
  assert.equal(
    resolveNotificationTarget({ reference: { type: 'ORDER', id: 'ord-123' } }, { portal: 'mobile' }),
    '/account/order/ord-123'
  );

  // P1-22, P1-23, P1-04: messages/[id].jsx read-only guard, 409 editingMsg reset, !user guard
  const chatRoomSrc = readRepoFile('mobile/app/messages/[id].jsx');
  assert.match(chatRoomSrc, /!isReadOnly && isMine && !item\.deleted/);
  assert.match(chatRoomSrc, /if \(editingMsg\) \{\s*setEditingMsg\(null\);/);
  assert.match(chatRoomSrc, /if \(!user\)/);

  // P1-24 & P1-04: notifications.jsx auth guard & Preferences ErrorState
  const notifSrc = readRepoFile('mobile/app/notifications.jsx');
  assert.match(notifSrc, /if \(!isAuthenticated\)/);
  assert.match(notifSrc, /isPrefsError/);

  // P1-25: messages/index.jsx stable WS effect & context.label client search
  const chatInboxSrc = readRepoFile('mobile/app/messages/index.jsx');
  assert.match(chatInboxSrc, /debouncedSearchRef/);
  assert.match(chatInboxSrc, /c\.context\?\.label/);
});
