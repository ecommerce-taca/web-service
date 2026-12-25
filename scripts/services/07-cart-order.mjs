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
  await ensureRoleToken(client, state, 'admin');

  let cartId = null;
  let selectedItemIds = [];
  let previewQuoteToken = null;
  let checkoutGroupId = null;
  let buyerOrderId = null;
  let sellerOrderId = null;
  let sellerOrderVersion = 1;
  let sellerOrderStatus = null;

  await runner.test('Buyer: POST /cart/items & GET /cart — thêm sản phẩm vào giỏ hàng', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');

    let targetSku = state.skus?.[0];
    if (!targetSku && !CONFIG.dryRun) {
      const prodRes = await client.get('/products', { params: { page: 1, size: 5 } });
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

  await runner.test('Buyer: POST /checkout/preview — tạm tính với voucher_ids và lấy quote_token', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const addressId = state.addresses?.[0]?.id;
    if (!addressId && !CONFIG.dryRun) skip('Chưa có địa chỉ giao hàng của Buyer');

    const res = await client.post(
      '/checkout/preview',
      {
        cart_id: cartId || 'cart-demo',
        selected_item_ids: selectedItemIds.length ? selectedItemIds : ['item-demo'],
        address_id: addressId || 'addr-demo',
        voucher_ids: [],
      },
      { role: 'buyer' }
    );
    assertOk(res, 'POST /checkout/preview');
    if (!CONFIG.dryRun) {
      previewQuoteToken = res.data?.quote_token || null;
      assert(Boolean(previewQuoteToken), 'Thiếu quote_token từ POST /checkout/preview');
    }
  });

  await runner.test('Buyer: POST /checkout — đặt hàng COD (kèm quote_token + Idempotency-Key)', async () => {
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
        voucher_ids: [],
        quote_token: previewQuoteToken || 'quote-demo',
      },
      { role: 'buyer', idempotent: true }
    );
    assertOk(res, 'POST /checkout');

    if (!CONFIG.dryRun) {
      checkoutGroupId = res.data?.checkout_group_id || null;
      const rawOrders = res.data?.orders || (res.data?.order_id ? [res.data] : []);
      const normalizedOrders = rawOrders.map((o) => ({
        ...o,
        id: o.order_id || o.id,
        order_id: o.order_id || o.id,
      }));
      if (normalizedOrders.length > 0) {
        state.orders = normalizedOrders;
        buyerOrderId = normalizedOrders[0].order_id;
      }
    }
  });

  await runner.test('Buyer: GET /checkout/{id}/status — kiểm tra trạng thái phiên thanh toán', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const targetGroupId = checkoutGroupId || 'chk-group-demo';
    if (!checkoutGroupId && !CONFIG.dryRun) skip('Không có checkout_group_id sau POST /checkout');

    const statusRes = await client.get(`/checkout/${targetGroupId}/status`, { role: 'buyer' });
    assertOk(statusRes, 'GET /checkout/{checkoutGroupId}/status');
    if (!CONFIG.dryRun) {
      assert(Boolean(statusRes.data?.status), 'Thiếu status trong GET /checkout/{id}/status');
    }
  });

  await runner.test('Buyer: GET /orders (size=10), detail & /status timeline', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const listRes = await client.get('/orders', {
      role: 'buyer',
      params: { page: 1, size: 10 },
    });
    assertOk(listRes, 'GET /orders');

    if (!CONFIG.dryRun) {
      const items = Array.isArray(listRes.data) ? listRes.data : listRes.data?.items || [];
      buyerOrderId = buyerOrderId || items[0]?.order_id || items[0]?.id;
      if (!buyerOrderId) skip('Buyer chưa có đơn hàng nào để đọc detail/status');

      const detailRes = await client.get(`/orders/${buyerOrderId}`, { role: 'buyer' });
      assertOk(detailRes, 'GET /orders/{orderId}');
      assert(detailRes.data?.amounts, 'Thiếu amounts trong Order detail');

      const statusRes = await client.get(`/orders/${buyerOrderId}/status`, { role: 'buyer' });
      assertOk(statusRes, 'GET /orders/{orderId}/status');
      assert(Array.isArray(statusRes.data?.timeline), 'Timeline phải là mảng');
    } else {
      await client.get('/orders/ord-demo', { role: 'buyer' });
      await client.get('/orders/ord-demo/status', { role: 'buyer' });
    }
  });

  await runner.test('Buyer: GET /orders/{id}/invoice & /invoice/pdf — hóa đơn hoặc 409 ORDER_INVOICE_NOT_READY', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const targetId = buyerOrderId || 'ord-demo';
    if (!buyerOrderId && !CONFIG.dryRun) skip('Không có orderId phía Buyer');

    const invRes = await client.get(`/orders/${targetId}/invoice`, { role: 'buyer' });
    if (!CONFIG.dryRun) {
      if (invRes.status === 409) {
        assert(
          invRes.error?.code === 'ORDER_INVOICE_NOT_READY',
          `Mã lỗi 409 không khớp: ${invRes.error?.code}`
        );
      } else {
        assertOk(invRes, 'GET /orders/{orderId}/invoice');
        const pdfRes = await client.get(`/orders/${targetId}/invoice/pdf`, { role: 'buyer' });
        assert(pdfRes.status === 200, `GET /invoice/pdf phải trả 200, nhận ${pdfRes.status}`);
      }
    } else {
      await client.get('/orders/ord-demo/invoice/pdf', { role: 'buyer' });
    }
  });

  await runner.test('Seller: GET /seller/orders (size=10), detail & /invoice', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const listRes = await client.get('/seller/orders', {
      role: 'seller',
      params: { page: 1, size: 10 },
    });
    assertOk(listRes, 'GET /seller/orders');

    if (!CONFIG.dryRun) {
      const items = Array.isArray(listRes.data) ? listRes.data : listRes.data?.items || [];
      const candidate =
        items.find((o) => o.status === 'CONFIRMED') ||
        items.find((o) => o.status === 'PROCESSING') ||
        items[0];
      sellerOrderId = candidate?.order_id || candidate?.id || null;
      if (!sellerOrderId) skip('Seller chưa có đơn hàng để kiểm tra chi tiết');

      state.sellerOrderId = sellerOrderId;
      const detailRes = await client.get(`/seller/orders/${sellerOrderId}`, { role: 'seller' });
      assertOk(detailRes, 'GET /seller/orders/{orderId}');
      sellerOrderVersion = Number(detailRes.data?.version ?? 1);
      sellerOrderStatus = detailRes.data?.status || candidate?.status;

      const invRes = await client.get(`/seller/orders/${sellerOrderId}/invoice`, { role: 'seller' });
      if (invRes.status !== 409) {
        assertOk(invRes, 'GET /seller/orders/{orderId}/invoice');
      }
    } else {
      await client.get('/seller/orders/ord-demo', { role: 'seller' });
      await client.get('/seller/orders/ord-demo/invoice', { role: 'seller' });
    }
  });

  await runner.test('Seller: PATCH /fulfill (ACCEPT) & POST /seller/orders/bulk-accept', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const targetId = sellerOrderId || 'ord-demo';
    if (!sellerOrderId && !CONFIG.dryRun) skip('Không có đơn hàng Seller');

    if (!CONFIG.dryRun && sellerOrderStatus === 'CONFIRMED') {
      const acceptRes = await client.patch(
        `/seller/orders/${targetId}/fulfill`,
        { action: 'ACCEPT', version: sellerOrderVersion },
        { role: 'seller' }
      );
      assertOk(acceptRes, 'PATCH /seller/orders/{orderId}/fulfill ACCEPT');
      sellerOrderStatus = acceptRes.data?.status || 'PROCESSING';
      sellerOrderVersion = Number(acceptRes.data?.version ?? sellerOrderVersion + 1);
    } else if (CONFIG.dryRun) {
      await client.patch(
        '/seller/orders/ord-demo/fulfill',
        { action: 'ACCEPT', version: 1 },
        { role: 'seller' }
      );
    }

    const bulkRes = await client.post(
      '/seller/orders/bulk-accept',
      { order_ids: [targetId] },
      { role: 'seller', idempotent: true }
    );
    assertOk(bulkRes, 'POST /seller/orders/bulk-accept');
    if (!CONFIG.dryRun) {
      assert(Array.isArray(bulkRes.data?.succeeded), 'Thiếu mảng succeeded trong bulk-accept');
      assert(Array.isArray(bulkRes.data?.failed), 'Thiếu mảng failed trong bulk-accept');
    }
  });

  await runner.test('Seller: GET /shipment/carriers & PATCH /fulfill (SHIP 200 hoặc 202 PENDING_RECONCILIATION)', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const targetId = sellerOrderId || 'ord-demo';
    if (!sellerOrderId && !CONFIG.dryRun) skip('Không có đơn hàng Seller');

    if (!CONFIG.dryRun && sellerOrderStatus !== 'PROCESSING') {
      skip(`Đơn ${targetId} đang ở trạng thái ${sellerOrderStatus}, bỏ qua SHIP`);
    }

    const carriersRes = await client.get(`/seller/orders/${targetId}/shipment/carriers`, {
      role: 'seller',
    });
    assertOk(carriersRes, 'GET /seller/orders/{orderId}/shipment/carriers');

    const availableCarrier =
      carriersRes.data?.carriers?.find((c) => c.available !== false)?.carrier || 'GHN';

    const shipRes = await client.patch(
      `/seller/orders/${targetId}/fulfill`,
      { action: 'SHIP', carrier: availableCarrier, version: sellerOrderVersion },
      { role: 'seller', idempotent: true }
    );
    if (!CONFIG.dryRun) {
      assert(
        shipRes.status === 200 || shipRes.status === 202,
        `SHIP phải trả 200 hoặc 202, nhận ${shipRes.status}`
      );
      if (shipRes.data?.status === 'SHIPPED') {
        sellerOrderStatus = 'SHIPPED';
        sellerOrderVersion = Number(shipRes.data?.version ?? sellerOrderVersion + 1);
      }
    }
  });

  await runner.test('Seller: GET /seller/orders/export — xuất báo cáo CSV với ISO-8601 UTC', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const nowIso = new Date().toISOString();
    const weekAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const exportRes = await client.get('/seller/orders/export', {
      role: 'seller',
      params: { from: weekAgoIso, to: nowIso, format: 'csv' },
    });
    assertOk(exportRes, 'GET /seller/orders/export');
    if (!CONFIG.dryRun) {
      assert(Boolean(exportRes.data?.export_url), 'Thiếu export_url trong kết quả export');
    }
  });

  await runner.test('Buyer & Seller Cancel Policy: kiểm tra xung đột version/trạng thái', async () => {
    if (!client.getToken('buyer') || !client.getToken('seller')) {
      skip('Thiếu token Buyer hoặc Seller');
    }

    if (CONFIG.dryRun) {
      await client.patch(
        '/orders/ord-demo/cancel',
        { reason: 'BUYER_REQUEST', version: 1 },
        { role: 'buyer', idempotent: true }
      );
      await client.post(
        '/seller/orders/ord-demo/cancel',
        { reason: 'OUT_OF_STOCK', version: 1 },
        { role: 'seller', idempotent: true }
      );
      return;
    }

    if (buyerOrderId) {
      const conflictRes = await client.patch(
        `/orders/${buyerOrderId}/cancel`,
        { reason: 'Kiểm tra xung đột version/state', version: 999999 },
        { role: 'buyer', idempotent: true }
      );
      assert(
        conflictRes.status === 409,
        `Cancel sai version/state phải trả 409, nhận ${conflictRes.status}`
      );
    }

    if (sellerOrderId && (sellerOrderStatus === 'SHIPPED' || sellerOrderStatus === 'DELIVERED')) {
      const sellerBlockedRes = await client.post(
        `/seller/orders/${sellerOrderId}/cancel`,
        { reason: 'SELLER_REQUEST', version: sellerOrderVersion },
        { role: 'seller', idempotent: true }
      );
      assert(
        sellerBlockedRes.status === 409,
        `Seller cancel đơn ${sellerOrderStatus} phải trả 409, nhận ${sellerBlockedRes.status}`
      );
    }
  });

  await runner.test('Admin: GET /admin/orders & GET /admin/orders/{id} — kiểm tra Phase 3B read-only', async () => {
    if (!client.getToken('admin')) skip('Chưa có token Admin');
    const listRes = await client.get('/admin/orders', {
      role: 'admin',
      params: { page: 1, size: 10 },
    });
    if (!CONFIG.dryRun && listRes.status === 403) {
      skip('Token Admin không có quyền SUPER_ADMIN/FINANCE_OPS/SUPPORT_VIEWER cho /admin/orders');
    }
    assertOk(listRes, 'GET /admin/orders');

    const adminItems = Array.isArray(listRes.data) ? listRes.data : listRes.data?.items || [];
    const targetAdminOrderId =
      adminItems[0]?.order_id || adminItems[0]?.id || buyerOrderId || (CONFIG.dryRun ? 'ord-demo' : null);
    if (targetAdminOrderId) {
      const detailRes = await client.get(`/admin/orders/${targetAdminOrderId}`, { role: 'admin' });
      assertOk(detailRes, 'GET /admin/orders/{orderId}');
    }
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
