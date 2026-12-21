import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('06-voucher');

  await ensureRoleToken(client, state, 'admin');
  await ensureRoleToken(client, state, 'seller', { allowSignup: true });
  await ensureRoleToken(client, state, 'buyer', { allowSignup: true });

  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
  const platformCode = 'TACAALL30K';
  const shopCode = 'TACASHOP10';

  await runner.test('Admin: POST & GET /admin/vouchers — tạo voucher toàn sàn', async () => {
    if (!client.getToken('admin')) skip('Chưa có token Admin');
    const listRes = await client.get('/admin/vouchers', {
      role: 'admin',
      params: { page: 1, size: 20 },
    });
    assertOk(listRes, 'GET /admin/vouchers');

    const createRes = await client.post(
      '/admin/vouchers',
      {
        code: platformCode,
        title: 'Giảm 30K cho đơn đa ngành từ 200K',
        scope: 'PLATFORM',
        discount_type: 'FIXED',
        value: 30000,
        min_order: 200000,
        usage_limit: 500,
        starts_at: now.toISOString(),
        expires_at: nextMonth.toISOString(),
      },
      {
        role: 'admin',
        idempotent: true,
        headers: { 'X-MFA-Step-Up': 'true' },
      }
    );
    if (
      !createRes.ok &&
      (createRes.status === 409 ||
        createRes.error?.code === 'CHECKOUT_VOUCHER_CODE_EXISTS' ||
        createRes.error?.code === 'ORDER_VOUCHER_CODE_EXISTS')
    ) {
      return;
    }
    assertOk(createRes, 'POST /admin/vouchers');
  });

  await runner.test('Seller: POST & GET /seller/vouchers — tạo voucher cửa hàng', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const listRes = await client.get('/seller/vouchers', {
      role: 'seller',
      params: { page: 1, size: 20 },
    });
    assertOk(listRes, 'GET /seller/vouchers');

    const createRes = await client.post(
      '/seller/vouchers',
      {
        code: shopCode,
        title: 'Giảm 10% tối đa 50K toàn shop',
        discount_type: 'PERCENT',
        value: 10,
        max_discount_amount: 50000,
        min_order: 150000,
        usage_limit: 200,
        starts_at: now.toISOString(),
        expires_at: nextMonth.toISOString(),
      },
      { role: 'seller', idempotent: true }
    );
    if (
      !createRes.ok &&
      (createRes.status === 409 || createRes.error?.code === 'CHECKOUT_VOUCHER_CODE_EXISTS')
    ) {
      return;
    }
    assertOk(createRes, 'POST /seller/vouchers');
  });

  await runner.test('Buyer: GET /vouchers & /vouchers/validate — kiểm tra áp dụng mã giảm giá', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const listRes = await client.get('/vouchers', {
      role: 'buyer',
      params: { page: 1, size: 20 },
    });
    assertOk(listRes, 'GET /vouchers');

    let cartId = CONFIG.dryRun ? 'cart-demo' : null;
    if (!CONFIG.dryRun) {
      const cartRes = await client.get('/cart', { role: 'buyer' });
      cartId = cartRes.data?.cart_id || cartRes.data?.id || null;
      if (!cartId) {
        skip('Buyer chưa có cart_id để gọi GET /vouchers/validate');
      }
    }

    const validateRes = await client.get('/vouchers/validate', {
      role: 'buyer',
      params: { code: platformCode, cart_id: cartId },
    });
    if (!CONFIG.dryRun && validateRes.status === 404) {
      skip('Voucher chưa khả dụng để validate');
    }
    assertOk(validateRes, 'GET /vouchers/validate');
    state.vouchers = [platformCode, shopCode];
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
