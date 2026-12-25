import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('[MOB-P2-01..07] UI primitives contrast, SafeArea/Keyboard, DOB picker, Register strength & A11y', () => {
  // P2-01: Badge supports textClassName and brand variant; Home & Shop pass text-white
  const badgeSrc = readRepoFile('mobile/src/components/ui/Badge.jsx');
  assert.match(badgeSrc, /textClassName = ''/);
  assert.match(badgeSrc, /brand:/);

  const homeSrc = readRepoFile('mobile/app/(tabs)/index.jsx');
  assert.match(homeSrc, /textClassName="text-white"/);
  assert.doesNotMatch(homeSrc, /SIÊU SALE 12\.12/);
  assert.doesNotMatch(homeSrc, />TP\.HCM</);

  const shopSrc = readRepoFile('mobile/app/shop/[id].jsx');
  assert.match(shopSrc, /textClassName="text-white"/);
  assert.match(shopSrc, /shop\.logo_url/);
  assert.doesNotMatch(shopSrc, /shop\.location \|\| 'TP\.HCM'/);

  // P2-02: KeyboardAvoidingView & bottom SafeAreaView on key screens/modals
  const verifySrc = readRepoFile('mobile/app/(auth)/verify-email.jsx');
  assert.match(verifySrc, /KeyboardAvoidingView/);

  const filterSheetSrc = readRepoFile('mobile/src/features/search/components/FilterBottomSheet.jsx');
  assert.match(filterSheetSrc, /KeyboardAvoidingView/);
  assert.match(filterSheetSrc, /edges=\{\['bottom'\]\}/);

  const skuSheetSrc = readRepoFile('mobile/src/features/products/components/SkuBottomSheet.jsx');
  assert.match(skuSheetSrc, /edges=\{\['bottom'\]\}/);

  // P2-05: DateOfBirthPickerModal fixes month highlight & non-overlapping decades
  const dobSrc = readRepoFile('mobile/src/components/ui/DateOfBirthPickerModal.jsx');
  assert.match(dobSrc, /selectedValue=\{effectiveMonth\}/);
  assert.match(dobSrc, /min: 2000, max: 2009/);
  assert.match(dobSrc, /min: 1990, max: 1999/);

  // P2-06: register.jsx aligns password strength bar to >=12 requirement
  const registerSrc = readRepoFile('mobile/app/(auth)/register.jsx');
  assert.match(registerSrc, /if \(pwd\.length < 12\)/);

  // P2-07: Button sm hitSlop & Input/StateViews A11y
  const buttonSrc = readRepoFile('mobile/src/components/ui/Button.jsx');
  assert.match(buttonSrc, /accessibilityState=/);
  assert.match(buttonSrc, /hitSlop=/);

  const pdpSrc = readRepoFile('mobile/app/product/[id].jsx');
  assert.match(pdpSrc, /useWindowDimensions/);
  assert.match(pdpSrc, /actionToast\.type === 'error' \?[\s\S]*<AlertCircle/);
  assert.doesNotMatch(pdpSrc, /Giao nhanh 2H/);
});

