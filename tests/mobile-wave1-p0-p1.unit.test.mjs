import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MessageWsClient } from '../shared/utils/message-ws.client.js';
import { getSafeErrorMessage } from '../shared/utils/error-normalizer.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('[P0-01] PaymentResultScreen declares checkoutGroupId before status (no TDZ crash) and registers alias routes', () => {
  const resultSrc = read('mobile/app/payment/result.jsx');
  const declIdx = resultSrc.indexOf('const checkoutGroupId =');
  const statusIdx = resultSrc.indexOf('const status = hasExplicitStatus');
  assert.ok(declIdx > 0 && statusIdx > 0, 'Both checkoutGroupId and status declarations must exist');
  assert.ok(
    declIdx < statusIdx,
    'checkoutGroupId MUST be declared before status ternary to avoid ReferenceError TDZ crash'
  );
  assert.match(resultSrc, /checkoutStatus === 'PENDING'/);
  assert.match(resultSrc, /checkoutStatus === 'RECONCILING'/);

  const layoutSrc = read('mobile/app/_layout.jsx');
  assert.match(layoutSrc, /name="payment\/vnpay-return"/);
  assert.match(layoutSrc, /name="payment\/vnpay\/return"/);
  assert.match(layoutSrc, /name="verify"/);
  assert.match(layoutSrc, /name="reset-password"/);
});

test('[P1-10 & PARITY-GAP-11] VnpayReturnPage mobile deep-link fallback, vnpay.jsx returnUrl & email alias routes', () => {
  const webReturnSrc = read('apps/buyer/src/features/payment/pages/VnpayReturnPage.jsx');
  assert.match(webReturnSrc, /taca:\/\/payment\/vnpay-return/);
  assert.match(webReturnSrc, /Mở lại ứng dụng Taca/);

  const mobileVnpaySrc = read('mobile/app/payment/vnpay.jsx');
  assert.match(mobileVnpaySrc, /Linking\.createURL\('payment\/vnpay-return'\)/);
  assert.match(mobileVnpaySrc, /AppState\.addEventListener\('change'/);
  assert.match(mobileVnpaySrc, /normalizePaymentId/);

  assert.match(read('mobile/app/verify.jsx'), /pathname: '\/\(auth\)\/verify-email'/);
  assert.match(read('mobile/app/reset-password.jsx'), /pathname: '\/\(auth\)\/forgot-password'/);
  const appJson = JSON.parse(read('mobile/app.json'));
  const prefixes = appJson.expo.android.intentFilters[0].data.map((d) => d.pathPrefix);
  assert.ok(prefixes.includes('/payment'));
  assert.ok(prefixes.includes('/verify'));
  assert.ok(prefixes.includes('/reset-password'));
  assert.equal(appJson.expo.android.softwareKeyboardLayoutMode, 'resize');
});

test('[P1-01] MessageWsClient preserves joinedConversations on disconnect({ preserveRooms: true }) and prevents async connect race', async () => {
  const sentFrames = [];
  const sockets = [];
  class FakeWebSocket {
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.readyState = 0;
      sockets.push(this);
    }
    send(payload) {
      sentFrames.push(JSON.parse(payload));
    }
    close() {
      this.readyState = 3;
    }
  }

  // 1. preserveRooms keeps room subscriptions across AppState background/foreground
  const client = new MessageWsClient({
    getWsUrl: () => 'wss://api.example.com/ws/messages',
    getAccessToken: () => 'valid.header.payload',
    WebSocketImpl: FakeWebSocket,
  });
  client.joinConversation('conv-1', 42);
  client.disconnect({ preserveRooms: true });
  assert.equal(client.joinedConversations.get('conv-1'), 42);

  await client.reconnectNow();
  assert.equal(sockets.length, 1);
  sockets[0].readyState = 1;
  sockets[0].onopen();
  assert.ok(
    sentFrames.some((f) => f.event === 'conversation.join' && f.data.conversation_id === 'conv-1')
  );
  assert.ok(
    sentFrames.some(
      (f) =>
        f.event === 'conversation.sync' &&
        f.data.conversation_id === 'conv-1' &&
        f.data.after_sequence === 42
    )
  );
  client.disconnect();
  assert.equal(client.joinedConversations.size, 0);

  // 2. disconnect() during pending async getAccessToken() aborts socket creation
  let resolveToken;
  const racingClient = new MessageWsClient({
    getWsUrl: () => 'wss://api.example.com/ws/messages',
    getAccessToken: () =>
      new Promise((resolve) => {
        resolveToken = resolve;
      }),
    WebSocketImpl: FakeWebSocket,
  });
  const pendingConnect = racingClient.connect();
  racingClient.disconnect();
  resolveToken('late-token');
  await pendingConnect;
  assert.equal(sockets.length, 1, 'Disconnected client must NOT create orphaned WebSocket');
});

