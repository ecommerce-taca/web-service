import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const read = (relPath) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

test('AdminUsersRolesPage auto-loads list via GET /admin/users without misleading page-only role filter', () => {
  const src = read('apps/admin/src/features/users/pages/AdminUsersRolesPage.jsx');
  assert.match(src, /adminOperationsApi\.getAdminUsers\(/);
  assert.match(src, /AbortController/);
  assert.match(src, /isCancellation/);
  assert.match(src, /setTimeout\([\s\S]*350\)/);
  assert.match(src, /handleResetFilters/);
  assert.match(src, /handleCopyId/);
  assert.match(src, /meta\.total/);
  assert.match(src, /meta\.total_pages/);
  assert.match(src, /StepUpMfaModal/);
  assert.match(src, /ConfirmDialog/);
  assert.match(src, /UUID_REGEX\.test\(trimmed\)/);
  assert.doesNotMatch(src, /filteredUsers|roleFilter/);
  assert.doesNotMatch(src, /MOCK_|mockData|fakeData/i);
});

test('useAdminAuditLogs cancels stale requests and resets page when actor/target filters change', () => {
  const src = read('apps/admin/src/features/audit/hooks/useAdminAuditLogs.js');
  assert.match(src, /new AbortController\(\)/);
  assert.match(src, /isCancellation/);
  assert.match(src, /signal: controller\.signal/);
  assert.match(src, /setDebouncedActorId\(\(prev\) => \{\s*if \(prev !== nextActor\) setPage\(1\);/);
  assert.match(src, /setDebouncedTargetId\(\(prev\) => \{\s*if \(prev !== nextTarget\) setPage\(1\);/);
});

test('useAdminFinance uses AbortController and cancellation guards', () => {
  const src = read('apps/admin/src/features/finance/hooks/useAdminFinance.js');
  assert.match(src, /loadAbortRef\.current\?\.abort\(\)/);
  assert.match(src, /isCancellation/);
  assert.match(src, /signal: controller\.signal/);
});

test('Phase 3B list pages enforce debounce, AbortController cancellation, and reset filter button', () => {
  const pages = [
    'apps/admin/src/features/shops/pages/AdminShopsPage.jsx',
    'apps/admin/src/features/orders/pages/AdminOrdersPage.jsx',
    'apps/admin/src/features/shipments/pages/AdminShipmentsPage.jsx',
    'apps/admin/src/features/reviews/pages/AdminReviewsPage.jsx',
  ];
  for (const rel of pages) {
    const src = read(rel);
    assert.match(src, /AbortController/, `${rel} missing AbortController`);
    assert.match(src, /isCancellation/, `${rel} missing isCancellation`);
    assert.match(src, /350\)/, `${rel} missing 350ms debounce`);
    assert.match(src, /handleReset/, `${rel} missing handleReset`);
    assert.match(src, /Đặt lại/, `${rel} missing reset button`);
  }
});
