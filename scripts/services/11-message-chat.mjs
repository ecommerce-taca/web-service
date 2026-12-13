import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('11-message-chat');

  await ensureRoleToken(client, state, 'buyer', { allowSignup: true });

  let conversationId = null;

  await runner.test('Buyer: GET /conversations — danh sách hội thoại với Shop', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const res = await client.get('/conversations', { role: 'buyer' });
    if (!CONFIG.dryRun && res.status === 404) {
      skip('Messaging service chưa được mount trên Gateway');
    }
    assertOk(res, 'GET /conversations');
    if (!CONFIG.dryRun) {
      const list = Array.isArray(res.data) ? res.data : res.data?.items || [];
      conversationId = list[0]?.id || list[0]?.conversation_id || null;
    }
  });

  await runner.test('Buyer: GET & POST /conversations/{id}/messages — đọc & gửi tin nhắn', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    if (!conversationId && !CONFIG.dryRun) skip('Chưa có conversationId để test gửi tin nhắn');

    const convId = conversationId || 'conv-demo';
    const historyRes = await client.get(`/conversations/${convId}/messages`, {
      role: 'buyer',
      params: { limit: 20 },
    });
    assertOk(historyRes, 'GET /conversations/{id}/messages');

    const sendRes = await client.post(
      `/conversations/${convId}/messages`,
      {
        body: 'Shop cho mình hỏi sản phẩm này còn sẵn hàng giao ngay không ạ?',
        attachment_ids: [],
      },
      { role: 'buyer', idempotent: true }
    );
    assertOk(sendRes, 'POST /conversations/{id}/messages');

    const sentSeq = sendRes?.data?.sequence || 1;
    await client.patch(
      `/conversations/${convId}/read`,
      { last_read_sequence: sentSeq, delivered_sequence: sentSeq },
      { role: 'buyer' }
    );
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
