import defaultApiClient, {
  isMockMode as defaultIsMockMode,
  createResponseEnvelope,
  unwrapApiResponse,
} from './api-client';
import { sha256Bytes } from './file-hash';

/**
 * Shared Message Service Client (ecommerce-taca/message-service @ develop)
 * Khớp 100% 10 REST endpoints (strict ValidationPipe forbidNonWhitelisted):
 * 1. GET    /api/v1/conversations
 * 2. POST   /api/v1/conversations
 * 3. GET    /api/v1/conversations/{conversationId}
 * 4. GET    /api/v1/conversations/{conversationId}/messages
 * 5. POST   /api/v1/conversations/{conversationId}/messages
 * 6. PATCH  /api/v1/messages/{messageId}
 * 7. DELETE /api/v1/messages/{messageId}
 * 8. PATCH  /api/v1/conversations/{conversationId}/read
 * 9. POST   /api/v1/conversations/{conversationId}/attachments/upload-url
 * 10. POST  /api/v1/attachments/{attachmentId}/complete
 */

export const MESSAGE_ALLOWED_MIME_TYPES = Object.freeze({
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
});

export const MESSAGE_MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MESSAGE_MAX_ATTACHMENTS = 6;
export const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;
export const MESSAGE_MAX_BODY_LENGTH = 5000;

export const getConversationContextPrefix = (contextType) => {
  switch (String(contextType || '').toUpperCase()) {
    case 'ORDER':
      return 'Đơn hàng';
    case 'PRODUCT':
      return 'Sản phẩm';
    case 'SHOP':
      return 'Gian hàng';
    case 'SUPPORT_TICKET':
      return 'Yêu cầu hỗ trợ';
    default:
      return '';
  }
};

export const getConversationReadOnlyMeta = (status) => {
  const normalized = String(status || '').toUpperCase();
  if (normalized === 'BLOCKED') {
    return {
      isReadOnly: true,
      badge: 'Đã bị khóa',
      notice: 'Cuộc trò chuyện này đã bị khóa, không thể gửi tin nhắn mới.',
    };
  }
  if (normalized === 'ARCHIVED') {
    return {
      isReadOnly: true,
      badge: 'Đã lưu trữ',
      notice: 'Cuộc trò chuyện này đã được lưu trữ, chỉ có thể xem lại lịch sử.',
    };
  }
  if (normalized === 'CLOSED') {
    return {
      isReadOnly: true,
      badge: 'Đã đóng',
      notice: 'Cuộc trò chuyện này đã đóng.',
    };
  }
  return { isReadOnly: false, badge: '', notice: '' };
};

export const formatMessageTime = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
};

export const formatMessageFullDateTime = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const day = date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  return `${time} · ${day}`;
};

