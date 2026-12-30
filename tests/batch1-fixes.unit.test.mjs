import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const read = (relPath) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

test('[Batch1-#3] Header routes unregistered Buyer to /account/seller-register via SPA Link while keeping /seller* links intact', () => {
  const src = read('apps/buyer/src/components/layout/Header.jsx');

  // Unregistered buyer branch uses /account/seller-register
  assert.match(
    src,
    /if \(!hasShop \|\| kycStatus === 'NOT_REGISTERED'\) \{[\s\S]*?url: '\/account\/seller-register'[\s\S]*?badge: 'Đăng ký'[\s\S]*?\}/
  );

  // Guest, PENDING, DRAFT/NEEDS_INFO/REJECTED, and APPROVED/SELLER branches remain preserved
  assert.match(src, /if \(!user\) \{[\s\S]*?url: '\/seller'/);
  assert.match(src, /if \(user\?\.role === 'SELLER' \|\| user\?\.role === 'MERCHANT'\) \{[\s\S]*?url: '\/seller'/);
  assert.match(src, /if \(kycStatus === 'PENDING'\) \{[\s\S]*?url: '\/seller'/);
  assert.match(src, /if \(kycStatus === 'DRAFT' \|\| kycStatus === 'NEEDS_INFO' \|\| kycStatus === 'REJECTED'\) \{[\s\S]*?url: '\/seller\/onboarding'/);

  // Internal /account/ route uses SPA <Link>, external/portal /seller* routes keep <a>
  assert.match(src, /sellerNav\.url\.startsWith\('\/account\/'\) \? \(\s*<Link\s+to=\{sellerNav\.url\}/);
  assert.match(src, /<a\s+href=\{getSellerUrl\(sellerNav\.url\)\}/);
});

test('[Batch1-#26] AdminDashboardPage maps live BE finance fields first with mock fallbacks using nullish coalescing', () => {
  const src = read('apps/admin/src/features/dashboard/pages/AdminDashboardPage.jsx');

  assert.match(src, /financeSummary\.data\?\.gross_amount \?\? financeSummary\.data\?\.gmv/);
  assert.match(src, /financeSummary\.data\?\.commission_amount \?\? financeSummary\.data\?\.commission_income/);
  assert.match(src, /financeSummary\.data\?\.tax_amount \?\? financeSummary\.data\?\.tax_collected/);
  assert.match(src, /financeSummary\.data\?\.refunded_amount \?\? financeSummary\.data\?\.refunded/);
  assert.match(src, /financeSummary\.data\?\.completed_payout_amount \?\? financeSummary\.data\?\.payout_volume/);

  // formatCurrency preserves numeric 0 instead of treating it as missing
  assert.match(src, /const formatCurrency = \(value\) => \{[\s\S]*?typeof value !== 'number' \|\| !Number\.isFinite\(value\)/);
});

test('[Batch1-#29] AdminLayout returns overview header for /admin root and 404 header for unmatched paths', () => {
  const src = read('apps/admin/src/layouts/AdminLayout.jsx');

  assert.match(src, /if \(path === '\/admin' \|\| path === '\/admin\/' \|\| path === '\/'\)/);
  assert.match(src, /title: 'Tổng quan hệ thống'/);
  assert.match(src, /title: 'Không tìm thấy trang'/);
  assert.match(src, /subtitle: 'Đường dẫn quản trị không tồn tại hoặc đã bị thay đổi\.'/);

  // Known KYC routes still keep their explicit title
  assert.match(src, /if \(path\.includes\('\/shops\/kyc'\)\) \{[\s\S]*?title: 'Gian hàng & Thẩm định KYC'/);

  // Fallback no longer defaults unmatched routes to KYC
  const afterAuditLogs = src.slice(src.indexOf("if (path.includes('/audit-logs'))"));
  assert.doesNotMatch(afterAuditLogs, /Thẩm định hồ sơ KYC/);
});

test('[Batch1-#31] AdminDashboardPage removes internal API/debug notes from user-facing UI', () => {
  const src = read('apps/admin/src/features/dashboard/pages/AdminDashboardPage.jsx');

  const forbiddenDebugStrings = [
    /Backend Admin API/,
    /tính theo.*meta\.total/,
    /Thiếu meta\.total/,
    /Không có meta\.total/,
    /Không dùng số liệu giả lập/,
    /Nguồn: GET \/admin\//,
    /Trạng thái BLOCKED \(Product Catalog\)/,
    /API Phase 3B/,
    /\(user-service\)/,
    /\(order-service\)/,
    /\(rating-comment-service\)/,
    /\(shipment-service\)/,
    /endpoint runtime trả 404/,
    /API Gateway/,
  ];

  for (const pattern of forbiddenDebugStrings) {
    assert.doesNotMatch(src, pattern, `Unexpected internal debug string matching ${pattern}`);
  }
});

test('[Batch1-#32] AdminOrdersPage and AdminReviewsPage pagination buttons include aria-label', () => {
  for (const file of [
    'apps/admin/src/features/orders/pages/AdminOrdersPage.jsx',
    'apps/admin/src/features/reviews/pages/AdminReviewsPage.jsx',
  ]) {
    const src = read(file);
    assert.match(src, /<button[^>]*aria-label="Trang trước"[^>]*>[\s\S]*?<ChevronLeft/);
    assert.match(src, /<button[^>]*aria-label="Trang sau"[^>]*>[\s\S]*?<ChevronRight/);
  }
});
