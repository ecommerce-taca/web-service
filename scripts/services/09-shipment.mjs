import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('09-shipment');

  await ensureRoleToken(client, state, 'seller', { allowSignup: true });
  await ensureRoleToken(client, state, 'buyer', { allowSignup: true });

  const orderId = state.sellerOrderId || state.orders?.[0]?.id;

  await runner.test('Seller: GET /seller/orders/{orderId}/shipment/carriers — danh sách đơn vị vận chuyển', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    if (!orderId && !CONFIG.dryRun) skip('Chưa có orderId để kiểm tra đơn vị vận chuyển');

    const res = await client.get(`/seller/orders/${orderId || 'ord-demo'}/shipment/carriers`, {
      role: 'seller',
    });
    if (!CONFIG.dryRun && res.status === 404) skip('Đơn hàng chưa có thông tin carriers');
    assertOk(res, 'GET /seller/orders/{orderId}/shipment/carriers');
  });

  await runner.test('Seller: GET /seller/orders/{orderId}/shipment — kiểm tra vận đơn', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    if (!orderId && !CONFIG.dryRun) skip('Chưa có orderId để kiểm tra vận đơn');

    const res = await client.get(`/seller/orders/${orderId || 'ord-demo'}/shipment`, {
      role: 'seller',
    });
    if (!CONFIG.dryRun && res.status === 404) skip('Đơn hàng chưa khởi tạo vận đơn');
    assertOk(res, 'GET /seller/orders/{orderId}/shipment');
  });

  await runner.test('Buyer: GET /orders/{orderId}/shipment — theo dõi hành trình giao hàng', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const buyerOrderId = state.orders?.[0]?.id;
    if (!buyerOrderId && !CONFIG.dryRun) skip('Chưa có orderId phía Buyer');

    const res = await client.get(`/orders/${buyerOrderId || 'ord-demo'}/shipment`, {
      role: 'buyer',
    });
    if (!CONFIG.dryRun && res.status === 404) skip('Đơn hàng chưa có hành trình vận chuyển');
    assertOk(res, 'GET /orders/{orderId}/shipment');
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
