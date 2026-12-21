import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('08-payment-finance');

  await ensureRoleToken(client, state, 'seller', { allowSignup: true });
  await ensureRoleToken(client, state, 'admin');
  await ensureRoleToken(client, state, 'buyer', { allowSignup: true });

  await runner.test('Seller: GET /seller/wallet & /seller/wallet/ledger — số dư ví & sổ cái', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const walletRes = await client.get('/seller/wallet', { role: 'seller' });
    assertOk(walletRes, 'GET /seller/wallet');

    const ledgerRes = await client.get('/seller/wallet/ledger', {
      role: 'seller',
      params: { page: 1, size: 20 },
    });
    assertOk(ledgerRes, 'GET /seller/wallet/ledger');
  });

  await runner.test('Seller: GET /seller/revenue & /seller/payouts — báo cáo doanh thu & lịch sử rút tiền', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const now = new Date();
    const to = now.toISOString().slice(0, 10);
    const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const revRes = await client.get('/seller/revenue', {
      role: 'seller',
      params: { from, to, granularity: 'DAY' },
    });
    assertOk(revRes, 'GET /seller/revenue');

    const payoutsRes = await client.get('/seller/payouts', {
      role: 'seller',
      params: { page: 1, size: 20 },
    });
    assertOk(payoutsRes, 'GET /seller/payouts');
  });

  await runner.test('Admin: GET /admin/finance/summary, /export, /reconciliation, /fees, /taxes, /settlements', async () => {
    if (!client.getToken('admin')) skip('Chưa có token Admin');
    const summaryRes = await client.get('/admin/finance/summary', { role: 'admin' });
    assertOk(summaryRes, 'GET /admin/finance/summary');

    const exportRes = await client.get('/admin/finance/summary/export', { role: 'admin' });
    assertOk(exportRes, 'GET /admin/finance/summary/export');

    const reconRes = await client.get('/admin/payments/reconciliation', {
      role: 'admin',
      params: { page: 1, size: 20 },
    });
    assertOk(reconRes, 'GET /admin/payments/reconciliation');

    const feesRes = await client.get('/admin/fees', { role: 'admin' });
    assertOk(feesRes, 'GET /admin/fees');

    const taxesRes = await client.get('/admin/taxes', { role: 'admin' });
    assertOk(taxesRes, 'GET /admin/taxes');

    const settleRes = await client.get('/admin/settlements', {
      role: 'admin',
    });
    assertOk(settleRes, 'GET /admin/settlements');
  });

  await runner.test('Buyer: GET /payments/{paymentId} — kiểm tra trạng thái thanh toán nếu có', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const paymentId = state.orders?.[0]?.payment_id;
    if (!paymentId && !CONFIG.dryRun) skip('Chưa có payment_id từ đơn hàng VNPAY');

    const res = await client.get(`/payments/${paymentId || 'pay-demo'}`, { role: 'buyer' });
    assertOk(res, 'GET /payments/{paymentId}');
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