export const getMessageDateKey = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const formatMessageDateSeparator = (iso, nowDate = new Date()) => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const targetDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const diffDays = Math.round((today.getTime() - targetDay.getTime()) / (24 * 60 * 60 * 1000));

  if (diffDays === 0) return 'Hôm nay';
  if (diffDays === 1) return 'Hôm qua';
  return date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export const formatAttachmentSize = (sizeBytes) => {
  const bytes = Number(sizeBytes || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${bytes} B`;
};

export const formatAttachmentMeta = (att = {}) => {
  const mime = String(att.content_type || '').toLowerCase();
  const typeLabel =
    mime === 'application/pdf'
      ? 'PDF'
      : mime === 'text/plain'
        ? 'TXT'
        : mime.startsWith('image/')
          ? 'Ảnh'
          : 'Tệp đính kèm';
  const sizeLabel = formatAttachmentSize(att.size_bytes);
  return sizeLabel ? `${typeLabel} · ${sizeLabel}` : typeLabel;
};

/**
 * Gộp và khử trùng lặp tin nhắn theo message_id / client_message_id và sắp xếp theo sequence tăng dần.
 */
export const mergeMessagesBySequence = (prevList = [], incomingList = []) => {
  const byKey = new Map();
  const upsert = (msg) => {
    if (!msg) return;
    const key = msg.message_id || msg.client_message_id;
    if (!key) return;
    if (msg.message_id && msg.client_message_id) {
      for (const [existingKey, existing] of byKey.entries()) {
        if (
          existingKey !== msg.message_id &&
          existing.client_message_id &&
          existing.client_message_id === msg.client_message_id
        ) {
          byKey.delete(existingKey);
        }
      }
    }
    byKey.set(key, { ...(byKey.get(key) || {}), ...msg });
  };

  prevList.forEach(upsert);
  incomingList.forEach(upsert);

  return Array.from(byKey.values()).sort((a, b) => {
    const seqA = Number(a.sequence || 0);
    const seqB = Number(b.sequence || 0);
    if (seqA !== seqB) return seqA - seqB;
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  });
};

export const generateMessageIdempotencyKey = (prefix = 'msg') => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const readBlobAsArrayBuffer = (blob) =>
  new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('Định dạng tệp không hỗ trợ tính SHA-256.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Không thể đọc dữ liệu tệp.'));
    reader.readAsArrayBuffer(blob);
  });

/**
 * Tính SHA-256 (64-character lowercase hex) cho File/Blob/ArrayBuffer/Uint8Array.
 * Ưu tiên Web Crypto API; tự động fallback sang pure-JS FIPS 180-4 SHA-256 trên HTTP/LAN hoặc React Native.
 */
export const computeSha256Hex = async (input) => {
  if (!input) {
    throw new Error('Thiếu dữ liệu tệp để tính mã kiểm tra SHA-256.');
  }
  let buffer;
  if (input instanceof ArrayBuffer) {
    buffer = input;
  } else if (ArrayBuffer.isView(input)) {
    buffer = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
  } else if (typeof input.arrayBuffer === 'function') {
    buffer = await input.arrayBuffer();
  } else if (typeof Blob !== 'undefined' && input instanceof Blob) {
    buffer = await readBlobAsArrayBuffer(input);
  } else {
    throw new Error('Định dạng tệp không hỗ trợ tính SHA-256.');
  }

  const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : null;
  if (subtle && typeof subtle.digest === 'function') {
    try {
      const digest = await subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback sang pure-JS SHA-256 (HTTP/LAN hoặc runtime không hỗ trợ SubtleCrypto)
    }
  }

  return sha256Bytes(new Uint8Array(buffer));
};

/**
 * Kiểm tra tin nhắn có đang nằm trong cửa sổ 15 phút chỉnh sửa hợp lệ hay không.
 */
export const isMessageEditable = (message, currentUserId, nowMs = Date.now()) => {
  if (!message || !currentUserId) return false;
  if (message.deleted || message.moderation_status === 'DELETED' || message.moderation_status === 'BLOCKED') {
    return false;
  }
  if (String(message.sender_user_id) !== String(currentUserId)) return false;
  const createdMs = message.created_at ? new Date(message.created_at).getTime() : NaN;
  if (!Number.isFinite(createdMs)) return false;
  return nowMs - createdMs <= MESSAGE_EDIT_WINDOW_MS;
};

/**
 * Resolve participant_user_ids khi Buyer khởi tạo hội thoại với Shop.
 * Ưu tiên sellerUserId/owner_user_id thật; fallback deterministic `shop:<shopId>` khi public shop profile chưa trả owner_user_id
 * (Seller vẫn truy cập được hội thoại nhờ `actor.shopScope.includes(conversation.shop_id)` ở BE).
 */
export const resolveShopConversationParticipantId = ({ shopId, sellerUserId, ownerUserId } = {}) => {
  const direct = String(sellerUserId || ownerUserId || '').trim();
  if (direct) return direct;
  const cleanShopId = String(shopId || '').trim();
  return cleanShopId ? `shop:${cleanShopId}` : '';
};

const createMockStore = () => {
  const now = Date.now();
  const conversations = [
    {
      conversation_id: 'cv-mock-001',
      type: 'BUYER_SELLER',
      status: 'ACTIVE',
      shop: {
        shop_id: '01912f31-7a1b-7c12-9c55-8b1c34a6d921',
        shop_name: 'Taca Apple Flagship Store',
        logo_url: null,
      },
      participants: [
        { user_id: 'buyer-mock-001', display_name: 'Nguyễn Minh Anh', role: 'BUYER' },
        { user_id: 'seller-mock-001', display_name: 'Taca Apple Flagship Store', role: 'SELLER' },
      ],
      context: null,
      last_message: {
        sequence: 2,
        preview: 'Chào bạn, sản phẩm hiện còn sẵn hàng giao hỏa tốc trong ngày ạ!',
        sender_user_id: 'seller-mock-001',
        created_at: new Date(now - 5 * 60 * 1000).toISOString(),
      },
      unread_count: 1,
    },
  ];

  const messagesByConv = new Map([
    [
      'cv-mock-001',
      [
        {
          message_id: 'msg-mock-001',
          client_message_id: 'cli-mock-001',
          conversation_id: 'cv-mock-001',
          sequence: 1,
          sender_user_id: 'buyer-mock-001',
          body: 'Shop cho mình hỏi sản phẩm này có bảo hành chính hãng 12 tháng không?',
          attachments: [],
          moderation_status: 'ACCEPTED',
          delivery_status: 'READ',
          version: 1,
          edited_at: null,
          deleted: false,
          created_at: new Date(now - 8 * 60 * 1000).toISOString(),
        },
        {
          message_id: 'msg-mock-002',
          client_message_id: 'cli-mock-002',
          conversation_id: 'cv-mock-001',
          sequence: 2,
          sender_user_id: 'seller-mock-001',
          body: 'Chào bạn, sản phẩm hiện còn sẵn hàng giao hỏa tốc trong ngày ạ!',
          attachments: [],
          moderation_status: 'ACCEPTED',
          delivery_status: null,
          version: 1,
          edited_at: null,
          deleted: false,
          created_at: new Date(now - 5 * 60 * 1000).toISOString(),
        },
      ],
    ],
  ]);

  const attachments = new Map();
  return { conversations, messagesByConv, attachments };
};

export function createMessageApi({
  apiClient = defaultApiClient,
  isMockMode = defaultIsMockMode,
  getCurrentUserId = () => null,
} = {}) {
  let mockStore = null;
  const getMock = () => {
    if (!mockStore) mockStore = createMockStore();
    return mockStore;
  };

  const api = {
    /**
     * 1. GET /api/v1/conversations
     */
    listConversations: async ({ status, type, q, page = 1, size = 20, signal } = {}) => {
      const trimmedQ = typeof q === 'string' ? q.trim().slice(0, 100) : '';
      if (isMockMode()) {
        const store = getMock();
        const lowerQ = trimmedQ.toLowerCase();
        const filtered = store.conversations.filter((c) => {
          if (status && status !== 'ALL' && c.status !== status) return false;
          if (type && type !== 'ALL' && c.type !== type) return false;
          if (lowerQ) {
            const haystack = [
              c.shop?.shop_name,
              c.context?.label,
              c.last_message?.preview,
              ...(Array.isArray(c.participants) ? c.participants.map((p) => p.display_name) : []),
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            if (!haystack.includes(lowerQ)) return false;
          }
          return true;
        });
        return createResponseEnvelope(filtered, {
          page,
          size,
          total: filtered.length,
          total_pages: filtered.length === 0 ? 0 : Math.ceil(filtered.length / size),
        });
      }

      const params = {
        page,
        size,
        ...(status && status !== 'ALL' ? { status } : {}),
        ...(type && type !== 'ALL' ? { type } : {}),
        ...(trimmedQ ? { q: trimmedQ } : {}),
      };
      const res = await apiClient.get('/conversations', {
        params,
        ...(signal ? { signal } : {}),
      });
      const items = Array.isArray(res?.data) ? res.data : unwrapApiResponse(res) || [];
      return {
        data: Array.isArray(items) ? items : [],
        meta: res?.meta || { page, size, total: Array.isArray(items) ? items.length : 0, total_pages: 1 },
      };
    },

    /**
     * 2. POST /api/v1/conversations (deterministic create-or-get)
     */
    createOrGetConversation: async (
      {
        type = 'BUYER_SELLER',
        participant_user_ids = [],
        shop_id,
        shop_name,
        context_type,
        context_id,
        context_label,
      } = {},
      { idempotencyKey, signal } = {}
    ) => {
      const cleanParticipants = Array.isArray(participant_user_ids)
        ? participant_user_ids.map((id) => String(id || '').trim()).filter(Boolean)
        : [];

      const payload = {
        type,
        participant_user_ids: cleanParticipants,
        ...(shop_id ? { shop_id: String(shop_id).trim() } : {}),
        ...(shop_name ? { shop_name: String(shop_name).trim().slice(0, 200) } : {}),
        ...(context_type && context_id
          ? {
              context_type,
              context_id: String(context_id).trim(),
              ...(context_label ? { context_label: String(context_label).trim().slice(0, 200) } : {}),
            }
          : {}),
      };

      if (isMockMode()) {
        const store = getMock();
        const existing = store.conversations.find(
          (c) =>
            c.type === payload.type &&
            (!payload.shop_id || c.shop?.shop_id === payload.shop_id) &&
            (!payload.context_id || c.context?.id === payload.context_id)
        );
        if (existing) return existing;

        const actorId = getCurrentUserId() || 'buyer-mock-001';
        const conv = {
          conversation_id: `cv-mock-${Date.now()}`,
          type: payload.type,
          status: 'ACTIVE',
          shop: payload.shop_id
            ? { shop_id: payload.shop_id, shop_name: payload.shop_name || 'Gian hàng Taca', logo_url: null }
            : null,
          participants: [
            { user_id: actorId, display_name: 'Bạn', role: 'BUYER' },
            ...cleanParticipants
              .filter((id) => id !== actorId)
              .map((id) => ({ user_id: id, display_name: payload.shop_name || 'Cửa hàng', role: 'SELLER' })),
          ],
          context:
            payload.context_type && payload.context_id
              ? {
                  type: payload.context_type,
                  id: payload.context_id,
                  label: payload.context_label || null,
                }
              : null,
          last_message: null,
          unread_count: 0,
        };
        store.conversations.unshift(conv);
        store.messagesByConv.set(conv.conversation_id, []);
        return conv;
      }

      const headers = {};
      if (idempotencyKey) {
        headers['Idempotency-Key'] = idempotencyKey;
      }
      const res = await apiClient.post('/conversations', payload, {
        headers,
        ...(signal ? { signal } : {}),
      });
      return unwrapApiResponse(res) || res;
    },

    /**
     * 3. GET /api/v1/conversations/{conversationId}
     */
    getConversationById: async (conversationId, { signal } = {}) => {
      if (!conversationId) throw new Error('conversationId is required');
      if (isMockMode()) {
        const found = getMock().conversations.find((c) => c.conversation_id === conversationId);
        if (!found) {
          const err = new Error('Không tìm thấy cuộc trò chuyện.');
          err.response = { status: 404, data: { error: { code: 'CONVERSATION_NOT_FOUND' } } };
          throw err;
        }
        return found;
      }
      const res = await apiClient.get(
        `/conversations/${encodeURIComponent(conversationId)}`,
        signal ? { signal } : undefined
      );
      return unwrapApiResponse(res) || res;
    },

    /**
     * 4. GET /api/v1/conversations/{conversationId}/messages
     */
    listMessages: async (
      conversationId,
      { after_sequence, before_sequence, limit = 50, signal } = {}
    ) => {
      if (!conversationId) throw new Error('conversationId is required');
      if (isMockMode()) {
        const list = getMock().messagesByConv.get(conversationId) || [];
        let filtered = list;
        if (Number.isInteger(after_sequence)) {
          filtered = filtered.filter((m) => m.sequence > after_sequence);
        }
        if (Number.isInteger(before_sequence)) {
          filtered = filtered.filter((m) => m.sequence < before_sequence);
        }
        const sliced = filtered.slice(-limit);
        const lastSeq = sliced.length > 0 ? sliced[sliced.length - 1].sequence : after_sequence || 0;
        return {
          data: sliced,
          meta: {
            has_more: filtered.length > sliced.length,
            next_after_sequence: lastSeq,
          },
        };
      }

      const params = {
        limit,
        ...(Number.isInteger(after_sequence) && after_sequence >= 0 ? { after_sequence } : {}),
        ...(Number.isInteger(before_sequence) && before_sequence >= 1 ? { before_sequence } : {}),
      };
      const res = await apiClient.get(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
        params,
        ...(signal ? { signal } : {}),
      });
      const items = Array.isArray(res?.data) ? res.data : unwrapApiResponse(res) || [];
      return {
        data: Array.isArray(items) ? items : [],
        meta: res?.meta || { has_more: false, next_after_sequence: null },
      };
    },

    /**
     * 5. POST /api/v1/conversations/{conversationId}/messages
     */
    sendMessage: async (
      conversationId,
      { client_message_id, body, attachment_ids } = {},
      { idempotencyKey, signal } = {}
    ) => {
      if (!conversationId) throw new Error('conversationId is required');
      const trimmedBody = typeof body === 'string' ? body.trim() : '';
      const cleanAttachments = Array.isArray(attachment_ids)
        ? attachment_ids.map((id) => String(id || '').trim()).filter(Boolean)
        : [];

      const payload = {
        ...(client_message_id ? { client_message_id: String(client_message_id).trim() } : {}),
        ...(trimmedBody ? { body: trimmedBody.slice(0, MESSAGE_MAX_BODY_LENGTH) } : {}),
        ...(cleanAttachments.length > 0 ? { attachment_ids: cleanAttachments } : {}),
      };

      if (isMockMode()) {
        const store = getMock();
        const list = store.messagesByConv.get(conversationId) || [];
        const nextSeq = list.length > 0 ? list[list.length - 1].sequence + 1 : 1;
        const senderId = getCurrentUserId() || 'buyer-mock-001';
        const resolvedAtts = cleanAttachments
          .map((attId) => store.attachments.get(attId))
          .filter(Boolean);
        const msg = {
          message_id: `msg-mock-${Date.now()}-${nextSeq}`,
          client_message_id: payload.client_message_id || null,
          conversation_id: conversationId,
          sequence: nextSeq,
          sender_user_id: senderId,
          body: payload.body || null,
          attachments: resolvedAtts,
          moderation_status: 'ACCEPTED',
          delivery_status: 'SENT',
          version: 1,
          edited_at: null,
          deleted: false,
          created_at: new Date().toISOString(),
        };
        list.push(msg);
        store.messagesByConv.set(conversationId, list);
        const conv = store.conversations.find((c) => c.conversation_id === conversationId);
        if (conv) {
          conv.last_message = {
            sequence: nextSeq,
            preview: msg.body || '[Tệp đính kèm]',
            sender_user_id: senderId,
            created_at: msg.created_at,
          };
        }
        return msg;
      }

      const headers = {
        'Idempotency-Key': idempotencyKey || generateMessageIdempotencyKey('msg'),
      };
      const res = await apiClient.post(
        `/conversations/${encodeURIComponent(conversationId)}/messages`,
        payload,
        { headers, ...(signal ? { signal } : {}) }
      );
      return unwrapApiResponse(res) || res;
    },

    /**
     * 6. PATCH /api/v1/messages/{messageId}
     */
    editMessage: async (messageId, { version, body, attachment_ids } = {}, { signal } = {}) => {
      if (!messageId) throw new Error('messageId is required');
      const payload = {
        version: Number(version),
        ...(typeof body === 'string' ? { body: body.trim().slice(0, MESSAGE_MAX_BODY_LENGTH) } : {}),
        ...(Array.isArray(attachment_ids)
          ? { attachment_ids: attachment_ids.map((id) => String(id || '').trim()).filter(Boolean) }
          : {}),
      };

      if (isMockMode()) {
        const store = getMock();
        for (const list of store.messagesByConv.values()) {
          const target = list.find((m) => m.message_id === messageId);
          if (target) {
            target.body = payload.body ?? target.body;
            target.version += 1;
            target.moderation_status = 'EDITED';
            target.edited_at = new Date().toISOString();
            return { ...target };
          }
        }
        const err = new Error('Không tìm thấy tin nhắn.');
        err.response = { status: 404, data: { error: { code: 'MESSAGE_NOT_FOUND' } } };
        throw err;
      }

      const res = await apiClient.patch(
        `/messages/${encodeURIComponent(messageId)}`,
        payload,
        signal ? { signal } : undefined
      );
      return unwrapApiResponse(res) || res;
    },

    /**
     * 7. DELETE /api/v1/messages/{messageId}
     */
    deleteMessage: async (messageId, { version } = {}, { signal } = {}) => {
      if (!messageId) throw new Error('messageId is required');
      const payload = { version: Number(version) };

      if (isMockMode()) {
        const store = getMock();
        for (const list of store.messagesByConv.values()) {
          const target = list.find((m) => m.message_id === messageId);
          if (target) {
            target.deleted = true;
            target.body = null;
            target.attachments = [];
            target.moderation_status = 'DELETED';
            target.version += 1;
            return { ...target };
          }
        }
        const err = new Error('Không tìm thấy tin nhắn.');
        err.response = { status: 404, data: { error: { code: 'MESSAGE_NOT_FOUND' } } };
        throw err;
      }

      const res = await apiClient.delete(`/messages/${encodeURIComponent(messageId)}`, {
        data: payload,
        ...(signal ? { signal } : {}),
      });
      return unwrapApiResponse(res) || res;
    },

    /**
     * 8. PATCH /api/v1/conversations/{conversationId}/read
     */
    markRead: async (
      conversationId,
      { last_read_sequence, delivered_sequence } = {},
      { signal } = {}
    ) => {
      if (!conversationId) throw new Error('conversationId is required');
      const payload = {
        ...(Number.isInteger(last_read_sequence) && last_read_sequence >= 0
          ? { last_read_sequence }
          : {}),
        ...(Number.isInteger(delivered_sequence) && delivered_sequence >= 0
          ? { delivered_sequence }
          : {}),
      };

      if (isMockMode()) {
        const conv = getMock().conversations.find((c) => c.conversation_id === conversationId);
        if (conv && Number.isInteger(last_read_sequence)) {
          conv.unread_count = Math.max(0, (conv.last_message?.sequence || 0) - last_read_sequence);
        }
        return { conversation_id: conversationId, ...payload };
      }

      const res = await apiClient.patch(
        `/conversations/${encodeURIComponent(conversationId)}/read`,
        payload,
        signal ? { signal } : undefined
      );
      return unwrapApiResponse(res) || res;
    },

    /**
     * 9. POST /api/v1/conversations/{conversationId}/attachments/upload-url
     */
    createAttachmentUploadUrl: async (
      conversationId,
      { content_type, size_bytes, sha256 } = {},
      { signal } = {}
    ) => {
      if (!conversationId) throw new Error('conversationId is required');
      const payload = {
        content_type: String(content_type || '').trim().toLowerCase(),
        size_bytes: Number(size_bytes),
        sha256: String(sha256 || '').trim().toLowerCase(),
      };

      if (isMockMode()) {
        const attId = `att-mock-${Date.now()}`;
        const ext = MESSAGE_ALLOWED_MIME_TYPES[payload.content_type] || '.bin';
        const objectKey = `conversations/${conversationId}/${attId}${ext}`;
        getMock().attachments.set(attId, {
          attachment_id: attId,
          content_type: payload.content_type,
          size_bytes: payload.size_bytes,
          status: 'UPLOADING',
          url: '',
        });
        return {
          attachment_id: attId,
          object_key: objectKey,
          upload_url: `https://mock-upload.taca.vn/${objectKey}`,
          expires_at: new Date(Date.now() + 600_000).toISOString(),
          status: 'UPLOADING',
        };
      }

      const res = await apiClient.post(
        `/conversations/${encodeURIComponent(conversationId)}/attachments/upload-url`,
        payload,
        signal ? { signal } : undefined
      );
      return unwrapApiResponse(res) || res;
    },

    /**
     * 10. POST /api/v1/attachments/{attachmentId}/complete
     */
    completeAttachment: async (attachmentId, { object_key, sha256 } = {}, { signal } = {}) => {
      if (!attachmentId) throw new Error('attachmentId is required');
      const payload = {
        object_key: String(object_key || '').trim(),
        sha256: String(sha256 || '').trim().toLowerCase(),
      };

      if (isMockMode()) {
        const existing = getMock().attachments.get(attachmentId);
        const completed = {
          attachment_id: attachmentId,
          status: 'READY',
          content_type: existing?.content_type || 'image/jpeg',
          size_bytes: existing?.size_bytes || 1024,
          url: existing?.url || `https://cdn.taca.vn/${payload.object_key}`,
        };
        getMock().attachments.set(attachmentId, completed);
        return completed;
      }

      const res = await apiClient.post(
        `/attachments/${encodeURIComponent(attachmentId)}/complete`,
        payload,
        signal ? { signal } : undefined
      );
      return unwrapApiResponse(res) || res;
    },

    /**
     * Quy trình upload tệp đính kèm 3 bước chuẩn BE:
     * 1. Validate MIME & size + tính SHA-256 (64-hex)
     * 2. POST /conversations/{id}/attachments/upload-url -> PUT file lên presigned URL
     * 3. POST /attachments/{attachmentId}/complete (BE verify size, MIME & magic bytes)
     */
    uploadAttachmentFlow: async (conversationId, { file, contentType, sizeBytes, sha256, signal } = {}) => {
      const resolvedMime = String(contentType || file?.type || '').trim().toLowerCase();
      const resolvedSize = Number(sizeBytes ?? file?.size ?? 0);

      if (!MESSAGE_ALLOWED_MIME_TYPES[resolvedMime]) {
        const err = new Error('Định dạng tệp chưa được hỗ trợ (chỉ hỗ trợ JPG, PNG, WEBP, GIF, PDF, TXT).');
        err.response = { status: 400, data: { error: { code: 'MESSAGE_ATTACHMENT_INVALID' } } };
        throw err;
      }
      if (!Number.isInteger(resolvedSize) || resolvedSize < 1 || resolvedSize > MESSAGE_MAX_ATTACHMENT_BYTES) {
        const err = new Error('Kích thước tệp vượt quá giới hạn 20MB.');
        err.response = { status: 400, data: { error: { code: 'MESSAGE_ATTACHMENT_INVALID' } } };
        throw err;
      }

      const resolvedSha = sha256 ? String(sha256).trim().toLowerCase() : await computeSha256Hex(file);

      const issued = await api.createAttachmentUploadUrl(
        conversationId,
        {
          content_type: resolvedMime,
          size_bytes: resolvedSize,
          sha256: resolvedSha,
        },
        { signal }
      );

      if (isMockMode()) {
        const previewUrl =
          typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && file instanceof Blob
            ? URL.createObjectURL(file)
            : `https://cdn.taca.vn/${issued.object_key}`;
        const storeAtt = getMock().attachments.get(issued.attachment_id);
        if (storeAtt) storeAtt.url = previewUrl;
        return api.completeAttachment(
          issued.attachment_id,
          { object_key: issued.object_key, sha256: resolvedSha },
          { signal }
        );
      }

      const putRes = await fetch(issued.upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': resolvedMime },
        body: file,
        signal,
      });
      if (!putRes.ok) {
        throw new Error('Không thể tải tệp lên kho lưu trữ. Vui lòng thử lại.');
      }

      return api.completeAttachment(
        issued.attachment_id,
        { object_key: issued.object_key, sha256: resolvedSha },
        { signal }
      );
    },
  };

  return api;
}

export const messageApi = createMessageApi({
  getCurrentUserId: () => {
    if (typeof localStorage === 'undefined') return null;
    try {
      const user = JSON.parse(localStorage.getItem('taca_user') || 'null');
      return user?.id || user?.user_id || null;
    } catch {
      return null;
    }
  },
});

export default messageApi;