test('[MOB-NATIVE & UX] Clipboard, Native PDF FileSystem/Sharing, Checkout/Order/Payment/Chat/Reviews UX', () => {
  // Native packages installed & plugin configured
  const pkg = JSON.parse(readRepoFile('mobile/package.json'));
  assert.ok(pkg.dependencies['expo-clipboard']);
  assert.ok(pkg.dependencies['expo-file-system']);
  assert.ok(pkg.dependencies['expo-sharing']);

  const appJson = JSON.parse(readRepoFile('mobile/app.json'));
  assert.ok(appJson.expo.plugins.includes('expo-sharing'));

  // Order detail uses expo-clipboard, loading spinner on Chat shop, bottom safe area
  const orderDetailSrc = readRepoFile('mobile/app/account/order/[id].jsx');
  assert.match(orderDetailSrc, /import \* as Clipboard from 'expo-clipboard'/);
  assert.match(orderDetailSrc, /Clipboard\.setStringAsync/);
  assert.match(orderDetailSrc, /edges=\{\['top', 'bottom'\]\}/);
  assert.match(orderDetailSrc, /openingChat \? \([\s\S]*<ActivityIndicator/);

  // useMobileOrderDetail saves & shares PDF via expo-file-system + expo-sharing & handles 409/partial reorder
  const orderHookSrc = readRepoFile('mobile/src/features/orders/hooks/useMobileOrderDetail.js');
  assert.match(orderHookSrc, /expo-file-system/);
  assert.match(orderHookSrc, /expo-sharing/);
  assert.match(orderHookSrc, /ORDER_CANCEL_NOT_ALLOWED/);
  assert.match(orderHookSrc, /failedCount > 0/);

  // Vouchers uses expo-clipboard
  const vouchersSrc = readRepoFile('mobile/app/account/vouchers.jsx');
  assert.match(vouchersSrc, /Clipboard\.setStringAsync/);

  // Account confirms logout & removes dead Phase 5 notice
  const accountSrc = readRepoFile('mobile/app/(tabs)/account.jsx');
  assert.match(accountSrc, /Alert\.alert\(/);
  assert.doesNotMatch(accountSrc, /Phase 5/);

  // Checkout handles cartError & auto-refetches preview on 409 price change
  const checkoutSrc = readRepoFile('mobile/app/checkout.jsx');
  assert.match(checkoutSrc, /if \(isCartError\)/);
  assert.match(checkoutSrc, /edges=\{\['top', 'bottom'\]\}/);
  const checkoutHookSrc = readRepoFile('mobile/src/features/orders/hooks/useMobileCheckout.js');
  assert.match(checkoutHookSrc, /CHECKOUT_PRICE_CHANGED/);

  // Payment result uses ScrollView, stops on 404, invalidates orders, hides raw UUID
  const resultSrc = readRepoFile('mobile/app/payment/result.jsx');
  assert.match(resultSrc, /<ScrollView/);
  assert.match(resultSrc, /err\?\.response\?\.status === 404/);
  assert.match(resultSrc, /UUID_REGEX/);

  // Chat validates http(s) URL before Linking.openURL, adds ListEmptyComponent, closes blob
  const chatRoomSrc = readRepoFile('mobile/app/messages/[id].jsx');
  assert.match(chatRoomSrc, /ListEmptyComponent=/);
  assert.match(chatRoomSrc, /\^https\?:\\\/\\\//);
  const msgApiSrc = readRepoFile('mobile/src/features/messages/services/message.api.js');
  assert.match(msgApiSrc, /blob\?\.close/);

  // Reviews & Write-review UX
  const reviewsSrc = readRepoFile('mobile/app/account/reviews.jsx');
  assert.match(reviewsSrc, /router\.push\(`\/product\/\$\{review\.product_id\}`\)/);
  const writeReviewSrc = readRepoFile('mobile/app/account/write-review.jsx');
  assert.match(writeReviewSrc, /if \(!orderId \|\| !productId \|\| !skuId\)/);
  assert.match(writeReviewSrc, /maxLength=\{REVIEW_COMMENT_MAX_LENGTH\}/);

  // Cart invalidates on 404 & clears CART_ID when empty
  const useCartSrc = readRepoFile('mobile/src/features/cart/hooks/useCart.js');
  assert.match(useCartSrc, /CART_ITEM_NOT_FOUND/);
  const cartApiSrc = readRepoFile('mobile/src/features/cart/services/cart.api.js');
  assert.match(cartApiSrc, /appStorage\.remove\(STORAGE_KEYS\.CART_ID\)/);
});

test('[DOC-DRIFT] All 4 API service specs match live BE contracts', () => {
  const notifDoc = readRepoFile('docs/api/services/notification.md');
  assert.match(notifDoc, /`read_status`/);
  assert.match(notifDoc, /"read": false/);
  assert.doesNotMatch(notifDoc, /"preferences": \[/);

  const searchDoc = readRepoFile('docs/api/services/search.md');
  assert.match(searchDoc, /`limit`: Số gợi ý/);
  assert.match(searchDoc, /Không gửi `in_stock`/);

  const ratingDoc = readRepoFile('docs/api/services/rating-comment.md');
  assert.match(ratingDoc, /"reviews": \[/);
  assert.match(ratingDoc, /"display_name":/);

  const orderDoc = readRepoFile('docs/api/services/order-commerce.md');
  assert.match(orderDoc, /`CONFIRMED`, `PROCESSING`/);
});
