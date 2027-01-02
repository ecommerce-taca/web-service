import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lookupBusinessError } from '../shared/utils/error-registry.js';
import {
  MESSAGE_MAX_ATTACHMENTS,
  computeSha256Hex,
  createMessageApi,
  formatAttachmentMeta,
  formatMessageDateSeparator,
  getConversationContextPrefix,
  getConversationReadOnlyMeta,
  isMessageEditable,
  mergeMessagesBySequence,
  MESSAGE_EDIT_WINDOW_MS,
  resolveShopConversationParticipantId,
} from '../shared/utils/message.api.js';
import { MessageWsClient, isJwtTokenExpired } from '../shared/utils/message-ws.client.js';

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
  assert.match(buyerWidgetSrc, /getConversationReadOnlyMeta/);
  assert.match(sellerPageSrc, /getConversationReadOnlyMeta/);
  assert.match(mobileRoomSrc, /getConversationReadOnlyMeta/);
});

test('message-service [P0-01]: computeSha256Hex falls back to pure-JS FIPS 180-4 when SubtleCrypto is unavailable', async () => {
  const bytes = new TextEncoder().encode('abc');
  const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

  const origDesc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', {
    value: {},
    configurable: true,
    writable: true,
  });
  try {
    const hex = await computeSha256Hex(bytes);
    assert.equal(hex, expected);
  } finally {
    if (origDesc) {
      Object.defineProperty(globalThis, 'crypto', origDesc);
    }
  }
});

test('message-service [P1-03/P1-04/P1-05]: listConversations forwards q<=100, mergeMessagesBySequence dedups client_message_id, max attachments is 6', async () => {
  assert.equal(MESSAGE_MAX_ATTACHMENTS, 6);

  const calls = [];
  const fakeClient = {
    get: async (url, config) => {
      calls.push({ url, config });
      return { data: [], meta: { page: 1, size: 20, total: 0, total_pages: 0 } };
    },
  };
  const api = createMessageApi({ apiClient: fakeClient, isMockMode: () => false });
  await api.listConversations({ q: `  ${'a'.repeat(130)}  `, page: 1, size: 20 });
  assert.equal(calls[0].config.params.q.length, 100);

  const merged = mergeMessagesBySequence(
    [
      { client_message_id: 'cli-1', sequence: 0, body: 'optimistic', created_at: '2026-12-21T01:00:00Z' },
    ],
    [
      { message_id: 'msg-1', client_message_id: 'cli-1', sequence: 5, body: 'confirmed', created_at: '2026-12-21T01:00:01Z' },
    ]
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].message_id, 'msg-1');
  assert.equal(merged[0].sequence, 5);
});

test('message-service [P1-02]: MessageWsClient detects expired JWT and refreshes access token before connecting', async () => {
  const makeJwt = (expSec) => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'u-1', exp: expSec })).toString('base64url');
    return `${header}.${payload}.sig`;
  };

  const expiredToken = makeJwt(Math.floor(Date.now() / 1000) - 60);
  const freshToken = makeJwt(Math.floor(Date.now() / 1000) + 900);

  assert.equal(isJwtTokenExpired(expiredToken), true);
  assert.equal(isJwtTokenExpired(freshToken), false);

  let usedProtocols = null;
  let refreshCalledWith = null;

  class FakeWebSocket {
    constructor(_url, protocols) {
      usedProtocols = protocols;
      this.readyState = 1;
    }
    send() {}
    close() {
      this.readyState = 3;
    }
  }

  const ws = new MessageWsClient({
    getWsUrl: () => 'ws://localhost:8090/ws/messages',
    getAccessToken: () => expiredToken,
    refreshAccessToken: async (failed) => {
      refreshCalledWith = failed;
      return freshToken;
    },
    WebSocketImpl: FakeWebSocket,
  });

  await ws.connect();
  assert.equal(refreshCalledWith, expiredToken);
  assert.deepEqual(usedProtocols, ['bearer', freshToken]);
  ws.disconnect();
});

