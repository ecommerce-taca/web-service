import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assert, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('07-cart-order');

  await ensureRoleToken(client, state, 'buyer', { allowSignup: true });
  await ensureRoleToken(client, state, 'seller', { allowSignup: true });

  let cartId = null;
  let selectedItemIds = [];

  await runner.test('Buyer: POST /cart/items & GET /cart — thêm sản phẩm vào giỏ hàng', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');

    let targetSku = state.skus?.[0];
    if (!targetSku && !CONFIG.dryRun) {
      const prodRes = await client.get('/products', { params: { page: 1, limit: 5 } });
      const products = Array.isArray(prodRes.data) ? prodRes.data : prodRes.data?.items || [];
      if (products.length > 0) {
        const detailRes = await client.get(`/products/${products[0].id || products[0].product_id}`);
        const detail = detailRes.data;
        const firstSku = detail?.skus?.[0];
        if (firstSku) {
          targetSku = {
            product_id: detail.id || detail.product_id,
            sku_id: firstSku.id || firstSku.sku_id,
          };
        }
      }
    }

    if (!targetSku && !CONFIG.dryRun) {
      skip('Chưa có product_id/sku_id hợp lệ để thêm vào giỏ hàng');
    }

    const addRes = await client.post(
      '/cart/items',
      {
        product_id: targetSku?.product_id || 'prd-demo',
        sku_id: targetSku?.sku_id || 'sku-demo',
        quantity: 2,
      },
      { role: 'buyer', idempotent: true }
    );
    assertOk(addRes, 'POST /cart/items');

    const cartRes = await client.get('/cart', { role: 'buyer' });
    assertOk(cartRes, 'GET /cart');
    if (!CONFIG.dryRun) {
      cartId = cartRes.data?.cart_id || cartRes.data?.id;
      const items = cartRes.data?.items || [];
      selectedItemIds = items.map((i) => i.item_id || i.id).filter(Boolean);
      assert(selectedItemIds.length > 0, 'Giỏ hàng trống sau khi thêm sản phẩm');
    }
  });

  await runner.test('Buyer: POST /checkout/preview — tính trước tổng tiền & kiểm tra tồn kho', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const addressId = state.addresses?.[0]?.id;
    if (!addressId && !CONFIG.dryRun) skip('Chưa có địa chỉ giao hàng của Buyer');

    const res = await client.post(
      '/checkout/preview',
      {
        cart_id: cartId || 'cart-demo',
        selected_item_ids: selectedItemIds.length ? selectedItemIds : ['item-demo'],
        address_id: addressId || 'addr-demo',
        voucher_codes: [],
      },
      { role: 'buyer' }
    );
    assertOk(res, 'POST /checkout/preview');
  });

  await runner.test('Buyer: POST /checkout — đặt hàng COD (kèm Idempotency-Key)', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const addressId = state.addresses?.[0]?.id;
    if (!addressId && !CONFIG.dryRun) skip('Chưa có địa chỉ giao hàng của Buyer');
    if (selectedItemIds.length === 0 && !CONFIG.dryRun) skip('Không có item trong giỏ hàng');

    const res = await client.post(
      '/checkout',
      {
        cart_id: cartId || 'cart-demo',
        selected_item_ids: selectedItemIds.length ? selectedItemIds : ['item-demo'],
        address_id: addressId || 'addr-demo',
        payment_method: 'COD',
        voucher_codes: [],
      },
      { role: 'buyer', idempotent: true }
    );
    assertOk(res, 'POST /checkout');

    if (!CONFIG.dryRun) {
      const orders = res.data?.orders || (res.data?.id ? [res.data] : []);
      if (orders.length > 0) {
        state.orders = orders;
      }
    }
  });

  await runner.test('Buyer: GET /orders — xem danh sách đơn hàng đã đặt', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const res = await client.get('/orders', {
      role: 'buyer',
      params: { page: 1, limit: 10 },
    });
    assertOk(res, 'GET /orders');
  });

  await runner.test('Seller: GET /seller/orders & PATCH fulfill — xác nhận đơn hàng mới', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const listRes = await client.get('/seller/orders', {
      role: 'seller',
      params: { page: 1, limit: 10 },
    });
    assertOk(listRes, 'GET /seller/orders');

    if (!CONFIG.dryRun) {
      const items = Array.isArray(listRes.data) ? listRes.data : listRes.data?.items || [];
      const pendingOrder = items.find((o) => o.status === 'PENDING' || o.status === 'CONFIRMED');
      if (pendingOrder?.id) {
        state.sellerOrderId = pendingOrder.id;
        await client.patch(
          `/seller/orders/${pendingOrder.id}/fulfill`,
          { action: 'ACCEPT', version: pendingOrder.version || 1 },
          { role: 'seller' }
        );
      }
    }
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
