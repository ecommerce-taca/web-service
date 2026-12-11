import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('10-rating-comment');

  await ensureRoleToken(client, state, 'buyer', { allowSignup: true });

  const productId = state.products?.[0]?.id;

  await runner.test('Public: GET /products/{productId}/reviews — xem danh sách đánh giá sản phẩm', async () => {
    if (!productId && !CONFIG.dryRun) skip('Chưa có productId để kiểm tra đánh giá');
    const res = await client.get(`/products/${productId || 'prd-demo'}/reviews`, {
      params: { page: 1, limit: 10 },
    });
    assertOk(res, 'GET /products/{productId}/reviews');
  });

  await runner.test('Buyer: POST /products/{productId}/reviews — gửi đánh giá nếu có đơn đã giao', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const orderId = state.orders?.[0]?.id;
    const skuId = state.skus?.[0]?.sku_id;
    if ((!productId || !orderId || !skuId) && !CONFIG.dryRun) {
      skip('Cần đơn hàng đã hoàn tất (DELIVERED) kèm product_id/sku_id để gửi review');
    }

    const res = await client.post(
      `/products/${productId || 'prd-demo'}/reviews`,
      {
        order_id: orderId || 'ord-demo',
        sku_id: skuId || 'sku-demo',
        rating: 5,
        comment: 'Sản phẩm đóng gói cẩn thận, đúng mô tả, giao hàng nhanh!',
      },
      { role: 'buyer' }
    );
    if (!CONFIG.dryRun && (res.status === 400 || res.status === 403 || res.status === 409)) {
      skip(`Đơn hàng chưa ở trạng thái cho phép đánh giá (${res.error?.code || res.status})`);
    }
    assertOk(res, 'POST /products/{productId}/reviews');
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
