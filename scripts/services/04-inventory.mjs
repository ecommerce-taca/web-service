import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('04-inventory');

  await ensureRoleToken(client, state, 'seller', { allowSignup: true });
  await ensureRoleToken(client, state, 'admin');

  let firstSku = null;

  await runner.test('GET /seller/inventory — lấy danh sách tồn kho SKU của Seller', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const res = await client.get('/seller/inventory', {
      role: 'seller',
      params: { page: 1, size: 20 },
    });
    assertOk(res, 'GET /seller/inventory');

    if (!CONFIG.dryRun) {
      const items = Array.isArray(res.data) ? res.data : res.data?.items || [];
      const activeSku = items.find((item) => item?.status === 'ACTIVE') || items[0];
      if (activeSku) {
        firstSku = activeSku;
        state.inventorySampleSku = activeSku;
      }
    }
  });

  await runner.test('PATCH /seller/inventory/{skuId}/adjust — nhập thêm tồn kho (optimistic lock + idempotency)', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    if (!CONFIG.dryRun && firstSku?.status && firstSku.status !== 'ACTIVE') {
      skip(`Không có SKU ở trạng thái ACTIVE trong kho (SKU đầu tiên đang ${firstSku.status})`);
    }
    const skuId = firstSku?.sku_id || firstSku?.id || state.skus?.[0]?.sku_id;
    const version = firstSku?.version ?? 1;
    if (!skuId && !CONFIG.dryRun) skip('Chưa có skuId trong tồn kho để điều chỉnh');

    const res = await client.patch(
      `/seller/inventory/${encodeURIComponent(skuId || 'sku-demo')}/adjust`,
      {
        delta_available: 10,
        reason: 'Nhập kho kiểm thử tự động đa ngành hàng',
        version,
      },
      { role: 'seller', idempotent: true }
    );
    assertOk(res, 'PATCH /seller/inventory/{skuId}/adjust');
  });

  await runner.test('GET /admin/inventory/reconciliation — đối soát tồn kho toàn sàn', async () => {
    if (!client.getToken('admin')) skip('Chưa có token Admin');
    const stepUpToken = process.env.TACA_ADMIN_STEP_UP_TOKEN || state.adminStepUpToken || '';
    const res = await client.get('/admin/inventory/reconciliation', {
      role: 'admin',
      params: { page: 1, size: 20 },
      headers: stepUpToken ? { 'X-MFA-Step-Up': stepUpToken } : undefined,
    });
    if (!CONFIG.dryRun && !stepUpToken && (res.status === 403 || res.status === 428)) {
      skip('Admin đối soát tồn kho yêu cầu X-MFA-Step-Up (cung cấp TACA_ADMIN_STEP_UP_TOKEN để chạy live)');
    }
    assertOk(res, 'GET /admin/inventory/reconciliation');
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
