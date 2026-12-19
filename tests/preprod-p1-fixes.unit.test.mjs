import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import apiClient from '../shared/utils/api-client.js';
import { resolveCheckoutNextRoute } from '../mobile/src/features/orders/services/order-mapper.js';
import { orderApi } from '../apps/buyer/src/features/account/services/order.api.js';

const ROOT = process.cwd();

test('P1-17: shared apiClient sets a safe default timeout (15000ms)', () => {
  assert.equal(typeof apiClient.defaults.timeout, 'number');
  assert.ok(apiClient.defaults.timeout >= 10000 && apiClient.defaults.timeout <= 60000);
});

test('P1-15: mobile/app.json does not enable global Android usesCleartextTraffic', () => {
  const appJsonPath = path.join(ROOT, 'mobile', 'app.json');
  const parsed = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  assert.notEqual(parsed?.expo?.android?.usesCleartextTraffic, true);
});

test('P1-12: resolveCheckoutNextRoute forwards checkoutGroupId on RETRY_LATER', () => {
  const route = resolveCheckoutNextRoute(
    {
      checkout_group_id: 'cg-retry-001',
      payment_next_action: { type: 'RETRY_LATER' },
      orders: [{ id: 'ord-1', orderNumber: 'TACA-001', amounts: { grandTotal: 250000 } }],
    },
    'VNPAY',
    250000
  );
  assert.equal(route.pathname, '/payment/result');
  assert.equal(route.params.status, 'PENDING');
  assert.equal(route.params.reason, 'RETRY_LATER');
  assert.equal(route.params.checkoutGroupId, 'cg-retry-001');
  assert.equal(route.params.orderId, 'ord-1');
});

test('P1-12: Web orderApi.getCheckoutStatus calls GET /checkout/{id}/status', async () => {
  const origGet = apiClient.get;
  let calledUrl = '';
  apiClient.get = async (url) => {
    calledUrl = url;
    return {
      data: {
        checkout_group_id: 'cg-123',
        payment_next_action: { type: 'VNPAY_QR', payment_id: 'pay-999' },
      },
    };
  };
  try {
    const res = await orderApi.getCheckoutStatus('cg-123');
    assert.equal(calledUrl, '/checkout/cg-123/status');
    assert.equal(res?.payment_next_action?.payment_id, 'pay-999');
  } finally {
    apiClient.get = origGet;
  }
});

test('P1-06/P1-07: product.api.js forwards attribute[k] filters to /products/search', () => {
  const src = fs.readFileSync(
    path.join(ROOT, 'apps/buyer/src/features/products/services/product.api.js'),
    'utf8'
  );
  assert.match(src, /attribute\[/);
  assert.match(src, /\/products\/search/);
});

test('P1-14: NotificationBell supports onSelectNotification prop and ProfilePage mounts NotificationPreferencesSection', () => {
  const bellSrc = fs.readFileSync(
    path.join(ROOT, 'shared/ui-components/src/components/NotificationBell.jsx'),
    'utf8'
  );
  const profileSrc = fs.readFileSync(
    path.join(ROOT, 'apps/buyer/src/features/account/pages/ProfilePage.jsx'),
    'utf8'
  );
  assert.match(bellSrc, /onSelectNotification/);
  assert.match(profileSrc, /NotificationPreferencesSection/);
});

test('P1-16: Admin Auth & StepUpMfaModal do not log raw axios error objects to console', () => {
  const authApiSrc = fs.readFileSync(
    path.join(ROOT, 'apps/admin/src/services/admin-auth.api.js'),
    'utf8'
  );
  const mfaModalSrc = fs.readFileSync(
    path.join(ROOT, 'apps/admin/src/components/common/StepUpMfaModal.jsx'),
    'utf8'
  );
  assert.doesNotMatch(authApiSrc, /console\.error\(/);
  assert.doesNotMatch(mfaModalSrc, /console\.error\(/);
});
