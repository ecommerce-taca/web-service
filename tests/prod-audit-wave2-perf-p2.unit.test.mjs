import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildSearchQueryParams } from '../mobile/src/features/home/services/catalog-mapper.js';
import { resolveNotificationTarget } from '../shared/utils/notification-helpers.js';

const ROOT = path.resolve(process.cwd());
const readText = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Production Audit Wave 2 — Performance & P2 Hygiene Suite', () => {
  it('[PERF-02] Buyer App lazy-loads AuthModal & BuyerFloatingChatWidget and useChatRoom memoizes return object', () => {
    const appSrc = readText('apps/buyer/src/app/App.jsx');
    const chatHookSrc = readText('shared/utils/useChatRoom.js');

    assert.match(appSrc, /const AuthModal = lazy\(\(\) => import\('\.\.\/features\/auth\/components\/AuthModal'\)\);/);
    assert.match(appSrc, /const BuyerFloatingChatWidget = lazy\(/);
    assert.match(chatHookSrc, /return useMemo\(/);
  });

  it('[PERF-04] Storage listeners filter keys, Finance/Inventory fan-outs are decoupled, and Search skips facets on page > 1', () => {
    const sellerReg = readText('apps/buyer/src/features/account/pages/SellerRegisterPage.jsx');
    const sellerLayout = readText('apps/seller/src/components/layout/SellerLayout.jsx');
    const adminKyc = readText('apps/admin/src/features/kyc/pages/AdminKycPage.jsx');
    const sellerProd = readText('apps/seller/src/features/products/hooks/useSellerProducts.js');
    const sellerFin = readText('apps/seller/src/features/finance/pages/FinancePage.jsx');
    const adminFin = readText('apps/admin/src/features/finance/hooks/useAdminFinance.js');
    const webProdApi = readText('apps/buyer/src/features/products/services/product.api.js');

    assert.match(sellerReg, /const handleStorage = \(evt\) =>/);
    assert.match(sellerLayout, /const handleStorage = \(evt\) =>/);
    assert.match(adminKyc, /const handleStorage = \(evt\) =>/);
    assert.match(sellerProd, /const loadInventorySummary = useCallback/);
    assert.match(sellerFin, /const ledgerAbortRef = useRef\(null\)/);
    assert.match(adminFin, /const reconAbortRef = useRef\(null\)/);
    assert.match(webProdApi, /safePage > 1 \? \{ include_facets: false \} : \{\}/);

    const p1Query = buildSearchQueryParams({ q: 'iphone', page: 1, size: 20 });
    const p2Query = buildSearchQueryParams({ q: 'iphone', page: 2, size: 20 });
    assert.equal(p1Query.include_facets, undefined);
    assert.equal(p2Query.include_facets, false);
  });

  it('[PERF-03 & MSG-MOB] Mobile Chat pauses WS on AppState/blur, handles Linking errors, uses 44px pickers, and 7 Mobile screens use FlatList', () => {
    const chatInbox = readText('mobile/app/messages/index.jsx');
    const chatRoom = readText('mobile/app/messages/[id].jsx');
    assert.match(chatInbox, /AppState\.addEventListener\('change'/);
    assert.match(chatInbox, /event === 'message\.edited' \|\|/);
    assert.match(chatRoom, /AppState\.addEventListener\('change'/);
    assert.match(chatRoom, /Linking\.openURL\(att\.url\)\.catch/);
    assert.doesNotMatch(chatRoom, /h-11 w-10/);

    const flatListScreens = [
      'mobile/app/search.jsx',
      'mobile/app/notifications.jsx',
      'mobile/app/(tabs)/orders.jsx',
      'mobile/app/(tabs)/deals.jsx',
      'mobile/app/account/wishlist.jsx',
      'mobile/app/account/following.jsx',
      'mobile/app/account/reviews.jsx',
    ];
    for (const screen of flatListScreens) {
      assert.match(readText(screen), /<FlatList/, `${screen} should use FlatList`);
    }
  });

  it('[P2 Shell/Admin/Seller/Buyer] Fixes nested main, lang=vi, Seller CONVERSATION deep-link, token URL scrub, and internal dev note', () => {
    const shellApp = readText('apps/shell/src/app/App.jsx');
    const shellHtml = readText('apps/shell/index.html');
    const buyerHtml = readText('apps/buyer/index.html');
    const adminUsers = readText('apps/admin/src/features/users/pages/AdminUsersRolesPage.jsx');
    const resetPwd = readText('apps/buyer/src/features/auth/pages/ResetPasswordPage.jsx');
    const verifyEmail = readText('apps/buyer/src/features/auth/pages/VerifyEmailPage.jsx');
    const sellerMsg = readText('apps/seller/src/features/messages/pages/SellerMessagesPage.jsx');

    assert.doesNotMatch(shellApp, /<main className="w-full">/);
    assert.match(shellHtml, /<html lang="vi">/);
    assert.match(buyerHtml, /<html lang="vi">/);
    assert.doesNotMatch(adminUsers, /chờ Backend bổ sung query params/);
    assert.match(resetPwd, /history\.replaceState/);
    assert.match(verifyEmail, /history\.replaceState/);
    assert.match(sellerMsg, /searchParams\.get\('conversationId'\)/);

    const sellerTarget = resolveNotificationTarget(
      { reference: { type: 'CONVERSATION', id: 'conv-123' } },
      { portal: 'seller', basePath: '/seller' }
    );
    assert.equal(sellerTarget, '/seller/messages?conversationId=conv-123');
  });
});
