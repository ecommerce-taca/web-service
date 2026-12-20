import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

const DEMO_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('11-message-chat');

  await ensureRoleToken(client, state, 'buyer', { allowSignup: true });

  let conversationId = null;
  let sentMessageId = null;
  let sentMessageVersion = 1;

  await runner.test('Buyer: GET /conversations — danh sách hội thoại với Shop', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const res = await client.get('/conversations', {
      role: 'buyer',
      params: { page: 1, size: 20 },
    });
    if (!CONFIG.dryRun && res.status === 404) {
      skip('Messaging service chưa được mount trên Gateway');
    }
    assertOk(res, 'GET /conversations');
    if (!CONFIG.dryRun) {
      const list = Array.isArray(res.data) ? res.data : res.data?.items || [];
      conversationId = list[0]?.conversation_id || list[0]?.id || null;
    }
  });

  await runner.test('Buyer: POST /conversations & GET /conversations/{id} — tạo/lấy hội thoại', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const targetShopId = state?.shopId || '01912f31-7a1b-7c12-9c55-8b1c34a6d921';
    const targetSellerId = state?.sellerUserId || `shop:${targetShopId}`;

    const createRes = await client.post(
      '/conversations',
      {
        type: 'BUYER_SELLER',
        participant_user_ids: [targetSellerId],
        shop_id: targetShopId,
        shop_name: 'Taca Official Store',
      },
      { role: 'buyer', idempotent: true }
    );
    assertOk(createRes, 'POST /conversations');

    conversationId =
      createRes?.data?.conversation_id || conversationId || (CONFIG.dryRun ? 'cv-demo-001' : null);

    if (conversationId) {
      const detailRes = await client.get(`/conversations/${conversationId}`, { role: 'buyer' });
      assertOk(detailRes, 'GET /conversations/{id}');
    }
  });

  await runner.test('Buyer: GET/POST/PATCH/DELETE messages & PATCH /read', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const convId = conversationId || (CONFIG.dryRun ? 'cv-demo-001' : null);
    if (!convId) skip('Chưa có conversationId để test tin nhắn');

    const historyRes = await client.get(`/conversations/${convId}/messages`, {
      role: 'buyer',
      params: { limit: 50 },
    });
    assertOk(historyRes, 'GET /conversations/{id}/messages');

    const sendRes = await client.post(
      `/conversations/${convId}/messages`,
      {
        client_message_id: `cli-test-${Date.now()}`,
        body: 'Shop cho mình hỏi sản phẩm này còn sẵn hàng giao ngay không ạ?',
      },
      { role: 'buyer', idempotent: true }
    );
    assertOk(sendRes, 'POST /conversations/{id}/messages');

    sentMessageId = sendRes?.data?.message_id || (CONFIG.dryRun ? 'msg-demo-001' : null);
    sentMessageVersion = Number(sendRes?.data?.version || 1);
    const sentSeq = Number(sendRes?.data?.sequence || 1);

    if (sentMessageId) {
      const editRes = await client.patch(
        `/messages/${sentMessageId}`,
        {
          version: sentMessageVersion,
          body: 'Shop cho mình hỏi sản phẩm này còn màu đen giao ngay không ạ?',
        },
        { role: 'buyer' }
      );
      assertOk(editRes, 'PATCH /messages/{messageId}');
      sentMessageVersion = Number(editRes?.data?.version || sentMessageVersion + 1);

      const delRes = await client.delete(`/messages/${sentMessageId}`, {
        role: 'buyer',
        body: { version: sentMessageVersion },
      });
      assertOk(delRes, 'DELETE /messages/{messageId}');
    }

    const readRes = await client.patch(
      `/conversations/${convId}/read`,
      { last_read_sequence: sentSeq, delivered_sequence: sentSeq },
      { role: 'buyer' }
    );
    assertOk(readRes, 'PATCH /conversations/{id}/read');
  });

  await runner.test('Buyer: POST attachments upload-url & complete (contract check)', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const convId = conversationId || (CONFIG.dryRun ? 'cv-demo-001' : null);
    if (!convId) skip('Chưa có conversationId để test attachment');

    const uploadRes = await client.post(
      `/conversations/${convId}/attachments/upload-url`,
      {
        content_type: 'image/png',
        size_bytes: 1024,
        sha256: DEMO_SHA256,
      },
      { role: 'buyer' }
    );
    assertOk(uploadRes, 'POST /conversations/{id}/attachments/upload-url');

    if (CONFIG.dryRun) {
      const completeRes = await client.post(
        '/attachments/att-demo-001/complete',
        {
          object_key: `conversations/${convId}/att-demo-001.png`,
          sha256: DEMO_SHA256,
        },
        { role: 'buyer' }
      );
      assertOk(completeRes, 'POST /attachments/{attachmentId}/complete');
    }
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
