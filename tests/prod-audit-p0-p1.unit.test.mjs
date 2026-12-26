import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hydrateAuthSession } from '../mobile/src/providers/auth-session.js';
import { shouldAttemptTokenRefreshOn401 } from '../shared/utils/create-api-client.js';

const ROOT = path.resolve(process.cwd());
const readText = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Production Audit Wave 1 — P0 & P1 Regression Suite', () => {
  it('[P0-01] Buyer AuthProvider uses lazy useReducer initializer so MFE remount reads fresh localStorage', () => {
    const src = readText('apps/buyer/src/features/auth/contexts/AuthProvider.jsx');
    assert.match(src, /const createInitialState = \(\) =>/);
    assert.match(src, /useReducer\(authReducer,\s*undefined,\s*createInitialState\)/);
    assert.doesNotMatch(src, /const initialState\s*=\s*\{/);
  });

  it('[P0-02] Mobile hydrateAuthSession does NOT revive cached user when refresh clears SecureStore', async () => {
    let tokenCleared = false;
    const tokenStorage = {
      getAccessToken: async () => (tokenCleared ? null : 'expired-jwt'),
      getUser: async () => ({ id: 'user-a', email: 'a@taca.vn' }),
      setUser: async () => {},
    };
    const appStorage = {
      getJSON: async () => ({ email: 'a@taca.vn' }),
    };
    const authApi = {
      getCurrentUser: async () => {
        tokenCleared = true;
        throw new Error('401 refresh failed');
      },
    };

    const result = await hydrateAuthSession({
      tokenStorage,
      appStorage,
      authApi,
      lastAccountKey: 'taca_last_account',
    });

    assert.equal(result.user, null, 'User must be null after clearSession wiped SecureStore');
    assert.deepEqual(result.lastAccount, { email: 'a@taca.vn' });
  });

  it('[P0-02] Mobile hydrateAuthSession still preserves cached user on transient offline error when token remains', async () => {
    const tokenStorage = {
      getAccessToken: async () => 'valid-jwt',
      getUser: async () => ({ id: 'user-a', email: 'a@taca.vn' }),
      setUser: async () => {},
    };
    const appStorage = {
      getJSON: async () => null,
    };
    const authApi = {
      getCurrentUser: async () => {
        throw new Error('Network Error');
      },
    };

    const result = await hydrateAuthSession({
      tokenStorage,
      appStorage,
      authApi,
      lastAccountKey: 'taca_last_account',
    });

    assert.deepEqual(result.user, { id: 'user-a', email: 'a@taca.vn' });
  });

  it('[P0-03] Buyer Web hydrates order details on ReviewsPage and allows inline review on OrderDetailPage', () => {
    const reviewsSrc = readText('apps/buyer/src/features/account/pages/ReviewsPage.jsx');
    const detailSrc = readText('apps/buyer/src/features/account/pages/OrderDetailPage.jsx');
    const reviewApiSrc = readText('apps/buyer/src/features/account/services/review.api.js');

    assert.match(reviewsSrc, /orderApi\.getOrderDetail\(orderId/);
    assert.match(reviewsSrc, /if \(isCancellation\(err\) \|\| controller\.signal\.aborted \|\| !isMountedRef\.current\) return;/);
    assert.match(detailSrc, /import ReviewFormModal from '\.\.\/components\/ReviewFormModal';/);
    assert.match(detailSrc, /setReviewTargetItem\(/);
    assert.match(reviewApiSrc, /Boolean\(r\?\.user_id\) && String\(r\.user_id\) === String\(currentUserId\)/);
  });

  it('[P1-01 & P1-17] Nginx CSP permits Google GSI style-src and CI runs npm test + Landing build', () => {
    const nginxConf = readText('deploy/nginx/default.conf');
    const ciYml = readText('.github/workflows/ci.yml');

    assert.match(nginxConf, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com https:\/\/accounts\.google\.com;/);
    assert.match(ciYml, /run: npm test/);
    assert.match(ciYml, /npm run build -w @taca\/landing/);
  });

  it('[P1-02] create-api-client allows 401 refresh on /auth/password/change and blocks mock token fabrication in Live mode', () => {
    const make401 = (url) => ({
      response: { status: 401, data: { error: { code: 'AUTH_TOKEN_EXPIRED' } } },
      config: { url },
    });

    assert.equal(shouldAttemptTokenRefreshOn401(make401('/auth/password/change')), true);
    assert.equal(shouldAttemptTokenRefreshOn401(make401('/auth/email/resend')), true);
    assert.equal(shouldAttemptTokenRefreshOn401(make401('/auth/password/forgot')), false);
    assert.equal(shouldAttemptTokenRefreshOn401(make401('/auth/password/reset')), false);
    assert.equal(shouldAttemptTokenRefreshOn401(make401('/auth/email/verify')), false);
    assert.equal(shouldAttemptTokenRefreshOn401(make401('/auth/signin')), false);

    const apiClientSrc = readText('shared/utils/create-api-client.js');
    assert.doesNotMatch(apiClientSrc, /refreshToken\.startsWith\('mock-'\)/);
  });

  it('[P1-03] Mobile storage chunks >1800-byte SecureStore secrets and stores non-secret user JSON in AsyncStorage', () => {
    const storageSrc = readText('mobile/src/lib/storage.js');
    assert.match(storageSrc, /SECURE_CHUNK_SIZE = 1800/);
    assert.match(storageSrc, /AsyncStorage\.setItem\(STORAGE_KEYS\.USER/);
    assert.match(storageSrc, /STORAGE_KEYS\.FOLLOWING_SHOPS/);
    assert.match(storageSrc, /STORAGE_KEYS\.FAVORITES/);
    assert.match(storageSrc, /STORAGE_KEYS\.SAVED_VOUCHERS/);
  });

  it('[P1-04 & P1-05] Buyer Web registers /payment/vnpay/return, handles PARTIALLY_REFUNDED, and listens to taca:buyer-chat:open', () => {
    const appSrc = readText('apps/buyer/src/app/App.jsx');
    const qrSrc = readText('apps/buyer/src/features/checkout/components/VnpayQrModal.jsx');
    const chatSrc = readText('apps/buyer/src/features/chat/contexts/BuyerChatProvider.jsx');

    assert.match(appSrc, /path="\/payment\/vnpay\/return"/);
    assert.match(qrSrc, /PARTIALLY_REFUNDED/);
    assert.match(qrSrc, /Không thể mở lại liên kết VNPAY cũ/);
    assert.match(chatSrc, /addEventListener\('taca:buyer-chat:open'/);
  });

  it('[P1-08 & P1-10 & P1-11] Seller/Admin preserve version=0, Admin trusts JWT claims, and AdminShipments uses BE v1 statuses + DESC timeline', () => {
    const sellerVch = readText('apps/seller/src/features/vouchers/services/seller-voucher.api.js');
    const adminAuth = readText('apps/admin/src/services/admin-auth.api.js');
    const adminShip = readText('apps/admin/src/features/shipments/pages/AdminShipmentsPage.jsx');
    const adminOrd = readText('apps/admin/src/features/orders/pages/AdminOrdersPage.jsx');
    const adminSearch = readText('apps/admin/src/services/admin-search.api.js');

    assert.match(sellerVch, /Number\.isFinite\(parsedVersion\) \? parsedVersion : 1/);
    assert.match(adminAuth, /roles: jwtRoles/);
    assert.match(adminAuth, /broadcastAuthLogout\(\)/);
    assert.match(adminShip, /sortShipmentTimelineDesc\(detail\.timeline\)/);
    assert.doesNotMatch(adminShip, /'OUT_FOR_DELIVERY',\s*'DELIVERED'/);
    assert.match(adminOrd, /SUCCESS:\s*'Đã thanh toán'/);
    assert.match(adminSearch, /const \{ signal: paramSignal, \.\.\.restParams \} = params \|\| \{\};/);
  });
});
