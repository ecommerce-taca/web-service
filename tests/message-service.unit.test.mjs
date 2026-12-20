import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lookupBusinessError } from '../shared/utils/error-registry.js';
import {
  createMessageApi,
  isMessageEditable,
  MESSAGE_EDIT_WINDOW_MS,
  resolveShopConversationParticipantId,
} from '../shared/utils/message.api.js';
import { MessageWsClient } from '../shared/utils/message-ws.client.js';

const ALL_MESSAGE_ERROR_CODES = [
  'MESSAGE_INVALID_INPUT',
  'MESSAGE_UNAUTHENTICATED',
  'MESSAGE_FORBIDDEN',
  'CONVERSATION_NOT_FOUND',
  'CONVERSATION_CLOSED',
  'MESSAGE_NOT_FOUND',
  'MESSAGE_EDIT_EXPIRED',
  'MESSAGE_IDEMPOTENCY_CONFLICT',
  'MESSAGE_VERSION_CONFLICT',
  'MESSAGE_ATTACHMENT_INVALID',
  'MESSAGE_ATTACHMENT_LIMIT_EXCEEDED',
  'MESSAGE_RATE_LIMITED',
  'MESSAGE_DEPENDENCY_UNAVAILABLE',
  'MESSAGE_INTERNAL_ERROR',
];

test('message-service: all 14 BE error codes are registered with safe Vietnamese copy', () => {
  for (const code of ALL_MESSAGE_ERROR_CODES) {
    const entry = lookupBusinessError(code);
    assert.ok(entry, `Missing error registry entry for ${code}`);
    assert.equal(entry.code, code);
    assert.ok(entry.message.length > 10);
  }
});

test('message-service: createMessageApi sends strict BE DTOs for all 10 REST endpoints', async () => {
  const calls = [];
  const fakeClient = {
    get: async (url, config) => {
      calls.push({ method: 'GET', url, config });
      return { data: [], meta: { has_more: false, next_after_sequence: 0 } };
    },
    post: async (url, body, config) => {
      calls.push({ method: 'POST', url, body, config });
      return { data: { conversation_id: 'cv-1', message_id: 'msg-1', attachment_id: 'att-1' } };
    },
    patch: async (url, body, config) => {
      calls.push({ method: 'PATCH', url, body, config });
      return { data: { message_id: 'msg-1', version: 2 } };
    },
    delete: async (url, config) => {
      calls.push({ method: 'DELETE', url, config });
      return { data: { message_id: 'msg-1', deleted: true } };
    },
  };

  const api = createMessageApi({ apiClient: fakeClient, isMockMode: () => false });

  await api.listConversations({ status: 'ACTIVE', type: 'BUYER_SELLER', page: 1, size: 20 });
  await api.createOrGetConversation(
    {
      type: 'ORDER_CONTEXT',
      participant_user_ids: ['seller-1'],
      shop_id: 'shop-1',
      shop_name: 'Taca Store',
      context_type: 'ORDER',
      context_id: 'ord-1',
      context_label: 'ORD-001',
    },
    { idempotencyKey: 'conv-key-1' }
  );
  await api.getConversationById('cv-1');
  await api.listMessages('cv-1', { before_sequence: 20, limit: 30 });
  await api.sendMessage(
    'cv-1',
    { client_message_id: 'cli-1', body: 'Xin chào', attachment_ids: ['att-1'] },
    { idempotencyKey: 'msg-key-1' }
  );
  await api.editMessage('msg-1', { version: 1, body: 'Xin chào shop' });
  await api.deleteMessage('msg-1', { version: 2 });
  await api.markRead('cv-1', { last_read_sequence: 5, delivered_sequence: 5 });
  await api.createAttachmentUploadUrl('cv-1', {
    content_type: 'image/png',
    size_bytes: 2048,
    sha256: 'a'.repeat(64),
  });
  await api.completeAttachment('att-1', {
    object_key: 'conversations/cv-1/att-1.png',
    sha256: 'a'.repeat(64),
  });

  assert.equal(calls.length, 10);
  assert.deepEqual(calls[3].config.params, { limit: 30, before_sequence: 20 });
  assert.deepEqual(calls[4].body, {
    client_message_id: 'cli-1',
    body: 'Xin chào',
    attachment_ids: ['att-1'],
  });
  assert.equal(calls[4].config.headers['Idempotency-Key'], 'msg-key-1');
  assert.deepEqual(calls[5].body, { version: 1, body: 'Xin chào shop' });
  assert.deepEqual(calls[6].config.data, { version: 2 });
  assert.equal(calls[8].url, '/conversations/cv-1/attachments/upload-url');
  assert.equal(calls[9].url, '/attachments/att-1/complete');
});

