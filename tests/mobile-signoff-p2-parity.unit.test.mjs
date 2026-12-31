import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readRepoFile = (relPath) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

const { resolveNotificationTarget } = await import('../shared/utils/notification-helpers.js');
const { normalizeVoucher: normalizeWebVoucher } = await import(
  '../apps/buyer/src/features/account/services/voucher.api.js'
);

describe('Mobile Production Sign-Off P2 & Web/Mobile Parity Fixes', () => {
  it('[PARITY-04] Buyer Web VnpayReturnPage refuses unverified vnp_ResponseCode=00, payment.api sends X-Request-ID & voucher.api formats PERCENT FREESHIP title', () => {
    const webReturn = readRepoFile('apps/buyer/src/features/payment/pages/VnpayReturnPage.jsx');
    assert.doesNotMatch(webReturn, /vnpResponseCode === '00' \? 'SUCCESS'/);
    assert.match(webReturn, /vnpResponseCode && vnpResponseCode !== '00' \? 'FAILED' : 'UNKNOWN'/);

    const webPaymentApi = readRepoFile('apps/buyer/src/features/payment/services/payment.api.js');
    assert.match(webPaymentApi, /'X-Request-ID':\s*createPaymentRequestId\(\)/);

    const freeshipPct = normalizeWebVoucher({
      voucher_id: 'v-fs-50',
      code: 'FS50',
      scope: 'FREESHIP',
      discount_type: 'PERCENT',
      value: 50,
    });
    assert.equal(freeshipPct.title, 'Giảm 50% phí vận chuyển');
  });

  it('[PARITY-10] resolveNotificationTarget routes VOUCHER and MARKETING cleanly on mobile', () => {
    assert.equal(
      resolveNotificationTarget({ reference: { type: 'VOUCHER' } }, { portal: 'mobile' }),
      '/account/vouchers'
    );
    assert.equal(
      resolveNotificationTarget({ category: 'MARKETING' }, { portal: 'mobile' }),
      '/(tabs)/deals'
    );
  });

  it('[P2-02..03 & PARITY-01..02] Address modal supports Android KAV height, postal_code, default deletion when >1 & bottom SafeArea', () => {
    const addrSrc = readRepoFile('mobile/app/account/addresses.jsx');
    assert.match(addrSrc, /behavior=\{Platform\.OS === 'ios' \? 'padding' : 'height'\}/);
    assert.match(addrSrc, /Mã bưu chính \(tùy chọn\)/);
    assert.match(addrSrc, /addresses\.length > 1 \?/);
    assert.doesNotMatch(addrSrc, /edges=\{\['top'\]\}/);

    const profileSrc = readRepoFile('mobile/app/account/profile.jsx');
    assert.doesNotMatch(profileSrc, /edges=\{\['top'\]\}/);
    assert.match(profileSrc, /setOtpCooldown\(60\)/);
    assert.match(profileSrc, /toBackendPhone\(phone\.trim\(\)\)/);

    const wishSrc = readRepoFile('mobile/app/account/wishlist.jsx');
    const followSrc = readRepoFile('mobile/app/account/following.jsx');
    assert.doesNotMatch(wishSrc, /edges=\{\['top'\]\}/);
    assert.doesNotMatch(followSrc, /edges=\{\['top'\]\}/);
  });

  it('[P2-04..09] Shop empty category CTA, Cart shop-guest guard, Checkout pre-preview placeholder & Voucher modal states', () => {
    const shopSrc = readRepoFile('mobile/app/shop/[id].jsx');
    assert.match(shopSrc, /Xem tất cả sản phẩm của Shop/);
    assert.match(shopSrc, /isRefetching \|\| isRefetchingShop \|\| isRefetchingVouchers/);

    const cartSrc = readRepoFile('mobile/app/(tabs)/cart.jsx');
    assert.match(cartSrc, /group\.shopId !== 'shop-guest'/);

    const checkoutSrc = readRepoFile('mobile/app/checkout.jsx');
    assert.match(checkoutSrc, /Chưa xác định/);
    assert.match(checkoutSrc, /isFetchingVouchers/);
    assert.match(checkoutSrc, /Không thể tải danh sách voucher/);
  });

  it('[P2-10..14 & PARITY-11..12] DOB ITEM_HEIGHT=44, Invoice notice colors, Account notif badge, Chat smart scroll & user.sub scope', () => {
    const dobSrc = readRepoFile('mobile/src/components/ui/DateOfBirthPickerModal.jsx');
    assert.match(dobSrc, /const ITEM_HEIGHT = 44;/);

    const orderDetailSrc = readRepoFile('mobile/app/account/order/[id].jsx');
    assert.match(orderDetailSrc, /invoiceNoticeType === 'success'/);
    assert.match(orderDetailSrc, /Hệ thống đang khởi tạo mã giao dịch VNPAY/);

    const accountSrc = readRepoFile('mobile/app/(tabs)/account.jsx');
    assert.match(accountSrc, /useUnreadNotificationCount/);

    const chatRoomSrc = readRepoFile('mobile/app/messages/[id].jsx');
    assert.match(chatRoomSrc, /isNearBottomRef/);
    assert.match(chatRoomSrc, /cachePolicy="memory-disk"/);

    const orderApiSrc = readRepoFile('mobile/src/features/orders/services/order.api.js');
    assert.match(orderApiSrc, /currentUser\?\.sub/);
  });

  it('[FINAL-POLISH] Account uses valid bg-taca-sale token, PDP/SKU pass sku.status, write-review uses safeGoBack, sticky checkout bar & URL encoding', () => {
    const accountSrc = readRepoFile('mobile/app/(tabs)/account.jsx');
    assert.doesNotMatch(accountSrc, /bg-taca-danger/);
    assert.match(accountSrc, /bg-taca-sale/);

    const skuSheetSrc = readRepoFile('mobile/src/features/products/components/SkuBottomSheet.jsx');
    assert.match(skuSheetSrc, /status:\s*matchedSku\?\.status/);

    const pdpHookSrc = readRepoFile('mobile/src/features/products/hooks/useMobileProductDetail.js');
    assert.match(pdpHookSrc, /status:\s*matchedSku\?\.status/);

    const writeReviewSrc = readRepoFile('mobile/app/account/write-review.jsx');
    assert.doesNotMatch(writeReviewSrc, /onPress=\{\(\) => router\.back\(\)\}/);

    const cartSrc = readRepoFile('mobile/app/(tabs)/cart.jsx');
    assert.match(cartSrc, /window\.confirm\(confirmText\)/);

    const notifSrc = readRepoFile('mobile/app/notifications.jsx');
    assert.doesNotMatch(notifSrc, /edges=\{\['top'\]\}/);

    const favApiSrc = readRepoFile('mobile/src/features/products/services/favorites.api.js');
    assert.match(favApiSrc, /encodeURIComponent\(id\)/);
  });
});
