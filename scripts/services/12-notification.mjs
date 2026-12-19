import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('12-notification');

  await ensureRoleToken(client, state, 'buyer', { allowSignup: true });
  await ensureRoleToken(client, state, 'admin', { allowSignup: false });

  let notificationId = null;

  await runner.test('Buyer: GET /notifications — danh sách thông báo của người dùng', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const res = await client.get('/notifications', {
      role: 'buyer',
      params: { page: 1, size: 20 },
    });
    if (!CONFIG.dryRun && res.status === 404) {
      skip('Notification service chưa được mount trên Gateway');
    }
    assertOk(res, 'GET /notifications');
    if (!CONFIG.dryRun) {
      const list = Array.isArray(res.data) ? res.data : res.data?.items || [];
      notificationId = list[0]?.notification_id || list[0]?.id || null;
    }
  });

  await runner.test('Buyer: GET /notifications/unread-count — đếm thông báo chưa đọc', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const res = await client.get('/notifications/unread-count', { role: 'buyer' });
    assertOk(res, 'GET /notifications/unread-count');
  });

  await runner.test('Buyer: PATCH /notifications/{id}/read & /read-all — đánh dấu đã đọc', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const targetId = notificationId || (CONFIG.dryRun ? 'ntf-demo-001' : null);
    if (targetId) {
      const oneRes = await client.patch(`/notifications/${targetId}/read`, {}, { role: 'buyer' });
      assertOk(oneRes, 'PATCH /notifications/{id}/read');
    }
    const allRes = await client.patch('/notifications/read-all', {}, { role: 'buyer' });
    assertOk(allRes, 'PATCH /notifications/read-all');
  });

  await runner.test('Buyer: GET & PUT /notifications/preferences — cấu hình kênh nhận thông báo', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const getRes = await client.get('/notifications/preferences', { role: 'buyer' });
    assertOk(getRes, 'GET /notifications/preferences');

    const putRes = await client.put(
      '/notifications/preferences',
      { category: 'MARKETING', channel: 'EMAIL', status: 'DISABLED' },
      { role: 'buyer' }
    );
    assertOk(putRes, 'PUT /notifications/preferences');
  });

  await runner.test('Admin: GET /admin/notifications/deliveries — nhật ký gửi thông báo', async () => {
    if (!client.getToken('admin')) skip('Chưa có token Admin');
    const res = await client.get('/admin/notifications/deliveries', {
      role: 'admin',
      params: { page: 1, size: 20 },
    });
    assertOk(res, 'GET /admin/notifications/deliveries');
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