test('message-service: isMessageEditable enforces 15-minute window and sender ownership', () => {
  const now = Date.now();
  const ownRecent = {
    sender_user_id: 'u-1',
    deleted: false,
    moderation_status: 'ACCEPTED',
    created_at: new Date(now - 5 * 60 * 1000).toISOString(),
  };
  const ownExpired = {
    ...ownRecent,
    created_at: new Date(now - MESSAGE_EDIT_WINDOW_MS - 1000).toISOString(),
  };
  const otherUser = { ...ownRecent, sender_user_id: 'u-2' };

  assert.equal(isMessageEditable(ownRecent, 'u-1', now), true);
  assert.equal(isMessageEditable(ownExpired, 'u-1', now), false);
  assert.equal(isMessageEditable(otherUser, 'u-1', now), false);
  assert.equal(resolveShopConversationParticipantId({ shopId: 's-1', sellerUserId: 'u-seller' }), 'u-seller');
  assert.equal(resolveShopConversationParticipantId({ shopId: 's-1' }), 'shop:s-1');
});

test('message-service: MessageWsClient handshakes with bearer subprotocol and syncs joined rooms on open', async () => {
  const sentFrames = [];
  let createdProtocols = null;

  class FakeWebSocket {
    constructor(url, protocols) {
      this.url = url;
      createdProtocols = protocols;
      this.readyState = 1;
    }
    send(payload) {
      sentFrames.push(JSON.parse(payload));
    }
    close() {
      this.readyState = 3;
    }
  }

  const ws = new MessageWsClient({
    getWsUrl: () => 'ws://localhost:8090/ws/messages',
    getAccessToken: () => 'jwt-token-abc',
    WebSocketImpl: FakeWebSocket,
  });

  ws.joinConversation('cv-99', 12);
  await ws.connect();
  ws.socket.onopen();

  assert.deepEqual(createdProtocols, ['bearer', 'jwt-token-abc']);
  assert.equal(sentFrames[0].event, 'conversation.join');
  assert.equal(sentFrames[0].data.conversation_id, 'cv-99');
  assert.equal(sentFrames[1].event, 'conversation.sync');
  assert.equal(sentFrames[1].data.after_sequence, 12);

  ws.disconnect();
});

test('message-service: Web useChatRoom & Mobile ChatRoom handle message.edited, message.deleted and BLOCKED status', () => {
  const root = process.cwd();
  const useChatSrc = fs.readFileSync(path.join(root, 'shared/utils/useChatRoom.js'), 'utf8');
  const mobileRoomSrc = fs.readFileSync(path.join(root, 'mobile/app/messages/[id].jsx'), 'utf8');
  const buyerWidgetSrc = fs.readFileSync(
    path.join(root, 'apps/buyer/src/features/chat/components/BuyerFloatingChatWidget.jsx'),
    'utf8'
  );
  const sellerPageSrc = fs.readFileSync(
    path.join(root, 'apps/seller/src/features/messages/pages/SellerMessagesPage.jsx'),
    'utf8'
  );

  assert.match(useChatSrc, /message\.edited/);
  assert.match(useChatSrc, /message\.deleted/);
  assert.match(mobileRoomSrc, /message\.edited/);
  assert.match(mobileRoomSrc, /message\.deleted/);
  assert.match(buyerWidgetSrc, /BLOCKED/);
  assert.match(sellerPageSrc, /BLOCKED/);
  assert.match(mobileRoomSrc, /BLOCKED/);
});