test('message-service [P0-02/P0-03/P1-01/P1-06..09]: source invariants across Web and Mobile', () => {
  const root = process.cwd();
  const useChatSrc = fs.readFileSync(path.join(root, 'shared/utils/useChatRoom.js'), 'utf8');
  const buyerProviderSrc = fs.readFileSync(
    path.join(root, 'apps/buyer/src/features/chat/contexts/BuyerChatProvider.jsx'),
    'utf8'
  );
  const sellerPageSrc = fs.readFileSync(
    path.join(root, 'apps/seller/src/features/messages/pages/SellerMessagesPage.jsx'),
    'utf8'
  );
  const mobileIndexSrc = fs.readFileSync(path.join(root, 'mobile/app/messages/index.jsx'), 'utf8');
  const mobileRoomSrc = fs.readFileSync(path.join(root, 'mobile/app/messages/[id].jsx'), 'utf8');

  // P0-02: strict context & ACTIVE status matching + error surfacing
  assert.match(buyerProviderSrc, /c\.status !== 'ACTIVE'/);
  assert.match(buyerProviderSrc, /cType === expectedCtxType && cId === expectedCtxId/);
  assert.match(buyerProviderSrc, /setOpenConversationError/);

  // P0-03: ignore self-echo message.read / message.delivered
  assert.match(useChatSrc, /String\(data\.user_id\) === String\(currentUserIdRef\.current\)/);
  assert.match(mobileRoomSrc, /String\(data\.user_id\) === String\(currentUserId\)/);

  // P1-01: handle BE conversation.updated
  assert.match(useChatSrc, /event === 'conversation\.updated'/);
  assert.match(mobileIndexSrc, /event === 'conversation\.updated'/);

  // P1-06 & P1-07: Mobile focus refetch, Guest guard, pickers & silent 409 reload
  assert.match(mobileIndexSrc, /useFocusEffect/);
  assert.match(mobileIndexSrc, /Đăng nhập để xem tin nhắn/);
  assert.match(mobileRoomSrc, /expo-image-picker/);
  assert.match(mobileRoomSrc, /expo-document-picker/);
  assert.match(mobileRoomSrc, /loadRoom\(\{ silent: true \}\)/);

  // P1-08: reactive Seller user listener
  assert.match(sellerPageSrc, /addEventListener\('auth:logout'/);

  // P2 & UX-Friction invariants
  assert.doesNotMatch(sellerPageSrc, /Ngữ cảnh \(\{/);
  assert.match(sellerPageSrc, /<textarea/);
  assert.match(mobileRoomSrc, /formatMessageTime/);
  assert.match(mobileRoomSrc, /formatMessageDateSeparator/);
  assert.match(mobileRoomSrc, /behavior=\{Platform\.OS === 'ios' \? 'padding' : undefined\}/);
});

test('message-service [P2/UX]: shared formatters map Vietnamese labels, read-only states, attachment sizes and date separators', () => {
  assert.equal(getConversationContextPrefix('ORDER'), 'Đơn hàng');
  assert.equal(getConversationContextPrefix('PRODUCT'), 'Sản phẩm');
  assert.equal(getConversationContextPrefix('SHOP'), 'Gian hàng');
  assert.equal(getConversationContextPrefix('SUPPORT_TICKET'), 'Yêu cầu hỗ trợ');

  assert.equal(getConversationReadOnlyMeta('ARCHIVED').badge, 'Đã lưu trữ');
  assert.equal(getConversationReadOnlyMeta('CLOSED').badge, 'Đã đóng');
  assert.equal(getConversationReadOnlyMeta('BLOCKED').badge, 'Đã bị khóa');
  assert.equal(getConversationReadOnlyMeta('ACTIVE').isReadOnly, false);

  assert.equal(
    formatAttachmentMeta({ content_type: 'application/pdf', size_bytes: 1572864 }),
    'PDF · 1,5 MB'
  );
  assert.equal(
    formatAttachmentMeta({ content_type: 'text/plain', size_bytes: 14336 }),
    'TXT · 14 KB'
  );

  const now = new Date('2026-12-21T14:00:00');
  assert.equal(formatMessageDateSeparator('2026-12-21T09:15:00', now), 'Hôm nay');
  assert.equal(formatMessageDateSeparator('2026-12-20T22:00:00', now), 'Hôm qua');
});
