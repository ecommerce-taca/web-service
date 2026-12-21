import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('02-admin-kyc');

  await ensureRoleToken(client, state, 'admin');

  await runner.test('GET /admin/shops/kyc — danh sách hồ sơ KYC chờ duyệt', async () => {
    if (!client.getToken('admin')) skip('Chưa có token Admin');
    const res = await client.get('/admin/shops/kyc', {
      role: 'admin',
      params: { page: 1, size: 20 },
    });
    assertOk(res, 'GET /admin/shops/kyc');

    if (!CONFIG.dryRun) {
      const items = Array.isArray(res.data) ? res.data : res.data?.items || [];
      const pending = items.find((item) => item.kyc_status === 'PENDING' || item.status === 'PENDING');
      if (pending?.shop_id || pending?.id) {
        state.pendingKycShopId = pending.shop_id || pending.id;
      }
    }
  });

  await runner.test('GET /admin/shops/{shopId}/kyc — chi tiết hồ sơ KYC', async () => {
    if (!client.getToken('admin')) skip('Chưa có token Admin');
    const targetShopId = state.pendingKycShopId || state.shop?.id;
    if (!targetShopId && !CONFIG.dryRun) skip('Chưa có shopId để kiểm tra KYC');

    const res = await client.get(`/admin/shops/${targetShopId || 'shop-demo'}/kyc`, {
      role: 'admin',
    });
    if (res.status === 404) skip('Shop chưa có hồ sơ KYC');
    assertOk(res, 'GET /admin/shops/{shopId}/kyc');
  });

  await runner.test('POST /admin/shops/{shopId}/kyc/review — duyệt KYC shop nếu đang PENDING', async () => {
    if (!client.getToken('admin')) skip('Chưa có token Admin');
    if (!state.pendingKycShopId && !CONFIG.dryRun) {
      skip('Không có shop KYC ở trạng thái PENDING để duyệt');
    }
    const shopId = state.pendingKycShopId || 'shop-demo';
    const res = await client.post(
      `/admin/shops/${shopId}/kyc/review`,
      {
        decision: 'APPROVED',
        reason: 'API functional test KYC approval',
      },
      { role: 'admin' }
    );
    if (res.status === 403 || res.status === 428) {
      skip('Endpoint yêu cầu MFA Step-Up token từ phiên Admin');
    }
    assertOk(res, 'POST /admin/shops/{shopId}/kyc/review');
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
