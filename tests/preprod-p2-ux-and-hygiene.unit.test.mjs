import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('P2-01: Buyer sort labels use natural Vietnamese text without arrow glyphs', () => {
  const sortBar = read('apps/buyer/src/features/search/components/SortBar.jsx');
  const category = read('apps/buyer/src/features/products/pages/CategoryLandingPage.jsx');
  assert.doesNotMatch(sortBar, /→/);
  assert.doesNotMatch(category, /→/);
  assert.match(sortBar, /Giá thấp đến cao/);
  assert.match(sortBar, /Giá cao đến thấp/);
});

test('P2-02: Admin ProductDetailModal does not expose raw INACTIVE enum in user-facing unblock copy', () => {
  const modal = read('apps/admin/src/features/products/components/ProductDetailModal.jsx');
  assert.doesNotMatch(modal, /trạng thái INACTIVE/);
  assert.doesNotMatch(modal, /<code>INACTIVE<\/code>/);
});

test('P2-03: Dead "Chat (Sắp ra mắt)" buttons and fake Mobile chat toast are removed', () => {
  const orderDetail = read('apps/buyer/src/features/account/pages/OrderDetailPage.jsx');
  const shopHero = read('apps/buyer/src/features/shops/components/ShopHero.jsx');
  const mobilePdpHook = read('mobile/src/features/products/hooks/useMobileProductDetail.js');
  assert.doesNotMatch(orderDetail, /Chat với shop \(Sắp ra mắt\)/);
  assert.doesNotMatch(shopHero, /Chat ngay \(Sắp ra mắt\)/);
  assert.doesNotMatch(mobilePdpHook, /handleChatShop/);
});

test('P2-05: 6 Finance/Auth modals lock document.body scroll while open', () => {
  const modals = [
    'apps/seller/src/components/common/SellerLoginModal.jsx',
    'apps/seller/src/features/finance/components/WithdrawModal.jsx',
    'apps/admin/src/components/common/StepUpMfaModal.jsx',
    'apps/admin/src/features/finance/components/CreateFeeRuleModal.jsx',
    'apps/admin/src/features/finance/components/CreateRefundModal.jsx',
    'apps/admin/src/features/finance/components/SettlementBatchDetailModal.jsx',
  ];
  for (const rel of modals) {
    const src = read(rel);
    assert.match(src, /document\.body\.style\.overflow\s*=\s*'hidden'/, `Missing scroll lock in ${rel}`);
  }
});

test('P2-06: ProductPurchase handles tax_rate_bps === 0 without defaulting to 10% and ProductReviews sets aria-pressed', () => {
  const purchase = read('apps/buyer/src/features/products/components/ProductPurchase.jsx');
  const reviews = read('apps/buyer/src/features/products/components/ProductReviews.jsx');
  assert.doesNotMatch(purchase, /'\(10%\)'/);
  assert.match(reviews, /aria-pressed=\{selectedRating === null && !withMediaOnly\}/);
  assert.match(reviews, /aria-pressed=\{selectedRating === star\}/);
  assert.match(reviews, /aria-pressed=\{withMediaOnly\}/);
});

test('P2-08: orderApi.markOrderPaid does not write localStorage in Live mode', () => {
  const orderApiSrc = read('apps/buyer/src/features/account/services/order.api.js');
  const markPaidIdx = orderApiSrc.indexOf('markOrderPaid:');
  assert.ok(markPaidIdx > 0);
  const block = orderApiSrc.slice(markPaidIdx);
  const liveBranchEnd = block.indexOf('const stored = getStoredOrders();');
  assert.ok(liveBranchEnd > 0);
  const liveBranch = block.slice(0, liveBranchEnd);
  assert.doesNotMatch(liveBranch, /saveStoredOrders/);
});

test('P2-10: 12-notification.mjs is registered in scripts/run-all.mjs and .env.example documents optional vars', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/services/12-notification.mjs')));
  const runAll = read('scripts/run-all.mjs');
  const envExample = read('.env.example');
  assert.match(runAll, /12-notification/);
  assert.match(envExample, /VITE_API_TIMEOUT/);
  assert.match(envExample, /VITE_ENABLE_DEV_NAV/);
});
