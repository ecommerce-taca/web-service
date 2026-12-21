import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const read = (relPath) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

test('App.jsx mounts AdminDashboardPage as default index route and registers Phase 3 routes', () => {
  const src = read('apps/admin/src/app/App.jsx');
  assert.match(src, /<Route index element=\{<AdminDashboardPage \/>\} \/>/);
  for (const route of ['dashboard', 'shops', 'orders', 'shipments', 'reviews']) {
    assert.match(src, new RegExp(`path="${route}"`));
  }
});

test('AdminSidebar.jsx renders BrandLogo instead of hardcoded taca text', () => {
  const src = read('apps/admin/src/components/layout/AdminSidebar.jsx');
  assert.match(src, /import \{ BrandLogo \} from '@taca\/ui-components'/);
  assert.match(src, /<BrandLogo /);
  assert.doesNotMatch(src, />taca<\/span>/);
  for (const route of ['/dashboard', '/shops', '/orders', '/shipments', '/reviews']) {
    assert.match(src, new RegExp(route));
  }
});

test('admin-auth.api.js maps /shops/kyc before /shops and defaults to /dashboard', () => {
  const src = read('apps/admin/src/services/admin-auth.api.js');
  const kycIdx = src.indexOf("match: '/shops/kyc'");
  const shopsIdx = src.indexOf("match: '/shops',");
  assert.ok(kycIdx > -1, 'Missing /shops/kyc rule');
  assert.ok(shopsIdx > -1, 'Missing /shops rule');
  assert.ok(kycIdx < shopsIdx, '/shops/kyc rule must appear before /shops');
  assert.match(src, /match: '\/dashboard'/);
  assert.match(src, /return `\$\{basePath\}\$\{firstAllowed \? firstAllowed\.match : '\/dashboard'\}`/);
});

test('AdminDashboardPage.jsx connects Core + Phase 3B APIs using meta.total and distinct error states', () => {
  const src = read('apps/admin/src/features/dashboard/pages/AdminDashboardPage.jsx');
  assert.match(src, /getKycQueue\(\{ status: 'PENDING', page: 1, size: 1 \}\)/);
  assert.match(src, /getAdminProducts\(\{ page: 1, size: 1 \}\)/);
  assert.match(src, /getAdminProducts\(\{ status: 'BLOCKED', page: 1, size: 1 \}\)/);
  assert.match(src, /adminFinanceApi[\s\S]*getFinanceSummary\(\)/);
  assert.match(src, /adminSearchApi[\s\S]*getSearchStatus\(\)/);

  // Phase 3B APIs connected with page=1, size=1 and meta.total extraction
  for (const fn of ['getAdminUsers', 'getAdminShops', 'getAdminOrders', 'getAdminReviews', 'getAdminShipments']) {
    assert.match(src, new RegExp(`${fn}\\(\\{ page: 1, size: 1 \\}\\)`));
  }
  assert.match(src, /extractTotalFromResponse/);
  assert.match(src, /Promise\.allSettled/);

  // Distinct HTTP/error states (401, 403, 404, 5xx, network, missing total)
  for (const kind of ['UNAUTHORIZED', 'FORBIDDEN', 'NOT_DEPLOYED', 'SERVER_ERROR', 'NETWORK_ERROR', 'MISSING_TOTAL']) {
    assert.match(src, new RegExp(`'${kind}'`));
  }

  // No stale "Chưa có API BE" label or mock KPI numbers
  assert.doesNotMatch(src, /Chưa có API BE|missingBackendKpis|MOCK_METRICS|48216|4850000000/);
});

test('Phase 3B Admin pages connect to adminOperationsApi without mock data', () => {
  const pages = [
    ['apps/admin/src/features/shops/pages/AdminShopsPage.jsx', /getAdminShops/],
    ['apps/admin/src/features/orders/pages/AdminOrdersPage.jsx', /getAdminOrders/],
    ['apps/admin/src/features/shipments/pages/AdminShipmentsPage.jsx', /getAdminShipments/],
    ['apps/admin/src/features/reviews/pages/AdminReviewsPage.jsx', /getAdminReviews/],
  ];
  for (const [rel, pattern] of pages) {
    const src = read(rel);
    assert.match(src, /adminOperationsApi/);
    assert.match(src, pattern);
    assert.match(src, /getSafeErrorMessage/);
    assert.doesNotMatch(src, /MOCK_|mockData|fakeData/i);
  }
});