test('[P1-02 & P1-03 & P1-04] AUTH_SESSION_EXPIRED registered, AuthGate dismiss clears pendingActionRef, Profile OTP supports changed phone', () => {
  const err = {
    response: {
      status: 401,
      data: { error: { code: 'AUTH_SESSION_EXPIRED' } },
    },
  };
  const safeMsg = getSafeErrorMessage(err, 'Fallback');
  assert.notEqual(safeMsg, 'Fallback');
  assert.match(safeMsg, /Phiên xác minh tạm đã hết hạn/);

  const authProviderSrc = read('mobile/src/providers/AuthProvider.jsx');
  assert.match(authProviderSrc, /authApi\.clearPendingVerification\(\)/);
  assert.match(authProviderSrc, /const dismissAuthGate = useCallback\(\(\) => \{\s*pendingActionRef\.current = null;/);

  const authApiSrc = read('mobile/src/features/auth/services/auth.api.js');
  assert.match(authApiSrc, /clearPendingVerification/);
  assert.doesNotMatch(authApiSrc, /AUTH_INVALID_OTP/);

  const profileSrc = read('mobile/app/account/profile.jsx');
  assert.match(profileSrc, /isVerifiedForCurrent/);
  assert.match(profileSrc, /setOtpChallengeId\(''\)/);
});

test('[P1-09, P1-12, P1-13, P1-14, P1-15] Checkout preview staleTime:0, Cancel idempotency preserved, Auth guards & Notification AbortController', () => {
  const checkoutHookSrc = read('mobile/src/features/orders/hooks/useMobileCheckout.js');
  assert.match(checkoutHookSrc, /itemsDigest/);
  assert.match(checkoutHookSrc, /staleTime:\s*0/);
  assert.match(checkoutHookSrc, /gcTime:\s*0/);

  const orderDetailSrc = read('mobile/app/account/order/[id].jsx');
  assert.doesNotMatch(orderDetailSrc, /cancelKeyRef\.current\s*=/);
  assert.match(orderDetailSrc, /!isAuthenticated/);

  const chatRoomSrc = read('mobile/app/messages/[id].jsx');
  assert.match(chatRoomSrc, /disconnect\(\{\s*preserveRooms:\s*true\s*\}\)/);
  assert.match(chatRoomSrc, /deletingMessageIds/);
  assert.match(chatRoomSrc, /if \(editingMsg\) \{\s*setEditingMsg\(null\);\s*setDraftText\(''\);/);

  assert.match(read('mobile/app/account/reviews.jsx'), /enabled:\s*Boolean\(user\)/);
  assert.match(read('mobile/app/account/vouchers.jsx'), /enabled:\s*Boolean\(user\)/);
  assert.match(read('mobile/app/checkout.jsx'), /if \(!isAuthenticated\)/);

  const writeReviewSrc = read('mobile/app/account/write-review.jsx');
  assert.match(writeReviewSrc, /if \(!isAuthenticated\)/);
  assert.match(writeReviewSrc, /REVIEW_ALREADY_EXISTS/);
  assert.doesNotMatch(writeReviewSrc, /Đơn hàng #\{orderId\}/);

  const notifSrc = read('mobile/app/notifications.jsx');
  assert.match(notifSrc, /getPreferences\(\{\s*signal\s*\}\)/);
  assert.match(notifSrc, /mutationControllersRef/);
});
